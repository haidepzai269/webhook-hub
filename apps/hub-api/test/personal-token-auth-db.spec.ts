import { createHash, randomUUID } from 'crypto';
import { readdirSync } from 'fs';
import { join } from 'path';
import { INestApplication, Module, RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtModule, JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import { issueCsrfToken } from '@hub/common';
import { PrismaService } from '@hub/database';
import { describeDb, newTestPrisma, purgeAdminAuditForTestUsers } from '../../../libs/database/test/support/test-db';
import { AdminAuditController } from '../src/modules/admin/admin-audit.controller';
import { ApiController } from '../src/modules/api/api.controller';
import { AUTH_CONFIG, loadAuthConfig } from '../src/modules/auth/auth-config';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthRateLimiter } from '../src/modules/auth/rate-limit';
import { SessionGuard } from '../src/modules/auth/session.guard';
import { sha256Hex, signAccessToken } from '../src/modules/auth/tokens';
import { ConsoleEndpointsController } from '../src/modules/console/endpoints.controller';
import { PersonalTokensController } from '../src/modules/console/personal-tokens.controller';
import { OperatorGuard } from '../src/modules/console/operator.guard';
import { ProjectScopeGuard } from '../src/modules/console/project-scope.guard';
import { ProjectsController } from '../src/modules/console/projects.controller';
import { installErrorHandling } from '../src/modules/errors/install';
import { EndpointVerifier } from '../src/modules/service-api/endpoint-verifier';

const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });

/** SPEC-mcp-agent CAP-2: đóng mặc định — CHỈ những route này nhận `Bearer whp_…` (mcp-tools.md). Thêm route = sửa bảng này. */
const ALLOWED: Record<string, 'read' | 'write'> = {
  'GET api/v1/projects': 'read',
  'GET api/v1/overview': 'read',
  'GET api/v1/events': 'read',
  'GET api/v1/events/:id': 'read',
  'GET api/v1/deliveries': 'read',
  'GET api/v1/dlq': 'read',
  'GET api/v1/sources': 'read',
  'GET api/v1/sources/:id/inspect': 'read',
  'GET api/v1/destinations': 'read',
  'GET api/v1/subscriptions': 'read',
  'POST api/v1/deliveries/:id/replay': 'write',
  'POST api/v1/projects': 'write',
  'POST api/v1/sources': 'write',
  'POST api/v1/endpoints': 'write',
  'POST api/v1/subscriptions': 'write',
  'PATCH api/v1/subscriptions/:id': 'write',
  'DELETE api/v1/subscriptions/:id': 'write',
  'DELETE api/v1/destinations/:id': 'write',
  'POST api/v1/sources/:id/archive': 'write',
  'POST api/v1/destinations/:id/archive': 'write',
  'POST api/v1/subscriptions/:id/archive': 'write',
};

describe('token cá nhân: danh sách route cho phép (quét metadata mọi controller)', () => {
  it('đúng bằng bảng đã khai; route nào cũng đi qua SessionGuard', () => {
    const found: Record<string, string> = {};
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const f = join(dir, e.name);
        if (e.isDirectory()) walk(f);
        else if (e.name.endsWith('.controller.ts')) {
          for (const C of Object.values(require(f)) as any[]) {
            if (typeof C !== 'function' || Reflect.getMetadata(PATH_METADATA, C) === undefined) continue;
            expect(Reflect.getMetadata('hub:personalToken', C)).toBeUndefined(); // không đánh dấu cả lớp
            for (const name of Object.getOwnPropertyNames(C.prototype)) {
              const fn = C.prototype[name];
              if (name === 'constructor' || typeof fn !== 'function') continue;
              const kind = Reflect.getMetadata('hub:personalToken', fn);
              if (!kind) continue;
              const path = `${Reflect.getMetadata(PATH_METADATA, C)}/${Reflect.getMetadata(PATH_METADATA, fn)}`.replace(/\/+$/, '');
              found[`${RequestMethod[Reflect.getMetadata(METHOD_METADATA, fn)]} ${path}`] = kind;
              expect(Reflect.getMetadata(GUARDS_METADATA, C)).toContain(SessionGuard);
              // Route chỉ-admin (OperatorGuard ở lớp hoặc handler) KHÔNG BAO GIỜ nhận token.
              const guards = [...(Reflect.getMetadata(GUARDS_METADATA, C) ?? []), ...(Reflect.getMetadata(GUARDS_METADATA, fn) ?? [])];
              expect([name, guards.includes(OperatorGuard)]).toEqual([name, false]);
            }
          }
        }
      }
    };
    walk(join(__dirname, '..', 'src'));
    expect(found).toEqual(ALLOWED);
  });
});

describeDb('Xác thực Bearer whp_ (story 2, Postgres)', () => {
  const owner = newTestPrisma('owner');
  const svc = new PrismaService();
  const auth = new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(null));
  const run = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  const projectIds: string[] = [];
  let app: INestApplication;
  let base = '';

  interface Actor {
    userId: string;
    sessionId: string;
    cookie: string;
    csrf: string;
    email: string;
  }

  async function actor(tag: string, over: { isOperator?: boolean; passwordHash?: string; verified?: boolean } = {}): Promise<Actor> {
    const email = `patauth-${tag}-${run}@test.vn`;
    const u = await owner.user.create({
      data: { email, name: tag, emailVerifiedAt: over.verified === false ? null : new Date(), isOperator: !!over.isOperator, passwordHash: over.passwordHash ?? null },
    });
    userIds.push(u.id);
    return { userId: u.id, email, ...(await session(u.id)) };
  }

  async function session(userId: string) {
    const far = new Date(Date.now() + 3600_000);
    const s = await owner.authSession.create({
      data: { userId, familyId: randomUUID(), tokenHash: sha256Hex(randomUUID()), idleExpiresAt: far, absoluteExpiresAt: far },
    });
    const csrf = issueCsrfToken(cfg.csrfSecret, s.id);
    const at = signAccessToken(new JwtService({}), cfg, { userId, sessionId: s.id });
    return { sessionId: s.id, csrf, cookie: `__Host-hub_at=${at}; hub_csrf=${csrf}` };
  }

  async function mint(a: Actor, access: 'read' | 'full', over: { expiresAt?: Date | null; revokedAt?: Date | null } = {}) {
    const token = `whp_${createHash('sha256').update(randomUUID()).digest('base64url')}`;
    const row = await owner.personalAccessToken.create({
      data: { userId: a.userId, name: 't', tokenPrefix: token.slice(0, 12), tokenHash: sha256Hex(token), access, ...over },
    });
    return { token, id: row.id };
  }

  async function project(tag: string, members: [Actor, 'owner' | 'developer' | 'viewer'][]) {
    const id = randomUUID();
    await owner.project.create({ data: { id, slug: `pa-${tag}-${run}`, name: tag, environment: 'test' } });
    for (const [a, role] of members) await owner.projectMember.create({ data: { tenantId: id, userId: a.userId, role } });
    projectIds.push(id);
    return id;
  }

  /** DLQ sẵn một lượt giao DEAD để replay. */
  async function seedDead(tenantId: string) {
    const d = await owner.destination.create({ data: { tenantId, name: 'd', type: 'webhook', configEncrypted: 'CIPHER-CONFIG', signingSecretEncrypted: 'CIPHER-SIGN' } });
    const s = await owner.subscription.create({ data: { tenantId, destinationId: d.id, name: 's', eventTypes: ['t.x'] } });
    const id = `PA${run}${randomUUID().slice(0, 12)}`;
    await owner.event.create({ data: { id, tenantId, idempotencyKey: `pa:${id}`, correlationId: randomUUID(), type: 't.x', source: 'test', data: {} } });
    const dl = await owner.delivery.create({ data: { tenantId, eventId: id, subscriptionId: s.id, status: 'DEAD', attemptCount: 6 } });
    return { destinationId: d.id, subscriptionId: s.id, deliveryId: dl.id, eventId: id };
  }

  interface Opts {
    token?: string;
    cookie?: Actor;
    csrf?: boolean;
    body?: unknown;
    headers?: Record<string, string>;
  }
  async function http(method: string, path: string, o: Opts = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(o.token ? { authorization: `Bearer ${o.token}` } : {}),
        ...(o.cookie ? { cookie: o.cookie.cookie, ...(o.csrf === false ? {} : { 'x-csrf-token': o.cookie.csrf }) } : {}),
        ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...o.headers,
      },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as any, text };
  }

  let alice: Actor; // owner của P
  let vic: Actor; // viewer của P
  let op: Actor; // operator, chỉ là thành viên của OP
  let P = '';
  let OTHER = '';
  let OP = '';
  let seeded: Awaited<ReturnType<typeof seedDead>>;

  beforeAll(async () => {
    @Module({
      imports: [JwtModule.register({})],
      controllers: [ApiController, ProjectsController, ConsoleEndpointsController, PersonalTokensController, AdminAuditController],
      providers: [
        { provide: PrismaService, useValue: svc },
        { provide: AUTH_CONFIG, useValue: cfg },
        { provide: EndpointVerifier, useValue: { challenge: async () => ({ verification: 'VERIFIED', verificationError: null }) } },
        SessionGuard,
        ProjectScopeGuard,
        OperatorGuard,
      ],
    })
    class TestModule {}
    app = await NestFactory.create(TestModule, { logger: false });
    app.use(cookieParser());
    installErrorHandling(app);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    alice = await actor('alice');
    vic = await actor('vic');
    op = await actor('op', { isOperator: true });
    const bob = await actor('bob');
    P = await project('p', [[alice, 'owner'], [vic, 'viewer']]);
    OTHER = await project('other', [[bob, 'owner']]);
    OP = await project('op', [[op, 'owner']]);
    seeded = await seedDead(P);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    const where = { tenantId: { in: projectIds } };
    for (const t of projectIds) await owner.$executeRaw`DELETE FROM hub.outbox WHERE payload->>'tenantId' = ${t}`;
    await owner.auditLog.deleteMany({ where });
    await owner.delivery.deleteMany({ where });
    await owner.event.deleteMany({ where });
    await owner.subscription.deleteMany({ where });
    await owner.destination.deleteMany({ where });
    await owner.source.deleteMany({ where });
    await owner.project.deleteMany({ where: { id: { in: projectIds } } });
    await owner.authAudit.deleteMany({ where: { userId: { in: userIds } } });
    await purgeAdminAuditForTestUsers(owner, userIds);
    await owner.user.deleteMany({ where: { id: { in: userIds } } });
    await owner.$disconnect();
    await svc.$disconnect();
  });

  it('token tạo từ console dùng được ngay: GET route cho phép -> 200, không cần cookie/CSRF', async () => {
    const t = await http('POST', '/api/v1/me/tokens', { cookie: alice, body: { name: 'a', access: 'read', expiresInDays: 30 } });
    const r = await http('GET', '/api/v1/projects', { token: t.body.token });
    expect(r.status).toBe(200);
    expect(r.body.map((p: any) => p.id)).toEqual([P]);
    expect((await http('GET', `/api/v1/overview?projectId=${P}`, { token: t.body.token })).status).toBe(200);
  });

  it('token sai / méo / hết hạn / thu hồi -> 401 invalid_token, kể cả khi kèm cookie hợp lệ', async () => {
    const expired = await mint(alice, 'full', { expiresAt: new Date(Date.now() - 1000) });
    const revoked = await mint(alice, 'full', { revokedAt: new Date() });
    for (const token of [`whp_${'A'.repeat(43)}`, 'whp_ngan', 'whp_', expired.token, revoked.token]) {
      for (const cookie of [undefined, alice]) {
        const r = await http('GET', '/api/v1/projects', { token, cookie });
        expect([token.slice(0, 8), r.status, r.body.error]).toEqual([token.slice(0, 8), 401, 'invalid_token']);
      }
    }
  });

  it('route KHÔNG đánh dấu -> 403 token_not_allowed, kể cả token toàn quyền: token, API key, thành viên, mật khẩu, operator', async () => {
    const full = await mint(alice, 'full');
    const calls: [string, string, unknown?][] = [
      ['GET', '/api/v1/me/tokens'],
      ['POST', '/api/v1/me/tokens', { name: 'x', access: 'full', expiresInDays: null }],
      ['DELETE', `/api/v1/me/tokens/${full.id}`],
      ['GET', `/api/v1/projects/${P}/keys`],
      ['POST', `/api/v1/projects/${P}/keys`, { serviceName: 'x', scopes: ['publish:events'] }],
      ['DELETE', `/api/v1/projects/${P}/keys/${randomUUID()}`],
      ['PUT', `/api/v1/projects/${P}/storage-quota`, { storageQuotaMb: 5 }],
      ['PUT', `/api/v1/projects/${P}/unverified-sources`, { allowUnverifiedSources: true }],
      ['POST', `/api/v1/destinations?projectId=${P}`, { name: 'x', type: 'discord' }],
    ];
    for (const [method, path, body] of calls) {
      const r = await http(method, path, { token: full.token, body });
      expect([method, path, r.status, r.body.error]).toEqual([method, path, 403, 'token_not_allowed']);
    }
    expect((await owner.personalAccessToken.findUniqueOrThrow({ where: { id: full.id } })).revokedAt).toBeNull();
  });

  it('token ĐỌC không ghi được: mọi route ghi cho phép -> 403 token_read_only, không đổi gì', async () => {
    const read = await mint(alice, 'read');
    const count = async () => [
      await owner.delivery.count({ where: { tenantId: P } }),
      await owner.source.count({ where: { tenantId: P } }),
      await owner.destination.count({ where: { tenantId: P, archivedAt: null } }),
      await owner.subscription.count({ where: { tenantId: P, archivedAt: null } }),
      await owner.auditLog.count({ where: { tenantId: P } }),
      await owner.projectMember.count({ where: { userId: alice.userId } }),
    ];
    const before = await count();
    for (const [route, kind] of Object.entries(ALLOWED)) {
      if (kind !== 'write') continue;
      const [method, path] = route.split(' ');
      const id = path.includes('deliveries') ? seeded.deliveryId : path.includes('destinations') ? seeded.destinationId : seeded.subscriptionId;
      const r = await http(method, `/${path.replace(':id', id)}?projectId=${P}`, { token: read.token, body: { slug: `pa-ro-${run}`, name: 'x' } });
      expect([route, r.status, r.body.error]).toEqual([route, 403, 'token_read_only']);
    }
    expect(await count()).toEqual(before);
  });

  it('đọc bằng token không lộ secret: không ciphertext của đích trong destinations/subscriptions/deliveries/dlq/event', async () => {
    const read = await mint(alice, 'read');
    for (const path of ['destinations', 'subscriptions', 'deliveries', 'dlq', 'events', `events/${seeded.eventId}`]) {
      const r = await http('GET', `/api/v1/${path}?projectId=${P}`, { token: read.token });
      expect([path, r.status]).toEqual([path, 200]);
      expect([path, /CIPHER-/.test(r.text)]).toEqual([path, false]);
    }
  });

  it('VIEWER với token TOÀN QUYỀN cũng không ghi được (missing_scope), đọc thì được', async () => {
    const t = await mint(vic, 'full');
    expect((await http('GET', `/api/v1/events?projectId=${P}`, { token: t.token })).status).toBe(200);
    const r = await http('POST', `/api/v1/deliveries/${seeded.deliveryId}/replay?projectId=${P}`, { token: t.token, body: {} });
    expect([r.status, r.body.error, r.body.required]).toEqual([403, 'missing_scope', 'replay:deliveries']);
  });

  it('project không là thành viên / không tồn tại -> 404 CÙNG body', async () => {
    const t = await mint(alice, 'full');
    const strip = ({ requestId: _r, ...b }: any) => b;
    const a = await http('GET', `/api/v1/events?projectId=${OTHER}`, { token: t.token });
    const b = await http('GET', `/api/v1/events?projectId=${randomUUID()}`, { token: t.token });
    expect([a.status, b.status]).toEqual([404, 404]);
    expect(strip(a.body)).toEqual(strip(b.body));
  });

  const adminLog = (userId: string) => owner.adminAuditLog.count({ where: { actorId: userId } });

  it('OPERATOR qua token không xuyên project: chỉ thấy project mình là thành viên, không ghi nhật ký admin', async () => {
    expect((await http('GET', `/api/v1/events?projectId=${P}`, { cookie: op })).status).toBe(200); // cookie: giữ nguyên quyền admin
    const before = await adminLog(op.userId);
    expect(before).toBeGreaterThan(0); // đường cookie CÓ ghi — không thì phép so dưới là rỗng
    const t = await mint(op, 'full');
    expect((await http('GET', `/api/v1/events?projectId=${P}`, { token: t.token })).status).toBe(404);
    expect((await http('POST', `/api/v1/deliveries/${seeded.deliveryId}/replay?projectId=${P}`, { token: t.token, body: {} })).status).toBe(404);
    expect((await http('GET', '/api/v1/projects', { token: t.token })).body.map((p: any) => p.id)).toEqual([OP]);
    expect(await adminLog(op.userId)).toBe(before);
  });

  it('token toàn quyền của admin: route chỉ-admin -> 403 token_not_allowed, hạn mức không đổi', async () => {
    const t = await mint(op, 'full');
    const calls: [string, string, unknown?][] = [
      ['GET', '/api/v1/admin/audit'],
      ['PUT', `/api/v1/projects/${OP}/storage-quota`, { storageQuotaMb: 5 }],
      ['PUT', `/api/v1/projects/${P}/storage-quota`, { storageQuotaMb: 5 }],
    ];
    const before = await adminLog(op.userId);
    for (const [method, path, body] of calls) {
      const r = await http(method, path, { token: t.token, body });
      expect([method, path, r.status, r.body.error]).toEqual([method, path, 403, 'token_not_allowed']);
    }
    expect((await owner.project.findUniqueOrThrow({ where: { id: P } })).storageQuotaMb).toBeNull();
    expect(await adminLog(op.userId)).toBe(before);
    expect((await http('GET', '/api/v1/admin/audit', { cookie: op })).status).toBe(200);
  });

  it('mọi thao tác ghi qua token có dòng audit ghi user + token id, không có token/hash', async () => {
    const t = await mint(alice, 'full');
    const hash = sha256Hex(t.token);
    const seen: string[] = [];
    let tenant = P;
    async function write(method: string, path: string, body?: unknown) {
      const since = new Date(Date.now() - 5);
      const r = await http(method, `${path}${path === '/api/v1/projects' ? '' : `?projectId=${tenant}`}`, { token: t.token, body });
      expect([method, path, r.status < 300, r.status < 300 ? '' : r.text]).toEqual([method, path, true, '']);
      const where = path === '/api/v1/projects' ? { tenantId: r.body.id } : { tenantId: tenant };
      if (path === '/api/v1/projects') projectIds.push(r.body.id);
      const rows = await owner.auditLog.findMany({ where: { ...where, createdAt: { gte: since } } });
      expect([method, path, rows.length > 0]).toEqual([method, path, true]);
      for (const row of rows) {
        expect([row.action, row.actor.replace(/^user:/, ''), (row.metadata as any)?.tokenId]).toEqual([row.action, alice.userId, t.id]);
        expect(JSON.stringify(row, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).not.toContain(t.token);
        expect(JSON.stringify(row, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).not.toContain(hash);
        seen.push(row.action);
      }
      return r.body;
    }
    const made = await write('POST', '/api/v1/projects', { slug: `pa-new-${run}`, name: 'moi' });
    tenant = made.id;
    const src = await write('POST', '/api/v1/sources', { provider: 'github', name: 'gh', secret: 's'.repeat(20) });
    const ep = await write('POST', '/api/v1/endpoints', { name: 'ep', url: 'https://example.com/h', eventTypes: ['repo.*'] });
    const sub = await write('POST', '/api/v1/subscriptions', { destinationId: ep.endpoint.id, name: 'them', eventTypes: ['repo.*'] });
    await write('PATCH', `/api/v1/subscriptions/${sub.id}`, { isActive: false });
    await write('DELETE', `/api/v1/subscriptions/${sub.id}`);
    await write('POST', `/api/v1/subscriptions/${ep.subscription.id}/archive`, {});
    await write('POST', `/api/v1/destinations/${ep.endpoint.id}/archive`, {});
    const spare = await owner.destination.create({ data: { tenantId: tenant, name: 'spare', type: 'webhook', configEncrypted: 'x' } });
    await write('DELETE', `/api/v1/destinations/${spare.id}`);
    await write('POST', `/api/v1/sources/${src.id}/archive`, {});
    tenant = P;
    const dead = await seedDead(P);
    await write('POST', `/api/v1/deliveries/${dead.deliveryId}/replay`, {});
    expect(seen).toEqual(expect.arrayContaining(['project.created', 'source.create', 'endpoint.create', 'subscription.create', 'delivery.replay', 'source.archive']));

    // Cùng thao tác bằng cookie thì KHÔNG gắn tokenId.
    const d2 = await seedDead(P);
    expect((await http('POST', `/api/v1/deliveries/${d2.deliveryId}/replay?projectId=${P}`, { cookie: alice, body: {} })).status).toBeLessThan(300);
    const [last] = await owner.auditLog.findMany({ where: { tenantId: P, entityId: d2.deliveryId } });
    expect((last.metadata as any)?.tokenId).toBeUndefined();
  });

  it('cookie + CSRF giữ nguyên; Bearer không phải whp_ không đổi hành vi cookie', async () => {
    expect((await http('GET', `/api/v1/overview?projectId=${P}`, { cookie: alice, headers: { authorization: 'Bearer khac' } })).status).toBe(200);
    expect((await http('POST', '/api/v1/me/tokens', { cookie: alice, csrf: false, body: {} })).body.error).toBe('csrf_failed');
    expect((await http('GET', '/api/v1/projects')).status).toBe(401);
  });

  it('lastUsedAt: ghi lần đầu, không ghi lại trong 60s, quá 60s thì ghi', async () => {
    const t = await mint(alice, 'read');
    const used = async () => (await owner.personalAccessToken.findUniqueOrThrow({ where: { id: t.id } })).lastUsedAt;
    const call = async () => {
      await http('GET', '/api/v1/projects', { token: t.token });
      await new Promise((r) => setTimeout(r, 150));
    };
    await call();
    const first = await used();
    expect(first).not.toBeNull();
    await call();
    expect(await used()).toEqual(first);
    const old = new Date(Date.now() - 120_000);
    await owner.personalAccessToken.update({ where: { id: t.id }, data: { lastUsedAt: old } });
    await call();
    expect((await used())!.getTime()).toBeGreaterThan(old.getTime() + 60_000);
  });

  const principal = (a: Actor) => ({ kind: 'user' as const, id: a.userId, sessionId: a.sessionId, email: a.email, name: 'x', isOperator: false, emailVerified: true });
  const PASSWORD = 'mat-khau-cu-rat-dai-9182';
  const live = (a: Actor) => owner.personalAccessToken.count({ where: { userId: a.userId, revokedAt: null } });

  it('đổi mật khẩu (tài khoản ĐÃ xác minh) thu hồi mọi token -> 401; đăng xuất mọi nơi thì KHÔNG', async () => {
    const { hashPassword } = require('../src/modules/auth/password-hasher');
    const u = await actor('chg', { passwordHash: await hashPassword(PASSWORD) });
    const t = await mint(u, 'full', { expiresAt: null });
    await mint(u, 'read');
    await auth.logoutAll(principal(u), { ip: '127.0.0.1' } as never);
    expect(await live(u)).toBe(2);
    expect((await http('GET', '/api/v1/projects', { token: t.token })).status).toBe(200);
    // logout-all đã thu hồi phiên cũ; đổi mật khẩu kiểm lại phiên dưới khoá (ADR-305) nên phải đăng nhập lại.
    const again = { ...u, ...(await session(u.userId)) };
    await auth.changePassword(principal(again), { currentPassword: PASSWORD, password: 'mat-khau-moi-rat-dai-7364' }, { ip: '127.0.0.1' } as never);
    expect(await live(u)).toBe(0);
    expect((await http('GET', '/api/v1/projects', { token: t.token })).status).toBe(401);
  });

  it('đặt lại mật khẩu (tài khoản ĐÃ xác minh) thu hồi mọi token', async () => {
    const u = await actor('rst');
    const t = await mint(u, 'full', { expiresAt: null });
    const raw = `reset-${randomUUID()}`;
    await owner.emailToken.create({ data: { purpose: 'reset_password', email: u.email, userId: u.userId, tokenHash: sha256Hex(raw), expiresAt: new Date(Date.now() + 3600_000) } });
    await auth.resetPassword({ token: raw, password: 'mat-khau-moi-rat-dai-7364' }, { ip: '127.0.0.1' } as never);
    expect(await live(u)).toBe(0);
    expect((await http('GET', '/api/v1/projects', { token: t.token })).status).toBe(401);
  });
});

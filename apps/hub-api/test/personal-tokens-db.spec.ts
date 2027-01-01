import { createHash, randomUUID } from 'crypto';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import { issueCsrfToken } from '@hub/common';
import { IdentityRepository, PrismaService } from '@hub/database';
import { backendPid, describeDb, newTestPrisma, untilBlockedBy } from '../../../libs/database/test/support/test-db';
import { AUTH_CONFIG, loadAuthConfig } from '../src/modules/auth/auth-config';
import { SessionGuard } from '../src/modules/auth/session.guard';
import { signAccessToken } from '../src/modules/auth/tokens';
import { PersonalTokensController } from '../src/modules/console/personal-tokens.controller';
import { installErrorHandling } from '../src/modules/errors/install';

/** SPEC-mcp-agent CAP-1 (story 1): token cá nhân — app Nest THẬT + SessionGuard + Postgres THẬT (hub_app). */
describeDb('Token cá nhân /api/v1/me/tokens (Postgres)', () => {
  const owner = newTestPrisma('owner');
  const svc = new PrismaService();
  const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });
  const run = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  let app: INestApplication;
  let base = '';

  interface Actor {
    userId: string;
    cookie: string;
    csrf: string;
  }

  async function actor(tag: string): Promise<Actor> {
    const u = await owner.user.create({ data: { email: `pat-${tag}-${run}@test.vn`, name: tag, emailVerifiedAt: new Date() } });
    userIds.push(u.id);
    const far = new Date(Date.now() + 3600_000);
    const s = await owner.authSession.create({
      data: { userId: u.id, familyId: randomUUID(), tokenHash: createHash('sha256').update(randomUUID()).digest('hex'), idleExpiresAt: far, absoluteExpiresAt: far },
    });
    const csrf = issueCsrfToken(cfg.csrfSecret, s.id);
    const at = signAccessToken(new JwtService({}), cfg, { userId: u.id, sessionId: s.id });
    return { userId: u.id, csrf, cookie: `__Host-hub_at=${at}; hub_csrf=${csrf}` };
  }

  async function call(a: Actor | null, method: string, path = '', body?: unknown, csrf = true) {
    const res = await fetch(`${base}/api/v1/me/tokens${path}`, {
      method,
      headers: {
        ...(a ? { cookie: a.cookie, ...(csrf ? { 'x-csrf-token': a.csrf } : {}) } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  }
  const create = (a: Actor, over: Record<string, unknown> = {}) => call(a, 'POST', '', { name: 'agent', access: 'read', expiresInDays: 30, ...over });

  let alice: Actor;
  let bob: Actor;

  beforeAll(async () => {
    @Module({
      imports: [JwtModule.register({})],
      controllers: [PersonalTokensController],
      providers: [{ provide: PrismaService, useValue: svc }, { provide: AUTH_CONFIG, useValue: cfg }, SessionGuard],
    })
    class TestModule {}
    app = await NestFactory.create(TestModule, { logger: false });
    app.use(cookieParser());
    installErrorHandling(app);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    alice = await actor('alice');
    bob = await actor('bob');
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await owner.authAudit.deleteMany({ where: { userId: { in: userIds } } });
    await owner.user.deleteMany({ where: { id: { in: userIds } } });
    await owner.$disconnect();
    await svc.$disconnect();
  });

  it('tạo: 201 trả token `whp_` một lần; DB chỉ giữ sha256 + prefix; GET không trả token lẫn hash', async () => {
    const r = await create(alice, { name: '  Claude ở máy nhà  ', access: 'full', expiresInDays: 90 });
    expect(r.status).toBe(201);
    expect(Object.keys(r.body).sort()).toEqual(['access', 'createdAt', 'expiresAt', 'id', 'lastUsedAt', 'name', 'prefix', 'revokedAt', 'token']);
    expect(r.body).toMatchObject({ name: 'Claude ở máy nhà', access: 'full', lastUsedAt: null, revokedAt: null });
    expect(r.body.token).toMatch(/^whp_[A-Za-z0-9_-]{43}$/);
    expect(r.body.prefix).toBe(r.body.token.slice(0, 12));
    expect(Date.parse(r.body.expiresAt) - Date.parse(r.body.createdAt)).toBeGreaterThan(90 * 86400_000 - 60_000);
    expect(Date.parse(r.body.expiresAt) - Date.parse(r.body.createdAt)).toBeLessThan(90 * 86400_000 + 60_000);

    const [row] = await owner.$queryRaw<Record<string, unknown>[]>`SELECT * FROM hub.personal_access_tokens WHERE id = ${r.body.id}::uuid`;
    expect(row.token_hash).toBe(createHash('sha256').update(r.body.token).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(r.body.token);

    const list = await call(alice, 'GET');
    expect(list.status).toBe(200);
    const { token, ...item } = r.body;
    expect(list.body).toEqual({ items: [item] });
    expect(JSON.stringify(list.body)).not.toContain(token);
  });

  it('expiresInDays: null = vĩnh viễn (expiresAt null); 30 = 30 ngày', async () => {
    expect((await create(alice, { expiresInDays: null })).body.expiresAt).toBeNull();
    const r = await create(alice, { expiresInDays: 30 });
    expect(Math.round((Date.parse(r.body.expiresAt) - Date.parse(r.body.createdAt)) / 86400_000)).toBe(30);
  });

  it('body sai dạng -> 400 bad_request theo khuôn lỗi, không ghi gì', async () => {
    const before = await owner.personalAccessToken.count({ where: { userId: alice.userId } });
    const bad: unknown[] = [
      {},
      { name: '   ', access: 'read', expiresInDays: 30 },
      { name: 'x'.repeat(101), access: 'read', expiresInDays: 30 },
      { name: 5, access: 'read', expiresInDays: 30 },
      { name: 'a', access: 'admin', expiresInDays: 30 },
      { name: 'a', access: 'read', expiresInDays: 7 },
      { name: 'a', access: 'read', expiresInDays: '30' },
      { name: 'a', access: 'read' }, // thiếu hạn KHÔNG được hiểu ngầm là vĩnh viễn
      [],
    ];
    for (const body of bad) {
      const r = await call(alice, 'POST', '', body);
      expect([JSON.stringify(body), r.status, r.body.error]).toEqual([JSON.stringify(body), 400, 'bad_request']);
      expect(r.body).toEqual(expect.objectContaining({ fix: expect.any(String), requestId: expect.any(String) }));
    }
    expect(await owner.personalAccessToken.count({ where: { userId: alice.userId } })).toBe(before);
  });

  it('không cookie -> 401; POST/DELETE thiếu CSRF -> 403 csrf_failed', async () => {
    expect((await call(null, 'GET')).status).toBe(401);
    expect((await call(alice, 'POST', '', { name: 'a', access: 'read', expiresInDays: 30 }, false)).body.error).toBe('csrf_failed');
    expect((await call(alice, 'DELETE', `/${randomUUID()}`, undefined, false)).status).toBe(403);
  });

  it('chỉ thấy/thu hồi token của mình: token người khác, id lạ, id rác -> cùng 404', async () => {
    const mine = (await create(bob)).body;
    expect((await call(bob, 'GET')).body.items.map((i: any) => i.id)).toEqual([mine.id]);
    for (const id of [mine.id, randomUUID(), 'khong-phai-uuid']) {
      const r = await call(alice, 'DELETE', `/${id}`);
      expect([r.status, r.body.error]).toEqual([404, 'not_found']);
    }
    expect((await owner.personalAccessToken.findUniqueOrThrow({ where: { id: mine.id } })).revokedAt).toBeNull();
  });

  it('thu hồi: 200 {id, revokedAt}; gọi lại vẫn 200 cùng mốc; audit cấp user một dòng, không chứa token', async () => {
    const carol = await actor('carol');
    const t = (await create(carol, { access: 'full' })).body;
    const first = await call(carol, 'DELETE', `/${t.id}`);
    expect(first).toEqual({ status: 200, body: { id: t.id, revokedAt: expect.any(String) } });
    expect(await call(carol, 'DELETE', `/${t.id}`)).toEqual(first);
    expect((await call(carol, 'GET')).body.items[0].revokedAt).toBe(first.body.revokedAt);

    const audit = await owner.authAudit.findMany({ where: { userId: carol.userId }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['token.created', 'token.revoked']);
    expect(audit.map((a) => (a.meta as any).tokenId)).toEqual([t.id, t.id]);
    const text = JSON.stringify(audit);
    expect(text).not.toContain('whp_');
    expect(text).not.toContain(createHash('sha256').update(t.token).digest('hex'));
  });

  it('trần 20 token còn sống: request song song không vượt; đã thu hồi / hết hạn không tính', async () => {
    const dan = await actor('dan');
    const hash = () => createHash('sha256').update(randomUUID()).digest('hex');
    const seed = (n: number, over: Record<string, unknown> = {}) =>
      owner.personalAccessToken.createMany({
        data: Array.from({ length: n }, () => ({ userId: dan.userId, name: 'seed', tokenPrefix: 'whp_seed', tokenHash: hash(), access: 'read' as const, ...over })),
      });
    await seed(19);
    await seed(3, { revokedAt: new Date() });
    await seed(3, { expiresAt: new Date(Date.now() - 1000) });

    const results = await Promise.all([create(dan), create(dan), create(dan)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(results.find((r) => r.status === 409)!.body).toMatchObject({ error: 'token_limit', limit: 20 });
  });

  it('nhận lại tài khoản (ADR-121) thu hồi mọi token của người nắm tài khoản trước', async () => {
    const eve = await actor('eve');
    const t = (await create(eve, { expiresInDays: null })).body;
    await svc.$transaction(async (tx) => new IdentityRepository(tx).resetClaimedAccount(eve.userId, `pat-eve-${run}@test.vn`, 'Chủ hộp thư', 'password_reset', new Date()));
    expect((await owner.personalAccessToken.findUniqueOrThrow({ where: { id: t.id } })).revokedAt).not.toBeNull();
  });

  it('[A1] đua "nhận lại tài khoản" vs tạo token: request đã qua SessionGuard KHÔNG chèn được token sau lệnh thu hồi', async () => {
    const fay = await actor('fay');
    let release!: () => void;
    let claimed!: (pid: number) => void;
    const gate = new Promise<void>((r) => (release = r));
    const revokedNotCommitted = new Promise<number>((r) => (claimed = r));
    const claim = svc.$transaction(
      async (tx) => {
        await new IdentityRepository(tx).resetClaimedAccount(fay.userId, `pat-fay-${run}@test.vn`, 'Chủ hộp thư', 'password_reset', new Date());
        claimed(await backendPid(tx));
        await gate; // đã thu hồi nhưng CHƯA COMMIT: SessionGuard vẫn thấy phiên còn sống
      },
      { timeout: 20_000 },
    );
    const holder = await revokedNotCommitted;
    let done = false;
    const pending = create(fay, { expiresInDays: null }).finally(() => (done = true));
    // Tín hiệu xác định thay cho chờ cố định: request đã qua SessionGuard và đang đứng chờ khoá dòng user của `claim`.
    const blocked = await untilBlockedBy(owner, holder, () => done);
    release();
    const [r] = await Promise.all([pending, claim]);
    expect(blocked).toBe(true);
    expect(r.status).toBe(401);
    expect(await owner.personalAccessToken.count({ where: { userId: fay.userId, revokedAt: null } })).toBe(0);
  });

  it('[A2] name chứa NUL hoặc surrogate lẻ -> 400, không phải 500', async () => {
    for (const name of ['a\u0000b', 'x\ud800', '\udc00y']) {
      const r = await create(alice, { name });
      expect([JSON.stringify(name), r.status, r.body.error]).toEqual([JSON.stringify(name), 400, 'bad_request']);
    }
    expect((await create(alice, { name: 'emoji 🚀' })).status).toBe(201); // cặp surrogate đủ thì hợp lệ
  });

  it('bảng danh tính: hub_app đọc/ghi được, KHÔNG bật RLS', async () => {
    const [t] = await owner.$queryRaw<{ rls: boolean; priv: boolean }[]>`
      SELECT c.relrowsecurity AS rls,
             has_table_privilege('hub_app', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS priv
      FROM pg_class c WHERE c.oid = 'hub.personal_access_tokens'::regclass`;
    expect(t).toEqual({ rls: false, priv: true });
  });
});

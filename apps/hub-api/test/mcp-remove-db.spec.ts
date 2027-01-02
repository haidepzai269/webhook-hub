import { randomUUID } from 'crypto';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { installBigIntJson } from '@hub/common';
import { aesGcmEncrypt } from '@hub/crypto';
import { getMasterKey, PrismaService } from '@hub/database';
import { describeDb, newTestPrisma } from '../../../libs/database/test/support/test-db';
import { ApiController } from '../src/modules/api/api.controller';
import { AUTH_CONFIG, loadAuthConfig } from '../src/modules/auth/auth-config';
import { SessionGuard } from '../src/modules/auth/session.guard';
import { sha256Hex } from '../src/modules/auth/tokens';
import { ProjectScopeGuard } from '../src/modules/console/project-scope.guard';
import { ProjectsController } from '../src/modules/console/projects.controller';
import { installErrorHandling } from '../src/modules/errors/install';
import { McpController } from '../src/modules/mcp/mcp.controller';
import { REMOVE_TOOLS } from '../src/modules/mcp/mcp-tools-remove';
import type { McpDeps } from '../src/modules/mcp/mcp-tools';

const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });

const NAMES = ['delete_subscription', 'delete_destination', 'archive_source', 'archive_destination', 'archive_subscription'];

describeDb('/mcp — xoá và lưu trữ (CAP-9, Postgres, MCP client thật qua HTTP)', () => {
  installBigIntJson(); // như main.ts
  process.env.MASTER_KEY = process.env.MASTER_KEY || 'test-master-key-at-least-32-characters!!';
  const owner = newTestPrisma('owner');
  const svc = new PrismaService();
  const run = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  const projectIds: string[] = [];
  const clients: Client[] = [];
  let app: INestApplication;
  let base = '';

  let alice = '';
  let vic = '';
  let dev = '';
  let P = '';
  let OTHER = '';

  async function user(tag: string) {
    const u = await owner.user.create({ data: { email: `mcpd-${tag}-${run}@test.vn`, name: tag, emailVerifiedAt: new Date() } });
    userIds.push(u.id);
    return u.id;
  }

  async function mint(userId: string, access: 'read' | 'full') {
    const token = `whp_${Buffer.from(sha256Hex(randomUUID()), 'hex').toString('base64url')}`;
    const row = await owner.personalAccessToken.create({ data: { userId, name: 't', tokenPrefix: token.slice(0, 12), tokenHash: sha256Hex(token), access } });
    return { token, id: row.id };
  }

  async function project(tag: string, members: [string, 'owner' | 'developer' | 'viewer'][]) {
    const id = randomUUID();
    await owner.project.create({ data: { id, slug: `mcpd-${tag}-${run}`, name: tag, environment: 'test' } });
    for (const [userId, role] of members) await owner.projectMember.create({ data: { tenantId: id, userId, role } });
    projectIds.push(id);
    return id;
  }

  /** Một đường đi source -> subscription -> đích; `delivered` thêm một lần giao lịch sử. */
  async function route(tenantId: string, delivered = false) {
    const uniq = randomUUID().slice(0, 8);
    const source = await owner.source.create({ data: { tenantId, provider: 'github', name: `src-${uniq}`, sourceKey: `mcpd-${run}-${uniq}` } });
    const destination = await owner.destination.create({
      data: { tenantId, name: `dst-${uniq}`, type: 'webhook', configEncrypted: aesGcmEncrypt(JSON.stringify({ url: 'https://example.com/hook' }), getMasterKey()) },
    });
    const sub = await owner.subscription.create({ data: { tenantId, destinationId: destination.id, name: `sub-${uniq}`, eventTypes: ['t.x'], sourceIds: [source.id] } });
    if (delivered) {
      const raw = await owner.rawEvent.create({
        data: { sourceId: source.id, idempotencyKey: `mcpd:${uniq}`, headers: {}, body: {}, bodyRaw: Buffer.from('{}'), signatureValid: true },
      });
      const eventId = `MD${run}${uniq}`;
      await owner.event.create({
        data: { id: eventId, tenantId, sourceId: source.id, rawEventId: raw.id, idempotencyKey: `mcpd:${eventId}`, correlationId: randomUUID(), type: 't.x', source: 'test', data: {} },
      });
      await owner.delivery.create({ data: { tenantId, eventId, subscriptionId: sub.id, status: 'SUCCEEDED', attemptCount: 1 } });
    }
    return { sourceId: source.id, destinationId: destination.id, subscriptionId: sub.id };
  }

  async function connect(token: string) {
    const client = new Client({ name: 'test-agent', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    clients.push(client);
    return client;
  }

  async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text: string }[] };
    const text = r.content[0].text;
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* lỗi kiểm đầu vào của SDK là văn bản */
    }
    return { isError: !!r.isError, text, json };
  }

  async function rest(token: string, method: 'GET' | 'POST' | 'DELETE', path: string, projectId: string) {
    const res = await fetch(`${base}/api/v1/${path}?projectId=${projectId}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(method === 'POST' ? { body: '{}' } : {}),
    });
    return { status: res.status, body: (await res.json()) as any };
  }

  /** Lời gọi của từng công cụ trên một đường đi, cùng route console tương ứng. */
  const calls = (r: { sourceId: string; destinationId: string; subscriptionId: string }) =>
    [
      ['delete_subscription', { subscriptionId: r.subscriptionId }, 'DELETE', `subscriptions/${r.subscriptionId}`],
      ['delete_destination', { destinationId: r.destinationId }, 'DELETE', `destinations/${r.destinationId}`],
      ['archive_source', { sourceId: r.sourceId }, 'POST', `sources/${r.sourceId}/archive`],
      ['archive_destination', { destinationId: r.destinationId }, 'POST', `destinations/${r.destinationId}/archive`],
      ['archive_subscription', { subscriptionId: r.subscriptionId }, 'POST', `subscriptions/${r.subscriptionId}/archive`],
    ] as const;

  const audit = (tenantId: string) => owner.auditLog.findMany({ where: { tenantId }, orderBy: { id: 'asc' } });

  async function untouched(r: { sourceId: string; destinationId: string; subscriptionId: string }) {
    const [s, d, sub] = await Promise.all([
      owner.source.findUnique({ where: { id: r.sourceId } }),
      owner.destination.findUnique({ where: { id: r.destinationId } }),
      owner.subscription.findUnique({ where: { id: r.subscriptionId } }),
    ]);
    expect([s?.archivedAt, d?.archivedAt, sub?.archivedAt]).toEqual([null, null, null]);
  }

  beforeAll(async () => {
    @Module({
      imports: [JwtModule.register({})],
      controllers: [McpController, ApiController, ProjectsController],
      providers: [{ provide: PrismaService, useValue: svc }, { provide: AUTH_CONFIG, useValue: cfg }, SessionGuard, ProjectScopeGuard],
    })
    class TestModule {}
    app = await NestFactory.create(TestModule, { logger: false });
    installErrorHandling(app);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');

    alice = await user('alice');
    vic = await user('vic');
    dev = await user('dev');
    P = await project('p', [[alice, 'owner'], [vic, 'viewer'], [dev, 'developer']]);
    OTHER = await project('other', [[await user('bob'), 'owner']]);
  }, 60_000);

  afterAll(async () => {
    for (const c of clients) await c.close();
    await app?.close();
    const where = { tenantId: { in: projectIds } };
    await owner.auditLog.deleteMany({ where });
    await owner.delivery.deleteMany({ where });
    await owner.event.deleteMany({ where });
    await owner.rawEvent.deleteMany({ where: { source: where } });
    await owner.subscription.deleteMany({ where });
    await owner.destination.deleteMany({ where });
    await owner.source.deleteMany({ where });
    await owner.project.deleteMany({ where: { id: { in: projectIds } } });
    await owner.user.deleteMany({ where: { id: { in: userIds } } });
    await owner.$disconnect();
    await svc.$disconnect();
  });

  it('5 công cụ khai destructiveHint; ba công cụ lưu trữ nói rõ không hoàn tác; không có công cụ xoá project', async () => {
    const { tools } = await (await connect((await mint(alice, 'full')).token)).listTools();
    const destructive = tools.filter((t) => t.annotations?.destructiveHint);
    expect(destructive.map((t) => t.name).sort()).toEqual([...NAMES].sort());
    for (const t of destructive) {
      expect([t.name, t.annotations?.readOnlyHint]).toEqual([t.name, false]);
      expect([t.name, /IRREVERSIBLE/.test(t.description!)]).toEqual([t.name, t.name.startsWith('archive_')]);
    }
    expect(tools.some((t) => /(delete|archive)_project/.test(t.name))).toBe(false);
  });

  it('developer dựng rồi gỡ: xoá / lưu trữ được, biến khỏi danh sách, mỗi thao tác một dòng audit mang tokenId', async () => {
    const t = await mint(dev, 'full');
    const c = await connect(t.token);
    const a = await route(P);
    const b = await route(P);
    const d = await route(P);
    const e = await route(P);
    const before = (await audit(P)).length;

    expect((await call(c, 'delete_subscription', { projectId: P, subscriptionId: a.subscriptionId, reason: 'nhầm' })).json).toEqual({ deleted: true, id: a.subscriptionId });
    expect((await call(c, 'delete_destination', { projectId: P, destinationId: a.destinationId })).json).toEqual({ deleted: true, id: a.destinationId });
    const src = await call(c, 'archive_source', { projectId: P, sourceId: b.sourceId });
    expect(src.json).toMatchObject({ archived: true, id: b.sourceId, archivedSubscriptionIds: [b.subscriptionId] });
    const dst = await call(c, 'archive_destination', { projectId: P, destinationId: d.destinationId });
    expect(dst.json).toMatchObject({ archived: true, id: d.destinationId, archivedSubscriptionIds: [d.subscriptionId] });
    expect((await call(c, 'archive_subscription', { projectId: P, subscriptionId: e.subscriptionId })).json).toMatchObject({ archived: true, id: e.subscriptionId });

    const ids = async (tool: string) => (await call(c, tool, { projectId: P })).json.map((x: any) => x.id);
    expect(await ids('list_sources')).not.toContain(b.sourceId);
    const destinations = await ids('list_destinations');
    expect([destinations.includes(a.destinationId), destinations.includes(d.destinationId)]).toEqual([false, false]);
    const subs = await ids('list_subscriptions');
    for (const r of [a, b, d, e]) expect(subs).not.toContain(r.subscriptionId);

    const rows = (await audit(P)).slice(before);
    expect(rows.map((r) => [r.action, r.entityId, r.actor, (r.metadata as any).tokenId])).toEqual([
      ['subscription.delete', a.subscriptionId, dev, t.id],
      ['destination.delete', a.destinationId, dev, t.id],
      ['source.archive', b.sourceId, dev, t.id],
      ['destination.archive', d.destinationId, dev, t.id],
      ['subscription.archive', e.subscriptionId, dev, t.id],
    ]);
    expect(rows[0].reason).toBe('nhầm');
    expect(JSON.stringify(rows.map((r) => [r.reason, r.metadata]))).not.toContain(t.token);

    // Lưu trữ lần hai: không còn "tồn tại".
    for (const [tool, args] of [
      ['archive_source', { sourceId: b.sourceId }],
      ['archive_destination', { destinationId: d.destinationId }],
      ['archive_subscription', { subscriptionId: e.subscriptionId }],
    ] as const) {
      expect([tool, (await call(c, tool, { projectId: P, ...args })).json.error]).toEqual([tool, 'not_found']);
    }
  });

  it('còn lịch sử giao / còn subscription -> conflict y như console, không xoá, không audit', async () => {
    const { token } = await mint(alice, 'full');
    const c = await connect(token);
    const r = await route(P, true);
    const before = (await audit(P)).length;
    for (const [tool, args, method, path] of calls(r).slice(0, 2)) {
      const viaMcp = await call(c, tool, { projectId: P, ...args });
      const viaRest = await rest(token, method, path, P);
      expect([tool, viaRest.status, viaMcp.isError, viaMcp.json.error, viaMcp.json.detail]).toEqual([tool, 409, true, viaRest.body.error, viaRest.body.detail]);
    }
    await untouched(r);
    expect((await audit(P)).length).toBe(before);
  });

  it('token chỉ đọc và viewer bị từ chối ở cả 5 công cụ, cùng mã lỗi như console, không ghi gì', async () => {
    const r = await route(P);
    const before = (await audit(P)).length;
    for (const [userId, access, error] of [
      [alice, 'read', 'token_read_only'],
      [vic, 'full', 'missing_scope'],
    ] as const) {
      const { token } = await mint(userId, access);
      const c = await connect(token);
      for (const [tool, args, method, path] of calls(r)) {
        const viaMcp = await call(c, tool, { projectId: P, ...args });
        const viaRest = await rest(token, method, path, P);
        expect([tool, viaRest.status, viaRest.body.error]).toEqual([tool, 403, error]);
        expect([tool, viaMcp.isError, viaMcp.json.error]).toEqual([tool, true, error]);
      }
    }
    await untouched(r);
    expect((await audit(P)).length).toBe(before);
  });

  it('id của project khác -> not_found (dưới projectId của mình lẫn của họ), không đụng gì', async () => {
    const c = await connect((await mint(alice, 'full')).token);
    const theirs = await route(OTHER);
    for (const projectId of [P, OTHER]) {
      for (const [tool, args] of calls(theirs)) {
        const r = await call(c, tool, { projectId, ...args });
        expect([tool, r.isError, r.json.error]).toEqual([tool, true, 'not_found']);
      }
    }
    await untouched(theirs);
    expect(await audit(OTHER)).toEqual([]);
  });

  it('id méo -> not_found; NUL ở id hay reason -> bad_request; reason có NUL không bao giờ thành internal_error và không làm bẩn audit', async () => {
    const c = await connect((await mint(alice, 'full')).token);
    const r = await route(P);
    for (const [tool, args] of calls({ sourceId: 'a\u0000b', destinationId: 'khong-phai-uuid', subscriptionId: "1' OR '1'='1" })) {
      const got = await call(c, tool, { projectId: P, ...args });
      // NUL bị chặn trước handler, như mọi công cụ khác; id méo còn lại do handler trả not_found.
      expect([tool, got.json.error]).toEqual([tool, Object.values(args).includes('a\u0000b') ? 'bad_request' : 'not_found']);
    }
    // delete_destination / delete_subscription bị chặn bởi conflict trước khi đọc reason — thử trên đường đi riêng.
    for (const [tool, args] of [calls(r)[0], calls(r)[2], calls(await route(P))[3], calls(await route(P))[4]]) {
      const got = await call(c, tool, { projectId: P, ...args, reason: 'a\u0000b' });
      expect([tool, got.isError, got.json.error, got.json.field]).toEqual([tool, true, 'bad_request', 'reason']);
    }
    await untouched(r);
  });

  it('archive_source đòi CẢ manage:endpoints như console (scope thứ hai handler tự kiểm)', async () => {
    const tool = REMOVE_TOOLS.find((t) => t.name === 'archive_source')!;
    const principal: any = { kind: 'user', id: alice, scopes: ['read:project', 'manage:sources'] };
    await expect(tool.run(new ApiController(svc), P, { sourceId: randomUUID() }, principal, {} as McpDeps)).rejects.toMatchObject({ response: { error: 'missing_scope', required: 'manage:endpoints' } });
  });
});

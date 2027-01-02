import { randomUUID } from 'crypto';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { installBigIntJson } from '@hub/common';
import { PrismaService } from '@hub/database';
import { describeDb, newTestPrisma } from '../../../libs/database/test/support/test-db';
import { ApiController } from '../src/modules/api/api.controller';
import { AUTH_CONFIG, loadAuthConfig } from '../src/modules/auth/auth-config';
import { SessionGuard } from '../src/modules/auth/session.guard';
import { sha256Hex } from '../src/modules/auth/tokens';
import { ProjectScopeGuard } from '../src/modules/console/project-scope.guard';
import { ProjectsController } from '../src/modules/console/projects.controller';
import { installErrorHandling } from '../src/modules/errors/install';
import { McpController } from '../src/modules/mcp/mcp.controller';

const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });

// Story 5–8: MỌI công cụ ghi kèm đối số đủ qua kiểm đầu vào (thiếu projectId) — một danh sách cho mọi kiểm tra bên dưới.
const NIL = '00000000-0000-0000-0000-000000000000';
const WRITE_ARGS: Record<string, Record<string, unknown>> = {
  replay_delivery: { deliveryId: NIL },
  create_project: { slug: 'mcp-refused', name: 'x' },
  create_source: { provider: 'github', name: 'x' },
  create_endpoint: { name: 'x', url: 'http://example.test/', eventTypes: ['a.b'] },
  create_subscription: { destinationId: NIL, name: 'x', eventTypes: ['a.b'] },
  set_subscription_active: { subscriptionId: NIL, active: false },
  send_test_event: { type: 'order.created', data: {} },
  delete_subscription: { subscriptionId: NIL },
  delete_destination: { destinationId: NIL },
  archive_source: { sourceId: NIL },
  archive_destination: { destinationId: NIL },
  archive_subscription: { subscriptionId: NIL },
};
const WRITE_TOOLS = Object.keys(WRITE_ARGS);
const READ_TOOLS = [
  'get_event',
  'get_overview',
  'inspect_source',
  'list_deliveries',
  'list_destinations',
  'list_dlq',
  'list_events',
  'list_projects',
  'list_sources',
  'list_subscriptions',
];

describeDb('/mcp — công cụ đọc (story 4, Postgres, MCP client thật qua HTTP)', () => {
  installBigIntJson(); // như main.ts
  const owner = newTestPrisma('owner');
  const svc = new PrismaService();
  const run = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  const projectIds: string[] = [];
  const clients: Client[] = [];
  let app: INestApplication;
  let base = '';

  async function user(tag: string, over: { isOperator?: boolean } = {}) {
    const u = await owner.user.create({ data: { email: `mcp-${tag}-${run}@test.vn`, name: tag, emailVerifiedAt: new Date(), isOperator: !!over.isOperator } });
    userIds.push(u.id);
    return u.id;
  }

  async function mint(userId: string, access: 'read' | 'full', over: { expiresAt?: Date; revokedAt?: Date } = {}) {
    const token = `whp_${Buffer.from(sha256Hex(randomUUID()), 'hex').toString('base64url')}`;
    const row = await owner.personalAccessToken.create({
      data: { userId, name: 't', tokenPrefix: token.slice(0, 12), tokenHash: sha256Hex(token), access, ...over },
    });
    return { token, id: row.id };
  }

  async function project(tag: string, members: [string, 'owner' | 'developer' | 'viewer'][]) {
    const id = randomUUID();
    await owner.project.create({ data: { id, slug: `mcp-${tag}-${run}`, name: tag, environment: 'test' } });
    for (const [userId, role] of members) await owner.projectMember.create({ data: { tenantId: id, userId, role } });
    projectIds.push(id);
    return id;
  }

  /** CAP-4: source + sự kiện + đích trả 503 hết lượt (DEAD), kèm một dòng raw để inspect. */
  async function seed(tenantId: string, tag: string) {
    const source = await owner.source.create({ data: { tenantId, provider: 'github', name: `src-${tag}`, sourceKey: `mcp-${tag}-${run}` } });
    const raw = await owner.rawEvent.create({
      data: { sourceId: source.id, idempotencyKey: `mcp:${tag}:${run}`, headers: {}, body: { hello: tag }, bodyRaw: Buffer.from('{}'), signatureValid: true },
    });
    const destination = await owner.destination.create({
      data: { tenantId, name: `dst-${tag}`, type: 'webhook', configEncrypted: 'CIPHER-CONFIG', signingSecretEncrypted: 'CIPHER-SIGN' },
    });
    const sub = await owner.subscription.create({ data: { tenantId, destinationId: destination.id, name: `sub-${tag}`, eventTypes: ['t.x'] } });
    const eventId = `MC${run}${randomUUID().slice(0, 12)}`;
    await owner.event.create({
      data: { id: eventId, tenantId, sourceId: source.id, rawEventId: raw.id, idempotencyKey: `mcp:${eventId}`, correlationId: randomUUID(), type: 't.x', source: 'test', data: { tag } },
    });
    const delivery = await owner.delivery.create({ data: { tenantId, eventId, subscriptionId: sub.id, status: 'DEAD', attemptCount: 2, lastError: 'HTTP 503' } });
    for (const attemptNo of [1, 2]) await owner.deliveryAttempt.create({ data: { deliveryId: delivery.id, attemptNo, responseStatus: 503, responseBody: 'down', durationMs: 5 } });
    return { sourceId: source.id, destinationId: destination.id, eventId, deliveryId: delivery.id };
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

  /** Cùng route console, cùng token — chuẩn đối chiếu "không hơn không kém". */
  async function rest(token: string, path: string) {
    const res = await fetch(`${base}/api/v1/${path}`, { headers: { authorization: `Bearer ${token}` } });
    return { status: res.status, body: (await res.json()) as any };
  }

  async function post(body: unknown, authorization?: string) {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(authorization ? { authorization } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as any, text };
  }

  let alice = '';
  let vic = '';
  let bob = '';
  let P = '';
  let OTHER = '';
  let mine: Awaited<ReturnType<typeof seed>>;
  let theirs: Awaited<ReturnType<typeof seed>>;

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
    bob = await user('bob');
    P = await project('p', [[alice, 'owner'], [vic, 'viewer']]);
    OTHER = await project('other', [[bob, 'owner']]);
    mine = await seed(P, 'p');
    theirs = await seed(OTHER, 'other');
  }, 60_000);

  afterAll(async () => {
    for (const c of clients) await c.close();
    await app?.close();
    const where = { tenantId: { in: projectIds } };
    await owner.auditLog.deleteMany({ where });
    await owner.delivery.deleteMany({ where });
    await owner.event.deleteMany({ where });
    await owner.subscription.deleteMany({ where });
    await owner.destination.deleteMany({ where });
    await owner.source.deleteMany({ where });
    await owner.project.deleteMany({ where: { id: { in: projectIds } } });
    await owner.user.deleteMany({ where: { id: { in: userIds } } });
    await owner.$disconnect();
    await svc.$disconnect();
  });

  it('thiếu / sai / hết hạn / thu hồi token -> 401 invalid_token có fix; cookie không thay được token', async () => {
    const expired = await mint(alice, 'full', { expiresAt: new Date(Date.now() - 1000) });
    const revoked = await mint(alice, 'full', { revokedAt: new Date() });
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    for (const auth of [undefined, 'Bearer hk_test_abc', `Bearer whp_${'A'.repeat(43)}`, `Bearer ${expired.token}`, `Bearer ${revoked.token}`]) {
      const r = await post(list, auth);
      expect([auth, r.status, r.body.error]).toEqual([auth, 401, 'invalid_token']);
      expect(r.body.fix).toMatch(/Bearer whp_/);
    }
    await expect(connect(revoked.token)).rejects.toThrow();
  });

  it('kết nối và liệt kê ĐÚNG các công cụ: đọc khai readOnlyHint, công cụ ghi khai ngược lại', async () => {
    const c = await connect((await mint(alice, 'full')).token);
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort());
    for (const t of tools) {
      expect([t.name, t.annotations?.readOnlyHint]).toEqual([t.name, !WRITE_TOOLS.includes(t.name)]);
      expect([t.name, !!t.annotations?.destructiveHint]).toEqual([t.name, /^(delete|archive)_/.test(t.name)]);
    }
  });

  it('mỗi công cụ trả ĐÚNG bằng route console cho cùng token (token đọc, owner và viewer)', async () => {
    const cases: [string, Record<string, unknown>, string][] = [
      ['list_projects', {}, 'projects'],
      ['list_projects', { include: 'stats' }, 'projects?include=stats'],
      ['get_overview', { projectId: P }, `overview?projectId=${P}`],
      ['list_events', { projectId: P }, `events?projectId=${P}`],
      ['list_events', { projectId: P, after: '0', limit: 1 }, `events?projectId=${P}&after=0&limit=1`],
      ['get_event', { projectId: P, eventId: mine.eventId }, `events/${mine.eventId}?projectId=${P}`],
      ['list_deliveries', { projectId: P }, `deliveries?projectId=${P}`],
      ['list_deliveries', { projectId: P, status: 'DEAD', code: '5xx', destination: mine.destinationId, limit: 5 }, `deliveries?projectId=${P}&status=DEAD&code=5xx&destination=${mine.destinationId}&limit=5`],
      ['list_dlq', { projectId: P }, `dlq?projectId=${P}`],
      ['list_sources', { projectId: P }, `sources?projectId=${P}`],
      ['inspect_source', { projectId: P, sourceId: mine.sourceId }, `sources/${mine.sourceId}/inspect?projectId=${P}`],
      ['list_destinations', { projectId: P }, `destinations?projectId=${P}`],
      ['list_subscriptions', { projectId: P }, `subscriptions?projectId=${P}`],
    ];
    expect([...new Set(cases.map((c) => c[0]))].sort()).toEqual(READ_TOOLS);
    for (const userId of [alice, vic]) {
      const { token } = await mint(userId, 'read');
      const c = await connect(token);
      for (const [tool, args, path] of cases) {
        const got = await call(c, tool, args);
        const want = await rest(token, path);
        expect([tool, want.status, got.isError]).toEqual([tool, 200, false]);
        expect([tool, got.json]).toEqual([tool, want.body]);
        expect([tool, /CIPHER-/.test(got.text)]).toEqual([tool, false]);
      }
    }
  }, 60_000);

  it('CAP-4: chỉ bằng công cụ MCP tìm ra sự kiện, đích, mã 503 và các lần thử', async () => {
    const c = await connect((await mint(alice, 'read')).token);
    const project = (await call(c, 'list_projects')).json.find((p: any) => p.id === P);
    const dead = (await call(c, 'list_dlq', { projectId: project.id })).json.items;
    expect(dead.map((d: any) => d.id)).toEqual([mine.deliveryId]);
    const event = (await call(c, 'get_event', { projectId: project.id, eventId: dead[0].eventId })).json;
    expect(event.id).toBe(mine.eventId);
    expect(event.deliveries[0].subscription.destination).toMatchObject({ id: mine.destinationId, name: 'dst-p', hasSigningSecret: true });
    expect(event.deliveries[0].attempts.map((a: any) => [a.attemptNo, a.responseStatus])).toEqual([
      [1, 503],
      [2, 503],
    ]);
  });

  it('project của người khác và project không tồn tại trả CÙNG một lỗi (trừ requestId), ở mọi công cụ theo project', async () => {
    const c = await connect((await mint(alice, 'full')).token);
    const { tools } = await c.listTools();
    const strip = (r: { json: any }) => ({ ...r.json, requestId: undefined });
    for (const t of tools.filter((x) => x.name !== 'list_projects' && x.name !== 'create_project')) {
      const extra = t.name === 'get_event' ? { eventId: theirs.eventId } : t.name === 'inspect_source' ? { sourceId: theirs.sourceId } : t.name === 'replay_delivery' ? { deliveryId: theirs.deliveryId } : {};
      const other = await call(c, t.name, { ...WRITE_ARGS[t.name], ...extra, projectId: OTHER });
      const none = await call(c, t.name, { ...WRITE_ARGS[t.name], ...extra, projectId: randomUUID() });
      expect([t.name, other.isError, other.json.error]).toEqual([t.name, true, 'not_found']);
      expect([t.name, strip(other)]).toEqual([t.name, strip(none)]);
      expect(other.json.fix).toMatch(/list_projects/);
      expect(other.text).not.toContain('other');
    }
  });

  it('id tài nguyên của project khác dưới projectId của mình -> not_found, không lộ dữ liệu', async () => {
    const c = await connect((await mint(alice, 'full')).token);
    for (const [tool, args] of [
      ['get_event', { eventId: theirs.eventId }],
      ['inspect_source', { sourceId: theirs.sourceId }],
    ] as const) {
      const r = await call(c, tool, { projectId: P, ...args });
      expect([tool, r.isError, r.json.error]).toEqual([tool, true, 'not_found']);
    }
    const filtered = await call(c, 'list_deliveries', { projectId: P, destination: theirs.destinationId });
    expect(filtered.json.items).toEqual([]);
    expect((await call(c, 'list_deliveries', { projectId: P })).json.items.map((d: any) => d.id)).toEqual([mine.deliveryId]);
  });

  it('operator dùng token KHÔNG thấy project mình không là thành viên', async () => {
    const op = await user('op', { isOperator: true });
    const c = await connect((await mint(op, 'full')).token);
    expect((await call(c, 'list_projects')).json).toEqual([]);
    const r = await call(c, 'get_overview', { projectId: P });
    expect([r.isError, r.json.error]).toEqual([true, 'not_found']);
  });

  it('bị gỡ khỏi project -> lời gọi kế tiếp mất quyền; token thu hồi giữa phiên -> lỗi', async () => {
    const eve = await user('eve');
    await owner.projectMember.create({ data: { tenantId: P, userId: eve, role: 'viewer' } });
    const t = await mint(eve, 'read');
    const c = await connect(t.token);
    expect((await call(c, 'get_overview', { projectId: P })).isError).toBe(false);
    await owner.projectMember.deleteMany({ where: { tenantId: P, userId: eve } });
    expect((await call(c, 'get_overview', { projectId: P })).json.error).toBe('not_found');
    await owner.personalAccessToken.update({ where: { id: t.id }, data: { revokedAt: new Date() } });
    await expect(call(c, 'list_projects')).rejects.toThrow();
  });

  it('lỗi tham số nói rõ trường sai; tham số lạ / thiếu bị từ chối chứ không bị bỏ qua', async () => {
    const c = await connect((await mint(alice, 'read')).token);
    const bad = await call(c, 'list_deliveries', { projectId: P, from: 'hom-qua' });
    expect([bad.isError, bad.json.error, bad.json.field]).toEqual([true, 'bad_request', 'from']);
    expect(bad.json.fix).toBeTruthy();
    for (const [args, name] of [
      [{ projectId: P, destinationId: mine.destinationId }, 'destinationId'],
      [{}, 'projectId'],
    ] as const) {
      const r = await call(c, 'list_deliveries', args);
      expect([name, r.isError, r.text.includes(name)]).toEqual([name, true, true]);
    }
  });

  it('token chỉ đọc và viewer (token toàn quyền) bị từ chối ở MỌI công cụ ghi; không dòng nào trong DB đổi', async () => {
    const snapshot = async () => {
      const where = { tenantId: P };
      return [
        await owner.projectMember.count({ where: { userId: { in: [alice, vic] } } }),
        await owner.source.count({ where: { ...where, archivedAt: null } }),
        await owner.destination.count({ where: { ...where, archivedAt: null } }),
        await owner.subscription.count({ where: { ...where, archivedAt: null, isActive: true } }),
        await owner.event.count({ where }),
        await owner.delivery.count({ where }),
        await owner.auditLog.count({ where }),
      ];
    };
    const before = await snapshot();
    const read = await connect((await mint(alice, 'read')).token);
    const viewer = await connect((await mint(vic, 'full')).token);
    for (const [name, args] of Object.entries(WRITE_ARGS)) {
      const ro = await call(read, name, name === 'create_project' ? args : { projectId: P, ...args });
      expect([name, ro.isError, ro.json?.error]).toEqual([name, true, 'token_read_only']);
      if (name === 'create_project') continue; // không thuộc project nào: viewer ở P vẫn tạo được project của mình
      const v = await call(viewer, name, { projectId: P, ...args });
      expect([name, v.isError, v.json?.error]).toEqual([name, true, 'missing_scope']);
    }
    await call(read, 'list_dlq', { projectId: P });
    expect(await snapshot()).toEqual(before);
  });

  it('review story 4 #1: limit quảng bá = trần thật của console (deliveries/dlq 50, events 100) — không cắt lặng lẽ', async () => {
    const c = await connect((await mint(alice, 'read')).token);
    const { tools } = await c.listTools();
    const max = (name: string) => (tools.find((t) => t.name === name)!.inputSchema.properties as any).limit.maximum;
    expect([max('list_deliveries'), max('list_dlq'), max('list_events')]).toEqual([50, 50, 100]);

    const big = await project('big', [[alice, 'owner']]);
    const first = await seed(big, 'big');
    const sub = (await owner.delivery.findUnique({ where: { id: first.deliveryId } }))!.subscriptionId;
    const source = first.sourceId;
    for (let i = 0; i < 55; i++) {
      const eventId = `MB${run}${i}`;
      const raw = await owner.rawEvent.create({ data: { sourceId: source, idempotencyKey: `mcp:big:${i}:${run}`, headers: {}, body: {}, bodyRaw: Buffer.from('{}'), signatureValid: true } });
      await owner.event.create({ data: { id: eventId, tenantId: big, sourceId: source, rawEventId: raw.id, idempotencyKey: `mcp:${eventId}`, correlationId: randomUUID(), type: 't.x', source: 'test', data: {} } });
      await owner.delivery.create({ data: { tenantId: big, eventId, subscriptionId: sub, status: 'DEAD', attemptCount: 6, lastError: 'HTTP 503' } });
    }
    for (const tool of ['list_deliveries', 'list_dlq']) {
      expect([tool, (await call(c, tool, { projectId: big, limit: 50 })).json.items.length]).toEqual([tool, 50]);
      const over = await call(c, tool, { projectId: big, limit: 51 });
      expect([tool, over.isError, over.text.includes('limit')]).toEqual([tool, true, true]);
    }
  }, 60_000);

  it('review story 4 #3: ký tự NUL trong bất kỳ tham số chuỗi nào -> lỗi kiểm đầu vào, không bao giờ internal_error', async () => {
    const c = await connect((await mint(alice, 'full')).token);
    const { tools } = await c.listTools();
    const valid: Record<string, string> = { projectId: P, eventId: mine.eventId, sourceId: mine.sourceId, deliveryId: mine.deliveryId };
    for (const t of tools) {
      const schema = t.inputSchema as { properties?: Record<string, { type?: string }>; required?: string[] };
      const base = { ...WRITE_ARGS[t.name], ...Object.fromEntries((schema.required ?? []).filter((k) => valid[k]).map((k) => [k, valid[k]])) };
      for (const [key, prop] of Object.entries(schema.properties ?? {})) {
        if (prop.type !== 'string') continue;
        const r = await call(c, t.name, { ...base, [key]: `${valid[key] ?? 'x'}\u0000` });
        expect([t.name, key, r.json?.error ?? null]).not.toEqual([t.name, key, 'internal_error']);
      }
    }
    for (const [tool, args, field] of [
      ['get_event', { eventId: 'a\u0000b' }, 'eventId'],
      ['list_events', { before: 'a\u0000b' }, 'before'],
      ['list_events', { after: 'a\u0000b' }, 'after'],
    ] as const) {
      const r = await call(c, tool, { projectId: P, ...args });
      expect([tool, r.isError, r.json.error, r.json.field]).toEqual([tool, true, 'bad_request', field]);
    }
    // Chữ "\u0000" viết ra (6 ký tự thường) không phải ký tự NUL.
    expect((await call(c, 'get_event', { projectId: P, eventId: 'a\\u0000b' })).json.error).toBe('not_found');
  });

  it('review story 4 #3 (console): cùng tham số NUL ở route console -> 400 bad_request, không 500', async () => {
    const { token } = await mint(alice, 'read');
    for (const [path, field] of [
      [`events/a%00b?projectId=${P}`, 'eventId'],
      [`events?projectId=${P}&before=a%00b`, 'before'],
      [`events?projectId=${P}&after=a%00b`, 'after'],
    ]) {
      const r = await rest(token, path);
      expect([path, r.status, r.body.error, r.body.field]).toEqual([path, 400, 'bad_request', field]);
    }
  });

  it('review story 4 #2: Origin lạ -> 403 (kể cả token đúng); Origin được cấu hình và client không gửi Origin -> chạy', async () => {
    const { token } = await mint(alice, 'read');
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    const saved = { web: process.env.WEB_PUBLIC_URL, cors: process.env.CORS_ORIGINS };
    const send = async (origin: string | undefined, method = 'POST', auth: string | undefined = `Bearer ${token}`) => {
      const res = await fetch(`${base}/mcp`, {
        method,
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(auth ? { authorization: auth } : {}),
          ...(origin !== undefined ? { origin } : {}),
        },
        ...(method === 'POST' ? { body: JSON.stringify(list) } : {}),
      });
      return { status: res.status, body: JSON.parse((await res.text()) || 'null') };
    };
    try {
      process.env.WEB_PUBLIC_URL = 'https://console.example.test/';
      process.env.CORS_ORIGINS = 'http://localhost:6274';
      for (const ok of [undefined, 'https://console.example.test', 'http://localhost:6274']) expect([ok, (await send(ok)).status]).toEqual([ok, 200]);
      for (const bad of ['https://evil.example.test', 'http://console.example.test', 'https://console.example.test.evil.test', 'null']) {
        const r = await send(bad);
        expect([bad, r.status, r.body.error]).toEqual([bad, 403, 'forbidden']);
      }
      expect((await send('https://evil.example.test', 'POST', undefined)).status).toBe(403);
      expect((await send('https://evil.example.test', 'GET')).status).toBe(403);
      delete process.env.WEB_PUBLIC_URL;
      delete process.env.CORS_ORIGINS;
      // Chưa cấu hình origin nào: đóng mặc định với trình duyệt, client không phải trình duyệt vẫn chạy.
      expect((await send('http://localhost:3000')).status).toBe(403);
      expect((await send(undefined)).status).toBe(200);
    } finally {
      for (const [k, v] of [['WEB_PUBLIC_URL', saved.web], ['CORS_ORIGINS', saved.cors]] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('transport không trạng thái: GET/DELETE -> 405, batch JSON-RPC -> 400, JSON hỏng -> 400', async () => {
    const { token } = await mint(alice, 'read');
    for (const method of ['GET', 'DELETE']) {
      const res = await fetch(`${base}/mcp`, { method, headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' } });
      expect([method, res.status, res.headers.get('allow')]).toEqual([method, 405, 'POST']);
    }
    const one = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    expect((await post([one, { ...one, id: 2 }], `Bearer ${token}`)).status).toBe(400);
    expect((await post('{', `Bearer ${token}`)).status).toBe(400);
  });
});

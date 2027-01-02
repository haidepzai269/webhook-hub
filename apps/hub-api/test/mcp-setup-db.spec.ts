import { createHmac, randomUUID } from 'crypto';
import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { JwtModule } from '@nestjs/jwt';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { installBigIntJson, logger } from '@hub/common';
import { swHeaders } from '@hub/crypto';
import { PrismaService } from '@hub/database';
import { describeDb, newTestPrisma } from '../../../libs/database/test/support/test-db';
import { CircuitBreakerService } from '../../hub-worker/src/circuit/circuit-breaker.service';
import { DeliveryConsumer } from '../../hub-worker/src/consumers/delivery.consumer';
import { NormalizeConsumer } from '../../hub-worker/src/consumers/normalize.consumer';
import { configureBodyParsers } from '../src/body-parsers';
import { ApiController } from '../src/modules/api/api.controller';
import { AUTH_CONFIG, loadAuthConfig } from '../src/modules/auth/auth-config';
import { SessionGuard } from '../src/modules/auth/session.guard';
import { sha256Hex } from '../src/modules/auth/tokens';
import { ConsoleEndpointsController } from '../src/modules/console/endpoints.controller';
import { ProjectScopeGuard } from '../src/modules/console/project-scope.guard';
import { PROJECT_LIMIT_VERIFIED, ProjectsController } from '../src/modules/console/projects.controller';
import { installErrorHandling } from '../src/modules/errors/install';
import { IngestController } from '../src/modules/ingest/ingest.controller';
import { IngestService } from '../src/modules/ingest/ingest.service';
import { McpController } from '../src/modules/mcp/mcp.controller';
import { EndpointVerifier } from '../src/modules/service-api/endpoint-verifier';

const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });
const SETUP_TOOLS = ['create_project', 'create_source', 'create_endpoint', 'create_subscription', 'set_subscription_active'];
/** Secret provider GIẢ, cố ý lộ liễu (gitleaks). */
const FAKE_SOURCE_SECRET = 'fake-source-secret-for-tests';

// Ingest chỉ cần Redis "đường tắt" — giả, Postgres là trọng tài (BB-2).
const redisStub: any = { checkRateLimit: async () => true, getIdempotencyKey: async () => null, setIdempotencyKey: async () => undefined };

describeDb('/mcp — công cụ dựng đường đi (story 6, CAP-6; Postgres, MCP client thật qua HTTP)', () => {
  installBigIntJson(); // như main.ts
  process.env.MASTER_KEY = process.env.MASTER_KEY || 'test-master-key-at-least-32-characters!!';
  const owner = newTestPrisma('owner');
  const svc = new PrismaService();
  const run = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  const clients: Client[] = [];
  const logged: string[] = [];
  let app: NestExpressApplication & INestApplication;
  let base = '';

  let destinationServer: http.Server;
  let destinationUrl = '';
  const received: { headers: http.IncomingHttpHeaders; body: string }[] = [];
  const savedEnv = process.env.NODE_ENV;

  async function user(tag: string, over: { emailVerifiedAt?: Date | null } = {}) {
    const u = await owner.user.create({ data: { email: `mcps-${tag}-${run}@test.vn`, name: tag, emailVerifiedAt: new Date(), ...over } });
    userIds.push(u.id);
    return u.id;
  }

  async function mint(userId: string, access: 'read' | 'full') {
    const token = `whp_${Buffer.from(sha256Hex(randomUUID()), 'hex').toString('base64url')}`;
    const row = await owner.personalAccessToken.create({ data: { userId, name: 't', tokenPrefix: token.slice(0, 12), tokenHash: sha256Hex(token), access } });
    return { token, id: row.id };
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

  async function rest(token: string, method: string, path: string, body?: unknown) {
    const res = await fetch(`${base}/api/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as any };
  }

  const audits = (tenantId: string) => owner.auditLog.findMany({ where: { tenantId }, orderBy: { id: 'asc' } });
  const counts = async (tenantId: string) => [
    await owner.source.count({ where: { tenantId } }),
    await owner.destination.count({ where: { tenantId } }),
    await owner.subscription.count({ where: { tenantId } }),
    (await audits(tenantId)).filter((a) => a.action !== 'project.created').length,
  ];

  /** Project riêng, thành viên cho sẵn — dựng thẳng bằng owner, không qua công cụ đang được test. */
  async function project(tag: string, members: [string, 'owner' | 'developer' | 'viewer'][]) {
    const id = randomUUID();
    await owner.project.create({ data: { id, slug: `mcps-${tag}-${run}`, name: tag, environment: 'test' } });
    for (const [userId, role] of members) await owner.projectMember.create({ data: { tenantId: id, userId, role } });
    return id;
  }

  beforeAll(async () => {
    @Module({
      imports: [JwtModule.register({})],
      controllers: [McpController, ApiController, ProjectsController, ConsoleEndpointsController, IngestController],
      providers: [
        { provide: PrismaService, useValue: svc },
        { provide: AUTH_CONFIG, useValue: cfg },
        { provide: IngestService, useFactory: () => new IngestService(svc, redisStub) },
        EndpointVerifier,
        SessionGuard,
        ProjectScopeGuard,
      ],
    })
    class TestModule {}
    app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false, rawBody: true });
    installErrorHandling(app);
    configureBodyParsers(app);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');

    destinationServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const challenge = JSON.parse(body).challenge;
        if (!challenge) received.push({ headers: req.headers, body });
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(challenge ? { challenge } : { ok: true }));
      });
    });
    await new Promise<void>((r) => destinationServer.listen(0, '127.0.0.1', r));
    destinationUrl = `http://127.0.0.1:${(destinationServer.address() as AddressInfo).port}/hook`;
    (process.env as Record<string, string>).NODE_ENV = 'development'; // SSRF guard: đích thử nằm ở 127.0.0.1
    for (const level of ['fatal', 'error', 'warn', 'info', 'debug'] as const) {
      jest.spyOn(logger, level).mockImplementation(((...a: unknown[]) => void logged.push(JSON.stringify(a, (_k, v) => (v instanceof Error ? `${v.message} ${v.stack}` : v)))) as any);
    }
  }, 60_000);

  afterAll(async () => {
    jest.restoreAllMocks();
    (process.env as Record<string, string | undefined>).NODE_ENV = savedEnv;
    for (const c of clients) await c.close();
    await app?.close();
    destinationServer?.close();
    const projectIds = (await owner.projectMember.findMany({ where: { userId: { in: userIds } } })).map((m) => m.tenantId);
    const where = { tenantId: { in: projectIds } };
    await owner.deliveryAttempt.deleteMany({ where: { delivery: where } });
    await owner.outbox.deleteMany({ where: { OR: projectIds.map((id) => ({ payload: { path: ['tenantId'], equals: id } })) } });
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
  }, 60_000);

  it('năm công cụ khai là công cụ ghi; set_subscription_active CHỈ nhận projectId, subscriptionId, active', async () => {
    const c = await connect((await mint(await user('list'), 'full')).token);
    const { tools } = await c.listTools();
    for (const name of SETUP_TOOLS) {
      const tool = tools.find((t) => t.name === name);
      expect([name, tool?.annotations?.readOnlyHint]).toEqual([name, false]);
    }
    const toggle = tools.find((t) => t.name === 'set_subscription_active')!.inputSchema as any;
    expect(Object.keys(toggle.properties).sort()).toEqual(['active', 'projectId', 'subscriptionId']);
    expect(toggle.additionalProperties).toBe(false);
  }, 60_000);

  it('E2E CAP-6: tài khoản chưa có project -> dựng xong bằng MCP, webhook vào source tới đích ký bằng secret trả về; secret không vào log/audit', async () => {
    const userId = await user('e2e');
    const t = await mint(userId, 'full');
    const c = await connect(t.token);
    logged.length = 0;

    const created = await call(c, 'create_project', { slug: `mcps-e2e-${run}`, name: 'Agent shop' });
    expect([created.isError, created.json.environment]).toEqual([false, 'test']);
    const projectId: string = created.json.id;

    const source = await call(c, 'create_source', {
      projectId,
      provider: 'generic',
      name: 'orders',
      secret: FAKE_SOURCE_SECRET,
      verificationConfig: { scheme: 'hmac', header: 'x-sig', idempotency: { header: 'x-id' }, eventType: 'order.paid' },
    });
    expect(source.isError).toBe(false);
    expect(source.text).not.toContain(FAKE_SOURCE_SECRET);
    expect(source.text).not.toContain('secretEncrypted');
    // Hub chỉ có localhost thì ingestUrl = null: agent vẫn phải biết đường dẫn (như list_sources).
    expect(source.json.webhookUrl).toMatch(/^\/hooks\/generic\//);

    const endpoint = await call(c, 'create_endpoint', { projectId, name: 'order service', url: destinationUrl, eventTypes: ['order.paid'], sourceIds: [source.json.id] });
    expect([endpoint.isError, endpoint.json.endpoint.verification]).toEqual([false, 'VERIFIED']);
    const secret: string = endpoint.json.signingSecret;
    expect(secret).toMatch(/^whsec_/);
    expect(endpoint.json.subscription).toMatchObject({ endpointId: endpoint.json.endpoint.id, eventTypes: ['order.paid'], sourceIds: [source.json.id], isActive: true });

    // Đúng một lần: không công cụ đọc nào trả lại secret.
    for (const tool of ['list_destinations', 'list_subscriptions', 'list_sources']) {
      expect((await call(c, tool, { projectId })).text).not.toContain(secret);
    }

    const body = JSON.stringify({ orderId: 'A1' });
    const ingest = await fetch(`${base}${source.json.webhookUrl}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-id': 'e1', 'x-sig': createHmac('sha256', FAKE_SOURCE_SECRET).update(body).digest('hex') },
      body,
    });
    expect(ingest.ok).toBe(true);

    const [raw] = await owner.outbox.findMany({ where: { payload: { path: ['tenantId'], equals: projectId } }, orderBy: { id: 'asc' } });
    const channel = { ack: jest.fn(), nack: jest.fn(), publish: jest.fn(), sendToQueue: jest.fn() };
    // Relay gắn `x-correlation-id` từ payload vào header AMQP — ở đây không có relay nên tự gắn.
    const message = (payload: any) => ({ content: Buffer.from(JSON.stringify(payload)), properties: { headers: { 'x-correlation-id': payload.correlationId } } }) as any;
    const normalizer = new NormalizeConsumer(svc);
    const breaker = new CircuitBreakerService(svc);
    const consumer = new DeliveryConsumer(svc, breaker);
    try {
      await normalizer.handleMessage(message(raw.payload), channel as any);
      const delivery = (await owner.delivery.findFirst({ where: { tenantId: projectId } }))!;
      const out = (await owner.outbox.findMany({ where: { payload: { path: ['deliveryId'], equals: delivery.id } } }))[0];
      await consumer.handleMessage(message(out.payload), channel as any);
      expect((await owner.delivery.findUnique({ where: { id: delivery.id } }))!.status).toBe('SUCCEEDED');
    } finally {
      (breaker as any).redis.disconnect();
      (consumer as any).redisPub.disconnect();
      (normalizer as any).redisPub?.disconnect();
    }
    expect(received).toHaveLength(1);
    const got = received[0];
    const signed = swHeaders(secret, String(got.headers['webhook-id']), got.body, Number(got.headers['webhook-timestamp']));
    expect(got.headers['webhook-signature']).toBe(signed['webhook-signature']);

    const rows = await audits(projectId);
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(['project.created', 'source.create', 'endpoint.create', 'subscription.create', 'endpoint.verified']));
    for (const r of rows) expect([r.action, (r.metadata as any)?.tokenId]).toEqual([r.action, t.id]);
    const everything = JSON.stringify(rows.map((r) => [r.actor, r.reason, r.metadata])) + logged.join('\n');
    for (const s of [secret, FAKE_SOURCE_SECRET, t.token]) expect(everything).not.toContain(s);
  }, 60_000);

  it('create_subscription + set_subscription_active: cùng kết quả/audit như console; chỉ đổi isActive', async () => {
    const userId = await user('toggle');
    const dev = await user('toggle-dev');
    const P = await project('toggle', [[userId, 'owner'], [dev, 'developer']]);
    const t = await mint(dev, 'full');
    const c = await connect(t.token);
    const ep = (await call(c, 'create_endpoint', { projectId: P, name: 'svc', url: destinationUrl, eventTypes: ['a.b'] })).json;

    const viaMcp = await call(c, 'create_subscription', { projectId: P, destinationId: ep.endpoint.id, name: 'second', eventTypes: ['c.d'] });
    const viaRest = await rest(t.token, 'POST', `subscriptions?projectId=${P}`, { destinationId: ep.endpoint.id, name: 'third', eventTypes: ['c.d'] });
    expect([viaMcp.isError, viaRest.status]).toEqual([false, 201]);
    expect(Object.keys(viaMcp.json).sort()).toEqual(Object.keys(viaRest.body).sort());
    expect(viaMcp.json).toMatchObject({ destinationId: ep.endpoint.id, name: 'second', eventTypes: ['c.d'], isActive: true });

    const off = await call(c, 'set_subscription_active', { projectId: P, subscriptionId: viaMcp.json.id, active: false });
    expect([off.isError, off.json.isActive, off.json.name, off.json.eventTypes]).toEqual([false, false, 'second', ['c.d']]);
    const on = await call(c, 'set_subscription_active', { projectId: P, subscriptionId: viaMcp.json.id, active: true });
    expect(on.json.isActive).toBe(true);

    // Trường của PATCH rộng hơn bị từ chối, không đổi gì.
    const extra = await call(c, 'set_subscription_active', { projectId: P, subscriptionId: viaMcp.json.id, active: false, name: 'hijack', eventTypes: ['*'], acceptUnverified: true });
    expect(extra.isError).toBe(true);
    expect(await owner.subscription.findUnique({ where: { id: viaMcp.json.id } })).toMatchObject({ isActive: true, name: 'second', eventTypes: ['c.d'], acceptUnverified: false });

    const updates = (await audits(P)).filter((a) => a.action === 'subscription.update');
    expect(updates.map((a) => [a.actor, (a.metadata as any).tokenId, (a.metadata as any).fields])).toEqual([
      [dev, t.id, ['isActive']],
      [dev, t.id, ['isActive']],
    ]);
  }, 60_000);

  it('token chỉ đọc và viewer (token toàn quyền) bị từ chối ở cả 5 công cụ, không ghi gì, không secret', async () => {
    const userId = await user('deny');
    const vic = await user('deny-vic');
    const P = await project('deny', [[userId, 'owner'], [vic, 'viewer']]);
    const writer = await connect((await mint(userId, 'full')).token);
    const ep = (await call(writer, 'create_endpoint', { projectId: P, name: 'svc', url: destinationUrl, eventTypes: ['a.b'] })).json;
    const before = await counts(P);
    const calls: [string, Record<string, unknown>][] = [
      ['create_source', { projectId: P, provider: 'github', name: 'x', secret: FAKE_SOURCE_SECRET }],
      ['create_endpoint', { projectId: P, name: 'x', url: destinationUrl, eventTypes: ['a.b'] }],
      ['create_subscription', { projectId: P, destinationId: ep.endpoint.id, name: 'x', eventTypes: ['a.b'] }],
      ['set_subscription_active', { projectId: P, subscriptionId: ep.subscription.id, active: false }],
    ];
    for (const [who, access, error] of [
      [userId, 'read', 'token_read_only'],
      [vic, 'full', 'missing_scope'],
    ] as const) {
      const c = await connect((await mint(who, access)).token);
      for (const [tool, args] of calls) {
        const r = await call(c, tool, args);
        expect([who === vic, tool, r.isError, r.json.error]).toEqual([who === vic, tool, true, error]);
        expect(r.text).not.toContain('whsec_');
      }
    }
    const reader = await connect((await mint(userId, 'read')).token);
    const denied = await call(reader, 'create_project', { slug: `mcps-ro-${run}`, name: 'x' });
    expect([denied.isError, denied.json.error]).toEqual([true, 'token_read_only']);
    expect(await owner.project.count({ where: { slug: `mcps-ro-${run}` } })).toBe(0);
    expect(await counts(P)).toEqual(before);
  }, 60_000);

  it('project của người khác -> not_found như project không tồn tại; id của project khác không dùng được', async () => {
    const alice = await user('iso-a');
    const bob = await user('iso-b');
    const P = await project('iso-p', [[alice, 'owner']]);
    const OTHER = await project('iso-o', [[bob, 'owner']]);
    const theirs = (await call(await connect((await mint(bob, 'full')).token), 'create_endpoint', { projectId: OTHER, name: 'theirs', url: destinationUrl, eventTypes: ['a.b'] })).json;
    const c = await connect((await mint(alice, 'full')).token);
    const before = await counts(OTHER);
    for (const [tool, args] of [
      ['create_source', { projectId: OTHER, provider: 'github', name: 'x', secret: FAKE_SOURCE_SECRET }],
      ['create_endpoint', { projectId: OTHER, name: 'x', url: destinationUrl, eventTypes: ['a.b'] }],
      ['create_subscription', { projectId: P, destinationId: theirs.endpoint.id, name: 'x', eventTypes: ['a.b'] }],
      ['set_subscription_active', { projectId: P, subscriptionId: theirs.subscription.id, active: false }],
    ] as const) {
      const r = await call(c, tool, args);
      expect([tool, r.isError, r.json.error]).toEqual([tool, true, 'not_found']);
    }
    expect(await counts(OTHER)).toEqual(before);
  }, 60_000);

  it('trần và kiểm tra của console áp dụng y nguyên: slug, email chưa xác minh, trần project, trần source, eventTypes, PayOS, NUL', async () => {
    const fresh = await user('lim', { emailVerifiedAt: null });
    const c = await connect((await mint(fresh, 'full')).token);
    const bad = await call(c, 'create_project', { slug: 'NOPE!', name: 'x' });
    expect([bad.json.error, bad.json.field]).toEqual(['validation_failed', 'slug']);
    expect((await call(c, 'create_project', { slug: `mcps-live-${run}`, name: 'x', environment: 'live' })).json.error).toBe('email_not_verified');
    let last: any;
    for (let i = 0; i < 4; i++) last = await call(c, 'create_project', { slug: `mcps-lim${i}-${run}`, name: 'x' });
    expect([last.isError, last.json.error]).toEqual([true, 'project_limit']);
    const again = await call(c, 'create_project', { slug: `mcps-lim0-${run}`, name: 'x' });
    expect(again.isError).toBe(true);

    const P = (await call(c, 'list_projects')).json[0].id;
    const savedLimit = process.env.SOURCE_LIMIT_PER_PROJECT;
    try {
      process.env.SOURCE_LIMIT_PER_PROJECT = '1';
      expect((await call(c, 'create_source', { projectId: P, provider: 'github', name: 'one', secret: FAKE_SOURCE_SECRET })).isError).toBe(false);
      expect((await call(c, 'create_source', { projectId: P, provider: 'github', name: 'two', secret: FAKE_SOURCE_SECRET })).json.error).toBe('source_limit');
    } finally {
      if (savedLimit === undefined) delete process.env.SOURCE_LIMIT_PER_PROJECT;
      else process.env.SOURCE_LIMIT_PER_PROJECT = savedLimit;
    }
    const catalog = await call(c, 'create_endpoint', { projectId: P, name: 'x', url: destinationUrl, eventTypes: ['payment.recieved'] });
    expect([catalog.json.error, catalog.json.field]).toEqual(['validation_failed', 'eventTypes']);
    const ftp = await call(c, 'create_endpoint', { projectId: P, name: 'x', url: 'ftp://example.test/', eventTypes: ['a.b'] });
    expect([ftp.json.error, ftp.json.field]).toEqual(['validation_failed', 'url']);

    const payos = await call(c, 'create_source', { projectId: P, provider: 'payos', name: 'x', secret: FAKE_SOURCE_SECRET });
    expect(payos.isError).toBe(true);
    expect(payos.text).not.toContain(FAKE_SOURCE_SECRET);

    for (const [tool, args] of [
      ['create_project', { slug: `mcps-nul-${run}`, name: 'a\u0000b' }],
      ['create_source', { projectId: P, provider: 'github', name: 'a\u0000b', secret: FAKE_SOURCE_SECRET }],
      ['create_endpoint', { projectId: P, name: 'a\u0000b', url: destinationUrl, eventTypes: ['a.b'] }],
      ['create_subscription', { projectId: P, destinationId: randomUUID(), name: 'a\u0000b', eventTypes: ['a.b'] }],
    ] as const) {
      const r = await call(c, tool, args);
      expect([tool, r.isError, r.json?.error]).toEqual([tool, true, 'bad_request']);
    }
    expect(await owner.destination.count({ where: { tenantId: P } })).toBe(0);
  }, 60_000);

  it('token toàn quyền của ADMIN không có quyền admin: không xuyên project, trần project/source vẫn áp, không ghi nhật ký admin', async () => {
    const admin = await user('adm');
    await owner.user.update({ where: { id: admin }, data: { isOperator: true } });
    const bob = await user('adm-bob');
    const OTHER = await project('adm-o', [[bob, 'owner']]);
    const theirs = (await call(await connect((await mint(bob, 'full')).token), 'create_endpoint', { projectId: OTHER, name: 'theirs', url: destinationUrl, eventTypes: ['a.b'] })).json;
    const c = await connect((await mint(admin, 'full')).token);
    const before = await counts(OTHER);
    for (const [tool, args] of [
      ['create_source', { projectId: OTHER, provider: 'github', name: 'x', secret: FAKE_SOURCE_SECRET }],
      ['create_endpoint', { projectId: OTHER, name: 'x', url: destinationUrl, eventTypes: ['a.b'] }],
      ['send_test_event', { projectId: OTHER, type: 'a.b', data: {} }],
      ['set_subscription_active', { projectId: OTHER, subscriptionId: theirs.subscription.id, active: false }],
      ['archive_destination', { projectId: OTHER, destinationId: theirs.endpoint.id }],
      ['delete_subscription', { projectId: OTHER, subscriptionId: theirs.subscription.id }],
    ] as const) {
      const r = await call(c, tool, args);
      expect([tool, r.isError, r.json?.error]).toEqual([tool, true, 'not_found']);
    }
    expect(await counts(OTHER)).toEqual(before);
    expect((await call(c, 'list_projects')).json).toEqual([]);

    let last: any;
    for (let i = 0; i <= PROJECT_LIMIT_VERIFIED; i++) last = await call(c, 'create_project', { slug: `mcps-adm${i}-${run}`, name: 'x' });
    expect([last.isError, last.json.error]).toEqual([true, 'project_limit']);
    const P = (await call(c, 'list_projects')).json[0].id;
    const savedLimit = process.env.SOURCE_LIMIT_PER_PROJECT;
    try {
      process.env.SOURCE_LIMIT_PER_PROJECT = '1';
      expect((await call(c, 'create_source', { projectId: P, provider: 'github', name: 'one', secret: FAKE_SOURCE_SECRET })).isError).toBe(false);
      expect((await call(c, 'create_source', { projectId: P, provider: 'github', name: 'two', secret: FAKE_SOURCE_SECRET })).json.error).toBe('source_limit');
    } finally {
      if (savedLimit === undefined) delete process.env.SOURCE_LIMIT_PER_PROJECT;
      else process.env.SOURCE_LIMIT_PER_PROJECT = savedLimit;
    }
    expect(await owner.adminAuditLog.count({ where: { actorId: admin } })).toBe(0);
  }, 60_000);
});

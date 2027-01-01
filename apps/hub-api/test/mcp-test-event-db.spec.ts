import { randomBytes, randomUUID } from 'crypto';
import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { hashApiKey, installBigIntJson } from '@hub/common';
import { aesGcmEncrypt } from '@hub/crypto';
import { getMasterKey, PrismaService } from '@hub/database';
import { describeDb, newTestPrisma } from '../../../libs/database/test/support/test-db';
import { CircuitBreakerService } from '../../hub-worker/src/circuit/circuit-breaker.service';
import { DeliveryConsumer } from '../../hub-worker/src/consumers/delivery.consumer';
import { NormalizeConsumer } from '../../hub-worker/src/consumers/normalize.consumer';
import { ApiController } from '../src/modules/api/api.controller';
import { sha256Hex } from '../src/modules/auth/tokens';
import { ProjectsController } from '../src/modules/console/projects.controller';
import { installErrorHandling } from '../src/modules/errors/install';
import { IngestService } from '../src/modules/ingest/ingest.service';
import { McpController } from '../src/modules/mcp/mcp.controller';
import { RedisService } from '../src/modules/redis/redis.service';
import { ApiKeyGuard } from '../src/modules/service-api/api-key.guard';
import { ServiceApiController } from '../src/modules/service-api/service-api.controller';

describeDb('/mcp — send_test_event (story 7, CAP-8; Postgres + Redis thật, MCP client thật qua HTTP)', () => {
  installBigIntJson();
  process.env.MASTER_KEY = process.env.MASTER_KEY || 'test-master-key-at-least-32-characters!!';
  const owner = newTestPrisma('owner');
  const svc = new PrismaService();
  const run = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  const projectIds: string[] = [];
  const clients: Client[] = [];
  const received: { body: any }[] = [];
  const redisCalls: string[] = [];
  let app: INestApplication;
  let base: string;
  let destinationServer: http.Server;
  let destinationUrl: string;
  let alice: string;
  let vic: string;
  let P: string;
  let OTHER: string;
  const slugs: Record<string, string> = {};

  async function user(tag: string) {
    const u = await owner.user.create({ data: { email: `mcpt-${tag}-${run}@test.vn`, name: tag, emailVerifiedAt: new Date() } });
    userIds.push(u.id);
    return u.id;
  }

  async function project(tag: string, members: [string, 'owner' | 'viewer' | 'developer'][]) {
    const slug = `mcpt-${tag}-${run}`;
    const p = await owner.project.create({ data: { id: randomUUID(), slug, name: tag, environment: 'test' } });
    for (const [userId, role] of members) await owner.projectMember.create({ data: { tenantId: p.id, userId, role } });
    projectIds.push(p.id);
    slugs[p.id] = slug;
    return p.id;
  }

  async function mint(userId: string, access: 'read' | 'full') {
    const token = `whp_${randomBytes(32).toString('base64url')}`;
    const row = await owner.personalAccessToken.create({ data: { userId, name: 't', access, tokenHash: sha256Hex(token), tokenPrefix: token.slice(0, 12) } });
    return { token, id: row.id };
  }

  async function subscribe(tenantId: string) {
    const destination = await owner.destination.create({
      data: { tenantId, name: `d-${randomUUID().slice(0, 6)}`, type: 'webhook', configEncrypted: aesGcmEncrypt(JSON.stringify({ url: destinationUrl }), getMasterKey()) },
    });
    await owner.subscription.create({ data: { tenantId, destinationId: destination.id, name: 'orders', eventTypes: ['order.*'] } });
  }

  async function connect(token: string) {
    const client = new Client({ name: 'test-agent', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    clients.push(client);
    return client;
  }

  async function send(client: Client, args: Record<string, unknown>) {
    const r = (await client.callTool({ name: 'send_test_event', arguments: args })) as { isError?: boolean; content: { type: string; text: string }[] };
    const text = r.content[0].text;
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* lỗi kiểm đầu vào của SDK là văn bản */
    }
    return { isError: !!r.isError, text, json };
  }

  async function rest(projectId: string, body: unknown) {
    const key = `hk_test_${randomBytes(24).toString('base64url')}`;
    const source = await owner.source.create({ data: { tenantId: projectId, provider: 'api', name: 'svc', sourceKey: `api_${randomUUID()}` } });
    await owner.apiKey.create({
      data: { tenantId: projectId, sourceId: source.id, serviceName: `svc-${randomUUID().slice(0, 6)}`, keyHash: hashApiKey(key), keyPrefix: key.slice(0, 12), scopes: ['publish:events'], readTypes: [] },
    });
    const res = await fetch(`${base}/v1/p/${slugs[projectId]}/events`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  }

  const rawEvents = (tenantId: string) => owner.rawEvent.findMany({ where: { source: { tenantId } } });
  const mcpSources = (tenantId: string) => owner.source.findMany({ where: { tenantId, sourceKey: { startsWith: 'api_mcp_' } } });
  const audits = (tenantId: string, action: string) => owner.auditLog.findMany({ where: { tenantId, action }, orderBy: { id: 'asc' } });
  const outbox = (tenantId: string, topic: string) => owner.outbox.findMany({ where: { topic, payload: { path: ['tenantId'], equals: tenantId } } });

  beforeAll(async () => {
    @Module({
      imports: [JwtModule.register({})],
      controllers: [McpController, ServiceApiController],
      providers: [{ provide: PrismaService, useValue: svc }, RedisService, IngestService, ApiKeyGuard],
    })
    class TestModule {}
    app = await NestFactory.create(TestModule, { logger: false, rawBody: true });
    installErrorHandling(app);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    const redis = app.get(RedisService).client as any;
    for (const cmd of ['get', 'set', 'eval', 'incr', 'expire', 'del', 'publish', 'mget']) {
      const original = redis[cmd].bind(redis);
      redis[cmd] = (...a: unknown[]) => {
        redisCalls.push(cmd);
        return original(...a);
      };
    }

    destinationServer = http.createServer((req, res) => {
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => {
        received.push({ body: JSON.parse(data) });
        res.writeHead(200).end('ok');
      });
    });
    await new Promise<void>((r) => destinationServer.listen(0, '127.0.0.1', r));
    destinationUrl = `http://127.0.0.1:${(destinationServer.address() as AddressInfo).port}/hook`;

    alice = await user('alice');
    vic = await user('vic');
    P = await project('p', [[alice, 'developer'], [vic, 'viewer']]);
    OTHER = await project('other', [[await user('bob'), 'owner']]);
  }, 60_000);

  afterAll(async () => {
    for (const c of clients) await c.close();
    await app?.close();
    destinationServer?.close();
    const where = { tenantId: { in: projectIds } };
    await owner.deliveryAttempt.deleteMany({ where: { delivery: where } });
    await owner.outbox.deleteMany({ where: { OR: projectIds.map((id) => ({ payload: { path: ['tenantId'], equals: id } })) } });
    await owner.auditLog.deleteMany({ where });
    await owner.delivery.deleteMany({ where });
    await owner.event.deleteMany({ where });
    await owner.rawEvent.deleteMany({ where: { source: where } });
    await owner.subscription.deleteMany({ where });
    await owner.destination.deleteMany({ where });
    await owner.apiKey.deleteMany({ where });
    await owner.source.deleteMany({ where });
    await owner.project.deleteMany({ where: { id: { in: projectIds } } });
    await owner.user.deleteMany({ where: { id: { in: userIds } } });
    await owner.$disconnect();
    await svc.$disconnect();
  });

  it('developer + token toàn quyền: sự kiện đi outbox -> normalize -> giao tới đích; audit mang tokenId', async () => {
    await subscribe(P);
    const { token, id } = await mint(alice, 'full');
    const c = await connect(token);
    const tool = (await c.listTools()).tools.find((t) => t.name === 'send_test_event')!;
    expect(tool.annotations?.readOnlyHint).toBe(false);

    const r = await send(c, { projectId: P, type: 'order.created', data: { orderId: 'A1' }, subject: 'A1' });
    expect([r.isError, r.json.duplicate]).toEqual([false, false]);
    expect(r.json.idempotencyKey).toMatch(/^mcp:[0-9a-z:]+/);
    const [raw] = await rawEvents(P);
    expect([raw.id, raw.origin, raw.status, raw.sourceId]).toEqual([r.json.rawEventId, 'api', 'ACCEPTED', r.json.sourceId]);
    expect(JSON.stringify(raw.headers)).not.toContain('whp_');

    const channel = { ack: jest.fn(), nack: jest.fn(), sendToQueue: jest.fn(), publish: jest.fn() };
    const message = (payload: any) => ({ content: Buffer.from(JSON.stringify(payload)), properties: { headers: { 'x-correlation-id': payload.correlationId } } }) as any; // như outbox relay
    const normalize = new NormalizeConsumer(svc);
    const [received0] = await outbox(P, 'event.received');
    await normalize.handleMessage(message(received0.payload), channel as any);
    const breaker = new CircuitBreakerService(svc);
    const delivery = new DeliveryConsumer(svc, breaker);
    const [d] = await owner.delivery.findMany({ where: { tenantId: P } });
    const vars = process.env as Record<string, string>;
    const env = vars.NODE_ENV;
    vars.NODE_ENV = 'development'; // SSRF guard: đích thử nằm ở 127.0.0.1
    try {
      await delivery.handleMessage(message({ deliveryId: d.id, tenantId: P, correlationId: (received0.payload as any).correlationId }), channel as any);
    } finally {
      vars.NODE_ENV = env;
    }
    expect(received.map((x) => [x.body.type, x.body.data])).toEqual([['order.created', { orderId: 'A1' }]]);
    expect((await owner.delivery.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('SUCCEEDED');
    (normalize as any).redisPub?.disconnect();
    (breaker as any).redis?.disconnect();
    (delivery as any).redisPub?.disconnect();

    const [sent] = await audits(P, 'event.test_sent');
    expect([sent.actor, (sent.metadata as any).tokenId, (sent.metadata as any).rawEventId]).toEqual([alice, id, raw.id]);
    expect(((await audits(P, 'source.create'))[0].metadata as any).tokenId).toBe(id);
    expect(JSON.stringify([sent.metadata])).not.toContain(token);
  });

  it('không cho idempotencyKey: khoá tất định theo nội dung -> lần hai duplicate; khoá mới thì nhận', async () => {
    const T = await project('idem', [[alice, 'developer']]);
    const c = await connect((await mint(alice, 'full')).token);
    const args = { projectId: T, type: 'order.created', data: { n: 1 } };
    const first = await send(c, args);
    const again = await send(c, args);
    expect([again.isError, again.json.duplicate, again.json.idempotencyKey]).toEqual([false, true, first.json.idempotencyKey]);
    const other = await send(c, { ...args, idempotencyKey: 'k2' });
    expect(other.json.duplicate).toBe(false);
    expect((await rawEvents(T)).length).toBe(2);
    expect((await outbox(T, 'event.received')).length).toBe(2);
    expect((await audits(T, 'event.test_sent')).length).toBe(3);
  });

  it('kiểm body giống hệt POST /v1/p/:project/events, và không để lại gì khi sai', async () => {
    const T = await project('valid', [[alice, 'owner']]);
    const c = await connect((await mint(alice, 'full')).token);
    const cases: [Record<string, unknown>, string][] = [
      [{ type: 'nodot', data: {}, idempotencyKey: 'k' }, 'validation_failed'],
      [{ type: 'payment.received', data: {}, idempotencyKey: 'k' }, 'schema_mismatch'],
      [{ type: 'hub.storage.warning', data: {}, idempotencyKey: 'k' }, 'reserved_type'],
      [{ type: 'order.created', data: {}, idempotencyKey: '' }, 'validation_failed'],
      [{ type: 'order.created', data: {}, idempotencyKey: 'k', subject: 'x'.repeat(256) }, 'validation_failed'],
    ];
    for (const [body, error] of cases) {
      const viaMcp = await send(c, { projectId: T, ...body });
      const viaRest = await rest(T, body);
      expect([viaMcp.isError, viaMcp.json.error, viaMcp.json.field]).toEqual([true, viaRest.body.error, viaRest.body.field]);
      expect(viaRest.body.error).toBe(error);
    }
    expect((await send(c, { projectId: T, type: 'order.created', data: { a: '\u0000' } })).json.error).toBe('bad_request');
    expect(await mcpSources(T)).toEqual([]);
    expect(await rawEvents(T)).toEqual([]);
    expect(await audits(T, 'event.test_sent')).toEqual([]);
  });

  it('token chỉ đọc, viewer, project người khác: bị từ chối, không ghi gì', async () => {
    const T = await project('deny', [[alice, 'developer'], [vic, 'viewer']]);
    const args = { type: 'order.created', data: {} };
    const readOnly = await send(await connect((await mint(alice, 'read')).token), { projectId: T, ...args });
    expect(readOnly.json.error).toBe('token_read_only');
    const viewer = await send(await connect((await mint(vic, 'full')).token), { projectId: T, ...args });
    expect(viewer.json.error).toBe('missing_scope');
    const other = await send(await connect((await mint(alice, 'full')).token), { projectId: OTHER, ...args });
    expect(other.json.error).toBe('not_found');
    for (const id of [T, OTHER]) {
      expect(await mcpSources(id)).toEqual([]);
      expect(await rawEvents(id)).toEqual([]);
    }
  });

  it('gọi song song lần đầu -> đúng MỘT source; source tắt -> source_inactive; lưu trữ -> tạo source mới', async () => {
    const T = await project('src', [[alice, 'developer']]);
    const c = await connect((await mint(alice, 'full')).token);
    const send1 = (k: string) => send(c, { projectId: T, type: 'order.created', data: {}, idempotencyKey: k });
    const both = await Promise.all(['a', 'b', 'c'].map(send1));
    expect(both.map((r) => r.isError)).toEqual([false, false, false]);
    const [source] = await mcpSources(T);
    expect((await mcpSources(T)).length).toBe(1);

    await owner.source.update({ where: { id: source.id }, data: { isActive: false } });
    expect((await send1('d')).json.error).toBe('source_inactive');
    await owner.source.update({ where: { id: source.id }, data: { archivedAt: new Date() } });
    const fresh = await send1('d');
    expect([fresh.isError, fresh.json.sourceId === source.id]).toEqual([false, false]);
  });

  it('trần source của project và rate limit theo source áp dụng; 2xx chỉ khi đã lưu', async () => {
    const T = await project('limit', [[alice, 'developer']]);
    const c = await connect((await mint(alice, 'full')).token);
    const send1 = (k: string) => send(c, { projectId: T, type: 'order.created', data: {}, idempotencyKey: k });
    process.env.SOURCE_LIMIT_PER_PROJECT = '1';
    await owner.source.create({ data: { tenantId: T, provider: 'api', name: 'full', sourceKey: `api_${randomUUID()}` } });
    expect((await send1('a')).json.error).toBe('source_limit');
    delete process.env.SOURCE_LIMIT_PER_PROJECT;

    process.env.INGEST_RATE_LIMIT_PER_MIN = '1';
    expect((await send1('a')).isError).toBe(false);
    expect((await send1('b')).json.error).toBe('rate_limited');
    delete process.env.INGEST_RATE_LIMIT_PER_MIN;
    expect((await rawEvents(T)).length).toBe(1);
  });

  it('ngân sách Redis: một sự kiện qua MCP tốn đúng các lệnh của POST /v1/p/:project/events', async () => {
    const T = await project('redis', [[alice, 'developer']]);
    const c = await connect((await mint(alice, 'full')).token);
    await send(c, { projectId: T, type: 'order.created', data: {}, idempotencyKey: 'warm' });
    redisCalls.length = 0;
    expect((await rest(T, { type: 'order.created', data: {}, idempotencyKey: 'r1' })).status).toBe(202);
    const viaRest = [...redisCalls];
    redisCalls.length = 0;
    expect((await send(c, { projectId: T, type: 'order.created', data: {}, idempotencyKey: 'm1' })).isError).toBe(false);
    expect(redisCalls).toEqual(viaRest);
    expect(viaRest.length).toBeGreaterThan(0);
  });
});

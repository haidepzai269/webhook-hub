import { randomUUID } from 'crypto';
import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { installBigIntJson } from '@hub/common';
import { aesGcmEncrypt } from '@hub/crypto';
import { getMasterKey, PrismaService } from '@hub/database';
import { describeDb, newTestPrisma } from '../../../libs/database/test/support/test-db';
import { CircuitBreakerService } from '../../hub-worker/src/circuit/circuit-breaker.service';
import { DeliveryConsumer } from '../../hub-worker/src/consumers/delivery.consumer';
import { ApiController } from '../src/modules/api/api.controller';
import { AUTH_CONFIG, loadAuthConfig } from '../src/modules/auth/auth-config';
import { SessionGuard } from '../src/modules/auth/session.guard';
import { sha256Hex } from '../src/modules/auth/tokens';
import { ProjectScopeGuard } from '../src/modules/console/project-scope.guard';
import { ProjectsController } from '../src/modules/console/projects.controller';
import { installErrorHandling } from '../src/modules/errors/install';
import { McpController } from '../src/modules/mcp/mcp.controller';

const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });

describeDb('/mcp — replay_delivery và kịch bản đích trả 503 (story 5, Postgres, MCP client thật qua HTTP)', () => {
  installBigIntJson(); // như main.ts
  process.env.MASTER_KEY = process.env.MASTER_KEY || 'test-master-key-at-least-32-characters!!';
  const owner = newTestPrisma('owner');
  const svc = new PrismaService();
  const run = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  const projectIds: string[] = [];
  const deliveryIds: string[] = [];
  const clients: Client[] = [];
  let app: INestApplication;
  let base = '';

  // Đích thật: trả 503 cho tới khi "được sửa".
  let destinationServer: http.Server;
  let destinationUrl = '';
  let destinationStatus = 503;
  const received: { eventId: string; status: number }[] = [];

  let alice = '';
  let vic = '';
  let dev = '';
  let P = '';
  let OTHER = '';

  async function user(tag: string) {
    const u = await owner.user.create({ data: { email: `mcpr-${tag}-${run}@test.vn`, name: tag, emailVerifiedAt: new Date() } });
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
    await owner.project.create({ data: { id, slug: `mcpr-${tag}-${run}`, name: tag, environment: 'test' } });
    for (const [userId, role] of members) await owner.projectMember.create({ data: { tenantId: id, userId, role } });
    projectIds.push(id);
    return id;
  }

  async function seed(tenantId: string, tag: string, status: 'DEAD' | 'PENDING' | 'SUCCEEDED' = 'DEAD', destinationActive = true) {
    const uniq = randomUUID().slice(0, 8);
    const source = await owner.source.create({ data: { tenantId, provider: 'github', name: `src-${tag}-${uniq}`, sourceKey: `mcpr-${run}-${uniq}` } });
    const raw = await owner.rawEvent.create({
      data: { sourceId: source.id, idempotencyKey: `mcpr:${uniq}`, headers: {}, body: {}, bodyRaw: Buffer.from('{}'), signatureValid: true },
    });
    const destination = await owner.destination.create({
      data: { tenantId, name: `dst-${tag}`, type: 'webhook', isActive: destinationActive, configEncrypted: aesGcmEncrypt(JSON.stringify({ url: destinationUrl }), getMasterKey()) },
    });
    const sub = await owner.subscription.create({ data: { tenantId, destinationId: destination.id, name: `sub-${tag}-${uniq}`, eventTypes: ['t.x'] } });
    const eventId = `MR${run}${uniq}`;
    await owner.event.create({
      data: { id: eventId, tenantId, sourceId: source.id, rawEventId: raw.id, idempotencyKey: `mcpr:${eventId}`, correlationId: randomUUID(), type: 't.x', source: 'test', data: { tag } },
    });
    const delivery = await owner.delivery.create({
      data: { tenantId, eventId, subscriptionId: sub.id, status, attemptCount: status === 'PENDING' ? 0 : 6, ...(status === 'DEAD' ? { lastError: 'HTTP 503' } : {}) },
    });
    deliveryIds.push(delivery.id);
    return { eventId, deliveryId: delivery.id, destinationId: destination.id, subscriptionId: sub.id };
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

  async function consoleReplay(token: string, projectId: string, deliveryId: string, reason?: string) {
    const res = await fetch(`${base}/api/v1/deliveries/${deliveryId}/replay?projectId=${projectId}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(reason === undefined ? {} : { reason }),
    });
    return { status: res.status, body: (await res.json()) as any };
  }

  const replayRows = (tenantId: string) => owner.auditLog.findMany({ where: { tenantId, action: 'delivery.replay' }, orderBy: { id: 'asc' } });
  const generations = (eventId: string) => owner.delivery.findMany({ where: { eventId }, orderBy: { attemptGeneration: 'asc' } });
  const outboxOf = (deliveryId: string) => owner.outbox.findMany({ where: { payload: { path: ['deliveryId'], equals: deliveryId } } });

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

    destinationServer = http.createServer((req, res) => {
      received.push({ eventId: String(req.headers['webhook-id']), status: destinationStatus });
      req.resume();
      res.writeHead(destinationStatus).end(destinationStatus === 200 ? 'ok' : 'order service is down');
    });
    await new Promise<void>((r) => destinationServer.listen(0, '127.0.0.1', r));
    destinationUrl = `http://127.0.0.1:${(destinationServer.address() as AddressInfo).port}/hook`;

    alice = await user('alice');
    vic = await user('vic');
    dev = await user('dev');
    P = await project('p', [[alice, 'owner'], [vic, 'viewer'], [dev, 'developer']]);
    OTHER = await project('other', [[await user('bob'), 'owner']]);
  }, 60_000);

  afterAll(async () => {
    for (const c of clients) await c.close();
    await app?.close();
    destinationServer?.close();
    const where = { tenantId: { in: projectIds } };
    for (const id of deliveryIds) await owner.processedMessage.deleteMany({ where: { messageId: { startsWith: id } } });
    await owner.deliveryAttempt.deleteMany({ where: { delivery: where } });
    await owner.outbox.deleteMany({ where: { OR: projectIds.map((id) => ({ payload: { path: ['tenantId'], equals: id } })) } });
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

  it('replay_delivery khai là công cụ ghi; token toàn quyền của developer replay được, cùng kết quả/outbox/audit như console', async () => {
    const t = await mint(dev, 'full');
    const c = await connect(t.token);
    const tool = (await c.listTools()).tools.find((x) => x.name === 'replay_delivery')!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false, openWorldHint: true });

    const a = await seed(P, 'mcp');
    const b = await seed(P, 'rest');
    const before = (await replayRows(P)).length;
    const viaMcp = await call(c, 'replay_delivery', { projectId: P, deliveryId: a.deliveryId, reason: 'đích đã sửa' });
    const viaRest = await consoleReplay(t.token, P, b.deliveryId, 'đích đã sửa');
    expect([viaMcp.isError, viaRest.status]).toEqual([false, 201]);
    expect(Object.keys(viaMcp.json).sort()).toEqual(Object.keys(viaRest.body).sort());
    expect([viaMcp.json.success, viaMcp.json.generation]).toEqual([true, viaRest.body.generation]);
    deliveryIds.push(viaMcp.json.newDeliveryId, viaRest.body.newDeliveryId);

    const rows = (await replayRows(P)).slice(before);
    const shape = (r: (typeof rows)[number]) => ({ actor: r.actor, entityType: r.entityType, reason: r.reason, metadataKeys: Object.keys(r.metadata as object).sort(), tokenId: (r.metadata as any).tokenId });
    expect(rows.map(shape)).toEqual([shape(rows[0]), shape(rows[0])]);
    expect(shape(rows[0])).toMatchObject({ actor: dev, reason: 'đích đã sửa', tokenId: t.id });
    expect(rows.map((r) => r.entityId)).toEqual([a.deliveryId, b.deliveryId]);
    expect(JSON.stringify(rows.map((r) => [r.reason, r.metadata]))).not.toContain(t.token);

    for (const [seeded, id] of [[a, viaMcp.json.newDeliveryId], [b, viaRest.body.newDeliveryId]] as const) {
      expect((await generations(seeded.eventId)).map((d) => [d.attemptGeneration, d.status])).toEqual([[1, 'DEAD'], [2, 'PENDING']]);
      expect((await outboxOf(id)).map((o) => o.topic)).toEqual(['delivery.replayed']);
    }
  });

  it('token chỉ đọc và viewer (kể cả token toàn quyền) bị từ chối, cùng mã lỗi như console, không ghi gì', async () => {
    const s = await seed(P, 'deny');
    const before = (await replayRows(P)).length;
    for (const [userId, access, error] of [
      [alice, 'read', 'token_read_only'],
      [vic, 'read', 'token_read_only'],
      [vic, 'full', 'missing_scope'],
    ] as const) {
      const { token } = await mint(userId, access);
      const viaMcp = await call(await connect(token), 'replay_delivery', { projectId: P, deliveryId: s.deliveryId });
      const viaRest = await consoleReplay(token, P, s.deliveryId);
      expect([access, viaRest.status, viaRest.body.error]).toEqual([access, 403, error]);
      expect([access, viaMcp.isError, viaMcp.json.error]).toEqual([access, true, error]);
    }
    expect((await generations(s.eventId)).length).toBe(1);
    expect((await replayRows(P)).length).toBe(before);
    expect(await outboxOf(s.deliveryId)).toEqual([]);
  });

  it('từ chối nghiệp vụ giống console: chưa DEAD, đích đang Ngắt, delivery/project của người khác, id méo', async () => {
    const { token } = await mint(alice, 'full');
    const c = await connect(token);
    const pending = await seed(P, 'pending', 'PENDING');
    const done = await seed(P, 'done', 'SUCCEEDED');
    const off = await seed(P, 'off', 'DEAD', false);
    const theirs = await seed(OTHER, 'theirs');
    const before = (await replayRows(P)).length;
    for (const [projectId, deliveryId, error] of [
      [P, pending.deliveryId, 'conflict'],
      [P, done.deliveryId, 'conflict'],
      [P, off.deliveryId, 'destination_inactive'],
      [P, theirs.deliveryId, 'not_found'],
      [P, 'khong-phai-uuid', 'not_found'],
      [OTHER, theirs.deliveryId, 'not_found'],
    ] as const) {
      const viaMcp = await call(c, 'replay_delivery', { projectId, deliveryId });
      const viaRest = await consoleReplay(token, projectId, deliveryId);
      expect([error, viaRest.body.error]).toEqual([error, error]);
      expect([error, viaMcp.isError, viaMcp.json.error, viaMcp.json.detail]).toEqual([error, true, error, viaRest.body.detail]);
    }
    expect((await replayRows(P)).length).toBe(before);
    expect((await generations(theirs.eventId)).length).toBe(1);
  });

  it('idempotency: gọi lại và gọi song song chỉ tạo MỘT lần giao mới', async () => {
    const { token } = await mint(alice, 'full');
    const c = await connect(token);
    const s = await seed(P, 'race');
    const both = await Promise.all([call(c, 'replay_delivery', { projectId: P, deliveryId: s.deliveryId }), consoleReplay(token, P, s.deliveryId)]);
    expect([Number(!both[0].isError), Number(both[1].status === 201)].reduce((x, y) => x + y)).toBe(1);
    const again = await call(c, 'replay_delivery', { projectId: P, deliveryId: s.deliveryId });
    expect([again.isError, again.json.error]).toEqual([true, 'conflict']);
    const rows = await generations(s.eventId);
    deliveryIds.push(...rows.map((r) => r.id));
    expect(rows.map((r) => r.attemptGeneration)).toEqual([1, 2]);
  });

  it('reason có ký tự NUL -> bad_request ở cả MCP và console, không ghi gì', async () => {
    const { token } = await mint(alice, 'full');
    const s = await seed(P, 'nul');
    const viaMcp = await call(await connect(token), 'replay_delivery', { projectId: P, deliveryId: s.deliveryId, reason: 'a\u0000b' });
    const viaRest = await consoleReplay(token, P, s.deliveryId, 'a\u0000b');
    expect([viaMcp.isError, viaMcp.json.error, viaMcp.json.field]).toEqual([true, 'bad_request', 'reason']);
    expect([viaRest.status, viaRest.body.error, viaRest.body.field]).toEqual([400, 'bad_request', 'reason']);
    expect((await generations(s.eventId)).length).toBe(1);
  });

  it('E2E: đích trả 503 tới DEAD -> agent tìm lỗi, chẩn đoán, sửa đích, replay -> giao thành công (CAP-4, CAP-5)', async () => {
    const breaker = new CircuitBreakerService(svc);
    const consumer = new DeliveryConsumer(svc, breaker);
    const redis = (breaker as any).redis;
    const queue: Buffer[] = [];
    const channel = { ack: jest.fn(), nack: jest.fn(), publish: jest.fn(), sendToQueue: jest.fn((q: string, body: Buffer) => q.includes('retry') && queue.push(body)) };
    /** Chạy consumer thật tới khi hết message: tầng retry được giao ngay, không chờ TTL; circuit coi như đã hết hạn giữa hai lần. */
    const drain = async (first: unknown) => {
      queue.push(Buffer.from(JSON.stringify(first)));
      for (let i = 0; queue.length && i < 20; i++) {
        const keys: string[] = await redis.keys(`*${seeded.destinationId}*`).catch(() => []);
        if (keys.length) await redis.del(...keys);
        const vars = process.env as Record<string, string>;
        const env = vars.NODE_ENV;
        vars.NODE_ENV = 'development'; // SSRF guard: đích thử nằm ở 127.0.0.1
        try {
          await consumer.handleMessage({ content: queue.shift()!, properties: { headers: {} } } as any, channel as any);
        } finally {
          vars.NODE_ENV = env;
        }
      }
    };

    const project = await project503();
    const seeded = await seed(project, 'shop', 'PENDING');
    const event = await owner.event.findUnique({ where: { id: seeded.eventId } });
    try {
      destinationStatus = 503;
      await drain({ deliveryId: seeded.deliveryId, tenantId: project, attemptGeneration: 1, attemptCount: 0, correlationId: event!.correlationId });
      expect(received.filter((r) => r.eventId === seeded.eventId).length).toBe(6);

      // 1. Token chỉ đọc: tìm lỗi + chẩn đoán, không replay được.
      const reader = await connect((await mint(alice, 'read')).token);
      const mine = (await call(reader, 'list_projects')).json.find((p: any) => p.id === project);
      const dead = (await call(reader, 'list_dlq', { projectId: mine.id })).json.items;
      expect(dead.map((d: any) => d.id)).toEqual([seeded.deliveryId]);
      const detail = (await call(reader, 'get_event', { projectId: mine.id, eventId: dead[0].eventId })).json;
      expect(detail.deliveries[0].status).toBe('DEAD');
      expect(detail.deliveries[0].subscription.destination.name).toBe('dst-shop');
      expect(detail.deliveries[0].attempts.map((a: any) => a.responseStatus)).toEqual([503, 503, 503, 503, 503, 503]);
      expect(detail.deliveries[0].attempts.at(-1).responseBody).toContain('order service is down');
      expect((await call(reader, 'replay_delivery', { projectId: mine.id, deliveryId: dead[0].id })).json.error).toBe('token_read_only');

      // 2. Đích được sửa; token toàn quyền replay; worker giao thành công.
      destinationStatus = 200;
      const writer = await mint(alice, 'full');
      const w = await connect(writer.token);
      const replay = await call(w, 'replay_delivery', { projectId: mine.id, deliveryId: dead[0].id, reason: 'order service restarted' });
      expect(replay.isError).toBe(false);
      deliveryIds.push(replay.json.newDeliveryId);
      const [outbox] = await outboxOf(replay.json.newDeliveryId);
      await drain(outbox.payload);

      const after = (await call(w, 'get_event', { projectId: mine.id, eventId: seeded.eventId })).json.deliveries;
      expect(after.map((d: any) => [d.attemptGeneration, d.status]).sort()).toEqual([[1, 'DEAD'], [2, 'SUCCEEDED']]);
      expect(received.filter((r) => r.eventId === seeded.eventId).map((r) => r.status)).toEqual([503, 503, 503, 503, 503, 503, 200]);
      expect((await call(w, 'list_dlq', { projectId: mine.id })).json.items).toEqual([]);
      expect((await replayRows(mine.id)).map((r) => (r.metadata as any).tokenId)).toEqual([writer.id]);
    } finally {
      redis.disconnect();
      (consumer as any).redisPub.disconnect();
    }
  }, 120_000);

  /** Project riêng cho kịch bản E2E: DLQ chỉ chứa đúng lần giao của kịch bản. */
  function project503() {
    return project('e2e', [[alice, 'owner']]);
  }
});

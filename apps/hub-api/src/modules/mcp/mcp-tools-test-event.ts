import { z } from 'zod';
import type { Response } from 'express';
import { MAX_API_BODY_BYTES } from '@hub/common';
import { bodyHashKey } from '@hub/crypto';
import { PrismaService, TenantScopedRepository } from '@hub/database';
import { ulid } from 'ulidx';
import { assertSourceLimit } from '../console/source-limit';
import { assertScope, resolveProjectScope } from '../console/project-scope.guard';
import { hubError } from '../errors/hub-error';
import { IngestService } from '../ingest/ingest.service';
import { REQUIRE_SCOPE_KEY } from '../service-api/require-scope.decorator';
import { RequestWithPrincipal, TokenPrincipal } from '../service-api/principal';
import { ServiceApiController, validatePublishBody } from '../service-api/service-api.controller';

/**
 * SPEC-mcp-agent CAP-8 (ADR-306): `send_test_event` GỌI CHÍNH handler của `POST /v1/p/:project/events` — cùng kiểm body,
 * catalog, trần dung lượng, rate limit, chống trùng, outbox, COMMIT trước khi trả. Handler đó xác thực bằng API key nên
 * những gì `ApiKeyGuard` + body parser làm trên HTTP được áp lại ở đây: scope `publish:events` (lấy từ vai trò của
 * người dùng) và trần 100KB.
 */
export const MCP_SOURCE_KEY_PREFIX = 'api_mcp_';
const MCP_SOURCE_NAME = 'MCP test events';

export interface TestEventDeps {
  prisma: PrismaService;
  ingest: () => IngestService;
}

export interface TestEventCaller {
  principal: TokenPrincipal;
  requestId: string;
  ip?: string;
}

/**
 * Source `api` riêng của MCP, một cái mỗi project (token không có API key nên không có source của key). Tạo lười, dưới
 * khoá theo project và trần source như mọi đường tạo source. Bị tắt -> 409 `source_inactive` như key có source tắt;
 * đã lưu trữ -> tạo cái mới.
 */
async function ensureMcpSource(prisma: PrismaService, projectId: string, actor: string): Promise<{ id: string; sourceKey: string }> {
  const where = { provider: 'api' as const, archivedAt: null, sourceKey: { startsWith: MCP_SOURCE_KEY_PREFIX } };
  const [found] = await prisma.forTenant(projectId).findSources(where);
  if (found) return found;
  return prisma.tenantTx(projectId, async (tx) => {
    const repo = new TenantScopedRepository(tx, projectId);
    await repo.lockAndCountActiveSources(); // khoá trước khi tìm lại: hai lời gọi song song không tạo hai source
    const [raced] = await repo.findSources(where);
    if (raced) return raced;
    await assertSourceLimit(repo, false); // token không bao giờ là operator
    const sourceKey = `${MCP_SOURCE_KEY_PREFIX}${ulid().toLowerCase()}`;
    const source = await repo.createSource({ provider: 'api', name: MCP_SOURCE_NAME, sourceKey, isActive: true });
    await repo.createAuditLog({ action: 'source.create', entityType: 'source', entityId: source.id, actor, metadata: { provider: 'api', name: MCP_SOURCE_NAME, sourceKey, via: 'mcp' } });
    return source;
  });
}

const hasNul = (v: unknown): boolean =>
  typeof v === 'string'
    ? v.includes('\0')
    : v !== null && typeof v === 'object' && Object.entries(v).some(([k, x]) => k.includes('\0') || hasNul(x));

export const TEST_EVENT_TOOL = {
  name: 'send_test_event',
  description:
    'Publish a test event into a project, exactly like POST /v1/p/<project>/events: it is stored and then delivered to every ' +
    'matching active subscription (real HTTP requests). The event comes from the "MCP test events" api source, created on first use, ' +
    'so subscriptions limited to other sources do not receive it. Without idempotencyKey the key is a hash of type, subject and data: ' +
    'sending the same event again returns {duplicate: true}; pass a new idempotencyKey to send it again. Needs a full-access token.',
  args: {
    type: z.string().max(200).describe('Event type, e.g. order.created. payment.* and repo.* must follow the hub catalog'),
    data: z.record(z.string(), z.unknown()).describe('Event payload (JSON object)'),
    subject: z.string().max(1000).optional().describe('What the event is about, e.g. an order id'),
    idempotencyKey: z.string().max(1000).optional().describe('1-255 characters; the same key is accepted only once'),
  },
};

export async function sendTestEvent(
  deps: TestEventDeps,
  caller: TestEventCaller,
  { projectId: raw, type, data, subject, idempotencyKey: given }: { projectId: string; type: string; data: Record<string, unknown>; subject?: string; idempotencyKey?: string },
): Promise<Record<string, unknown>> {
  const scope = await resolveProjectScope(deps.prisma, raw, caller.principal);
  assertScope(scope, Reflect.getMetadata(REQUIRE_SCOPE_KEY, ServiceApiController.prototype.publish));

  // Khoá mặc định TẤT ĐỊNH theo nội dung (CLAUDE.md: khoá chống trùng không bao giờ ngẫu nhiên).
  const idempotencyKey = given ?? `mcp:${bodyHashKey(JSON.stringify([type, subject ?? null, data]))}`;
  const body = { type, idempotencyKey, data, ...(subject === undefined ? {} : { subject }) };
  const rawBody = Buffer.from(JSON.stringify(body));
  if (rawBody.length > MAX_API_BODY_BYTES) throw hubError('payload_too_large');
  if (hasNul(body)) throw hubError('bad_request', {}, 'Sự kiện không được chứa ký tự NUL');
  validatePublishBody(body); // trước khi tạo source: body sai thì không để lại gì

  const source = await ensureMcpSource(deps.prisma, scope.projectId, caller.principal.id);
  let result: Record<string, unknown> = {};
  const res = {
    status() {
      return res;
    },
    json(b: Record<string, unknown>) {
      result = b;
      return res;
    },
  };
  const req = {
    apiKey: { id: source.sourceKey.slice('api_'.length), tenantId: scope.projectId, sourceId: source.id },
    // Không chuyển header của request MCP (chứa token) vào raw_events.
    headers: { 'content-type': 'application/json', 'x-request-id': caller.requestId },
    body,
    rawBody,
    ip: caller.ip,
  };
  await new ServiceApiController(deps.ingest()).publish(req as unknown as RequestWithPrincipal, res as unknown as Response);

  await deps.prisma.forTenant(scope.projectId).createAuditLog({
    action: 'event.test_sent',
    entityType: 'source',
    entityId: source.id,
    actor: caller.principal.id,
    metadata: { type, idempotencyKey: idempotencyKey.slice(0, 255), rawEventId: result.rawEventId ?? null, duplicate: result.duplicate === true },
  });
  return { ...result, idempotencyKey, sourceId: source.id };
}

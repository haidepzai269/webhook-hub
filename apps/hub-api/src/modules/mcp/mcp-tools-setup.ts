import { z } from 'zod';
import { ApiController } from '../api/api.controller';
import { badParam } from '../api/list-params';
import { assertTokenOperation, PERSONAL_TOKEN_KEY, TokenOperation } from '../auth/personal-token';
import { ConsoleEndpointsController } from '../console/endpoints.controller';
import { ProjectsController } from '../console/projects.controller';
import { RequestWithPrincipal, TokenPrincipal } from '../service-api/principal';
import { CREATABLE_PROVIDERS } from '../service-api/source-input';
import type { McpDeps, ProjectTool, RegisterTool } from './mcp-tools';

/**
 * SPEC-mcp-agent CAP-6 (ADR-305): công cụ dựng đường đi webhook. Vẫn là handler console — kiểm đầu vào, trần, audit nằm
 * trong handler; ở đây chỉ chọn TRƯỜNG agent được gửi. Secret ký chỉ ra ở kết quả `create_endpoint` (công cụ ghi ->
 * token chỉ đọc không tới được), không log.
 */

/** NUL làm Postgres ném lỗi (-> 500) và nhiều handler console chưa chặn: chặn cho mọi công cụ setup, kể cả trường lồng. */
function noNul<T>(args: T): T {
  for (const [field, v] of Object.entries(args as Record<string, unknown>)) {
    if (JSON.stringify(v)?.includes('\\u0000')) throw badParam(field, `${field} không được chứa ký tự NUL`);
  }
  return args;
}

const name = z.string().max(255).describe('Display name, 1-255 characters');
const eventTypes = z.array(z.string().max(200)).max(50).describe('Event type patterns, e.g. ["order.paid", "payment.*", "*"]');
const sourceIds = z.array(z.string().max(200)).max(50).optional().describe('Only events from these sources (ids from create_source or list_sources); omit for every source');
const id = (what: string) => z.string().max(200).describe(what);

// PayOS: nối bằng khoá bí mật của tài khoản thanh toán — làm trong console, không đi qua agent (SPEC non-goals).
const providers = CREATABLE_PROVIDERS.filter((p) => p !== 'payos') as [string, ...string[]];

export const SETUP_PROJECT_TOOLS: ProjectTool[] = [
  {
    name: 'create_source',
    handler: ApiController.prototype.createSource,
    description:
      'Create a webhook source (where a provider sends). Configure ingestUrl at the provider (if null, the hub base URL + webhookUrl). ' +
      '"secret" is the signing secret you also configure at the provider; it is stored encrypted and never returned. PayOS is connected in the console only. Needs a full-access token.',
    args: {
      provider: z.enum(providers),
      name,
      secret: z.string().max(512).optional().describe('8-512 characters; required unless the generic scheme is "unverified"'),
      verificationConfig: z.record(z.string(), z.unknown()).optional().describe('Required for provider "generic": how to verify, e.g. {"scheme":"hmac","header":"x-signature","idempotency":{"header":"x-id"},"eventType":"order.paid"}'),
    },
    run: async (api, t, a, principal) => {
      const source = (await api.createSource(t, principal.id, noNul(a), { principal } as unknown as RequestWithPrincipal)) as Record<string, unknown>;
      // Cùng trường `webhookUrl` như GET sources của console: `ingestUrl` là null khi hub không có URL công khai.
      return { ...source, webhookUrl: `/hooks/${source.provider}/${source.sourceKey}` };
    },
  },
  {
    name: 'create_endpoint',
    handler: ConsoleEndpointsController.prototype.create,
    description:
      'Create a webhook destination AND its subscription in one step. The hub calls the URL with a verification challenge the service must echo back. ' +
      'Returns signingSecret ONCE: save it in the receiving service now, it cannot be read again. Do not also call create_subscription for the same events. Needs a full-access token.',
    args: { name, url: z.string().max(2048).describe('http(s) URL that receives the events'), eventTypes, sourceIds },
    run: (_api, t, a, principal, deps) => deps.endpoints.create(t, principal.id, noNul(a)),
  },
  {
    name: 'create_subscription',
    handler: ApiController.prototype.createSubscription,
    description: 'Send more event types to an existing destination. Needs a full-access token.',
    args: {
      destinationId: id('Destination id (uuid) from create_endpoint or list_destinations'),
      name,
      eventTypes,
      sourceIds,
      template: z.string().max(10_000).optional().describe('Message template for chat destinations'),
    },
    run: (api, t, a, principal) => api.createSubscription(t, principal.id, noNul(a)),
  },
  {
    name: 'set_subscription_active',
    handler: ApiController.prototype.updateSubscription,
    description: 'Turn a subscription on or off. Nothing else can be changed. Needs a full-access token.',
    args: { subscriptionId: id('Subscription id (uuid) from list_subscriptions'), active: z.boolean() },
    run: (api, t, a, principal) => api.updateSubscription(t, principal.id, a.subscriptionId, { isActive: a.active }),
  },
];

/** `create_project` không thuộc project nào nên không qua `resolveProjectScope` (như route console: `@NoProjectScope`). */
export function registerCreateProject(register: RegisterTool, deps: McpDeps, principal: TokenPrincipal): void {
  const operation: TokenOperation | undefined = Reflect.getMetadata(PERSONAL_TOKEN_KEY, ProjectsController.prototype.create);
  if (!operation) throw new Error('MCP: ProjectsController.create chưa khai @AllowPersonalToken');
  register(
    'create_project',
    operation,
    'Create a project; you become its owner. Its id is the projectId of the other tools. Needs a full-access token.',
    {
      slug: z.string().max(100).describe('Unique, ^[a-z0-9][a-z0-9-]{2,62}$'),
      name,
      environment: z.enum(['test', 'live']).optional().describe('Default "test"; "live" needs a verified email'),
    },
    async (a) => {
      assertTokenOperation(principal, operation);
      return deps.projects.create({ principal: { ...principal } } as RequestWithPrincipal, principal.id, noNul(a));
    },
  );
}

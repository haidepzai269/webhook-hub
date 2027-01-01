import { z } from 'zod';
import type { RequestWithPrincipal } from '../service-api/principal';
import type { ProjectTool } from './mcp-tools';

/**
 * SPEC-mcp-agent CAP-9 (ADR-307): xoá và lưu trữ, mỗi công cụ gọi chính handler console nên điều kiện từ chối (409 còn
 * lịch sử giao), cascade và audit giống hệt nút trên console. `destructive` = annotation MCP để client hỏi người dùng.
 */
const uuid = (what: string) => z.string().max(200).describe(what);
const subscriptionId = uuid('Subscription id (uuid) from list_subscriptions');
const destinationId = uuid('Destination id (uuid) from list_destinations');
const sourceId = uuid('Source id (uuid) from list_sources');
const reason = z.string().max(2000).optional().describe('Why, stored in the audit log');

const IRREVERSIBLE = 'IRREVERSIBLE: neither this hub’s console nor MCP can restore it. Confirm with the user first. ';

export const REMOVE_TOOLS: ProjectTool[] = [
  {
    name: 'delete_subscription',
    handler: 'deleteSubscription',
    destructive: true,
    description:
      'Permanently delete a subscription that has never had a delivery. Refused (conflict) if any delivery refers to it: ' +
      'delivery history is kept, use archive_subscription instead. Needs a full-access token.',
    args: { subscriptionId, reason },
    run: (api, t, a, principal) => api.deleteSubscription(t, principal.id, a.subscriptionId, a.reason),
  },
  {
    name: 'delete_destination',
    handler: 'deleteDestination',
    destructive: true,
    description:
      'Permanently delete a destination that no subscription points to, archived subscriptions included. Otherwise refused (conflict): ' +
      'use archive_destination instead. Needs a full-access token.',
    args: { destinationId, reason },
    run: (api, t, a, principal) => api.deleteDestination(t, principal.id, a.destinationId, a.reason),
  },
  {
    name: 'archive_source',
    handler: 'archiveSource',
    destructive: true,
    description:
      'Archive a source: it stops accepting webhooks, disappears from lists and its stored provider credentials are erased. ' +
      'Subscriptions that only filtered on this source are archived too. Received events are kept. ' +
      'The webhook URL registered at the provider is not removed. ' +
      IRREVERSIBLE +
      'Needs a full-access token.',
    args: { sourceId, reason },
    // `principal` mang scope của project đang gọi: handler đòi thêm manage:endpoints trên req.principal (ADR-161 L1).
    run: (api, t, a, principal) =>
      api.archiveSource(t, principal.id, a.sourceId, { reason: a.reason }, { principal } as unknown as RequestWithPrincipal),
  },
  {
    name: 'archive_destination',
    handler: 'archiveDestination',
    destructive: true,
    description:
      'Archive a destination and every subscription that sends to it: no new deliveries are created. ' +
      'Deliveries already pending or retrying still run; history is kept. ' +
      IRREVERSIBLE +
      'Needs a full-access token.',
    args: { destinationId, reason },
    run: (api, t, a, principal) => api.archiveDestination(t, principal.id, a.destinationId, { reason: a.reason }),
  },
  {
    name: 'archive_subscription',
    handler: 'archiveSubscription',
    destructive: true,
    description:
      'Archive a subscription: it never matches new events and disappears from lists; delivery history is kept. ' +
      IRREVERSIBLE +
      'Needs a full-access token.',
    args: { subscriptionId, reason },
    run: (api, t, a, principal) => api.archiveSubscription(t, principal.id, a.subscriptionId, { reason: a.reason }),
  },
];

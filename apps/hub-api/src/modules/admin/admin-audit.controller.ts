import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '@hub/database';
import { SessionGuard } from '../auth/session.guard';
import { OperatorGuard } from '../console/operator.guard';
import { NoProjectScope } from '../service-api/require-scope.decorator';
import { hubError } from '../errors/hub-error';
import {
  assertFlatQuery,
  badParam,
  isAuditId,
  parsePageCursor,
  type Keyset,
  type PageDir,
  parseTextParam,
  parseTimeRange,
  parseUuidParam,
  slicePage,
} from '../api/list-params';

export const ADMIN_AUDIT_DEFAULT_LIMIT = 25;
export const ADMIN_AUDIT_MAX_LIMIT = 100;
/** Tiền tố hành động: chữ thường, `.`, `_` — cùng bảng chữ với CHECK của cột `action`. */
const ACTION_RE = /^[a-z_.]{1,48}$/;

export interface AdminAuditQuery {
  limit?: string;
  /** Trang cũ hơn (`before`) / mới hơn (`after`); `cursor` = bí danh của `before`. */
  before?: string;
  after?: string;
  cursor?: string;
  actorId?: string;
  actor?: string;
  action?: string;
  target?: string;
  from?: string;
  to?: string;
  /** `1` = bỏ các dòng `project.view`; lọc đích danh `action=project.view` thì cờ này không có tác dụng. */
  hideViews?: string;
  targetProjectId?: string;
  targetUserId?: string;
}

function parseLimit(raw: unknown): number {
  if (raw === undefined || raw === '') return ADMIN_AUDIT_DEFAULT_LIMIT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > ADMIN_AUDIT_MAX_LIMIT) throw badParam('limit', `limit là số nguyên 1–${ADMIN_AUDIT_MAX_LIMIT}`);
  return n;
}

/** Cursor hỏng -> 400 `invalid_cursor` (story S2), không phải `bad_request` chung. */
function parseCursor(before: string | undefined, after: string | undefined): { dir: PageDir; cursor?: Keyset } {
  try {
    return parsePageCursor(before, after, isAuditId);
  } catch {
    const field = after ? 'after' : 'before';
    throw hubError('invalid_cursor', { field }, 'Cursor không hợp lệ — quay về trang mới nhất');
  }
}

/**
 * Admin S1/S2 (SPEC-admin-console §4.1): `GET /api/v1/admin/audit` — nhật ký admin, keyset `(at, id)` mới -> cũ. CHỈ admin
 * (`OperatorGuard`); người thường 403 `operator_required`, không phiên 401 (SessionGuard). Trả đúng các cột của §4.1 —
 * không id người, không IP, không requestId.
 */
@Controller('api/v1/admin')
@UseGuards(SessionGuard, OperatorGuard)
export class AdminAuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('audit')
  @NoProjectScope('nhật ký admin xuyên project — CHỈ admin (OperatorGuard), bảng hub.admin_audit_log không có tenant_id (ADR-0280)')
  async list(@Query() q: AdminAuditQuery) {
    assertFlatQuery(q);
    const limit = parseLimit(q?.limit);
    if ((q?.cursor && (q.before || q.after)) || (q?.before && q.after)) throw badParam('cursor', 'Chỉ truyền một trong cursor / before / after');
    const { dir, cursor } = parseCursor(q?.before || q?.cursor || undefined, q?.after || undefined);
    const action = q?.action || undefined;
    if (action && !ACTION_RE.test(action)) throw badParam('action', 'action không hợp lệ');
    const rows = await this.prisma.adminAudit().page({
      limit,
      dir,
      cursor,
      actorId: parseUuidParam(q?.actorId, 'actorId'),
      actorEmail: parseTextParam(q?.actor, 'actor', 64),
      action,
      target: parseTextParam(q?.target, 'target', 64),
      hideViews: q?.hideViews === '1' && action !== 'project.view',
      ...parseTimeRange(q?.from, q?.to),
      targetProjectId: parseUuidParam(q?.targetProjectId, 'targetProjectId'),
      targetUserId: parseUuidParam(q?.targetUserId, 'targetUserId'),
    });
    const page = slicePage(rows, limit, dir, !!cursor, (r) => ({ at: r.cursorAt, id: r.id }));
    return {
      items: page.items.map((r) => ({
        id: r.id,
        at: r.at,
        actorEmail: r.actorEmail,
        action: r.action,
        targetKind: r.targetKind,
        targetLabel: r.targetLabel,
        reason: r.reason,
        meta: r.meta,
      })),
      nextCursor: page.next,
      prevCursor: page.prev,
    };
  }
}

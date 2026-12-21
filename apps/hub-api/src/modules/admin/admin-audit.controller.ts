import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '@hub/database';
import { SessionGuard } from '../auth/session.guard';
import { OperatorGuard } from '../console/operator.guard';
import { NoProjectScope } from '../service-api/require-scope.decorator';
import { hubError } from '../errors/hub-error';
import { decodeCursor, encodeCursor } from '../flow/flow.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ADMIN_AUDIT_DEFAULT_LIMIT = 50;
export const ADMIN_AUDIT_MAX_LIMIT = 200;

export interface AdminAuditQuery {
  limit?: string;
  cursor?: string;
  actorId?: string;
  action?: string;
  targetProjectId?: string;
  targetUserId?: string;
}

function uuidParam(name: string, v: unknown): string | undefined {
  if (v === undefined || v === '') return undefined;
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw hubError('bad_request', { field: name }, `${name} phải là UUID`);
  return v.toLowerCase();
}

/**
 * Admin S1 (SPEC-admin-console §4.1): `GET /api/v1/admin/audit` — nhật ký admin, keyset `(at, id)` mới -> cũ. CHỈ admin
 * (`OperatorGuard`); người thường 403 `operator_required`, không phiên 401 (SessionGuard). Trang web thuộc S2.
 */
@Controller('api/v1/admin')
@UseGuards(SessionGuard, OperatorGuard)
export class AdminAuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('audit')
  @NoProjectScope('nhật ký admin xuyên project — CHỈ admin (OperatorGuard), bảng hub.admin_audit_log không có tenant_id (ADR-0280)')
  async list(@Query() q: AdminAuditQuery) {
    const rawLimit = q?.limit === undefined || q.limit === '' ? ADMIN_AUDIT_DEFAULT_LIMIT : Number(q.limit);
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > ADMIN_AUDIT_MAX_LIMIT) {
      throw hubError('bad_request', { field: 'limit' }, `limit là số nguyên 1–${ADMIN_AUDIT_MAX_LIMIT}`);
    }
    if (q?.action !== undefined && (typeof q.action !== 'string' || q.action.length > 48)) throw hubError('bad_request', { field: 'action' }, 'action không hợp lệ');
    const c = q?.cursor ? decodeCursor(q.cursor) : undefined;
    if (c && !/^\d{1,18}$/.test(c.key)) throw hubError('bad_request', { field: 'cursor' }, 'cursor không hợp lệ — dùng đúng nextCursor của trang trước');
    const rows = await this.prisma.adminAudit().page({
      limit: rawLimit,
      cursor: c ? { at: c.at, id: c.key } : undefined,
      actorId: uuidParam('actorId', q?.actorId),
      action: q?.action || undefined,
      targetProjectId: uuidParam('targetProjectId', q?.targetProjectId),
      targetUserId: uuidParam('targetUserId', q?.targetUserId),
    });
    const items = rows.slice(0, rawLimit);
    const last = items[items.length - 1];
    return {
      items: items.map(({ cursorAt: _c, ...r }) => r),
      nextCursor: rows.length > rawLimit && last ? encodeCursor(last.cursorAt, last.id) : null,
    };
  }
}

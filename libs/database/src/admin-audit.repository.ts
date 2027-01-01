import { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

export type AdminTargetKind = 'account' | 'project' | 'notice' | 'feedback' | 'signal' | 'system';

export interface AdminAuditInput {
  actorId: string;
  action: string;
  targetKind: AdminTargetKind;
  targetUserId?: string | null;
  targetProjectId?: string | null;
  targetLabel: string;
  reason?: string | null;
  /** CHỈ số/nhãn — không nội dung khách, không secret (SPEC-admin-console §3). */
  meta?: Record<string, unknown>;
  requestId?: string | null;
  ip?: string | null;
}

export interface AdminAuditRow {
  id: string;
  at: Date;
  actorId: string;
  actorEmail: string | null;
  action: string;
  targetKind: string;
  targetUserId: string | null;
  targetProjectId: string | null;
  targetLabel: string;
  reason: string | null;
  meta: unknown;
  requestId: string | null;
  ip: string | null;
  cursorAt: string;
}

export interface AdminAuditFilter {
  limit: number;
  /** Keyset `(at, id)`: trang CŨ HƠN cursor. */
  cursor?: { at: string; id: string };
  actorId?: string;
  action?: string;
  targetProjectId?: string;
  targetUserId?: string;
}

/**
 * Admin S1 (ADR-0277/0280): CHỖ DUY NHẤT chạm `hub.admin_audit_log` — bảng KHÔNG `tenant_id`, KHÔNG RLS (cố ý: hành động
 * xuyên project của hub, owner không được đọc). Gate `bb5` cấm `prisma.adminAuditLog.` ngoài `libs/database/src`.
 * Chỉ ghi thêm: DB chặn UPDATE/DELETE/TRUNCATE bằng REVOKE + trigger, nên repo này KHÔNG có hàm sửa/xoá.
 * Truyền `tx` để ghi CÙNG transaction với hành động.
 */
export class AdminAuditRepository {
  constructor(private readonly db: Db) {}

  async insert(input: AdminAuditInput): Promise<{ id: string }> {
    const row = await this.db.adminAuditLog.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        targetKind: input.targetKind,
        targetUserId: input.targetUserId ?? null,
        targetProjectId: input.targetProjectId ?? null,
        targetLabel: input.targetLabel.slice(0, 255),
        reason: input.reason ?? null,
        meta: (input.meta ?? {}) as Prisma.InputJsonValue,
        requestId: input.requestId ?? null,
        ip: input.ip ?? null,
      },
      select: { id: true },
    });
    return { id: row.id.toString() };
  }

  /** Keyset `(at DESC, id DESC)` — trả tối đa `limit + 1` dòng (dòng thừa = còn trang sau). */
  async page(f: AdminAuditFilter): Promise<AdminAuditRow[]> {
    const conds: Prisma.Sql[] = [];
    if (f.actorId) conds.push(Prisma.sql`AND l.actor_id = ${f.actorId}::uuid`);
    if (f.action) conds.push(Prisma.sql`AND l.action = ${f.action}`);
    if (f.targetProjectId) conds.push(Prisma.sql`AND l.target_project_id = ${f.targetProjectId}::uuid`);
    if (f.targetUserId) conds.push(Prisma.sql`AND l.target_user_id = ${f.targetUserId}::uuid`);
    if (f.cursor) conds.push(Prisma.sql`AND (l.at, l.id) < (${f.cursor.at}::timestamp AT TIME ZONE 'UTC', ${f.cursor.id}::bigint)`);
    const rows = await this.db.$queryRaw<(Omit<AdminAuditRow, 'id'> & { id: bigint })[]>(Prisma.sql`
      SELECT l.id, l.at, l.actor_id AS "actorId", u.email AS "actorEmail", l.action, l.target_kind AS "targetKind",
             l.target_user_id AS "targetUserId", l.target_project_id AS "targetProjectId", l.target_label AS "targetLabel",
             l.reason, l.meta, l.request_id AS "requestId", l.ip,
             to_char(l.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') AS "cursorAt"
      FROM hub.admin_audit_log l
      LEFT JOIN hub.users u ON u.id = l.actor_id
      WHERE true ${conds.length ? Prisma.join(conds, ' ') : Prisma.empty}
      ORDER BY l.at DESC, l.id DESC
      LIMIT ${f.limit + 1}`);
    return rows.map((r) => ({ ...r, id: r.id.toString() }));
  }
}

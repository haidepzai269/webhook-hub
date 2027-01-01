import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdminAuditInput, PrismaService } from '@hub/database';

/** Cửa sổ gộp `project.view` (ĐỀ XUẤT 30 phút — chờ Admin duyệt, SPEC-admin-console §3.1.2-1). */
export const PROJECT_VIEW_WINDOW_MS = 30 * 60_000;
/** Trần số khoá của Map gộp (đề xuất 5 000 khoá `adminId:projectId`). */
export const PROJECT_VIEW_MAX_KEYS = 5_000;

export interface AdminAuditOptions {
  windowMs?: number;
  maxKeys?: number;
  now?: () => number;
}
export const ADMIN_AUDIT_OPTIONS = Symbol('ADMIN_AUDIT_OPTIONS');

export interface ProjectViewContext {
  path?: string;
  requestId?: string | null;
  ip?: string | null;
}

/**
 * Admin S1 (ADR-0277): CHỖ DUY NHẤT ghi `hub.admin_audit_log`.
 *   - `record(input, tx?)`: ghi một dòng, truyền `tx` để CÙNG transaction với hành động (cùng commit hoặc cùng huỷ).
 *   - `recordProjectView(...)`: admin vào project mình không là thành viên -> 1 dòng `project.view` / (admin, project) /
 *     cửa sổ. Bộ nhớ tiến trình (KHÔNG Redis, R1) — nhiều instance có thể ghi trùng, chấp nhận (SPEC §3.1.2).
 *
 * Chống đua: NGAY ĐẦU đặt marker (Promise của lệnh INSERT) vào Map rồi mới chạm DB; request song song cùng khoá thấy
 * marker thì `await` cùng Promise, KHÔNG INSERT thêm. INSERT xong -> thay marker bằng mốc thời gian (TTL tính từ lúc
 * INSERT xong). INSERT lỗi -> xoá marker (request sau thử lại) và lỗi lan cho cả request đang chờ (fail-đóng: đây là cam
 * kết truy vết "mỗi lần vào đều có dấu vết").
 */
@Injectable()
export class AdminAuditService {
  /** khoá `adminId:projectId` -> mốc ms của lần ghi gần nhất, hoặc Promise (đang ghi). Thứ tự chèn = độ cũ. */
  private readonly seen = new Map<string, number | Promise<void>>();
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(ADMIN_AUDIT_OPTIONS) opts?: AdminAuditOptions,
  ) {
    this.windowMs = opts?.windowMs ?? PROJECT_VIEW_WINDOW_MS;
    this.maxKeys = opts?.maxKeys ?? PROJECT_VIEW_MAX_KEYS;
    this.now = opts?.now ?? Date.now;
  }

  record(input: AdminAuditInput, tx?: Prisma.TransactionClient): Promise<{ id: string }> {
    return this.prisma.adminAudit(tx).insert(input);
  }

  /**
   * ADR-0287: thao tác GHI của admin trên một project -> MỘT dòng `project.write` MỖI lần (KHÔNG gộp như `project.view`),
   * chỉ admin đọc. Tạm thời cho tới khi S2b/S3c có hành động riêng. Truyền `tx` để cùng commit với hành động.
   */
  async recordProjectWrite(
    adminId: string,
    projectId: string,
    label: string,
    ctx: ProjectViewContext & { method: string; meta?: Record<string, unknown> },
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.record(
      {
        actorId: adminId,
        action: 'project.write',
        targetKind: 'project',
        targetProjectId: projectId,
        targetLabel: label,
        meta: { method: ctx.method, path: (ctx.path ?? '').slice(0, 200), ...ctx.meta },
        requestId: ctx.requestId ?? null,
        ip: ctx.ip ?? null,
      },
      tx,
    );
  }

  /** Số khoá đang giữ (test trần kích thước). */
  get size(): number {
    return this.seen.size;
  }

  recordProjectView(adminId: string, projectId: string, label: string, ctx: ProjectViewContext = {}): Promise<void> {
    const key = `${adminId}:${projectId}`;
    const cur = this.seen.get(key);
    if (cur instanceof Promise) return cur; // đang ghi -> chờ cùng lệnh INSERT
    if (typeof cur === 'number' && this.now() - cur < this.windowMs) return Promise.resolve();
    this.makeRoom();
    const marker: Promise<void> = this.prisma
      .adminAudit()
      .insert({
        actorId: adminId,
        action: 'project.view',
        targetKind: 'project',
        targetProjectId: projectId,
        targetLabel: label,
        meta: { path: (ctx.path ?? '').slice(0, 200) },
        requestId: ctx.requestId ?? null,
        ip: ctx.ip ?? null,
      })
      .then(
        () => {
          this.seen.delete(key); // đưa xuống cuối thứ tự chèn = mới nhất
          this.seen.set(key, this.now());
        },
        (e) => {
          this.seen.delete(key);
          throw e;
        },
      );
    this.seen.delete(key);
    this.seen.set(key, marker); // đồng bộ, TRƯỚC khi nhường event loop -> request song song thấy marker
    return marker;
  }

  /** Giữ Map ≤ maxKeys: dọn khoá quá TTL, vẫn đầy thì xoá khoá cũ nhất; KHÔNG xoá marker đang chờ. */
  private makeRoom(): void {
    if (this.seen.size < this.maxKeys) return;
    const t = this.now();
    for (const [k, v] of this.seen) if (typeof v === 'number' && t - v >= this.windowMs) this.seen.delete(k);
    for (const [k, v] of this.seen) {
      if (this.seen.size < this.maxKeys) break;
      if (typeof v === 'number') this.seen.delete(k);
    }
  }
}

import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { RequestWithPrincipal, UserPrincipal } from '../service-api/principal';

/** Chuỗi actor của hub trong audit tenant — đứng thay id admin khi admin KHÔNG phải thành viên (ADR-0277, SPEC-admin-console §3.1.2-5). */
export const HUB_ACTOR = 'hub';

/**
 * Admin S1: danh tính ghi vào audit/cột `*_by` CỦA TENANT. Admin vào project mình không là thành viên (`viaOperator`,
 * do `ProjectScopeGuard` đặt cờ) -> `'hub'`; thành viên thật -> id thật. Hàm thuần.
 */
export function auditActor(p: Pick<UserPrincipal, 'id' | 'viaOperator'>): string {
  return p.viaOperator ? HUB_ACTOR : p.id;
}

/**
 * Chuỗi actor dạng `user:<id>`: tiền tố CHỈ thêm cho người thật — `'hub'` giữ nguyên (không bao giờ `user:hub`).
 * Truyền kết quả của `auditActor`/`@AuditActor()`.
 */
export function prefixedActor(actor: string, prefix = 'user:'): string {
  return actor === HUB_ACTOR ? actor : `${prefix}${actor}`;
}

/**
 * `@AuditActor()` — thay `@CurrentUser()` ở các tham số CHỈ dùng để ghi audit/`*_by` của tenant. `@CurrentUser()` GIỮ
 * NGUYÊN cho mục đích khác (id thật: khoá ngoại, tuỳ chọn cá nhân…).
 */
export const AuditActor = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const p = ctx.switchToHttp().getRequest<RequestWithPrincipal>().principal;
  if (!p || p.kind !== 'user' || !p.id) {
    throw new UnauthorizedException('Thiếu danh tính người dùng — route chưa được bảo vệ bởi SessionGuard');
  }
  return auditActor(p);
});

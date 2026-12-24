/**
 * VF2 (SPEC-verification §4.3): chỗ DUY NHẤT trong test được `new PrismaClient(`. Grep gác cổng §7.3 chặn chỗ khác.
 *
 * - `describeDb`: khối test cần Postgres/Redis thật. Chạy khi `RUN_DB_TESTS=1` (runner `npm run verify:db` luôn đặt).
 *   File nào dùng `describeDb` là file tầng L1; `verify:db` đỏ nếu còn skip (đóng H1).
 * - `newTestPrisma('app')`: kết nối của CODE ĐANG ĐƯỢC TEST — `DATABASE_URL`.
 * - `newTestPrisma('owner')`: CHỈ dựng/dọn fixture hoặc đọc xuyên tenant để assert — `VERIFY_DB_OWNER_URL`.
 *
 * Trước AU6 chỉ có một role (`hub_user`, owner + superuser), nên hai kết nối trùng nhau và mọi file cũ dùng `app`.
 * AU6 tạo role `hub_app`: khi đó file test phải tách fixture sang `owner`, và test RLS phải assert tiền đề
 * `current_user = hub_app, rolsuper = false, rolbypassrls = false` (§4.3, VT12).
 */
import { PrismaClient } from '@prisma/client';

export const describeDb: jest.Describe = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

export type TestDbRole = 'owner' | 'app';

export function testDbUrl(role: TestDbRole): string | undefined {
  if (role === 'owner') return process.env.VERIFY_DB_OWNER_URL || process.env.DATABASE_URL;
  return process.env.DATABASE_URL;
}

export function newTestPrisma(role: TestDbRole = 'app', urlOverride?: string): PrismaClient {
  const url = urlOverride ?? testDbUrl(role);
  return new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
}

/**
 * Admin S1 (ADR-0277): `hub.admin_audit_log` append-only (trigger chặn cả owner) và `actor_id` FK `users(id)` — user fixture
 * đã từng vào project như admin (ProjectScopeGuard ghi `project.view`) không xoá được nếu còn dòng nhật ký. Hàm này CHỈ
 * dùng trong afterAll của test: tạm vô hiệu trigger bằng kết nối OWNER, xoá dòng của đúng các user fixture, bật lại.
 */
export async function purgeAdminAuditForTestUsers(owner: PrismaClient, userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  // MỘT transaction: `ALTER TABLE` giữ khoá SHARE ROW EXCLUSIVE tới COMMIT -> không phiên nào khác (worker verify:db thứ
  // hai) thấy trigger đang tắt hay chen DISABLE/ENABLE vào giữa; lỗi thì ROLLBACK cả lệnh tắt.
  await owner.$transaction([
    owner.$executeRawUnsafe('ALTER TABLE hub.admin_audit_log DISABLE TRIGGER USER'),
    owner.$executeRawUnsafe('DELETE FROM hub.admin_audit_log WHERE actor_id = ANY($1::uuid[])', userIds),
    owner.$executeRawUnsafe('ALTER TABLE hub.admin_audit_log ENABLE TRIGGER USER'),
  ]);
}

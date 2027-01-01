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

/** PID backend Postgres của transaction `tx` (để biết ai đang giữ khoá). */
export async function backendPid(tx: Pick<PrismaClient, '$queryRaw'>): Promise<number> {
  const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
  return pid;
}

/**
 * Chờ tới khi có backend bị CHÍNH `holderPid` chặn (`pg_blocking_pids`) — không đếm "ai đó trong DB đang đợi khoá", vì
 * test chạy song song có thể mở cổng sớm và làm test xanh giả. Trả `false` khi `done()` xong trước hoặc hết ~5 s mà chưa
 * thấy; test PHẢI assert `true`.
 */
export async function untilBlockedBy(watcher: PrismaClient, holderPid: number, done: () => boolean): Promise<boolean> {
  for (let i = 0; i < 100 && !done(); i++) {
    const [{ n }] = await watcher.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${holderPid}::int = ANY(pg_blocking_pids(pid))`;
    if (n > 0) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

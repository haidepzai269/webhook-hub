/**
 * Admin S2 (SPEC-admin-console §12 L2): cờ `ADMIN_LOCKS_ENABLED` — công tắc thoát hiểm cho khoá tài khoản / khoá project
 * (S3a, S3b). MẶC ĐỊNH BẬT, kể cả production (Admin đã chốt, KHÁC `STORAGE_LOCK_ENABLED` mặc định tắt); chỉ `0`/`false`
 * mới tắt. Nơi dùng đọc MỘT lần lúc khởi động. S2 chưa dùng cờ để chặn gì.
 */
export function resolveAdminLocksEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.ADMIN_LOCKS_ENABLED ?? '').trim().toLowerCase();
  return v !== '0' && v !== 'false';
}

# S3a — Khoá tài khoản (không đăng nhập, không phiên, không refresh) + API khoá/mở khoá

**Mục tiêu:** Admin khoá/mở khoá một tài khoản (lý do ≥10 ký tự, đảo ngược được, idempotent, có nhật ký): tài khoản bị khoá mất mọi phiên ngay, không đăng nhập/refresh/OAuth được, thấy `account_locked` kèm mã `LK-…`.

- **Phụ thuộc:** S2. **Cỡ:** M-L. **Rủi ro:** TRUNG BÌNH-CAO (đụng auth: `issueSession`, `SessionGuard`; sai = khoá nhầm hoặc không khoá được). Không chạm đường nóng ingest.
- Spec: §3.2, §4.0 (`account_locked`, `admin_target_protected`), §4.1 (`POST /admin/accounts/:id/lock|unlock`), §6.1, §5.10 (màn đăng nhập), §10.4, §13 (0278).
- **Trang web `/admin/accounts` thuộc S3c** — S3a chỉ BE + màn `account_locked` phía đăng nhập.

## Phạm vi LÀM
1. Migration cột trên `hub.users`: `locked_at timestamptz NULL`, `locked_by uuid NULL FK users(id)`, `lock_reason text NULL`, `lock_ref varchar(12) NULL`, `CHECK ((locked_at IS NULL) = (locked_by IS NULL))`, partial index `users_locked_idx (locked_at) WHERE locked_at IS NOT NULL`. Bảng nóng: đầu file `SELECT set_config('lock_timeout','5s',false)` (mẫu `20261012100000_storage_quota`), cột nullable (không viết lại bảng). Ghi chú tiếng Việt đầu file. Mốc > mốc mới nhất trên master/nhánh (đã xác nhận đang là `20261014150000`, và S1 sẽ thêm một mốc).
2. `schema.prisma` + `prisma generate`. `IdentityRepository.lockUser/unlockUser` ở `libs/database/src/identity.repository.ts` (không rải `prisma.user.`; `user` đã nằm trong `MODELS` gate `bb5`).
3. `AdminAccountsService.lock/unlock` (`modules/admin/`): **một transaction**: `UPDATE users … WHERE id=$id AND locked_at IS NULL RETURNING` (0 dòng → `200 {changed:false}`, không ghi nhật ký, không đổi `lock_ref`) → `revokeUserSessions(userId, 'account_locked', now)` (đã xác nhận hàm ở `identity.repository.ts` dòng 349; `revoke_reason` `varchar(32)` vừa) → ghi `admin_audit_log` `account.lock` với `meta:{ref}`. Sau COMMIT: `notifyAccessRevoked(userId)` (dùng cùng chỗ `auth.service.ts` dòng ~293).
4. `mục tiêu là chính mình hoặc có is_operator` → `409 admin_target_protected`. `reason` thiếu/ngắn → `422 validation_failed field:"reason"`. Mở khoá: `locked_* = NULL WHERE locked_at IS NOT NULL`, ghi `account.unlock`, **không** khôi phục phiên.
5. API: `POST /api/v1/admin/accounts/:id/lock` và `/unlock` (body `{reason}` ≥10, ≤500; phản hồi `{id, locked, changed, lockRef?}`). Chỉ **hai route này** — `GET /admin/accounts` (danh sách) thuộc S3c. `@UseGuards(SessionGuard, OperatorGuard)` + `@NoProjectScope`.
6. Chặn cấp phiên: `AuthService.issueSession` (`apps/hub-api/src/modules/auth/auth.service.ts` dòng 498). **Lệch với spec:** spec §6.1 nói "đọc user đã có trong tx", nhưng hàm này **không đọc user** (chỉ `createSession` + ký token), còn đường refresh (dòng 275) chỉ có `row.userId`. Cần thêm **một lần đọc `locked_at`** (có thể là `idn.findUserById` đã tồn tại ở `identity.repository.ts` dòng 72) — dev đo xem có thêm truy vấn ở đường đăng nhập/refresh không (console, không phải ingest; vẫn cần nêu trong PR). Gọi ở cả ba nơi dùng: login mật khẩu (dòng 241), refresh (275), reset-password/accept-invitation (350) và hai OAuth (`google-oauth.service.ts` dòng 200, `github-oauth.service.ts` dòng 172).
   - Kiểm **sau** khi mật khẩu đúng (không thành oracle dò email); sai mật khẩu vẫn `invalid_credentials` một body.
7. `SessionGuard` (`apps/hub-api/src/modules/auth/session.guard.ts`): `findLiveSessionWithUser` đã `include user` (xác nhận hàm ở `identity.repository.ts` dòng 361) → thêm `if (user.lockedAt) throw 403 account_locked` (chiều sâu cho race). +0 truy vấn.
8. Mã lỗi `account_locked` (403, `params: lockRef`): thêm vào **cả** `libs/common/src/errors/catalog.ts` **và** `MESSAGES` của `apps/hub-api/src/modules/auth/auth-errors.ts` (đã xác nhận file có `MESSAGES` dòng 7 — các route `/auth/*` dùng `authError()` không qua filter); `docs/ERRORS.md` mục `## account_locked`; `admin_target_protected` (409) cùng chỗ. Body người bị khoá **không** có lý do nội bộ. Kiểm `libs/common/src/causes.ts` (dev xác minh) cho `cause` `wrong.policy_blocked`.
9. Cảnh báo email tới tài khoản khoá → `SUPPRESSED`: thêm `account_locked` vào `EligibilityProblem` ở `apps/hub-worker/src/scheduler/alert-email.sender.ts` (đã xác nhận file tồn tại; dev đọc định danh `EligibilityProblem`).
10. Web: `hubFetch` (`apps/web/src/lib/hub/client.ts` — dev xác minh) điều hướng `/login?locked=1` khi gặp `403 account_locked` (cùng cách xử lý 401); trang đăng nhập hiện "Tài khoản của bạn đang bị khoá. Liên hệ <địa chỉ hỗ trợ> và nêu mã LK-…". `HUB_SUPPORT_EMAIL` **chưa có** (§14 #7) → chưa có địa chỉ thì chỉ hiện mã `LK-…`.
11. Cờ `ADMIN_LOCKS_ENABLED` — **Admin đã chốt: mặc định BẬT ở production** (không đặt biến = bật; `0`/`false` = tắt). **Khác tiền lệ `STORAGE_LOCK_ENABLED`**, vốn mặc định TẮT ở production (`ingest.service.ts` ~dòng 198, đã đọc): ghi rõ khác biệt này ở ADR 0278, ở `.env.example` và `docs/DEPLOYMENT.md` (bảng env), để không ai suy ra "giống nhau". Tắt ⇒ bỏ qua kiểm khoá ở `issueSession`/`SessionGuard`. **Cờ KHÔNG tạo ở đây:** hàm `resolveAdminLocksEnabled()` + `.env.example` + bảng env `DEPLOYMENT.md` do **S2** tạo (S2 mục 3b); S3a chỉ **import** hàm đó (S3a phụ thuộc S2 nên luôn có sẵn) và viết ADR 0278 + runbook. **Ghi chú runbook tắt khẩn cấp** (đưa vào ADR 0278/0279 và mô tả PR): khi chính cơ chế khoá gây sự cố đăng nhập/ingest, đặt `ADMIN_LOCKS_ENABLED=0` rồi restart `hub-api` (và `hub-worker` nếu đọc cờ) — **mọi tài khoản/project đang bị khoá hoạt động lại ngay** và dữ liệu bị 423 trong lúc khoá không tự quay lại; sau xử lý sự cố bật lại cờ và khoá lại thủ công những đối tượng cần thiết. Dev kiểm cờ thật sự được đọc ở restart, không cần redeploy code.
12. ADR **0278**.

## Phạm vi KHÔNG LÀM
- Không khoá project của tài khoản bị khoá (hai cờ độc lập). Không trang danh sách tài khoản (S3c). Không nút Thông báo (S5b).
- Không xoá tài khoản. Không giáng cấp admin. Không đổi `AuthRateLimiter`.
- Không email nhắc người bị khoá. Không thêm Redis.

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/hub-api/src/modules/auth/auth.service.ts` (issueSession dòng 498; login 241; refresh 275; reset 350; logoutAll 293); `google-oauth.service.ts:200`, `github-oauth.service.ts:172`; `apps/hub-api/src/modules/auth/session.guard.ts`; `libs/database/src/identity.repository.ts` (`revokeUserSessions` 349, `findLiveSessionWithUser` 361, `recordAuthAudit` 468, `findUserById` 72); `apps/hub-api/src/modules/auth/auth-errors.ts`; `libs/common/src/errors/catalog.ts`; `apps/hub-worker/src/scheduler/alert-email.sender.ts`.
**Dev phải xác minh:** `libs/common/src/causes.ts`; `apps/web/src/lib/hub/client.ts` chỗ xử lý 401; trang đăng nhập `apps/web/src/app/(admin)/(auth)/`; luồng mật khẩu reset/accept-invitation có đi qua `issueSession` đúng như spec; `notifyAccessRevoked` import path (`modules/realtime/access-revocation`); tên bảng/cột Prisma của `users`.

## Tiêu chí xong (kiểm được)
- `*-db.spec.ts` (CI "db L1"): đăng nhập → admin khoá → phiên cũ 401/403 ngay request kế; refresh thất bại; đăng nhập đúng mật khẩu → `account_locked` (kèm `lockRef`), sai mật khẩu → `invalid_credentials`; OAuth Google và GitHub (mỗi provider một ca) → `account_locked`; reset-password cho tài khoản khoá → `account_locked` ở bước cấp phiên; mở khoá → đăng nhập lại được; socket đang mở bị ngắt (`notifyAccessRevoked` được gọi).
- Admin tự khoá / khoá admin khác → `409 admin_target_protected`.
- Hai admin khoá song song → đúng 1 `changed:true`, 1 `changed:false`, **một** dòng `account.lock` trong `admin_audit_log`; `lock_ref` không đổi.
- `reason` thiếu/ngắn → `422 validation_failed field:"reason"`. Lặp khoá → `200 changed:false`, không dòng nhật ký mới.
- `lockReason` không xuất hiện trong bất kỳ body nào dành cho người bị khoá (test grep body); CSRF thiếu → `403 csrf_failed` cho hai route.
- `admin-guard-coverage.spec.ts` (từ S2) tự phủ hai route mới và xanh.
- `error-catalog.spec.ts` xanh (mục `## account_locked`, `## admin_target_protected` ở ERRORS.md).
- `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` xanh; `redis-budget.spec.ts` không đổi (S3a không đụng ingest/Redis).
- Cờ: **không đặt biến ⇒ bật ⇒ chặn** (test mặc định ở `NODE_ENV=production`); `ADMIN_LOCKS_ENABLED=0` ⇒ tài khoản đã khoá đăng nhập lại được (test).

## Bất biến BB
- **BB-5:** `users` không có `tenant_id`, không RLS (hiện trạng); chỉ qua `IdentityRepository`, thêm hàm có tên, không `prisma.user.` rải rác (gate `bb5`). Truy vấn xuyên tenant của khu admin qua `admin*AcrossTenants` (S3c).
- **BB-1/2/3/4:** không liên quan; project của tài khoản bị khoá vẫn nhận ingest, delivery vẫn chạy.
- Bảo mật: không oracle dò email; so mật khẩu giữ nguyên (không đụng `timingSafeEqual` chữ ký).

## ADR
**0278** (spec §13): điểm chặn `issueSession` + `SessionGuard`, thu hồi phiên, project không khoá theo, `lock_ref`, kháng nghị qua email hỗ trợ. Kiểm số trên master. Ghi trong ADR việc thêm một lần đọc user ở `issueSession` (lệch spec §6.1).

## Rollback
Tắt `ADMIN_LOCKS_ENABLED` (mặc định BẬT, Admin đã chốt) để thoát hiểm — nhưng **người đã bị khoá sẽ đăng nhập lại được**, phải nói rõ trong runbook (xem mục 11). Revert PR: cột nullable còn lại vô hại. Tài khoản khoá nhầm: mở khoá qua `POST …/unlock` (cần S3c cho UI; trước đó dùng API/DB).

## Câu hỏi §14 liên quan
- **#7** `HUB_SUPPORT_EMAIL` — chưa có địa chỉ; chưa chốt thì màn khoá chỉ có mã `LK-…`.
- **#6** giáng cấp admin (để khoá được admin phải giáng cấp bằng DB trước).
- ~~Mặc định `ADMIN_LOCKS_ENABLED`~~ — **đã chốt: BẬT ở production** (khác tiền lệ `STORAGE_LOCK_ENABLED` mặc định tắt; ghi rõ ở ADR).
- **#10** lý do khoá có hiện ở danh sách (thuộc S3c).

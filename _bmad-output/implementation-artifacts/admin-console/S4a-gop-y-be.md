# S4a — Góp ý: backend hai phía (bảng, rate limit Postgres, che secret, API, test IDOR)

**Mục tiêu:** Người dùng đã xác minh email gửi/đọc góp ý của mình và admin đọc/trả lời/đổi trạng thái mọi góp ý qua API, với rate limit đếm bằng Postgres (không Redis), secret bị che trước khi lưu, và người này không đọc được góp ý người kia (404 cùng body).

- **Phụ thuộc:** **S1 + S2 (Admin đã chốt)** — S1: bảng `admin_audit_log` để ghi `feedback.reply`/`feedback.status`; S2: module `modules/admin/`, `OperatorGuard` + gate cho 4 route `/admin/feedback*`. **Cỡ:** M. **Rủi ro:** TRUNG BÌNH (BB-5 diễn giải mới; rate limit/race).
- Spec: §3.4, §4.3, §4.4.1–4.4.3, §4.1 (4 route feedback admin), §10.3, §11.1/11.3/11.4, §13 (0280, 0281).

> **Phụ thuộc đã chốt:** S4a đợi cả S1 và S2; 4 route admin nằm trong `modules/admin/`. (Phương án chuyển route admin sang S4c đã bị loại.) Story này cũng là nơi **tạo hàm che secret riêng dùng chung** `redactUserText` (§4.4.3) cho S5a — S5a phụ thuộc S4a vì lý do đó.

## Phạm vi LÀM
1. Migration `feedback_threads`, `feedback_messages` đúng cột/CHECK/index §3.4 (`user_id` FK CASCADE; `type` IN bug/idea/question; `status` IN new/wip/done; `msg_count` trần 200; `body` 1–2000; `UNIQUE (author_id, client_msg_id)`; index danh sách của tôi, hộp thư admin, partial `status='new'`, partial `(author_id, created_at DESC) WHERE author_kind='user'`). Mốc > mốc mới nhất. `GRANT` tường minh cho `hub_app`. Convention `id` (app sinh hay `gen_random_uuid()`): **dev xác minh theo model gần nhất** (`Alert`).
2. `FeedbackRepository` (người dùng: **mọi hàm nhận `userId` bắt buộc đặt vào `WHERE`**, không có hàm get/list theo `id` đơn thuần) và `AdminFeedbackRepository` (tách riêng, chỉ gọi sau `OperatorGuard`) ở `libs/database/src`. Thêm các model mới vào `MODELS` của gate `bb5` (`verify/lib/gates.ts` dòng 141).
3. API người dùng (§4.3), `SessionGuard`: `GET /feedback`, `GET /feedback/unread-count`, `POST /feedback`, `GET /feedback/:id` (đặt `user_read_at`), `POST /feedback/:id/messages`, `PATCH /feedback/:id` (đổi tên). `POST` bắt buộc `email_verified` (`email_not_verified` 403; `principal.emailVerified` đã có). Tiêu đề rỗng/bằng chuỗi mặc định "Không có tiêu đề feedback"/chỉ khoảng trắng → 422 `field:"title"`. `projectId` **không** đi qua `ProjectScopeGuard` (guard đó ghi nhật ký và đòi scope); service kiểm thành viên thật bằng `identity().findMembershipRole(userId, projectId)`; không phải thành viên → `not_found` (kể cả admin kèm project người khác).
4. API admin (§4.1): `GET /admin/feedback`, `GET /admin/feedback/:id` (đặt `admin_read_at`, **không** ghi nhật ký), `POST /admin/feedback/:id/messages` (≤2000, `clientMsgId`; `new→wip`; nhãn "Hub", không email admin), `PATCH /admin/feedback/:id` → ghi `admin_audit_log` `feedback.reply`/`feedback.status` với `meta` chỉ `{threadId}` (**không** nội dung). Danh sách không trả `preview` nội dung (đề xuất).
5. Rate limit **Postgres, không Redis** (§4.4.2; các số là **đề xuất**, hằng ở `libs/common/src/limits.ts` — đã xác nhận file tồn tại, ghi đè bằng env `FEEDBACK_*`): tin người dùng **5 / 10 phút** và **40 / 24 giờ**; hội thoại mới **8 / 24 giờ**; **200 tin / hội thoại**; độ dài 1000 (user) / 2000 (admin); tiêu đề 80. `retryAfter` = giây tới khi tin cũ nhất rời cửa sổ. Race: một transaction + `pg_advisory_xact_lock(hashtextextended($userId::text,0))`. Từ chối → `429 feedback_rate_limited` (`retryAfter`; filter tự đặt `Retry-After`) + `recordAuthAudit({userId, action:'feedback.rate_limited', ip})` (hàm ở `libs/database/src/identity.repository.ts` dòng 468) làm nguồn cho luật S6.
6. Che secret khi lưu (§4.4.3) — **hàm RIÊNG, KHÔNG sửa `scrubSecrets`/`PATTERNS` dùng chung** (rà soát N2): `libs/common/src/auth/redact.ts` (đã đọc: `PATTERNS` là `const` không export, `PATTERN_MIN_SAMPLES`, `MIN_SECRET_MATCH_LEN=8`, `scrubSecrets`) được `logger.ts`, `log-line.ts`, `sentry.ts`, `apps/web/src/lib/sentry/scrub.ts`, `quota/*` gọi trên mọi dòng log/sự kiện Sentry; thêm hex-64/URL-credential vào đó sẽ che nhầm `trace_id`/sha256 hợp lệ và đổi chuỗi log. Làm: (a) trong `redact.ts` **chỉ export** danh sách hiện có dưới dạng chỉ đọc (vd `export const SECRET_PATTERNS = PATTERNS`) — nội dung KHÔNG đổi ⇒ `redact-min-match.spec.ts`, `SECRET_PATTERN_COUNT`, test log/Sentry không đổi; (b) file mới (vd `libs/common/src/feedback/redact-user-text.ts`): `EXTRA_USER_TEXT_PATTERNS` (Stripe `sk_|rk_(live|test)_…`, GitHub `gh[pousr]_…`, JWT, hex 64 [**dễ báo nhầm sha256 — §14 #8**, mặc định che], URL có thông tin xác thực; mỗi mẫu khớp ≥ 8 ký tự) và hàm **`redactUserText(s): {text, redacted}`** = quét `SECRET_PATTERNS` (tái dùng, không sao chép) rồi `EXTRA_USER_TEXT_PATTERNS`; **định dạng thay thế `[đã che: <tiền-tố>…]`** (vd `[đã che: hk_live_…]`) thuộc hàm riêng này, tiền-tố lấy từ bảng ánh xạ mẫu→tiền-tố (không lấy từ chính khớp). Lưu bản đã che, trả `redacted:n`, cột `redacted_count`. **Che chạy ở service** (không tin client). Idempotent: che lần hai không đổi. Gợi ý che tức thời ở client dùng cùng danh sách mẫu (S4b), server vẫn quyết. **Hồi quy bắt buộc:** `scrubSecrets("<64 hex>")` và `scrubSecrets("https://u:pw@host")` vẫn trả nguyên (danh sách dùng chung không đổi).
7. Mã lỗi `feedback_rate_limited` (429, `params: retryAfter`) vào `libs/common/src/errors/catalog.ts` + `docs/ERRORS.md`; dùng lại `email_not_verified`, `not_found`, `validation_failed`, `conflict`.
8. Module `apps/hub-api/src/modules/feedback/` (controller người dùng); đăng ký ở `app.module.ts` (dev xác minh). **`FeedbackController` không inject `RedisService`.**
9. ADR **0280 đã được viết ở S1** (bảng không `tenant_id` đầu tiên là `admin_audit_log`): S4a chỉ **bổ sung** bằng file `docs/adr/bo-sung/0280-<ngày>-<slug>.md` (thêm `feedback_*` + quy tắc repository bắt buộc `userId`) — không tạo ADR 0280 mới. **0281** (che secret: hàm riêng, không đụng `scrubSecrets`).

## Phạm vi KHÔNG LÀM
- Không UI (S4b/S4c). Không socket/realtime (polling, §4.3). Không đính kèm file/ảnh. Không trang góp ý toàn trang. Không email nhắc khi admin trả lời (§14 #15 mặc định: không).
- Không `tenant_id` cho bảng feedback. Không Redis. Không gửi nội dung góp ý vào `admin_audit_log`.

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `libs/common/src/auth/redact.ts` (dòng 29–49); `libs/common/src/limits.ts` (tồn tại); `libs/database/src/identity.repository.ts` (`recordAuthAudit` 468); `apps/hub-api/src/modules/auth/auth.controller.ts` có `resend-verification` (dòng 231); `verify/lib/gates.ts` `MODELS` dòng 141; `apps/hub-api/src/modules/alerts/alerts-api.ts` (mẫu `sendTestAlertEmail` đếm 3/giờ qua `auth_audit` dòng 374); `apps/hub-api/test/redis-budget.spec.ts` (mẫu test cấu trúc `design:paramtypes` — spec nói ~dòng 675, **tôi chưa mở dòng đó**). Chưa có gì tên "feedback" trong `apps/hub-api/src` hoặc `schema.prisma` (grep rỗng).
**Dev phải xác minh:** `app.module.ts`; kiểu `UserPrincipal` có `emailVerified`; cách `ServiceExceptionFilter` đặt `Retry-After`; `libs/common/src/errors/catalog.ts` khuôn; `findMembershipRole` chữ ký.

## Tiêu chí xong (kiểm được)
- **IDOR test** (`*-db.spec.ts`, bắt buộc): A, B hai người dùng; B tạo thread; A gọi `GET/PATCH /feedback/:idB`, `POST /feedback/:idB/messages`, `GET /feedback` → `404 not_found` với body **trùng từng byte** (trừ `requestId`) body của id không tồn tại; A không thấy thread B trong danh sách; admin xem cả hai.
- Rate limit: 6 tin/10 phút → tin thứ 6 `feedback_rate_limited` + `retryAfter` đúng; 10 request song song → không vượt trần (advisory lock); lần từ chối ghi `auth_audit` `feedback.rate_limited`.
- Che secret: bảng mẫu của `redactUserText` (mỗi mẫu một ca) + chuỗi thường không bị che; idempotent; `redacted:n` đúng; bản gốc không có trong DB/log (test grep log `capture`); **hồi quy `scrubSecrets` không đổi** (ca hex-64/URL ở mục 6) và `redact-min-match.spec.ts` xanh không sửa.
- Chưa xác minh email → 403 `email_not_verified`; đọc góp ý của mình **không** cần xác minh.
- Cấu trúc: `Reflect.getMetadata('design:paramtypes', FeedbackController)` không chứa `RedisService` (mẫu `redis-budget.spec.ts`); gate `no-redis-in-admin` mở rộng cho `modules/feedback/`.
- `admin-guard-coverage.spec.ts` phủ 4 route admin mới; CSRF thiếu → `csrf_failed`; `lockReason` không có trong API người dùng.
- `error-catalog.spec.ts`, `redact-min-match` xanh (không sửa nội dung); `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` xanh; `redis-budget.spec.ts` không đổi.
- Migration lên sạch trên DB có dữ liệu; `hub_app` không có quyền ngoài những gì cấp.

## Bất biến BB
- **BB-5:** bảng không `tenant_id` — diễn giải "bảng cấp hub/người dùng" (spec §3.4); thay RLS bằng `userId` bắt buộc ở mọi hàm repo + gate. Reviewer BB có thể phản đối (spec §15 R5) → ADR 0280.
- **BB-1:** feedback không biết "đơn hàng"; không gắn nghiệp vụ.
- **BB-2/3/4:** không đụng ingest/Redis/worker; R1 không đổi.
- Không `console`/log chứa nội dung chưa che; log qua `scrubSecrets`.

## ADR
**0281** (spec §13) + bổ sung 0280 (ADR 0280 do S1 viết). Kiểm số trên master.

## Rollback
Revert PR; bảng mới bỏ được. Spec §12 L3 nhắc cờ web `NEXT_PUBLIC_FEEDBACK_ENABLED` (đề xuất) để ẩn FAB — thuộc S4b. API còn đó không vô hại nếu không có UI.

## Câu hỏi §14 liên quan
- **#8** che hex 64 (báo nhầm sha256; chỉ ảnh hưởng `redactUserText`, không ảnh hưởng log); **#15** email nhắc khi admin trả lời (mặc định không); **#16** số rate limit (5/10 phút, 40/24h, 8 mới/24h) chờ duyệt; **#3** nhãn "Hub" (đã chốt).
- Chưa rõ: `admin_read_at` dùng chung, không theo từng admin (spec đề xuất) — Admin có ≥2 người dùng hộp thư thì mốc đọc chung có chấp nhận được không.

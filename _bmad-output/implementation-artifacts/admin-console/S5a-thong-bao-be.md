# S5a — Thông báo từ Hub: backend (bảng, API, outbox email, worker)

**Mục tiêu:** Admin gửi thông báo (toàn hub / một tài khoản / owner của một project, kênh banner và/hoặc email, mức info/warning/critical, hết hạn) qua API; người dùng đọc thông báo hiển thị cho mình và đọc/đóng theo từng người; email đi qua outbox + worker theo khuôn `alert_emails` đã chạy ổn.

- **Phụ thuộc:** **S2 + S4a (Admin đã chốt)** — S4a là story tạo/sở hữu hàm che secret riêng `redactUserText` (§4.4.3) mà S5a dùng. **Cỡ:** M-L. **Rủi ro:** TRUNG BÌNH (email hàng loạt vs giới hạn Gmail; at-least-once có thể gửi trùng một thư — §15 R10/R11).
- Spec: §3.5, §4.1 (routes notices), §4.3 (routes `/notices`), §8 (toàn bộ), §10.2 (XSS email), §11.3, §13 (0282).

## Phạm vi LÀM
1. Migration `hub.hub_notices`, `hub.notice_receipts`, `hub.notice_emails` đúng §3.5 (`client_request_id UNIQUE`; `target_kind` IN hub/account/project; `level`; `channel_banner OR channel_email`; `expires_at`; `revoked_*`; `recipient_estimate`; `email_total/sent/failed`; receipts PK `(notice_id,user_id)` tạo lười; outbox `state` PENDING/SENT/FAILED/SUPPRESSED, lease/fencing, `UNIQUE (notice_id,user_id)`, index `(state,next_attempt_at) WHERE state='PENDING'`). `GRANT` tường minh cho `hub_app`. Mốc > mốc mới nhất. `NoticeRepository` (hàm người dùng luôn kèm `userId`) và `AdminNoticeRepository`; thêm model vào `MODELS` gate `bb5` (`verify/lib/gates.ts` dòng 141).
2. API admin (§4.1, `SessionGuard + OperatorGuard`): `GET /admin/notices`, `POST /admin/notices/estimate` (không trả danh sách người nhận), `POST /admin/notices` (`clientRequestId` idempotent: lặp → `200` cùng bản ghi), `POST /admin/notices/:id/revoke` (`{reason}`; chỉ ảnh hưởng banner). Một transaction khi gửi: insert `hub_notices` + fan-out `notice_emails` (một dòng/người nhận đủ điều kiện: email **đã xác minh**, **không khoá**) + `admin_audit_log` `notice.send`/`notice.revoke` (`meta:{noticeId}`, **không** nội dung). **API không gửi email** (như CB5).
3. Tập nhận (§8.1): `hub` = mọi tài khoản không khoá; `account` = theo email (không tồn tại → `not_found`; đang khoá → `validation_failed`); `project` = **owner** của project (`project_members.role='owner'`, tài khoản không khoá) — khớp §14 #17. Banner hiển thị theo quan hệ **lúc xem** (JOIN `project_members`); email theo ảnh chụp lúc gửi.
4. Giới hạn tần suất (§8.4, đều **đề xuất**, đếm Postgres trên `hub_notices`, `429 notice_rate_limited` + `retryAfter`): 10 thông báo/giờ/admin; **3** thông báo toàn hub/24h (cả hub); **1** thông báo toàn hub **có email**/24h; email/thông báo ≤ `NOTICE_EMAIL_MAX_RECIPIENTS` (mặc định 400) — vượt → `validation_failed`; email tổng/24h `NOTICE_EMAIL_DAILY_CAP` (mặc định 400 — **đề xuất**, chưa đo; kể cả `NOTICE_EMAIL_MAX_RECIPIENTS` 400 là đề xuất). Hết hạn: tối thiểu +5 phút, tối đa +90 ngày, mặc định 7 ngày. **Trần Gmail ~500/ngày là hiểu biết chung, chưa xác minh** (§15 R10) — kiểm với tài khoản cấu hình thật và tính phần email cảnh báo CB5 (`ALERT_EMAIL_HOURLY_CAP`) + xác minh/reset mật khẩu dùng chung hạn mức trước khi chốt số.
5. Nội dung: `title ≤80`, `body ≤600`, văn bản thuần, cấm HTML; **che secret bằng `redactUserText` của S4a** (hàm RIÊNG tái dùng `SECRET_PATTERNS` + mẫu thêm, định dạng `[đã che: …]`, ADR 0281) — **không** gọi/sửa `scrubSecrets` dùng chung với logger/Sentry và **không** thêm mẫu hex-64/URL vào danh sách log. S5a **chỉ import** hàm; không tạo bản sao. Áp cho cả `title` và `body`; trả/lưu số chuỗi đã che nếu cần hiển thị cho admin (đề xuất: toast ở trang soạn).
6. API người dùng (§4.3, `SessionGuard`): `GET /notices` (≤20 mới nhất; thứ tự critical→warning→info rồi mới nhất; trả `read`,`dismissed`, `unread`, `criticalUnread`; **không** trả thông báo hết hạn/đã thu hồi), `POST /notices/:id/read`, `POST /notices/:id/dismiss`, `POST /notices/read-all`; `read/dismiss` chỉ cho thông báo **hiển thị cho mình** (cùng truy vấn "visible"), nếu không `not_found`. Upsert `notice_receipts` (tạo lười, không fan-out cho thông báo toàn hub).
7. Worker `apps/hub-worker/src/scheduler/notice-email.sender.ts` (khuôn `alert-email.sender.ts`, đã đọc docblock: lô `FOR UPDATE SKIP LOCKED`, lease 120s, fencing, retry 60s/300s, lần 3 `FAILED`, hạn chót gửi 30s): chu kỳ `NOTICE_EMAIL_INTERVAL_MS` = 15 giây (**đề xuất**), lô ≤ **10** (**đề xuất**), tốc độ ≤ `NOTICE_EMAIL_PER_MIN` (mặc định 20 — **đề xuất**)/phút toàn hub (cả ba số chưa đo; trần ngày 400 mới là giới hạn thực — spec §8.5); **kiểm lại điều kiện lúc gửi** (người nhận còn tồn tại, email còn xác minh, không khoá, thông báo chưa thu hồi) → sai thì `SUPPRESSED`; `last_error` = mã `MailError.code` (ADR-274), không nội dung/địa chỉ; cập nhật `email_sent/email_failed` cùng transaction ghi kết quả; thu hồi → dòng `PENDING` thành `SUPPRESSED` ở lượt kế. Đăng ký ở `worker.module.ts` (dòng 29 mẫu `AlertEmailSender`) và khởi động ở `main.ts` (dòng 92 mẫu). Escape hatch có tên `noticeEmailOutboxClaim()` (xuyên project, `systemTx`) ở `prisma.service.ts`; gate `notice-email-outbox` (mẫu `alert-email-outbox`, `gates.ts` dòng ~318). Metric `hub_notice_emails_total{result}` (mẫu `alertEmailsTotal` ở `apps/hub-worker/src/metrics.ts:158`).
8. Email: tiêu đề `[<Mức>] <title>`, thân văn bản thuần + HTML tối giản dựng bằng khuôn cố định, **escape HTML mọi chuỗi chèn** (`& < > " '`), bỏ `\r\n` ở tiêu đề (chặn header injection), không link do admin nhập, không ảnh/tracking, chân thư "Bạn nhận email này vì có tài khoản Webhook Hub."; dùng `MAIL_SENDER` (`libs/common/src/mail/index.ts`, driver `gmail.ts`, `capture`/`log` cho test).
9. Cờ `NOTICE_EMAIL_ENABLED` (**đề xuất**, §12 L4) để tắt gửi email. Mã lỗi `notice_rate_limited` vào `catalog.ts` + `docs/ERRORS.md`.
10. ADR **0282**.

## Phạm vi KHÔNG LÀM
- Không UI (S5b). Không Redis (API và job: 0 lệnh). Không thu hồi email đã gửi. Không tracking/link. Không SMS. Không gửi thông báo tự động từ tín hiệu (S6 §7.4). Không đổi `ALERT_EMAIL_HOURLY_CAP`.

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/hub-worker/src/scheduler/alert-email.sender.ts` (khuôn đầy đủ, hằng số dòng 24–38, `EligibilityProblem` dòng ~41); `apps/hub-worker/src/worker.module.ts` (PROVIDERS, dòng 20–35); `apps/hub-worker/src/main.ts` (dòng 85–92: `app.get(...)`); `apps/hub-worker/src/metrics.ts:158`; `libs/common/src/mail/{index.ts,gmail.ts}`; `verify/lib/gates.ts` (gate `alert-email-outbox` ~dòng 318, MODELS 141); `libs/database/src/prisma.service.ts` (`systemTx`).
**Dev phải xác minh:** `redactUserText` do S4a cung cấp đã merge và đường import; vị trí/định danh `renderAlertEmail` làm mẫu escape (`libs/common/src/alerts`); đăng ký `apps/hub-api` module `notices` ở `app.module.ts`; `MailSender` chữ ký; cách `EligibilityProblem` hiện thực; `docs/MONITORING.md` nếu cần thêm metric.

## Tiêu chí xong (kiểm được)
- Test DB: nhắm đúng — `hub` (không khoá), `account` (email), `project` (= owner); `read/dismiss` theo người, không đọc/đóng thông báo không hiển thị cho mình; hết hạn/thu hồi biến mất khỏi `GET /notices`; `clientRequestId` lặp → 200 cùng bản ghi.
- Outbox: retry 60s/300s, lần 3 `FAILED`; lease/fencing (worker khác không lấy trùng); `SUPPRESSED` khi tài khoản bị khoá/chưa xác minh/thông báo thu hồi sau khi tạo dòng; tiến độ `email_sent/failed` đúng; at-least-once chấp nhận (nêu trong test comment).
- Rate limit: vượt 10/giờ → `notice_rate_limited` + `retryAfter`; toàn hub 3/24h; toàn hub có email 1/24h; vượt `NOTICE_EMAIL_MAX_RECIPIENTS` → 422.
- **XSS email (bắt buộc):** tiêu đề/nội dung chứa `<script>`, `"><img onerror=…>`, `\r\nBcc:` ra đúng văn bản, không HTML sống, không header thêm.
- Che secret: nội dung có `hk_live_…` và chuỗi hex-64/URL-credential được che trước khi lưu (qua `redactUserText`); `scrubSecrets` của log **không** đổi hành vi (không có test log nào đổi).
- Cấu trúc: `NoticeController`/`AdminNotice*Controller` không inject `RedisService`; `notice-email.sender.ts` 0 lệnh Redis; gate `notice-email-outbox`, `no-redis-in-admin` xanh.
- `admin-guard-coverage.spec.ts` phủ 4 route admin mới; CSRF thiếu → `csrf_failed` cho `POST`.
- Ước lượng người nhận (`estimate`) không trả danh sách (contract snapshot).
- `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` xanh; `redis-budget.spec.ts` không đổi.

## Bất biến BB
- **BB-5:** ba bảng không `tenant_id` (kênh hub → người dùng, §3.5); `target_project_id` chỉ tham chiếu; truy cập qua repository có tên, hàm người dùng luôn kèm `userId`; gate `bb5`. ADR 0280 (S4a) làm nền.
- **BB-4:** worker email là job trong `hub-worker`, không tiến trình mới (ADR-020).
- **BB-1/2/3:** không liên quan; R1 không đổi.

## ADR
**0282** (spec §13): đích, `notice_receipts` theo người, 3 banner, outbox mẫu `alert_emails`, trần Gmail. Kiểm số trên master.

## Rollback
`NOTICE_EMAIL_ENABLED=0` (đề xuất) dừng gửi email; revert PR (bảng bỏ được). Email đã gửi không thu hồi được.

## Câu hỏi §14 liên quan
- **#16** (7 ngày mặc định, 3 toàn hub/24h, 1 có email/24h — chờ Admin duyệt); **#17** đích project = owner (đã chốt); **#15** không email nhắc góp ý (không liên quan trực tiếp).
- ~~Lệch~~ **đã chốt:** S5a phụ thuộc S4a (dùng `redactUserText`); không còn xung đột `redact.ts` vì cả hai story không sửa danh sách `PATTERNS` của log.
- Trần Gmail 400–500/ngày chưa xác minh (spec §15 R10).

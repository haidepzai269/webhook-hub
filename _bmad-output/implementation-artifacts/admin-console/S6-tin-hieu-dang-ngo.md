# S6 — Tín hiệu đáng ngờ: bảng, 4 luật, job worker, `/admin/signals`

**Mục tiêu:** Một job trong `hub-worker` chạy mỗi 5 phút, đánh giá 4 luật đếm/tỷ lệ trên dữ liệu có sẵn và ghi tín hiệu không trùng; admin xem, đánh dấu đã xem, bỏ qua (có lý do) hoặc mở dialog khoá đối tượng ở `/admin/signals`.

- **Phụ thuộc:** S2 (danh sách Admin). **Cỡ:** M. **Rủi ro:** thấp-TRUNG BÌNH (truy vấn xuyên tenant có thể chậm khi nhiều dữ liệu; ngưỡng chưa hiệu chỉnh → ồn/sót, §15 R8).
- Spec: §3.6, §7 (toàn bộ), §4.1 (3 route signals), §5.4, §11.1/11.3, §13 (0283).

> **Lệch phụ thuộc (chờ Admin):** luật `feedback_spam` đọc `feedback_messages` và `auth_audit.feedback.rate_limited` (cần S4a); hành động "Khoá" từ tín hiệu cần S3a/S3b. Cách xử lý tôi đề xuất: S6 làm **đủ 4 luật nhưng `feedback_spam` chỉ chạy khi bảng `feedback_messages` tồn tại** (hoặc để luật sau cờ `SIGNAL_FEEDBACK_SPAM_ENABLED`, mặc định tắt cho tới khi S4a merge); nút "Khoá" ẩn nếu S3a/S3b chưa merge. Hoặc đổi thứ tự: S6 sau S4a. Không tự quyết.

## Phạm vi LÀM
1. Migration `hub.admin_signals` đúng §3.6 (`rule`, `severity`, `state` new/seen/dismissed/resolved, `dedupe_key` + **UNIQUE partial** `WHERE state IN ('new','seen')`, `subject_*`, `evidence jsonb`, `opened_at`, `last_eval_at`, `seen_*`, `dismissed_*`, `dismiss_reason`, `resolved_at`; index `(state,severity,opened_at DESC)`, `(subject_project_id)`, `(subject_user_id)`). Không `tenant_id`/RLS (dữ liệu của hub, ADR 0280), `GRANT` cho `hub_app`. Model vào `MODELS` gate `bb5`.
2. Job `apps/hub-worker/src/scheduler/admin-signals.job.ts` (khuôn các job ở cùng thư mục — đã xác nhận có `cleanup.job.ts`, `storage.job.ts`, `quota-alert.job.ts`; đăng ký ở `worker.module.ts` và `main.ts` như `AlertEmailSender`): mỗi **5 phút** (đề xuất), **`pg_try_advisory_xact_lock`** (Postgres, **không Redis**) lấy ở đầu MỘT transaction bao cả lượt đánh giá + ghi (tự nhả khi COMMIT/ROLLBACK), một instance chạy; ghi idempotent nhờ UNIQUE partial. **Không dùng khoá session (`pg_try_advisory_lock`):** `DATABASE_URL` runtime là **pooled** (Neon/pgbouncer; CLAUDE.md — Prisma có `DATABASE_URL` pooled + `DIRECT_URL`), lời gọi lock và unlock có thể rơi vào hai connection khác nhau ⇒ khoá kẹt ở connection treo trong pool hoặc `unlock` nhầm. Phương án thay: bỏ khoá, chỉ dựa UNIQUE partial (chạy trùng chỉ tốn truy vấn). Tiền lệ xact-lock: `identity.repository.ts` ~dòng 211, `tenant-scoped.repository.ts` ~dòng 187/433. Bật/tắt `ADMIN_SIGNALS_ENABLED` (§12 L5).
3. Nguồn xuyên tenant qua escape hatch có tên `adminSignal*AcrossTenants()` (`systemTx('admin: tín hiệu …')`) ở `libs/database/src/prisma.service.ts`; gate `admin-cross-tenant` (S2) cho phép gọi từ `apps/hub-worker/src/scheduler/admin-signals.job.ts` và `modules/admin/`. **Lưu ý đã xác nhận:** `source_traffic_minutely` **có** `tenant_id` (+ RLS theo comment), nên job đọc bằng `systemTx`.
4. Bốn luật (mọi số là **đề xuất**, hằng ở `libs/common/src/limits.ts` — đã xác nhận file tồn tại — ghi đè env `SIGNAL_*`; chưa có dữ liệu thật để hiệu chỉnh):
   - **Điều kiện chung cho `rejected_surge` và `key_anomaly` (rà soát N8, spec §7.1):** `source_traffic_minutely` là số **đếm bộ nhớ, flush mỗi `TRAFFIC_FLUSH_MS` (mặc định 60 giây), được phép thiếu** (`traffic-recorder.ts`) và giữ `TRAFFIC_RETENTION_DAYS` ngày — **cấu hình được** (mặc định 7, `apps/hub-worker/src/scheduler/traffic-retention.ts`, đã đọc). Job phải **kiểm độ phủ** trước khi đánh giá (số phút có dữ liệu trong cửa sổ ≥ ngưỡng, đề xuất ≥ 80%); thiếu ⇒ **không đánh giá** (không mở, không tự đóng). `TRAFFIC_RETENTION_DAYS < 2` ⇒ tắt `rejected_surge` (cần 24h trước + 15 phút), `< 7` ⇒ tắt `key_anomaly` (cần trung vị 7 ngày) và log một cảnh báo cấu hình. Ngưỡng và tỷ lệ là **xấp xỉ**, không phải sổ cái. Test: dữ liệu thưa ⇒ không tín hiệu; `TRAFFIC_RETENTION_DAYS=1` ⇒ luật tắt.
   - **`rejected_surge`** (project/source; dedupe `rejected_surge:<sourceId>`): 15 phút gần nhất tổng request source ≥ 50 và `REJECTED/tổng ≥ 50%`, **và** 24 giờ trước đó tỷ lệ `REJECTED < 20%`; `critical` nếu tổng ≥ 200 và ≥ 80%; bằng chứng `rejected_pct_15m`, `requests_15m`, `rejected_pct_24h_before`; tự đóng khi < 20% liên tục 30 phút. `RATE_LIMITED/BLOCKED` không tính vào tử số. Nhãn hiển thị tạm "Tỷ lệ yêu cầu bị từ chối tăng vọt" (không "sai chữ ký", §14 #12).
   - **`project_burst`** (tài khoản; dedupe `project_burst:<userId>`): tài khoản không phải admin tạo ≥ **5** project trong 30 phút (đã xác minh, trần 10 theo R-14) hoặc ≥ **3** (chưa xác minh, trần 3); `critical` khi ≥ 8 hoặc chạm trần mà project mới có 0 event ACCEPTED; bằng chứng `projects_30m`, `events_into_new_projects`, `email_verified`; tự đóng sau 2 giờ không tạo thêm. Nguồn `project_members` (role owner, `created_at`) JOIN `projects`, `users.email_verified_at`.
   - **`feedback_spam`** (tài khoản; dedupe `feedback_spam:<userId>`): ≥ 3 lần `feedback.rate_limited`/giờ, hoặc ≥ 15 tin/giờ, hoặc ≥ 3 tin **trùng nội dung chuẩn hoá** trong 1 giờ (`md5(regexp_replace(lower(body),'[^a-z0-9]+','','g'))`, không lưu hash); `critical` ≥ 30 tin/giờ; bằng chứng `messages_1h`, `rate_limited_1h`, `duplicate_messages_1h` (không nội dung).
   - **`key_anomaly`** (project; source `provider='api'`; dedupe `key_anomaly:<sourceId>`): trong 1 giờ số IP khác nhau (hợp `top_ips`, **chỉ là cận dưới** vì top-5/phút — đã xác nhận cột `top_ips` ≤5 phần tử) ≥ 8 và ≥ 3× trung vị 7 ngày số IP/giờ (cần ≥24 giờ dữ liệu, chưa đủ → không đánh giá); `info`, `warning` nếu ≥ 20 IP; bằng chứng `distinct_ips_1h`, `baseline_median`, nhãn key `serviceName` (không IP, không giá trị key). Không có "ngoài khung giờ" như mock. IP nguồn api = `req.ip` ở ingest (`TRUST_PROXY`, spec §7.2 chưa xác minh).
5. Chống báo trùng (§7.1): ≤1 tín hiệu mở/`dedupe_key`; sau `dismissed` **cooldown 6 giờ** theo `dismissed_at`; `resolved` rồi tái diễn → mở mới (cooldown 1 giờ chống rung); tăng mức cập nhật cùng dòng và đưa `seen` về `new`; điều kiện hết ≥ 30 phút → `resolved` (hệ thống). `evidence` chỉ `{k,v}` số/nhãn theo danh sách khoá đóng của từng luật; service từ chối khoá lạ.
6. API (§4.1, `SessionGuard + OperatorGuard`): `GET /admin/signals` (`state` mặc định `new,seen`, `severity`, `rule`, keyset; `counts:{new,seen}`), `POST /admin/signals/:id/seen`, `POST /admin/signals/:id/dismiss` (`{reason}` ≥10, idempotent theo đích → `{changed:false}`); ghi `admin_audit_log` `signal.seen`/`signal.dismiss` (`meta:{signalId}`). Khoá đối tượng từ tín hiệu: dialog khoá của S3a/S3b; khi khoá thành công → tín hiệu `dismissed` với lý do tham chiếu; **không** ghi trùng `signal.*` (§7.3).
7. Trang `/admin/signals` (§5.4): thẻ có chấm mức + tên luật (`hubadmin.signals.rule.<rule>`) + chip đối tượng + **câu tóm tắt dựng ở web theo `rule` + `evidence`** + lưới bằng chứng + thời điểm tương đối; lọc trạng thái (Mới/Đã xem/Đã bỏ qua) và mức; `resolved` ẩn mặc định; 4 trạng thái; bật mục sidebar kèm huy hiệu `new`. Mock hiện "Độ giống nội dung 92%" → thật hiện "Tin trùng nhau: 11/14".
8. Metric/log của job; `EXPLAIN` trên dữ liệu giả lập: **≤ 1 truy vấn gộp / luật**.
9. ADR **0283**.

## Phạm vi KHÔNG LÀM
- Không AI/ML. Không tự khoá/tự gửi thông báo từ tín hiệu (người quyết). Không email/Telegram từ tín hiệu (v1 chỉ trong khu admin + huy hiệu, §7.4). Không IP/payload/key trong `evidence`. Không "ngoài khung giờ thường dùng". Không Redis.

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/hub-worker/src/scheduler/` (các job + `alert.evaluator.ts`, `cleanup.job.ts`, `storage.job.ts`); `apps/hub-worker/src/worker.module.ts`, `main.ts` (cách đăng ký/khởi động); `libs/database/prisma/schema.prisma` (`SourceTrafficMinutely` dòng 440–458: `tenantId, sourceId, minute, outcome, count, topIps, bytes`); `libs/database/src/prisma.service.ts` (`systemTx`, mẫu `projectStatsAcrossTenants`); `libs/common/src/limits.ts`; `verify/lib/gates.ts`.
**Dev phải xác minh:** enum `TrafficOutcome` đủ `ACCEPTED/DUPLICATE/REJECTED/RATE_LIMITED/BLOCKED/STORAGE_FULL`; `api_keys.service_name`/`last_used_at`; bảng `auth_audit` cột `action`/`created_at`; `TRAFFIC_RETENTION_DAYS` (7 ngày); (đã tìm: chỉ có `pg_advisory_xact_lock` ở `identity.repository.ts` ~211 và `tenant-scoped.repository.ts` ~187/433/505 — không có khoá session nào trong repo, theo khuôn xact); `TRUST_PROXY`.

## Tiêu chí xong (kiểm được)
- Test bảng ngưỡng cho **mỗi** luật: dưới / đúng / trên ngưỡng / cooldown / tự đóng (hàm thuần, jest). Test thêm: hai worker chạy đồng thời ⇒ không tín hiệu trùng và **không giữ khoá sau COMMIT** (kiểm `pg_locks` rỗng sau lượt); lỗi giữa lượt ⇒ ROLLBACK nhả khoá.
- Test DB: dữ liệu giả lập `source_traffic_minutely` (và `project_members`, `feedback_*`, `auth_audit`) → job tạo đúng tín hiệu; chạy lại → **không trùng** (UNIQUE partial); `dismissed` → trong 6 giờ không mở lại, sau cooldown điều kiện còn → mở mới; điều kiện hết ≥30 phút → `resolved`; tăng mức → cập nhật cùng dòng và `seen→new`.
- `evidence` chỉ chứa khoá cho phép (contract); không IP/giá trị key (test grep JSON).
- `EXPLAIN` mỗi luật đi index hiện có, số truy vấn/luật ≤ 1 (đính plan vào PR).
- Hành động `seen`/`dismiss` ghi `admin_audit_log`; lặp lại → `changed:false`, không dòng mới; `reason` thiếu → `422 validation_failed field:"reason"`.
- `admin-guard-coverage.spec.ts` phủ 3 route; `no-redis-in-admin`, `admin-cross-tenant` xanh; worker không inject `RedisService` cho job này.
- Web: logic dựng câu tóm tắt theo `rule`+`evidence`, lọc, huy hiệu; `dictionary.spec.ts` đủ khoá; ảnh 4 trạng thái × sáng/tối.
- `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` xanh; `redis-budget.spec.ts` không đổi.

## Bất biến BB
- **BB-5:** `admin_signals` không `tenant_id` (ADR 0280); job đọc xuyên tenant **chỉ** qua escape hatch có tên (gate), SELECT cột siêu dữ liệu.
- **BB-4:** job nằm trong `hub-worker` (ADR-020), không tiến trình mới.
- **BB-1/2/3:** không liên quan; R1 giữ (0 Redis).

## ADR
**0283** (spec §13): 4 luật, dedupe + cooldown, job worker + advisory lock Postgres, escape hatch xuyên tenant. Kiểm số trên master. Ghi trong ADR: các ngưỡng là đề xuất, xem lại sau 1–2 tuần chạy.

## Rollback
`ADMIN_SIGNALS_ENABLED=0` dừng job; revert PR (bảng bỏ được). Tín hiệu đã tạo không ảnh hưởng người dùng.

## Câu hỏi §14 liên quan
- **#12** nhãn luật S1; **#16** (gián tiếp, các ngưỡng đề xuất). §15 R8: ngưỡng chưa hiệu chỉnh; `top_ips` chỉ top-5/phút → `key_anomaly` là cận dưới.
- **Lệch phụ thuộc** S4a/S3 nêu ở đầu file.

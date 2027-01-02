# S3c — Hạn mức có lý do + trang `/admin/accounts` và `/admin/projects`

**Mục tiêu:** Admin có hai trang quản lý tài khoản và project (danh sách, lọc, khoá/mở khoá bằng dialog có lý do, đổi hạn mức dung lượng bắt buộc lý do ≥10 ký tự và không thấp hơn mức dùng), mọi thay đổi có dòng nhật ký admin.

- **Phụ thuộc:** S3a (lock/unlock tài khoản), S3b (lock/unlock project + cột `projects.locked_*`). **Cỡ:** M. **Rủi ro:** TRUNG BÌNH-thấp (UI + truy vấn xuyên tenant có tên; không chạm ingest).
- Spec: §3.1.1 (`project.quota`), §4.1 (accounts/projects/quota), §4.2, §5.2, §5.3, §5.10 (banner khoá project), §6.1–6.2, §13 (0285; dùng 0278/0279 đã có).

## Phạm vi LÀM
**Backend**
1. `GET /api/v1/admin/accounts` (`q` email chứa ≤64 qua `escapeLike` (**dùng bản đã export ở S2** — hàm gốc trong `tenant-scoped.repository.ts` ~dòng 2494 không export; nếu S2 chưa export thì S3c làm việc đó, không sao chép), `status=active|locked`, `verified=yes|no`, keyset, `limit` ≤100): trả `{id,email,verified,createdAt,ownedProjects,locked,lockedAt,isAdmin,isSelf}` — **không** `name`, hash, token, `lockReason`. Qua hàm có tên `adminAccountsAcrossTenants(...)` ở `libs/database/src/prisma.service.ts` (`systemTx('admin: …')`, mẫu `operatorProjectUsage` dòng 209 đã xác nhận).
2. `GET /api/v1/admin/projects` (`q` slug, `env`, `status`, `usage=over75|over90`, keyset): `{id,slug,env,owners:[{email}] (tối đa 2),ownerCount,usedBytes,quotaBytes,level,locked,lockedAt,createdAt}`; hàm `adminProjectsAcrossTenants()` tự JOIN `project_members` (role=owner) + `users` + `project_usage`. `env` thật là `test|live` (`ProjectEnv` ở `schema.prisma` — dev xác minh enum), không phải production/staging như mock.
3. `PUT /api/v1/admin/projects/:id/storage-quota` `{storageQuotaMb: int 1–102400 | null, reason}`; `validation_failed field:"reason"` khi thiếu/ngắn; `validation_failed field:"storageQuotaMb"` khi thấp hơn mức dùng hiện tại (spec §14 #5 mặc định: server chặn). Một service duy nhất `AdminProjectsService.setQuota`, ghi `admin_audit_log` `project.quota` `meta:{before,after}` + `reason` cùng transaction.
4. Route cũ `PUT /api/v1/projects/:projectId/storage-quota` (`apps/hub-api/src/modules/console/projects.controller.ts`, dòng 182–204, đã xác nhận) **giữ** nhưng bắt buộc `reason` và gọi cùng `setQuota` (§4.2). **Việc thêm `reason` vào body làm đổi validator hiện chỉ cho đúng 1 khoá `storageQuotaMb`** (dòng 188–193) — sửa validator + cập nhật nơi web gọi: `apps/web/src/lib/hub/storage-queries.ts` dòng ~113–118 (đã xác nhận có gọi route cũ; dev `grep -rn "storage-quota" apps/web/src` xác minh còn nơi nào khác). Audit tenant `project.storage_quota_changed`: `actor='hub'` đã làm ở S1 (route quota chỉ admin gọi được ⇒ **luôn `'hub'`, không phụ thuộc admin có là thành viên** — thống nhất với S1 mục 6, spec §3.1.2-5a) — S3c giữ nguyên **vô điều kiện** `'hub'` khi gộp qua `AdminProjectsService.setQuota` (cả route admin mới lẫn route cũ), không lý do (chờ §14 #4 chỉ cho câu "giữ dòng quota ở tenant hay ẩn").
5. `GET /projects` (console, `projects.controller.ts`) thêm cờ `locked` cho banner owner (§5.10); dev xác minh DTO — spec chưa xác minh.
6. Giới hạn ghi: khoá/mở khoá/đổi hạn mức tổng ≤ **60 / giờ / admin** (đề xuất §4.0), đếm Postgres trên `admin_audit_log`, không Redis.
7. Gate `admin-cross-tenant` (từ S2) phủ hàm mới. Contract snapshot: khoá JSON trả về = danh sách cho phép (§10.1); test grep `modules/admin/**` cấm `source_secrets`, `body_raw`, `key_hash`, `source_connections`.
8. ADR **0285** (hạn mức bắt buộc lý do, không thấp hơn mức dùng, audit tenant `actor='hub'`).

**Frontend**
9. Trang `/admin/accounts` (§5.2): cột Email (+badge `admin`, "(bạn)") · Xác minh · Ngày tạo · Project (số project owner) · Trạng thái · Hành động; lọc lưu trên URL (`apps/web/src/lib/hub/list-url.ts` — dev xác minh); `search-input` debounce 300ms; dialog khoá/mở khoá có ô **Lý do** (≥10, đếm, nhắc "Đừng ghi secret/thông tin cá nhân vào lý do"); nút Khoá disable + tooltip khi mục tiêu là admin/chính mình. Nút "Thông báo" **không** làm ở S3c (S5b).
10. Trang `/admin/projects` (§5.3): cột Project (slug mono) · Owner (email đầu + "+n") · Môi trường · Mức dùng/hạn mức (≥90% đỏ, ≥75% vàng — đúng nấc hiện có) · Trạng thái · Hành động; dialog hạn mức (nhập GB hiển thị, gửi MB làm tròn lên; `null` = "(mặc định)"; gợi ý nhanh; chặn thấp hơn mức dùng; lý do ≥10); dialog khoá nêu rõ "sự kiện gửi tới trong lúc khoá có thể không được gửi lại; dữ liệu cũ vẫn giữ". Nút "Thông báo" ở S5b.
11. Banner "Project này đang bị khoá — hub từ chối sự kiện gửi tới. Dữ liệu cũ vẫn xem được." cạnh `StorageBanner` ở `dashboard/layout.tsx` (đã xác nhận file tồn tại). Nút "Gửi kháng nghị" **không** ở S3c (S4b).
12. Đủ 4 trạng thái mỗi trang (đang tải skeleton đúng hình, rỗng hẳn vs lọc rỗng, lỗi có `detail`+`requestId`+Thử lại, bình thường); bảng thành thẻ dưới `md` bằng cơ chế console hiện có (`mobile-card-specs.ts`, `use-fit-columns.ts` — dev xác minh); bật mục sidebar "Tài khoản" và "Project & dung lượng" trong danh sách `ready` (S2).
13. i18n `hubadmin.accounts.*`, `hubadmin.projects.*`; hành động mới (`account.lock/unlock`, `project.lock/unlock/quota`) có nhãn ở `/admin/audit`.

## Phạm vi KHÔNG LÀM
- Không trả/hiện `lockReason` ở danh sách (§14 #10 mặc định: không; chỉ ở Nhật ký). Không `GET /admin/accounts/:id`.
- Không xoá tài khoản/project; không xem payload/secret/key; không "vào console project X" từ khu admin.
- Không đổi chính sách R-14 (trần 3/10 project). Không đổi cơ chế khoá (S3a/S3b).
- Không nút Thông báo/kháng nghị (S5b, S4b).

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/hub-api/src/modules/console/projects.controller.ts` (route cũ dòng 182–204; `OperatorGuard`, `@NoProjectScope`; R-14 ~dòng 261 theo spec — chưa tự mở); `libs/database/src/prisma.service.ts` (`operatorProjectUsage` 209, `projectStatsAcrossTenants` 246, `setProjectStorageQuota` được gọi ở route cũ); `apps/web/src/lib/hub/storage-queries.ts:113–118`; `apps/web/src/app/(admin)/dashboard/` tồn tại.
**Dev phải xác minh:** `GET /projects` DTO + vị trí owner; `components/admin/*` wrapper có đủ (`form-dialog.tsx`, `confirm-dialog.tsx`, `cursor-pager.tsx`, `simple-table.tsx`…) — spec §9.3 liệt kê, tôi chưa mở; `list-url.ts`; `project_usage` cột/`level`; `PROJECT_STORAGE_QUOTA_MB` mặc định (spec nói "50 theo comment ở schema" — kiểm); `quotaBytesFor`.

## Tiêu chí xong (kiểm được)
- Test DB: danh sách phân trang đúng keyset (`invalid_cursor` cho cursor hỏng); `q` có ký tự `%`/`_` được escape; không có cột cấm trong JSON (contract snapshot).
- `PUT storage-quota` (cả route mới và cũ): thiếu `reason` → 422 `field:"reason"`; `storageQuotaMb` < mức dùng → 422 `field:"storageQuotaMb"`; thành công → đúng 1 dòng `admin_audit_log` `project.quota` `meta{before,after}`; audit tenant `actor='hub'` không có lý do (nếu Admin đồng ý §14 #4); hạn mức ghi đúng + nấc tính lại ở lượt worker kế (không đổi).
- `admin-guard-coverage.spec.ts` phủ 5 route mới (2 GET, 1 PUT, và hai route lock S3a/S3b đã có); người thường → `operator_required`.
- Web: test logic MB↔GB, cờ `disabled` khoá admin/chính mình, ánh xạ cột; `dictionary.spec.ts` đủ khoá vi/en.
- Chụp hai trang × 4 trạng thái × sáng/tối, 360/768/1280 không cuộn ngang (bằng chứng cuối ở S8).
- `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` xanh; `redis-budget.spec.ts` không đổi.
- Hồi quy: trang quota cũ của console (nếu có UI gọi route cũ) vẫn dùng được với trường `reason`.

## Bất biến BB
- **BB-5:** truy vấn xuyên tenant **chỉ** qua `admin*AcrossTenants` có tên (gate `admin-cross-tenant`), chỉ SELECT cột siêu dữ liệu, không `SELECT *`; không `prisma.<model>.` rải rác.
- **BB-1/2/3/4:** không liên quan (không ingest/Redis/worker).
- Riêng tư: không payload/secret/key/`whsec_`/credentials.

## ADR
**0285** (spec §13): hạn mức bắt buộc lý do ≥10 ký tự + không thấp hơn mức dùng; audit tenant `actor='hub'`. Kiểm số trên master.

## Rollback
Revert PR; route cũ trở về hành vi cũ (không bắt `reason`). Trang mới vô hại. Không migration mới ở S3c (cột khoá đã ở S3a/S3b).

## Câu hỏi §14 liên quan
- **#4** (hạn mức đổi hiện cho owner?), **#5** (cho hạ thấp hơn mức dùng để cố ý khoá?), **#10** (lý do khoá ở danh sách), **#16** (số ngưỡng 60/giờ chờ duyệt). Mock dùng GB lớn (0,5–5 GB) trong khi mặc định hạn mức ≈ 50 MB — chỉ minh hoạ.

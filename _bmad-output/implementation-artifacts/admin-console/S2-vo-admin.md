# S2 — Vỏ khu admin (route group, AdminGuard, sidebar, header, `/admin/audit`, `OPERATOR_EMAILS`)

**Mục tiêu:** Có khu `/admin/*` dùng được: chỉ admin vào được, có sidebar + header theo §9.4, trang Nhật ký admin chạy thật, nhiều admin cấp qua `OPERATOR_EMAILS`, và test chứng minh mọi route `/api/v1/admin/**` đều bắt buộc `OperatorGuard`.

- **Phụ thuộc:** S1. **Cỡ:** M. **Rủi ro:** TRUNG BÌNH-thấp (phần lớn là thêm mới; chạm `seed.ts`).
- Spec: §2.2, §5.0, §5.7, §9.3–9.4, §11.1 (guard-coverage), §11.6, §13 (0276, 0284 một phần).

## Phạm vi LÀM
**Backend**
1. Hoàn thiện `GET /api/v1/admin/audit` (đã có tối thiểu ở S1): lọc `actor` (email chứa), `action` (tiền tố), `target`, `from`/`to`, keyset (`parsePageCursor` ở `apps/hub-api/src/modules/api/list-params.ts`, `invalid_cursor`), `q` dùng `escapeLike` — **hàm này hiện KHÔNG export** (`libs/database/src/tenant-scoped.repository.ts` ~dòng 2494, `function escapeLike(s)`, đã đọc; chỉ dùng nội bộ ở dòng 697, 1167): S2 **export nó (hoặc chuyển vào `libs/common`) rồi import**, không sao chép; đây là story đầu tiên cần ILIKE ở khu admin (S3c dùng lại). Thêm test đơn vị cho `%`, `_`, `\\`. Phản hồi theo §4.1; `limit` ≤100 mặc định 25. Không trả cột ngoài danh sách.
2. `OPERATOR_EMAILS` (CSV, **đề xuất** — chưa có trong code): ở seed/khởi động, user **đã tồn tại**, email đã xác minh, **và đã có `passwordHash`** (`users.password_hash` NOT NULL — schema.prisma dòng 217: `String?`, null = chỉ GitHub/Google), có trong danh sách → `is_operator=true`. **Lý do:** operator bị chặn đăng nhập OAuth — `google-oauth.service.ts` dòng 144/150 và `github-oauth.service.ts` dòng 123/129 trả `/login?error=operator_google_forbidden`/`operator_github_forbidden` (đã đọc) — nên thăng cấp user chỉ-OAuth sẽ **khoá họ ra khỏi hub**. User trong danh sách thiếu `passwordHash` ⇒ **bỏ qua + log cảnh báo** (không lỗi, không thăng cấp). Chỉ **thăng cấp**, không tự giáng. Không API/UI nào đặt `is_operator`. Cơ chế hiện có đã xác nhận: `OPERATOR_EMAIL` + `OPERATOR_PASSWORD_HASH` ở `libs/database/src/seed-env.ts`, dùng ở `libs/database/src/seed.ts`.
3. `docs/ERRORS.md`: bảo đảm mục `## operator_required` khớp (nếu S1 chưa làm hết).
3b. **Tạo cờ `ADMIN_LOCKS_ENABLED` một lần ở đây (đã chọn dời xuống S2 để S3a/S3b không cùng tạo và không phụ thuộc thứ tự merge của nhau):** hàm thuần `resolveAdminLocksEnabled(env = process.env): boolean` ở `libs/common` (cạnh chỗ đọc cấu hình khác — dev xác minh vị trí), **mặc định BẬT** khi không đặt biến, `0`/`false` ⇒ tắt (Admin đã chốt; khác tiền lệ `STORAGE_LOCK_ENABLED` mặc định tắt ở production), đọc **một lần lúc khởi động**; test đơn vị cho 4 giá trị (không đặt, `1`, `0`, `false`); dòng `ADMIN_LOCKS_ENABLED` ở `.env.example` + `docs/DEPLOYMENT.md` (bảng env). S2 **chưa dùng** cờ để chặn gì (S3a/S3b import `resolveAdminLocksEnabled`); ADR 0278/0279 (S3a/S3b) ghi lý do mặc định bật và runbook tắt khẩn cấp.

**Frontend** (`apps/web`)
4. Route group `apps/web/src/app/(admin)/(hub-admin)/admin/` với `layout.tsx` (`LocaleProvider` + `AuthGuard` + `AdminGuard`, theo khuôn `(account)/layout.tsx`) . **Không** tạo trang placeholder cho trang chưa làm. Chỉ ship `/admin/audit`; `/admin` (Tổng quan thật là S7) tạm chuyển hướng tới `/admin/audit` (ghi trong PR; S7 thay bằng trang thật).
5. `AdminGuard` (client): `useIsOperator()` ở `apps/web/src/lib/hub/me-store.ts` (dòng 18, đã xác nhận). Không admin → màn 403 (`error-screen.tsx`/`status-screen.tsx`) + nút "Về console", **không** gọi API admin.
6. `AdminSidebar` dựng trên `components/ui/sidebar.tsx` (như `app-sidebar.tsx`); dữ liệu `components/hub-admin/admin-sidebar-items.ts` (`id` + `titleKey` `hubadmin.nav.item.<id>`), 3 nhóm theo §5.0. **Chỉ hiện mục của trang đã ship** (danh sách `ready`): ở S2 chỉ "Nhật ký admin". Mỗi story sau bật mục của mình; mục "Cảnh báo hệ thống" chỉ bật ở S7. Chân sidebar: "Về console" (→ `/projects`), "Đăng xuất". Mobile dùng ngăn kéo hiện có (ADR-261).
7. Header admin theo bảng §9.4: giữ `SidebarTrigger`+`Separator`+chữ "Webhook Hub"+badge `admin`+breadcrumb mờ; giữ `DisplaySettings withLayout` (bánh răng sáng/tối); **bỏ** `RealtimeBadge`, `AlertBell`, chuông "Từ Hub", `AlertBanner`/`StorageBanner`/`AlertNotifier`; `AccountMenu` rút gọn (tên+email, "Về console", "Đăng xuất").
8. `/admin/audit`: bảng (Thời điểm · Admin · Hành động · Đối tượng · Lý do), lọc, `cursor-pager`, 4 trạng thái (đang tải/rỗng/lỗi/bình thường), bộ lọc "Gồm lượt vào project" (`project.view` ẩn mặc định), không nút sửa/xoá. Dùng `simple-table`/`data-table`, `time-cell`, `mono-id`, `status-badge`, `skeletons`, `state.tsx` (đã có trong `components/admin/`). Tên hành động hiển thị kèm định danh kỹ thuật không dịch.
9. Console thường: `accountMenuItems()` ở `apps/web/src/lib/hub/account-routes.ts` thêm mục "Khu admin" (icon `ShieldCheck`) **chỉ khi** `isOperator`; cập nhật `account-routes.spec.ts`. **Không** gỡ mục Cảnh báo/Cài đặt của admin ở S2 (gỡ ở S7, cùng lúc có `/admin/alerts`).
10. i18n: `hubadmin.*` (khung, nav, audit) vi + en ở `apps/web/src/lib/i18n/messages/` (thêm file mới như `hub-admin.ts`; dev xác minh cách đăng ký trong dictionary); mở rộng `dictionary.spec.ts` để mỗi `id` sidebar có khoá.
11. Gate ở `verify/lib/gates.ts`: `admin-cross-tenant`, `hubadmin-no-operator-word`, `hubadmin-no-literal-color`, `no-dangerous-html` (khu mới), `no-redis-in-admin` (mẫu §11.6; mẫu viết gate: `id`, `rule`, `source`, `include`, `check: grepLines(regex)`, ví dụ `operator-alerts` dòng 275). Thư mục áp gate = những thư mục đã tồn tại; story sau mở rộng.
12. **Test guard-coverage** `apps/hub-api/test/admin-guard-coverage.spec.ts`: duyệt mọi controller dưới `modules/admin/**` — class có `SessionGuard` **và** `OperatorGuard` ở cấp class; gọi từng route bằng app Nest thật (supertest): phiên người thường → 403 `operator_required`, không phiên → 401, phiên admin thiếu CSRF ở POST/PUT/PATCH/DELETE → 403 `csrf_failed`. Route thêm sau mà thiếu guard → đỏ.
13. ADR 0276 (một guard, không quyền có tên, `OPERATOR_EMAILS` chỉ thăng cấp và chỉ user có `passwordHash`); mở ADR 0284 (quy tắc giao diện) — nhận một phần ở S2, hoàn tất ở S8. Hai story sau không tạo trùng số.

## Phạm vi KHÔNG LÀM
- Không `/admin/accounts|projects|signals|feedback|notices|alerts`, không `/admin` thật (Tổng quan = S7). Không chuyển hướng `/alerts` (S7). Không hạ `viaOperator` (S2b). Không `GET /admin/accounts/:id`.
- Không đặt tên "operator" trong chuỗi hiển thị/route/i18n khu admin.
- Không đổi tên thư mục `components/admin/` hay route group `(admin)` cũ (cảnh báo §0): khu mới ở `(hub-admin)` và `components/hub-admin/`.
- Không giáng cấp admin (§14 #6: không làm).
- Không thêm Redis.

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/web/src/app/(admin)/layout.tsx` tồn tại; `(admin)/(account)/` có `alerts`, `settings`, `layout.tsx`, `loading.tsx`; `(admin)/dashboard`, `(admin)/projects`, `(admin)/(auth)` tồn tại; `apps/web/src/proxy.ts` tồn tại; `apps/web/src/lib/hub/me-store.ts` có `useIsOperator`; `apps/web/src/lib/hub/account-routes.ts`; `apps/web/src/components/alerts/`, `components/admin/`, `components/ui/`; thư mục i18n `apps/web/src/lib/i18n/messages/` (có `admin.ts`, `nav.ts`, `header.ts`…); `libs/database/src/seed.ts`, `seed-env.ts`; `verify/lib/gates.ts`; `apps/hub-api/src/modules/console/operator.guard.ts`.
**Đã xác nhận thêm:** `google-oauth.service.ts:144,150`, `github-oauth.service.ts:123,129` (chặn operator OAuth); `escapeLike` không export.
**Dev phải xác minh:** nội dung `apps/web/src/proxy.ts` (có can thiệp `/admin/**` không — spec §5.0 chưa xác minh); `next.config.mjs`/`vercel.json` CSP; `(account)/layout.tsx` làm khuôn; `app-sidebar.tsx`/`sidebar-items.ts`; `apps/web/src/lib/hub/client.ts` (`HubApiError`, `hubFetch`); `libs/database/src/seed.ts` chỗ chèn `OPERATOR_EMAILS` (dòng 122 đang cảnh báo khi thiếu `OPERATOR_EMAIL`); luồng OAuth tạo user lần đầu.

## Tiêu chí xong (kiểm được)
- `admin-guard-coverage.spec.ts` xanh; thử thêm một route admin không guard → đỏ (ghi bằng chứng RED trong PR theo VF).
- `npm run verify:gates` xanh gồm 5 gate mới; `npm run verify:unit`, `verify:db`, `biome lint`, `tsc` xanh.
- Test seed: `OPERATOR_EMAILS="a@x,b@x"` → a, b (đã tồn tại, đã xác minh, **có `passwordHash`**) thành `is_operator`; email chưa xác minh/chưa tồn tại **hoặc không có `passwordHash` (user chỉ-OAuth)** không đổi (và có log cảnh báo); bỏ email khỏi danh sách **không** giáng cấp.
- Test web logic: `AdminGuard` (không admin → không render children, không fetch), `account-routes.spec.ts` có mục "Khu admin" chỉ với `isOperator`, `dictionary.spec.ts` đủ khoá vi/en cùng biến `{x}`.
- Chụp (hoặc preview) header admin cạnh header console, 2 chủ đề × desktop/mobile: cùng chiều cao 48px; bánh răng đổi được sáng/tối; đúng danh sách phần tử §9.4 (bằng chứng chính thức ở S8, ở đây chụp sơ bộ).
- Admin vào `/admin/audit` thấy dòng `project.view` sau khi mở project của người khác (từ S1); người không-admin: UI 403 + API `operator_required`.
- Viewport 360/768/1280 không cuộn ngang ở trang audit.

## Bất biến BB
- **BB-5:** `modules/admin/` không `prisma.<model>.` trực tiếp (gate `bb5`); truy vấn xuyên tenant duy nhất qua escape hatch `admin*AcrossTenants` (`systemTx('admin: …')`, mẫu `operatorProjectUsage` ở `prisma.service.ts` dòng 209) — S2 chỉ cần audit nên chưa cần hàm mới.
- **BB-1/2/3/4:** không liên quan; `no-redis-in-admin` giữ R1.
- Hạn chế riêng tư: API admin chỉ trả số đếm + siêu dữ liệu.

## ADR
**0276**, mở **0284** (hoàn tất ở S8). Kiểm số trên master (gate `adr-unique`).

## Rollback
Revert PR; trang/route mới vô hại. `OPERATOR_EMAILS` bỏ khỏi env → không có hiệu ứng ngược (không giáng cấp). Admin đã được thăng cấp vẫn giữ cờ — muốn bỏ phải sửa DB có chủ đích.

## Câu hỏi §14 liên quan
- **#6** giáng cấp admin (mặc định: không làm).
- **#13** nút sáng/tối riêng ở header (mặc định: bánh răng thật).

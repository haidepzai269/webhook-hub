# S7 — Tổng quan `/admin` + chuyển cảnh báo của admin về `/admin/alerts`

**Mục tiêu:** Admin có trang Tổng quan bằng số liệu thật (một API, cache 30 giây) với khối "Cần chú ý" trỏ về các trang S3–S6, và trang cấu hình cảnh báo hiện có chuyển vào khu admin (`/admin/alerts`) mà không viết lại logic và không làm gãy link/bookmark cũ.

- **Phụ thuộc:** **S2b**, S3 (a,b,c), S4, S5, S6 (cần số liệu thật để "Cần chú ý" có nghĩa; danh sách Admin ghi S3–S6). **Cỡ:** M. **Rủi ro:** thấp-TRUNG BÌNH (truy vấn đếm xuyên tenant; tách trang cảnh báo có thể gây hồi quy ADR-190).
- Spec: §4.1 (`/admin/overview`), §5.1, §5.8, §9.4 (menu avatar), §12 L6, §13.

## Phạm vi LÀM
**Backend**
1. `GET /api/v1/admin/overview` (`SessionGuard + OperatorGuard`, `@NoProjectScope`): `{accounts:{total,new7d,unverified}, projects:{total,new7d,locked}, events7d:{total,byDay[]}, deliveryFailures24h:{total,byDay[]}, storage:{usedBytes,capacityBytes|null}, attention:[{kind,severity,count,hint,link}]}`; **cache trong tiến trình 30 giây** (**đề xuất**, chưa đo; không Redis).
2. Nguồn số (§5.1): đếm `users` (`created_at`, `email_verified_at`) và `projects`/`locked_at`; event/ngày = `SUM(count) FROM source_traffic_minutely WHERE outcome='ACCEPTED'` theo ngày UTC (bảng là **đếm trong bộ nhớ, flush mỗi 60 giây (`TRAFFIC_FLUSH_MS`), được phép thiếu — không phải sổ cái; giữ `TRAFFIC_RETENTION_DAYS` ngày, cấu hình được, mặc định 7**; nhãn UI phải nói "lưu lượng nhận (xấp xỉ)", không phải "số event") → **bỏ "so với tuần trước"** (§14 #9 mặc định); delivery lỗi 24h cùng cách `projectStatsAcrossTenants` (`libs/database/src/prisma.service.ts` dòng 246, đã xác nhận) đếm `delivery_attempts` không-2xx qua index `created_at`; dung lượng = `Σ project_usage.used_bytes` (hàm `operatorProjectUsage()` dòng 209) so với `capacityBytes` = env mới `HUB_DB_CAPACITY_MB` (**chưa có**; thiếu → ẩn vạch, chỉ hiện tổng — mock "18,4 / 50 GB" cần trần mà spec chưa có nguồn); "Cần chú ý": số tín hiệu `new` (+ mức khẩn) (S6), số project >90% hạn mức, số góp ý `new` (S4a), số cảnh báo OPEN chưa xem (`alertSummary` đã có). Hàm xuyên tenant mới có tên `adminOverview*AcrossTenants()` (gate `admin-cross-tenant`), chỉ số đếm.
3. Nếu một nguồn (feedback, signals) chưa merge/chưa có bảng → trường tương ứng bỏ khỏi `attention`, không lỗi 500. (Chỉ cần nếu S7 phải ship khi một story trước còn dang dở; theo thứ tự README thì không xảy ra.)

**Frontend**
4. Trang `/admin` (§5.1): `PageHeader` (+ nút "Làm mới") · lưới 6 thẻ số · thanh dung lượng toàn hub · 2 biểu đồ 7 ngày dùng `components/ui/chart.tsx` (không SVG tự vẽ như mock) có `aria-label` + bảng dữ liệu thay thế, màu `--chart-*` · khối "Cần chú ý" (mỗi dòng là nút → trang đích, chấm mức). 4 trạng thái; hub mới → số 0 vẫn hiện, "Cần chú ý" = "Không có gì cần chú ý".
5. **Huy hiệu sidebar thật** (poll 60 giây từ `/admin/overview`, không socket): Tín hiệu = `new`, Góp ý = `status=new`, Cảnh báo hệ thống = OPEN chưa xem.
6. **Chuyển `/alerts` và `/settings` của admin → `/admin/alerts` và `/admin/alerts?tab=cfg`** (khuôn `legacyAccountRedirect`, `apps/web/src/lib/hub/account-routes.ts` dòng 43 — đã xác nhận có hàm; **giữ query** của link email cảnh báo cũ): (a) tách thân hai trang `apps/web/src/app/(admin)/(account)/alerts/page.tsx` (+ `_components/alert-sheet.tsx`) và `(account)/settings/page.tsx` thành component dùng chung (`components/alerts/…`) để `/alerts` (owner, ADR-190) và `/admin/alerts` (admin) không nhân đôi mã; (b) `/admin/alerts` có hai tab "Cảnh báo" (danh sách OPEN/RESOLVED, sheet, "Đã xem") và "Cấu hình" (loại cảnh báo gửi email, preset, "Gửi email thử", "Còn k lần trong giờ này" — trần 3/giờ); (c) `accountMenuItems()` (`account-routes.ts` dòng 29) **bỏ** mục Cảnh báo/Cài đặt cho admin, owner không-admin **giữ** "Cảnh báo"; cập nhật `account-routes.spec.ts`; (d) bật mục sidebar "Cảnh báo hệ thống" trong danh sách `ready`; dịch `hubadmin.alerts.*` (giữ `page.alerts.*`); (e) **gate `hubadmin-no-operator-word` (rà soát N5):** `/admin/alerts` dùng lại `page.alerts.*`/`page.settings.*`, mà các chuỗi này CÓ chữ "operator" — `apps/web/src/lib/i18n/messages/page-alerts.ts:77` (en "Only hub operators can see alerts.", khoá `page.alerts.operator-only`; vi dòng 40 "Chỉ người vận hành hub…" cũng lệch bảng tên ADR-275), `page-settings.ts:60` (en "…for hub operators only"; vi dòng 11; comment dòng 4 "chỉ operator") — đã đọc. **Phải làm một trong hai:** (i) **đổi chuỗi** hiển thị cho khu admin sang "admin" (cả vi và en; đề xuất — gate giữ nguyên), (ii) mở rộng gate loại trừ hai khoá/file đó (kém sạch). Chọn (i) trừ khi Admin phản đối; `dictionary.spec.ts` xanh; kiểm chuỗi còn lại mà owner không-admin còn thấy. Câu mô tả (mock): "Mọi cảnh báo của hub trên tất cả project. 'Đã xem' chỉ tắt banner; cảnh báo tự đóng khi điều kiện hết đúng."
7. API cảnh báo **giữ nguyên** (`/api/v1/alerts*`, `/api/v1/me/alert-preferences*` — đã xác nhận ở `apps/hub-api/src/modules/alerts/alerts.controller.ts`, ack-all, ack, test-email).

## Phạm vi KHÔNG LÀM
- Không viết lại logic cảnh báo; không đổi API cảnh báo; không thêm `AlertBell`/`AlertBanner` ở khu admin (§9.4). Không so sánh tuần trước. Không số liệu theo project chi tiết (chỉ gộp). Không Redis. Không email/Telegram cho tín hiệu.
- Không đổi quyền xem cảnh báo dung lượng của owner (ADR-190). (Việc che `acknowledgedBy` ở đường owner đã làm ở S1 — S7 chỉ kiểm không hồi quy.)

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/web/src/app/(admin)/(account)/alerts/` (`page.tsx` dòng 25 import `useCanSeeAlerts, useIsOperator`, dòng 109), `(account)/settings/` (`layout.tsx`, `page.tsx`); `apps/web/src/lib/hub/account-routes.ts` (`accountMenuItems` 29, `legacyAccountRedirect` 43, spec `account-routes.spec.ts`); `apps/web/src/components/alerts/`; `apps/hub-api/src/modules/alerts/{alerts.controller.ts,alerts-api.ts}`; `libs/database/src/prisma.service.ts` (209, 246).
**Dev phải xác minh:** nguồn `capacityBytes`/`HUB_DB_CAPACITY_MB`; `delivery_attempts` chỉ số `created_at`; `alertSummary` chữ ký; cách link email cảnh báo cũ (`webPublicUrl`) trỏ tới `/alerts`; `settings/layout.tsx` có gì (email cảnh báo CB5 chỉ admin); hồi quy ADR-190 (owner vẫn thấy `/alerts` với cảnh báo dung lượng project mình).

## Tiêu chí xong (kiểm được)
- Test DB: số **tài khoản/project/khoá/góp ý/tín hiệu/cảnh báo** của `/admin/overview` khớp truy vấn đối chiếu viết tay trên dữ liệu seed; riêng **event/ngày** khớp truy vấn đối chiếu **trên chính `source_traffic_minutely`** (không so với `COUNT(events)`/`COUNT(raw_events)` vì bảng là đếm bộ nhớ flush 60 giây, được phép thiếu) — seed dữ liệu qua đúng bảng đó; thêm ca `TRAFFIC_RETENTION_DAYS` < 7 ⇒ biểu đồ không âm thầm vẽ thiếu ngày (hiện cảnh báo/ghi chú); cache 30 giây (gọi hai lần, một lần chạm DB — dùng đồng hồ giả); không cột/dữ liệu nhạy cảm (contract snapshot).
- `admin-guard-coverage.spec.ts` phủ route mới (người thường → `operator_required`).
- **Hồi quy ADR-190:** owner (không admin) vào `/alerts` thấy đúng cảnh báo dung lượng project mình như trước; admin vào `/alerts` được chuyển tới `/admin/alerts` **giữ query**; `/settings` → `/admin/alerts?tab=cfg`; người thường không chuyển hướng.
- `account-routes.spec.ts` cập nhật (admin: có "Khu admin", không Cảnh báo/Cài đặt; owner: có "Cảnh báo"); test web thuần cho ánh xạ dòng "Cần chú ý" và định dạng dung lượng.
- Không nhân đôi mã: hai trang dùng chung cùng component (kiểm bằng grep/đọc PR; không còn bản sao `alert-sheet`).
- Ảnh `/admin` 4 trạng thái × sáng/tối; `/admin/alerts` hai tab; 360/768/1280 không cuộn ngang; biểu đồ có bảng thay thế.
- `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` xanh; `redis-budget.spec.ts` không đổi.

## Bất biến BB
- **BB-5:** số đếm xuyên tenant chỉ qua `admin*AcrossTenants` có tên, chỉ trả số; không `prisma.<model>.` rải rác.
- **BB-1/2/3/4:** không liên quan; R1 giữ.
- Riêng tư: chỉ số gộp, không payload/secret.

## ADR
Không có số riêng trong §13. Nếu quyết định `HUB_DB_CAPACITY_MB` hoặc bỏ "tuần trước" cần ghi: để vào **0284**/ghi chú PR; kiểm số trên master nếu tạo ADR mới.

## Rollback
Revert PR: `/alerts` và `/settings` trở lại như cũ (redirect biến mất), trang `/admin` bỏ. Không migration. Huy hiệu sidebar thật về 0.

## Câu hỏi §14 liên quan
- **#9** "So với tuần trước" (mặc định bỏ); thiếu nguồn `capacityBytes` (spec §5.1 "chưa xác minh nguồn"). Chưa quyết: có cho admin tiếp tục dùng đường `/alerts` cũ khi gặp lỗi redirect.

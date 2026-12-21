# S5b — Chuông hợp nhất "Từ Hub", banner thông báo và trang `/admin/notices`

**Mục tiêu:** Mọi người dùng đăng nhập thấy thông báo của Hub qua banner (tối đa 3) và tab "Từ Hub" của chuông; admin soạn/xem trước/gửi/thu hồi thông báo và xem lịch sử tại `/admin/notices`, kèm dialog soạn nhanh từ trang Tài khoản/Project.

- **Phụ thuộc:** S5a (S3c cần có để gắn nút "Thông báo" ở hai trang — nếu S3c chưa merge thì phần nút tách ra làm sau). **Cỡ:** M-L. **Rủi ro:** TRUNG BÌNH (đổi chuông hiện chỉ cho admin/owner thành chuông cho **mọi** người).
- Spec: §5.6, §5.9-6, §8.3, §9.1–9.3, §10.2, §14 #2, #17, §13 (0282, 0284).

## Phạm vi LÀM
**Người dùng**
1. Chuông hợp nhất (`apps/web/src/components/alerts/alert-bell.tsx`, đã xác nhận: hiện `useCanSeeAlerts()` ở dòng 34 quyết định hiển thị; dùng ở `dashboard/layout.tsx` dòng 70 và `components/admin/account-menu.tsx` dòng 162): hai tab "Cảnh báo" / "Từ Hub"; huy hiệu = **tổng chưa đọc**; chuông **phải hiện cho mọi người dùng đăng nhập**, tab "Cảnh báo" chỉ khi `useCanSeeAlerts`; developer/viewer chỉ thấy "Từ Hub" (mặc định #2). Huy hiệu có `aria-label` đọc được, token `--danger-solid`.
2. Banner (`components/hub-notices/` mới): tối đa **3** cùng lúc; thứ tự critical → warning → info, cùng mức mới nhất trước; phần còn lại ở tab "Từ Hub" với "+k"; `critical` hiện **tới khi người dùng đóng** (✕ → `dismissed_at`), `info/warning` chỉ khi **chưa đọc** (✕ hoặc mở xem trong chuông → `read_at`); trạng thái **theo từng người** ở `notice_receipts` (F5 không hồi sinh banner đã đóng); `critical` → `role="alert"` + toast một lần khi mới tới (cả khi ở trang khác), còn lại `role="status"`. Vị trí: dưới header, **trên** `StorageBanner`/`AlertBanner` ở `dashboard/layout.tsx` và `(account)/layout.tsx` (cả hai đã xác nhận tồn tại). Logic chọn banner tách hàm thuần để test.
3. Polling `GET /notices` mỗi 60 giây khi tab hiển thị + khi mở chuông + khi focus lại (React Query, `apps/web/src/lib/hub/query-provider.tsx`/`queries.ts`); file query mới đặt cạnh `alert-queries.ts` (đã xác nhận có).
4. Nội dung hiển thị như văn bản; không HTML/Markdown/link tự động.

**Admin**
5. Trang `/admin/notices` (§5.6): (a) biểu mẫu "Soạn thông báo" + khung **Xem trước** cạnh nhau — Gửi tới (Toàn hub / Một tài khoản — email / Một project — slug), Kênh (Banner/Email, ≥1, lỗi "Chọn ít nhất một kênh."), Tiêu đề ≤80 (đếm), Nội dung ≤600 (đếm, nhắc "Đừng dán secret"), Mức độ (nhóm toggle), Hết hạn (1 giờ/24 giờ/7 ngày/30 ngày/chọn ngày giờ — cận 5 phút..90 ngày); nút Gửi disable tới khi hợp lệ; (b) xem trước: banner đúng giao diện người dùng + mô phỏng email + "Người nhận ước tính: N tài khoản · email tới M (chỉ email đã xác minh)" từ `POST /admin/notices/estimate` (debounce 400ms); (c) xác nhận trước khi gửi (dialog tóm tắt đích + số người; **toàn hub** dùng kiểu nguy hiểm, nút đỏ; nhắc "Email đã gửi không thu hồi được; banner thì thu hồi được"); (d) bảng "Lịch sử đã gửi": Thông báo (chấm mức + tiêu đề) · Đích · Kênh · Người nhận ~ · Trạng thái (Đang hiển thị/Đã hết hạn/Đã thu hồi) · Gửi lúc · "Thu hồi" (chỉ khi đang hiển thị; dialog lý do) + phụ chú tiến độ email `đã gửi/tổng · lỗi`. `clientRequestId` sinh ở client (UUID) cho mỗi lần gửi, giữ khi bấm đúp/thử lại.
6. Nút "Thông báo" ở `/admin/accounts` và `/admin/projects` (S3c): dialog soạn nhanh (tiêu đề, nội dung, kênh, mức; hết hạn mặc định 7 ngày) cùng API; disable khi tài khoản bị khoá.
7. Nhãn đích "một project" = **owner** (không phải "Owner + thành viên" như mock — §14 #17); mock cần sửa ở S8.
8. Bật mục sidebar "Thông báo" (`ready`, S2). Đủ 4 trạng thái; i18n `hubadmin.notices.*` và `hubnotices.*`; không chữ "operator".
9. Rollback UI: không có cờ riêng ở spec (BE có `NOTICE_EMAIL_ENABLED`); dev có thể thêm cờ web `NEXT_PUBLIC_*` ẩn tab "Từ Hub" — chỉ làm nếu Admin muốn.

## Phạm vi KHÔNG LÀM
- Không chuông "Từ Hub" **ở khu admin** (§9.4: admin là người gửi) và không `AlertBell` ở khu admin. Không chỉnh BE S5a. Không email nhắc góp ý. Không sửa nội dung thông báo sau khi gửi.
- Không gỡ `AlertBell` cũ — chỉ mở rộng.

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/web/src/components/alerts/` (`alert-bell.tsx`, `alert-banner.tsx`, `alert-notifier.tsx`, `alert-toast.tsx`, `alert-ui.tsx`); `apps/web/src/lib/hub/me-store.ts` (`useCanSeeAlerts` dòng ~27, `useIsOperator` 18); `apps/web/src/app/(admin)/dashboard/layout.tsx` (AlertBell dòng 70, AlertBanner/StorageBanner); `apps/web/src/components/admin/account-menu.tsx:162`; `apps/web/src/components/storage/storage-banner.tsx`.
**Dev phải xác minh:** `(account)/layout.tsx` có `AlertBell`/banner không; `apps/web/src/components/alerts/alert-queries` (tên thật `lib/hub/alert-queries.ts`); trang `/admin/accounts|projects` của S3c đã merge chưa; `ui/toggle-group`, `calendar`, `date-picker-input` (spec §9.3 liệt kê, tôi chưa mở); mock `mocks/admin.html` `pNotices`/`S.nform`.

## Tiêu chí xong (kiểm được)
- Test logic thuần: chọn banner (≤3, thứ tự mức, đọc/đóng theo quy tắc critical vs info/warning), huy hiệu tổng chuông, `canSee` theo vai trò (developer/viewer chỉ "Từ Hub"), hạn dùng form (cận 5 phút..90 ngày), kênh ≥1, `clientRequestId` ổn định khi thử lại.
- Test DB/HTTP (S5a đã phủ BE): đóng banner critical rồi reload → không hồi sinh; owner mới thêm sau vẫn thấy banner project tới hết hạn.
- `admin-guard-coverage.spec.ts` xanh; không route mới ở BE.
- Ảnh: banner 3 mức × sáng/tối × mọi preset; chuông 2 tab; popup xác nhận toàn hub; contrast ≥4,5:1 / ≥3:1; mức không chỉ dựa vào màu (icon + chữ).
- Gate: `hubadmin-no-literal-color` mở rộng cho `components/hub-notices/`, `no-dangerous-html`, không `<button`/`<input` trần, chỉ `lucide-react`; `biome lint`, `tsc`, `dictionary.spec.ts`, `verify:unit`, `verify:gates` xanh.
- Test XSS (logic): `<script>`, `"><img onerror=…>` trong tiêu đề/nội dung hiển thị đúng văn bản ở banner, chuông và xem trước.
- Viewport 360/768/1280 không cuộn ngang; focus ring/bàn phím/`aria-live`.

## Bất biến BB
- BB-1..BB-5 không liên quan trực tiếp (UI). Riêng tư: web chỉ nhận thông báo hiển thị cho mình (server quyết); xem trước không lộ danh sách người nhận.

## ADR
Dùng **0282** (S5a) và bổ sung **0284** (chuông hợp nhất, banner, quy tắc sáng/tối). Kiểm số trên master.

## Rollback
Revert PR (chuông trở về hành vi cũ: chỉ admin/owner); BE S5a còn nguyên, vô hại. Thông báo đã gửi vẫn nằm trong DB.

## Câu hỏi §14 liên quan
- **#2** chuông gộp (đã chốt, hệ quả: hiện cho mọi người); **#17** đích project = owner; **#16** số trần thông báo (chờ duyệt).
- Chưa quyết: toast "Khẩn" khi mới tới có thể gây phiền nếu nhiều thông báo critical — spec nói toast "một lần", chưa nói trần.

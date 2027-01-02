# S4c — Hộp thư góp ý của admin `/admin/feedback`

**Mục tiêu:** Admin đọc, lọc, trả lời nhanh và đổi trạng thái góp ý của mọi người dùng ở một màn chia đôi (danh sách + hội thoại), có huy hiệu số góp ý mới ở sidebar, mọi hành động ghi nhật ký admin (không kèm nội dung).

- **Phụ thuộc:** S4a (API/bảng), S2 (vỏ admin). **Cỡ:** M. **Rủi ro:** THẤP (thuần UI trên API đã có).
- Spec: §5.5, §4.1 (4 route feedback admin — do S4a làm), §5.0 (sidebar, 4 trạng thái), §9.1–9.3, §10.2, §13.

## Phạm vi LÀM
1. Trang `apps/web/src/app/(admin)/(hub-admin)/admin/feedback/page.tsx` (`?id=` chọn hội thoại): thẻ chia đôi — trái danh sách (lọc Loại + trạng thái + chưa đọc + tìm tiêu đề; tiêu đề đậm nếu chưa đọc; huy hiệu loại + trạng thái; email người gửi; chip project; thời gian), phải hội thoại; dưới `lg` thành hai màn có nút Quay lại.
2. Hội thoại: tiêu đề + `select` trạng thái (`PATCH /admin/feedback/:id`), danh sách tin (nhãn "Hub" cho tin admin, **không** email admin), ô trả lời ≤2000 + **3 câu trả lời nhanh** (chuỗi ở i18n, điền vào ô để admin sửa trước khi gửi — mock `fb-quick`; nội dung 3 câu **chưa có trong spec**, dev lấy từ `mocks/_src/admin.js` rồi trình Admin duyệt), nút Gửi (cũng `Ctrl/⌘+Enter`, nêu trong tooltip). Gửi → `new→wip`, ghi `feedback.reply`; đổi trạng thái ghi `feedback.status` (BE đã làm ở S4a).
3. Mở hội thoại → `admin_read_at` (BE); danh sách phản ánh "chưa đọc" dùng chung một mốc cho mọi admin (spec đề xuất).
4. Bật mục sidebar "Góp ý" trong danh sách `ready` (S2) kèm **huy hiệu số = góp ý `status=new`** — nguồn số: `counts.new` của `GET /admin/feedback` (poll 60 giây; tổng quan thống nhất ở S7). Không socket.
5. Đủ 4 trạng thái; phân biệt rỗng hẳn ("Chưa có góp ý nào") và lọc rỗng. Tải: skeleton đúng hình; refetch nền giữ dữ liệu cũ; **đổi hội thoại không nháy phần danh sách**, chỉ vùng hội thoại đổi (dùng cùng nguyên tắc `keepPreviousData` của §9.2; không bắt buộc test Playwright "không remount" cho trang này, nhưng không được dùng `key={threadId}` ở vỏ).
6. Chuỗi người dùng/admin hiển thị như văn bản (`pre-wrap`, không HTML/Markdown/link); gate `no-dangerous-html` phủ thư mục mới.
7. Dùng `components/ui/*` + wrapper `components/admin/*`; token màu; i18n `hubadmin.feedback.*`; không chữ "operator".
8. Sửa **mock** nếu thuộc phạm vi S8 (mock `user.js` badge `admin` trên tin Hub) — **không** làm ở S4c.

## Phạm vi KHÔNG LÀM
- Không email nhắc người dùng khi admin trả lời (§14 #15 mặc định: không). Không xoá/ẩn góp ý. Không đính kèm. Không xem payload/secret của người gửi. Không chuyển giao hội thoại giữa admin (không có "người xử lý").
- Không sửa BE S4a (nếu thiếu → báo, không tự sửa trong story này trừ lỗi nhỏ có test).

## Chỗ code chạm
**Đã xác nhận bằng đọc:** thư mục `apps/web/src/app/(admin)/` và `components/admin/` (các wrapper); `apps/web/src/lib/hub/query-provider.tsx`, `queries.ts`, `client.ts`, `list-url.ts`.
**Dev phải xác minh:** route group `(hub-admin)` do S2 tạo; danh sách `ready` ở `components/hub-admin/admin-sidebar-items.ts` (S2); mock `mocks/admin.html` + `mocks/_src/admin.js` (`pFeedback`/`fbList`/`fbThread`/`fb-quick`) — tôi **chưa mở** mock; `apps/hub-api` route `GET /admin/feedback` trả `counts` đúng dạng (S4a).

## Tiêu chí xong (kiểm được)
- Test logic thuần (`*.spec.ts`): ánh xạ danh sách (đậm khi chưa đọc, bộ lọc), điền câu trả lời nhanh, trạng thái `disabled` của nút Gửi (rỗng, >2000), huy hiệu sidebar.
- API qua UI: chụp luồng đọc → trả lời → đổi trạng thái; `GET /admin/audit` thấy `feedback.reply`/`feedback.status` với `meta` chỉ `{threadId}` (kiểm bằng test DB nếu S4a chưa có — thêm vào story nào thiếu).
- `dictionary.spec.ts` đủ khoá; `admin-guard-coverage.spec.ts` vẫn xanh (không route mới).
- Ảnh 4 trạng thái × sáng/tối (bằng chứng cuối ở S8); 360/768/1280 không cuộn ngang; hai màn dưới `lg` hoạt động; bàn phím: Tab thứ tự thị giác, Enter/Space chọn hội thoại, `aria-current` mục đang chọn, vùng tin `aria-live="polite"`.
- `npm run verify:unit`, `verify:gates`, `biome lint`, `tsc` xanh.

## Bất biến BB
- BB-1..BB-5 không liên quan trực tiếp (UI). Riêng tư: không hiện email admin cho người dùng; tin người dùng đã che secret ở BE.

## ADR
Không cần ADR mới (dùng 0280/0281 của S4a và 0284 của S2/S8).

## Rollback
Revert PR; ẩn mục sidebar bằng danh sách `ready`. BE không đổi.

## Câu hỏi §14 liên quan
- **#15** email nhắc (mặc định không); **#3** nhãn "Hub". Chưa quyết: 3 câu trả lời nhanh cụ thể (lấy từ mock, cần Admin duyệt); mốc "đã đọc" dùng chung nhiều admin.

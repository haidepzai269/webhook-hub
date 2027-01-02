# S4b — Góp ý phía người dùng: bong bóng + popup (không remount) + mục sidebar

**Mục tiêu:** Mọi người dùng đăng nhập thấy bong bóng góp ý ở console, mở popup hội thoại hai chiều với Hub, chuyển qua lại giữa hội thoại mà popup **không bị gỡ/dựng lại, không nháy, không đổi kích thước, giữ nháp và vị trí cuộn**, và luôn theo giao diện sáng/tối của hệ thống.

- **Phụ thuộc:** S4a; **riêng bước 8 (nút "Gửi kháng nghị") cần S3c** — banner khoá project do S3c dựng (§5.10); có thể merge phần popup/FAB/sidebar trước và thêm nút kháng nghị sau khi S3c merge (PR phụ). **Cỡ:** L. **Rủi ro:** TRUNG BÌNH (UI phức tạp; đúng chỗ dễ vỡ nhất của dự án là "popup nháy khi đổi hội thoại").
- Spec: §5.9, §9.1, §9.2, §9.3, §10.2, §4.3 (polling), §13 (0284 một phần).

## Phạm vi LÀM
1. `FeedbackLauncher` (FAB `MessageSquare` nét 1,75, góc dưới-phải, huy hiệu đỏ = số hội thoại có phản hồi chưa đọc, `aria-label` có số, `aria-expanded` + `aria-controls`; mở/đóng đổi icon `MessageSquare ↔ X`) gắn ở layout **ngoài `children`** để sống qua đổi trang: `apps/web/src/app/(admin)/dashboard/layout.tsx` (đã xác nhận tồn tại) và `(account)/layout.tsx` (đã xác nhận tồn tại); layout của `/projects` **dev xác minh** (spec chưa xác minh). Không hiện ở đăng nhập/đăng ký, storefront, khu admin.
2. `FeedbackPopup`: `role="dialog"` `aria-modal="false"`; thanh trên (nút lịch sử, ô tiêu đề sửa tại chỗ, "+" mới, đóng); thân hai cột ≥720px (lịch sử trái, hội thoại phải), hẹp: lịch sử là ngăn trượt; mobile: chiếm khung dưới. Feedback mới: tiêu đề mặc định hiển thị "Không có tiêu đề feedback" (mờ), nút Gửi **disable** + gợi ý "Đặt tên feedback trước khi gửi" khi tiêu đề còn mặc định/rỗng/trắng; loại Lỗi/Góp ý/Câu hỏi (mặc định Góp ý); chip project tự gắn (✕ bỏ được).
3. Ô nhập: textarea ≤1000 + đếm `n/1000` (đỏ + `aria-invalid` khi vượt), dòng cảnh báo cố định "Đừng dán secret hay API key vào đây (`hk_…`, `whsec_…`)"; chưa xác minh email → khung cảnh báo + nút gửi lại (`POST /auth/resend-verification` đã có), ô nhập disable; rate limit → khung "Bạn gửi hơi nhanh. Thử lại sau Ns" đếm ngược theo `retryAfter`, **giữ nội dung ô nhập**; gửi lỗi → tin "Chưa gửi được" + **Thử lại** cùng `clientMsgId` (không nhân đôi); toast "Đã che n chuỗi giống secret" khi `redacted>0`. Gợi ý che tức thời phía client dùng chung danh sách mẫu của `redactUserText` ở `libs/common` (S4a; server vẫn quyết).
4. **Kiến trúc không-nháy (§9.2, BẮT BUỘC):** popup mount **một lần** (lần đầu mở) và giữ mounted (đóng = `data-state="closed"` + `hidden`/`inert`, không unmount); store zustand riêng (đặt cạnh `apps/web/src/lib/hub/*-store.ts`, khuôn `project-store.ts`/`me-store.ts` — **không có thư mục `apps/web/src/stores`**; spec §9.2 đã sửa) với `{open, selectedThreadId|'draft', drafts: Record<threadIdHoặc 'new', {text,title,type,projectChip}>, scroll: Record<threadId, number>}`; **cấm** `key={threadId}` trên popup/cột trái/thanh trên/khung hội thoại; chỉ danh sách tin đổi; React Query `['feedback','thread',id]` với `staleTime` + `placeholderData: keepPreviousData`; chưa có cache → skeleton **cục bộ** `[data-skeleton="messages"]` (cấm skeleton toàn popup); kích thước/vị trí popup cố định theo breakpoint, `min-height` vùng tin; cuộn nhớ theo hội thoại, khôi phục bằng `useLayoutEffect` trước khi vẽ, tin mới ở cuối tự cuộn / đang đọc phía trên hiện chip "Tin mới ↓"; nháp theo hội thoại lưu `sessionStorage` bọc `try/catch` (khuôn `apps/web/src/lib/local-storage.client.ts` — đường dẫn đã xác nhận), không gửi server, xoá khi gửi thành công; mở popup focus ô nhập, Esc đóng + trả focus về bong bóng, không focus trap; `prefers-reduced-motion` tắt animation; animation chỉ gắn **sự kiện mở**.
5. Tách logic ra hàm thuần để test không cần DOM: `feedback-drafts.ts`, `feedback-scroll.ts` (repo web **chưa có RTL/jsdom**, mọi test web là `.spec.ts` logic).
6. Polling: `GET /feedback/unread-count` và danh sách mỗi **60 giây** khi tab hiển thị + khi mở/đóng popup + khi focus lại tab (React Query ở `apps/web/src/lib/hub/query-provider.tsx`, `queries.ts` — đã xác nhận file tồn tại). Không socket.
7. Mục sidebar "Góp ý" (mặc định #1): **chỉ mở cùng popup**, không trang riêng. Thêm id `feedback` (khoá `nav.item.feedback`) vào `apps/web/src/components/admin/sidebar-items.ts` (đã xác nhận file tồn tại; **không** nằm ở `components/hub-admin/`); `NavItem` hiện chỉ có `url` → cần `action`; **dev đọc `app-sidebar.tsx` xử lý thế nào** (chưa xác minh).
8. **(Cần S3c đã merge)** Banner khoá project (S3c) thêm nút **"Gửi kháng nghị"**: mở popup ở chế độ nháp (loại Câu hỏi, tiêu đề "Kháng nghị khoá project <slug>", đã gắn project).
9. Phản hồi của admin hiện nhãn **"Hub"**, **không** badge "admin" (mặc định #3, §14). Nội dung hiển thị như văn bản: `white-space: pre-wrap`, **không** `dangerouslySetInnerHTML`, không biến URL thành link, không Markdown.
10. Cờ ẩn FAB `NEXT_PUBLIC_FEEDBACK_ENABLED` (**đề xuất**, §12 L3) làm đường rollback.
11. Component: dùng `components/ui/*` + wrapper sẵn có; **cấm** nút/ô nhập/dialog tự viết; chỉ `lucide-react`; token màu, không literal màu (gate `hubadmin-no-literal-color` mở rộng cho `components/feedback/`); scrollbar dùng `apps/web/src/styles/scrollbar.css` cho vùng cuộn trong popup/danh sách; focus ring, aria theo checklist §9.3. i18n `feedback.*` (khoá mới vi/en; **không** dùng chữ "operator").

## Phạm vi KHÔNG LÀM
- Không trang góp ý toàn trang (§5.9-8). Không hộp thư admin (S4c). Không email/socket. Không đính kèm file. Không hiển thị lý do khoá.
- Không tự dựng toast/dialog riêng. Không đổi giao diện console ngoài FAB + mục sidebar + banner khoá.

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/web/src/app/(admin)/dashboard/layout.tsx`, `(admin)/(account)/layout.tsx`; thư mục `apps/web/src/lib/hub/` (có `me-store.ts`, `project-store.ts`, `query-provider.tsx`, `queries.ts`, `client.ts`, `list-url.ts`); `apps/web/src/components/admin/` (`app-sidebar.tsx`, `sidebar-items.ts`, `icon-button.tsx`, `state.tsx`, `skeletons.tsx`, `form-dialog.tsx`…); `apps/web/src/components/alerts/` (`alert-bell.tsx`…); thư mục `apps/web/src/app/(admin)/dashboard/ui-kit` tồn tại.
**Dev phải xác minh:** layout `/projects`; `app-sidebar.tsx` (mục có `action`); `apps/web/src/styles/scrollbar.css`; `apps/web/src/components/ui/sheet.tsx` có sẵn cho ngăn lịch sử; cấu hình jest chạy `.spec.ts` của web; Playwright (`@playwright/test` 1.63 là devDependency, **chưa có cấu hình/thư mục e2e**, CI chưa chắc có trình duyệt — spec §9.1).

## Tiêu chí xong (kiểm được)
- **BẮT BUỘC — test không remount popup khi đổi conversation** (Playwright, §9.2-1): mở popup; gắn `el.__probe = Symbol()` lên `[data-feedback-popup]`; `MutationObserver` trên `document.body` đếm `removedNodes`/`addedNodes` chứa `[data-feedback-popup]`; chuyển qua lại ≥5 hội thoại (bấm mục cột trái; "+" rồi quay lại); khẳng định (a) `__probe` còn nguyên và `document.querySelector('[data-feedback-popup]') === el`; (b) **0** lần gỡ/thêm; (c) `el.getAnimations({subtree:false}).length === 0` sau mỗi lần chuyển; (d) không có `[data-skeleton="popup"]` — chỉ `[data-skeleton="messages"]` khi chưa có cache; (e) `getBoundingClientRect()` popup đổi **±0px**; (f) `scrollTop` về đúng giá trị đã lưu. Nếu CI chưa chạy được Playwright: test vẫn phải **tồn tại, chạy được cục bộ, kết quả đính vào PR** — **không** được hoãn thành "để S8".
- Test logic thuần (jest): nháp theo hội thoại độc lập, chuyển hội thoại không xoá nháp, gửi xoá đúng nháp; `feedback-scroll` khôi phục; ánh xạ lỗi/`retryAfter` đếm ngược; tiêu đề mặc định → Gửi bị disable.
- **Luôn theo giao diện sáng/tối hệ thống (§9.1):** gate `hubadmin-no-literal-color` xanh cho thư mục mới; ảnh chụp popup ở `theme_mode ∈ {light, dark}` × mọi `theme_preset` (mới / hội thoại / rate-limit / chưa xác minh) — đính vào PR; hàm tính tương phản (văn bản ≥4,5:1, biểu tượng/viền ≥3:1) chạy trên ảnh; chọn `system` đổi theo hệ điều hành. Mức/trạng thái luôn kèm icon + chữ.
- Gate: `no-dangerous-html` = 0 ở thư mục mới; không import icon ngoài `lucide-react`; không `<button`/`<input` trần (grep gate §9.3).
- Test XSS (logic escape): tiêu đề/nội dung `<script>`, `"><img onerror=…>` hiển thị đúng văn bản.
- `dictionary.spec.ts` đủ khoá vi/en; viewport 360/768/1280 không cuộn ngang; Esc đóng + trả focus.
- `npm run verify:unit`, `verify:gates`, `biome lint` (apps/web), `tsc` xanh; `redis-budget.spec.ts` không đổi (S4b không đụng BE).

## Bất biến BB
- BB-1..BB-5 **không liên quan trực tiếp** (thuần web, dùng API S4a). Giữ: không `fetch` tới route admin từ bundle người thường; không logic quyền ở client thay server.
- Không gửi secret: cảnh báo cố định + che phía server (S4a).

## ADR
Đóng góp vào **0284** (quy tắc giao diện: token sáng/tối, popup không remount, bộ component) — S2 mở, S8 hoàn tất; S4b bổ sung đoạn popup. Kiểm số trên master.

## Rollback
`NEXT_PUBLIC_FEEDBACK_ENABLED=0` (đề xuất) ẩn FAB + mục sidebar; hoặc revert PR (BE S4a còn nguyên, vô hại).

## Câu hỏi §14 liên quan
- **#1** bong bóng là đường chính, sidebar chỉ mở popup (đã chốt); **#3** nhãn "Hub" (đã chốt); **#2** chuông (S5b).
- Chưa quyết: có trang `/projects` nào **không** nên hiện FAB (spec liệt "không hiện" ở đăng nhập/đăng ký/storefront/khu admin; còn lại hiện).

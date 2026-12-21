# S8 — Nghiệm thu giao diện sáng/tối × preset, chụp ảnh, sửa mock, cập nhật docs

**Mục tiêu:** Chứng minh bằng ảnh chụp và số đo rằng mọi màn/popup/banner mới đúng ở sáng và tối × mọi preset × mọi trạng thái (tương phản đạt ngưỡng, popup không nháy, bộ component đủ checklist), sửa các chỗ lệch còn lại, và cập nhật tài liệu để khớp thực tế.

- **Phụ thuộc:** tất cả story trước. **Cỡ:** M. **Rủi ro:** thấp (không đổi hành vi BE; có thể phát hiện nhiều lỗi nhỏ phải sửa — mỗi lỗi lớn mở story/PR riêng).
- Spec: §9.1–9.4, §11.5, §12 L7, §13 (0284), §14/§15 (sửa mock).

## Phạm vi LÀM
1. **Ma trận chụp (§9.1):** script Playwright (`@playwright/test` 1.63 là devDependency của `apps/web`, **chưa có cấu hình/thư mục e2e** — thêm `playwright.config.ts` riêng cho khu admin, không ép vào CI nếu CI chưa có trình duyệt) chụp `theme_mode ∈ {light, dark}` × `theme_preset ∈ {default + từng preset trong THEME_PRESET_OPTIONS (`apps/web/src/lib/preferences/theme.ts`; CSS ở `apps/web/src/styles/presets/{brutalist,soft-pop,tangerine}.css` — đã xác nhận 3 file)}` × màn: 8 trang admin (`/admin`, `accounts`, `projects`, `signals`, `feedback`, `notices`, `audit`, `alerts`) × 4 trạng thái (bình thường/đang tải/rỗng/lỗi), popup góp ý (mới/hội thoại/rate-limit/chưa xác minh), chuông "Từ Hub", banner 3 mức, banner khoá project, trang 403, trang đăng nhập có `account_locked`. Đặt cookie `theme_mode`/`theme_preset` (hoặc `preview_set_appearance` của T3 Code khi chụp tay). Lưu ảnh ở thư mục ảnh của story (không commit nếu nặng — đính vào PR).
2. **Tương phản tự động:** hàm thuần ~30 dòng + test jest tính WCAG từ `getComputedStyle` (màu chữ, nền hiệu dụng đi ngược cây tới nền không trong suốt): văn bản thường ≥ **4,5:1**, văn bản lớn/biểu tượng/viền thành phần ≥ **3:1** ở **cả hai chủ đề × mọi preset**; báo cáo phần tử < ngưỡng. (`axe-core` **không** có trong `package.json` — spec đã xem; dev xác minh lại.) Cần màu mới ⇒ **thêm token** đủ cặp sáng/tối và theo preset (`styles/*.css`, ghi chú tỉ lệ), không màu rời.
3. **Kiểm popup (§9.2):** chạy lại test không-remount (S4b) trên bản tích hợp; thêm ảnh "trước/sau khi chuyển" cả hai chủ đề: khác biệt ≤ 0 pixel ở thanh trên + cột trái (ngoài mục đang chọn).
4. **Checklist component (§9.3):** scrollbar (`styles/scrollbar.css`), button (loading, không đổi chiều rộng), icon (`lucide-react`, nét 1,75, cỡ 16/13/20), input/textarea/select (nhãn, đếm, `aria-invalid`), badge, dialog/alert-dialog, sheet, bảng (+thẻ mobile), tooltip (+nút disabled bọc `span`), skeleton, empty/error state, focus ring (kể cả `li` bấm được/hàng bảng), bàn phím, aria, chart, toast. Trang **kho component** tạm `/admin/_kit` **chỉ ở dev**, loại khỏi build production (lưu ý: `apps/web/src/app/(admin)/dashboard/ui-kit` đã tồn tại — **dev xác minh** có tái dùng được không trước khi tạo mới). Kiểm: `biome lint` sạch; test tự động duyệt file mới cấm import icon ngoài `lucide-react`, cấm `<button`/`<input` trần ngoài component nền.
5. **Header admin (§9.4):** ảnh header admin cạnh header console, 2 chủ đề × desktop/mobile: cùng chiều cao 48px, cùng nền/viền; đúng danh sách phần tử (bỏ `RealtimeBadge`, `AlertBell`, chuông "Từ Hub"; có badge `admin`, bánh răng đổi sáng/tối).
6. **Sửa mock** (mock tại `_bmad-output/planning-artifacts/admin-console/mocks/` — đã xác nhận tồn tại `admin.html`, `user.html`, `_src/{admin.js,user.js,core.js,core.css,build.js}`): nhãn "Hub" không badge `admin` ở `user.js` `convHTML`; đích project = owner; header dùng bánh răng `DisplaySettings` thay nút sun/moon rời; bỏ "so với tuần trước"; môi trường `test/live`; "Tin trùng nhau: n/m" thay "Độ giống nội dung"; bỏ trang góp ý toàn trang; số mock (GB, project vượt trần R-14) ghi chú "minh hoạ". (Sửa `_src` rồi build lại bằng `_src/build.js` — dev xác minh cách build.)
7. **Tài liệu:** cập nhật `docs/ARCHITECTURE.md` (khu admin, `admin_audit_log`, khoá, thông báo, tín hiệu — dev xác minh vị trí các mục), `docs/ERRORS.md` (đã thêm từng mã ở các story; rà đủ: `account_locked`, `project_locked`, `feedback_rate_limited`, `notice_rate_limited`, `admin_target_protected`, `operator_required`), thêm `docs/ADMIN-CONSOLE.md` ngắn **nếu cần**, cập nhật bảng tài liệu trong `CLAUDE.md` (**CLAUDE.md thuộc repo chính — chỉ sửa khi Admin cho phép**; ghi đề xuất trong PR). Hoàn tất **ADR 0284** (token sáng/tối, popup không remount, bộ component, header admin).
8. Rà gate: `hubadmin-no-literal-color`, `hubadmin-no-operator-word`, `no-dangerous-html`, `no-redis-in-admin`, `admin-cross-tenant`, `delivery-ignores-project-lock`, `project-lock-ingest-only`, `notice-email-outbox`, `adr-unique` đều bật và xanh ở CI (§11.6).
9. Chạy lại **toàn bộ** `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` và chụp tóm tắt cho PR (§11.7).

## Phạm vi KHÔNG LÀM
- Không thêm tính năng. Không đổi hành vi BE. Lỗi giao diện lớn tìm thấy → ghi và mở story/PR riêng, không dồn vào S8. Không chụp/đo p95 trên hạ tầng deployed (ADR-019). Không chạy lệnh lên Render/Vercel/Neon.
- Không thêm `axe-core` hay phụ thuộc lớn khi hàm 30 dòng đủ.

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `apps/web/src/lib/preferences/` (`preferences-config.ts`, `theme.ts`, `theme-utils.ts`…); `apps/web/src/styles/` (`alerts.css`, `scrollbar.css`, `skeleton.css`, `toggles.css`, `unroll.css`, `presets/{brutalist,soft-pop,tangerine}.css`); `apps/web/src/components/admin/` (wrapper); `apps/web/src/app/(admin)/dashboard/ui-kit/`; mocks (đường dẫn ở trên); `package.json` scripts `verify:*`; `apps/web/playwright.config.*` **không tồn tại**.
**Dev phải xác minh:** `THEME_PRESET_OPTIONS` giá trị thực; CI có trình duyệt Playwright; jest config chạy `.spec.ts` của web; cách `ThemeBootScript` đọc cookie; `docs/ARCHITECTURE.md` cấu trúc mục; cách build mock.

## Tiêu chí xong (kiểm được)
- Bộ ảnh đủ ma trận (đếm ảnh = |chủ đề| × |preset| × |màn/trạng thái|, liệt kê thiếu = 0), đính vào PR; báo cáo tương phản: 0 phần tử văn bản < 4,5:1 và 0 biểu tượng/viền thành phần < 3:1 (hoặc từng ngoại lệ có giải thích và token sửa).
- Test không-remount (S4b) xanh trên bản tích hợp; ảnh trước/sau khác biệt ≤ 0 pixel ở vùng nêu.
- Checklist §9.3 từng dòng có bằng chứng (ảnh/mã) trong PR; trang `/admin/_kit` có trong dev, **không** có trong `next build` production (kiểm bằng danh sách route build).
- `biome lint` sạch; test cấm icon ngoài `lucide-react`/`<button`/`<input` trần xanh; không literal màu trong thư mục khu admin (gate xanh).
- Header admin: ảnh 2 chủ đề × desktop/mobile đạt (48px, đúng phần tử); viewport 360/768/1280 không cuộn ngang ở mọi trang admin.
- Mock đã sửa đúng 7 mục ở bước 6; docs đã cập nhật; ADR 0284 đã ghi; `adr-unique` xanh.
- Toàn bộ `verify:unit/db/gates` + `tsc` + `biome lint` xanh; `redis-budget.spec.ts` không đổi.
- Reviewer (người) mở ảnh sáng và tối cạnh nhau: không có ảnh "quá tối/quá nhạt" (§9.1).

## Bất biến BB
- Không đổi BB-1..BB-5 (story không chạm ingest/DB/Redis). Chỉ kiểm chéo rằng các gate BB (`bb5` với model mới) vẫn xanh.

## ADR
Hoàn tất **0284**. Kiểm số trên master (gate `adr-unique`).

## Rollback
Revert PR (chủ yếu docs/test/mock). Token màu thêm mới: nếu gây vỡ preset, revert riêng token.

## Câu hỏi §14 liên quan
- **#13** nút sáng/tối riêng ở header (mặc định bánh răng thật); **#3** nhãn "Hub" (mock sửa). Chưa quyết: có đưa Playwright vào CI hay chỉ chạy cục bộ + đính ảnh vào PR (spec §9.1 "không ép vào CI nếu CI chưa có trình duyệt") — Admin chọn.

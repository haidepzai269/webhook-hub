# ADR-273 — Checkbox + switch kiểu mới, sửa bug tick (data-checked sai với Radix) (2026-12-17)

**Vấn đề:** Checkbox/Radio/Field dùng biến thể `data-checked:` (thuộc tính của Base UI) trong khi Radix chỉ phát `data-state="checked|unchecked|indeterminate"` — nên nền/viền `primary` không bao giờ áp dụng, ô tick chỉ còn viền trắng. Admin còn muốn đổi giao diện checkbox + switch sang kiểu mới.

**Chọn:** Giữ Radix (hành vi/ARIA/API không đổi), đưa giao diện vào `apps/web/src/styles/toggles.css` đọc `data-state` và biến theme: checkbox = khối chéo trượt tô đầy ô, không dấu tick (indeterminate = khối dừng giữa chừng); switch = path vẽ lại, thêm prop `size` sm|md. Sửa luôn `data-checked` ở radio-group và field.

**Đánh đổi:** Switch có margin bù 0.66em (box-shadow tràn) nên chiếm chỗ hơn bản cũ (chỉnh `pl-14` ở trang Cài đặt); hai cỡ cố định bằng font-size; checkbox thô ở `apps/(shop)` (Bootstrap) không đổi.

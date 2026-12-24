# ADR-296 — Trang giới thiệu công khai /about dùng GSAP (2026-12-24)

**Vấn đề:** `/about` cần minh hoạ đường đi của webhook (gói tin chạy qua các trạm, tiến độ gắn với cuộn trang); CSS thuần khó điều phối chuỗi và không dọn theo vòng đời React.

**Chọn:** `gsap` + `@gsap/react` trong `apps/web`, chỉ import ở `app/(admin)/about/_components` (không vào bundle trang khác); `useGSAP` có scope, `gsap.matchMedia` cho giảm chuyển động, chỉ transform/opacity; HTML hiện đủ khi không có JS. Trang không cookie `theme_mode` thì theo hệ thống (không ghi cookie, rời trang thì trả DOM và store về mặc định qua `previewThemeMode`).

**Đánh đổi:** thêm một dependency (giấy phép "standard no charge" của GSAP, không phải MIT); riêng `/about` mặc định theo hệ thống còn console vẫn mặc định sáng.

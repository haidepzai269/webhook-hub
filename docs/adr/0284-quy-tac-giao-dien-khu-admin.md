# ADR-284 — Quy tắc giao diện khu admin (phần 1, hoàn tất ở S8) (2026-12-23)

**Vấn đề:** khu admin là giao diện mới; dễ lệch console (header khác, màu cứng chỉ đúng một chủ đề, link tới trang chưa có).

**Chọn:** header dùng chung `TopHeader` với dashboard, bỏ badge thời gian thực/chuông/banner/menu dự án, giữ bánh răng sáng/tối/theo hệ thống; chỉ token màu (gate `hubadmin-no-literal-color`); sidebar chỉ hiện mục của trang đã làm; nội dung căn giữa, bề rộng tối đa; khu admin không nối socket của dự án (tránh ghi `project.view` oan).

**Đánh đổi:** không có cảnh báo realtime trong khu admin (tới S7 xem ở `/alerts`); ma trận ảnh chụp và đo tương phản mọi preset để S8.

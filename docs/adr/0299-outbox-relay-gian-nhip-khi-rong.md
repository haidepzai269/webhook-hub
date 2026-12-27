# ADR-299 — Outbox relay giãn nhịp khi rỗng (2026-12-27)

**Vấn đề:** Bản deploy tốn băng thông vì outbox relay poll Neon ~2 lần/giây kể cả khi outbox rỗng (mỗi lượt một transaction + `DEALLOCATE`), đo được ~2,65 GB trong 405 giờ.

**Chọn:** Lượt rỗng thì gấp đôi khoảng chờ (500 → 1000 → 2000 → 4000) tới trần `OUTBOX_IDLE_MAX_MS` (mặc định 5000, kẹp 500–10000; 500 = như cũ). Có dòng → về 500ms; lô đầy → chạy ngay; jitter ±100ms và đúng-một-timer giữ nguyên; lỗi / chưa có channel giữ 500ms (hồi phục nhanh, heartbeat không cũ thêm). Transaction, `SKIP LOCKED`, publisher confirm không đổi. Phần chờ cố ý (trần − 500) được trừ ra khi so `slow.relay_lag` và `growth.backlog`; gauge `hub_outbox_lag_seconds` trừ đúng phần relay vừa ngủ; `outbox_lag`/`total_ms` trong log giữ số thật. Docker Compose local đặt 500 (nơi đo số liệu). Số 0276–0298 đã có ở nhánh khác nên lấy 0299.

**Đánh đổi:** Sự kiện đầu tiên sau lúc im chờ thêm tới ~5s mới được publish. Ngưỡng `slow.relay_lag` thực tế thành 3000 + 4500ms, nên relay chậm 3–7,5s lúc đang bận không còn bị gắn nhãn. Đã loại: `LISTEN/NOTIFY` (Neon pooled không giữ được phiên) và gọi đánh thức relay qua Redis (tốn ngân sách R1).

# ADR-299 — Outbox relay giãn nhịp khi rỗng (2026-12-27)

**Vấn đề:** Bản deploy tốn băng thông vì outbox relay poll Neon ~2 lần/giây kể cả khi outbox rỗng (mỗi lượt một transaction + `DEALLOCATE`), đo được ~2,65 GB trong 405 giờ.

**Chọn:** Lượt rỗng thì gấp đôi khoảng chờ (500 → 1000 → 2000 → 4000) tới trần `OUTBOX_IDLE_MAX_MS` (mặc định 5000, kẹp 500–10000; 500 = như cũ). Có dòng → về 500ms; lô đầy → chạy ngay; jitter ±100ms và đúng-một-timer giữ nguyên; lỗi / chưa có channel giữ 500ms (hồi phục nhanh, heartbeat không cũ thêm). Transaction, `SKIP LOCKED`, publisher confirm không đổi. Mỗi message mang header `x-outbox-idle-ms` = đúng phần lượt đó vừa ngủ quá 500ms; consumer chỉ trừ phần này khi SO NGƯỠNG `slow.relay_lag` và `growth.backlog` (lượt không ngủ thêm thì ngưỡng y như trước). Gauge `hub_outbox_lag_seconds` trừ cùng phần đó; `outbox_lag`/`total_ms` trong log giữ số thật. Docker Compose local đặt 500 (nơi đo số liệu). Số 0276–0298 đã có ở nhánh khác nên lấy 0299.

**Đánh đổi:** Với lưu lượng thưa gần như sự kiện nào cũng tới sau một quãng rỗng nên chờ thêm trước khi publish (trung bình ~2,5s, tối đa ~5s; 10s nếu đặt trần tối đa). e2e và chaos chỉ chạy nhịp 500ms vì compose ghi cứng `OUTBOX_IDLE_MAX_MS=500`: đường giãn nhịp chỉ có test đơn vị phủ. Đã loại: `LISTEN/NOTIFY` (Neon pooled không giữ được phiên) và đánh thức relay qua Redis (tốn ngân sách R1).

---
id: hub-worker
name: hub-worker (delivery, outbox, cleanup)
paths:
  - "apps/hub-worker/src/**"
exclude:
  - "**/*.spec.ts"
---
Soi: outbox relay phải an toàn nhiều instance (`FOR UPDATE SKIP LOCKED`); consumer idempotent (xử lý lặp không sai); ack/nack đúng lúc (không ack trước khi ghi PG xong); retry/backoff/DLQ không tạo vòng lặp vô hạn; cleanup dùng Redis lock; graceful shutdown trong 25s; `metrics.tick` đếm trong bộ nhớ, không chạm Redis mỗi tick; delivery ký Standard Webhooks; mọi truy vấn qua `TenantScopedRepository`; đường hoãn/throttle ≤ 1 lệnh Redis.

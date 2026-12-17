---
id: messaging
name: libs/messaging (RabbitMQ)
paths:
  - "libs/messaging/**"
exclude:
  - "**/dist/**"
  - "**/*.spec.ts"
---
Topology (exchange/queue/binding/TTL/DLX) chỉ được khai báo MỘT chỗ: topology.ts. Báo lỗi nếu nơi khác `assertQueue/assertExchange`. Đổi tham số queue đã tồn tại (vd `x-message-ttl`) cần kế hoạch xoá queue (PRECONDITION_FAILED). Một AMQP connection/tiến trình, nhiều channel; publisher confirms khi publish từ outbox; xử lý reconnect không mất/ trùng không kiểm soát.

---
id: tests
name: Test
paths:
  - "**/*.spec.ts"
  - "**/test/**"
---
Soi test thật sự chứng minh hành vi: không `.only`/`.skip` bỏ quên, không assert rỗng, không mock che mất đúng thứ cần kiểm (vd mock luôn verify chữ ký). Test thực thi luồng ingest (gọi ingest/handler, DB, Redis) phải kiểm thứ tự COMMIT trước ACK/Redis; test chỉ kiểm trích xuất/tính khoá chống trùng (vd libs/providers/test/generic-idempotency.spec.ts) không cần kiểm thứ tự này. Không nhận xét phong cách đặt tên.

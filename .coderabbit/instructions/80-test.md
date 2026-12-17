---
id: tests
name: Test
paths:
  - "**/*.spec.ts"
  - "**/test/**"
---
Soi test thật sự chứng minh hành vi: không `.only`/`.skip` bỏ quên, không assert rỗng, không mock che mất đúng thứ cần kiểm (vd mock luôn verify chữ ký). Test idempotency/ingest phải kiểm thứ tự COMMIT trước ACK/Redis. Không nhận xét phong cách đặt tên.

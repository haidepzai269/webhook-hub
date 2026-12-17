---
id: bat-bien-chung
name: Bất biến và quy tắc lõi
---
Dự án "Webhook Hub" (đồ án): ưu tiên review logic lõi, backend, kiến trúc, hiểu bản chất webhook. Không nhận xét thẩm mỹ/giao diện. Trả lời tiếng Việt, ngắn, chỉ nêu lỗi thật.

NĂM BẤT BIẾN — vi phạm là bug kiến trúc, báo mức cao:
- BB-1: Hub không biết "đơn hàng". Không `orderCode`, regex `DH\d+`, bảng `orders` trong `apps/hub-*`. Nghiệp vụ thuộc `apps/shop`.
- BB-2: PostgreSQL là trọng tài duy nhất của idempotency. Redis chỉ là đường tắt, được phép sai (mất Redis = chậm, không sai).
- BB-3: Không bao giờ trả 2xx cho provider trước khi `COMMIT` thành công.
- BB-4: `hub-api` và `hub-worker` là hai tiến trình tách rời; không gộp logic worker vào api hoặc ngược lại.
- BB-5: Mọi bảng nghiệp vụ có `tenant_id`; mọi truy vấn đi qua `TenantScopedRepository`. Không query DB trực tiếp (kể cả "để debug").

QUY TẮC / CẠM BẪY cần soi:
- Thứ tự ingest cố định (docs/ARCHITECTURE.md §3.1): Redis `SET NX` phải SAU `COMMIT`. Đừng đề xuất đổi thứ tự để "tối ưu".
- So chữ ký/khoá chỉ bằng `crypto.timingSafeEqual`. TUYỆT ĐỐI KHÔNG khuyên dùng `===`, `!==`, `Buffer.equals` hay `.equals` cho chữ ký/khoá/secret; nếu thấy các phép so đó trên giá trị bí mật thì báo lỗi. Chỉ GitHub (`@octokit/webhooks-methods`) và Stripe (`constructEvent`) được giao cho SDK (ADR-174); SDK khác phải tự so.
- HMAC tính trên `body_raw` (bytes), không trên JSON đã parse. `NestFactory.create(..., { rawBody: true })` không được thiếu.
- Khoá chống trùng không bao giờ ngẫu nhiên (không `randomUUID`/`Date.now`); thiếu id provider thì `bodyHashKey(rawBody)`.
- Topology RabbitMQ chỉ khai báo ở `libs/messaging` (topology.ts). Khai báo queue/exchange rải rác = lỗi. Đổi `x-message-ttl` của queue đã tồn tại gây PRECONDITION_FAILED.
- Thêm provider = một class `ProviderAdapter` + đăng ký registry. Cấm `if (provider === 'x')`/switch theo tên provider trong ingest/worker/DB.
- Adapter ra kiểu chuẩn theo docs/EVENT-CATALOG.md; `payment.*`/`repo.*` sai khuôn là lỗi normalize vĩnh viễn, không hạ cấp âm thầm. Đổi trường = sửa catalog + test.
- Ngân sách Redis: ≤ 4 lệnh cố định/sự kiện (ingest+normalize) + ≤ 2 lệnh/delivery; đường hoãn/throttle ≤ 1 lệnh. Thêm lệnh Redis vào đường nóng là vi phạm (test apps/hub-api/test/redis-budget.spec.ts).
- Ràng buộc deploy: `SHUTDOWN_TIMEOUT_MS=25000`, nghe biến `PORT`, một AMQP connection/tiến trình (nhiều channel), `DATABASE_URL` (pooled) + `DIRECT_URL` (migrate).
- ADR: mỗi quyết định = một file riêng `docs/adr/NNNN-<slug>.md`; KHÔNG sửa `docs/adr/README.md` (đóng băng ở ADR-266).
- `apps/shop/src` trần cứng ~600 dòng; vượt là lạc đề.

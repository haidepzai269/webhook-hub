# WEBHOOK HUB — Tài liệu kiến trúc (bản chốt)

> **Trạng thái:** CHỐT · **Ngày chốt:** 2026-09-17 · **Ngày 1 bắt đầu:** 2026-09-18
> Tài liệu này là **nguồn sự thật** về kiến trúc. File ý tưởng gốc `webhook-hub-y-tuong.md`
> chỉ còn giá trị tham khảo — chỗ nào mâu thuẫn, **file này thắng**.
>
> Liên quan: [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) · [`docs/adr/README.md`](adr/README.md) · [`docs/ROADMAP-14D.md`](ROADMAP-14D.md) · [`CLAUDE.md`](../CLAUDE.md)
>
> **Triển khai:** Render (hub-api, hub-worker) · Vercel (web, shop) · Neon · Upstash · CloudAMQP — **tất cả region Singapore**. Chi tiết và ràng buộc free tier ở `DEPLOYMENT.md`.

---

## 0. Bốn bất biến (không được vi phạm)

Mọi quyết định code phải thoả cả bốn. Phá một trong bốn = bug kiến trúc, không phải đánh đổi.

| # | Bất biến | Lý do tồn tại |
|---|---|---|
| **BB-1** | **Hub không biết "đơn hàng" là gì.** Không có `orderCode`, regex `DH\d+`, hay bảng `orders` trong `apps/hub-*`. | Hub là hạ tầng generic. Nhét nghiệp vụ vào lõi là phá luận điểm Open/Closed của cả đề tài. |
| **BB-2** | **PostgreSQL là trọng tài duy nhất của idempotency.** Redis chỉ là đường tắt và **được phép sai**. | Redis mất dữ liệu → hệ thống chậm đi, **không sai**. |
| **BB-3** | **Không bao giờ trả 2xx cho provider trước khi `COMMIT` thành công.** | ACK sớm = mất sự kiện vĩnh viễn, vì provider sẽ không retry nữa. |
| **BB-4** | **`hub-api` và `hub-worker` là hai tiến trình tách rời ngay từ Ngày 1.** | Khả năng mở rộng là *hình dạng* hệ thống, không phải tính năng cắm thêm ở tuần 2. |
| **BB-5** | **Mọi bảng nghiệp vụ mang `tenant_id`, mọi truy vấn đi qua guard scope.** Không truy vấn trực tiếp không scope. | Multi-tenancy là thứ thêm được trong 30 phút ở Ngày 1 và tốn nửa ngày ở Ngày 10. Xem ADR-015. |

---

## 1. Bài toán

Mỗi nền tảng gửi webhook theo định dạng riêng, xác thực riêng, cơ chế retry riêng. Tích hợp trực tiếp từng cái → code lặp, mất sự kiện khi đích sập, xử lý trùng, không có nơi tra cứu và phát lại.

**Webhook Hub** = trạm trung chuyển: **nhận** từ nhiều nguồn → **chuẩn hoá** về một schema chung → **phân phối** đến nhiều đích một cách **tin cậy** (không mất, không trùng, tự phục hồi, quan sát được).

**Triết lý:** *bề ngoài nhỏ gọn, bên trong chặt chẽ.* Toàn bộ giá trị nằm ở backend.

---

## 2. Ranh giới hệ thống (quyết định quan trọng nhất)

Hai domain tách bạch, giao tiếp **chỉ** qua outbound webhook có ký HMAC.

```
+-- DOMAIN A: HUB — hạ tầng generic ----------------------------+
|                                                               |
|   edge (nginx) cửa vào, KHÔNG trạng thái nghiệp vụ  ADR-175   |
|                cầu chì IP /hooks /v1/p · trần body · timeout  |
|                · ghi đè X-Forwarded-For bằng IP thật          |
|        |  (EDGE_NGINX=1; tắt = hub-api nhận thẳng như cũ)     |
|        v                                                      |
|   hub-api      Ingest + REST + Socket.IO        scale ngang V |
|   hub-worker   normalize+route | deliver        scale ngang V |
|                + outbox relay (SKIP LOCKED)                   |
|                + cleanup (Redis lock)           <- ADR-020    |
|                                                               |
|   DB schema: `hub`                                            |
|   Không biết: đơn hàng, tiền, khách hàng, nghiệp vụ           |
+---------------------------------------------------------------+
                      |
                      |  POST + webhook-signature (Standard Webhooks)
                      |  <- ranh giới thật, KHÔNG chia sẻ DB
                      v
+-- DOMAIN B: SHOP — nghiệp vụ, là KHÁCH HÀNG của Hub ----------+
|                                                               |
|   shop-api       orders · khớp mã đơn · đối soát PayOS        |
|   DB schema: `shop`   <- Hub KHÔNG BAO GIỜ chạm vào           |
|   Trần cứng: ~600 dòng `apps/shop/src` (ADR-141, ADR-156)     |
+---------------------------------------------------------------+

   web (Next.js) --> hub-api   (dashboard quản trị)
                 --> shop-api  (storefront 3 trang)
```

**Cửa vào khi deploy (EG1, ADR-175/176):**

```
Provider ──► proxy Render ──► [ container hub-all — supervisor docker/hub-all.js (PID 1) ]
                                 edge   nginx :$PORT   cầu chì IP, giới hạn kết nối, timeout, cắt body, đệm body
                                   │    127.0.0.1:4000 — X-Forwarded-For/X-Real-IP GHI ĐÈ bằng IP nginx đã đếm
                                   ▼
                                 api    hub-api (HOST=127.0.0.1, trust proxy 1) ─► ingest §3.1
                                 worker hub-worker
```

- **Ba tiến trình, một container** — nginx là con thứ ba; hub-api và hub-worker vẫn là hai tiến trình (BB-4). Local:
  service `edge` của compose, cùng file `docker/nginx/nginx.conf.template`, cổng hub-api vẫn mở cho k6.
- **nginx chỉ làm việc rẻ, không cần ngữ cảnh** (đếm theo IP, trần body, timeout, lọc thô `sourceKey`); việc cần ngữ cảnh
  (404 hay 401, tenant nào) ở hub-api. nginx **không bao giờ** trả 2xx thay hub-api (BB-3), không sửa body (HMAC trên
  bytes gốc), không tham gia chống trùng (BB-2).
- **Cầu chì IP chỉ ở `/hooks/*` và `/v1/p/*`** (không `/api/*`, `/auth/*`, `/socket.io/*`, `/health`); công tắc
  `EDGE_IP_FUSE` **mặc định tắt** tới khi đo xong IP thật trên Render (ADR-176, `DEPLOYMENT.md` §3.6).
- **Tắt máy:** nginx nhận `SIGQUIT` (trả nốt request đang proxy), hub-api nhận `SIGTERM` khi nginx đã thoát — trong ngân
  sách 25 s.

### Tại sao tách (ADR-001)

Bản ý tưởng gốc để `Order Matcher` làm worker **bên trong hub** và `orders` nằm chung schema — hub vừa ghi thẳng vào `orders`, vừa gửi webhook cho Shop để Shop cũng ghi vào `orders`. **Hai writer, một bảng, không ranh giới.**

Tách ra mua được ba thứ:

1. **Giữ BB-1** — hub thật sự generic, trả lời được câu hỏi *"thêm GitHub thì Order Matcher làm gì?"*
2. **Shop trở thành bằng chứng sống** rằng hub là nhà cung cấp webhook thật (có ký, chống replay, idempotency phía nhận) — không phải đồ trang trí.
3. **Đối soát PayOS về đúng chỗ** — câu hỏi *"đơn này trả tiền chưa?"* là câu hỏi của Shop, không phải của Hub.

**Giá phải trả:** ~600 dòng (`apps/shop/src`, gate `shop-size`; ban đầu ~300, nới ở ADR-141 link PayOS thật và ADR-156 trang Cài đặt kết nối). Chấp nhận.

### Chống phình Shop (trần cứng)

`apps/shop` **chỉ được có**:

- `GET  /products` — mảng 4 sản phẩm hardcode trong file (2.000đ – 10.000đ)
- `POST /orders` — tạo đơn, gọi PayOS tạo link thanh toán, trả QR
- `POST /hub-webhook` — verify chữ ký hub → chống replay theo timestamp → khớp `DH\d+` → so tiền → đổi trạng thái
- `cron 5 phút` — đơn `PENDING` quá 10 phút thì hỏi lại PayOS

**KHÔNG có:** giỏ hàng · đăng nhập · kho · khuyến mãi · trang admin · tìm kiếm.

> Vượt ~600 dòng (`apps/shop/src`, ADR-141/156) = đang lạc đề. Dừng lại.

---

## 3. Luồng xử lý — 2 hop, không phải 3

```
   INGEST (hub-api)              hub-worker              hub-worker
+-------------------+  outbox  +------------------+    +---------------+
| verify            | -------> | q.normalize      | -> | q.delivery    | --> đích
| persist raw       |  relay   |   normalize      |    | render + send |
| persist outbox    |          |   + route        |    | retry / DLQ   |
| ACK 200           |          |   (cùng 1 hop)   |    | circuit brkr  |
+-------------------+          +------------------+    +---------------+
```

**Tại sao gộp normalize + route (ADR-002):** route chỉ là hàm thuần trên `(event, subscriptions)`. Tách thành hop riêng chỉ thêm một chỗ nữa phải lo idempotency / ack / DLQ — không thêm khả năng scale nào. Vẫn còn **2 hop** để chứng minh luận điểm "tách nhận khỏi xử lý".

### 3.1. Ingest — thứ tự BẮT BUỘC (đã sửa lỗi nghiêm trọng của bản gốc)

> ⚠️ **Bản ý tưởng gốc (mục 6.2) làm MẤT sự kiện.** Nó `SET NX` vào Redis **trước** transaction. Postgres chết giữa chừng → Redis key vẫn còn → provider retry → hub trả "200 duplicate" → sự kiện biến mất vĩnh viễn và provider tưởng đã giao thành công.

```
0'. Header lưới hứng (LH3, ADR-217 — chỉ khi đặt CATCHNET_FORWARD_SECRET; thuần CPU, 0 Redis, 0 DB): request có
    `x-catchnet-signature` = HMAC(id.received_at.client_ip.mode.METHOD.path_and_query) đúng (timingSafeEqual) và
    |now − received_at| ≤ CATCHNET_RETENTION_DAYS -> IP cho bước 0/2a/chấm điểm = `x-catchnet-client-ip` ĐÃ KÝ.
    Sai/thiếu/quá hạn -> bỏ qua cả bộ header, request như gọi thẳng (không 401). Kiểm ở gate (trước body parser).
0.  Hộp phạt theo IP (bộ nhớ, 0 Redis, 0 DB — §7.5, ADR-177): IP đang bị phạt vì dò sourceKey -> 429 -> DỪNG
    (trừ cặp (IP, sourceKey) đã verify đúng trong 24h gần nhất — IP chung của provider không cắt source đang chạy)
    Kiểm HAI chỗ, cùng một instance PenaltyBox (D3): gate TRƯỚC body parser (`penalty-gate.ts`, path tách bằng
    `hooksPathOf` = parseurl như router, khớp `/hooks/:provider/:sourceKey` không lọc provider -> checkIp + checkPair;
    chặn -> 429 + Connection: close, KHÔNG đọc body) rồi ingest kiểm lại sau body parser (gate lỗi -> cho qua,
    fail-open). Chấm điểm chỉ ở ingest.
1.  Giữ nguyên raw bytes (rawBody middleware) · chặn payload > 1MB -> 413 -> DỪNG
1b. Nạp adapter `ProviderRegistry.get(provider)` — provider không có adapter -> 400 -> DỪNG (trước khi chạm Postgres)
2.  Nạp source + secrets (Postgres, escape hatch duy nhất không scope tenant) + nấc dung lượng của project
    (LEFT JOIN project_usage trong CÙNG câu nạp source — +0 lượt DB, QT3/ADR-182)
       không tìm thấy -> 404 (+1 điểm phạt cho IP) -> DỪNG · tắt / đã lưu trữ -> 404 (không tính điểm) -> DỪNG
2q. Khoá dung lượng (QT3, ADR-182/189): isWriteBlocked(level, keepLonger, STORAGE_LOCK_ENABLED) -> 507
    project_storage_full -> DỪNG (0 HMAC, 0 Redis). LOCKED (≥100%) chặn source thường, source "Giữ lâu" nhận tới
    HARD_LOCKED (≥110%). Đọc nấc lỗi -> fail-open. Cờ tắt (mặc định production) -> chỉ đếm "lẽ ra chặn".
    Publish /v1/p: ApiKeyGuard -> nạp source api (JOIN nấc) -> 2q -> rate limit -> persist (cùng hàm quyết định).
2a. Hộp phạt theo cặp (IP, sourceKey): cặp đang bị phạt vì ký sai liên tục -> 429 -> DỪNG (0 HMAC, 0 Redis)
2b. (LH3) Chữ ký body của lưới `x-catchnet-body-signature` = HMAC(id.hex(sha256(rawBody))) khớp -> received_at của
    Worker = "bây giờ" khi verify (`ctx.verifyAt`: Stripe `constructEvent(receivedAt)`, Standard Webhooks `nowSec`,
    signed-template) và = raw_events.received_at. Lệch -> ingest coi như gọi thẳng (IP kết nối, Date.now(), không via) —
    cổng phạt (trước body) chỉ KIỂM theo IP đã ký. Hạn: quá khứ ≤ CATCHNET_RETENTION_DAYS, tương lai ≤ 5 phút.
    raw_events.headers bỏ x-catchnet-* (trừ id). nginx EG1 không đọc header lưới; lưới bật -> tắt cầu chì/limit_conn
    theo IP của nginx cho /hooks/* (DEPLOYMENT §3.6).
    raw_events.via = catchnet-forward | catchnet-replay (NULL = gọi thẳng). URL công khai của request (`ctx.publicUrl`)
    theo đường vào: qua lưới -> HUB_INGEST_PUBLIC_URL, gọi thẳng -> HUB_PUBLIC_URL (H4).
3.  Giải mã secrets · adapter.verify(rawBytes, headers, secrets[])
       sai chữ ký -> lưu MẪU raw_events(status=REJECTED, ≤4KB, ≤20/phút/source) (+1 điểm phạt cho cặp) -> 401 -> DỪNG
    Header nhạy cảm che trước khi lưu (ADR-051); signature_header = adapter.extractSignature(req) (S3-1)
3c. Rate limit theo source (cửa sổ CỐ ĐỊNH 60s, 1 lệnh EVAL INCR+EXPIRE, trần INGEST_RATE_LIMIT_PER_MIN;
    Redis chết -> fail-OPEN + log cảnh báo) -> vượt trần: 429 -> DỪNG
    SAU verify (EG3, ADR-178): request sai chữ ký KHÔNG tiêu hạn mức của source — kẻ biết một sourceKey thật không
    khoá được webhook thật của nạn nhân. Cái giá: thêm một HMAC cho request sai chữ ký (body ≤ 1MB).
4.  key = adapter.extractIdempotencyKey(req)
5.  GET idem:{sourceId}:{key}          <- đường tắt, chỉ ĐỌC
       hit -> trả ACK duplicate -> DỪNG (không chạm DB)
6.  BEGIN
      INSERT raw_events (...)          <- UNIQUE(source_id, idempotency_key)
         unique violation -> ROLLBACK -> TRÙNG THẬT -> trả ACK duplicate
      INSERT outbox (topic='event.received', payload={rawEventId, correlationId})
    COMMIT                              <- BB-3: chỉ SAU dòng này mới được ACK
7.  SET idem:{sourceId}:{key} NX EX 86400    <- SAU COMMIT. Lỗi ở đây: mặc kệ.
8.  adapter.buildAck() -> trả đúng định dạng provider mong đợi
```

**Nguyên tắc:** ingest **không gọi bất kỳ dịch vụ ngoài nào**. Chỉ verify → lưu → trả lời. Mục tiêu p95 < 100ms.

**Header lưới hứng không đổi thứ tự trên** (LH3, ADR-217): bước 0' và 2b chỉ thay *IP* và *"bây giờ"* mà các bước sẵn có dùng; COMMIT (6) rồi mới SET NX (7) giữ nguyên, idempotency giữ nguyên (request phát lại cùng bytes + cùng id provider → UNIQUE nuốt thành `duplicate`).

**`x-hub-outcome` trên mọi phản hồi `/hooks/*`** (H1, ADR-221): `accepted` · `duplicate` · `handshake` · `rejected` (request sai: chữ ký — kể cả `rejectStatus: 503` —, 404, 400, 405, 413, 414, 422) · `refused` (chính sách: 429 cổng phạt / rate limit, 507, cờ unverified tắt) · `unavailable` (lỗi tạm thời 5xx — BB-3). Lưới hứng chỉ coi là "hub vắng" khi timeout / lỗi mạng / 5xx không có outcome hoặc `unavailable`; 408/429 luôn retry (H2). Controller đặt theo trace của ingest; cổng phạt đặt `refused`; lưới đỡ ở gốc app (cài trước guard `/hooks`, cổng phạt, body parser) gắn theo status cho nhánh còn lại (4xx `rejected`, 5xx `unavailable`).

Rollback vì lý do khác (không phải unique) → trả **5xx** để provider retry. (Không cần `DEL idem`: `SET NX` chỉ chạy SAU `COMMIT`, nên rollback thì khoá Redis chưa từng được ghi.)

**Khoá chống trùng dự phòng** (thiếu id của provider) = `sha256(rawBody)` 32 hex — **không bao giờ ngẫu nhiên** (S3-1, ADR-058).

### 3.2. Normalize + Route

1. Nhận `{rawEventId, correlationId}` từ `q.normalize`.
2. Kiểm `processed_messages(consumer='normalize', message_id=rawEventId)` → đã xử lý thì `ack`, bỏ qua.
3. Đọc `raw_events` qua `TenantScopedRepository` · `adapter.normalize(rawEvent)` → 1..n `NormalizedEvent` theo **catalog kiểu chuẩn** (`docs/EVENT-CATALOG.md`, ADR-053/059).
4. Kiểu thuộc không gian dành riêng (`payment.*`, `repo.*`) mà `data` sai khuôn → **lỗi vĩnh viễn**, không ghi gì (metric `hub_normalize_schema_errors_total`).
5. **Một transaction:** INSERT `events` · tìm `subscriptions` khớp `event.type` (khớp chính xác hoặc mẫu `payment.*`/`*`, S3-3 — truy vấn Postgres, không cache) · INSERT `deliveries` · INSERT `outbox(topic='delivery.requested')` cho từng delivery · INSERT `processed_messages`. Rồi `ack`.
6. **Không publish thẳng** lên `x.hub.delivery`: relay đọc outbox `delivery.requested` và publish (S1-2, ADR-043). Một PUBLISH Redis `hub:realtime:events` sau COMMIT (best-effort).
7. Lỗi **tạm** (Prisma P1001/P1002/P1008/P1017/P2024/P2028/P2034, Postgres cắt kết nối 57P0x/lớp 08 (BP5), lỗi mạng) → `q.normalize.retry.30s`, tối đa 5 lần — khi bộ điều khiển áp lực ngược đã biết DB ốm (factor > 0, §5.4e) thì hoãn **không đốt lượt** tối đa 60 phút (`x-normalize-deferred-since`, BP5 ADR-200); lỗi **vĩnh viễn** hoặc hết lượt → `nack(requeue=false)` → `q.normalize.dlq` (ADR-044). Phát lại dựa trên Postgres: `GET /api/v1/raw-events/orphans` + `POST /raw-events/renormalize`.

### 3.3. Deliver

0. Message chỉ mang tham chiếu (ADR-042) + **gợi ý** `destinationId`/`rateLimitRps` (BP2, ADR-196). Có gợi ý → **gate trước khi nạp** (bước 1 chạy trước): OPEN / HALF_OPEN không giành probe → hoãn, vượt throttle → `retry.10s`, cả hai **0 truy vấn đọc**; sau khi nạp, gợi ý lệch row thì gate lại với giá trị thật. Nạp delivery + event + subscription + destination bằng **một** truy vấn đã scope tenant, giải mã cấu hình đích lúc gửi. Giành **lease** `claimForSend` (ADR-043).
1. Kiểm **circuit breaker** — **gate**: LUÔN một `EVAL` (`LUA_GATE`: circuit + throttle khi có `rate_limit_rps` + PTTL của `:open`; BP2 §6, ADR-196, thay `MGET`/ADR-064). `OPEN` → hoãn **tới hết OPEN** theo PTTL thật của `:open` (`q.delivery.retry.1m` hoặc `retry.5m`, BP3 ADR-197); `HALF_OPEN` mà không giành được probe → `q.delivery.retry.1m`; không tăng `attemptCount`, có trần **thời gian** `CIRCUIT_MAX_DEFER_MS` (mặc định 30 phút, header `x-circuit-deferred-since`; ADR-048/054, BP2 ADR-196); `next_attempt_at` ghi thưa ≤ 1 lần/2 phút (sweeper vẫn dựa vào nó).
2. Áp **outbound throttle** (cửa sổ cố định 1 giây, khi circuit CLOSED và có trần: `rate_limit_rps > 0` hoặc đích đang **slow-start** sau hồi phục — trần = min(rps, ramp), BP4 ADR-198; bộ đếm đã tăng trong lệnh ở bước 1). Vượt → `q.delivery.retry.10s`, `ack`, không ghi DB. *(§5.4b)*
3. Render template → gọi HTTP, timeout tổng mặc định 5s (`AbortSignal.timeout`), cấu hình `DELIVERY_TIMEOUT_MS` kẹp 1–10s (ADR-078), đọc phản hồi ≤ 64KB, **không follow redirect**, qua SSRF guard (§7.3).
4. INSERT `delivery_attempts` (status code, duration_ms, response body cắt 2KB, error).
5. `2xx` → `SUCCEEDED`, reset circuit (0 lệnh Redis nếu chưa từng lỗi), `ack`. Chỉ `5xx`/`408`/`429`/lỗi mạng tính vào circuit.
6. Lỗi **retryable** (`5xx`, `408`, `429`, timeout, lỗi mạng) → tăng `x-attempt` → publish vào tầng retry tương ứng → `ack` message cũ.
7. Lỗi **non-retryable** (`4xx` trừ 408/429 — lỗi cấu hình, retry vô nghĩa) → `DEAD` ngay, không đốt 5 tầng retry (tổng 6 lần gửi = 1 lần đầu + 5).
8. Quá tầng cuối → trạng thái `DEAD` trong Postgres (**nguồn sự thật của DLQ**) + một bản sao vào `q.delivery.dlq` để quan sát.
   - Lỗi của chính hub ở `catch` ngoài cùng (BP1, ADR-195) không bao giờ requeue ngay: lỗi hạ tầng → `q.delivery.retry.10s`, không tăng `attemptCount`; lỗi lạ → `q.delivery.retry.1m`, lần thứ 5 liên tiếp trong một lần thử → bản sao vào `q.delivery.dlq` với header `x-dead-reason: unknown_error` (delivery **không** thành `DEAD`; Postgres giữ nguyên trạng thái, sweeper hồi sinh). Vì vậy `q.delivery.dlq` chứa **hai loại** bản sao: DEAD và lỗi lạ — phân biệt bằng `x-dead-reason`.
9. Mọi đổi trạng thái → publish Redis pub/sub → Socket.IO đẩy lên dashboard.

---

## 4. RabbitMQ topology

> Khai báo topology **bằng code, một chỗ duy nhất**: `libs/messaging/topology.ts`. Không rải rác — xem Cạm bẫy #3.

```
x.hub.events (topic, durable)
   rk: event.received  ---------> q.normalize
                                     | nack(requeue=false)
                                     v
                                  x.hub.normalize.dlx --> q.normalize.dlq   <- BẢN GỐC THIẾU
   lỗi tạm -> q.normalize.retry.30s (TTL 30s, dead-letter về x.hub.events/event.received)

x.hub.delivery (direct, durable)
   rk: deliver ------------------> q.delivery.main
                                     | fail (retryable)
                                     v
   +--------------------------------------------------------------+
   | q.delivery.retry.10s    x-message-ttl = 10000                |
   | q.delivery.retry.1m     x-message-ttl = 60000                |
   | q.delivery.retry.5m     x-message-ttl = 300000               |
   | q.delivery.retry.30m    x-message-ttl = 1800000              |
   | q.delivery.retry.2h     x-message-ttl = 7200000              |
   |   5 tầng retry -> tổng 6 lần gửi (1 lần đầu + 5)              |
   |   mỗi queue: x-dead-letter-exchange     = x.hub.delivery      |
   |              x-dead-letter-routing-key  = deliver             |
   |   -> TTL hết thì TỰ ĐỘNG quay về q.delivery.main              |
   +--------------------------------------------------------------+
                                     | quá tầng cuối
                                     v
                       x.hub.delivery.dlx --> q.delivery.dlq  (BẢN SAO để quan sát; nguồn sự thật = deliveries.status='DEAD')
                       + bản sao lỗi lạ quá 5 lần (x-dead-reason=unknown_error, BP1 — delivery KHÔNG DEAD)
                       q.delivery.main KHÔNG có DLX: vào DLQ chỉ bằng publish thẳng vào x.hub.delivery.dlx

Cả hai DLQ broker bị chặn trần bằng POLICY `hub-dlq-bounded` (5000, drop-head — ADR-052).
```

**Tại sao mỗi tầng trễ một queue riêng:** RabbitMQ chỉ hết hạn message ở **đầu queue**. Per-message TTL trong một queue chung → message 2h chặn message 10s phía sau (head-of-line blocking). Mỗi tầng một queue là cách duy nhất đúng.

| Tham số | Giá trị | Lý do |
|---|---|---|
| `prefetch` | 20 | Cân bằng throughput / phân phối đều khi scale |
| ack | **manual** | Worker chết → RabbitMQ trả message về queue |
| publisher confirms | **bật** | Relay chỉ đánh dấu `published_at` sau khi broker xác nhận |
| `x-attempt` | header | Đếm số lần thử |
| jitter | **không có ở tầng retry**: mỗi tầng một queue TTL **cố định** (xem §5.4c "Cố tình không làm"); chống dội vào đích vừa hồi phục = **slow-start** theo đích (§5.4b, BP4 ADR-198) · độ lệch nhịp nền: relay ±100ms, sweeper ±10s, cleanup ±10% | TTL của queue không cho jitter theo từng message (head-of-line blocking) |
| durable | queue + message | Broker restart không mất |

---

## 5. Độ tin cậy

### 5.1. Transactional Outbox

Có **hai** chặng qua outbox: ingest (`raw_events` + `outbox(event.received)` cùng transaction) và normalize (`events` + `deliveries` + `outbox(delivery.requested)` cùng transaction, ADR-043). Relay chạy **bên trong mọi `hub-worker`** (ADR-020), poll mỗi ~500ms (rỗng thì giãn dần tới `OUTBOX_IDLE_MAX_MS`, ADR-0299), định tuyến theo bảng `TOPIC_ROUTES`, và đọc:

```sql
SELECT * FROM hub.outbox
WHERE published_at IS NULL
ORDER BY id
LIMIT 200
FOR UPDATE SKIP LOCKED;
```

→ publish **cả lô** (không chờ từng confirm) → chờ publisher confirms **theo lô** → **một** `UPDATE … WHERE id = ANY($ids)` — tất cả trong một transaction; một message bị nack là rollback cả lô (at-least-once). Lô đầy (200) thì chạy lượt kế **ngay**, lô lẻ quay về nhịp ~500ms (review #3, ADR-065), lô rỗng giãn gấp đôi tới trần 5s (ADR-0299; local compose đặt 500 = không giãn).

`SKIP LOCKED` khiến relay **an toàn với nhiều instance** — nên **không cần Redis lock** cho relay (bản gốc nói cả hai, dư thừa), và đó chính là lý do relay chạy được trong mọi worker thay vì cần một tiến trình `scheduler` riêng. Thêm **jitter** vào chu kỳ poll để N worker không cùng đập vào bảng `outbox` một nhịp. Redis lock chỉ dùng cho job `cleanup`.

**Sweeper** (60s ± 10s) ghi lại outbox cho delivery PENDING/DELIVERING kẹt > 10 phút và RETRYING quá hạn; lease `claimForSend` đảm bảo bản trùng không gửi hai lần. **Cleanup** (mỗi giờ, khoá `cleanup:lock`) xoá theo lô outbox đã publish, `processed_messages`, `raw_events` REJECTED cũ hơn 7 ngày — **không** xoá `raw_events` ACCEPTED (ADR-045).

Kết quả: **at-least-once delivery**.

### 5.2. Idempotency — 5 chốt (khớp code sau S1-2)

| Chốt | Nơi | Ràng buộc | Vai trò |
|---|---|---|---|
| 1 | Redis | `SET idem:{src}:{key} NX EX 86400` | Đường tắt. **Được phép sai.** |
| 2 | PG `raw_events` | `UNIQUE(source_id, idempotency_key)` | **Trọng tài** (BB-2) |
| 3 | PG `events` | `UNIQUE(raw_event_id)` + `UNIQUE(idempotency_key)` | Một raw event chỉ normalize ra một bộ event, kể cả khi message normalize bị giao lại |
| 4 | PG `deliveries` | `UNIQUE(event_id, subscription_id, attempt_generation)` | Chặn fan-out trùng, **vẫn cho replay** |
| 5 | PG `processed_messages` | `UNIQUE(consumer, message_id)` | Consumer xử lý lại không gây tác dụng phụ — ghi CÙNG transaction với kết quả |
| + | PG lease `claimForSend` | `UPDATE … WHERE status/generation/attempt_count` | Chỉ một worker gửi một lần thử (chặn bản sao do sweeper/redeliver) |

Chốt 1 thực tế là hai lệnh: `GET` trước transaction (đường tắt, trả duplicate không chạm DB) và `SET NX` **sau** `COMMIT`.

**Khoá chống trùng theo provider:**

| Provider | `idempotency_key` |
|---|---|
| PayOS | `payos:{data.orderCode}:{data.reference ?? data.paymentLinkId ?? sha256(body)}` |
| SePay | `sepay:{id ?? referenceCode ?? sha256(body)}` |
| GitHub | `github:{X-GitHub-Delivery ?? head_commit.id ?? sha256(body)}` |
| Stripe | `stripe:{event.id}` (thiếu → `stripe:no-id:{sha256(body)}`) |

`sha256(body)` = 32 ký tự hex đầu của sha256 trên **bytes gốc** — provider gửi lại thì y hệt (S3-1).

**Event từ webhook:** `idempotency_key = event.id`; chống normalize lặp nhờ `processed_messages` + `UNIQUE(raw_event_id)` trong cùng transaction. *(Sự kiện phái sinh `sha256(parentEventId:type)` là thiết kế ban đầu, hiện chưa có luồng nào sinh sự kiện phái sinh.)*

> at-least-once + idempotent consumer = **effectively-once**.

### 5.3. Replay

`attempt_generation` là chìa khoá. Bản gốc dùng `UNIQUE(event_id, subscription_id)` → replay event = chạy lại routing = đụng unique = chết.

- **Replay 1 delivery** → `attempt_generation + 1`, INSERT bản ghi mới, publish. Lịch sử cũ giữ nguyên.
- **Replay 1 event** → chạy lại routing với generation mới cho mọi subscription.
- **Replay hàng loạt** → lọc DLQ theo destination / khoảng thời gian / lý do lỗi.

Mọi replay ghi `audit_logs` (ai, lúc nào, lý do).

### 5.4. Circuit breaker

**3 trạng thái thật** (S2-1, ADR-048/054). Redis là nguồn chạy, `destinations.circuit_state` chỉ để hiển thị (ghi khi đổi):

| Trạng thái | Điều kiện | Hành vi |
|---|---|---|
| `CLOSED` | bình thường | gửi |
| `OPEN` | ≥ 5 lỗi phía đích (5xx/408/429/mạng) trong cửa sổ `:failures` | lần đầu ngừng 60s (`:open` EX 60); **probe thất bại → 300s** (`CIRCUIT_OPEN_MAX_SECONDS`, `:trips`+1; BP3, ADR-197). Message hoãn **tới hết OPEN** theo PTTL thật gate trả về: `q.delivery.retry.1m` hoặc `q.delivery.retry.5m`, không tăng `attemptCount`, trần **thời gian** `CIRCUIT_MAX_DEFER_MS`. `destinations.circuit_half_open_at` = lúc trip + TTL vừa đặt (câu "Thử lại lúc …" của cảnh báo, không gọi Redis) |
| `HALF_OPEN` | `:open` hết hạn mà `failures ≥ 5` (trạng thái **suy ra**, không lưu; `:failures` sống tới `openSeconds + 120`) | đúng **1** probe (Lua `SET NX` có token); thành công → `CLOSED` (DEL 4 khoá: failures, open, probe, trips), thất bại → `OPEN` 300s; probe nhận 4xx → nhả probe, giữ `HALF_OPEN`; thành công còn bật **slow-start** (`:ramp`, §5.4b) |

Redis chết → circuit breaker **fail-open** + log cảnh báo. 4xx khác không tính vào circuit (lỗi cấu hình của ta, đích vẫn sống).

### 5.4b. Outbound throttle — khác circuit breaker, và đi thành một cặp (ADR-016)

**Cửa sổ cố định 1 giây** (không phải token bucket) trong Redis, **theo từng destination**: khoá `throttle:destination:{id}:{epochGiây}`, một `EVAL` INCR+EXPIRE; `destinations.rate_limit_rps` (mặc định 0 = không giới hạn, 0 lệnh Redis). Vượt → message đẩy sang `q.delivery.retry.10s`, không gọi HTTP. Sai số: ở mép hai cửa sổ có thể lọt tối đa **2× RPS** trong một giây — chấp nhận được vì mục đích là bảo vệ đích khỏi bị dội, không phải tính cước chính xác.

> **Cặp khái niệm nên trình bày cùng nhau khi bảo vệ:**
> **Throttle** là *phòng ngừa* — giữ nhịp để **không làm đích quá tải**.
> **Circuit breaker** là *phản ứng* — khi đích **đã** hỏng thì ngừng đập vào nó.
> Thiếu throttle: worker scale lên 5 sẽ bắn gấp 5 lần vào một đích yếu và **tự tay tạo ra sự cố mà circuit breaker phải đi dọn**.

Bộ đếm throttle nằm trong `LUA_GATE` (một `EVAL` cùng circuit, BP2 ADR-196).

**Slow-start sau hồi phục (BP4, ADR-198).** Probe HALF_OPEN thành công → MỘT lệnh xoá `failures/open/probe/trips` + `SET circuit:{id}:ramp = nowMs EX (DELIVERY_RAMP_SECONDS + DELIVERY_RAMP_STEP_SECONDS)` (70: ramp 60s + một bậc kẹp, ADR-232). Trong ramp, gate tính `rampCap = DELIVERY_RAMP_START_RPS × 2^min(floor((now − rampStart)/DELIVERY_RAMP_STEP_SECONDS), bậc cuối)` (2 → 4 → … → 64 rps, bậc thêm giữ 64 để hàng tồn chưa xả hết không dội về hết tốc ngay khi ramp hết) và dùng chung cửa sổ 1 giây với `rate_limit_rps`: trần = min(rps nếu > 0, rampCap). Vượt → `retry.10s` như throttle. Lỗi đủ ngưỡng trong ramp → OPEN và xoá `:ramp`. Mạch tự về CLOSED (khoá hết hạn) thì không ramp. **Bậc cuối (ADR-241, đính chính ADR-232):** đang ở bậc cuối mà gate còn bị trần ramp chặn (hàng tồn còn dội) → CÙNG `EVAL` `PEXPIRE :ramp` = min(max(2 × step, 10s + step), rampStart + `DELIVERY_RAMP_MAX_SECONDS` − now), chỉ kéo dài; ramp sống tối đa **180s** từ rampStart theo đồng hồ worker (lệch đồng hồ D giữa worker → tới 180s + D; env chỉ kẹp thấp hơn). Số lần nhân đôi ≤ 5 và start ≤ 2 → trần cuối tuyệt đối 64 rps. Mất `:ramp` (Redis) → gửi bình thường; Redis lỗi → fail-open. Đây là câu trả lời thay cho jitter: hàng hoãn chảy về đích theo nhịp tăng dần, không dồn thành một cục.

### 5.4c. Cố tình không làm (và vì sao)

| Không làm | Vì sao | Bù lại |
|---|---|---|
| **Jitter ở tầng retry delivery** | Retry dùng TTL **cố định** của **queue** (mỗi tầng một queue, §4) — RabbitMQ không cho TTL ngẫu nhiên theo từng message mà không quay về head-of-line blocking; kể cả làm được, ±20% của 1 phút chỉ rải hàng ra ~24 giây | **Slow-start** sau khi probe thành công (§5.4b, BP4 ADR-198) chặn thẳng *tốc độ* vào đích vừa hồi phục; circuit breaker chặn retry storm vào đích chết |
| **Áp lực ngược cả worker theo lỗi của ĐÍCH** | Một đích chết của tenant `cafe` sẽ làm chậm `bookstore` — noisy neighbor theo chiều ngược (§0 của SPEC-BP) | Lỗi đích chỉ làm chậm chính đích đó (circuit + throttle + slow-start theo destination); áp lực ngược cả worker CHỈ theo lỗi hạ tầng của hub (§5.4e) |
| **Tách queue theo đích** | Bùng nổ topology (mỗi đích một bộ queue), phá luật "topology khai báo một chỗ", đổi tham số queue đang có = `PRECONDITION_FAILED` | Gate theo đích TRƯỚC khi nạp DB (BP2): message của đích chết hoãn với 0 truy vấn đọc, 1 lệnh Redis |
| **Auto-scale theo độ sâu queue** | Render free không có; scale lên còn bắn mạnh hơn vào đích yếu | Throttle + slow-start theo đích đã chặn tốc độ vào đích; áp lực ngược giữ DB khi hạ tầng hub ốm |
| **Token bucket** cho rate limit / throttle | Cửa sổ cố định 1 lệnh Redis, đủ để chống spam/bảo vệ đích | Sai số tối đa 2× ở mép cửa sổ (§5.4b) |
| **DLQ broker là nguồn sự thật** | Broker không truy vấn/lọc được, có trần policy (ADR-052) | Postgres `deliveries.status='DEAD'` + `raw_events` là nguồn; trang DLQ và replay đọc DB |
| **Tự cảnh báo qua Telegram/Slack** (gửi bằng chính pipeline delivery) | Pipeline cháy thì kênh báo cháy theo; kênh `hub:alerts` cũ đã bỏ ở ADR-048 | Cảnh báo cho người vận hành (§5.4d): chuông/banner/toast console + email (outbox `alert_emails`), đi đường riêng không qua RabbitMQ |

### 5.4d. Cảnh báo cho người vận hành

CB, ADR-165..173 — thay cho "tự cảnh báo" ⭐ cũ và cờ chết `alert_on_open`:

- **Evaluator trong `hub-worker`** (ADR-020, BB-4 — không tiến trình mới), mỗi 60s (`ALERT_EVAL_INTERVAL_MS`). Luật = hàm thuần
  `libs/common/src/alerts/rules.ts` + một truy vấn tổng hợp có cửa sổ/LIMIT qua `TenantScopedRepository` (BB-5); không luật nào
  biết đơn hàng (BB-1) hay `provider === …`. Bảng phân loại HTTP dùng chung với `delivery.consumer` (`http-outcome.ts`).
- **Trọng tài là Postgres:** `hub.alerts` (tenant_id + RLS), unique index MỘT PHẦN `(tenant_id, rule, subject_id) WHERE state='OPEN'`
  + `INSERT … ON CONFLICT`. **Không khoá** (không advisory, không Redis lock — Redis lock chỉ dành cho cleanup): N worker cùng
  đánh giá chỉ tốn thêm truy vấn, vẫn đúng một dòng OPEN. Đóng theo `id` của ảnh chụp. Redis mất → mất realtime, cảnh báo vẫn đúng (BB-2).
- **Email = outbox theo NGƯỜI** `hub.alert_emails(alert_id, user_id, kind)`: dòng PENDING tạo cùng transaction đổi trạng thái,
  chống flapping 30 phút (đã có ở evaluator); vòng gửi `AlertEmailSender` trong `hub-worker` (CB5, ADR-173): lấy lô `FOR UPDATE SKIP LOCKED`
  trong transaction NGẮN qua escape hatch có tên (`alertEmailOutbox…`, xuyên project như cleanup) + lease `next_attempt_at` (đồng hồ DB, gia hạn có điều kiện ngay trước mỗi lần gửi — fencing), gửi NGOÀI
  transaction, kiểm lại điều kiện lúc gửi, trần 6/giờ/người (vượt → `SUPPRESSED`, thư kế tiếp có "…và k cảnh báo khác"), 3 lần lỗi →
  `FAILED`; gửi lỗi không bao giờ chặn evaluator. Thư vi/en theo `users.locale`, câu luật dùng chung với console
  (`libs/common/src/alerts/text.ts`), không payload/header/secret/URL đích. Tuỳ chọn `alert_preferences` gắn người (ADR-166/167),
  sửa ở `/settings` (tầng tài khoản, ADR-237); "Gửi email thử" 3/giờ đếm ở Postgres (`auth_audit`).
- **Realtime:** chỉ khi trạng thái ĐỔI mới `PUBLISH hub:realtime:alerts` → `alert.changed` vào room `project:<id>:ops` (chỉ operator).
  Chuông xuyên project = `GET /api/v1/alerts/summary` poll 30s qua escape hatch có tên (ADR-169/170). Không nằm trên đường nóng:
  ngân sách Redis R1 không đổi.
- **Nhận định (insight) tính lúc đọc** ở `hub-api` (`GET /projects/:p/insights`), không lưu, dùng lại đúng hàm của luật (ADR-171).
- Metric `hub_alerts_open{severity}` · `hub_alert_transitions_total{rule,to}` · `hub_alert_eval_errors_total{rule}` (panel Grafana 7–8).

### 5.4e. Áp lực ngược khi hạ tầng của chính hub lỗi (BP5, ADR-200)

Một bộ điều khiển `FailureRateController` cho phụ thuộc `db` mỗi tiến trình worker — **một factor** dùng chung normalize + delivery, nhưng **mỗi consumer một semaphore riêng** (MAX = prefetch 20, lỗi đích chậm không làm chậm normalize) — đếm trong bộ nhớ (0 lệnh Redis). Tín hiệu chỉ là lỗi hạ tầng của hub (`classifyInfraError === 'transient'`); **lỗi của đích không bao giờ là tín hiệu** (một đích chết của tenant này không làm chậm tenant khác). Cửa sổ 30s, mỗi 1s: tỷ lệ lỗi > 5% → factor +0.25, ngược lại −0.1; permits mỗi consumer = max(1, ceil(20 × (1 − factor))); factor = 1 → chế độ dò (1 message / 5s **cho mỗi lane**, ≤ 2 lần gọi DB / 5s trên đường consumer (normalize + delivery)). Message chờ permit trong tiến trình (unacked, prefetch giữ 20); quá 60s → republish không đốt lượt. Khi DB ốm (factor > 0), normalize hoãn lỗi tạm vào `retry.30s` **không đốt lượt** tối đa 60 phút. Tắt máy: message đang chờ permit không xử lý/không ack (C5).

| | Canva (*Worker Backpressure Part 1*) | Hub |
|---|---|---|
| Vấn đề | Worker "tham lam": còn chỗ là nhận việc dù việc nào cũng lỗi; 1.795.025 lần thử thất bại nhưng chỉ 22 message vào DLQ | Normalize 5 lượt × 30s: Neon chết > 2,5 phút thì cả lô vào DLQ |
| Bộ điều khiển | Cục bộ mỗi worker, tỷ lệ lỗi so set point 5% | `FailureRateController` cục bộ mỗi tiến trình, 0 lệnh Redis, set point 5%, +0.25 / −0.1 mỗi giây |
| Giảm việc nhận vào | Ít slot hơn | permits = ceil(20 × (1 − factor)) cho MỖI consumer (một factor, hai semaphore — đích chậm không làm chậm normalize) |
| Lùi hẳn rồi biết khi nào DB sống lại? | Để Part 2 | **Chế độ dò**: 1 message / 5s mỗi lane (ý HALF_OPEN của circuit) |
| Không đốt lượt | — | Normalize hoãn không đốt lượt khi factor > 0 (≤ 60 phút); giữ quá 60s → republish không đốt lượt |
| Tín hiệu | Lỗi phụ thuộc | CHỈ lỗi hạ tầng hub (`transient`) — lỗi đích không bao giờ là tín hiệu |

### 5.5. Máy trạng thái

```
Delivery:  PENDING -> DELIVERING -> SUCCEEDED
                         |-> RETRYING -> DELIVERING ...
                         `-> DEAD --(replay: generation+1)--> PENDING

Order:     PENDING -> PAID
             |-> UNDERPAID -> PAID
             |-> EXPIRED
             `-> CANCELLED
```

Mọi chuyển trạng thái không hợp lệ bị **từ chối ở tầng service** (không phải ở DB, không phải ở controller).

### 5.6. Graceful shutdown

`SIGTERM` → ngừng consume → chờ in-flight xong (**timeout 25s**) → đóng channel → đóng connection. Message chưa `ack` được RabbitMQ trả lại queue.

> ⚠️ **25s, không phải 30s.** Render gửi `SIGTERM` rồi `SIGKILL` sau ~30s — để timeout đúng 30s là đứng ngay mép vực. Sai chỗ này lộ ra dưới dạng *"thỉnh thoảng mất message sau khi deploy"*, loại lỗi khó debug nhất. Cấu hình qua `SHUTDOWN_TIMEOUT_MS`.

> Đây là kịch bản demo mạnh nhất — phải chạy đúng từ **Ngày 4**.

### 5.7. Đối soát (thuộc Shop, không thuộc Hub)

Cron 5 phút trong `shop-api`: đơn `PENDING` tạo quá 10 phút → gọi API PayOS kiểm trạng thái thật → nếu đã trả mà chưa nhận webhook → POST vào endpoint nội bộ của hub với `origin=reconciliation` → hub xử lý như sự kiện bình thường (idempotency đảm bảo không trùng).

→ Hệ thống **tự phục hồi** kể cả khi webhook mất trên đường truyền.

---

## 6. Mô hình dữ liệu

### 6.0. Multi-tenancy — làm Ngày 1, không bao giờ làm sau (BB-5, ADR-015)

**17 bảng mang `tenant_id uuid NOT NULL`** (đếm từ `schema.prisma`, 13/10): nghiệp vụ `sources` · `destinations` · `subscriptions` · `events` · `deliveries` · `audit_logs` · `alerts` · `alert_emails` · `source_connections` · `ingest_duplicates` · `source_traffic_minutely` · `project_usage` · `storage_policies` · `storage_clean_jobs`; danh tính `api_keys` · `project_members` · `email_tokens`.

**RLS (AU6, ADR-108) bật + FORCE trên 17 bảng:** 14 bảng nghiệp vụ có `tenant_id` ở trên + 3 bảng con suy tenant qua bảng cha (`raw_events` qua `source_id`, `source_secrets` qua `source_id`, `delivery_attempts` qua `delivery_id`). **Không RLS:** bảng danh tính (`api_keys`, `project_members`, `email_tokens` — CRUD qua repo / `IdentityRepository`, ADR-108 §5.12.3) và bảng hạ tầng dùng chung (`outbox`, `processed_messages` — không mang tenant, ADR-192).

```sql
ALTER TABLE hub.sources ADD COLUMN tenant_id uuid NOT NULL;
CREATE INDEX ON hub.events     (tenant_id, received_at DESC);
CREATE INDEX ON hub.deliveries (tenant_id, status, next_attempt_at);
-- unique cũng phải scope theo tenant:
--   UNIQUE(tenant_id, source_id, idempotency_key)
```

**Guard bắt buộc:** mọi truy vấn đi qua một `TenantScopedRepository` nhận `tenant_id` từ guard phạm vi project (membership, SPEC-auth §5.6) (hoặc từ `source.tenant_id` ở luồng ingest). **Không repository nào được phép query không scope.** Một helper, ~40 dòng, viết Ngày 1.

Hiện tại chạy **một tenant** (một admin). Cột luôn mang cùng một giá trị. Đó không phải lãng phí — đó là **đường kẻ có sẵn**:

- Ngày 1: ~30 phút.
- Ngày 10: migration + sửa từng query + sửa từng test → nửa ngày, và sẽ bị bỏ qua vì hết giờ.

**Câu trả lời hội đồng:** *"Mọi bảng đều scope theo `tenant_id`, guard đặt ở tầng repository. Hiện chạy một tenant; kiến trúc không cản trở nhiều tenant."*

### 6.1. Schema `hub`

```sql
CREATE TYPE hub.provider_enum    AS ENUM ('payos','sepay','github','stripe','generic','api');
CREATE TYPE hub.raw_status       AS ENUM ('ACCEPTED','REJECTED','DUPLICATE');
CREATE TYPE hub.event_origin     AS ENUM ('webhook','reconciliation','replay','derived');
CREATE TYPE hub.destination_type AS ENUM ('webhook','telegram','discord');
CREATE TYPE hub.delivery_status  AS ENUM ('PENDING','DELIVERING','RETRYING','SUCCEEDED','DEAD');
CREATE TYPE hub.circuit_state    AS ENUM ('CLOSED','OPEN','HALF_OPEN');
```

**`sources`** — nguồn webhook

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `tenant_id` | uuid ⭐ MỚI | BB-5 · §6.0 |
| `provider` | provider_enum | |
| `name` | varchar | |
| `source_key` | varchar UNIQUE | nằm trong URL, ngẫu nhiên 32 ký tự |
| `is_active` | boolean | |
| `created_at` | timestamptz | |

**`source_secrets`** ⭐ MỚI — cho phép xoay secret inbound

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `source_id` | uuid FK | |
| `secret_encrypted` | text | AES-256-GCM |
| `version` | int | |
| `valid_from` | timestamptz | |
| `valid_until` | timestamptz NULL | NULL = đang hoạt động |

→ `adapter.verify()` nhận **mảng** secret còn hiệu lực, thử lần lượt. Trong cửa sổ xoay, cả secret cũ và mới đều được chấp nhận.

**`raw_events`** — bản gốc, không bao giờ sửa

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | cũng là `correlation_id` gốc |
| `source_id` | uuid FK | |
| `idempotency_key` | varchar | **`UNIQUE(source_id, idempotency_key)`** |
| `headers` | jsonb | |
| `body` | jsonb | để query cho tiện |
| `body_raw` | **bytea** ⭐ MỚI | **byte gốc** — HMAC và replay thật cần cái này |
| `content_type` | varchar ⭐ MỚI | |
| `signature_header` | text ⭐ MỚI | lưu lại để tra khi debug chữ ký |
| `signature_valid` | boolean | |
| `status` | raw_status | |
| `origin` | event_origin | |
| `received_at` | timestamptz | index |

> Bản gốc chỉ lưu `body jsonb`. Parse JSON rồi vứt bytes đi → **vĩnh viễn không xác thực lại được, không replay được request thật**. Chính bản gốc (mục 8.1) viết *"HMAC phải tính trên byte gốc"* rồi mục 9.2 vứt nó đi.

**`events`** — sự kiện chuẩn hoá

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | ULID — tăng dần theo thời gian, dùng làm cursor cho polling (§8.1) |
| `tenant_id` | uuid ⭐ MỚI | BB-5 |
| `raw_event_id` | uuid FK **NULL** ⭐ SỬA | sự kiện phái sinh không có raw |
| `parent_event_id` | uuid FK NULL ⭐ MỚI | |
| `idempotency_key` | varchar UNIQUE ⭐ MỚI | |
| `correlation_id` | uuid ⭐ MỚI | index — truy vết cả hành trình |
| `type` | varchar | index, vd `payment.received` (catalog: `docs/EVENT-CATALOG.md`) |
| `source` | varchar | |
| `subject` | varchar | vd `payment:<providerTxnId>`, `repo:<fullName>` |
| `data` | jsonb | index GIN |
| `origin` | event_origin | |
| `occurred_at` / `received_at` | timestamptz | |

**`destinations`**

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `type` | destination_type | |
| `tenant_id` | uuid ⭐ MỚI | BB-5 |
| `config_encrypted` | text | URL / bot token / chat id — AES-256-GCM |
| `signing_secret_encrypted` | text | cho type `webhook` |
| `rate_limit_rps` | int default 0 ⭐ MỚI | outbound throttle, 0 = không giới hạn (§5.4b) |
| `circuit_state` | circuit_state | đồng bộ từ Redis để hiển thị |
| `alert_on_open` | boolean — **@deprecated** | cờ chết, không còn trong API/UI; thay bằng luật `destination.circuit_open` (§5.4d). Drop ở migration sau |

**`subscriptions`**

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `tenant_id` | uuid ⭐ MỚI | BB-5 |
| `destination_id` | uuid FK | |
| `event_types` | text[] | **khớp theo đây là đủ** — xem §9 phần cắt |
| `template` | text | `{{path.to.field}}` thuần, KHÔNG pipe filter |
| `is_active` | boolean | |

**`deliveries`**

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `tenant_id` | uuid ⭐ MỚI | BB-5 |
| `event_id` / `subscription_id` | uuid FK | |
| `attempt_generation` | int default 1 ⭐ MỚI | **`UNIQUE(event_id, subscription_id, attempt_generation)`** |
| `status` | delivery_status | |
| `attempt_count` | int | |
| `next_attempt_at` | timestamptz | |
| `last_error` | text | |

**`delivery_attempts`** — `id bigserial` · `delivery_id` · `attempt_no` · `request_body jsonb` · `response_status int` · `response_body text` (cắt 2KB) · `duration_ms int` · `error text` · `created_at`

**`outbox`** — `id bigserial` · `topic varchar` · `payload jsonb` · `published_at timestamptz NULL` · `attempts int` ⭐ · `created_at`

```sql
CREATE INDEX ON hub.outbox (id) WHERE published_at IS NULL;
```

**`processed_messages`** ⭐ MỚI — `consumer varchar` · `message_id varchar` · `created_at` · `UNIQUE(consumer, message_id)`
→ job `cleanup` xoá bản ghi > 7 ngày (không thì phình vô hạn).

**`audit_logs`** — thao tác quản trị: replay, sửa cấu hình, xoay secret.

### 6.2. Schema `shop` (Hub không truy cập)

**`orders`** — `id uuid PK` · `order_code varchar UNIQUE` (vd `DH10234`) · `amount bigint` · `paid_amount bigint` · `status` · `payment_provider` · `payos_payment_link_id varchar` · `version int` (optimistic locking) · `created_at`

Cập nhật dùng optimistic locking: `UPDATE ... WHERE id = ? AND version = ?` — tránh webhook PayOS và job đối soát ghi đè nhau.

---

## 7. Bảo mật

### 7.1. Inbound

| Biện pháp | Chi tiết |
|---|---|
| Xác thực | PayOS: checksum HMAC-SHA256 trên `data` đã sort key (tính bằng SDK, **so bằng `timingSafeEqual` của ta**, S3-1) · SePay: **không ký nội dung** — chỉ là **API key dùng chung** trong `Authorization: Apikey <key>` (bắt buộc tiền tố) · GitHub: `X-Hub-Signature-256` HMAC-SHA256 trên **raw body**, verify bằng `@octokit/webhooks-methods` `verifyWithFallback` (constant-time, xoay secret; ADR-174) · Stripe: `Stripe-Signature` (SDK `constructEvent`, raw body; ADR-174) |
| Raw body | `NestFactory.create(AppModule, { rawBody: true })` — **cấu hình NGÀY 1** |
| So sánh | **Không bao giờ** so bằng `!==`/`===`. Tự so bằng `crypto.timingSafeEqual` (kể cả khi so API key), hoặc dùng SDK đã kiểm là gọi `timingSafeEqual` (ADR-174) |
| URL khó đoán | `/hooks/:provider/:sourceKey`, `sourceKey` ngẫu nhiên 32 ký tự |
| Giới hạn | payload ≤ 1MB · rate limit cửa sổ cố định 60s theo source (mặc định 100/phút) · hộp phạt IP cho `sourceKey` lạ / chữ ký sai liên tục (§7.5, ADR-177) |
| Lưu cả request hỏng | chữ ký sai vẫn INSERT `status=REJECTED` để điều tra — chỉ 4KB đầu, ≤ 20 bản/phút/source; header nhạy cảm đã che (ADR-045, ADR-051) |
| Nguồn tuỳ chỉnh (GenericAdapter) | `hmac-sha256` (hex/base64, prefix, trên raw body) · `static-token` · `standard-webhooks`, cấu hình ở `sources.verification_config`; thiếu khoá chống trùng → REJECTED + 422, không fallback ulid; header token do adapter khai được che trước khi lưu (ADR-079) |
| API cho service | `Authorization: Bearer hk_<env>_…` → `ApiKeyGuard`: 401 → 404 (project khác = không tồn tại, cùng body) → 403 thiếu scope; DB chỉ giữ sha256 (ADR-073) |

### 7.2. Outbound (hub ký webhook gửi đi) — Standard Webhooks (ADR-040, ADR-076)

```
webhook-id:        evt_01J9ZK...            (= event id, GIỮ NGUYÊN qua retry và replay)
webhook-timestamp: 1789550431
webhook-signature: v1,<base64(HMAC-SHA256(secretBytes, "{id}.{timestamp}.{body}"))>
```

`secretBytes` = base64 của phần sau `whsec_`, hoặc utf8 với secret cũ. Một bản ký/verify dùng chung: `libs/crypto/src/standard-webhooks.ts` (hub) và `verifyWebhook` của `@hub/sdk` (service, không phụ thuộc hub) — cả hai khớp vector chuẩn README standard-webhooks. Không còn `X-Hub-*`.

Bên nhận **bắt buộc**: (1) verify chữ ký trên bytes gốc · (2) từ chối nếu timestamp lệch > 5 phút (**chống replay**) · (3) chống trùng theo `webhook-id`.

**Endpoint phải chứng minh sở hữu (challenge):** tạo endpoint hoặc `POST …/endpoints/:id/verify` → hub POST `{"type":"endpoint.verification","challenge"}` đã ký, qua SSRF guard, không redirect, ≤ 10s; đích trả đúng `challenge` → `VERIFIED`. Chưa `VERIFIED` thì normalize **không tạo delivery** cho đích đó.

Xoay secret outbound (nhiều chữ ký trong một header `v1,a v1,b`): bên nhận đã hỗ trợ, hub hiện gửi một chữ ký.

### 7.3. SSRF — chặn dải IP nội bộ là CHƯA ĐỦ

Bản gốc chỉ nói "chặn URL trỏ về `127.0.0.1`, `10.x`, `192.168.x`". Thiếu hai lỗ:

1. **DNS rebinding** — `evil.com` resolve về IP public lúc kiểm, về `169.254.169.254` lúc connect.
   → **resolve DNS → kiểm IP → connect vào ĐÚNG IP đã kiểm** (pin IP, đặt header `Host` thủ công).
2. **Redirect** — đích trả `301` sang `169.254.169.254/latest/meta-data/`.
   → **`maxRedirects: 0`**. Không follow, chấm hết.

Chặn: `127.0.0.0/8` · `10/8` · `172.16/12` · `192.168/16` · `169.254/16` · `::1` · `fc00::/7` · `0.0.0.0`.
Cho phép dải private **chỉ** khi `NODE_ENV=development` (sink/echo trong mạng docker) — **trừ** link-local `169.254/16` + `fe80::/10` (metadata đám mây), bị chặn ở MỌI môi trường (ADR-076).

### 7.4. Hệ thống

**Bảng tên vai trò (ADR-275)** — thứ bậc: **admin** → **tài khoản** → **owner** (một project) → **developer/viewer**.
- **admin** = operator = chủ hub (`users.is_operator`): thấy mọi project (trang quản lý tài khoản cho admin là việc kế tiếp, chưa có); vào project mình không là thành viên thì
  được coi như owner (`viaOperator`, `resolveProjectScope`) và MỖI request ghi audit `operator.access`. Route chỉ admin: `OperatorGuard` (403 `operator_required`).
- **tài khoản** = một user đăng nhập (Gmail/GitHub), có thể là owner của nhiều project; chỉ thấy project mình là thành viên.
- **owner** = chủ MỘT project (`project_members.role`); **developer**, **viewer** = bó scope ở `libs/common/src/auth/roles.ts`.
- Giới hạn: chưa có workspace/tổ chức chung nhiều người — mỗi project mời thành viên riêng; owner chỉ có nghĩa trong project đó.
- Code/log/mã lỗi vẫn dùng `operator` (`isOperator`, `operator.access`, `operator_required`); doc dùng "admin (operator)".

- Secret nguồn/đích **AES-256-GCM** trước khi vào DB; master key trong biến môi trường, **không commit**.
- Dashboard (SPEC-auth, ADR-056/057/103): **đăng ký + đăng nhập** người dùng thật (`hub.users`), thành viên project
  theo role (`project_members`), **admin** (= operator, `users.is_operator`, chủ HUB — không phải chủ doanh nghiệp) kế thừa admin env cũ (`OPERATOR_EMAIL`). Access JWT 15 phút trong cookie
  `__Host-hub_at` (HttpOnly, Secure, SameSite=Lax), refresh token **xoay vòng** trong cookie `__Host-hub_rt` — Postgres
  chỉ giữ sha256, dùng lại sau > 5 giây thì thu hồi cả family. CSRF double-submit **ký theo session**. Mỗi request
  console kiểm session còn sống bằng MỘT truy vấn khoá chính (thu hồi có hiệu lực ngay, không Redis). Mật khẩu bcrypt
  cost 12, sai email/sai mật khẩu cùng body, rate limit theo IP + email (Redis là đường tắt, mất Redis thì đếm trong bộ
  nhớ). Socket.IO dùng **vé** 60 giây (khoá riêng) xin qua `/auth/socket-ticket?projectId=`. Web proxy `/api/*`,
  `/auth/*` để cookie là first-party.
- **Gợi ý "email đã có tài khoản"** (ADR-180) — đảo một phần R-6 có chủ đích, chỉ ở form đăng ký:
  - **Endpoint:** `POST /auth/email-check {email}` → `{available}`.
  - **Bloom filter trong bộ nhớ mỗi instance hub-api.** Âm tính trả ngay, 0 truy vấn DB; dương tính xác nhận bằng PG. Chưa dựng xong hoặc vượt `EMAIL_FILTER_CAPACITY` thì đi thẳng DB.
  - **Trọng tài vẫn là `UNIQUE(users.email)`** (BB-2). Register, login, forgot-password giữ R-6.
  - **Cập nhật filter:** thêm sau COMMIT ở `createUserWithFirstProject`; đồng bộ qua pub/sub `hub:auth:email-filter` (chỉ hash, dùng chung subscriber của gateway); dựng lại mỗi `EMAIL_FILTER_REBUILD_MS`.
  - **Chống dò:** oracle dò email được chặn bằng 20/phút/IP cộng 600/phút toàn cục.
- **RLS bắt buộc** (AU6, ADR-108): runtime chạy bằng role `hub_app` (không superuser, không BYPASSRLS — app thoát nếu sai).
  Mọi bảng nghiệp vụ bật `FORCE ROW LEVEL SECURITY`; repo tự đặt `app.project_id` cho mỗi truy vấn; lối xuyên project
  DUY NHẤT là `PrismaService.systemTx`. Ba lớp cô lập: guard (membership) → repository (`tenant_id`) → Postgres (RLS).
- Mask trong log: token, số tài khoản, chữ ký.

---

### 7.5. Chống quá tải ở cửa vào (SPEC-chong-qua-tai)

Mỗi lớp được phép sai theo hướng **cho đi qua** (fail-open); không lớp nào được chặn oan **lặng lẽ** — mọi lần chặn có
log có cấu trúc, lần chặn ở hub-api có thêm metric. Không lớp nào tham gia quyết định trùng/không trùng (BB-2).

**Hộp phạt IP trong hub-api (EG2, ADR-177)** — `apps/hub-api/src/modules/ingest/penalty-box.ts`, chỉ áp `/hooks/*`.
Trạng thái trong bộ nhớ từng instance: **0 lệnh Redis, 0 truy vấn DB**.

| Sự kiện | Khoá | Ngưỡng mặc định | Phạt |
|---|---|---|---|
| (a) 404 vì **không tìm thấy** source | IP (IPv6 gộp /64) | ≥ 20 / 60s | chặn mọi `/hooks/*` của IP 10 phút — kiểm **trước** khi nạp source |
| (b) 401 sai chữ ký | (IP, sourceKey) | ≥ 30 / 60s | chặn chỉ cặp đó 10 phút |
| 404 vì source tắt/đã lưu trữ · 2xx · trùng · 429 | — | không tính điểm | — |

**Cặp tốt** (đính chính sau review): (IP, sourceKey) đã verify đúng trong `EDGE_PENALTY_GOOD_TTL` (24h) — luật (a) không
chặn cặp tốt, luật (b) với cặp tốt dùng ngưỡng × `EDGE_PENALTY_401_GOOD_MULTIPLIER` (10). Cache tốt chia theo sourceKey
(≤ 16 IP mỗi key, ≤ 64 key mỗi tenant, ≤ 10k key và ≤ 100k mục tổng ≈ 17MB — gauge `hub_ingest_penalty_good_entries`;
chạm trần thì loại key cũ nhất của tenant giữ nhiều key/mục nhất, cùng mức thì tenant nằm im lâu nhất), chỉ ghi khi đã qua rate limit. IP loopback/private/dùng chung (kể cả 169.254/16, 100.64/10,
fe80::/10) không chấm điểm — đếm một lần mỗi request ở `hub_ingest_penalty_skipped_private_total` (D9;
`EDGE_PENALTY_ENABLED=0` tắt hẳn). Ban có trần riêng ≤ 50% `EDGE_PENALTY_MAX_ENTRIES`; đầy thì không phạt thêm (log + `hub_ingest_penalty_bans_skipped_total`).

Bị chặn → `429 ip_temporarily_blocked` + `Retry-After` (giây còn lại); chặn ở gate trước body parser (D3) thì thêm
`Connection: close` và body không được đọc. Log `warn` một lần lúc bắt đầu phạt. Metric
`hub_ingest_penalty_bans_total{reason}`, `hub_ingest_penalty_blocked_total{reason}`, `hub_ingest_penalty_entries`,
`hub_ingest_unknown_source_total`. Trần `EDGE_PENALTY_MAX_ENTRIES` khoá (LRU; khoá đang bị phạt giữ lâu hơn khoá đang đếm).
Ngưỡng thực tế nhân theo số instance hub-api (mỗi instance đếm riêng).

**Lưu lượng theo source (EG4, ADR-179)** — bảng `hub.source_traffic_minutely(tenant_id, source_id, minute, outcome,
count, top_ips)`, PK `(tenant_id, source_id, minute, outcome)`, RLS + `TenantScopedRepository` (BB-5). `outcome` ∈
`ACCEPTED, DUPLICATE, REJECTED, RATE_LIMITED, BLOCKED` (BLOCKED = hộp phạt chặn theo cặp). `traced()` của ingest chỉ cộng
vào Map trong bộ nhớ (0 truy vấn, 0 Redis trên đường nóng); mỗi `TRAFFIC_FLUSH_MS` (60s) upsert theo lô
`count = count + excluded.count`, `top_ips` gộp còn 5 IP — nhiều instance cùng ghi vẫn cộng đúng. Ghi lỗi → giữ tối đa 10
phút dữ liệu, quá thì bỏ phần cũ + `hub_traffic_flush_dropped_total`. Tắt máy: ghi nốt best-effort trong ngân sách shutdown.
Giữ `TRAFFIC_RETENTION_DAYS` (7) ngày, dọn trong `cleanup.job.ts`. **404 của sourceKey lạ không vào bảng** (không thuộc
tenant nào) — chỉ có `hub_ingest_unknown_source_total` + log. Số liệu quan sát: được phép thiếu, không được làm chậm ingest.

**Xem lưu lượng (EG5, ADR-181)** — `GET /api/v1/projects/:p/sources/:id/traffic?range=1h|24h|7d` (cột 1 phút / 5 phút /
1 giờ, lấp 0) trả `{buckets, topIps, insight: {code: 'I-traffic', facts}, blockedNow}`. Quyền = scope `traffic:read`, chỉ
`owner` có trong `ROLE_SCOPES`; người vận hành vào qua `viaOperator` (= owner). `developer`/`viewer` → 403. Console: nút
"Lưu lượng" trên từng dòng của trang Nguồn mở ngăn bên (không có trang mới). `blockedNow` là hộp phạt của instance đang trả
lời — ước lượng khi nhiều instance. Lớp biên toàn hub (sourceKey lạ, hộp phạt) chỉ có ở Grafana (panel 9–10).

## 8. Quan sát (Observability)

| Thứ | Cách làm | Ghi chú |
|---|---|---|
| **Correlation ID** | `correlation_id = raw_event.id`, truyền qua AMQP `properties.headers['x-correlation-id']`, gắn vào mọi log | Tra được toàn bộ hành trình một sự kiện qua mọi tiến trình |
| Log | `pino`, JSON có cấu trúc | |
| Metrics | `prom-client`, đếm trong bộ nhớ (0 lệnh Redis). hub-api `GET /metrics` (không JWT; `METRICS_TOKEN` nếu đặt); hub-worker http tối giản `:9101/metrics` (chỉ mạng nội bộ) — S3-4, ADR-061 | api: `hub_ingest_requests_total{provider,outcome}` · `hub_ingest_duration_seconds{provider}` · worker: `hub_deliveries_total{destination_type,status}` · `hub_delivery_duration_seconds` · `hub_circuit_transitions_total{to}` · `hub_outbox_lag_seconds` · `hub_worker_heartbeat_timestamp_seconds` · `hub_normalize_retries_total` · `hub_normalize_schema_errors_total{source}` · `hub_alerts_open{severity}` · `hub_alert_transitions_total{rule,to}` · `hub_alert_eval_errors_total{rule}` · default process metrics |
| Grafana | provisioning trong repo `infra/grafana/provisioning` (datasource + dashboard "Webhook Hub" 10 panel — 7–8 cảnh báo, 9–10 lớp biên/hộp phạt EG2/EG4); Prometheus/Grafana ghim phiên bản | Đo bằng `k6/ingest-github.js` (`k6/README.md`) |
| Health | hub-api: `/health/live` (không chạm phụ thuộc) · `/health/ready` = `/health` (Postgres CỨNG -> 503; Redis, RabbitMQ MỀM -> 200 `degraded`). hub-worker `:9101/health/{live,ready}` + gauge `hub_worker_heartbeat_timestamp_seconds` + `HEARTBEAT_URL` (ADR-248) | |
| **Tự cảnh báo** | Cảnh báo cho người vận hành: evaluator trong `hub-worker` → `hub.alerts` → chuông/banner/toast + nhận định; email theo người qua outbox (§5.4d, ADR-165..173) | 13 luật (9 do evaluator đánh giá + 4 theo sự kiện dung lượng QT6), `destination.circuit_open` thay `alert_on_open` |

### 8.1. Polling (A) — cho service không nhận được push (ADR-016, ADR-077)

```
GET /v1/p/:project/events?after=<cursor>&limit=50&types=payment.*,repo.push&status=failed&endpointId=&wait=0..20
→ { events: [{ id, cursor, type, … }], nextCursor: "<cursor>" }   (scope read:events; cursor là CHUỖI)
```

- Cursor = `events.poll_seq`, trả ra API dưới tên **`cursor`** (R2-3, ADR-099 — không lẫn với `seq` của dashboard), **không** ULID và **không** `seq` lúc INSERT (R-3, ADR-095): transaction có seq nhỏ có thể COMMIT sau transaction có seq lớn — cursor theo seq sẽ vượt qua và mất vĩnh viễn sự kiện đó.
- `poll_seq` cấp **lúc poll** cho dòng **đã commit**, dưới `pg_advisory_xact_lock` theo tenant → các lần cấp nối tiếp, giá trị sau luôn lớn hơn mọi giá trị đã thấy. Không cần cửa sổ lắng (bỏ 2s của ADR-077).
- `after=latest` → `{events: [], nextCursor: <cursor cuối đã cấp>}` (DX3, ADR-132 — điểm bắt đầu của `hub listen`); `after` rác → 400 `invalid_cursor`.
- `types` giao với `readTypes` của key; `status=failed` = có delivery DEAD/RETRYING ở generation mới nhất (tới `endpointId`); long-poll `wait` truy vấn lại mỗi 1s, 0 lệnh Redis.
- Dashboard `GET /api/v1/events`: `before=<id>` (cũ hơn, giảm dần), `after=<seq>` (mới hơn, tăng dần).
- Lấy lại được trong `EVENT_RETENTION_DAYS` ngày; raw ACCEPTED giữ vô hạn (ADR-045).

Lý do tồn tại — **không phải mọi đích đều nhận push được**: đích nằm sau firewall doanh nghiệp, đích là client di động, đích là script chạy theo lịch, hoặc endpoint vừa chết và cần lấy lại phần bị lỡ.

**Sự kiện Socket.IO** (room theo user / theo order):

```
event.received · event.normalized · delivery.updated
order.updated  · metrics.tick (5s) · circuit.changed
```

> ⚠️ `metrics.tick` là **5 giây** và đếm **trong bộ nhớ** `hub-api`, **không** chạm Redis mỗi tick. Ở 2 giây và mỗi tick một lệnh Redis, hệ thống tiêu ~43.000 lệnh Upstash/ngày **chỉ để đứng yên**. Xem `DEPLOYMENT.md` §5.2 — ngân sách ≤ 4 lệnh Redis cố định/sự kiện + ≤ 2/delivery (ADR-062).

Kênh realtime đi qua interface **`RealtimeNotifier`** (ADR-021), mặc định `RedisNotifier`, dự phòng `RabbitFanoutNotifier`.

---

## 9. Phạm vi — đã cắt, không tiếc

Cắt để vừa 14 ngày. Ghi vào báo cáo ở mục "hướng phát triển", **không** làm trong 14 ngày.

| Cắt | Lý do |
|---|---|
| `filter: {"data.amount": {"$gte": 1000}}` | Đây là viết lại query language của MongoDB. Khớp theo `event_types` là đủ. |
| `{{data.amount \| vnd}}` pipe filter | = viết template engine. Dùng `String.replace` với `{{path}}` thuần, ~20 dòng. |
| VNPAY · Gmail/Pub-Sub · Google Sheets · JSONata | Đã ở mục "mở rộng". Không chạm. |
| Website bán hàng đầy đủ | BB-1 + trần ~600 dòng của Shop (ADR-141/156). |

> **GIỮ Grafana** — đề tài chấm nặng "chịu tải & scale". 30 phút công đổi lấy 3 phút demo mạnh nhất.

---

## 10. Cấu trúc thư mục

```
webhook-hub/
├── CLAUDE.md                      # bất biến — mọi phiên đọc trước
├── docs/
│   ├── ARCHITECTURE.md            # file này
│   ├── ROADMAP-14D.md             # lộ trình + DoD từng ngày
│   └── adr/                       # nhật ký quyết định (append-only): README = ADR-001..266, NNNN-*.md = từ ADR-267
├── apps/
│   ├── hub-api/                   # NestJS — ingest + REST + Socket.IO        -> Render
│   │   └── src/modules/{auth,ingest,sources,destinations,subscriptions,events,metrics,realtime}
│   ├── hub-worker/                # NestJS — consumer + relay + cleanup       -> Render
│   │   └── src/{normalize-route,delivery/senders,scheduler}
│   ├── shop/                      # !! TRẦN ~600 DÒNG (ADR-141/156) · schema riêng -> Vercel (route handlers)
│   └── web/                       # Next.js — dashboard + storefront          -> Vercel
├── libs/
│   ├── providers/                 # Adapter pattern — trái tim tính mở rộng
│   │   ├── provider.interface.ts
│   │   ├── github.adapter.ts      # Ngày 2
│   │   ├── payos.adapter.ts       # Ngày 5
│   │   └── sepay.adapter.ts       # Ngày 5
│   ├── database/                  # Prisma schema + migrations
│   ├── messaging/topology.ts      # !! khai báo exchange/queue MỘT CHỖ DUY NHẤT
│   ├── crypto/                    # HMAC · AES-GCM · timingSafeEqual · SSRF guard
│   └── common/                    # DTO · event schema · logger · correlation id
├── k6/
└── docker-compose.yml
```

### Interface adapter

```ts
export interface ProviderAdapter {
  readonly provider: ProviderType; // 'payos' | 'sepay' | 'github' | 'stripe'

  /** Xác thực. Nhận MẢNG secret để hỗ trợ xoay secret. Tính trên raw bytes. */
  verify(req: RawWebhookRequest, secrets: string[]): Promise<boolean>;

  /** Khoá chống trùng, ổn định giữa các lần provider gửi lại */
  extractIdempotencyKey(req: RawWebhookRequest): string;

  /** Chữ ký/bằng chứng để lưu raw_events.signature_header; bí mật dùng chung phải che (S3-1) */
  extractSignature(req: RawWebhookRequest): string | null;

  /** Payload gốc -> sự kiện chuẩn theo catalog (có thể ra nhiều sự kiện) */
  normalize(req: RawWebhookRequest, ctx: NormalizeContext): NormalizedEvent[];

  /** Phản hồi đúng định dạng provider mong đợi */
  buildAck(result: IngestResult): { status: number; body: unknown };
}
```

> Thêm provider mới = **viết một class + đăng ký vào registry**. Không sửa ingest, worker, hay DB.
>
> **Đo thời gian viết adapter #2 và #3 (Ngày 5) và ghi lại** — bằng chứng định lượng cho luận điểm Open/Closed, mạnh hơn một đoạn văn lý thuyết.

### Docker Compose

| Service | Image / build | Cổng |
|---|---|---|
| postgres | `postgres:16` | 5432 |
| redis | `redis:7` | 6379 |
| rabbitmq | `rabbitmq:3-management` | 5672, **15672** (UI — dùng khi demo) |
| prometheus + grafana | official | 9090, **3001** |
| hub-api | build | 4000 |
| hub-worker | build — `--scale hub-worker=5` (relay + cleanup nằm trong đây) | — |
| shop | build | 4001 |
| web | build | 3000 |
| tunnel | `cloudflared` **named tunnel** | URL cố định |

> Đây là **môi trường LOCAL** — nơi đo đạc và chaos test, nơi lấy **toàn bộ số liệu báo cáo**. Môi trường deployed (Render/Vercel/Neon/Upstash/CloudAMQP) có nhiệm vụ khác: xem `DEPLOYMENT.md` §1 và ADR-019.

---

## 11. Sự kiện chuẩn hoá — "vào nhiều kiểu, ra một kiểu" (ADR-053, ADR-059)

> **Hợp đồng chi tiết: [`docs/EVENT-CATALOG.md`](EVENT-CATALOG.md)** (catalog v1, bảng ánh xạ từng provider, luật ổn định hình dạng, ánh xạ sang CloudEvents). Body **không** theo CloudEvents; `source` = tên provider.

```json
{
  "id": "evt_01J9ZK...",
  "type": "payment.received",
  "source": "sepay",
  "subject": "payment:92704",
  "normalized": true,
  "occurredAt": "2026-10-10T07:02:37.000Z",
  "receivedAt": "2026-10-10T07:02:38.120Z",
  "data": {
    "amount": 50000, "currency": "VND", "method": "bank_transfer",
    "reference": "MBVCB.3278907687", "memo": "DH123456 thanh toan",
    "counterparty": null, "account": { "number": "0123499999", "bank": "Vietcombank" },
    "providerTxnId": "92704", "paidAt": "2026-10-10T07:02:37.000Z",
    "raw": { "...": "body gốc của SePay" }
  }
}
```

| Nguồn | Sự kiện gốc | → chuẩn |
|---|---|---|
| PayOS | `code = "00"` và `success ≠ false` / còn lại | `payment.received` / `payment.failed` |
| SePay | `transferType = in` (hoặc thiếu) / `out` | `payment.received` / `payment.sent` |
| Stripe | `payment_intent.succeeded` / `.payment_failed` / `charge.refunded` / khác | `payment.received` / `.failed` / `.refunded` / `stripe.<type>` (`normalized:false`) |
| GitHub | `push` | `repo.push` |
| GitHub | `pull_request` | `repo.pull_request.<action>` (closed + merged → `.merged`) |
| GitHub | `issues` | `repo.issue.<action>` |
| GitHub | khác (`ping`, `release`…) | `github.<event>[.<action>]` (`normalized:false`) |

`payment.*` và `repo.*` là không gian **dành riêng**: sai khuôn → lỗi normalize vĩnh viễn, không đẩy dữ liệu sai hình dạng ra ngoài.

> **Sự kiện nghiệp vụ** (đơn đã trả, trả thiếu, không khớp mã đơn) **thuộc Shop**, không phải Hub — BB-1. Hub không có `orderCode`: mã đơn nằm trong `data.memo`/`data.reference`, Shop tự tìm.

---

## 12. Kịch bản demo (thứ tự trình bày)

> **Thứ tự trình bày CHÍNH THỨC đã chuyển sang SPEC-verification §9.1** (ba hồi, 14 bước — `verify/demo/steps.yaml`,
> tập dượt bằng `npm run demo:rehearse`, danh sách trước giờ bảo vệ `verify/demo/PREFLIGHT.md`). Bảng dưới giữ làm
> nguồn của **hồi 2** ("gãy rồi tự lành" — bước 5–9); mâu thuẫn về thứ tự thì `steps.yaml` thắng.
>
> Mở màn bằng cảnh hệ thống **gãy rồi tự lành** — đừng mở bằng mua hàng.

| # | Kịch bản | Chứng minh |
|---|---|---|
| **1** | k6 bắn 500 req/s → RabbitMQ UI queue phình → `--scale hub-worker=5` → Grafana tụt | **Chịu tải, scale ngang** |
| **2** | `docker kill hub-worker` giữa chừng → restart → 0 message mất | Manual ack, at-least-once |
| **3** | Tắt Shop → tạo giao dịch → dashboard `RETRYING` → bật lại → tự giao | Retry, chịu lỗi |
| **4** | Đích lỗi liên tục → circuit **OPEN** → vào **DLQ** → bấm **Replay** | Circuit breaker, DLQ, replay |
| 5 | Mua hàng PayOS **thật** 2.000đ → đơn tự PAID, Telegram báo | End-to-end thật |
| 6 | SePay Test Mode: chuyển **thiếu tiền** / **sai mã đơn** | Xử lý nghiệp vụ biên |
| 7 | GitHub "Redeliver" cùng một webhook 3 lần → xử lý 1 lần | Idempotency |
| 8 | `curl` sai chữ ký → 401, hiện trong log `REJECTED` | Bảo mật |
| 9 | Push code GitHub → Discord báo commit | Hub đa nền tảng |

---

## 13. Chỉ tiêu (phải ĐO, không được chép)

| Chỉ số | Mục tiêu | Đo bằng |
|---|---|---|
| p95 ingest | < 100ms | k6, gọi **trực tiếp** hub-api (**không qua tunnel**) |
| p95 end-to-end | < 1s khi đích khoẻ | `raw_events.received_at` → `delivery_attempts.created_at` |
| Throughput ingest | ≥ 500 rps | k6 |
| Mất sự kiện khi kill worker | **0%** | đếm `deliveries` trước/sau |
| Xử lý trùng khi gửi lặp | **0%** | đếm `delivery_attempts` |

> Ghi kèm **cấu hình máy** vào báo cáo. Số bịa là chỗ hội đồng bắt chết.

---

## 14. Cạm bẫy đã biết (mỗi cái ăn nửa ngày nếu không đề phòng)

| # | Bẫy | Phòng |
|---|---|---|
| 1 | **HMAC sai byte** — Nest parse JSON trước khi lấy raw body → chữ ký sai 100%, log không nói gì | `{ rawBody: true }` **Ngày 1**; viết unit test verify với fixture thật ngay |
| 2 | **Tunnel đổi URL** mỗi lần restart → provider trỏ vào hư không | cloudflared **named tunnel**, URL cố định, cấu hình Ngày 1 |
| 3 | **RabbitMQ `PRECONDITION_FAILED`** — declare queue với `x-message-ttl` khác lần trước → app không lên | Topology **một chỗ duy nhất** `libs/messaging/topology.ts`; đổi tham số thì xoá queue trước |
| 4 | **PayOS confirm webhook** — lúc đăng ký URL, PayOS bắn request kiểm tra đòi 200; endpoint chưa có adapter → trả 401 → đăng ký fail | Đăng ký PayOS **sau** khi adapter chạy (Ngày 5) |
| 5 | `processed_messages` phình vô hạn | Job cleanup > 7 ngày, có từ Ngày 4 |
| 6 | k6 bắn qua tunnel → đo ra độ trễ của Cloudflare, không phải của hub | Load test **localhost** |

---

## 15. Câu hỏi hội đồng — câu trả lời chốt

**Q: Tại sao không xử lý luôn trong request mà phải qua hàng đợi?**
Provider yêu cầu phản hồi nhanh (GitHub ~10s). Gọi Telegram ngay trong request mà đích chậm → provider timeout → gửi lại → trùng. Hàng đợi tách *nhận* khỏi *xử lý*: ingest luôn nhanh, và hai phần scale độc lập.

**Q: Tại sao dùng cả Redis lẫn RabbitMQ?**
RabbitMQ = giao message tin cậy (ack, retry có độ trễ, DLQ, routing). Redis = bộ nhớ nhanh độ trễ thấp (đường tắt chống trùng, rate limit nguồn + đăng nhập, circuit breaker + probe HALF_OPEN, throttle chiều ra, khoá cleanup, pub/sub cho Socket.IO + đồng bộ Bloom filter email). Bổ trợ, không thay thế.

**Q: Làm sao đảm bảo không mất sự kiện?**
Transactional Outbox + publisher confirms + manual ack + đối soát PayOS. Và: **không bao giờ ACK trước khi COMMIT** (BB-3).

**Q: Nếu Redis sập?**
Trọng tài idempotency nằm ở Postgres (BB-2) nên vẫn **đúng**, chỉ **chậm hơn**. Rate limit và circuit breaker chuyển fail-open kèm cảnh báo — với một hub, nhận thừa còn hơn mất webhook thật.

**Q: Khác gì Zapier/n8n?**
Zapier/n8n bán **trình dựng workflow kéo thả**. Đề tài này tập trung vào **độ tin cậy của tầng webhook** — xác thực, chống trùng, retry có tầng, DLQ, đối soát, quan sát — cho các nền tảng Việt Nam (PayOS, SePay).

**Q: Thêm nền tảng mới thì sao?**
Viết một class implement `ProviderAdapter`, đăng ký vào registry. Không sửa ingest, worker, hay DB. *(Có số liệu thật: adapter #2 mất X giờ, #3 mất Y giờ.)*

**Q: Tại sao Demo Shop là service riêng?**
Vì Hub là hạ tầng generic (BB-1). Nếu Hub biết `orderCode` thì nó không còn là webhook hub, nó là dịch vụ đối soát thanh toán. Tách ra còn cho phép Hub **được kiểm chứng bằng chính một client độc lập của nó**.

---

## 16. Đối chiếu với Svix (sản phẩm thương mại cùng lĩnh vực)

[Svix](https://svix.com) là webhooks-as-a-service thương mại. Đối chiếu để **định vị**, không phải để chạy theo: Svix có đội ngũ nhiều năm, đề tài này có 14 ngày. Bảng dưới là phần **"so sánh với giải pháp hiện có"** của báo cáo.

| Tính năng Svix | Ta | Chi tiết |
|---|:---:|---|
| **Security** — signed payloads, secret rotation, SSRF, replay, forged events | ✅ **Ngang, một số điểm hơn** | Ký Standard Webhooks ✓ · xoay secret **cả inbound lẫn outbound** ✓ · chống replay theo timestamp 5' ✓ · `timingSafeEqual` ✓ · SSRF **có pin IP chống DNS rebinding + chặn redirect** (§7.3) — mức đa số triển khai bỏ qua |
| **Automatic & Manual Retries** | ✅ Ngang | 5 tầng TTL tự động qua DLX + Replay tay đơn lẻ/hàng loạt từ DLQ, có `attempt_generation` |
| **Event Filtering** | ✅ Ngang | `subscriptions.event_types[]` — đúng phạm vi Svix quảng cáo (lọc theo loại sự kiện). Lọc theo *nội dung payload* đã cắt có chủ đích (ADR-011) |
| **Logs and Monitoring** | ✅ Ngang | `raw_events` · `events` · `deliveries` · `delivery_attempts` (status code, duration, body cắt 2KB) · Live Events · Event Detail · Grafana + `/metrics` (§8) |
| **Development Experience** | ✅ Ngang | Gửi thử từ Destinations · Send Example payload mẫu · Replay · Inspect Raw/Normalized/Deliveries |
| **Throttling** | ✅ Ngang | Rate limit **inbound** per source + **outbound** per destination, cửa sổ cố định (§5.4b) |
| **Multi-tenancy** | ✅ Kiến trúc có | `tenant_id` trên 5 bảng + guard ở tầng repository (§6.0). Chạy 1 tenant, kiến trúc không cản trở nhiều tenant |
| **Advanced Endpoints** — Webhook, Polling, FIFO, S3/Azure/GCS, EventBridge | 🟡 Một phần | Có **Webhook · Polling · Telegram · Discord**. Thêm sender mới = một class, cùng pattern với `ProviderAdapter`. **FIFO không làm** — lý do bên dưới |
| **Payload Transformations** | ⚫ **Cố tình không** | Ta có template `{{path}}`. Svix chạy **JS người dùng viết**, tức là bài toán **thực thi code không tin cậy**: sandbox, timeout, giới hạn bộ nhớ, chống thoát sandbox. Đó là một đề tài riêng, không phải một tính năng |
| **Multi-region** | ⚫ **Cố tình không** | Kiến trúc **không cản trở** — `hub-api`/`hub-worker` stateless, toàn bộ state ở PostgreSQL/Redis/RabbitMQ. Nhưng multi-region là bài toán **replication + data residency + routing theo vùng**, không phải bài toán **độ tin cậy của tầng webhook** — trọng tâm đề tài |

### Tại sao KHÔNG làm FIFO ordering (câu trả lời phải học thuộc)

FIFO đòi **single-flight theo partition key**: trong mỗi key chỉ được một message đang xử lý, và khi message đó phải retry thì mọi message cùng key phải **chờ** — nếu không thì thứ tự vỡ.

Điều đó **mâu thuẫn trực tiếp** với việc scale worker ngang và với retry có độ trễ — chính hai thứ đề tài này đang chứng minh. Chọn một trong hai, không thể có cả hai bằng cùng một topology.

> Đây là ranh giới có chủ đích, không phải thiếu sót. *"Không làm vì nó mâu thuẫn với luận điểm chính"* là câu trả lời mạnh hơn nhiều so với *"chưa kịp làm"*.

### Định vị

> Svix bán **hạ tầng webhook đa vùng cho SaaS quốc tế**.
> Đề tài này làm **tầng webhook tin cậy cho các nền tảng Việt Nam (PayOS, SePay)** — trọng tâm là không mất sự kiện, không xử lý trùng, tự phục hồi và quan sát được, với ba cơ chế xác thực khác nhau trên ba nguồn thật.

---

## 17. Project · API key · kết nối — hub là hạ tầng dùng chung (đa service, ADR-038..041, ADR-071..082)

| Khái niệm | Trong code | Ghi chú |
|---|---|---|
| **Project** = biên cô lập | `hub.projects`; cột `tenant_id` ở mọi bảng GIỮ TÊN, nghĩa là `project_id` | Không project nào đọc/ghi được dữ liệu project khác, kể cả biết UUID (repo + khoá ngoại ghép subscription→đích) |
| **Service** = một API key | `hub.api_keys` (sha256, `key_prefix` 12 ký tự), scope `publish:events` · `read:events` · `manage:endpoints` · `manage:sources` · `read:unverified` (chỉ owner cấp), `readTypes` | Key thô trả **một lần** lúc tạo; revoke chỉ ngắt đúng service đó |
| **Connection string** | `hubs://<key>@<host>/<project>` (`hub://` cho http local) | `HUB_PUBLIC_URL`; SDK parse |
| Console (người dùng) | `/api/v1/projects`, `/api/v1/projects/:id/keys`; `?projectId=` đọc ở **một** guard `ProjectScopeGuard` (luật `resolveProjectScope`: tồn tại + là thành viên, hoặc operator — HTTP và vé socket dùng chung). `GET /api/v1/projects?include=stats` (trang "Tất cả dự án", ADR-235): mỗi project kèm `stats` chỉ gồm số đếm, một lượt đọc qua escape hatch `memberProjectStatsAcrossTenants` / `operatorProjectStatsAcrossTenants` (gate `project-stats-cross-tenant`), 0 lệnh Redis | Cookie phiên (`SessionGuard`, §7.4) |
| API cho service | `/v1/p/:project/{me, events (POST/GET), endpoints, endpoints/:id/verify, subscriptions, sources, sources/:id/inspect}` | `ApiKeyGuard` + `@RequireScope`; lỗi đầu vào 422 có tên trường |

```
service ──POST /v1/p/cafe/events──▶ ApiKeyGuard ─▶ persistAccepted (raw_events + outbox, cùng TX) ─▶ 202
                                                   (cùng lõi với /hooks — ADR-074; SET NX Redis SAU COMMIT)
bên thứ ba ──/hooks/generic/<key>──▶ GenericAdapter (cấu hình theo source) ─▶ cùng đường ingest
worker ──normalize──▶ subscription khớp type (wildcard) VÀ sourceIds ─▶ chỉ đích VERIFIED ─▶ ký Standard Webhooks
service ◀──push──  hoặc  ──GET /v1/p/cafe/events?after=<cursor>&wait=20──▶ (polling A)
```

- **SDK** `@hub/sdk` (`libs/hub-sdk`): `createHubClient(HUB_URL)`, `publish`, `poll`, `endpoints.ensure` (idempotent), `verifyWebhook`, `challengeResponse`; 0 dependency runtime, key bị che khi log (ADR-081).
- **Shop** là service thật: tự `ensure` endpoint + subscription `payment.received` lúc khởi động; seed không tạo đích Shop.
- **Noisy neighbor**: hướng A — `DELIVERY_TIMEOUT_MS` (1000–10000) + circuit breaker; số đo và hướng semaphore ở `docs/DEMO-MULTI-PROJECT.md` §5 (ADR-078).
- **Chế độ lắng nghe**: `GET …/sources/:id/inspect` chẩn đoán raw_event đã lưu (`missing_header` + tên header ứng viên, `signature_mismatch`, `missing_idempotency_key`, `mapping_field_missing`…), không bao giờ trả giá trị (ADR-080).
- Demo hai project `cafe`/`bookstore`: `docs/DEMO-MULTI-PROJECT.md`, `scripts/demo-multi-project.sh`.

## 18. Trải nghiệm dev — `hub listen`, lỗi có hướng dẫn sửa, Quickstart (ADR-055, ADR-133, ADR-134, ADR-136)

**`hub listen` = polling (A) + ký phía client. Không thêm hạ tầng server nào** — không WebSocket, không tunnel, không route mới
ngoài `after=latest`. Đây là ứng dụng trực tiếp của quyết định polling (§8.1):

```
laptop dev:  hub listen ──GET /v1/p/cafe/events?after=<cursor>&wait=20──▶ hub-api (long-poll, 0 lệnh Redis)
                 │  với từng event (thứ tự cursor): body = toWebhookBody(event)   ◀── CÙNG hàm với WebhookSender
                 │  ký Standard Webhooks bằng secret phiên (whsec_…)
                 └──POST──▶ http://localhost:3000/webhooks  (app của dev; mặc định CHỈ localhost/127.0.0.1/::1/host.docker.internal)
```

- **Parity:** `toWebhookBody` (`libs/common/src/webhook-body.ts`) là nguồn duy nhất của phong bì webhook — push thật và
  `listen` cho body **byte-identical** (UX9). Parity là của **phong bì** (body + chữ ký), KHÔNG của bộ lọc subscription
  (M-2 review DX-A): `listen` không biết subscription → forward mọi event key đọc được (không áp `eventTypes`/`sourceIds`
  đã ghim) và không có `renderedContent`. Lọc local bằng `--types`; handler vẫn phải tự kiểm `source`/`sourceId`.
- **`after=latest` có trần:** tối đa 10 lô × 1000 event chưa cấp cursor mỗi request; còn tồn → 503 `service_unavailable` +
  `Retry-After` (CLI tự thử lại, bỏ cuộc sau 10 lần kèm `fix`) (M-1). **Mỗi lô là một transaction riêng** (R2-M1, ADR-145):
  advisory lock theo tenant chỉ giữ trong một lô và commit ngay — không có tx dài chạm timeout 5 s của Prisma, poller cùng
  project chỉ chờ một lô.
- **Chỉ đọc:** `listen` không tạo delivery, không chạm endpoint/circuit breaker; không retry (cursor tiến kể cả khi app local
  lỗi); hub 5xx/mất mạng → backoff 1/2/5 s. Hub không gọi được `localhost` của dev (SSRF guard + NAT) — `listen` đi chiều ngược lại.
- **`hub trigger <type>`**: mẫu kiểu chuẩn (`canonicalSample`, cạnh validator catalog) → `POST /events` → `validateCanonical` + đường ingest bình thường.
- **Lỗi có hướng dẫn sửa:** `/v1/p/*` và `/api/v1/*` trả `{error, message, fix, docsUrl, requestId}` + header `x-request-id`
  (catalog `libs/common/src/errors/catalog.ts`, giải thích tiếng Việt `docs/ERRORS.md`); lỗi lạ → `internal_error` không lộ
  chi tiết, log đủ theo `requestId`. Challenge endpoint thất bại kèm `verificationFix` (`ssrf_blocked` → URL công khai khi
  deploy, `hub listen` khi local). `/hooks/*` giữ định dạng ack của provider.
- **Quickstart:** `docs/QUICKSTART.md` (5 bước) + `examples/quickstart-node` (34 dòng). Độ trễ `listen` đo local: p50 ≈ 0,6 s,
  p95 ≈ 1,7 s (vòng long-poll truy vấn lại mỗi 1 s + normalize).

## 19. Kết nối provider — hub tự đăng ký URL ingest (biến thể A, ADR-138, ADR-142, ADR-146)

Console có hai nút "một bước" thay cho làm tay ở hai đầu:

- **Tạo endpoint webhook** (`POST /api/v1/endpoints`): hub sinh `whsec_` (hiện MỘT lần), challenge, tạo subscription — lõi `EndpointService` dùng chung với `/v1/p/:project/endpoints`. Thứ tự: TX tạo PENDING + subscription → COMMIT → challenge ngoài tx → ghi kết quả.
- **Kết nối provider** (`POST /api/v1/sources/connect`): năng lực tuỳ chọn `adapter.connector?` (PayOS `confirm-webhook`; Stripe `webhook_endpoints` — KN4). Lõi chỉ đọc `connector.spec` (ô form, trường nào là secret ký, có phải xác nhận ghi đè không), không `if (provider === …)`.

**Thứ tự cố định (lời giải cạm bẫy 4):**

```
1. TX: Source + SourceSecret (secret ký dev nhập, vd checksumKey) + source_connections PENDING + audit  → COMMIT
2. NGOÀI TX: connector.connect(ingestUrl = HUB_INGEST_PUBLIC_URL (thiếu thì HUB_PUBLIC_URL, ADR-211)/hooks/<provider>/<sourceKey>)
      ↳ provider bắn request kiểm tra vào ingest NGAY lúc này → source phải tồn tại, verify được, trả 200
3. TX: CONNECTED + display (+ SourceSecret do provider sinh) | FAILED + last_error/last_fix (source giữ lại, "Thử lại")
```

Đảo 1 và 2 thì provider gọi vào source chưa tồn tại (probe P-KN2 làm `[KN:U8]` đỏ). Credentials provider **được lưu** (`source_connections.credentials_encrypted`, AES-256-GCM `MASTER_KEY`, RLS + FORCE, chỉ ghi — không route nào trả, audit/log chỉ tên trường, nút "Xoá credentials"); an toàn ngang `MASTER_KEY` (ADR-138). Base URL provider tường minh (`connectorBaseUrl(spec)`): production luôn URL cứng; `*_FAKE_BASE_URL` chỉ ngoài production (production có → không khởi động). `HUB_PUBLIC_URL` localhost / IP nội bộ → 422 `public_url_required`, không gọi provider. PayOS chỉ một URL/kênh → bắt buộc `acknowledgeOverwrite: true`; request kiểm tra của PayOS (bộ mẫu cố định của tài liệu: `orderCode 123` + `description "VQRIO123"` + `reference "TF230204212323"`, khớp đủ cả ba, sau verify) → `payos.webhook_test`, `normalized:false`, `probe:true` (KQ1, ADR-159). Cột `events.probe`: lõi LƯU event (console thấy) nhưng KHÔNG định tuyến (0 delivery, kể cả subscription `*`) và polling KHÔNG trả; chỉ adapter đặt cờ, lõi không hỏi provider.

## 20. Cô lập tài nguyên — hạn mức dung lượng theo project (QT, ADR-182..187, 189, 190)

Cô lập **dữ liệu** (A không đọc được B) đã có ba lớp: `TenantScopedRepository`, RLS `FORCE` (role `hub_app NOBYPASSRLS`),
test `rls-db.spec.ts`. Cô lập **tài nguyên** (noisy neighbor: một project lấp đầy ổ chung thì INSERT của mọi project lỗi)
là lớp thứ tư:

| Lớp | Chặn gì | Ở đâu |
|---|---|---|
| Rate limit theo source (EG3) + hộp phạt (EG2) | tốc độ | đường nóng ingest, 1 `EVAL` |
| Trần `SOURCE_LIMIT_PER_PROJECT=20` (QT9) | N × 100 req/phút | tạo source, khoá đếm trong transaction |
| Hạn mức dung lượng (QT1–QT7) | ổ Postgres chung | đo trong worker, khoá chiều ghi ở bước 2q |
| Chốt toàn cục `DB_DISK_BUDGET_MB × 80%` | cấp vượt hạn mức | cảnh báo operator `hub.storage_near_full` |

- **Đo** (ADR-183): ingest cộng `rawBody.length` vào bộ gộp lưu lượng EG4 (+0 DB, +0 Redis); worker tính
  `used = mốc + bloat_factor × Σ byte sau mốc − đã giải phóng` mỗi 60s (một truy vấn gộp), hiệu chỉnh bằng quét thật mỗi 24h.
- **Khoá** chỉ chiều ghi mới (507 `project_storage_full` ở bước 2q, trước verify/rate limit; ADR-182/189): giao event đã
  COMMIT, polling, dọn luôn chạy. Source "Giữ lâu" (cờ user tự gắn — hub không đoán nghiệp vụ, BB-1) còn nhận tới 110%.
- **Lối thoát** (ADR-184/186/187): "Dọn" (bỏ nội dung, giữ dòng gầy — BB-2 còn) hoặc "Xoá hẳn" (mất chống trùng); mức quan
  trọng là hàm thuần trên tín hiệu chung (trạng thái giao, tuổi, cờ user); gợi ý qua interface `CleanupAdvisor` với hàng rào
  an toàn nằm ngoài advisor; dọn tự động theo policy user đặt. `audit_logs` không bao giờ bị dọn.
- **Cảnh báo** (ADR-190): luật `project.storage_*` có `audience: owners+operator` — owner thấy ở chuông/banner/trang Cảnh báo
  của project mình, nhận email theo nấc; webhook `hub.project.storage` qua outbox như mọi event (vẫn phát khi LOCKED).
- **Cờ an toàn** (E5): `STORAGE_LOCK_ENABLED` / `STORAGE_AUTO_CLEAN_ENABLED` mặc định 0 ở production — checklist bật ở
  `DEPLOYMENT.md` §4.3.

## Tham khảo

PayOS https://payos.vn/docs · SePay https://developer.sepay.vn · SePay Test Mode https://docs.sepay.vn/test-mode.html · GitHub Webhooks https://docs.github.com/en/webhooks · Standard Webhooks https://www.standardwebhooks.com · CloudEvents https://cloudevents.io · RabbitMQ DLX https://www.rabbitmq.com/docs/dlx · Transactional Outbox https://microservices.io/patterns/data/transactional-outbox.html

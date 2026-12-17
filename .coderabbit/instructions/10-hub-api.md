---
id: hub-api
name: hub-api (ingest)
paths:
  - "apps/hub-api/src/**"
exclude:
  - "**/*.spec.ts"
---
Đường ingest: verify chữ ký trên `body_raw` bằng `timingSafeEqual` -> ghi PG trong transaction -> `COMMIT` -> mới Redis `SET NX` -> mới trả 2xx. Báo lỗi nếu: trả 2xx/ACK trước COMMIT; Redis ghi trước COMMIT; dùng Redis làm nguồn quyết định trùng thay vì ràng buộc unique ở PG; thiếu `rawBody`; khoá chống trùng ngẫu nhiên; truy vấn DB không qua `TenantScopedRepository`; `if (provider === ...)` trong lõi; thêm lệnh Redis vào đường nóng; lộ secret/whsec trong log hay response; lỗi không theo khuôn `{error, message, fix, docsUrl, requestId}`. Với endpoint /v1/p/:project/*, kiểm API key và project scope.

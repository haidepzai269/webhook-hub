---
id: database-tenant
name: libs/database (RLS, tenant)
paths:
  - "libs/database/**"
exclude:
  - "**/dist/**"
  - "**/*.spec.ts"
---
Mọi bảng nghiệp vụ phải có `tenant_id` (BB-5) và RLS; migration mới thiếu `tenant_id`/policy là lỗi. `TenantScopedRepository` không được có đường thoát query không scope; không thêm phương thức raw bỏ qua tenant. Migration: an toàn khi chạy trên dữ liệu có sẵn, có lock/độ dài hợp lý, dùng `DIRECT_URL`; không phá ràng buộc unique phục vụ idempotency (BB-2). Credentials provider phải lưu mã hoá.

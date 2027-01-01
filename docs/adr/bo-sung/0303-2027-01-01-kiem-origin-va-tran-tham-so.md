# Bổ sung ADR-303 (2027-01-01) — `/mcp` CÓ kiểm `Origin`

Câu "Không kiểm header `Origin`" ở mục Đánh đổi không còn đúng: MCP Streamable HTTP bắt buộc server kiểm `Origin`. **Request không có `Origin`** (client không phải trình duyệt) đi như cũ; **có `Origin`** thì phải đúng một origin trong `WEB_PUBLIC_URL` / `CORS_ORIGINS` (cùng nguồn với CORS, không thêm biến môi trường), không thì 403 `forbidden` — kể cả khi token đúng. Chưa cấu hình origin nào thì mọi request có `Origin` bị từ chối (chặt hơn CORS `*` của route khác). Kiểm trong `McpTokenGuard`, trước xác thực token.

Cùng đợt: `list_deliveries`/`list_dlq` quảng bá `limit` tối đa 50 đúng bằng trần của console (trước ghi 200 rồi cắt lặng lẽ); `eventId`/`before`/`after` và `reason` của replay chứa ký tự NUL trả 400 `bad_request` ở cả console lẫn MCP (trước là 500 hoặc lỗi Postgres).

# ADR-303 — MCP tại `/mcp`: không trạng thái, công cụ gọi chính handler console (2027-01-01)

**Vấn đề:** Agent cần đọc dữ liệu hub qua MCP (SPEC-mcp-agent CAP-3/CAP-4), không thấy nhiều hơn console cho cùng vai trò, trên một instance Render free (ngủ, khởi động lại) và không thêm lệnh Redis.

**Chọn:** `McpController` trong `hub-api` dùng `@modelcontextprotocol/sdk`, Streamable HTTP **không session**: mỗi POST một `McpServer` + transport, trả JSON; GET/DELETE 405; batch JSON-RPC 400. Guard riêng `McpTokenGuard` (chỉ `Bearer whp_`, 401 `invalid_token`). Mỗi công cụ: `assertTokenOperation` → `resolveProjectScope` + `assertScope` (scope đọc từ `@RequireScope` của handler) → **gọi chính method của `ApiController`/`ProjectsController`** → `redactSecrets`, nên không có truy vấn hay bộ lọc secret thứ hai. Lỗi dùng khuôn `{error,message,fix,…}` của hub, `fix` cho `not_found`/`missing_scope` viết lại cho agent; tham số lạ bị từ chối (`strictObject`).

**Đánh đổi:** Không SSE/notification/resumability. Controller bị gọi trực tiếp nên guard/interceptor gắn trên handler KHÔNG tự chạy — thêm lớp lọc mới cho route console thì phải thêm ở `mcp-tools.ts` (test so khớp MCP = REST bắt lệch). Không kiểm header `Origin` (xác thực bằng Bearer tường minh, không có thông tin ngầm để DNS rebinding lợi dụng). Chưa có rate limit riêng cho `/mcp`.

# ADR-307 — Công cụ MCP xoá và lưu trữ: gọi handler console, đánh dấu destructive (2027-01-01)

**Vấn đề:** Agent cần xoá/lưu trữ source, đích, subscription như console (SPEC-mcp-agent CAP-9). Lưu trữ không hoàn tác được, và `archive_source` đòi thêm `manage:endpoints` đọc từ `req.principal.scopes` — thứ chỉ `ProjectScopeGuard` gắn, mà `/mcp` gọi thẳng method.

**Chọn:** Năm công cụ trong `mcp-tools-remove.ts`, mỗi cái gọi chính handler `ApiController` (cùng 409, cascade, audit kèm token, `withFkGuard`). Đã rà route: ngoài `SessionGuard`/`ProjectScopeGuard`, `TokenAuditInterceptor`, `RedactSecretsInterceptor` không có guard/pipe nào khác; kiểm id và `reason` (NUL, cắt 2000) nằm trong handler. Mọi công cụ theo project nhận một BẢN SAO principal mang scope của đúng project đang gọi. Annotation `destructiveHint: true`; mô tả công cụ lưu trữ ghi `IRREVERSIBLE`. Không có công cụ xoá project.

**Đánh đổi:** Không thêm tham số xác nhận riêng: console chỉ xác nhận ở giao diện, ở MCP việc hỏi người dùng thuộc về client (annotation). Token toàn quyền gỡ được đúng như người dùng đó gỡ trên console; nội dung sự kiện của bên thứ ba có thể xúi agent, giảm nhẹ bằng token chỉ đọc và bước duyệt lệnh của client. Không thêm lệnh Redis.

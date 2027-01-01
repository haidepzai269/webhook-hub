# ADR-304 — Công cụ ghi MCP: `replay_delivery` gọi chính handler console, mức đọc/ghi lấy từ decorator của handler (2027-01-01)

**Vấn đề:** Agent cần gửi lại lần giao lỗi (SPEC-mcp-agent CAP-5) đúng như nút Replay: cùng quyền, cùng audit kèm token, cùng chống trùng, không thêm lệnh Redis. `/mcp` gọi thẳng method của controller nên guard/interceptor của route không tự chạy.

**Chọn:** `replay_delivery` gọi `ApiController.replayDelivery`. Mức đọc/ghi của mọi công cụ theo project đọc từ `@AllowPersonalToken` và scope từ `@RequireScope` của handler (thiếu một trong hai thì `buildMcpServer` ném lỗi). Đã rà route replay: ngoài `SessionGuard`/`ProjectScopeGuard` (tương ứng với xác thực token, `resolveProjectScope`, `assertScope`), `TokenAuditInterceptor` (`runWithPersonalToken`) và `RedactSecretsInterceptor` (`redactSecrets`) không còn lớp nào khác. Nhánh ghi `operator.access` không áp dụng vì token không bao giờ là operator. Công cụ khai `readOnlyHint: false`, `openWorldHint: true` (gửi HTTP ra đích).

**Đánh đổi:** Không thêm rate limit hay bước xác nhận riêng cho agent: ai cầm token toàn quyền replay được tối đa như console (từng lần giao, chỉ bản `DEAD` mới nhất). Nội dung do bên thứ ba gửi có thể xúi agent replay; giảm nhẹ bằng token chỉ đọc và bước duyệt lệnh của client. `replay-bulk` không đưa vào MCP.

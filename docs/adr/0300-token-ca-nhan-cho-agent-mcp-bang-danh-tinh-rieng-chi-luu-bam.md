# ADR-300 — Token cá nhân cho agent MCP: bảng danh tính riêng, chỉ lưu băm (2026-12-27)

**Vấn đề:** Agent MCP cần một thông tin xác thực gắn NGƯỜI (đi qua mọi project theo vai trò của họ), có hạn và thu hồi được; API key `hk_` gắn một project, không hạn (SPEC-mcp-agent CAP-1/CAP-2).

**Chọn:** Bảng `hub.personal_access_tokens` thuộc tầng danh tính (không `tenant_id`, không RLS, chỉ qua `IdentityRepository`, thêm vào gate BB-5). Token `whp_` + 32 byte ngẫu nhiên, DB chỉ giữ sha256 + 12 ký tự đầu; mức `read`|`full`; hạn 30/90 ngày hoặc NULL (phải gửi `null` tường minh); tối đa 20 token còn sống/người (advisory lock); audit `auth_audit` không chứa token; `scrubSecrets` che `whp_…`; "nhận lại tài khoản" (ADR-121) thu hồi mọi token.

**Đánh đổi:** Đổi/đặt lại mật khẩu và logout-all KHÔNG thu hồi token (như PAT của GitHub) — người dùng tự thu hồi. Token vĩnh viễn được phép theo spec. Danh sách trả mọi token (kể cả đã thu hồi), chưa phân trang.

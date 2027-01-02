# ADR-301 — Trang token cá nhân ở tầng tài khoản `/tokens`, cho mọi người đăng nhập (2026-12-27)

**Vấn đề:** Token MCP gắn người, không gắn dự án; console cần một chỗ tạo/thu hồi (story 3 SPEC-mcp-agent).

**Chọn:** Trang `/tokens` cùng khuôn ADR-237 (menu tài khoản, không sidebar dự án), hiện cho mọi người đã đăng nhập; lệnh `claude mcp add` dựng từ `NEXT_PUBLIC_HUB_API_URL`; token thô chỉ sống trong state của hộp thoại.

**Đánh đổi:** `viewer` cũng tạo được token "Toàn quyền" nhưng server chặn ghi theo vai trò (CAP-2); đóng nhầm hộp là phải thu hồi và tạo lại.

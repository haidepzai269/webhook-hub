# MCP server cho agent trên Webhook Hub (bản nháp, tạm gác)

Trạng thái: **ý tưởng đã ghi, thiết kế CHƯA được duyệt, chưa có code.** Ngày ghi: 2026-12-27.

## Đã chốt với người dùng
- Phân quyền token: chỉ đọc lỗi, hoặc toàn quyền tự setup như người (tương tự Render).
- Token có hạn: 30 ngày, 90 ngày, hoặc vĩnh viễn.
- Token gắn với **tài khoản**, không theo từng project.

## Đề xuất, chờ duyệt
- MCP server (Streamable HTTP) đặt trong `hub-api` tại `/mcp`, xác thực `Authorization: Bearer <token>`.
  Phương án bị loại: gói npm chạy stdio (thêm bước publish và cài đặt).
- Token tạo trong console, hiện một lần, lưu bản băm, thu hồi được (bảng mới ở tầng danh tính, không theo tenant).
- Chỉ đọc: chặn mọi thao tác ghi. Toàn quyền: bằng vai trò của người đó trong từng project (`ROLE_SCOPES`).
- Token không được: tạo token khác, đổi mật khẩu, quản lý thành viên, dùng quyền operator.
- Đi qua cùng lớp kiểm quyền với console (`SessionGuard`/`resolveProjectScope`), không có luật thứ hai (BB-5).
- Công cụ đọc: project, tổng quan, sự kiện + chi tiết, lần giao, DLQ, source, đích, đăng ký.
- Công cụ ghi: replay; tạo project, source, endpoint, đăng ký; bật/tắt đăng ký. Bản đầu không xoá hẳn;
  nối PayOS vẫn làm trong console (khoá bí mật không đi qua agent).
- Không đụng Redis.
- Test chính: token chỉ đọc không ghi được; token hết hạn/thu hồi trả 401; không thấy project của người khác.

## Thứ tự giao
1. PR 1: token + `/mcp` + công cụ đọc + replay.
2. PR 2: công cụ setup.

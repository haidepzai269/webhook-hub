# ADR-308 — Thăng cấp admin thu hồi mọi token cá nhân (2027-01-01)

**Vấn đề:** ADR-289 thu hồi phiên khi thăng cấp admin vì phiên mở trước đó (kể cả từ đăng nhập Google/GitHub, vốn bị cấm với admin) không được theo người sang tài khoản admin. Token `whp_` cũng là thứ phát ra từ một phiên như vậy, có thể vĩnh viễn, và sống tiếp dù phiên đã bị thu hồi. Token không mang quyền admin (ADR-302) nhưng vẫn mang quyền thành viên của một tài khoản nay là admin.

**Chọn:** `promoteOperator` và `ensureOperator` thu hồi token cá nhân CÙNG transaction và cùng chỗ với phiên (`revokeCredentialsOnPromotion`), chỉ khi thật sự thăng cấp. Đua với tạo token: `POST /me/tokens` lấy `FOR SHARE` dòng user rồi kiểm lại phiên, nên hoặc commit trước (bị thu hồi) hoặc 401. Token tạo SAU khi đã là admin (đăng nhập bằng mật khẩu) vẫn được, vẫn không có quyền admin; mọi route chỉ-admin trả 403 `token_not_allowed`.

**Đánh đổi:** Agent của người vừa được thăng cấp ngừng chạy tới khi họ tạo token mới; không ghi dòng `token.revoked` từng token (giống thu hồi phiên). SPEC-mcp-agent được bổ sung dòng tương ứng.

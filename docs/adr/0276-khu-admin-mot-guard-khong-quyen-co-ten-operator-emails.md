# ADR-276 — Khu admin: một guard, không quyền có tên; `OPERATOR_EMAILS` chỉ thăng cấp (2026-12-23)

**Vấn đề:** khu `/admin/*` cần cửa quyền, và Admin muốn nhiều admin mà không mở API/nút nào cấp quyền.

**Chọn:** mọi controller khu admin đặt `@UseGuards(SessionGuard, OperatorGuard)` ở cấp lớp (test `admin-guard-coverage` tìm controller trên đĩa và gọi thật); chỉ phân biệt admin / không admin. Thêm admin bằng env `OPERATOR_EMAILS` (seed và lúc hub-api khởi động): chỉ user có sẵn, đã xác minh email, đã có `password_hash` (OAuth bị chặn với admin nên user chỉ-OAuth sẽ bị khoá ngoài); không bao giờ tự giáng cấp.

**Đánh đổi:** không chia quyền nhỏ (hỗ trợ / billing) được; bỏ một admin phải sửa DB có chủ đích; danh sách env chỉ có hiệu lực sau lần khởi động kế tiếp.

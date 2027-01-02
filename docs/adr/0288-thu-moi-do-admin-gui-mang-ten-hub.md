# ADR-288 — Thư mời do admin không-thành-viên gửi mang tên hub (2026-12-24)

**Vấn đề:** ADR-277 che `invitedBy` ở danh sách lời mời nhưng thư mời vẫn mang tên hiển thị của admin, người nhận (và qua họ, owner) biết admin nào đã vào project.

**Chọn (chủ đề tài duyệt):** `viaOperator` → người mời trong thư là `Webhook Hub`; thành viên thật (kể cả đang là admin) giữ tên mình. `email_tokens.invited_by` vẫn là id thật (accept kiểm quyền người mời).

**Đánh đổi:** Người nhận không biết hỏi ai nếu thấy lời mời lạ; truy vết nằm ở `admin_audit_log` (`project.write`, ADR-287), chỉ admin đọc.

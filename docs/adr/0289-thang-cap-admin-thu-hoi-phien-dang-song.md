# ADR-289 — Thăng cấp admin qua `OPERATOR_EMAILS` thu hồi mọi phiên đang sống (2026-12-24)

**Vấn đề:** đăng nhập Google/GitHub bị chặn cho admin, nhưng chặn lúc ĐĂNG NHẬP: phiên OAuth mở trước khi được thăng cấp vẫn sống và thành phiên admin.

**Chọn (chủ đề tài duyệt):** `promoteOperator` làm trong MỘT câu lệnh: `UPDATE users … RETURNING id` rồi thu hồi `auth_sessions` của đúng id đó (`revoke_reason='operator_promoted'`). Chỉ khi thật sự thăng cấp nên khởi động lại không đá admin ra. Thu hồi mọi phiên vì phiên không ghi cách đăng nhập.

**Đánh đổi:** người vừa được thăng cấp phải đăng nhập lại bằng mật khẩu (cả phiên mật khẩu). Đăng nhập OAuth đang chạy song song đúng lúc thăng cấp vẫn có thể lọt (cửa sổ rất hẹp). Socket ở instance khác ngắt ở lượt quét định kỳ. Đường seed `OPERATOR_EMAIL` (số ít, `ensureOperator`) chưa đổi.

# ADR-289 — Thăng cấp admin (`OPERATOR_EMAILS`, `OPERATOR_EMAIL`) thu hồi mọi phiên đang sống (2026-12-24)

**Vấn đề:** đăng nhập Google/GitHub bị chặn cho admin, nhưng chặn lúc ĐĂNG NHẬP: phiên mở trước khi được thăng cấp thành phiên admin. Bản đầu (một câu CTE) còn lọt: `/auth/refresh` đang dở chèn phiên mới mà snapshot của câu lệnh không thấy (tái hiện trên Postgres), đăng nhập OAuth song song cũng vậy; `ensureOperator` (seed) thăng cấp mà không thu hồi, sau đó `OPERATOR_EMAILS` thấy `already`.

**Chọn (chủ đề tài duyệt):** (1) Cả `promoteOperator` lẫn `ensureOperator`: trong MỘT transaction, `UPDATE users` có điều kiện rồi câu lệnh RIÊNG thu hồi `auth_sessions` (`revoke_reason='operator_promoted'`), chỉ khi thật sự thăng cấp. (2) Mọi phiên được tạo (`issueSession`) sau khi khoá dòng user `FOR SHARE` trong cùng transaction; đăng nhập OAuth đọc lại `is_operator` dưới khoá đó và từ chối. (3) Refresh khoá user TRƯỚC khoá dòng phiên (thứ tự user → session, không deadlock với thăng cấp / đổi mật khẩu). 0 lệnh Redis thêm; bảng danh tính chỉ qua `IdentityRepository` (BB-5).

**Đánh đổi:** đăng nhập thêm một câu `SELECT … FOR SHARE`, refresh thêm hai câu đọc; đăng nhập không còn là một INSERT đơn. Người được thăng cấp phải đăng nhập lại bằng mật khẩu. Socket ở instance khác ngắt ở lượt quét định kỳ.

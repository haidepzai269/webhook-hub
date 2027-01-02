# ADR-298 — Thu hồi phiên khoá dòng user trước, để refresh đang dở không lọt (2026-12-25)

**Vấn đề:** `logoutAll`, `logout`, thu hồi thiết bị chạy ngoài transaction, không khoá dòng user; phát hiện token dùng lại chỉ giữ `FOR SHARE`. Lượt refresh đang dở COMMIT phiên mới sau snapshot của câu thu hồi -> phiên sống (test DB: 20/60 lượt).

**Chọn:** `revokeUserSessions` và `revokeOwnFamily` tự chạy trong transaction: khoá `FOR NO KEY UPDATE` dòng user (`lockUserForRevocation`) rồi thu hồi bằng câu lệnh riêng (snapshot mới, ADR-289). Refresh lấy CÙNG khoá đó thay `FOR SHARE` vì nhánh dùng lại token cũng thu hồi; nâng khoá giữa chừng sẽ deadlock. Thứ tự khoá mọi đường: user -> session. Đăng nhập/OAuth giữ `FOR SHARE`.

**Đánh đổi:** refresh đồng thời của CÙNG một user xếp hàng (kể cả khác thiết bị) và đăng nhập của user đó chờ theo vài ms; đăng xuất thêm một transaction và một câu khoá. CHƯA đóng: đăng nhập bằng mật khẩu cũ đã qua bước so trước khi đổi/đặt lại mật khẩu commit vẫn phát được phiên.

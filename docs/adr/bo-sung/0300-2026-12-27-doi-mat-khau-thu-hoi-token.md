# Bổ sung ADR-300 (2026-12-27) — đổi/đặt lại mật khẩu CÓ thu hồi token

Câu "Đổi/đặt lại mật khẩu và logout-all KHÔNG thu hồi token" ở mục Đánh đổi không còn đúng với mật khẩu: **đổi hoặc đặt lại mật khẩu (mọi tài khoản, kể cả đã xác minh) thu hồi mọi token cá nhân trong cùng transaction** (ADR-302); logout-all vẫn không thu hồi. Thêm: tạo token khoá dòng user (`FOR SHARE`) rồi kiểm lại phiên trong transaction, để request đã qua `SessionGuard` không chèn được token sau lệnh thu hồi.

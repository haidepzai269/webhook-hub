# ADR-274 — Lỗi gửi email thử 503 mang cause phân loại (MailError.code) thay vì thông điệp chung (2026-12-17)

**Vấn đề:** `test-email` trả 503 `service_unavailable` chung chung (filter cố ý ghi đè message/detail của mọi 5xx để không lộ nội bộ) nên operator không biết token Gmail đã `invalid_grant`, phải mở log Render.

**Chọn:** `GmailSender` ném `MailError{code,status}` (không so chuỗi); `classifyMailFailure` map sang `cause` enum đóng (`mail_oauth_expired|mail_oauth_failed|mail_provider_rejected|mail_timeout|mail_unknown`); filter chỉ cho `cause` thuộc enum đóng + `detail` tiếng Việt cố định ra body 503, vẫn khuôn `{error,message,fix,docsUrl,requestId}`, vẫn 503.

**Đánh đổi:** Mở một lỗ hẹp trong luật "5xx không lộ detail" (chỉ khi cause hợp lệ, chuỗi do hub viết, không token/body Google/địa chỉ); driver resend/log/capture rơi về `mail_unknown`.

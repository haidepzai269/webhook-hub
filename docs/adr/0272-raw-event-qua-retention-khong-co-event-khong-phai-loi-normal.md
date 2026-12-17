# ADR-272 — Raw event quá retention không có event không phải lỗi normalize (event_expired) (2026-12-17)

**Vấn đề:** Cleanup xoá `events`/`processed_messages` sau EVENT_RETENTION_DAYS nhưng cố ý giữ raw ACCEPTED làm bằng chứng; `buildEventFlow` coi raw cũ không event là `normalize_dlq` (đỏ, mồ côi) oan, và flow.repository (lọc failed, normalizeStats) cũng đếm chúng là mồ côi.

**Chọn:** Raw ACCEPTED không event, tuổi >= retention -> chặng normalized `skipped`, reason `event_expired`, terminal, không action (kể cả renormalize vì `findOrphanRawEvents` đã loại raw quá retention). Retention truyền qua `eventRetentionDays` (caller đọc `eventRetentionDaysFromEnv`, cùng nguồn cleanup); SQL lọc failed/normalizeStats thêm cận `received_at > now()-retention`, lọc succeeded nhận raw quá hạn.

**Đánh đổi:** Mất khả năng phân biệt "event bị dọn" với "normalize hỏng mà không ai xử lý trong retention" sau mốc 7 ngày (chấp nhận: quá hạn thì không còn phát lại được); retention đổi giữa chừng làm trạng thái cũ đổi theo.

hub-api (đọc trạng thái) và hub-worker (cleanup) đọc `EVENT_RETENTION_DAYS` ở hai tiến trình riêng: env lệch nhau thì hành trình hiển thị sai (đỏ oan hoặc xanh oan). Biên đúng mốc retention: TS `age >= retention` = hết hạn, SQL dùng `x_at <= now()-retention` / `> now()-retention` cho khớp. Raw đã Dọn (`trimmed_at`) trong retention vẫn nằm ngoài mọi bucket lọc failed/in_progress (hành vi cũ, không đổi); quá retention thì vào bucket succeeded.

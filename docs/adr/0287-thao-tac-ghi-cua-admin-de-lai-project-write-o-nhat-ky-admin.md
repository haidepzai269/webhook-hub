# ADR-287 — Thao tác ghi của admin trên project để lại `project.write` ở nhật ký admin (2026-12-24)

**Vấn đề:** ADR-277 mục 5 để route GHI của admin chỉ truy ra qua log server; thêm vào đó các route chỉ-admin không qua `ProjectScopeGuard` (`PUT storage-quota`, `ack`, `ack-all`) không log gì có danh tính, trong khi audit tenant ghi `actor='hub'` — id admin mất hẳn.

**Chọn (chủ đề tài duyệt):** tới khi S2b/S3c có hành động riêng, ghi một dòng `admin_audit_log` `project.write` MỖI lần (không gộp), `meta` = method + path + số/nhãn: `ProjectScopeGuard` cho mọi request khác GET/HEAD của `viaOperator` (ghi TRƯỚC handler, fail-đóng); quota và ack/ack-all ghi CÙNG transaction với hành động, chỉ khi có thay đổi (ack). Quota thêm log `operator.write` (id admin, projectId, route, requestId). Audit tenant giữ `actor='hub'`. Thay cho ADR-277 mục 5; tập hành động đóng của spec §3.1.1 thêm `project.write`.

**Đánh đổi:** Dòng từ guard là "yêu cầu ghi", kể cả khi handler sau đó từ chối (422/404) và kể cả POST không đổi dữ liệu; thêm 1 INSERT mỗi request ghi của admin (không Redis); DB không ghi được thì request của admin lỗi.

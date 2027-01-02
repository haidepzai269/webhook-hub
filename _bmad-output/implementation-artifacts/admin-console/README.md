# Admin Console — bộ story (băm từ SPEC)

Nguồn: `_bmad-output/planning-artifacts/admin-console/SPEC-admin-console.md` (gọi tắt "spec"; §n = mục n của spec). Danh sách **14 story** do Admin chốt (S1, S2, S2b, S3a, S3b, S3c, S4a, S4b, S4c, S5a, S5b, S6, S7, S8). Mỗi story = một PR, một dev agent (Sonnet), một review agent Sonnet riêng, lặp tới ĐẠT (memory).

Quy ước dùng trong mọi file story:
- "Đã xác nhận" = tôi đã mở file/dòng đó trong worktree `C:\webhook-hub-admin`. "Dev phải xác minh" = chưa đọc, hoặc spec nói chưa xác minh.
- Mọi số ngưỡng/quota là **đề xuất** của spec, chờ Admin duyệt (§14 #16), không phải số đo.
- ADR: số lấy từ §13 spec. **Trước khi tạo file ADR phải kiểm số trên `master`** (trong worktree này master chưa có 0275..; ADR-0275 chỉ có ở nhánh `feat/admin-console`), tạo bằng `npm run adr:new -- "<tiêu đề>"`, gate `adr-unique` bắt trùng. README ADR đã đóng băng — không ghi vào đó.
- Cấm chữ "operator" trong chuỗi hiển thị/i18n/route của khu admin (ADR-275); tên code (`isOperator`, `OperatorGuard`, `operator_required`) giữ nguyên.
- Mọi story đụng test hiện có phải chạy `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` và đính kết quả vào PR (§11.7). `redis-budget.spec.ts` đỏ = không merge.

## Bảng thứ tự

| # | Story | Cỡ | Rủi ro | Phụ thuộc | Chạm đường nóng? |
|---|---|---|---|---|---|
| 1 | S1 — Nhật ký admin thay `operator.access` | **L** | TB | — | Không (nhưng đụng `ProjectScopeGuard` mọi request console của admin) |
| 2 | S2 — Vỏ admin (+ hàm cờ `resolveAdminLocksEnabled()`) | M | TB-thấp | S1 | Không |
| 3 | S2b — Hạ quyền admin ở console cũ (scope `read:payload`, bỏ `traffic:read`, chặn admin tự mời) | M-L | TB-cao | S2 | Không (đổi scope console + socket) |
| 4 | S3a — Khoá tài khoản | M-L | TB-cao | S2 | Auth (`issueSession`, `SessionGuard`) |
| 5 | S3b — Khoá project ở ingest (+ catchnet 423 = retry) | M | **CAO** | S2 (đã chốt) | **Có — ingest** + `apps/catchnet` |
| 6 | S3c — Hạn mức có lý do + trang Tài khoản/Project | M | TB-thấp | S3a, S3b | Không |
| 7 | S4a — Góp ý BE | M | TB | **S1 + S2** (route admin của S4a chờ S2) | Không |
| 8 | S4b — Popup + bong bóng người dùng | L | TB | S4a; **bước nút "Gửi kháng nghị" cần S3c** (banner khoá project) | Không |
| 9 | S4c — Hộp thư admin | M | thấp | S4a, S2 | Không |
| 10 | S5a — Thông báo BE | M-L | TB | S2 + **S4a** (dùng hàm che secret riêng của S4a) | Không (worker mới) |
| 11 | S5b — Chuông hợp nhất + banner + `/admin/notices` | M-L | TB | S5a; **nút "Thông báo" ở trang Tài khoản/Project cần S3c** | Không |
| 12 | S6 — Tín hiệu đáng ngờ | M | thấp-TB | S2 (luật `feedback_spam` chờ S4a, xem lệch) | Không (job worker, đọc) |
| 13 | S7 — Tổng quan + chuyển `/alerts` | M | thấp-TB | S3–S6 | Không |
| 14 | S8 — Nghiệm thu giao diện + docs | M | thấp | tất cả | Không |

(**14 story** — số đã sửa: bản đầu ghi "13" vì S2b nằm ngoài đánh số S1..S8; danh sách S1, S2, S2b, S3a, S3b, S3c, S4a, S4b, S4c, S5a, S5b, S6, S7, S8 = 14 file. Xem "Chỗ spec mâu thuẫn" #1.)

## Đồ thị phụ thuộc

Bảng cạnh (nguồn sự thật; mỗi dòng = "story ← phải merge sau"):

| Story | Phụ thuộc (đã chốt) |
|---|---|
| S1 | — |
| S2 | S1 |
| S2b | S2 |
| S3a | S2 |
| S3b | S2 |
| S3c | S3a, S3b |
| S4a | **S1, S2** |
| S4b | S4a; bước "Gửi kháng nghị" cần **S3c** |
| S4c | S4a, S2 |
| S5a | S2, **S4a** (hàm che secret riêng) |
| S5b | S5a; nút "Thông báo" ở Tài khoản/Project cần S3c |
| S6 | S2 (luật `feedback_spam` cần S4a; hành động "Khoá" cần S3a/S3b) |
| S7 | **S2b**, S3a, S3b, S3c, S4a, S5a, S6 (+ S4c/S5b cho huy hiệu sidebar) |
| S8 | tất cả |

```
S1 ─► S2 ─┬─► S2b ──────────────────────────────────────────────┐
          ├─► S3a ─┐                                            │
          ├─► S3b ─┴─► S3c ──┬──────────────────────────────────┤
          │                  │ (nút "Gửi kháng nghị")           │
S1 ──┐    ├─► S4a ─┬─► S4b ◄─┘                                  ├─► S7 ─► S8
S2 ──┴──► S4a      ├─► S4c ───────────────────────────────────  │
          │        └─► S5a ─► S5b ◄── (nút "Thông báo" cần S3c) │
          └─► S6 ───────────────────────────────────────────────┘
```
(S4a có hai mũi tên vào: S1 **và** S2. S5a vào từ S2 và S4a.)

## Đường găng

`S1 → S2 → S3a → S3c → S7 → S8` song song với `S2 → S3b → S3c`; nhánh `S1+S2 → S4a → S5a → S5b → S7` dài tương đương (S5a nay đợi S4a). S3b (rủi ro CAO, phải đo trước/sau trên LOCAL) là cạnh dài nhất của S3c nên là nút cần bắt đầu sớm nhất sau S2. Nhánh góp ý `S1+S2 → S4a → S4b` chạy song song với nhánh khoá (S3), nhưng **S5a (thông báo) phải đợi S4a** và **bước nút "Gửi kháng nghị" của S4b đợi S3c**; S4b là story UI nặng nhất, nên khởi động ngay sau S4a và để bước nút kháng nghị làm sau cùng trong PR (hoặc PR phụ sau S3c).

Thứ tự ship đề xuất: S1 (ship riêng, sửa lỗi đang sai ở production) → S2 → **S2b ngay sau S2** (rút ngắn khoảng mất truy vết ghi của admin giữa S1 và S2b, SPEC §3.1.2-6) → {S3b, S3a, S4a, S6} song song được (khác file, khác migration — nhưng migration chạy tuần tự theo mốc thời gian) → S5a (sau S4a) → S3c → S4b/S4c/S5b → S7 → S8.

## Ghi chú thứ tự — chỗ tôi lệch so với danh sách Admin chốt

- **S3b phụ thuộc S2 — Admin đã chốt (giữ).** Lý do: route khoá/mở khoá project (`POST /admin/projects/:id/lock|unlock`) cần module `modules/admin/`, `OperatorGuard` và `admin_audit_log` (S1+S2). (Phương án tách route sang S3c đã bị loại.)
- **S4a phụ thuộc S1 + S2 (Admin đã chốt, sửa so với bản đầu chỉ ghi S1):** 4 route `GET/POST/PATCH /admin/feedback*` đặt trong `modules/admin/` và dùng `OperatorGuard` của S2. **S5a phụ thuộc S4a:** S4a là story tạo hàm che secret riêng `redactUserText` (§4.4.3) mà S5a dùng lại; S5a không tạo bản thứ hai, không đụng `scrubSecrets`.
- **S6 phụ thuộc S2 nhưng luật `feedback_spam` cần bảng góp ý (S4a)** và hành động "Khoá" từ tín hiệu cần S3a/S3b. Story S6 viết sao cho 3 luật còn lại chạy được khi chưa có S4a (xem file S6).
- **Nút "Thông báo" ở trang Tài khoản/Project (§5.2/§5.3)** cần S5. Tôi đặt nó ở S5b, không ở S3c.
- **Nút "Gửi kháng nghị" ở banner khoá project (§5.10)** cần popup S4b **và banner khoá project của S3c**. Banner ở S3c, nút kháng nghị ở S4b ⇒ **bước đó của S4b phụ thuộc S3c** (S4b có thể merge phần popup trước, nút kháng nghị sau khi S3c merge).
- **Mục sidebar trỏ tới trang chưa tồn tại** (S2 ship vỏ trước các trang): S2 chỉ hiện mục của trang đã ship (danh sách `ready` ở `admin-sidebar-items.ts`); mỗi story sau bật thêm mục của mình.

## Chỗ spec mâu thuẫn / thiếu khi băm (tổng hợp; chi tiết ở từng file)

1. Spec §12 cắt 7 lát L1–L7; Admin chốt 14 story. Ánh xạ: L1→S1+S2(+S2b mới), L2→S3a+S3b+S3c, L3→S4a+S4b+S4c, L4→S5a+S5b, L5→S6, L6→S7, L7→S8. Tiêu chí "xong" của lát cũ phải chia lại — tôi đã chia, nhưng chưa ai kiểm chéo với Admin.
2. §6.1 viết `issueSession` "đọc user đã có trong tx" để kiểm `locked_at`. **Sai theo mã đã đọc:** `AuthService.issueSession` (`auth.service.ts` dòng 498) chỉ `createSession` + ký token, **không đọc user**; đường refresh (dòng 275) chỉ có `row.userId`. Phải thêm một lần đọc `locked_at` (xem S3a).
3. §12 L2 từng viết `ADMIN_LOCKS_ENABLED` "mặc định bật, giống `STORAGE_LOCK_ENABLED`", nhưng `STORAGE_LOCK_ENABLED` **mặc định TẮT ở production** (`ingest.service.ts` ~dòng 198). **Đã chốt (Admin): `ADMIN_LOCKS_ENABLED` mặc định BẬT ở production**, khác tiền lệ — ghi rõ ở ADR 0278/0279 + `.env.example` + runbook tắt khẩn cấp (SPEC §12 L2, S3a, S3b).
4. ADR cho S2b (hạ quyền `viaOperator`): nay đã có hàng **0286** trong SPEC §13 (số đề xuất, kiểm số trên master). SPEC §10.1 đã viết lại: scope `read:events` KHÔNG dùng được làm cửa chặn (chỉ API key dùng), phải tách `read:payload`.
5. §3.1.2 nói ghi `project.view` ở `ProjectScopeGuard` **và** `SocketTicketService`; hai test đang khẳng định ngược lại và sẽ đỏ: `apps/hub-api/test/auth-scope.spec.ts` ([AU:UA21], dòng 80) và `apps/hub-api/test/realtime-project.spec.ts` ([AR:R-13], dòng 88). Spec không nhắc; S1 phải sửa chúng.
6. §4.2 gọi route cũ là `projects.controller.ts`; thực tế ở `apps/hub-api/src/modules/console/projects.controller.ts`. Thư mục `modules/admin`, `modules/feedback`, `modules/notices` **chưa tồn tại**.
7. §4.0 yêu cầu `@NoProjectScope('<lý do>')` mọi route admin; route `PUT :projectId/storage-quota` hiện dùng cặp `@UseGuards(OperatorGuard)` + `@NoProjectScope(...)` (đã xác nhận) — khớp mẫu.
8. §5.8 / S7: spec nói chuyển `/alerts`+`/settings` của admin; Admin dồn việc này vào S7 (cuối), nghĩa là suốt S2..S6 admin vẫn dùng `/alerts` cũ — sidebar admin phải **không** có mục "Cảnh báo hệ thống" cho tới S7 (hoặc trỏ tạm tới `/alerts`). Tôi chọn: ẩn tới S7.
9. §9.1 gate `hubadmin-no-literal-color` bao các thư mục `components/feedback` và `components/hub-notices`; S4b/S5b chạm chúng ngay, nhưng gate dự định ở S2 — đặt gate ở S2 với danh sách thư mục "đã tồn tại", mở rộng khi story sau tạo thư mục.
10. §7 luật S1 `rejected_surge` dùng tên cũ "sai chữ ký"; spec tự nói đổi nhãn (§14 #12). Chưa quyết.

## Quyết định Admin đã chốt, áp ở đợt rà soát 2026-12-21 (đọc trước khi nhận story)

1. **Phụ thuộc:** như bảng cạnh ở trên (S4a←S1+S2; S5a←S4a; bước kháng nghị của S4b←S3c; S3b giữ ←S2).
2. **`ADMIN_LOCKS_ENABLED` mặc định BẬT ở production** (hàm `resolveAdminLocksEnabled()` tạo ở **S2**, S3a/S3b chỉ import; khác tiền lệ `STORAGE_LOCK_ENABLED` mặc định tắt), kèm ghi chú runbook tắt khẩn cấp.
3. **catchnet:** `423 project_locked` là nhóm RETRY — S3b sửa `apps/catchnet/src/classify.ts` `replayDecision`, `outcomeOf` + cờ `projectLocked` (đã chọn, không dùng `trace.refused`) ở `ingest.service.ts`, test tương ứng; SPEC §6.2 + §15 R3.
4. **Danh tính admin:** admin không-thành-viên ghi `actor='hub'` vào mọi audit tenant và `acknowledgedBy` bị che ở đường owner — nằm trong **S1** (story đầu duy nhất đụng `audit_logs`/`ProjectScopeGuard`; sau đó S2b chỉ thu hẹp thêm). SPEC §3.1.2 mục 5, §10.5.
5. **`OPERATOR_EMAILS`:** chỉ thăng cấp user đã có `passwordHash` (OAuth bị khoá bởi `operator_*_forbidden`) — S2, SPEC §2.2.
6. **Rà soát C1–C3, N1–N11:** `read:payload` (S2b), `REVOKE UPDATE, DELETE, TRUNCATE` (S1), `verify/scenarios/auth-e2e.ts` TA15 + `P-AU-13.json` (S1), `redactUserText` riêng (S4a/S5a), `pg_try_advisory_xact_lock` (S6), chuỗi `page.alerts.*`/`page.settings.*` đổi chữ "operator" (S7), export `escapeLike` (S2), nguồn `source_traffic_minutely` xấp xỉ (S6/S7), `project.view` marker Promise chống đua + INSERT lỗi xoá marker + trần (S1), ADR 0280 trong S1 + ADR 0286 cho S2b.

## Quyết định Admin đã chốt, áp ở lượt rà soát hai (2026-12-21)

1. **Chặn admin (viaOperator) tự mời/đổi role/xoá thành viên** ở console cũ (S2b mục 8; SPEC §10.1, §14 #14b): thành viên thật dùng role thật nên vô hiệu hạ quyền S2b và hiện admin trong danh sách owner thấy. Test: admin gọi mời thành viên ⇒ 403.
2. **Bỏ `traffic:read` khỏi `OPERATOR_VIEW_SCOPES`** (S2b mục 3; SPEC §10.1, §14 #14a): bó = `read:project` + `storage:read`. Test: admin gọi route traffic của project người khác ⇒ 403. Rủi ro UI: khối traffic của console cũ hiện câu giải thích — đổi chữ.
3. **S1 cỡ L, một PR** (không tách S1a/S1b). **Truy vết ghi của admin giữa S1 và S2b/S3c:** chọn ghi rủi ro ở ADR 0277 + thêm log server `operator.write`, KHÔNG thêm dòng `admin_audit_log` (tập hành động đóng SPEC §3.1.1 không đổi). Nhánh thay thế (thêm `project.write`) ghi sẵn ở SPEC §3.1.2-6.
4. **`project.view` gộp**: marker Promise đặt đầu (chống đua), INSERT lỗi xoá marker; 30 phút là **đề xuất**.
5. **Cờ `ADMIN_LOCKS_ENABLED`**: `resolveAdminLocksEnabled()` tạo ở **S2** (mục 3b); S3a, S3b chỉ import.
6. Các điểm audit tenant mang id admin bổ sung vào S1 mục 6 (storage-api, api-key-create, members.service, cột `requestedBy`/`updatedBy`); `auditActor` trả `'hub'` nguyên văn, không `user:hub`. Quota luôn `'hub'` (S1 và S3c thống nhất).

# SPEC — Khu admin (Admin Console) của Webhook Hub

> Trạng thái: **bản nháp cho dev agent** · soạn 2026-12-17 · worktree `C:\webhook-hub-admin` · ADR kế tiếp: **0276** (0275 đã có); thêm **0286** cho hạ quyền `viaOperator` (S2b, §10.1/§13). Bản rà soát 2026-12-21: áp các quyết định Admin đã chốt (§14 cuối).
> Mock đã duyệt (nguồn sự thật về giao diện): `mocks/admin.html` + `mocks/user.html`, mã nguồn `mocks/_src/{admin,user,core}.js|css`.
> Nguồn sự thật về kiến trúc vẫn là `docs/ARCHITECTURE.md`; spec này KHÔNG đổi năm bất biến BB-1..BB-5, ngân sách Redis R1, thứ tự ingest §3.1.
> Quy ước: mệnh đề nào ghi **"chưa xác minh"** là chưa đọc/chưa chạy được trong code — dev phải xác minh trước khi dựa vào. Số dòng, ngưỡng, giá trị
> mặc định do spec đề xuất được ghi rõ là **đề xuất**.

---

## 0. Cách đọc & phạm vi tài liệu

- Một spec, 15 mục theo yêu cầu. Mục 12 (cắt lát) là thứ dev agent theo thứ tự; mục 14 là việc Admin phải chốt; mục 15 là rủi ro.
- Từ "admin" trong tài liệu/giao diện mới = operator (`users.is_operator`). Trong **code** giữ nguyên `isOperator`, `OperatorGuard`, `operator_required`,
  `operator.access`, `OPERATOR_*` (ADR-275). **Cấm** chữ "operator" trong chuỗi hiển thị / i18n / tên route của khu admin (có gate kiểm, §11).
- Cảnh báo về tên gọi trong code (dễ nhầm): thư mục `apps/web/src/components/admin/` và route group `apps/web/src/app/(admin)/` hiện là **console của người
  dùng thường** (ADR-025, tên cũ "admin" của shadcn template) — KHÔNG phải khu admin mới. Đừng đổi tên chúng (vỡ import, ngoài phạm vi). Khu admin mới đặt ở
  route group riêng `app/(admin)/(hub-admin)/admin/**` và thư mục `components/hub-admin/` (§5.0).

---

## 1. Mục tiêu & phi mục tiêu

### 1.1 Mục tiêu
1. Cho người vận hành hub (admin) **một khu riêng** `/admin/*` để: nhìn sức khoẻ hub bằng số liệu, quản tài khoản, quản project (khoá, hạn mức), nhận diện hành vi
   đáng ngờ, đọc/trả lời góp ý, gửi thông báo, xem nhật ký hành động của chính admin, và xem/cấu hình cảnh báo hệ thống.
2. Cho người dùng thường **kênh góp ý ngay trong console** (bong bóng → popup, hội thoại hai chiều với Hub) và **kênh nhận thông báo từ Hub** (banner + email).
3. Mọi hành động của admin có **lý do, đảo ngược được, có dấu vết** trong Nhật ký admin (chỉ admin đọc).
4. Giữ cam kết riêng tư: admin chỉ thấy **số liệu và siêu dữ liệu**; **không** thấy payload, body_raw, secret, API key, `whsec_`, credentials connector.

### 1.2 Phi mục tiêu (đừng làm)
- Không có "quyền có tên" (`admin:*`, `support`, `billing`…): chỉ phân biệt **admin / không admin**, MỘT guard (`OperatorGuard`). Không nút leo thang quyền trong giao diện.
- Không xem payload/secret/key của khách, không "đăng nhập thay" (impersonate), không xoá tài khoản/project, không xoá dữ liệu khách từ khu admin.
- Không AI/ML cho tín hiệu đáng ngờ — chỉ luật đếm/tỷ lệ trên dữ liệu có sẵn (§7).
- Không workspace/tổ chức (ADR-275: chưa có). "owner" chỉ có nghĩa trong MỘT project.
- Không chat realtime (socket) cho góp ý — dùng polling (§4.3). Không đính kèm file/ảnh vào góp ý (v1).
- Không đổi thứ tự ingest, không thêm lệnh Redis vào đường nóng, không thêm truy vấn DB vào đường nóng (§6.3).
- Không SMS. Email dùng hạ tầng Gmail sẵn có (`libs/common/src/mail/*`).

---

## 2. Bảng tên & mô hình quyền

### 2.1 Bảng tên (ADR-275, giữ nguyên)
| Tầng | Là gì | Nguồn trong code | Thấy gì |
|---|---|---|---|
| **admin** | Chủ HUB. `users.is_operator = true`. Nhiều người được (cờ), cấp qua seed/env | `UserPrincipal.isOperator`, `OperatorGuard` | Khu `/admin/*`: số liệu + siêu dữ liệu mọi tài khoản/project. Không payload/secret |
| **tài khoản** | Một user đăng nhập (Gmail/GitHub/mật khẩu) | bảng `users` | Chỉ project mình là thành viên |
| **owner** | Chủ MỘT project (`project_members.role='owner'`) | `ROLE_SCOPES.owner` (`libs/common/src/auth/roles.ts`) | Toàn bộ project đó |
| **developer / viewer** | Vai trò thấp hơn trong một project | `ROLE_SCOPES` | Theo bó scope |

### 2.2 Cấp quyền admin — một guard, không quyền có tên
- Đường duy nhất để thành admin: cờ `users.is_operator`. Cấp qua **seed/env** (hiện chỉ `haidepzai2692006@gmail.com`; cơ chế hiện có: `OPERATOR_EMAIL` +
  `OPERATOR_PASSWORD_HASH` đọc ở `libs/database/src/seed-env.ts`, dùng ở `libs/database/src/seed.ts` — dòng 122 cảnh báo khi thiếu).
- Để có nhiều admin (Admin yêu cầu): thêm env tuỳ chọn **`OPERATOR_EMAILS`** (CSV, **đề xuất** — chưa có trong code): lúc khởi động/seed, user **đã tồn tại** có email
  trong danh sách, **email đã xác minh** **và đã có `passwordHash`** (`users.password_hash` NOT NULL) được đặt `is_operator=true`.
  **Lý do bắt buộc có `passwordHash`:** đăng nhập OAuth của tài khoản operator bị chặn cứng — `google-oauth.service.ts` dòng 144 và 150 và
  `github-oauth.service.ts` dòng 123 và 129 trả `/login?error=operator_google_forbidden` / `operator_github_forbidden` (đã đọc). Thăng cấp một user chỉ
  có Google/GitHub (không mật khẩu) sẽ **khoá họ khỏi hub** (không còn đường đăng nhập nào). User trong danh sách mà thiếu `passwordHash` ⇒ **bỏ qua**
  và ghi log cảnh báo (không lỗi, không thăng cấp); muốn thăng cấp họ phải đặt mật khẩu trước (reset-password) rồi chạy lại seed. Chỉ **thăng cấp**, không tự giáng cấp khi email rời danh sách (tránh tự khoá cả hub do
  sai cấu hình env); giáng cấp = thao tác DB/script có chủ đích (ghi ở §14 mục 6). **Không** có API/giao diện nào đặt `is_operator`.
- Mọi route `/api/v1/admin/**` dùng đúng: `@UseGuards(SessionGuard, OperatorGuard)` + `@NoProjectScope('<lý do>')` (R-8: route quên khai là lỗi 500 ở
  `ProjectScopeGuard`/`ApiKeyGuard`; ở các route console không đi qua `ProjectScopeGuard` thì `@NoProjectScope` là tài liệu + cờ cho test duyệt route).
  Không route admin nào đọc `projectId` từ client để *chọn quyền* — `projectId` chỉ là tham số đối tượng.
- `OperatorGuard` hiện lấy `isOperator` từ chính truy vấn session của `SessionGuard` (không tin client) — giữ nguyên. Chỉ sửa **chuỗi `detail`** của nó (hiện
  "Chỉ người vận hành hub xem và cấu hình cảnh báo") thành câu chung cho cả khu admin ("Chỉ admin của hub mới dùng được chức năng này") — mã `operator_required`
  GIỮ NGUYÊN (công khai, ADR-275). Cập nhật mục `## operator_required` ở `docs/ERRORS.md` (đang liệt kê riêng alerts) cho khớp.

### 2.3 Ma trận ai-làm-được-gì
Ký hiệu: ✔ được · ✘ không (403/404) · ◐ có điều kiện (ghi chú). "Người dùng" = tài khoản đã đăng nhập, không phải admin.

| Hành động | Admin | Owner (project đó) | Developer/Viewer | Người dùng khác | Ghi chú |
|---|---|---|---|---|---|
| Vào `/admin/*`, gọi `/api/v1/admin/**` | ✔ | ✘ `operator_required` | ✘ | ✘ | UI cũng không hiện mục |
| Xem số liệu gộp toàn hub | ✔ | ✘ | ✘ | ✘ | |
| Xem danh sách tài khoản (email, đã xác minh, ngày tạo, #project, trạng thái) | ✔ | ✘ | ✘ | ✘ | không thấy `name`, hash, token |
| Khoá/mở khoá tài khoản | ✔ ◐ | ✘ | ✘ | ✘ | không khoá chính mình, không khoá admin khác (§6.1) |
| Xem project (slug, owner, env, mức dùng, hạn mức, trạng thái) | ✔ | ✔ (của mình) | ✔ (của mình) | ✘ | |
| Khoá/mở khoá project | ✔ | ✘ | ✘ | ✘ | owner chỉ thấy banner "project đang bị khoá" |
| Đổi hạn mức dung lượng | ✔ (+ lý do ≥10 ký tự) | ✘ | ✘ | ✘ | route cũ `PUT /projects/:id/storage-quota` (đã có, `OperatorGuard`) |
| Xem payload/secret/key/`whsec_` của khách | ✘ **không bao giờ** | ✔ theo scope | theo scope | ✘ | admin vào project qua console cũ: sau S2b chỉ có `OPERATOR_VIEW_SCOPES` (số liệu/siêu dữ liệu), `GET events/:id` ⇒ 403 — xem §10.1 |
| Gửi góp ý, xem góp ý của MÌNH | ✔ | ✔ | ✔ | — | cần email đã xác minh để gửi |
| Đọc góp ý của người khác | ✔ | ✘ | ✘ | ✘ | IDOR → 404 cùng body |
| Trả lời / đổi trạng thái góp ý | ✔ | ✘ | ✘ | ✘ | |
| Gửi thông báo (toàn hub / 1 tài khoản / 1 project) | ✔ | ✘ | ✘ | ✘ | |
| Nhận thông báo từ Hub | ✔ | ✔ | ✔ | ✔ | theo đích |
| Đọc Nhật ký admin | ✔ | ✘ | ✘ | ✘ | owner KHÔNG thấy admin đã vào project (§3.1, §10) |
| Cảnh báo hệ thống (mọi project) + cấu hình email cảnh báo | ✔ | ◐ chỉ cảnh báo dung lượng project mình (ADR-190, giữ nguyên) | ✘ | ✘ | `/api/v1/alerts*` giữ nguyên |
| Tín hiệu đáng ngờ | ✔ | ✘ | ✘ | ✘ | |

---

## 3. Mô hình dữ liệu

**Nguyên tắc chung** (đọc trước khi viết migration):
- Migration theo mẫu các file hiện có (`libs/database/prisma/migrations/2026101*`): tên `YYYYMMDDHHMMSS_<slug>`, dùng `SELECT set_config('lock_timeout','5s',false)`
  ở đầu migration có `ALTER TABLE` lên bảng nóng (xem `20261012100000_storage_quota`), ghi chú tiếng Việt đầu file. Mốc mới nhất hiện có:
  `20261014150000_raw_events_via` — migration mới phải **lớn hơn**. Prisma schema ở `libs/database/prisma/schema.prisma` (schema PG `hub`, mọi model `@@schema("hub")`).
- Bảng **không** mang `tenant_id` thì **không** bật RLS kiểu `tenant_isolation`; bảo vệ bằng **repository có tên** + gate (như `users`, `alert_preferences`,
  `auth_sessions`: SPEC-auth §5.1 "bảng danh tính chỉ qua `IdentityRepository`"). Mỗi bảng dưới đây có mục "BB-5" giải thích. Cần ADR **0280** — **bảng đầu tiên không `tenant_id` là `admin_audit_log` của S1**, nên ADR 0280 phải **viết ngay trong S1** (hoặc chuyển cho một story đứng trước S1); các story S4a/S5a/S6 chỉ *bổ sung* bằng file `docs/adr/bo-sung/` (ADR-267), không được là nơi ADR 0280 ra đời.
- Quyền DB: runtime là role `hub_app` (không superuser, không BYPASSRLS — `libs/database/src/ensure-app-role.ts`). Mỗi bảng mới phải `GRANT … TO hub_app` tường minh
  (idempotent) như `20261012050000_alerts` dòng 128–133. Bảng append-only chỉ cấp `SELECT, INSERT` — **nhưng phải THU HỒI chủ động**: migration `20261011110000_rls_hub_app` (dòng 20) đặt `ALTER DEFAULT PRIVILEGES IN SCHEMA hub GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hub_app` ⇒ mọi bảng mới của schema `hub` **tự động** được cấp `UPDATE`/`DELETE` cho `hub_app`; chỉ "không GRANT thêm" là KHÔNG đủ. Xem §3.1 (`REVOKE`).
- Cột mới trên bảng nóng (`projects`, `users`): **nullable hoặc DEFAULT hằng** để PG ≥11 chỉ ghi metadata (cùng cách `storage_quota_mb`, `allow_unverified_sources`).
- Không dữ liệu khách (payload, body_raw, secret, key) được copy vào bảng admin. Cột `evidence`/`meta` chỉ chứa **số và nhãn** theo danh sách khoá cho phép (validate bằng schema ở tầng service).

### 3.1 `hub.admin_audit_log` — Nhật ký admin (mới)
Chỉ ghi thêm, **chỉ admin đọc**. KHÔNG phải `hub.audit_logs` (bảng đó mang `tenant_id`, owner đọc được qua `GET /api/v1/…/audit-logs` — `api.controller.ts` ~dòng 975, `@RequireScope('read:project')`).

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | `BIGSERIAL` PK | thứ tự ghi |
| `at` | `timestamptz NOT NULL DEFAULT now()` | |
| `actor_id` | `uuid NOT NULL` FK `users(id)` | admin thực hiện |
| `action` | `varchar(48) NOT NULL` | tập đóng ở §3.1.1 |
| `target_kind` | `varchar(16) NOT NULL` | `account`/`project`/`notice`/`feedback`/`signal`/`system` |
| `target_user_id` | `uuid NULL` | khi đối tượng là tài khoản |
| `target_project_id` | `uuid NULL` | khi đối tượng là project (**không FK** — project có thể bị xoá, nhật ký phải sống) |
| `target_label` | `varchar(255) NOT NULL` | ảnh chụp tên hiển thị tại lúc ghi: email hoặc slug (xem rủi ro PII §10.5) |
| `reason` | `text NULL` | bắt buộc ≥10 ký tự với action khoá/mở khoá/đổi hạn mức/thu hồi/bỏ qua tín hiệu (ép ở service + CHECK) |
| `meta` | `jsonb NOT NULL DEFAULT '{}'` | CHỈ số/nhãn theo từng action: `{before,after}` hạn mức, `{noticeId}`, `{signalId}`, `{ref}`… **cấm** nội dung góp ý/thông báo, cấm secret |
| `request_id` | `varchar(128) NULL` | nối log hub-api |
| `ip` | `varchar(45) NULL` | IP của admin (`clientIp(req)` — `apps/hub-api/src/modules/auth/client-ip.ts`) |

Index: `(at DESC, id DESC)` (keyset, mặc định), `(actor_id, at DESC)`, `(target_user_id, at DESC) WHERE target_user_id IS NOT NULL`, `(target_project_id, at DESC) WHERE target_project_id IS NOT NULL`, `(action, at DESC)`.
Ràng buộc: `CHECK (action ~ '^[a-z]+(\.[a-z_]+)+$')`; `CHECK (reason IS NULL OR length(btrim(reason)) >= 10)`; **append-only ở BA lớp** (đủ cả ba, vì default privileges ở trên cấp thừa quyền): (1) ngay sau `CREATE TABLE` migration chạy **`REVOKE UPDATE, DELETE, TRUNCATE ON hub.admin_audit_log FROM hub_app;`** rồi `GRANT SELECT, INSERT` tường minh (và `GRANT USAGE, SELECT ON SEQUENCE` của `id`); (2) trigger **row-level** `BEFORE UPDATE OR DELETE … RAISE EXCEPTION`; (3) trigger **statement-level** `BEFORE TRUNCATE … RAISE EXCEPTION` (trigger row-level KHÔNG chặn `TRUNCATE`). Lưu ý: role owner chạy migration vẫn sửa được (thao tác DB có chủ đích — §15 R9); phòng thủ này nhắm runtime `hub_app`. **Test bắt buộc** (§11.3): kết nối bằng `hub_app` thử `UPDATE`, `DELETE`, `TRUNCATE` ⇒ cả ba phải lỗi (và lỗi do thiếu quyền, không phải do trigger — kiểm riêng từng lớp bằng cách tạm vô hiệu trigger trong test để chứng minh `REVOKE` có tác dụng).
- **tenant_id / RLS (BB-5):** KHÔNG có `tenant_id`, KHÔNG RLS. Lý do: bản ghi mô tả hành động xuyên project của *hub*, không phải dữ liệu nghiệp vụ của một tenant; gắn `tenant_id` sẽ buộc nó nằm dưới policy `tenant_isolation` và (tệ hơn) khiến owner đọc được qua `TenantScopedRepository`. `target_project_id` chỉ là cột tham chiếu. Truy cập duy nhất qua `AdminAuditRepository` (`prisma.adminAudit()`), được gate cấm gọi ngoài `modules/admin/`, `modules/console/` (chỉ hàm ghi) — §11.
- **Ai ghi:** `AdminAuditService.record(...)` (một chỗ duy nhất), gọi **trong cùng transaction** với hành động (khoá, đổi hạn mức…) — hành động và nhật ký cùng commit hoặc cùng huỷ. **Ai đọc:** `GET /api/v1/admin/audit` (OperatorGuard).

#### 3.1.1 Tập hành động (đóng; thêm = sửa spec + i18n + test)
`account.lock`, `account.unlock`, `project.lock`, `project.unlock`, `project.quota`, `notice.send`, `notice.revoke`, `feedback.reply`, `feedback.status`, `signal.seen`, `signal.dismiss`, `project.view` (§3.1.2).
Khớp mock `ACT` ở `admin.js` (mock còn `feedback.reply/status`, `signal.*`, `notice.*`, `account.*`, `project.*`). Không ghi hành động **chỉ đọc** (xem trang, xem danh sách) trừ `project.view`.
**Tập đóng KHÔNG thêm hành động ghi của `viaOperator` ở S1** (đã chọn, §3.1.2-6): giữa S1 và S2b/S3c, thao tác ghi của admin ở console cũ chỉ để lại dấu vết ở log server, không ở `admin_audit_log` — rủi ro có chủ đích, ghi ở ADR 0277.

#### 3.1.2 Quan hệ với `operator.access` hiện có (tránh ghi trùng, tránh ồn, không lộ cho owner)
Hiện trạng đã đọc:
- `ProjectScopeGuard` (`apps/hub-api/src/modules/console/project-scope.guard.ts` dòng 74–86) ghi `audit_logs` `operator.access` **MỖI request** khi `viaOperator`;
  `SocketTicketService.issue` (`socket-ticket.service.ts` ~dòng 27–35) cũng ghi.
- Hai chỗ trên ghi vào **`audit_logs` của tenant** → owner/developer/viewer (có `read:project`) **đọc được** qua `GET …/audit-logs` (+ trang console "Nhật ký thao tác" `dashboard/audit`).
  **Điều này MÂU THUẪN với quyết định "owner không thấy admin đã vào project"** (xem §15 R1) — đây là lỗi hiện hữu, không phải do spec.
- Cũng `PUT /projects/:id/storage-quota` ghi tenant `audit_logs` `project.storage_quota_changed` với `actor = userId của admin`.

Quyết định (ADR-0277):
1. **Ngừng** ghi `operator.access` vào `audit_logs` của tenant. Thay bằng `AdminAuditService.recordProjectView(adminId, projectId, label)` ghi `project.view` vào `admin_audit_log` — **gộp theo cửa sổ**: tối đa 1 dòng / (admin, project) / **30 phút (đề xuất — chờ Admin duyệt)** (bộ nhớ tiến trình `Map` + TTL; nhiều instance có thể ghi trùng — chấp nhận, không Redis). **Chống đua (nhiều request song song của cùng admin+project):** đặt NGAY ĐẦU một *marker "đang ghi"* vào `Map` — giá trị là `Promise` của lệnh INSERT — trước khi gọi DB; request đến sau thấy marker thì `await` cùng Promise đó, **không** INSERT thêm (nếu chỉ kiểm sau INSERT thì N request song song cùng thấy "chưa có khoá" và ghi N dòng). INSERT thành công ⇒ thay marker bằng mốc thời gian (TTL tính từ lúc INSERT xong); **INSERT lỗi ⇒ xoá marker** để request sau thử lại (đặt khoá mà không xoá khi lỗi thì cả cửa sổ mất dấu vết — vi phạm "mỗi lần vào đều có dấu vết"). Request đang chờ marker bị lỗi thì lỗi lan như request đầu (đề xuất; dev xác nhận: fail-đóng vì đây là cam kết truy vết). **Test bắt buộc:** gọi song song N≥10 request cùng (admin, project) ⇒ đúng 1 dòng; INSERT ném lỗi ⇒ marker bị xoá và lần sau ghi được. `Map` có **trần kích thước** (đề xuất 5 000 khoá `adminId:projectId`; vượt ⇒ dọn các khoá đã quá TTL, vẫn vượt ⇒ xoá khoá cũ nhất; không xoá marker đang chờ) để không phình bộ nhớ. `meta = {firstPath, requests}` cập nhật bằng 1 dòng khi cửa sổ kết thúc **không** làm được vì bảng append-only ⇒ chỉ ghi dòng đầu cửa sổ `{path}` (đề xuất), không đếm.
   Giữ nguyên `logger.info({operator, projectId}, 'operator.access')` ở log server (không tới owner) — vẫn truy vết được ở log.
2. **Ẩn dữ liệu cũ khỏi owner**: các dòng `audit_logs.action = 'operator.access'` đã có KHÔNG xoá (xoá = huỷ dấu vết, không đảo ngược) nhưng `findAuditLogs` (~1153)/`findAuditLogPage` (~1165)/`findAuditFacets` (~1194)
   (`libs/database/src/tenant-scoped.repository.ts`) thêm `AND a.action <> 'operator.access'` (**dev kiểm bí danh bảng trong từng câu**: hàm này dùng `a.action`, còn `col(c)` của `findAuditFacets` có thể dùng cột trần `action` không bí danh — viết điều kiện đúng theo từng câu, không chép nguyên văn). **Riêng `findAuditFacets`:** ba truy vấn `SELECT DISTINCT` (`actions`, `entityTypes`, `actors`) đều đi qua MỘT hàm dùng chung `col(c)` — điều kiện loại phải đặt **trong `col`** (một chỗ), không rải ba nơi, nếu không `entityTypes`/`actors` vẫn lộ giá trị sinh ra từ các dòng `operator.access` cũ (vd actor là id admin). Test: owner gọi `audit-logs`, `audit-logs/facets` và trang `dashboard/audit` không bao giờ thấy action này, kể cả trong gợi ý bộ lọc.
3. `project.storage_quota_changed` ở tenant `audit_logs`: **đề xuất** giữ (owner có quyền biết hạn mức đổi) nhưng `actor = 'hub'` (không phải userId admin) và **không** kèm `reason`; chi tiết + lý do + admin thật chỉ ở `admin_audit_log`. (Điểm chờ xác nhận #4.) Đây là trường hợp riêng của quyết định tổng quát ở mục 5.
4. Cập nhật câu mô tả ở ADR-275 bằng **file bổ sung** `docs/adr/bo-sung/0275-2026-12-17-<slug>.md` (quy ước ADR-267: README đóng băng): "mỗi lần vào ghi audit `operator.access`" nay = nhật ký admin `project.view` gộp 30 phút; `operator.access` chỉ còn ở log server. Cập nhật thêm mục 5 (danh tính admin → `actor='hub'`) vào cùng file bổ sung.
5. **Danh tính admin không bao giờ vào `audit_logs` của tenant (Admin đã chốt).** Khi hành động đến từ admin **không phải thành viên** project (`viaOperator`), MỌI dòng `audit_logs` tenant do hành động đó sinh ra ghi **`actor = 'hub'`** thay vì `principal.id` — gồm: (a) `PUT /projects/:projectId/storage-quota` (`projects.controller.ts` ~dòng 195–201, `createAuditLog({actor})`) — route chỉ có `OperatorGuard`, chỉ admin gọi được và đổi hạn mức là hành động của hub ⇒ **luôn ghi `actor='hub'`** (cả ở S1 lẫn sau khi S3c gộp vào `AdminProjectsService.setQuota`), không phụ thuộc admin có là thành viên hay không; (b) mọi route ghi đi qua `withAudit` mà `viaOperator` còn gọi được (`api.controller.ts`, `endpoints.controller.ts`, `source-connections.controller.ts`… — danh sách chính xác do dev `grep -rn "createAuditLog\|withAudit\|requestedBy\|upsertStoragePolicies" apps libs` lập trong PR; **đã grep thêm, phải có trong danh sách:** `storage/storage-api.ts` (~225 `storage.clean.requested`, ~413 `storage.policies.update`; cột `storage_clean_jobs.requestedBy` ~223 và `upsertStoragePolicies(rows, actor)` ~412 cũng lưu actor ngoài `audit_logs`, và `hub-worker/src/scheduler/storage-clean.runner.ts` ~112 lấy `job.requestedBy` làm actor audit), `console/api-key-create.ts` (~41 `api_key.created`, `actor: d.actor`), `auth/members.service.ts` (~67, ~91, ~162, ~191), `console/projects.controller.ts` (~195, ~233, ~273, ~342), `console/endpoints.controller.ts` (~82/89, ~147, ~167) và `console/source-connections.controller.ts` + `source-connection.service.ts` — **các chỗ này dùng chuỗi actor dạng `user:<id>`: `auditActor` phải trả đúng `'hub'` (không phải `user:hub`) khi `viaOperator`**, nên tính actor SAU `auditActor`, đừng ghép tiền tố lên kết quả. (`storage.email_changed` ~459 chỉ thành viên thật gọi được — không cần.) Sau S2b số route ghi còn lại ít hơn nhưng danh sách này vẫn là thước đo của S1; **S2b thu hẹp scope của `viaOperator` nên số route ghi còn lại sẽ rất ít, nhưng S1 ship TRƯỚC S2b nên S1 vẫn phải phủ**); (c) `alert.acknowledged` / `alert.acknowledged_all` (`alerts-api.ts` ~dòng 180 và 226, `actor` = admin). Cách làm đề xuất: `ProjectScopeGuard` đặt cờ `principal.viaOperator = true` (cạnh `principal.tenantId/scopes`), và một hàm thuần `auditActor(principal)` trả `'hub'` khi cờ này bật, `principal.id` còn lại; `@CurrentUser()` GIỮ NGUYÊN (40 chỗ dùng, nhiều chỗ không phải audit). Với route không qua `ProjectScopeGuard` (quota, ack) dev tự xác định `viaOperator` = `principal.isOperator && !findMembershipRole(...)`. **Che ở đường đọc của owner:** `acknowledgedBy` trong `ownerAlertsAcrossTenants` (`prisma.service.ts` ~dòng 502) và trong ánh xạ DTO `alerts-api.ts` ~dòng 65 hiện trả **id người ack** cho owner (đã đọc) — ⇒ owner thấy id của admin. Sửa: ở đường owner trả `'hub'` khi có `acknowledged_at` (hoặc `null` khi chưa ack), không trả id; đường admin (`operatorAlerts…`, dòng ~388) giữ nguyên. Kiểm `apps/web` có dùng `acknowledgedBy` để hiển thị không (**dev phải xác minh**) và sửa kiểu.

6. **Truy vết thao tác ghi của admin giữa S1 và S2b/S3c — đã chọn: KHÔNG thêm dòng `admin_audit_log` cho route ghi của `viaOperator` ở S1.** Lý do: S1 đã cỡ L (đụng guard chạy mọi request, repository, 5+ điểm audit); thêm ghi `admin_audit_log` cho từng route ghi buộc mở rộng tập hành động đóng (§3.1.1) và tạo cặp hành-động/nhật-ký trong cùng transaction ở ~40 chỗ — rủi ro lớn hơn lợi ích cho một cửa sổ ngắn (S2b làm `viaOperator` gần như hết quyền ghi; quota chuyển sang S3c có `project.quota`). Thay vào đó: (i) S1 mở rộng log server — với request **không phải GET** của `viaOperator` ghi thêm `logger.info({operator, projectId, method, route, requestId}, 'operator.write')` (id, không email; qua `scrubSecrets`); (ii) **ADR 0277 nêu rõ rủi ro**: trong khoảng S1→S2b, hành động ghi của admin ở console cũ — kể cả `ack` cảnh báo — hiện dưới `actor='hub'` ở tenant và chỉ truy ra qua log server, không qua `admin_audit_log`; (iii) khuyến nghị thứ tự ship rút ngắn khoảng này (S2b ngay sau S2). Nếu Admin không chấp nhận rủi ro này: đổi thành ghi một dòng `admin_audit_log` (thêm hành động `project.write` vào §3.1.1 + i18n + test) — chưa chọn.

### 3.2 Khoá tài khoản — cột mới trên `hub.users`
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `locked_at` | `timestamptz NULL` | NULL = hoạt động |
| `locked_by` | `uuid NULL` FK `users(id)` | admin khoá |
| `lock_reason` | `text NULL` | nội bộ, ≥10 ký tự; **không bao giờ** trả cho người bị khoá |
| `lock_ref` | `varchar(12) NULL` | mã tham chiếu ngắn ngẫu nhiên (vd `LK-7F3A9C`) để người bị khoá nêu khi kháng nghị; sinh lúc khoá |

`CHECK ((locked_at IS NULL) = (locked_by IS NULL))`. Index: partial `CREATE INDEX users_locked_idx ON hub.users (locked_at) WHERE locked_at IS NOT NULL` (đếm "đang khoá" nhanh).
- BB-5: `users` không có `tenant_id`, không RLS (hiện trạng, qua `IdentityRepository`). Giữ nguyên — thêm hàm `IdentityRepository.lockUser/unlockUser` (không rải `prisma.user.` ra ngoài — gate `bb5` có `user` trong `MODELS`).
- Ai ghi: chỉ `AdminAccountsService` (sau `OperatorGuard`). Ai đọc: `SessionGuard` (qua `include: { user: true }` — **cột mới đi theo, +0 truy vấn**), `AuthService` (login/refresh), trang admin.
- **Lịch sử** (ai khoá khi nào, lần nào) nằm ở `admin_audit_log`; bảng `users` chỉ giữ trạng thái hiện tại.

### 3.3 Khoá project — cột mới trên `hub.projects`
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `locked_at` | `timestamptz NULL` | NULL = hoạt động |
| `locked_by` | `uuid NULL` FK `users(id)` ON DELETE SET NULL | |
| `lock_reason` | `text NULL` | nội bộ; owner/provider không thấy |
| `lock_ref` | `varchar(12) NULL` | như trên |

`CHECK ((locked_at IS NULL) = (lock_ref IS NULL))`. `projects` là bảng GỐC (id = tenant_id, không `tenant_id`, không RLS — comment ở `prisma.service.ts` "Project + API key"). Cột đi cùng dòng project nên **được nạp bởi đúng các truy vấn project hiện có của ingest** (§6.3). Không index riêng (không lọc ở đường nóng); trang admin lọc `locked_at IS NOT NULL` trên ≤ vài trăm dòng.
- Ai ghi: `AdminProjectsService`. Ai đọc: **ingest** (`/hooks` và `/v1/p/:project/events`), console `GET /projects` (cờ `locked` cho banner), admin.

### 3.4 `hub.feedback_threads` và `hub.feedback_messages` (mới)
Hội thoại góp ý của người dùng thường với Hub.

`feedback_threads`:
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | `uuid` PK | `gen_random_uuid()` hoặc app sinh (theo `Project.id` đang app sinh — chọn theo `Alert`; **chưa xác minh** convention, theo model gần nhất) |
| `user_id` | `uuid NOT NULL` FK `users(id)` ON DELETE CASCADE | chủ hội thoại |
| `title` | `varchar(80) NOT NULL` | mặc định chuỗi hằng "Không có tiêu đề feedback" CHỈ ở client; server từ chối tiêu đề rỗng/bằng mặc định khi tạo (422 `validation_failed` field `title`) |
| `type` | `varchar(10) NOT NULL` CHECK IN (`bug`,`idea`,`question`) | khớp mock `MYTYPE`: Lỗi/Góp ý/Câu hỏi |
| `status` | `varchar(8) NOT NULL DEFAULT 'new'` CHECK IN (`new`,`wip`,`done`) | khớp mock `FST` (Mới/Đang xử lý/Đã xử lý) |
| `project_id` | `uuid NULL` FK `projects(id)` ON DELETE SET NULL | project người dùng đang đứng, bỏ được |
| `project_slug` | `varchar(64) NULL` | ảnh chụp slug (project có thể đổi/xoá) |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `last_message_at` | `timestamptz NOT NULL DEFAULT now()` | cập nhật mỗi tin |
| `user_read_at` | `timestamptz NULL` | người dùng đã đọc tới đâu |
| `admin_read_at` | `timestamptz NULL` | **hộp thư admin dùng chung**: một mốc, không theo từng admin (đề xuất, mock `unread` là cờ chung) |
| `msg_count` | `int NOT NULL DEFAULT 0` | trần 200 tin/hội thoại |

Index: `(user_id, last_message_at DESC, id DESC)` (danh sách của tôi); `(status, last_message_at DESC, id DESC)` (hộp thư admin); partial `(last_message_at DESC) WHERE status = 'new'` (đếm badge sidebar).

`feedback_messages`:
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | `uuid` PK | |
| `thread_id` | `uuid NOT NULL` FK `feedback_threads(id)` ON DELETE CASCADE | |
| `author_kind` | `varchar(5) NOT NULL` CHECK IN (`user`,`admin`) | |
| `author_id` | `uuid NOT NULL` FK `users(id)` | admin trả lời cũng ghi id thật (nhật ký nội bộ) nhưng **UI hiện nhãn "Hub"**, không email (§5.5) |
| `body` | `text NOT NULL` CHECK (`length(body) BETWEEN 1 AND 2000`) | đã **che secret** trước khi lưu (§4.4.3); user ≤1000 ký tự (mock `MAXLEN`), admin ≤2000 |
| `redacted_count` | `smallint NOT NULL DEFAULT 0` | số chuỗi đã che |
| `client_msg_id` | `uuid NOT NULL` | idempotency của gửi |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

Index/unique: `UNIQUE (author_id, client_msg_id)`; `(thread_id, created_at, id)`; `(author_id, created_at DESC) WHERE author_kind = 'user'` (đếm rate limit §4.4.2).
- **tenant_id / RLS (BB-5):** KHÔNG `tenant_id`. Góp ý thuộc về **người dùng** và gửi cho **hub** (hỗ trợ), không phải dữ liệu nghiệp vụ của project. `project_id` chỉ là thẻ tham chiếu để admin biết ngữ cảnh; một người dùng gửi góp ý có thể đứng ở "tầng tài khoản" không có project. Gắn `tenant_id` sẽ (a) buộc phải có project, (b) khiến owner project thấy góp ý của developer trong project — sai quyền. Thay RLS bằng: **mọi hàm của `FeedbackRepository` nhận `userId` bắt buộc và đặt vào `WHERE`** (không có hàm nào list/get theo `id` đơn thuần); hàm của admin ở `AdminFeedbackRepository` tách riêng, chỉ gọi sau `OperatorGuard`. Gate: `prisma.feedback…` ngoài `libs/database/src/` = 0 (thêm model vào `MODELS` ở `verify/lib/gates.ts` dòng 141). Test IDOR §11.
- Ai ghi: người dùng (tin `user`), admin (tin `admin`, đổi `status`, `admin_read_at`). Ai đọc: chủ thread (chỉ thread của mình); admin (tất cả).

### 3.5 Thông báo từ Hub (mới)
`hub.hub_notices`:
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | `uuid` PK | |
| `client_request_id` | `uuid NOT NULL UNIQUE` | idempotency của "Gửi" (bấm đúp) |
| `created_by` | `uuid NOT NULL` FK `users(id)` | admin gửi |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `target_kind` | `varchar(8) NOT NULL` CHECK IN (`hub`,`account`,`project`) | |
| `target_user_id` | `uuid NULL` FK `users(id)` | khi `account` |
| `target_project_id` | `uuid NULL` FK `projects(id)` ON DELETE CASCADE | khi `project` — gửi cho **owner** của project (§14 #17, khác nhãn mock) |
| `level` | `varchar(8) NOT NULL` CHECK IN (`info`,`warning`,`critical`) | mock "Thông tin/Cảnh báo/Khẩn" |
| `title` | `varchar(80) NOT NULL` | |
| `body` | `varchar(600) NOT NULL` | văn bản thuần; cấm HTML; che secret như §4.4.3 |
| `channel_banner` | `boolean NOT NULL` | |
| `channel_email` | `boolean NOT NULL` | CHECK `channel_banner OR channel_email` |
| `expires_at` | `timestamptz NOT NULL` | tối thiểu `created_at + 5 phút`, tối đa `+90 ngày` (**đề xuất**); mock mặc định 7 ngày |
| `revoked_at` / `revoked_by` / `revoke_reason` | `timestamptz NULL` / `uuid NULL` / `text NULL` | thu hồi chỉ ảnh hưởng **banner**; email đã gửi không thu hồi |
| `recipient_estimate` | `int NOT NULL` | số tài khoản ước tính lúc gửi (hiện ở mock "Người nhận ~") |
| `email_total` / `email_sent` / `email_failed` | `int NOT NULL DEFAULT 0` | tiến độ gửi email (đếm bởi worker) |

Index: `(created_at DESC, id DESC)`; `(expires_at) WHERE revoked_at IS NULL` (lọc "đang hiển thị"); `(target_project_id) WHERE target_kind='project'`; `(target_user_id) WHERE target_kind='account'`.

`hub.notice_receipts` (trạng thái đọc/đóng **của từng người**):
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `notice_id` | `uuid` FK `hub_notices(id)` ON DELETE CASCADE | |
| `user_id` | `uuid` FK `users(id)` ON DELETE CASCADE | |
| `read_at` | `timestamptz NULL` | |
| `dismissed_at` | `timestamptz NULL` | bấm ✕ (đóng) |
| PK `(notice_id, user_id)`; index `(user_id)` | | tạo **lười** (upsert khi đọc/đóng) — không fan-out cho thông báo toàn hub |

`hub.notice_emails` — outbox email (mới, mô phỏng `alert_emails`; hàng đợi gửi ở §8):
`id uuid PK`, `notice_id` FK CASCADE, `user_id` FK, `to_email varchar(254)` (ảnh chụp, đã xác minh), `state` (`PENDING|SENT|FAILED|SUPPRESSED`), `attempts smallint`, `next_attempt_at`, `lease_until`, `lease_token`, `sent_at`, `last_error varchar(200)`, `UNIQUE (notice_id, user_id)`. Index `(state, next_attempt_at) WHERE state = 'PENDING'`.
- **tenant_id / RLS (BB-5):** cả ba bảng KHÔNG `tenant_id`/RLS. Thông báo là kênh **hub → người dùng**; đối tượng nhận là người/ project nhưng nội dung thuộc hub. Nhắm project dùng `target_project_id` (tham chiếu, không phải khoá cô lập); phép "ai nhận" được tính bằng JOIN `project_members` (role=owner) trong SQL của repository. Truy cập duy nhất qua `NoticeRepository`/`AdminNoticeRepository`; hàm của người dùng luôn kèm `userId`. Gate như §3.4.
- Ai ghi: admin (`hub_notices`, `notice_emails`), người dùng (`notice_receipts` của chính mình), worker (`notice_emails`, đếm). Ai đọc: người dùng — chỉ thông báo **hiển thị cho mình**; admin — tất cả.

### 3.6 `hub.admin_signals` — Tín hiệu đáng ngờ (mới)
| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | `uuid` PK | |
| `rule` | `varchar(32) NOT NULL` | `rejected_surge`, `project_burst`, `feedback_spam`, `key_anomaly` (§7) |
| `severity` | `varchar(8) NOT NULL` | `info`/`warning`/`critical` |
| `state` | `varchar(10) NOT NULL DEFAULT 'new'` | `new`/`seen`/`dismissed`/`resolved` (`resolved` do hệ thống khi điều kiện hết; mock chỉ có 3 — thêm `resolved` ẩn mặc định) |
| `dedupe_key` | `varchar(96) NOT NULL` | vd `rejected_surge:<sourceId>`; **UNIQUE partial** `WHERE state IN ('new','seen')` → tối đa 1 tín hiệu mở / khoá |
| `subject_kind` | `varchar(8) NOT NULL` | `account`/`project` |
| `subject_user_id` | `uuid NULL` | |
| `subject_project_id` | `uuid NULL` | không FK |
| `subject_label` | `varchar(255) NOT NULL` | email/slug ảnh chụp |
| `evidence` | `jsonb NOT NULL` | `[{k:'rejected_pct_1h', v:63}, …]` — chỉ số, khoá thuộc danh sách cho phép theo từng luật |
| `opened_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `last_eval_at` | `timestamptz NOT NULL` | lần job thấy điều kiện còn đúng |
| `seen_by`/`seen_at`, `dismissed_by`/`dismissed_at`/`dismiss_reason`, `resolved_at` | | |

Index: `(state, severity, opened_at DESC)`; UNIQUE partial trên `dedupe_key`; `(subject_project_id)`, `(subject_user_id)`.
- BB-5: không `tenant_id`/RLS — dữ liệu *của hub* về hành vi, tạo bởi job worker qua escape hatch xuyên tenant có tên (§7.3). `evidence` KHÔNG chứa IP, payload, key; tên key chỉ là `serviceName` (nhãn) — mock dòng 4 "Key dùng bất thường… Admin chỉ thấy nhãn key".
- Ai ghi: job `admin-signals` ở `hub-worker`; admin (đánh dấu đã xem/bỏ qua). Ai đọc: admin.

### 3.7 Bảng/cột KHÔNG thêm
- Không bảng "vai trò admin"/"quyền" (cố ý, §2.2).
- Không cache khoá project ở Redis (BB-2: Redis không thể là nguồn của quyết định chặn; xem §6.3).
- `auth_audit` (đã có) dùng lại để ghi `feedback.rate_limited` (đếm cho luật `feedback_spam`) và `account.locked_login_attempt` — không thêm bảng.


---

## 4. API

### 4.0 Quy ước chung
- Tiền tố: admin `/api/v1/admin/**`; người dùng `/api/v1/feedback/**`, `/api/v1/notices/**`. Cùng ứng dụng hub-api (`apps/hub-api/src/modules/`); module mới `modules/admin/`
  (controller + service theo từng mảng), `modules/feedback/`, `modules/notices/`. Đăng ký ở `AppModule` (chưa xác minh tên file — dev tìm bằng `grep -rn "AlertsController" apps/hub-api/src`).
- Auth: cookie phiên qua `SessionGuard` (`apps/hub-api/src/modules/auth/session.guard.ts`): JWT + MỘT truy vấn phiên/user + **CSRF double-submit cho POST/PUT/PATCH/DELETE** (403 `csrf_failed`). Mọi route mới
  dưới `SessionGuard` ⇒ CSRF tự động có; không route nào bỏ guard này.
- Khuôn lỗi 5 trường (`docs/ERRORS.md`): `{error, message, fix, docsUrl, requestId, …params, detail?}`; `ServiceExceptionFilter` áp cho `/api/v1/*` (`isDevFacingPath`). Ném bằng `hubError(code, params, detail)` (`apps/hub-api/src/modules/errors/hub-error.ts`). `detail` = tiếng Việt cho console.
- **Mã lỗi MỚI** (thêm `libs/common/src/errors/catalog.ts` — khuôn `{status, message(en), params?, fix:(p)=>string}` — + mục `## <mã>` ở `docs/ERRORS.md`; test `libs/common/test/error-catalog.spec.ts` đỏ nếu thiếu):

| Mã | Status | `params` | Khi nào |
|---|---|---|---|
| `account_locked` | 403 | `lockRef` | tài khoản bị khoá: login/refresh/OAuth/`SessionGuard`. Body KHÔNG có lý do nội bộ. Các route `/auth/*` dùng `authError()` (`apps/hub-api/src/modules/auth/auth-errors.ts`, khuôn `{error,message}` riêng, KHÔNG qua filter) ⇒ thêm `account_locked` vào cả `MESSAGES` của file đó lẫn catalog |
| `project_locked` | **423** | — | ingest `/hooks/*` và `POST /v1/p/:project/events` vào project bị khoá (§6.3). Body chuẩn, **không** lộ lý do/`lockRef` cho bên gọi (có thể là provider) |
| `feedback_rate_limited` | 429 | `retryAfter` | vượt giới hạn gửi góp ý (§4.4.2); filter tự đặt `Retry-After` khi có `retryAfter` |
| `notice_rate_limited` | 429 | `retryAfter` | admin gửi thông báo quá nhanh (§8.4) |
| `admin_target_protected` | 409 | — | khoá chính mình / khoá admin khác |

- Dùng lại mã sẵn có: `operator_required` (403), `email_not_verified` (403), `not_found` (404, **cùng một body** cho "không tồn tại" và "không phải của bạn" — như `PROJECT_NOT_FOUND`
  ở `project-scope.guard.ts`), `validation_failed` (422, kèm `field`; helper `invalid()` ở `projects.controller.ts`), `invalid_cursor` (400), `conflict` (409), `rate_limited`.
  `reason` thiếu/ngắn ⇒ `validation_failed` `field:"reason"`. Quota thấp hơn mức dùng ⇒ `validation_failed` `field:"storageQuotaMb"`.
- Phân trang: keyset `(created_at, id)` + `?before=`/`?after=`/`?cursor=` theo khuôn đã có của `listAuditPage`/`alerts-api.ts` (`parsePageCursor`, `apps/hub-api/src/modules/api/list-params.ts`; ADR-163), `limit` ≤100 (mặc định 25). Lỗi cursor ⇒ `invalid_cursor`. Phản hồi `{items, nextCursor|null, prevCursor|null, total?}` — `total` chỉ khi rẻ (đếm có index).
- **Idempotency của hành động admin:** khoá/mở khoá/thu hồi/đánh dấu là **idempotent theo trạng thái đích**: lặp lại khi đã ở trạng thái đó ⇒ `200 {changed:false}`, KHÔNG ghi thêm dòng nhật ký, KHÔNG đổi `lock_ref`. Cập nhật có điều kiện `UPDATE … WHERE locked_at IS NULL RETURNING` (tránh race hai admin). Gửi thông báo/tin nhắn dùng `clientRequestId`/`clientMsgId` (UUID) duy nhất.
- Giới hạn tần suất admin: không đặt trần cho GET; trần cho **ghi**: (a) khoá/mở khoá/đổi hạn mức tổng ≤60/giờ/admin (đếm Postgres `admin_audit_log`, **đề xuất**); (b) thông báo §8.4. Không Redis (§4.4.2).
- Mọi truy vấn xuyên tenant của khu admin đi qua **escape hatch có tên** `admin*AcrossTenants(…)` trong `libs/database/src/prisma.service.ts` (dùng `systemTx('admin: <lý do>', …)` — mẫu `operatorProjectUsage`, `projectStatsAcrossTenants`),
  chỉ được gọi từ `apps/hub-api/src/modules/admin/` (+ job tín hiệu ở worker); thêm gate `admin-cross-tenant` ở `verify/lib/gates.ts` (mẫu `operator-alerts`, dòng ~275). Chỉ trả **số đếm và siêu dữ liệu**.

### 4.1 API cho admin (`@UseGuards(SessionGuard, OperatorGuard)`)

| Route | Mô tả | Body / query | Phản hồi 2xx | Lỗi riêng |
|---|---|---|---|---|
| `GET /admin/overview` | Số liệu Tổng quan (§5.1) | — | `{accounts:{total,new7d,unverified}, projects:{total,new7d,locked}, events7d:{total,byDay:[{day,count}]}, deliveryFailures24h:{total,byDay:[…]}, storage:{usedBytes,capacityBytes\|null}, attention:[{kind,severity,count,hint,link}]}` | — |
| `GET /admin/accounts` | Danh sách tài khoản | `q` (email chứa, ≤64, ILIKE có escape — dùng `escapeLike` như `findAuditLogPage`; **lưu ý:** `escapeLike` hiện là hàm **không export** trong `tenant-scoped.repository.ts` ~dòng 2494 (đã đọc) — story đầu tiên cần nó (S2 cho `/admin/audit`, nếu S2 chưa merge thì S3c) phải **export hoặc chuyển vào `libs/common`** rồi dùng chung, không sao chép lần thứ hai), `status=active\|locked`, `verified=yes\|no`, cursor | `{items:[{id,email,verified,createdAt,ownedProjects,locked,lockedAt,isAdmin,isSelf}], …}` — **KHÔNG** trả `name`, `passwordHash`, token, `lockReason` | — |
| `POST /admin/accounts/:id/lock` | Khoá | `{reason}` (≥10, ≤500) | `{id, locked:true, changed, lockRef}` | `admin_target_protected` (mục tiêu là chính mình hoặc `is_operator`), `not_found` |
| `POST /admin/accounts/:id/unlock` | Mở khoá | `{reason}` | `{id, locked:false, changed}` | `not_found` |
| `GET /admin/projects` | Danh sách project & dung lượng | `q` (slug), `env`, `status=active\|locked`, `usage=over75\|over90`, cursor | `{items:[{id,slug,env,owners:[{email}],ownerCount,usedBytes,quotaBytes,level,locked,lockedAt,createdAt}], …}`; `owners` = tối đa 2 email owner + `ownerCount` | — |
| `POST /admin/projects/:id/lock` / `unlock` | Khoá/mở khoá project | `{reason}` | `{id, locked, changed, lockRef?}` | `not_found` |
| `PUT /admin/projects/:id/storage-quota` | Đổi hạn mức | `{storageQuotaMb:int 1–102400\|null, reason}` | `{id, storageQuotaMb, quotaBytes}` | `validation_failed`: thiếu `reason`; `storageQuotaMb` < mức dùng hiện tại (mock yêu cầu — §14 #5) |
| `GET /admin/signals` | Tín hiệu | `state` (mặc định `new,seen`), `severity`, `rule`, cursor | `{items:[{id,rule,severity,state,subject:{kind,label},evidence:[{k,v}],openedAt,lastEvalAt}], counts:{new,seen}}` (câu tóm tắt dựng ở web theo `rule`+`evidence`) | — |
| `POST /admin/signals/:id/seen` | Đánh dấu đã xem | — | `{id,state:'seen',changed}` | — |
| `POST /admin/signals/:id/dismiss` | Bỏ qua | `{reason}` | `{id,state:'dismissed',changed}` | — |
| `GET /admin/feedback` | Hộp thư | `status`, `type`, `unread=1`, `q` (tiêu đề), cursor | `{items:[{id,title,type,status,userEmail,projectSlug,lastMessageAt,unread}], counts:{new,wip,done}}` — không có `preview` nội dung ở danh sách (đề xuất) | — |
| `GET /admin/feedback/:id` | Một hội thoại | — | `{id,title,type,status,userEmail,projectSlug,createdAt,messages:[{id,from:'user'\|'hub',body,at}]}`; đặt `admin_read_at=now()` (idempotent, **không** ghi nhật ký) | `not_found` |
| `POST /admin/feedback/:id/messages` | Trả lời | `{body ≤2000, clientMsgId}` | `{message, status}`; nếu `status='new'` ⇒ `wip` | `validation_failed`, `conflict` (đủ 200 tin) |
| `PATCH /admin/feedback/:id` | Đổi trạng thái | `{status:'new'\|'wip'\|'done'}` | `{id,status,changed}` | — |
| `GET /admin/notices` | Lịch sử đã gửi | cursor | `{items:[{id,title,level,target:{kind,label},channels:[…],recipientEstimate,emailTotal,emailSent,emailFailed,state:'active'\|'expired'\|'revoked',createdAt,expiresAt,createdByEmail}], …}` | — |
| `POST /admin/notices/estimate` | Ước tính người nhận (xem trước) | `{target:{kind,userEmail?\|projectSlug?}, channels}` | `{recipients, emailRecipients}` (không trả danh sách) | `not_found` nếu đích không có |
| `POST /admin/notices` | Gửi thông báo | `{clientRequestId, target:{kind, userEmail?\|projectSlug?}, channels:{banner,email}, level, title≤80, body≤600, expiresAt}` | `201 {id, recipientEstimate, emailTotal}`; lặp `clientRequestId` ⇒ `200` + cùng bản ghi | `notice_rate_limited`, `validation_failed`, `not_found` (đích) |
| `POST /admin/notices/:id/revoke` | Thu hồi banner | `{reason}` | `{id, state:'revoked', changed}` | — |
| `GET /admin/audit` | Nhật ký admin | `actor` (email chứa), `action` (tiền tố), `target` (chứa), `from`/`to`, cursor | `{items:[{id,at,actorEmail,action,targetKind,targetLabel,reason,meta}], …}` | — |
| (dùng lại) `/api/v1/alerts*`, `/api/v1/me/alert-preferences*` | Cảnh báo hệ thống | giữ nguyên | giữ nguyên | giữ nguyên (§5.8) |

Ghi chú:
- Không làm `GET /admin/accounts/:id` ở v1 (mock chỉ có bảng).
- `owners[].email` — **chưa xác minh** `GET /projects` có trả owner; `adminProjectsAcrossTenants()` tự JOIN `project_members` (role=owner) + `users`.
- `lockReason` KHÔNG ra khỏi API nào ngoài `GET /admin/audit` (`reason`).
- Mọi `POST/PUT/PATCH` đổi trạng thái: ghi `admin_audit_log` **cùng transaction** (§3.1).

### 4.2 Quota — route cũ
`PUT /api/v1/projects/:projectId/storage-quota` (`projects.controller.ts` ~dòng 182–204, `OperatorGuard`) **giữ tồn tại** nhưng thêm bắt buộc `reason` (≥10) + ghi `admin_audit_log` `project.quota`, đồng thời sửa audit tenant theo §3.1.2(3). Trang admin gọi route mới; cả hai chia sẻ MỘT service (`AdminProjectsService.setQuota`). Nơi web gọi route cũ: **chưa xác minh** — `grep -rn "storage-quota" apps/web/src`.

### 4.3 API cho người dùng thường (`SessionGuard`; không `OperatorGuard`)

| Route | Mô tả | Body | Phản hồi | Lỗi |
|---|---|---|---|---|
| `GET /feedback` | Lịch sử của tôi | cursor, limit | `{items:[{id,title,type,status,projectSlug,lastMessageAt,unread}], nextCursor}` | — |
| `GET /feedback/unread-count` | Số hội thoại có phản hồi chưa đọc | — | `{unread:n}` — 1 truy vấn đếm có index | — |
| `POST /feedback` | Tạo hội thoại + tin đầu | `{clientMsgId, title(1–80), type, body(1–1000), projectId?}` | `201 {thread, message, redacted:n}` | `email_not_verified`, `feedback_rate_limited`, `validation_failed` (tiêu đề rỗng/bằng chuỗi mặc định/chỉ khoảng trắng), `not_found` (projectId không phải project của tôi) |
| `GET /feedback/:id` | Một hội thoại của tôi | — | `{thread, messages:[{id,from:'user'\|'hub',body,at}]}`; đặt `user_read_at=now()` | `not_found` (không tồn tại **hoặc** không phải của tôi — cùng body) |
| `POST /feedback/:id/messages` | Nhắn tiếp | `{clientMsgId, body(1–1000)}` | `201 {message, status, redacted:n}`; nếu thread `done` ⇒ `wip` | `email_not_verified`, `feedback_rate_limited`, `not_found`, `conflict` (đủ 200 tin) |
| `PATCH /feedback/:id` | Đổi tên tại chỗ | `{title}` | `{id,title}` | `validation_failed`, `not_found` |
| `GET /notices` | Thông báo đang hiển thị cho tôi | — | `{items:[{id,level,title,body,createdAt,expiresAt,read,dismissed}], unread:n, criticalUnread:n}` (≤20 mới nhất; thứ tự §8.3) | — |
| `POST /notices/:id/read` / `dismiss` | Đánh dấu đọc / đóng | — | `{id,read,dismissed}` (upsert `notice_receipts`) | `not_found` nếu thông báo không hiển thị cho tôi |
| `POST /notices/read-all` | Đọc hết | — | `{updated:n}` | — |

- **Không socket** cho góp ý/thông báo (v1): web poll `GET /feedback/unread-count` và `GET /notices` mỗi 60 giây khi tab hiển thị (+ khi mở/đóng popup, khi focus lại tab) qua React Query (`apps/web/src/lib/hub/query-provider.tsx`, `queries.ts`). Realtime hiện theo project qua `GET /auth/socket-ticket?projectId=` — không hợp cho tầng tài khoản; không thêm kênh/pub-sub Redis.
- `projectId` trong `POST /feedback` KHÔNG đi qua `ProjectScopeGuard` (guard đó ghi `operator.access` cho admin và đòi scope). Service tự kiểm **thành viên thật** qua `identity().findMembershipRole(userId, projectId)` (không tính `viaOperator`): admin kèm project người khác ⇒ `not_found`.

### 4.4 Cơ chế dùng chung cho góp ý

#### 4.4.1 Điều kiện gửi
`principal.emailVerified === true` (đã có ở `UserPrincipal`); chưa ⇒ `403 email_not_verified`. UI hiện khung "Hãy xác minh email" + nút "Gửi lại email xác minh" (`POST /auth/resend-verification` đã có — `auth.controller.ts`). Đọc góp ý của mình **không** cần xác minh.

#### 4.4.2 Rate limit chống spam — **đếm bằng Postgres, KHÔNG Redis**
`AuthRateLimiter` (`apps/hub-api/src/modules/auth/rate-limit.ts`) dùng Redis `EVAL` (1 lệnh) cho console, "KHÔNG tính vào R1" của ingest, nhưng quota Upstash vẫn có thật; đã có tiền lệ **đếm ở Postgres** cho đường console (`sendTestAlertEmail`: 3 lần/giờ qua `auth_audit`). Chọn Postgres ⇒ không đụng Redis nên `redis-budget.spec.ts` không đổi.

Trần (**đề xuất**, hằng số ở `libs/common/src/limits.ts`; env `FEEDBACK_*` ghi đè):
| Trần | Giá trị | Cách đếm |
|---|---|---|
| Tin của người dùng | **5 tin / 10 phút** (khớp lời nhắc mock "Tối đa 5 góp ý mỗi 10 phút"), **40 tin / 24 giờ** | `SELECT count(*), min(created_at) FROM feedback_messages WHERE author_id=$u AND author_kind='user' AND created_at > now()-<cửa sổ>` — index `(author_id, created_at DESC) WHERE author_kind='user'` |
| Hội thoại MỚI | 8 / 24 giờ | `count(*) FROM feedback_threads WHERE user_id=$u AND created_at > now()-'24h'` |
| Tin / hội thoại | 200 | `msg_count` |
| Độ dài | 1000 (user) / 2000 (admin); tiêu đề 80 | CHECK + validate |

`retryAfter` = số giây tới khi tin cũ nhất trong cửa sổ rời khỏi cửa sổ. Race: bọc kiểm+ghi trong một transaction với `pg_advisory_xact_lock(hashtextextended($userId::text,0))` ⇒ không vượt trần. Khi từ chối: `recordAuthAudit({userId, action:'feedback.rate_limited', ip})` (bảng `auth_audit` có sẵn, `identity.repository.ts` ~468) — nguồn cho luật `feedback_spam` (§7). **Chứng minh không đụng đường nóng:** route nằm ngoài `IngestService`/`ApiKeyGuard`; `FeedbackController` không inject `RedisService` (test cấu trúc mẫu dòng ~675 `redis-budget.spec.ts`: `expect(Reflect.getMetadata('design:paramtypes', FeedbackController).includes(RedisService)).toBe(false)`); DB chỉ chạm bảng feedback, khác bảng của ingest.

#### 4.4.3 Che secret khi lưu (`hk_`, `whsec_`…) — hàm RIÊNG, không đụng `scrubSecrets`
- **Không sửa `scrubSecrets`/`PATTERNS` dùng chung.** `scrubSecrets` (`libs/common/src/auth/redact.ts`) được `logger.ts`, `log-line.ts`, `sentry.ts`, `apps/web/src/lib/sentry/scrub.ts`, `quota/*` gọi trên **mọi** dòng log/sự kiện Sentry. Thêm hex-64 hay URL-có-credential vào đó sẽ **làm hỏng log và Sentry** (hex-64 che nhầm `trace_id`/sha256/id hợp lệ trong log; URL credential đổi chuỗi log) — và đổi `PATTERN_MIN_SAMPLES`/`SECRET_PATTERN_COUNT` mà test `redact-min-match` + ADR-256 phụ thuộc. Mẫu thêm cho góp ý/thông báo chỉ áp cho **văn bản người dùng/admin gõ**, không cho log.
- **Cách làm:** (1) trong `redact.ts` chỉ **export** danh sách mẫu hiện có dưới dạng chỉ đọc (`export const SECRET_PATTERNS: readonly [RegExp, string][] = PATTERNS`, hoặc getter) — **không đổi nội dung** nên log/Sentry không đổi; (2) file mới (vd `libs/common/src/feedback/redact-user-text.ts`) định nghĩa **`EXTRA_USER_TEXT_PATTERNS`** riêng và hàm **`redactUserText(s): {text, redacted:number}`** = quét `SECRET_PATTERNS` (tái dùng, KHÔNG sao chép) **rồi** `EXTRA_USER_TEXT_PATTERNS`. Định dạng thay thế **`[đã che: <tiền-tố>…]`** (vd `[đã che: hk_live_…]`) thuộc hàm riêng này — khác định dạng `hk_live_***` của `scrubSecrets`; tiền-tố lấy theo từng mẫu (bảng ánh xạ mẫu→tiền tố, không lấy từ chính khớp để không lộ thêm ký tự).
- `EXTRA_USER_TEXT_PATTERNS` (đề xuất; mỗi mẫu khớp ≥ 8 ký tự; có test riêng — KHÔNG thêm vào `PATTERN_MIN_SAMPLES` của log vì không thuộc `PATTERNS` log; nhưng test của hàm riêng phải có mẫu thử cho **từng** mẫu): Stripe `\bsk_(live|test)_[A-Za-z0-9]{8,}`, `\brk_(live|test)_[A-Za-z0-9]{8,}`; GitHub token `\bgh[pousr]_[A-Za-z0-9]{20,}`; JWT `eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}`; hex 64 `\b[0-9a-fA-F]{64}\b` (nghi checksum/secret PayOS; **dễ báo nhầm** sha256 hợp lệ — §14 #8); URL kèm thông tin xác thực `\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]{3,}@`.
- **Hành vi:** server thay mỗi khớp bằng `[đã che: <tiền-tố>…]`, lưu **bản đã che** (bản gốc không bao giờ ghi DB/log), trả `redacted:n`; UI hiện toast "Đã che n chuỗi giống secret". **Idempotent:** chạy lần hai trên văn bản đã che không đổi (mẫu thay thế không khớp lại mẫu nào). Che chạy ở service (không tin client), áp cho **tin của admin** và nội dung **thông báo** (§8). Client có gợi ý tức thời (cùng danh sách mẫu, đặt ở `libs/common`, đổi dòng cảnh báo sang màu nhấn khi khớp) nhưng không thay server.
- Giới hạn: che theo mẫu **không đảm bảo** bắt mọi secret; dòng cảnh báo cố định dưới ô nhập vẫn bắt buộc (mock `.warn-fixed`).
- **Test bắt buộc:** (a) từng mẫu bị che đúng; chuỗi thường và sha256 trong ngữ cảnh khác không bị che ngoài ý muốn theo quyết định #8; (b) idempotent; (c) **hồi quy log:** `scrubSecrets("<64 hex>")` và `scrubSecrets("https://u:pw@host")` **vẫn trả nguyên** (chứng minh danh sách dùng chung không đổi); `redact-min-match.spec.ts` và `SECRET_PATTERN_COUNT` không đổi.

---

## 5. Từng màn

### 5.0 Khung chung của khu admin

**Định tuyến** (Next App Router; **chưa xác minh** `apps/web/src/proxy.ts` có can thiệp vào `/admin` — đọc trước): `apps/web/src/app/(admin)/(hub-admin)/admin/` với `layout.tsx` (`LocaleProvider` + `AuthGuard` + `AdminGuard`, theo khuôn `(account)/layout.tsx`) và các trang:

| URL | Trang | Mock (`GROUPS`) |
|---|---|---|
| `/admin` | Tổng quan | `overview` |
| `/admin/accounts` | Tài khoản | `accounts` |
| `/admin/projects` | Project & dung lượng | `projects` |
| `/admin/signals` | Tín hiệu đáng ngờ | `signals` |
| `/admin/feedback` (`?id=`) | Góp ý | `feedback` |
| `/admin/notices` | Thông báo | `notices` |
| `/admin/audit` | Nhật ký admin | `audit` |
| `/admin/alerts` (`?tab=cfg`) | Cảnh báo hệ thống | `syslerts` |

- Trang kế thừa root layout `(admin)/layout.tsx` (ThemeBootScript, `PreferencesStoreProvider`, `QueryProvider`, Toaster) — không dựng lại.
- `AdminGuard` (client, mới): đọc `useIsOperator()` (`apps/web/src/lib/hub/me-store.ts`); không phải admin ⇒ thay nội dung bằng màn 403 (`error-screen.tsx`/`status-screen.tsx` có sẵn) + nút "Về console", **không** gọi API admin. Server vẫn trả `operator_required` (chiều sâu). Bundle admin tải về cả người thường (không chứa secret) — chấp nhận; dữ liệu chỉ qua API có guard.
- **Header admin** — §9.4.
- **Sidebar** `AdminSidebar` dựng trên `components/ui/sidebar.tsx` (như `app-sidebar.tsx`); dữ liệu ở `components/hub-admin/admin-sidebar-items.ts` theo khuôn `sidebar-items.ts` (`id` + `titleKey` `hubadmin.nav.item.<id>`; mở rộng test `dictionary.spec.ts` để mọi id có khoá). 3 nhóm của mock: **Giám sát** (Tổng quan, Tài khoản, Project & dung lượng, Tín hiệu đáng ngờ) · **Hỗ trợ** (Góp ý, Thông báo) · **Hệ thống** (Nhật ký admin, Cảnh báo hệ thống). Icon lucide nét 1,75: LayoutDashboard, Users, FolderKanban, ShieldAlert, MessageSquare, Megaphone, ScrollText, BellRing. Huy hiệu số: Tín hiệu = `new`, Góp ý = `status=new`, Cảnh báo hệ thống = OPEN chưa xem (poll 60s từ `/admin/overview`; không socket). Chân sidebar: "Về console" (→ `/projects`), "Đăng xuất" (`logout` ở `lib/hub/client.ts`). Mobile: ngăn kéo hiện có (ADR-261).
- **Bốn trạng thái bắt buộc cho MỌI trang** (mock có công tắc `S.st`: Bình thường/Đang tải/Rỗng/Lỗi): tải ⇒ skeleton **đúng hình bố cục** (`components/admin/skeletons.tsx`, `ui/skeleton.tsx`); rỗng ⇒ `EmptyState` (`components/admin/state.tsx`) có icon + 1 câu + (nếu có) hành động; lỗi ⇒ hộp lỗi hiện **`detail`** (tiếng Việt) + `requestId` + nút "Thử lại" (`HubApiError` ở `lib/hub/client.ts`); refetch nền giữ dữ liệu cũ (không nháy skeleton).
- **Bảng**: `simple-table.tsx`/`data-table.tsx` + `cursor-pager.tsx` (Mới nhất/Trước/Sau như `pager()` của mock); dưới `md` chuyển thành thẻ bằng **cùng cơ chế** của console (`mobile-card-specs.ts`, `responsive-table-logic.ts`, `grid-list.tsx`, `use-fit-columns.ts`; ADR-261/271). Thời gian `time-cell.tsx`, id `mono-id.tsx`, trạng thái `status-badge.tsx`.
- **Hộp xác nhận hành động nguy hiểm** (khoá/mở khoá/thu hồi/bỏ qua/đổi hạn mức): `form-dialog.tsx`/`confirm-dialog.tsx` + ô **Lý do** (≥10 ký tự, có đếm, nút xác nhận disable tới khi đủ) — khớp `openDialog({reason})` của mock. Thành công: toast + invalidate query; lỗi: giữ dialog mở, hiện `detail`.

### 5.1 Tổng quan (`/admin`) — mock `pOverview`
- **Dữ liệu:** `GET /admin/overview` (một lần gọi; cache tiến trình 30 giây ở server — **đề xuất** (chưa đo), nhiều admin không nhân tải; không Redis). Nguồn số:
  - Tài khoản (tổng, +7 ngày, chưa xác minh): đếm `users` (`created_at`, `email_verified_at`);
  - Project (tổng, +7 ngày, đang khoá): đếm `projects`;
  - Event/ngày: `SUM(count) FROM source_traffic_minutely WHERE outcome='ACCEPTED'` theo ngày UTC. **Bảng này chỉ giữ 7 ngày** (`TRAFFIC_RETENTION_DAYS`, comment ở `SourceTrafficMinutely`) ⇒ **không có số "tuần trước"** từ bảng này; mock có dòng "+4,2% so với tuần trước". **Đề xuất:** v1 bỏ so sánh tuần trước (§14 #9). **Bản chất số liệu (bắt buộc ghi trên UI/tiêu chí nghiệm thu):** `source_traffic_minutely` được `IngestService` **đếm trong bộ nhớ và flush xuống Postgres mỗi `TRAFFIC_FLUSH_MS` (mặc định 60 giây)** (`traffic-recorder.ts`) và "quan sát, được phép thiếu" (lỗi flush bị bỏ qua; instance chết mất tối đa ~1 phút) — tức **không phải sổ cái**. Số "Event/ngày" là *xấp xỉ lưu lượng nhận*, **không** bằng `COUNT(events)`/`COUNT(raw_events)`. `TRAFFIC_RETENTION_DAYS` **cấu hình được** (mặc định 7 — `traffic-retention.ts`): nếu Admin đặt nhỏ hơn 7 thì biểu đồ 7 ngày thiếu đầu; nếu lớn hơn thì vẫn chỉ vẽ 7;
  - Delivery lỗi 24h: cùng cách `projectStatsAcrossTenants` (`prisma.service.ts` ~237) đếm `delivery_attempts` không-2xx qua index `created_at`;
  - Dung lượng toàn hub: `Σ project_usage.used_bytes` (hàm có sẵn `operatorProjectUsage()`) so với `capacityBytes` = env mới `HUB_DB_CAPACITY_MB` (chưa có; thiếu ⇒ ẩn vạch, chỉ hiện tổng; mock "18,4 / 50 GB" cần một con số trần — **chưa xác minh** nguồn);
  - "Cần chú ý": số tín hiệu `new` (+ mức khẩn), số project dùng >90% hạn mức, số góp ý `new`, số cảnh báo OPEN chưa xem (đã có `alertSummary`).
- **Bố cục:** `PageHeader` (tiêu đề, mô tả, nút "Làm mới") · lưới 6 thẻ số · thanh dung lượng toàn hub · 2 biểu đồ 7 ngày (`components/ui/chart.tsx`) · khối "Cần chú ý" (mỗi dòng là nút → trang tương ứng, chấm mức).
- **Trạng thái:** loading (6 thẻ + 2 biểu đồ skeleton — có ở mock); empty (hub mới: số 0 vẫn hiện, "Cần chú ý" ⇒ "Không có gì cần chú ý"); error (hộp lỗi + Thử lại).
- **i18n:** `hubadmin.overview.*`. **Lệch mock:** SVG biểu đồ tự vẽ ⇒ dùng component chart của hệ thống; bỏ so sánh tuần trước.

### 5.2 Tài khoản (`/admin/accounts`) — mock `pAccounts`/`accTable`
- **Cột:** Email (+ badge `admin` nếu `isAdmin`, "(bạn)" nếu `isSelf`) · Xác minh (Đã/Chưa) · Ngày tạo · Project (số project đang là owner) · Trạng thái (Hoạt động/Bị khoá) · Hành động.
- Mock hiện `reason` khoá dưới email; spec **không** trả `lockReason` ở danh sách (§4.1) — admin xem lý do ở Nhật ký admin; muốn thấy ngay ⇒ §14 #10.
- **Bộ lọc** (lưu trên URL, khuôn `lib/hub/list-url.ts`): tìm email (debounce 300ms, `search-input.tsx`), Trạng thái, Xác minh.
- **Hành động mỗi dòng:** "Thông báo" (dialog soạn nhanh §5.6; disable khi bị khoá), "Khoá" (destructive; **disable + tooltip** khi mục tiêu là admin/chính mình — mock `lockDis`), "Mở khoá".
- **Trạng thái:** đủ 4; phân biệt rỗng hẳn ("Chưa có tài khoản nào") và lọc rỗng ("Không có tài khoản nào khớp bộ lọc").
- **Mock lệch với luật hiện có:** mock có tài khoản chưa xác minh với 7 project và `qa.bot` 12 project; nhưng R-14 (ADR-118, `projects.controller.ts` ~dòng 261) trần **3 project nếu chưa xác minh, 10 nếu đã xác minh, admin không giới hạn** ⇒ số liệu mock chỉ minh hoạ (và luật `project_burst` §7 phải tính theo trần này).
- **i18n:** `hubadmin.accounts.*`.

### 5.3 Project & dung lượng (`/admin/projects`) — mock `pProjects`/`prjTable`
- **Cột:** Project (slug, mono) · Owner (email đầu + "+n") · Môi trường · Mức dùng/hạn mức (thanh: ≥90% đỏ, ≥75% vàng — đúng nấc dung lượng hiện có; `level` từ `project_usage`) · Trạng thái · Hành động.
- **Môi trường:** mock dùng `production/staging/development`; thực tế `ProjectEnv` chỉ `test|live` (schema.prisma) ⇒ hiện `test`/`live`.
- **Hành động:** "Hạn mức" (dialog: nhập số, gợi ý nhanh, kiểm ≥ mức dùng, lý do ≥10 — mock `quota`), "Thông báo" (gửi cho owner), "Khoá"/"Mở khoá" (dialog + lý do). Mô tả trang giữ câu mock: "Project bị khoá thì ingest bị từ chối (4xx); dữ liệu cũ vẫn được giữ."
- **Đơn vị:** API là MB (`storageQuotaMb` 1–102400, `null` = mặc định `PROJECT_STORAGE_QUOTA_MB`, 50 theo comment ở schema); UI hiện GB 2 chữ số, đổi sang MB làm tròn lên khi gửi; `null` hiện "(mặc định)". Số mock (0,5–5 GB) chỉ minh hoạ.
- **i18n:** `hubadmin.projects.*`.

### 5.4 Tín hiệu đáng ngờ (`/admin/signals`) — mock `pSignals`/`sigList`
- Mỗi thẻ: chấm mức, tên luật (`hubadmin.signals.rule.<rule>`), đối tượng (chip project/tài khoản), câu tóm tắt dựng ở web theo `rule` + `evidence` (khuôn "code + facts" của nhận định CB6/EG5), lưới bằng chứng (nhãn–số), thời điểm tương đối.
- **Hành động:** "Đánh dấu đã xem" (chỉ khi `new`), "Bỏ qua" (dialog lý do), "Khoá project/tài khoản" (mở dialog khoá của đối tượng; sau khi khoá thành công ⇒ tín hiệu tự `dismissed` với lý do tham chiếu — mock `sig-lock`). Lọc trạng thái (Mới/Đã xem/Đã bỏ qua) và mức.
- **Riêng tư:** bằng chứng chỉ là số. Không IP, không giá trị key (chỉ nhãn `serviceName`).
- **Lệch mock:** mock hiện "Độ giống nội dung 92%"; luật thật dùng **trùng nội dung chuẩn hoá** (§7.2 S3) ⇒ hiện "Tin trùng nhau: 11/14". Mock có 3 trạng thái; thêm `resolved` (hệ thống tự đóng) ẩn mặc định.
- **i18n:** `hubadmin.signals.*`.

### 5.5 Góp ý — phía admin (`/admin/feedback`) — mock `pFeedback`/`fbList`/`fbThread`
- **Bố cục:** thẻ chia đôi: trái = danh sách (lọc Loại + trạng thái), phải = hội thoại; dưới `lg` thành hai màn (nút Quay lại — mock `fb-back`). Danh sách: tiêu đề (đậm nếu chưa đọc), huy hiệu loại + trạng thái, email người gửi, chip project, thời gian.
- **Hội thoại:** tiêu đề + `select` trạng thái (`PATCH /admin/feedback/:id`), danh sách tin, ô trả lời (≤2000) + 3 câu trả lời nhanh (mock `fb-quick`; chuỗi ở i18n, điền vào ô để admin sửa trước khi gửi), nút "Gửi". Gửi ⇒ `new→wip`, ghi nhật ký `feedback.reply` (`meta` chỉ `{threadId}`, **không** nội dung). Đổi trạng thái ⇒ `feedback.status`.
- **Nhãn (mặc định #3):** tin admin hiện nhãn **"Hub"**, **không** badge admin ở phía người dùng ⇒ **mock `user.js` `convHTML` cần sửa** (đang hiện `Hub ${badge('admin')}`).
- **Đã đọc:** mở hội thoại ⇒ `admin_read_at`.
- Đủ 4 trạng thái. **i18n:** `hubadmin.feedback.*`.

### 5.6 Thông báo — phía admin (`/admin/notices`) — mock `pNotices`
- **Hai khối:** (1) biểu mẫu "Soạn thông báo" + khung **Xem trước** cạnh nhau; (2) bảng "Lịch sử đã gửi".
- **Biểu mẫu** (mock `S.nform`): Gửi tới (Toàn hub / Một tài khoản — email / Một project — slug) · Kênh (Banner / Email; ≥1, nếu không: "Chọn ít nhất một kênh.") · Tiêu đề (≤80, có đếm) · Nội dung (≤600, có đếm; "Đừng dán secret") · Mức độ (Thông tin/Cảnh báo/Khẩn — nhóm toggle) · Hết hạn (1 giờ/24 giờ/7 ngày/30 ngày/chọn ngày giờ). "Gửi thông báo" disable tới khi hợp lệ.
- **Xem trước:** banner đúng giao diện người dùng sẽ thấy, mô phỏng email, "Người nhận ước tính: N tài khoản · email tới M (chỉ email đã xác minh)" ⇐ `POST /admin/notices/estimate` (debounce 400ms).
- **Xác nhận trước khi gửi:** dialog tóm tắt đích + số người; **toàn hub** dùng kiểu nguy hiểm (nút đỏ); nhắc "Email đã gửi không thu hồi được; banner thì thu hồi được".
- **Lịch sử:** Thông báo (chấm mức + tiêu đề) · Đích · Kênh · Người nhận ~ · Trạng thái (Đang hiển thị/Đã hết hạn/Đã thu hồi) · Gửi lúc · "Thu hồi" (chỉ khi đang hiển thị; dialog lý do). Thêm cột/phụ chú tiến độ email `đã gửi/tổng · lỗi` (mock chưa có).
- **Từ trang khác:** nút "Thông báo" ở Tài khoản/Project mở dialog soạn nhanh (tiêu đề, nội dung, kênh, mức; hết hạn mặc định 7 ngày) ⇒ cùng API.
- **Đích "một project" = owner của project** (theo yêu cầu Admin) — mock ghi nhãn "Owner + thành viên" ⇒ **mock cần sửa nhãn**.
- **i18n:** `hubadmin.notices.*`.

### 5.7 Nhật ký admin (`/admin/audit`) — mock `pAudit`/`audTable`
- Bảng: Thời điểm · Admin (email) · Hành động (huy hiệu màu theo mock `ACT`) · Đối tượng (`target_label`) · Lý do. Lọc: admin, hành động, khoảng thời gian, tìm đối tượng. Keyset + `cursor-pager`. **Không** nút sửa/xoá. Mô tả giữ câu mock: "Chỉ ghi thêm, không sửa hay xoá. Chỉ admin xem được; người dùng không thấy admin đã vào."
- Dòng `project.view` (gộp 30 phút) có thể ẩn mặc định bằng bộ lọc "Gồm lượt vào project".
- Đủ 4 trạng thái. **i18n:** `hubadmin.audit.*`; tên hành động hiển thị song song định danh kỹ thuật (`account.lock`), theo khuôn `page.audit` (định danh không dịch).

### 5.8 Cảnh báo hệ thống (`/admin/alerts`) — mock `pSys`/`sysList`/`sysConfig`
- **Chuyển trang cấu hình cảnh báo hiện có vào khu admin, không viết lại logic.** Hiện trạng đã đọc: trang `/alerts` (`app/(admin)/(account)/alerts/page.tsx` + `_components/alert-sheet.tsx`) và `/settings` (`(account)/settings/page.tsx`, email cảnh báo CB5, chỉ admin); API `apps/hub-api/src/modules/alerts/alerts.controller.ts`: `GET /alerts`, `GET /alerts/summary` (admin + owner), `POST /alerts/ack-all`, `POST /alerts/:id/ack`, `GET|PUT /me/alert-preferences`, `POST /me/alert-preferences/test-email` (chỉ admin).
- **Hai tab** (mock): **Cảnh báo** (danh sách OPEN/RESOLVED + sheet chi tiết + "Đã xem") và **Cấu hình** (loại cảnh báo gửi email — preset "Chỉ nghiêm trọng"/"Tất cả"; "Gửi email thử"; "Còn k lần trong giờ này" — trần 3/giờ, `sendTestAlertEmail`).
- **Việc làm:** (a) tách thân hai trang thành component dùng chung (`components/alerts/…`) để `/alerts` (owner, ADR-190) và `/admin/alerts` (admin) không nhân đôi mã; (b) với admin: `/alerts` và `/settings` **chuyển hướng** sang `/admin/alerts` và `/admin/alerts?tab=cfg` (khuôn `legacyAccountRedirect` ở `lib/hub/account-routes.ts`) — link trong email cảnh báo cũ và bookmark không gãy; (c) `accountMenuItems()` cập nhật (§9.4); owner không-admin giữ `/alerts` như hiện tại.
- Câu mô tả (mock): "Mọi cảnh báo của hub trên tất cả project. 'Đã xem' chỉ tắt banner; cảnh báo tự đóng khi điều kiện hết đúng."
- **i18n:** giữ `page.alerts.*`; thêm `hubadmin.alerts.*` cho khung/tab. **Mâu thuẫn với gate `hubadmin-no-operator-word` (đã đọc):** trang dùng lại `page.alerts.*`/`page.settings.*` và các chuỗi này CÓ chữ "operator" — `lib/i18n/messages/page-alerts.ts:77` ("Only hub operators can see alerts.", khoá `page.alerts.operator-only`; bản vi dòng 40 "Chỉ người vận hành hub…" cũng lệch bảng tên ADR-275 "admin"), `lib/i18n/messages/page-settings.ts:60` ("…for hub operators only"; bản vi dòng 11) và comment dòng 4 của file đó. Khi hai trang này chuyển vào `/admin/alerts`, chuỗi hiển thị cho admin **phải đổi** sang "admin" (cả vi và en) — HOẶC mở rộng phạm vi gate để *loại trừ* hai file/khoá đó (kém sạch hơn). **Quyết định đề xuất: đổi chuỗi** (đổi khoá `…operator-only` → `…admin-only` hoặc giữ khoá, đổi nội dung; test `dictionary.spec.ts` phải xanh) và giữ gate nguyên văn; khoá cũ mà owner không-admin còn thấy (nếu có) cần rà riêng. Việc này thuộc S7.

### 5.9 Phía người dùng thường — bong bóng góp ý & thông báo — mock `user.js`
Kiến trúc không-nháy ở §9.2.
1. **Bong bóng nổi (FAB)** `FeedbackLauncher`: icon tin nhắn (`MessageSquare`, nét 1,75), góc dưới-phải mọi trang console — gắn vào `app/(admin)/dashboard/layout.tsx` **và** `app/(admin)/(account)/layout.tsx` (**chưa xác minh** layout của `/projects`). Huy hiệu đỏ = số hội thoại có phản hồi chưa đọc (`aria-label` có số); mở/đóng đổi icon `MessageSquare ↔ X`. Không hiện ở đăng nhập/đăng ký, storefront (shop), và **khu admin** (admin dùng cơ chế này ở console thường nếu muốn góp ý).
2. **Popup** (mock `.fbpop`, `role="dialog"`, `aria-modal="false"`): thanh trên = nút bật lịch sử, **ô tiêu đề sửa tại chỗ** (+ gợi ý bút chì), nút "+" (feedback mới), nút đóng. Thân = **cột trái** lịch sử (nút "Góp ý mới" + danh sách: tiêu đề, huy hiệu loại/trạng thái, thời gian, chấm chưa đọc; bấm để nhắn tiếp) + **cột phải** hội thoại (huy hiệu loại/trạng thái/project, tin, ô nhập). Rộng ≥720px hai cột; hẹp: lịch sử là ngăn trượt (mock `hl`); mobile: popup chiếm khung dưới.
3. **Feedback mới:** tiêu đề mặc định hiển thị **"Không có tiêu đề feedback"** (kiểu mờ). Gửi lần đầu khi tiêu đề còn mặc định/rỗng/chỉ khoảng trắng ⇒ **nút Gửi disable** + gợi ý "Đặt tên feedback trước khi gửi" (mock `titleBad`/`updSend`); server vẫn kiểm (422). Loại: Lỗi/Góp ý/Câu hỏi (mặc định Góp ý), gợi ý nội dung đổi theo loại. **Project đang đứng gắn tự động** (chip slug, ✕ để bỏ); tầng tài khoản ⇒ không chip.
4. **Ô nhập:** textarea ≤1000, đếm `n/1000` (đỏ + `aria-invalid` khi vượt), dòng cảnh báo cố định "Đừng dán secret hay API key vào đây (`hk_…`, `whsec_…`)". Chưa xác minh email ⇒ khung cảnh báo + nút gửi lại email, ô nhập disable. Vượt rate limit ⇒ khung "Bạn gửi hơi nhanh. Thử lại sau Ns" đếm ngược theo `retryAfter`, **giữ nguyên nội dung ô nhập**. Gửi lỗi ⇒ tin ở trạng thái "Chưa gửi được" + **Thử lại** (cùng `clientMsgId` ⇒ không nhân đôi).
5. **Tin của Hub:** nhãn "Hub" (mặc định #3).
6. **Thông báo từ Hub (mặc định #2):** gộp vào chuông cảnh báo (`components/alerts/alert-bell.tsx`) với hai tab "Cảnh báo" / "Từ Hub"; huy hiệu = **tổng chưa đọc**. Hệ quả: chuông hiện chỉ render cho admin/owner (`useCanSeeAlerts`) ⇒ phải **hiện cho mọi người dùng đăng nhập**; tab "Cảnh báo" chỉ với `useCanSeeAlerts`; developer/viewer chỉ thấy "Từ Hub". Banner — §8.3.
7. **Mục sidebar "Góp ý" (mặc định #1):** chỉ **mở cùng popup** (không trang riêng); bong bóng là đường chính. Thêm vào `sidebar-items.ts` (id `feedback`, khoá `nav.item.feedback`); `NavItem` hiện chỉ có `url` ⇒ cần cho phép `action` (mở popup) — **chưa xác minh** `app-sidebar.tsx` xử lý thế nào, đọc trước khi sửa.
8. **Trang góp ý toàn trang** (mock có `pagemode`/`side=page`): **không làm v1** — tránh hai UI cho một việc.

### 5.10 Màn cho người bị khoá (xem §6)
- **Tài khoản bị khoá:** trang đăng nhập hiện "Tài khoản của bạn đang bị khoá. Liên hệ <địa chỉ hỗ trợ> và nêu mã LK-…" (`HUB_SUPPORT_EMAIL` chưa có ⇒ §14 #7). Phiên đang mở: `403 account_locked` ⇒ `hubFetch` điều hướng `/login?locked=1` (cùng cách xử lý 401 → `LOGIN_PATH`).
- **Project bị khoá:** banner dính đầu vùng nội dung dashboard (cạnh `StorageBanner`): "Project này đang bị khoá — hub từ chối sự kiện gửi tới. Dữ liệu cũ vẫn xem được." + nút **"Gửi kháng nghị"** mở popup góp ý ở chế độ nháp (loại Câu hỏi, tiêu đề "Kháng nghị khoá project <slug>", đã gắn project). Cờ lấy từ `GET /projects` (`locked`; **chưa xác minh** DTO). Không hiện lý do nội bộ.

---

## 6. Khoá tài khoản / khoá project

Hai cờ độc lập: khoá tài khoản **không** khoá project của người đó (mock: "project của họ không bị khoá theo"), khoá project **không** khoá owner. Mọi khoá/mở khoá: lý do ≥10 ký tự, đảo ngược được, ghi `admin_audit_log` cùng transaction, idempotent theo trạng thái đích (§4.0).

### 6.1 Khoá tài khoản

**Điều kiện được khoá:** mục tiêu **không phải** chính mình và **không** có `is_operator` ⇒ nếu vi phạm: `409 admin_target_protected`. (Hệ quả: không thể tự khoá cả hub; không có "admin khoá admin" — muốn bỏ một admin phải giáng cấp bằng script/DB trước, §14 #6.)

**Một transaction khi khoá** (`AdminAccountsService.lock`):
1. `UPDATE users SET locked_at=now(), locked_by=$admin, lock_reason=$r, lock_ref=$ref WHERE id=$id AND locked_at IS NULL RETURNING …` — 0 dòng ⇒ đã khoá ⇒ `{changed:false}`, dừng.
2. Thu hồi **mọi** phiên: `identity().revokeUserSessions(userId, 'account_locked', now)` (hàm đã dùng bởi `logoutAll`; `auth_sessions.revoke_reason` là `varchar(32)` — `'account_locked'` vừa). Phiên bị thu hồi ⇒ `SessionGuard` (`findLiveSessionWithUser`, lọc `revokedAt: null`) trả 401 ngay request kế tiếp; refresh token bị chặn ở `AuthService.refresh` (`row.revokedAt`).
3. Ghi `admin_audit_log` (`account.lock`, `meta:{ref}`).
Sau COMMIT: `notifyAccessRevoked(userId)` (`apps/hub-api/src/modules/realtime/access-revocation`, đã dùng ở `logout`/`logoutAll`) ngắt socket đang mở.

**Chặn đăng nhập/cấp phiên (chỗ code phải chạm):**
- `AuthService.issueSession(userId, …)` (`auth.service.ts`; được gọi ở đăng nhập mật khẩu dòng ~241, refresh ~275, và luồng reset-password/accept-invitation/OAuth ~350) là **điểm hẹp duy nhất cấp phiên** ⇒ thêm kiểm `users.locked_at` ở đây (đọc user đã có trong tx), ném `authError(403,'account_locked',{lockRef})`. Quyết định: kiểm **sau** khi mật khẩu đúng (không để thành oracle dò email nào đang bị khoá); mật khẩu sai ⇒ `invalid_credentials` như cũ (một body, không phân biệt).
- OAuth Google/GitHub (`google-oauth.service.ts`, `github-oauth.service.ts`): đường tạo/nhận user rồi `issueSession` ⇒ phủ bởi cùng chỗ; kiểm thử riêng từng provider.
- `SessionGuard`: đã nạp `user` đầy đủ (`include: { user: true }`) ⇒ cột mới đi theo, **+0 truy vấn**; thêm `if (u.lockedAt) throw 403 account_locked` (chiều sâu cho phiên cấp ngay trước lúc khoá — race).
- `/auth/socket-ticket`: đã qua SessionGuard.
- Email reset mật khẩu cho tài khoản khoá: vẫn gửi nhưng `reset-password` ra `account_locked` ở bước cấp phiên (không để reset trở thành cửa hậu).

**Hiển thị cho người bị khoá:** `403 {error:'account_locked', message, lockRef}` (tiếng Việt: "Tài khoản của bạn đang bị khoá."). Không lý do nội bộ. **Kháng nghị:** người bị khoá không đăng nhập được ⇒ không dùng được bong bóng góp ý ⇒ phải có kênh ngoài: email hỗ trợ `HUB_SUPPORT_EMAIL` (env mới, chưa có — §14 #7) in kèm `lockRef` trên màn đăng nhập. Admin xử lý ở hộp thư email, mở khoá ở `/admin/accounts` với lý do tham chiếu.

**Ảnh hưởng khác:** project của tài khoản (kể cả nơi họ là owner duy nhất) vẫn **hoạt động** — ingest, delivery, key đều chạy; các owner/thành viên khác vẫn đăng nhập bình thường. Cảnh báo email/thông báo email tới tài khoản khoá bị bỏ qua (`SUPPRESSED`, §8.5; thêm `account_locked` vào `EligibilityProblem` ở `alert-email.sender.ts`). Lời mời đang chờ cho tài khoản khoá: không nhận được (không đăng nhập).

**Mở khoá:** `UPDATE … SET locked_* = NULL WHERE locked_at IS NOT NULL`; **không** khôi phục phiên (người dùng đăng nhập lại). Ghi `account.unlock` + lý do. `lock_ref` cũ còn trong nhật ký.

### 6.2 Khoá project — ngữ nghĩa
- **Ingest:** từ chối `423 project_locked` — không phải 2xx (BB-3 giữ nguyên: **không bao giờ ACK giả**); không ghi `raw_event`, không `outbox`, không Redis. Provider có thể tự gửi lại (Stripe…) và sẽ vào sau khi mở khoá; provider không retry (GitHub) sẽ mất sự kiện trong thời gian khoá — đây là hệ quả có chủ đích, **dialog khoá phải nói rõ** ("sự kiện gửi tới trong lúc khoá có thể không được gửi lại").
- **Delivery đang chờ/đang retry/DLQ:** **vẫn chạy** (v1). Lý do: cùng nguyên tắc đã chốt cho khoá dung lượng (gate `delivery-ignores-storage-lock`, `verify/lib/gates.ts` ~dòng 304): chặn chiều ghi ở ingest, không chạm đường giao của `hub-worker` — thêm đọc cờ khoá vào đường giao là thêm truy vấn/nhánh vào đường nóng worker và nguy cơ kẹt delivery. Thêm gate `delivery-ignores-project-lock` (cấm `locked_at`/`project_locked`/`lock_ref` trong `apps/hub-worker/src/(consumers|senders|circuit)/`, `outbox.relay.ts`, `delivery.sweeper.ts`). **Rủi ro đã biết:** project lạm dụng vẫn "xả" nốt hàng đợi cũ ra đích (§15 R6); nếu Admin muốn dừng cả giao ⇒ §14 #11 (làm riêng, cần ADR + xử lý trạng thái delivery).
- **Worker/normalize:** `raw_events` đã ACCEPTED vẫn được chuẩn hoá (consumer không đọc cờ).
- **Console của owner:** vẫn đăng nhập, xem dữ liệu cũ, xuất/xoá theo scope hiện có, đổi cấu hình (v1 không chặn ghi cấu hình). Thêm cờ `locked` vào phản hồi `GET /projects` để dựng banner (§5.10).
- **API key đọc** (`/v1/p/:project/*` ngoài `POST /events`): không chặn (polling vẫn đọc được dữ liệu cũ — "dữ liệu cũ vẫn được giữ").
- **Các cửa ghi khác của project** (tạo endpoint/source, quay secret…) không chặn ở v1; ghi chú §15 R7.
- **Lưới hứng `apps/catchnet` (Admin đã chốt: 423 thuộc nhóm RETRY).** Lưới hứng phát lại sự kiện đã hứng khi hub vắng; hiện `replayDecision` (`apps/catchnet/src/classify.ts` ~dòng 61–72, đã đọc) coi outcome `refused` là **`inbox_dead`** (chỉ 408/429/507 được xét retry TRƯỚC outcome). Nếu để nguyên, `423 project_locked` (mang `x-hub-outcome: refused`) sẽ làm **mọi sự kiện đã hứng của project bị khoá rơi vào `inbox_dead`** — mất vĩnh viễn thứ vốn chỉ đang chờ mở khoá. Vì vậy S3b sửa: `replayDecision` thêm `423` vào nhóm retry cùng 408/429/507 (`{kind:'retry', absent:false}`, xét trước outcome — tiền lệ ADR-222 cho 507), cập nhật comment số 1 ở docblock, và test `[LH:T8]` ở `apps/catchnet/test/classify.spec.ts` thêm ca `r(423,'refused') ⇒ retry` (kể cả `attempts` lớn). Phía hub: `outcomeOf` (`apps/hub-api/src/modules/ingest/ingest.service.ts` ~dòng 112) hiện trả `rejected` cho trace không có flag nào khi status < 500 — vì 423 không có `trace.outcome`, **phải có flag riêng**: thêm `projectLocked?: boolean` vào `TraceState` (cạnh `storageFull`) và vào `Pick<…>` của `outcomeOf`, `if (trace.blocked || trace.storageFull || trace.projectLocked || trace.refused) return 'refused'` (hoặc đặt `trace.refused = true` ở bước 2p — một trong hai, dev chọn và test `ingest-trace`/`hub-outcome` khẳng định `x-hub-outcome: refused` cho 423). Lưu lượng (`recordTraffic`): request bị khoá **không** có `trace.outcome` nên không ghi `source_traffic_minutely` (không thêm giá trị enum `TrafficOutcome` — tránh migration; ghi nhận ở metric `hub_project_locked_rejected_total`). Hệ quả cần ADR 0279 ghi: dòng catchnet của project khoá bị thử lại với backoff tới 30 phút/lần và **chiếm chỗ trần `CATCHNET_MAX_PER_KEY` tới TTL 7 ngày** như 507 (docs/adr/README.md ~dòng 2395).
- **`POST /v1/p/:project/events` ném 423 NGOÀI `traced()`.** Khác `/hooks`, kiểm khoá ở `ServiceApiController.publish` (§6.3 b) chạy **trước** `IngestService.publishFromService` (bản gọi `traced()`), nên request này **không** có trace/`ingest.done`/metric `recordMetrics`/lưu lượng tự động. Phải làm tay: tăng `hub_project_locked_rejected_total{path="publish"}` ngay trong controller, và ghi MỘT dòng log có cấu trúc (`logger.info`, có `projectId`, `requestId`, không lý do) — nếu không 423 ở đường publish vô hình với quan sát. Không có `x-hub-outcome` (header đó chỉ cho `/hooks`), nên catchnet không liên quan tới đường này.

### 6.3 Nạp cờ khoá cùng câu truy vấn của ingest — **+0 lệnh Redis, +0 truy vấn DB** (bảo toàn R1)

Hai đường vào ingest, cả hai **đã** có dòng `projects` trong tay:

**(a) `/hooks/:provider/:sourceKey`** — `IngestService.ingestCore` bước "2. Nạp source": `this.prisma.findSourceBySourceKeyForIngest(req.sourceKey)` (`ingest.service.ts` ~dòng 631) gọi `PrismaService.findSourceBySourceKeyForIngest` (`libs/database/src/prisma.service.ts` ~106–135): MỘT `$transaction` batch gồm `set_config`, **SELECT sources ⋈ project_usage ⋈ projects** (đã `LEFT JOIN hub.projects p`), và `source_secrets.findMany`. Việc cần làm:
1. Thêm vào danh sách cột của câu SELECT: `(p.locked_at IS NOT NULL) AS "projectLocked"` — cạnh `COALESCE(p.allow_unverified_sources,false) AS "allowUnverified"` (cùng khuôn ADR-206). Thêm `projectLocked: boolean` vào `interface IngestSourceRow` (~dòng 1018) và kiểu `IngestSource` xuất ra.
2. Trong `ingestCore`, **ngay trước bước "2q" (khoá dung lượng, ~dòng 693)** thêm bước "2p": nếu `source.projectLocked === true` ⇒ `trace.projectLocked = true` (và/hoặc `trace.refused`, xem §6.2 mục catchnet), `trace.cause='wrong.policy_blocked'`, `trace.policy='project_locked'`, tăng metric `hub_project_locked_rejected_total{path="hooks"}` (metric mới, `modules/metrics/metrics.ts`, theo khuôn `storageRejectedTotal` ~dòng 103), trả `projectLockedAck(req.headers, trace.correlationId)` — hàm mới ở `modules/ingest/blocked-ack.ts` **theo đúng khuôn `storageFullAck`**: `status:423`, body `{error:'project_locked', message, fix, docsUrl, requestId}` (hằng của lõi: **không** chứa slug/lý do/`lockRef`).
   Vị trí này đứng **trước** hộp phạt theo cặp (2a), handshake (~dòng 750), verify (3), rate limit EG3 (3c), idempotency (4) ⇒ request vào project khoá = **0 HMAC, 0 lệnh Redis, 0 truy vấn thêm**.
3. Không thêm cache, không đọc Redis: cờ luôn lấy từ DB mỗi request (chưa xác minh có cache source ở tầng khác — `grep` thấy duy nhất comment "Redis Cache Hit" ở dòng 410 là chống trùng; dev xác nhận lại bằng `grep -rn "findSourceBySourceKeyForIngest" apps libs`). Hiệu lực **ngay** khi COMMIT của admin.

**(b) `POST /v1/p/:project/events`** — `ApiKeyGuard` (`apps/hub-api/src/modules/service-api/api-key.guard.ts`) gọi `prisma.findApiKeyByHash(...)` = `apiKey.findUnique({ where:{keyHash}, include:{ project:true } })` (`prisma.service.ts` ~347): dòng `project` **đã được nạp trọn vẹn** nên cột `locked_at` mới có sẵn trong `req.apiKey.project` — **+0 truy vấn**. Trong `ServiceApiController.publish` (`service-api.controller.ts` ~dòng 70), ngay sau `const key = req.apiKey!` và trước `publishFromService`: `if (key.project.lockedAt) throw hubError('project_locked')` (catalog 423; đi qua `ServiceExceptionFilter` ⇒ khuôn lỗi 5 trường). Metric `path="publish"`. Không đặt trong `ApiKeyGuard` (guard dùng chung cho cả route đọc; v1 chỉ chặn ghi event).
   Kiểm kiểu: `KeyPrincipal`/`req.apiKey` là kiểu Prisma `ApiKey & {project}` — cột mới thêm vào `schema.prisma` + `prisma generate`.

**Cách chứng minh (bắt buộc trong PR, vào `apps/hub-api/test/redis-budget.spec.ts` + test mới):**
1. `redis-budget.spec.ts` (đếm lệnh client qua `calls`/`take()`): thêm 2 ca — (i) `/hooks` với `findSourceBySourceKeyForIngest` trả `projectLocked:true` ⇒ `status 423` và `expect(take()).toEqual([])` (0 lệnh), `prisma.$transaction` **không** được gọi, không `rawEvent.create`; (ii) `ServiceApiController.publish` với `req.apiKey.project.lockedAt` đặt ⇒ ném `project_locked`, `take()` = `[]`, `IngestService.publishFromService` không được gọi. Các ca hiện có (đường thành công `['eval','get','set']`, `[AF:#40]` 6/8 lệnh, `[EG:T8]`, `[PK:T14]`…) **không đổi** ⇒ chứng minh đường mở khoá không tốn thêm lệnh.
2. Test đếm truy vấn: một `ingest-source-load` (hoặc mở rộng test hiện có của `findSourceBySourceKeyForIngest`, **chưa xác minh** tên file — `grep -rln findSourceBySourceKeyForIngest apps/hub-api/test libs/database/test`) khẳng định `$transaction` vẫn nhận **đúng 3 phần tử** (set_config, SELECT, secrets) — không thêm câu.
3. Gate `verify/lib/gates.ts`: `project-lock-ingest-only` — chuỗi `locked_at`/`projectLocked` trong `apps/hub-worker/src/**` (consumers, senders, circuit, outbox.relay, delivery.sweeper) = 0; `RedisService` không xuất hiện trong `modules/admin/**`.
4. Test DB (`*-db.spec.ts`, chạy ở CI "db L1"): khoá → request `/hooks` thật ⇒ 423; mở khoá → 202/200.

### 6.4 ADR cần ghi (xem §13): 0278 (khoá tài khoản), 0279 (khoá project, 423, nạp cờ cùng câu, worker không đọc), 0285 (hạn mức bắt buộc lý do).

---

## 7. Luật tín hiệu đáng ngờ

Tín hiệu mô tả hành vi của **người dùng**, không phải của admin. Mọi luật: đếm/tỷ lệ trên dữ liệu **có sẵn** trong Postgres; ngưỡng là **đề xuất** (hằng ở `libs/common/src/limits.ts`, ghi đè bằng env `SIGNAL_*`) vì chưa có dữ liệu thật để hiệu chỉnh — ghi rõ ở §15 R8; không AI.

### 7.1 Cơ chế chung
- **Nơi tính:** job `admin-signals` trong `hub-worker` (`apps/hub-worker/src/scheduler/`, cùng nơi `alert.evaluator.ts`, `cleanup.job.ts`; ADR-020 — không tiến trình mới). **Tần suất:** mỗi 5 phút (**đề xuất**). Một instance chạy: **`pg_try_advisory_xact_lock`** (Postgres, **không Redis**) lấy ở đầu MỘT transaction bao trọn lượt đánh giá + ghi (khoá tự nhả khi COMMIT/ROLLBACK). **KHÔNG dùng `pg_try_advisory_lock` kiểu session:** `DATABASE_URL` của runtime là **pooled** (Neon/pgbouncer — CLAUDE.md, §Prisma cần hai connection string), nên hai lời gọi liên tiếp có thể rơi vào hai connection khác nhau: khoá session bị giữ ở một connection "treo" trong pool và không bao giờ được `unlock` đúng connection — worker khác thấy khoá bị giữ vô hạn, hoặc lượt sau mở khoá nhầm. Khoá xact gắn với transaction nên an toàn với pooling. Phương án thay thế: bỏ khoá, chỉ dựa idempotency (UNIQUE partial `dedupe_key`) — nhiều worker chạy trùng lượt chỉ tốn thêm truy vấn, vẫn đúng. Tiền lệ xact-lock trong repo: `tenant-scoped.repository.ts` ~dòng 187/433, `identity.repository.ts` ~dòng 211.
- **Nguồn xuyên tenant:** các escape hatch có tên `adminSignal*AcrossTenants()` (`systemTx('admin: tín hiệu …')`) trong `prisma.service.ts`; gate `admin-cross-tenant` cho phép gọi từ `apps/hub-worker/src/scheduler/admin-signals.job.ts` và `modules/admin/`.
- **Mỗi lượt:** tính điều kiện ⇒ upsert tín hiệu theo `dedupe_key` (cập nhật `last_eval_at`, `evidence`, có thể nâng `severity`) hoặc tạo mới `new`; tín hiệu `new|seen` mà điều kiện đã hết ≥ 30 phút ⇒ `resolved` (hệ thống). Chi phí: vài truy vấn gộp `GROUP BY`, đi index có sẵn.
- **Chống báo trùng:** (1) tối đa **1** tín hiệu mở (`new|seen`) / `dedupe_key`; (2) sau `dismissed`, cùng `dedupe_key` **không** mở lại trong **cooldown 6 giờ** (so `dismissed_at`); sau cooldown, nếu điều kiện còn thì mở mới (admin được nhắc lại); (3) tín hiệu `resolved` rồi tái diễn ⇒ mở mới (tính cooldown 1 giờ để chống rung); (4) tăng mức (warning→critical) cập nhật cùng dòng và đặt lại `state='new'` nếu đang `seen`.
- **Chất lượng dữ liệu nguồn (áp cho luật S1 và S4):** `source_traffic_minutely` là đếm bộ nhớ flush mỗi 60 giây, "được phép thiếu" (xem §5.1), và giữ `TRAFFIC_RETENTION_DAYS` ngày **cấu hình được**. Hệ quả: (1) luật S1 cần dữ liệu 24 giờ trước và luật S4 cần ≥ 24 giờ + trung vị 7 ngày ⇒ job phải **kiểm đủ độ phủ trước khi đánh giá** (đếm số phút có dữ liệu trong cửa sổ so ngưỡng tối thiểu, đề xuất ≥ 80%) — thiếu ⇒ **không đánh giá** (không báo, không tự đóng); (2) `TRAFFIC_RETENTION_DAYS < 2` làm S1 (cần 24h trước + 15 phút) không đủ chỗ, `< 7` làm S4 thiếu trung vị 7 ngày ⇒ luật tương ứng tự **tắt** và ghi một dòng log cảnh báo cấu hình (đừng báo sai); (3) ngưỡng là **đề xuất**, và nhớ đếm là *xấp xỉ*.
- **Riêng tư:** `evidence` là mảng `{k,v}` số/nhãn theo danh sách khoá đóng của từng luật (service từ chối khoá lạ). Không IP, không nội dung, không giá trị key.

### 7.2 Bốn luật

**S1 `rejected_surge` — "Tỷ lệ sai chữ ký tăng vọt" (subject: project; dedupe `rejected_surge:<sourceId>`)**
- *Nguồn:* `source_traffic_minutely` (outcome `ACCEPTED/DUPLICATE/REJECTED/RATE_LIMITED/BLOCKED/STORAGE_FULL`, ghi mỗi phút/source, giữ 7 ngày, `count`).
- *Điều kiện:* trong 15 phút gần nhất, tổng request của một source ≥ **50** và `REJECTED / tổng ≥ 50%`, **và** 24 giờ trước đó tỷ lệ `REJECTED < 20%` (để không báo cho source vốn cấu hình sai kinh niên). Mức `warning`; `critical` nếu tổng ≥ 200 và tỷ lệ ≥ 80%.
- *Bằng chứng:* `rejected_pct_15m`, `requests_15m`, `rejected_pct_24h_before`, tên source.
- *Lưu ý độ chính xác:* `REJECTED` gom **mọi** lý do từ chối (không riêng sai chữ ký — phân loại chi tiết nằm ở `raw_events` mẫu REJECTED ≤4KB, ngoài phạm vi); nhãn giao diện: "Tỷ lệ yêu cầu bị từ chối tăng vọt" (đổi tên so mock "sai chữ ký" nếu không xác minh được nguyên nhân — §14 #12). `RATE_LIMITED/BLOCKED` không tính vào tử số.
- *Tự đóng:* tỷ lệ < 20% liên tục 30 phút.

**S2 `project_burst` — "Tạo nhiều project liên tiếp" (subject: tài khoản; dedupe `project_burst:<userId>`)**
- *Nguồn:* `project_members` (role `owner`, `created_at`) JOIN `projects`; `users.email_verified_at`; số event của các project mới từ `source_traffic_minutely` ACCEPTED (hoặc 0 nếu không có source).
- *Điều kiện:* một tài khoản **không phải admin** tạo ≥ **5** project trong **30 phút** (đã xác minh, trần 10 theo R-14) — hoặc ≥ **3** project trong **30 phút** nếu **chưa xác minh** (trần 3 — chạm trần là tín hiệu rõ). Mức `warning`; `critical` khi ≥ 8 (đã xác minh) hoặc khi chạm trần mà các project mới có **0 event ACCEPTED** (đặc trưng tạo hàng loạt không dùng).
- *Bằng chứng:* `projects_30m`, `events_into_new_projects`, `email_verified` (0/1).
- *Tự đóng:* không tạo thêm project trong 2 giờ.

**S3 `feedback_spam` — "Spam góp ý" (subject: tài khoản; dedupe `feedback_spam:<userId>`)**
- *Nguồn:* `feedback_messages` (`author_kind='user'`), `auth_audit` (`action='feedback.rate_limited'`).
- *Điều kiện (1 trong 2):* ≥ **3** lần `feedback.rate_limited` trong 1 giờ; hoặc ≥ **15** tin trong 1 giờ; hoặc ≥ **3** tin **trùng nội dung chuẩn hoá** (lowercase, bỏ khoảng trắng/dấu câu thừa → hash md5 so sánh, không đọc ngữ nghĩa) trong 1 giờ. Mức `warning`; `critical` khi ≥ 30 tin/giờ.
- *Bằng chứng:* `messages_1h`, `rate_limited_1h`, `duplicate_messages_1h`. (Không nội dung.)
- *Lưu ý:* hash trùng tính trong job bằng SQL `md5(regexp_replace(lower(body),'[^a-z0-9]+','','g'))` — chạy trên bảng nhỏ có index `(author_id, created_at)`; không lưu hash.

**S4 `key_anomaly` — "Key dùng bất thường" (subject: project; dedupe `key_anomaly:<sourceId>`; chỉ nguồn `provider='api'`)**
- *Nguồn:* `source_traffic_minutely.top_ips` (≤5 phần tử `{ip,count}` mỗi phút/source — **giới hạn:** chỉ là **cận dưới** số IP khác nhau); `api_keys.service_name`/`last_used_at` để lấy nhãn.
- *Điều kiện:* trong 1 giờ, số IP khác nhau (hợp các `top_ips`) của source api ≥ **8** và ≥ **3×** trung vị 7 ngày của số IP/giờ (cần ≥ 24 giờ dữ liệu; chưa đủ ⇒ không đánh giá). Mức `info`; `warning` nếu ≥ 20 IP.
- *Bằng chứng:* `distinct_ips_1h` (số, không IP), `baseline_median`, nhãn key (`serviceName`).
- *Hạn chế (ghi thẳng cho Admin):* v1 **không** có "ngoài khung giờ thường dùng" như mock (cần mô hình giờ dùng — ngoài phạm vi, không AI); chỉ đếm IP. Nguồn IP của `api` source = `req.ip` ở ingest (**chưa xác minh** qua proxy có đúng IP thật — `TRUST_PROXY`, cảnh báo ở `ingest.service.ts` ~dòng 865).

### 7.3 Hành động trên tín hiệu
"Đã xem" (`seen`), "Bỏ qua" (`dismissed` + lý do), "Khoá" đối tượng (mở dialog khoá §6; sau thành công đóng tín hiệu). Mọi hành động ghi nhật ký admin (`signal.seen`, `signal.dismiss`; khoá ghi `account.lock`/`project.lock` — không ghi trùng `signal.*` cho cùng bước).

### 7.4 Không làm
Không tự khoá/tự gửi thông báo từ tín hiệu (người quyết định); không gửi email/Telegram từ tín hiệu ở v1 (chỉ hiện trong khu admin + huy hiệu sidebar) — nối với hệ cảnh báo hiện có là việc sau.

---

## 8. Thông báo từ Hub

### 8.1 Đích & tập nhận
- `hub`: mọi tài khoản **không bị khoá**. `account`: một tài khoản (theo email; không tồn tại ⇒ `not_found`; đang khoá ⇒ `validation_failed` "Tài khoản đang bị khoá"). `project`: các **owner** của project (`project_members.role='owner'`, tài khoản không khoá).
- `recipient_estimate` đếm lúc gửi. **Banner** hiển thị theo quan hệ lúc xem (tính khi đọc, JOIN `project_members`): người nào đang là owner của project đích **tại lúc xem** thì thấy (owner mới thêm sau cũng thấy cho tới hết hạn) — **chấp nhận**; **email** thì theo ảnh chụp lúc gửi (`notice_emails`).

### 8.2 Kênh
- **Banner** trong console + **email** (tuỳ chọn riêng từng cái, ≥1). Email dùng `MAIL_SENDER` (`libs/common/src/mail/index.ts`; driver `gmail` ở `gmail.ts`, `capture`/`log` cho test/local), chỉ gửi tới email **đã xác minh** và tài khoản **không khoá**.
- Nội dung email: tiêu đề `[<Mức>] <title>`; thân văn bản thuần + bản HTML tối giản **dựng bằng khuôn cố định, mọi chuỗi người dùng/admin nhập đều escape HTML** (§10.2); chân thư "Bạn nhận email này vì có tài khoản Webhook Hub." Không đường link theo dõi, không ảnh.

### 8.3 Hiển thị phía người dùng
- **Tối đa 3 banner cùng lúc.** Thứ tự: `critical` trước, rồi `warning`, rồi `info`; trong cùng mức mới nhất trước. Phần còn lại hiện ở tab "Từ Hub" của chuông (mặc định #2) với huy hiệu "+k" (như `AlertBanner`).
- **Quy tắc đóng/đọc** (mock `bannerHTML`): `critical` hiện **cho tới khi người dùng đóng** (✕ ⇒ `dismissed_at`), kể cả đã đọc; `info/warning` chỉ hiện khi **chưa đọc** (✕ hoặc mở xem trong chuông ⇒ `read_at`). Trạng thái lưu **theo từng người** ở `notice_receipts` (không trong bộ nhớ — F5 không hồi sinh banner đã đóng).
- `role`: `critical` ⇒ `role="alert"` (+ toast một lần khi mới tới; "Khẩn" hiện toast kể cả đang ở trang khác — mock), còn lại `role="status"`.
- Hết hạn (`expires_at <= now()`) hoặc đã thu hồi ⇒ không trả ở `GET /notices`. Badge chuông = `unread` (chưa đọc, còn hiệu lực) của tab Từ Hub + số cảnh báo chưa xem của tab Cảnh báo (phía client).
- Vị trí banner: dưới header, **trên** `StorageBanner`/`AlertBanner` trong vùng nội dung (`dashboard/layout.tsx`, `(account)/layout.tsx`); component mới `components/hub-notices/`.

### 8.4 Giới hạn tần suất cho admin (**đề xuất**, đếm Postgres trên `hub_notices`)
| Trần | Giá trị |
|---|---|
| Thông báo / giờ / admin | 10 |
| Thông báo **toàn hub** / 24 giờ (cả hub) | 3 |
| Thông báo toàn hub **có email** / 24 giờ (cả hub) | 1 |
| Email / thông báo | ≤ `NOTICE_EMAIL_MAX_RECIPIENTS` (mặc định 400 — đề xuất) — vượt ⇒ `validation_failed` "Số người nhận email vượt trần; gửi banner hoặc chia nhỏ" |
| Email tổng / 24 giờ | `NOTICE_EMAIL_DAILY_CAP` (mặc định 400 — **đề xuất**, chưa đo; trần Gmail thực chưa xác minh, §15 R10) |
Vượt ⇒ `429 notice_rate_limited` (`retryAfter`). Trần email phản ánh giới hạn Gmail gửi qua tài khoản thường (khoảng 500/ngày — **chưa xác minh**, kiểm trước khi chốt số; cũng phải chia sẻ với email cảnh báo CB5 `ALERT_EMAIL_HOURLY_CAP` và email xác minh/reset mật khẩu).
Hết hạn: tối thiểu +5 phút, tối đa +90 ngày; tuỳ chọn mặc định 7 ngày.

### 8.5 Hàng đợi gửi email (outbox + worker) — **theo mẫu `alert_emails` đã chạy ổn**
Mẫu tham chiếu: `apps/hub-worker/src/scheduler/alert-email.sender.ts` (đọc kỹ docblock: lô `FOR UPDATE SKIP LOCKED`, lease, fencing, retry 60s/300s, lần 3 `FAILED`, at-least-once).
1. **Ghi:** `POST /admin/notices` trong MỘT transaction: insert `hub_notices` + (nếu kênh email) fan-out `notice_emails` (một dòng/người nhận đủ điều kiện, `PENDING`, `UNIQUE(notice_id,user_id)`) + `admin_audit_log`. API **không** gửi email (như CB5: evaluator/ API không chờ SMTP). Gửi lỗi/chậm không chặn API.
2. **Gửi:** job `notice-email.sender.ts` ở `hub-worker`, mỗi `NOTICE_EMAIL_INTERVAL_MS` (15s — **đề xuất**) lấy lô ≤ **10** (**đề xuất**; thấp hơn alert để chia nhỏ tải Gmail) bằng escape hatch `noticeEmailOutboxClaim()` (xuyên project, `systemTx` — thêm gate `notice-email-outbox` như `alert-email-outbox`, `gates.ts` ~dòng 318). Trước khi gửi kiểm lại điều kiện: người nhận còn tồn tại, email còn đã xác minh, **không bị khoá**, thông báo chưa bị thu hồi ⇒ nếu sai: `SUPPRESSED`. Giới hạn tốc độ: ≤ `NOTICE_EMAIL_PER_MIN` (mặc định 20 — **đề xuất**)/phút toàn hub. Cả ba số (15s, lô 10, 20/phút) chưa đo; tương quan: 20/phút × 60 × 24 ≫ trần ngày 400 nên trần ngày mới là giới hạn thực.
3. **Retry:** lỗi ⇒ `attempts++`, lùi 60s/300s; lần 3 ⇒ `FAILED` (+ log + metric `hub_notice_emails_total{result}`). Lỗi gửi đã có phân loại `MailError.code` (ADR-274) ⇒ lưu `last_error` = mã phân loại, không nội dung/địa chỉ.
4. **Tiến độ:** worker cập nhật `email_sent/email_failed` của `hub_notices` (cùng tx khi ghi kết quả) để trang admin hiển thị.
5. **Thu hồi** chỉ đổi `revoked_at`; dòng email `PENDING` của thông báo bị thu hồi chuyển `SUPPRESSED` ở lượt gửi kế (email chưa gửi thì không gửi nữa; đã gửi thì không thu hồi được).
6. **Redis:** 0 lệnh (cả API lẫn job). **Metrics:** thêm counter như `alertEmailsTotal` (`apps/hub-worker/src/metrics.ts`).

---

## 9. Quy tắc giao diện bắt buộc

Áp cho **mọi** màn/popup/banner/component mới của spec này (khu admin, bong bóng góp ý, chuông "Từ Hub", banner thông báo, banner khoá project, màn khoá tài khoản). Mỗi quy tắc có **tiêu chí kiểm được**; PR không qua khi một tiêu chí đỏ.

### 9.1 Sáng/tối — theo chủ đề hệ thống, không hard-code màu
**Cơ chế hiện có (đã đọc):** preference `theme_mode` (`light|dark|system`, mặc định `light`, cookie, thuộc tính `data-theme-mode` — `apps/web/src/lib/preferences/preferences-config.ts`), `theme_preset` (`default` + các preset trong `lib/preferences/theme.ts` `THEME_PRESET_OPTIONS`; CSS ở `apps/web/src/styles/presets/{brutalist,soft-pop,tangerine}.css`), `ThemeBootScript` áp trước hydrate, class `.dark` (Tailwind v4 `@custom-variant dark`, `globals.css`). Token ngữ nghĩa của shadcn (`--background`, `--foreground`, `--muted-foreground`, `--border`, `--primary`, `--destructive`, `--ring`…) + token mức độ riêng của app (`--danger-solid/--on-danger-solid`, `--warning-solid/--on-warning-solid`, ... ở `styles/alerts.css`; `--flow-*` ở flow). Cần màu mới ⇒ **thêm token** (đủ cặp sáng/tối và trong từng preset nếu preset ghi đè) rồi dùng, không viết màu rời.
**Quy tắc:**
1. Cấm literal màu (`#hex`, `rgb(`, `hsl(`, `oklch(`, tên màu CSS) và class màu tuyệt đối (`bg-white`, `text-black`, `bg-gray-900`…) trong **mọi file mới** của spec; chỉ dùng token/biến CSS/class token (`bg-background`, `text-muted-foreground`, `border-border`, `var(--…)`). **Kiểm:** gate/grep trong `verify/lib/gates.ts` (`hubadmin-no-literal-color`) cho `apps/web/src/(app/(admin)/(hub-admin)|components/hub-admin|components/hub-notices|components/feedback)/**`; ngoại lệ chỉ là file định nghĩa token mới (`styles/*.css`) có chú thích tỉ lệ tương phản.
2. Cấm mặc định "chỉ tối" hoặc thiết kế trên một chủ đề: mỗi component phải đúng ở `light` **và** `dark`, `system` theo hệ điều hành. Không dùng `dark:` để *thêm* trạng thái chỉ-tối trừ khi token không bao phủ.
3. Tương phản: văn bản thường ≥ **4,5:1**, văn bản lớn/biểu tượng/viền thành phần giao diện ≥ **3:1**, ở **cả hai chủ đề × mọi preset**. Mức (`critical/warning/info`) **không chỉ dựa vào màu** — luôn kèm icon + chữ.
4. Không phụ thuộc nền phẳng của mock: mock tự định nghĩa vài biến (`--flow-healthy`…) — bản thật dùng token của app.
**Cách kiểm (bắt buộc đính kèm vào PR, và là bước của lát L7):**
- Script Playwright (`@playwright/test` 1.63 đã là devDependency của `apps/web` nhưng **chưa có cấu hình/thư mục e2e** — dev thêm `playwright.config.ts` riêng cho khu admin, không ép vào CI nếu CI chưa có trình duyệt; chưa xác minh CI) chụp ma trận: `theme_mode ∈ {light, dark}` × `theme_preset ∈ {default + từng preset trong THEME_PRESET_OPTIONS}` × màn ∈ {8 trang admin ở 4 trạng thái bình thường/đang tải/rỗng/lỗi, popup góp ý (mới/hội thoại/rate-limit/chưa xác minh), chuông Từ Hub, banner 3 mức, banner khoá project, trang 403, trang đăng nhập có `account_locked`}. Đặt cookie `theme_mode`/`theme_preset` (hoặc `preview_set_appearance` của T3 Code khi chạy tay) rồi chụp. Lưu ảnh vào `_bmad-output/.../screenshots/` (không commit nếu nặng — đính vào PR).
- Cùng script tính tương phản: với mỗi phần tử văn bản hiển thị trong ảnh, lấy `getComputedStyle` (màu chữ, màu nền hiệu dụng đi ngược cây tới nền không trong suốt), tính tỉ lệ WCAG, báo cáo phần tử < ngưỡng. **Chưa xác minh** có sẵn thư viện tính tương phản trong repo (`axe-core` **không** có trong `package.json` đã xem) ⇒ viết hàm thuần ~30 dòng + test jest.
- Review mắt người: reviewer mở ảnh sáng & tối cạnh nhau; có một ảnh "quá tối/quá nhạt" ⇒ không đạt.

### 9.2 Popup góp ý — chuyển hội thoại KHÔNG được nháy
**Kiến trúc bắt buộc:**
- `FeedbackPopup` được **mount một lần** (lần đầu mở) bởi `FeedbackLauncher` (ở layout, không nằm trong `children` nên sống qua đổi trang) và **giữ mounted** cho tới hết phiên trang (đóng = ẩn bằng `data-state="closed"` + `hidden`/`inert`, không unmount). Đóng/mở là đường duy nhất được phép chạy animation mở.
- Trạng thái UI ở store riêng (zustand — khuôn đã dùng ở `apps/web/src/lib/hub/*-store.ts`, vd `project-store.ts`/`me-store.ts`; **không có thư mục `apps/web/src/stores`** — đã kiểm, spec cũ nhắc nhầm): `{open, selectedThreadId|'draft', drafts: Record<threadIdHoặc 'new', {text,title,type,projectChip}>, scroll: Record<threadId, number>}`. **Không** dùng `key={threadId}` trên popup, cột trái, thanh trên hay khung hội thoại; **không** render có điều kiện khiến popup/vỏ hội thoại unmount; chỉ **danh sách tin** thay đổi.
- Dữ liệu: React Query theo `['feedback','thread',id]` với `staleTime` và `placeholderData: keepPreviousData` cho vùng tin; đổi hội thoại đã có cache ⇒ hiện **tức thì**; chưa có cache ⇒ **skeleton CỤC BỘ trong vùng tin** (không phủ cả popup) với chiều cao không làm đổi kích thước popup.
- Kích thước & vị trí popup **cố định theo viewport** (CSS `width/height` theo breakpoint, không theo nội dung); `min-height` cho vùng tin; đổi hội thoại không đổi `getBoundingClientRect()` của popup.
- Cuộn: mỗi hội thoại nhớ `scrollTop`; lần đầu mở một hội thoại cuộn về **tin cuối**; quay lại hội thoại đã xem ⇒ về đúng chỗ đã cuộn (khôi phục trong `useLayoutEffect` **trước** khi vẽ). Tin mới tới khi đang ở cuối ⇒ tự cuộn; khi đang đọc phía trên ⇒ hiện chip "Tin mới ↓".
- **Bản nháp theo từng hội thoại:** gõ dở ở hội thoại A, chuyển sang B rồi quay lại A ⇒ nội dung còn nguyên (bao gồm tiêu đề/loại của nháp feedback mới); chỉ xoá khi gửi thành công. Lưu bền khi F5: `sessionStorage` (bọc `try/catch`, hợp với `apps/web/src/lib/local-storage.client.ts` — đường dẫn đã xác nhận), **không** gửi lên server.
- Không dùng `autoFocus` làm trang cuộn nhảy; focus: mở popup ⇒ focus ô nhập (hoặc ô tiêu đề với nháp mới); Esc đóng và trả focus về bong bóng; Tab không bị kẹt (không focus trap, `aria-modal=false` như mock).
- Animation: `prefers-reduced-motion` ⇒ tắt hết; animation chỉ gắn vào **sự kiện mở** (class theo `data-state`), không gắn vào phần tử nội dung dùng lại giữa các hội thoại.
**Cách kiểm (tự động, bắt buộc):**
1. Playwright: mở popup; gắn dấu vào node: `const el = document.querySelector('[data-feedback-popup]'); el.__probe = Symbol()`, thêm `MutationObserver` trên `document.body` đếm các lần `removedNodes`/`addedNodes` có chứa `[data-feedback-popup]`; chuyển qua lại ≥ 5 hội thoại (bấm mục ở cột trái; tạo "+" rồi quay lại); khẳng định: (a) `el.__probe` còn nguyên và `document.querySelector('[data-feedback-popup]') === el`; (b) **0** lần popup bị gỡ/thêm; (c) `el.getAnimations({subtree:false}).length === 0` ngay sau mỗi lần chuyển (không chạy lại animation mở); (d) không có phần tử `[data-skeleton="popup"]` (skeleton toàn popup) trong DOM — chỉ `[data-skeleton="messages"]` được phép và chỉ khi chưa có cache; (e) `getBoundingClientRect()` của popup không đổi (±0px) qua các lần chuyển; (f) `scrollTop` về đúng giá trị đã lưu.
2. Test logic thuần (jest, `.spec.ts` trong `apps/web/src` — toàn bộ test web hiện là `.spec.ts` logic, **chưa thấy** RTL/jsdom trong repo ⇒ tách logic nháp/cuộn ra hàm thuần `feedback-drafts.ts`, `feedback-scroll.ts` để test không cần DOM): nháp theo hội thoại độc lập; chuyển hội thoại không xoá nháp; gửi xoá đúng nháp.
3. Chụp màn hình "trước/sau khi chuyển" (cả hai chủ đề) và so ảnh pixel vùng popup ngoài vùng tin: khác biệt ≤ 0 pixel ở thanh trên và cột trái (ngoài mục đang chọn).

### 9.3 Component đủ bộ, đồng bộ hệ thống
Dùng lại bộ `apps/web/src/components/ui/*` (shadcn/Radix: `button, input, textarea, select, checkbox, switch, radio-group, toggle(-group), badge, dialog, alert-dialog, sheet, popover, dropdown-menu, tooltip, cell-tooltip, tabs, table, skeleton, sonner, card, separator, field, input-group, calendar, date-picker-input, chart`) và các wrapper `components/admin/*` (`icon-button.tsx`, `state.tsx`, `skeletons.tsx`, `simple-table.tsx`, `data-table.tsx`, `form-dialog.tsx`, `confirm-dialog.tsx`, `status-badge.tsx`, `time-cell.tsx`, `mono-id.tsx`, `cursor-pager.tsx`, `search-input.tsx`, `page-header.tsx`, `secret-once.tsx`…). **Cấm** viết lại nút/ô nhập/dialog riêng. Mock tự vẽ bằng CSS của nó — chỉ là tham chiếu hình ảnh.

Checklist **từng** component (tất cả phải có trong lát L7 và được nghiệm thu; `[ ]` = kiểm trong ảnh chụp/đọc mã):
| Component | Yêu cầu bắt buộc |
|---|---|
| **Scrollbar** | Dùng kiểu hiện có `apps/web/src/styles/scrollbar.css` (biến `--scrollbar-size`, `--scrollbar-inset`, hover nở; Firefox qua `@supports not selector(::-webkit-scrollbar)`) — áp cho **cả** vùng cuộn trong popup góp ý, sidebar admin, danh sách hội thoại, bảng, dialog; không `overflow` tự kiểu, không `::-webkit-scrollbar` riêng. Không có thanh cuộn ngang ở trang ở 360px (ADR-271) |
| **Button** | `components/ui/button.tsx`: đủ biến thể dùng (`default, outline, ghost, destructive`), cỡ (`xs/sm/default/icon`), trạng thái hover/focus-visible/active/disabled/**loading** (spinner `components/admin/spinner.tsx`, `aria-busy`, không đổi chiều rộng khi loading); nút icon luôn có `aria-label` (`icon-button.tsx`) và vùng chạm ≥ 40px ở mobile |
| **Icon** | Một bộ duy nhất: `lucide-react`; nét **1,75** (`ICON.strokeWidth` ở `components/admin/icon.ts` và CSS `.lucide{stroke-width:1.75}` ở `globals.css`); cỡ đồng nhất `ICON.size`=16 / `ICON_SM`=13 / lớn 20 cho FAB; không emoji/SVG rời làm icon |
| **Input / Textarea / Select** | `ui/input.tsx`, `textarea.tsx`, `select.tsx` + `field.tsx`: nhãn gắn `for`, đếm ký tự (`aria-describedby`), `aria-invalid` + thông điệp lỗi, trạng thái disabled/readonly, vòng focus; ô lý do có đếm tối thiểu 10 |
| **Badge** | `ui/badge.tsx`/`status-badge.tsx`: mức/loại/trạng thái có icon+chữ, đủ 2 chủ đề; huy hiệu số (FAB, chuông, sidebar) có `aria-label` đọc được và dùng token `--danger-solid` |
| **Dialog** | `ui/dialog.tsx`/`alert-dialog.tsx` (xác nhận nguy hiểm dùng `AlertDialog`): focus vào phần tử đầu, bẫy focus, Esc đóng, trả focus, tiêu đề + mô tả (`aria-labelledby/describedby`), nút nguy hiểm đỏ, cuộn nội dung dài đúng kiểu scrollbar |
| **Sheet** | `ui/sheet.tsx` (chi tiết cảnh báo, popup mobile): chiều rộng theo `sheet-width.spec.ts`/`overlay-size.ts`; đóng bằng Esc/nút/vuốt |
| **Bảng** | `simple-table`/`data-table` + `use-fit-columns`; cột sticky/ẩn theo `responsive-table-logic`; thẻ ở mobile; hàng có thể bấm bằng bàn phím; header `scope="col"`; số căn phải `tabular-nums` |
| **Tooltip** | `ui/tooltip.tsx` (bao `TooltipProvider` ở root đã có); chữ cắt (`truncate`) dùng `ui/cell-tooltip.tsx` (ADR-271); nút disabled giải thích lý do bằng tooltip (vd "Admin không thể bị khoá") — tooltip trên phần tử disabled bọc `span` |
| **Skeleton** | `ui/skeleton.tsx` + `components/admin/skeletons.tsx`; đúng hình bố cục; tôn trọng `prefers-reduced-motion` |
| **Empty / Error state** | `components/admin/state.tsx` (`EmptyState`), `error-screen.tsx`: biểu tượng + 1 câu + hành động; lỗi có `detail`, `requestId`, "Thử lại"; mọi danh sách có phân biệt rỗng hẳn / lọc rỗng |
| **Focus ring** | Vòng focus hiện có (token `--ring`) trên **mọi** phần tử tương tác kể cả `li` bấm được và hàng bảng; không `outline:none` trần |
| **Bàn phím** | Tab theo thứ tự thị giác; Enter/Space kích hoạt; Esc đóng popup/dialog/menu; mũi tên trong menu/radio/tab; nút "+" mới, gửi bằng `Ctrl/⌘+Enter` ở ô nhập (nêu trong tooltip) |
| **aria** | Banner `role=alert|status`; bong bóng `aria-expanded` + `aria-controls`; popup `role=dialog` `aria-label`; danh sách hội thoại `aria-current`; huy hiệu đếm đọc được; vùng tin `aria-live="polite"`; bảng có `caption`/tiêu đề |
| **Chart** | `ui/chart.tsx`, mô tả bằng `aria-label` + bảng dữ liệu thay thế; màu theo `--chart-*` token |
| **Toast** | `ui/sonner.tsx` đã có; không tự dựng toast |
Kiểm: (1) trang "kho component" tạm (`/admin/_kit`, **chỉ ở dev**, bị loại khỏi build production) liệt kê từng component ở mọi trạng thái × 2 chủ đề để chụp; (2) lint `biome lint` (apps/web) sạch; (3) test tự động duyệt file mới để cấm import icon ngoài `lucide-react`, cấm `<button`/`<input` trần ở khu mới ngoài component nền (grep gate).

### 9.4 Header admin — giữ như header console, chỉ bỏ vài thứ
**Header thật** (đã đọc `apps/web/src/app/(admin)/dashboard/layout.tsx`, thanh trên `h-12`, `border-b`, tuỳ chọn sticky theo `data-navbar-style`): trái = `SidebarTrigger` (mobile ☰ cỡ 40px `-ml-2`; desktop nút thu gọn) + `Separator` dọc + chữ **"Webhook Hub"**; phải = `RealtimeBadge` · `AlertBell` · `DisplaySettings withLayout` (nút **bánh răng** — menu gồm Ngôn ngữ vi/en, **Giao diện sáng/tối/theo hệ thống**, và "Tuỳ chỉnh bố cục…" từ `md`) · `AccountMenu` (avatar).
**Khu admin dùng cùng khung header đó** (cùng chiều cao, nền, border, sticky, padding `px-4 lg:px-6`, hành vi mobile) với các thay đổi sau:
| Mục | Quyết định | Lý do |
|---|---|---|
| `SidebarTrigger` (mobile ☰ + thu gọn desktop) + `Separator` | **Giữ** | điều hướng; cùng hành vi |
| Chữ "Webhook Hub" | **Giữ**, thêm **badge `admin`** (`ui/badge`, kiểu outline) và breadcrumb mờ " / <tên trang>" (mock) | nhận diện đang ở khu admin |
| `DisplaySettings` (bánh răng: ngôn ngữ + **sáng/tối** + bố cục) | **Giữ** (`withLayout`) — đây là "nút cài đặt sáng/tối" mà Admin yêu cầu giữ | yêu cầu Admin; một nơi duy nhất đổi chủ đề (ADR-266) |
| `RealtimeBadge` ("Thời gian thực") | **Bỏ** | trạng thái socket theo **project** (cần `projectId`); khu admin không có project |
| `AlertBell` (chuông cảnh báo) | **Bỏ** ở khu admin | tránh 2 nơi báo cùng một thứ; số cảnh báo hiện ở huy hiệu sidebar + "Cần chú ý"; trang `/admin/alerts` đầy đủ |
| Chuông "Từ Hub" (§5.9-6) | **Không** hiện ở khu admin | admin là người gửi, không phải người nhận ở khu này |
| `AccountMenu` (avatar) | **Giữ**, rút gọn mục: tên + email, **"Về console"** (→ `/projects`), **Đăng xuất**; **bỏ** "Tất cả dự án", "Quản lý dự án" và nhóm "Xuyên dự án" (Cảnh báo/Cài đặt đã vào sidebar admin) | khu admin không có ngữ cảnh project |
| Bộ chọn project, thanh `AccountTopBar` breadcrumb | **Không có** | không áp dụng |
| Banner `AlertBanner`/`StorageBanner`/`AlertNotifier` | **Không hiện** ở khu admin | gắn với project |
Menu avatar ở console thường (`accountMenuItems`, `lib/hub/account-routes.ts`): thêm mục **"Khu admin"** (icon `ShieldCheck`) **chỉ khi** `isOperator`; bỏ mục Cảnh báo/Cài đặt khỏi menu của admin (chúng chuyển vào `/admin/alerts`), owner không-admin giữ "Cảnh báo". Cập nhật `account-routes.spec.ts`.
**Mock cần sửa theo header thật:** mock có nút sun/moon đứng riêng + avatar; bản thật dùng bánh răng `DisplaySettings` (không có nút sun/moon rời). Nếu Admin muốn nút sun/moon rời ⇒ §14 #13.
**Kiểm:** ảnh chụp header admin cạnh header console ở 2 chủ đề × desktop/mobile: cùng chiều cao 48px, cùng nền/viền; danh sách phần tử đúng bảng trên; nút bánh răng đổi được sáng/tối.

---

## 10. Bảo mật & riêng tư

### 10.1 Admin không thấy payload/secret/key — và scope `read:payload` (story S2b, ADR 0286)
- **Khu admin mới:** API admin chỉ trả **số đếm + siêu dữ liệu** (liệt kê cột ở §4.1). Escape hatch `admin*AcrossTenants` chỉ `SELECT` các cột đó (không `SELECT *`, không join `raw_events.body_raw`, `events.data`, `source_secrets`, `source_connections`, `api_keys.key_hash`, `deliveries/attempts` body). Test "contract": snapshot khoá JSON của từng route admin = danh sách cho phép; test grep trong `modules/admin/**` cấm các tên bảng/cột nhạy cảm.
- **Console cũ — Admin đã chốt LÀM (S2b).** Hiện `resolveProjectScope` (`project-scope.guard.ts` dòng 38) cho admin không là thành viên (`viaOperator`) `ROLE_SCOPES.owner` ⇒ đọc được payload. Sửa: `viaOperator` dùng bó mới `OPERATOR_VIEW_SCOPES` = **`read:project`, `storage:read`** (**Admin đã chốt: BỎ `traffic:read`** — IP gửi tới là dữ liệu của khách owner, khớp §7 cấm IP trong bằng chứng tín hiệu; admin chỉ xem số tổng hợp qua API khu admin). **Không** có `read:payload`, `read:events`, `publish:events`, `manage:*`, `replay:deliveries`, `storage:write`, `read:unverified`, `traffic:read`.
- **Vấn đề của bản trước (rà soát C1):** `read:events` **không dùng được làm cửa chặn** — nó chỉ được kiểm ở **MỘT** route của API key (`service-resources.controller.ts:335`, polling `/v1/p`); **không** route console nào đòi `read:events` (đã `grep -rn "RequireScope(" apps`). Các route console trả nội dung đều đòi **`read:project`**, mà `read:project` mô tả (roles.ts dòng 7) là "xem event, delivery, source, endpoint, số liệu (không lộ secret)" — **comment này sai về payload**. Nếu chỉ bỏ `read:events` khỏi bó của `viaOperator` mà giữ `read:project`, admin vẫn `GET /events/:id` được. ⇒ cần **tách scope**.
- **Scope mới `read:payload`** (đề xuất tên; thêm vào `ALL_SCOPES` ở `libs/common/src/auth/roles.ts`): *đọc nội dung thực của sự kiện/lượt giao (body đã parse, `data`, header/trường mẫu)*. Cấp cho **cả ba role người** (viewer ⊂ developer ⊂ owner qua `VIEWER`) để **hành vi của thành viên thật không đổi**; **không** có trong `API_SCOPES`/`OWNER_GRANTED_API_SCOPES` (`libs/common/src/api-key.ts`) — key giữ `read:events` ở đường `/v1/p`. Sửa **comment sai ở `roles.ts` dòng 7** (Admin nhắc "dòng 10" — số dòng trong worktree này là 7; nội dung cần sửa là comment của `read:project`): `read:project` = "xem **số liệu và siêu dữ liệu** (tên, trạng thái, đếm), KHÔNG gồm nội dung sự kiện"; `read:payload` = nội dung. Comment `traffic:read` (dòng 16) "chỉ owner + người vận hành (viaOperator)" giữ.
- **Danh sách route console đang `@RequireScope('read:project')` và quyết định** (đã `grep -rn "RequireScope('read:project')" apps/hub-api/src` + đọc handler; cột "Xác minh" = điều dev PHẢI kiểm bằng đọc `TenantScopedRepository`/DTO trước khi chốt):

| Route (file:dòng) | Trả gì | Quyết định | Xác minh |
|---|---|---|---|
| `GET events` (`api.controller.ts:636`) | `findEvents` = event + `deliveries` (có `data` JSON) | **`read:payload`** | đã đọc `include: { deliveries: true }` |
| `GET events/:id` (`:654`) | event + `rawEvent` (bỏ `bodyRaw` bytes nhưng còn `body` đã parse) | **`read:payload`** | đã đọc |
| `GET sources/:id/inspect` (`:240`) | tên header/trường + lý do + `subscribeUrl` (liên kết bắt tay SNS) — mã nói "không trả giá trị" nhưng `subscribeUrl` là ngoại lệ có chủ đích (`source-inspect.ts`) | **`read:payload`** (Admin chốt) | `subscribeUrl` + cấu trúc trường là nội dung nhạy cảm |
| `GET flow/events/:id` (`flow.controller.ts`, **`@RequireScope('read:project')` ở CẤP LỚP dòng 17** — phải thêm decorator **cấp method** `@RequireScope('read:payload')` trên `events/:id` (và `executions` nếu giữ `read:payload`) vì `ProjectScopeGuard` dùng `getAllAndOverride([handler, class])` nên method thắng class) | `getEventFlow` trả `raw.body`, `event.data` (`flow.service.ts` ~dòng 275/292) | **`read:payload`** | đã đọc tên trường; đọc DTO đầy đủ |
| `GET flow/executions` | danh sách thực thi theo event | **`read:payload`** (tạm, an toàn) | chưa đọc — nếu chỉ có id/trạng thái/đếm thì hạ về `read:project` |
| `GET flow/topology` | đồ thị số liệu | `read:project` | chưa đọc — xác minh không có mẫu payload |
| `GET deliveries`, `GET dlq` (`:674`, `:681`) | `listDeliveryPage` (trạng thái, mã HTTP, `lastError`) | **`read:payload`** (tạm, an toàn) | chưa đọc `listDeliveryPage`; nếu có `lastError` chứa đoạn response của đích ⇒ giữ `read:payload`; nếu chỉ mã/đếm ⇒ hạ |
| `GET endpoints/:id` (`endpoints.controller.ts:115`) | endpoint (đã bỏ secret) + subscription + delivery tóm tắt (id, status, `lastError`) | `read:project` | đã đọc; kiểm `lastError` |
| `GET raw-events/orphans` (`:1009`) | `id, sourceId, provider, sourceName, idempotencyKey, receivedAt` | `read:project` | đã đọc câu SELECT (không có body) |
| `GET overview`, `stats/timeseries`, `sources`, `destinations`, `subscriptions`, `badges`, `audit-logs`, `audit-logs/facets` (`api.controller.ts` :149–:692, :974–:981) | số đếm, tên, trạng thái, audit | `read:project` | `sources`/`destinations`/`subscriptions` đã qua `consoleSource`/`publicEndpoint` bỏ secret (đã đọc comment); kiểm DTO |
| `GET catalog`, `GET catalog/event-types` | danh mục hằng | `read:project` | đã đọc |
| `DELETE members/:userId` (`members.controller.ts` ~dòng 35–37) | **route GHI** nhưng khai `@RequireScope('read:project')` (cho phép thành viên tự rời); service tự kiểm `manage:members` khi xoá người khác (`isOwner`) | giữ `read:project` ở metadata, **nhưng đưa vào bảng phân loại là "route ghi — cửa ở service"**; sau khi sửa `isOwner` (xem cuối §10.1) admin không là thành viên gọi ⇒ 403 | test phân loại phải biết ngoại lệ này (danh sách cho phép có ghi chú "ghi, tự kiểm") và có test riêng: admin xoá thành viên khác ⇒ 403; thành viên thật tự rời ⇒ 204 |
| `GET members` (`members.controller.ts:22`), `GET :projectId/keys` (`projects.controller.ts:291`), `GET :projectId/unverified-sources` (`:209`), `GET insights` (`insights.controller.ts:19`) | thành viên (email), key (tiền tố/nhãn, không giá trị), cờ, nhận định (code + facts "không payload") | `read:project` | kiểm `keys` không trả `keyHash`/giá trị; `insights.facts` không chứa mẫu payload (§3.1 thiết kế nói không) |
| `Controller storage/*` (`storage:read`), `traffic` (`traffic:read`) | dung lượng; lưu lượng (IP, tỷ lệ) | `storage/*`: `viaOperator` giữ `storage:read`. `traffic`: **`viaOperator` KHÔNG còn `traffic:read` (Admin đã chốt)** ⇒ 403 `missing_scope` `required:'traffic:read'` | IP nguồn là dữ liệu của khách owner; route `traffic` là route duy nhất đòi `traffic:read` (`traffic.controller.ts:22`; đã grep). UI console cũ: `apps/web/src/lib/hub/traffic-queries.ts` đã xử lý 403 không thử lại, khối hiện câu giải thích — **rủi ro:** câu đó nói "chỉ owner + người vận hành" nên phải đổi chữ cho admin (không dùng chữ "operator"); dev xác minh `canScope(..., "traffic:read")` trả false cho admin để khối ẩn/giải thích đúng, không lỗi đỏ; sửa comment `traffic.controller.ts:10-11`, `roles.ts:16`, `traffic.ts` i18n |
| Realtime (`realtime.gateway.ts` dòng 298–300) | **mọi** socket join `tenantRoom` (nhận `events`/`trace`), operator join thêm `opsRoom` | admin `viaOperator` **không** join `tenantRoom` (chỉ `opsRoom` cho alert); `SocketTicketService.issue` + gateway `join` phải đòi `read:payload` để vào room mang payload | **chưa đọc** nội dung từng emit — dev kiểm trước (S2b mục 5) |

  Mọi route **ghi** (`manage:*`, `replay:deliveries`, `storage:write`) đã đòi scope riêng nên bị chặn khi bỏ khỏi bó của `viaOperator` — không cần đổi. Route mới sau này **trả nội dung** mà dùng `read:project` phải bị bắt: test duyệt metadata `@RequireScope` (§11.1) với danh sách "route cho phép `read:project`" ở trên — thêm route không có trong danh sách ⇒ test đỏ buộc người viết phân loại.
- **Tiêu chí xong của S2b (kiểm được, không mơ hồ):** admin (không là thành viên) gọi **`GET /api/v1/events/:id`** ⇒ **`403 missing_scope` `required:'read:payload'`**; `GET /events`, `GET /sources/:id/inspect`, `GET /flow/events/:id` cũng 403; `GET /overview`, `GET /storage`… ⇒ 200; thành viên thật (viewer/developer/owner) vẫn 200 mọi route như cũ (test hồi quy toàn bộ). Cập nhật các test đang dựa "operator = owner": `verify/scenarios/auth-e2e.ts` [AU:TA15] (gọi `GET /api/v1/events` bằng operator rồi mong 200 — dòng 367–377 — phải đổi sang route số liệu) và `apps/hub-api/test/auth-scope.spec.ts`.
- Góp ý/thông báo: nội dung do người dùng/admin viết, đã **che secret** (§4.4.3).
- **Admin tự mời mình làm thành viên — Admin đã chốt: CHẶN (§14 #14b).** Hiện `members.service.ts`: `inviterStillAllowed` dòng 134 `if (inviter?.isOperator) return true` và `isOwner` dòng 205 "operator không là thành viên = owner" (đã đọc) cho admin mời/đổi role/xoá thành viên mà không đi qua `manage:members`. Sửa: khi `viaOperator` (admin không là thành viên) **không có quyền `manage:members`** ở console cũ — bỏ nhánh `isOperator` ở cả hai hàm (admin là thành viên thật thì theo role thật); `project-scope.guard.ts` ~dòng 37–38 đã cho bó chỉ-xem nên route `manage:members` tự 403. Lý do chặn: thành viên thật dùng role thật nên vô hiệu hoá việc hạ quyền S2b, và admin sẽ hiện trong danh sách thành viên mà owner thấy. Admin muốn can thiệp phải nhờ owner mời. Test: admin (không là thành viên) gọi mời thành viên / đổi role / xoá thành viên khác ⇒ 403; lời mời cũ do admin tạo trước đó: dev xác minh `inviterStillAllowed` khi chấp nhận (không còn đường tắt).

### 10.2 XSS (nội dung góp ý, thông báo, tiêu đề, nhãn)
- Mọi chuỗi người dùng/admin nhập (tiêu đề, nội dung tin, tiêu đề/nội dung thông báo, `reason`, `target_label`, slug, email) hiển thị **như văn bản**: React escape mặc định; **cấm** `dangerouslySetInnerHTML`, cấm render Markdown/HTML, **không tự biến URL thành link** (v1; tránh link giả mạo/`javascript:`). Xuống dòng bằng `white-space: pre-wrap`. Gate: grep `dangerouslySetInnerHTML` trong các thư mục mới = 0.
- Email thông báo: HTML dựng bằng khuôn cố định; **escape HTML mọi chuỗi chèn vào** (`&`, `<`, `>`, `"`, `'`), thân văn bản thuần song song (multipart); tiêu đề email loại bỏ `\r\n` (chặn header injection); không chèn link do admin nhập. Test: tiêu đề/nội dung chứa `<script>`, `"><img onerror=…>`, `\r\nBcc:` ⇒ ra đúng văn bản, không HTML sống/không header thêm.
- Phản hồi JSON: `Content-Type: application/json` mặc định của Nest; dữ liệu nhập không bao giờ đi vào chuỗi SQL ghép (dùng `Prisma.sql`/tham số; `q` dùng `escapeLike`).
- CSP: **chưa xác minh** cấu hình CSP ở `apps/web/next.config.mjs`/`vercel.json` — đọc; nếu có thì khu mới tuân theo (không inline script).

### 10.3 IDOR
- Góp ý: mọi hàm repository của người dùng có `userId` bắt buộc trong `WHERE`; `GET/PATCH /feedback/:id`, `POST …/messages` cho thread không phải của mình ⇒ **`404 not_found` cùng một body** với "không tồn tại". UUID không đoán được nhưng **không** dựa vào đó. Test IDOR §11.
- Thông báo: `read/dismiss` chỉ cho thông báo **hiển thị cho mình** (cùng truy vấn "visible") — không thì `not_found`.
- `projectId` trong góp ý: xác nhận thành viên thật (§4.3). Admin API: `:id` bất kỳ — đúng thiết kế, bảo vệ bằng `OperatorGuard`.
- Phản hồi danh sách admin không bao giờ chứa dữ liệu của thread khác vào thread này.

### 10.4 CSRF, phiên, brute-force
- `SessionGuard` CSRF double-submit (HMAC theo `sid`) cho mọi method đổi dữ liệu — mọi route mới đều đi qua; test từng route POST/PUT/PATCH thiếu `x-csrf-token` ⇒ `403 csrf_failed`.
- Cookie `__Host-hub_at` `HttpOnly`; CORS hiện có không đổi. Rate limit đăng nhập/refresh hiện có (`AuthRateLimiter`) không đổi; `account_locked` ra **sau** khi mật khẩu đúng (§6.1) nên không thành oracle dò email.
- Admin route không rate-limit riêng ngoài các trần ghi ở §4.0/§8.4.

### 10.5 Nhật ký admin & PII
- `admin_audit_log` chứa: id admin, hành động, loại + id đối tượng, **một nhãn** (`target_label`: email hoặc slug), lý do (admin tự viết — nhắc "Đừng ghi secret/thông tin cá nhân vào lý do" dưới ô lý do), `meta` số/nhãn, `request_id`, `ip` admin. **Không** ghi: nội dung góp ý/thông báo, payload, key, mật khẩu, tên thật, lý do khoá nội bộ ra ngoài admin.
- Email người dùng trong `target_label`: PII tối thiểu cần để đọc nhật ký; **chấp nhận** vì chỉ admin đọc; nếu người dùng yêu cầu xoá dữ liệu ⇒ thay nhãn bằng `[đã xoá]` bằng thao tác DB có chủ đích (trigger append-only chặn UPDATE — cần quy trình riêng) ⇒ §15 R9.
- Log ứng dụng: `logger.info({operator, projectId}, 'operator.access')` giữ (không PII thừa: id, không email). Mọi nơi log đi qua `scrubSecrets` (đã có).
- `lock_reason` & lý do trong nhật ký là **nội bộ**: không có trong API nào của người dùng; không có trong email.
- Owner không thấy admin đã vào project: §3.1.2 (ngừng ghi tenant + ẩn dòng cũ). Kênh rò khác **đã xác nhận có**: (1) `alerts-api.ts` dòng 65 trả `acknowledgedBy` và `prisma.service.ts` ~dòng 502 (`ownerAlertsAcrossTenants`) chọn `a.acknowledged_by` ⇒ **owner thấy id admin đã ack** cảnh báo dung lượng; (2) `ackAlert`/`ackAllAlerts` ghi `audit_logs` tenant (`alert.acknowledged`, `alert.acknowledged_all`) với `actor` = id admin — owner đọc được qua `GET audit-logs`; (3) `PUT storage-quota` (đã nêu §3.1.2-3); (4) mọi route ghi mà `viaOperator` còn gọi được. Quyết định (Admin đã chốt, §3.1.2 mục 5): `actor='hub'` cho mọi dòng `audit_logs` tenant sinh bởi admin không-thành-viên và **che `acknowledgedBy`** ở đường owner (`'hub'` khi đã ack, `null` khi chưa); phần này thuộc **S1**. Sau S2b số route ghi còn lại của `viaOperator` rất ít nhưng S1 ship trước nên phải phủ.

---

## 11. Kế hoạch kiểm chứng

Quy ước repo (CLAUDE.md, memory): test mọi lớp; luật VF (RED→PROBED→REVIEWED); gate `verify/lib/gates.ts` + `npm run verify:gates`; CI bắt buộc; dev agent **Sonnet** viết, **review agent Sonnet riêng** duyệt, lặp tới ĐẠT (memory).

### 11.1 Tầng đơn vị (jest, `*.spec.ts`, root `jest.config.js`)
- `OperatorGuard`: 401 nếu không `kind:'user'`, 403 `operator_required` nếu `!isOperator` (đã có tương tự ở `alerts-api.spec.ts`; thêm cho khu admin).
- **Test guard trên MỌI route admin (mới, quan trọng):** `admin-guard-coverage.spec.ts` — duyệt `Reflect.getMetadata('path', …)`/`__guards__` của tất cả controller trong `modules/admin/**` và **mọi** route có tiền tố `admin/`: khẳng định (a) class có `SessionGuard` **và** `OperatorGuard` (guard ở cấp class, không thể quên ở method); (b) với từng route, gọi qua app Nest thật (supertest, `Test.createTestingModule`) bằng phiên người thường ⇒ **403 `operator_required`**, không phiên ⇒ 401, phiên admin thiếu CSRF ⇒ 403 `csrf_failed`. Route mới thêm mà không có guard ⇒ test đỏ.
- Hàm thuần: che secret (`redactUserText`: mỗi mẫu của `SECRET_PATTERNS` + `EXTRA_USER_TEXT_PATTERNS` + không che chuỗi thường; idempotent; **hồi quy: `scrubSecrets` của log không đổi hành vi**, §4.4.3), luật tín hiệu (mỗi luật: dưới ngưỡng/đúng ngưỡng/trên ngưỡng/cooldown/tự đóng — bảng trường hợp), ước tính người nhận, thứ tự banner/quy tắc đóng-đọc, rate limit (cửa sổ trượt), xây `retryAfter`, escape email, `account-routes` mới, `sidebar` id↔khoá dịch (`dictionary.spec.ts` mở rộng), dictionary vi/en đủ khoá + cùng biến `{x}`.
- **Phân loại scope route console (S2b):** test duyệt metadata `@RequireScope` của mọi controller `/api/v1/**`: route `read:project` phải nằm trong danh sách cho phép ở §10.1; route trả nội dung phải đòi `read:payload`.
- Khuôn lỗi: `error-catalog.spec.ts` (mã mới đủ `## <mã>` ở ERRORS.md), `causes.spec.ts` nếu thêm `cause` (mỗi mã mới ↔ cause: `account_locked`/`project_locked` ⇒ `wrong.policy_blocked`; **chưa xác minh** bảng `causes.ts` — đọc trước).
### 11.2 Ingest & ngân sách Redis (bắt buộc cho L2) — xem §6.3
`redis-budget.spec.ts` thêm 2 ca 423 (0 lệnh) + giữ nguyên các ca hiện có; test số phần tử `$transaction` của `findSourceBySourceKeyForIngest` = 3; `FeedbackController`/`AdminXxxController`/`NoticeController` **không inject `RedisService`** (mẫu dòng ~675); test BB-3: project khoá ⇒ không `rawEvent.create`, không `outbox`; mở khoá ⇒ đường thành công như cũ.
### 11.3 Tầng DB (`*-db.spec.ts`, CI "db L1", Postgres thật với `hub_app` + FORCE RLS)
- Migration lên/xuống sạch trên DB đã có dữ liệu; `hub_app` **không** `UPDATE`, `DELETE`, **`TRUNCATE`** được `admin_audit_log` — thử **cả ba** bằng kết nối `hub_app` thật, và chứng minh `REVOKE` có tác dụng độc lập với trigger (default privileges của `20261011110000_rls_hub_app` cấp UPDATE/DELETE mặc định — §3.1). `\dp hub.admin_audit_log` chỉ còn `SELECT, INSERT` cho `hub_app`.
- Khoá tài khoản end-to-end: đăng nhập ⇒ khoá ⇒ phiên cũ 401/403, refresh thất bại, đăng nhập lại `account_locked` (đúng mật khẩu), sai mật khẩu vẫn `invalid_credentials`; OAuth; mở khoá ⇒ đăng nhập lại được; admin tự khoá/khoá admin ⇒ `admin_target_protected`; hai admin khoá song song ⇒ một `changed:true`, một `false`, **một** dòng nhật ký.
- Khoá project: ingest `/hooks` 423, `POST /v1/p/:p/events` 423, đọc polling vẫn 200, delivery đang chờ vẫn đi (worker test), mở khoá ⇒ nhận lại.
- Rate limit feedback: 6 tin/10 phút ⇒ tin thứ 6 `feedback_rate_limited` + `retryAfter` đúng; song song 10 request ⇒ không vượt trần (advisory lock).
- Tín hiệu: dữ liệu giả lập (`source_traffic_minutely` …) ⇒ job tạo đúng tín hiệu, chạy lại ⇒ không trùng (UNIQUE partial), `dismissed` ⇒ cooldown, điều kiện hết ⇒ `resolved`.
- Thông báo: nhắm đúng (`hub/account/project=owner`), quy tắc đọc/đóng theo người, hết hạn/thu hồi, outbox email (retry, lease, `SUPPRESSED` khi khoá/chưa xác minh/thu hồi), idempotent `clientRequestId`.
- `operator.access`: owner gọi `GET …/audit-logs` **không** thấy dòng cũ lẫn mới; admin vào project ⇒ có dòng `project.view` trong `admin_audit_log`, **không** có ở `audit_logs`.
### 11.4 IDOR / riêng tư
- **Feedback IDOR:** hai người dùng A, B; B tạo thread; A gọi `GET/PATCH /feedback/:idB`, `POST /feedback/:idB/messages`, `GET /feedback?` ⇒ `404 not_found` **body trùng khớp** với id không tồn tại (so sánh từng byte trừ `requestId`); A không thấy thread của B trong danh sách; admin xem được cả hai.
- Thông báo của người khác không `read/dismiss` được. Admin API không trả cột cấm (contract snapshot). `lockReason` không xuất hiện ở API người dùng (test grep body).
- XSS: các chuỗi độc ra đúng văn bản ở UI test (logic escape) và email.
### 11.5 Tầng web
- Logic thuần (`*.spec.ts`): nháp/cuộn popup, chọn banner (tối đa 3, thứ tự, đọc/đóng), huy hiệu tổng chuông, ánh xạ dòng "Cần chú ý", `AdminGuard`, định dạng hạn mức MB↔GB.
- Playwright (§9.1/§9.2): ma trận sáng/tối × preset × màn; test **không remount popup**; tab/focus; viewport 360/768/1280 không cuộn ngang.
- Kiểm tay (chụp qua preview `preview_*` của T3 Code hoặc Playwright): mỗi màn ở 4 trạng thái.
### 11.6 Gate mới ở `verify/lib/gates.ts` (đủ cho mẫu hiện có: `id`, `rule`, `source`, `include`, `check: grepLines(regex)`)
`admin-cross-tenant` (`admin*AcrossTenants(` chỉ ở `modules/admin/` + job tín hiệu + `prisma.service.ts`), `delivery-ignores-project-lock`, `notice-email-outbox`, `no-redis-in-admin` (Redis không có trong `modules/(admin|feedback|notices)/`), `hubadmin-no-operator-word` (chuỗi "operator" trong i18n `hubadmin.*` và `components/hub-admin/**` hiển thị = 0; tên biến `isOperator`/`OperatorGuard`/`operator_required` được phép), `hubadmin-no-literal-color`, `no-dangerous-html` (khu mới), thêm model mới vào `MODELS` của `bb5` (feedback/notice/signal/adminAudit — truy cập chỉ trong `libs/database/src`), `adr-unique` (ADR mới không trùng số).
### 11.7 Bằng chứng nghiệm thu mỗi PR
**Luật VF cho thay đổi hành vi đang được probe/scenario bảo vệ:** `verify/probes/P-AU-13.json` (claim "Operator vào project người khác luôn để lại audit operator.access", `find: if (scope.viaOperator) {` → `if (false) {`, `expectRed: [AU:UA21]`) và `verify/scenarios/auth-e2e.ts` [AU:TA15] (dòng 367–377: operator mở project A rồi khẳng định `audit_logs` của A CHỨA `operator.access`) **mâu thuẫn trực tiếp** với S1 — phải sửa cùng PR, nếu không `verify:probe`/`verify:e2e` đỏ hoặc (tệ hơn) probe vẫn xanh vì khẳng định cái đã bỏ. Xem story S1.
Kết quả `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`/`tsc`, ảnh chụp theo ma trận (với PR có UI), và đoạn tóm tắt chứng minh R1 (L2). Không merge khi `redis-budget.spec.ts` đỏ.

---

## 12. Cắt lát triển khai

Nguyên tắc: **mỗi lát một PR**, nhỏ nhất có thể chạy độc lập và rollback được; thứ tự theo phụ thuộc; chỉ L2 chạm đường nóng ingest (rủi ro cao). Số ước lượng là ước đoán công sức tương đối (S ≈ 0,5–1 ngày, M ≈ 1–2 ngày, L ≈ 2–3 ngày dev agent), **chưa hiệu chỉnh**. Gộp migration: mỗi lát một migration riêng (dễ rollback; xem lưu ý lock_timeout).

> **Ánh xạ sang 14 story** (`_bmad-output/implementation-artifacts/admin-console/`, README có đồ thị phụ thuộc đã chốt): L1→S1+S2 (+S2b: hạ quyền `viaOperator`, ADR 0286; S7←S2b thêm vì S7 dựa số liệu admin không còn xem payload), L2→S3a+S3b+S3c, L3→S4a+S4b+S4c, L4→S5a+S5b, L5→S6, L6→S7, L7→S8. Phụ thuộc đã chốt: S2←S1; S2b←S2; S3a←S2; S3b←S2; S3c←S3a+S3b; **S4a←S1+S2** (route admin cần `OperatorGuard`/module admin của S2); S4b←S4a (nút "Gửi kháng nghị" của banner khoá project cần **S3c** có banner); S4c←S4a+S2; **S5a←S2+S4a** (dùng hàm che secret riêng do S4a tạo, §4.4.3); S5b←S5a; S6←S2; S7←S2b+S3–S6; S8←tất cả.

```
L1 ──► L2 ──────────────┐
 │                       ├──► L6 ──► L7
 ├──► L3 ──► (L4)        │
 ├──► L4 ────────────────┤
 └──► L5 ────────────────┘
```
(L3, L4, L5 độc lập sau L1; L6 cần L2–L5 có số liệu; L7 là nghiệm thu giao diện cuối cùng.)

### L1 — Nền (admin shell + nhật ký admin + guard)
- **Làm:** migration `admin_audit_log` (+ trigger append-only, GRANT); `AdminAuditService`/`prisma.adminAudit()`; module `modules/admin/` rỗng có `AdminController` mẫu (`GET /admin/audit`) dưới `SessionGuard+OperatorGuard`; **ngừng ghi `operator.access` vào `audit_logs`**, ghi `project.view` gộp theo cửa sổ (30 phút — đề xuất; marker Promise chống đua, §3.1.2-1) (cả `ProjectScopeGuard` và `SocketTicketService`), ẩn dòng cũ khỏi API owner **kể cả `findAuditFacets` (điều kiện trong hàm `col` dùng chung)**, `actor='hub'` cho mọi audit tenant do admin không-thành-viên sinh ra + che `acknowledgedBy` ở đường owner (§3.1.2 mục 5), `REVOKE UPDATE, DELETE, TRUNCATE` + trigger TRUNCATE (§3.1), sửa `verify/scenarios/auth-e2e.ts` [AU:TA15] và `verify/probes/P-AU-13.json` (§11.7); sửa `detail` của `OperatorGuard` + `ERRORS.md`; `OPERATOR_EMAILS` (chỉ user có `passwordHash`, §2.2) — thuộc S2; web: route group `(hub-admin)`, `AdminGuard`, `AdminSidebar`, header admin (§9.4), `/admin/audit`, i18n `hubadmin.*` khung, `account-routes` + menu "Khu admin"; gate `admin-cross-tenant`, `hubadmin-*`; ADR **0280** (viết ở S1 — bảng không `tenant_id` đầu tiên), 0276, 0277 (+ bổ sung 0275).
- **Xong khi:** admin vào được `/admin/audit` và thấy dòng `project.view` sau khi mở một project của người khác; người không-admin: UI 403 + API `operator_required`; owner gọi `audit-logs` không thấy `operator.access`; test guard-coverage xanh; không đổi hành vi nào khác của console cũ.
- **Rủi ro:** TRUNG BÌNH — đụng `ProjectScopeGuard` (mỗi request console của admin) và `tenant-scoped.repository`. Rollback: revert PR; bảng mới vô hại.
- **Ước lượng:** **L** (S1 giữ một PR, cỡ L — không tách; đã chọn vì tách S1a/S1b phải đổi đồ thị phụ thuộc + số story và hai nửa chia sẻ test "owner không thấy admin"). Gồm cả phủ đủ điểm ghi audit tenant mang id admin (§3.1.2-5) và test đua `project.view`.

### L2 — Khoá tài khoản + khoá project + hạn mức có lý do (BE + trang Tài khoản/Project)
- **Làm:** migration cột khoá (`users`, `projects`, `lock_timeout 5s`); `IdentityRepository.lockUser/unlockUser`; chặn ở `issueSession`/`SessionGuard`/revoke phiên; `findSourceBySourceKeyForIngest` + `ingestCore` bước 2p + `projectLockedAck`; `ServiceApiController.publish` kiểm cờ; metric; mã lỗi `account_locked`, `project_locked`, `admin_target_protected` (catalog + ERRORS.md); `PUT storage-quota` bắt `reason` + `admin_audit_log`; API admin accounts/projects + trang `/admin/accounts`, `/admin/projects` (dialog khoá/lý do/hạn mức); banner khoá project + màn đăng nhập `account_locked`; gate `delivery-ignores-project-lock`; ADR 0278, 0279, 0285.
- **Xong khi:** tiêu chí §6.3 (4 mục chứng minh R1) xanh; test DB khoá end-to-end xanh; k6/đo nhanh `ingest` không tăng (so sánh trước/sau trên LOCAL — **số liệu đo ở docker-compose, không ở Render**, ADR-019): p95 ingest không lệch ngoài nhiễu, `redis-budget.spec.ts` không đổi kỳ vọng cũ.
- **Rủi ro:** **CAO** — đường nóng ingest + auth. Giảm thiểu: thay đổi nhỏ (một cột trong SELECT đã có, một nhánh sớm), test đếm lệnh/truy vấn, feature flag env `ADMIN_LOCKS_ENABLED` (hàm đọc cờ `resolveAdminLocksEnabled()` **tạo một lần ở S2**, S3a và S3b chỉ import — tránh hai story cùng tạo; **mặc định BẬT ở production** — Admin đã chốt; tắt ⇒ bỏ qua cờ khoá ở ingest/auth, để thoát hiểm. **KHÁC tiền lệ `STORAGE_LOCK_ENABLED`**, vốn mặc định TẮT ở production — `ingest.service.ts` ~dòng 198 — nên cần ghi rõ ở ADR 0278/0279 và `.env.example`; **runbook tắt khẩn cấp**: đặt `ADMIN_LOCKS_ENABLED=0` rồi restart hub-api/hub-worker (đọc một lần lúc khởi động); hậu quả: **mọi project/tài khoản đang bị khoá lập tức hoạt động lại** và các sự kiện đã bị 423 trong thời gian khoá không tự quay lại — chỉ dùng khi chính cơ chế khoá gây sự cố trên đường ingest/đăng nhập; sau đó khoá lại thủ công. Đây là đề xuất đặt tên/cơ chế, dev xác nhận nơi đọc cờ), review agent riêng. Rollback: tắt cờ hoặc revert; cột mới nullable.
- **Ước lượng:** L.

### L3 — Góp ý (người dùng + admin)
- **Làm:** migration `feedback_threads/messages`; `FeedbackRepository` (+ admin repo); rate limit Postgres; che secret (mở rộng `redact.ts`); API người dùng + admin; popup/bong bóng/mục sidebar; hộp thư admin `/admin/feedback`; i18n; ADR 0281 (bổ sung 0280 nếu cần); gate `bb5` thêm model; test IDOR.
- **Xong khi:** gửi/trả lời hai chiều; rate limit đúng; secret bị che; IDOR xanh; **test không remount popup xanh** (một phần của L7 nhưng tiêu chí này nằm ở đây vì là kiến trúc).
- **Rủi ro:** TRUNG BÌNH (UI phức tạp, popup). Rollback: ẩn FAB bằng env/flag web (**đề xuất** `NEXT_PUBLIC_FEEDBACK_ENABLED`).
- **Ước lượng:** L.

### L4 — Thông báo
- **Làm:** migration `hub_notices/notice_receipts/notice_emails`; API admin + người dùng; worker `notice-email.sender.ts` (mẫu alert-email); chuông hợp nhất + banner (`components/hub-notices/`); trang `/admin/notices`; dialog soạn nhanh ở Tài khoản/Project; gate `notice-email-outbox`; ADR 0282.
- **Xong khi:** thông báo tới đúng đích; quy tắc đọc/đóng đúng (3 banner, khẩn tới khi đóng); email qua outbox với retry, trần, `SUPPRESSED`; test XSS xanh.
- **Rủi ro:** TRUNG BÌNH (email: giới hạn Gmail, at-least-once có thể gửi trùng — chấp nhận như CB5). Rollback: tắt `NOTICE_EMAIL_ENABLED` (**đề xuất**).
- **Ước lượng:** L.

### L5 — Tín hiệu đáng ngờ
- **Làm:** migration `admin_signals`; escape hatch `adminSignal*AcrossTenants`; job `admin-signals`; API + trang `/admin/signals`; ADR 0283.
- **Xong khi:** 4 luật có test bảng ngưỡng; không báo trùng; tự đóng; hành động ghi nhật ký; job không vượt 1 truy vấn gộp/luật (đo EXPLAIN trên dữ liệu giả lập).
- **Rủi ro:** THẤP–TRUNG BÌNH (truy vấn xuyên tenant có thể chậm khi nhiều dữ liệu; ngưỡng chưa hiệu chỉnh ⇒ ồn/sót). Rollback: tắt job `ADMIN_SIGNALS_ENABLED`.
- **Ước lượng:** M.

### L6 — Tổng quan + Cảnh báo hệ thống + hoàn thiện điều hướng
- **Làm:** `GET /admin/overview` (+ cache 30s — **đề xuất**), trang `/admin`, chuyển `/alerts`/`/settings` của admin về `/admin/alerts` (tách component dùng chung), huy hiệu sidebar thật, "Cần chú ý".
- **Xong khi:** số **tài khoản/project/góp ý/tín hiệu** khớp truy vấn đối chiếu viết tay trên dữ liệu seed; riêng **event/ngày** từ `source_traffic_minutely` (đếm bộ nhớ flush 60 giây, được phép thiếu, `TRAFFIC_RETENTION_DAYS` cấu hình được — §5.1) khớp truy vấn đối chiếu **trên chính bảng đó** (không so với `COUNT(events)`), chấp nhận lệch tối đa ~1 phút dữ liệu chưa flush; có kiểm `TRAFFIC_RETENTION_DAYS` < 7 ⇒ UI không vẽ thiếu ngày một cách im lặng; redirect cũ giữ query; chuỗi `page.alerts.*`/`page.settings.*` không còn chữ "operator" (§5.8); owner vẫn dùng `/alerts` như cũ (test hồi quy ADR-190).
- **Rủi ro:** THẤP–TRUNG BÌNH (truy vấn đếm xuyên tenant; tách trang cảnh báo có thể vỡ hồi quy).
- **Ước lượng:** M.

### L7 — Nghiệm thu giao diện & tài liệu
- **Làm:** ma trận chụp sáng/tối × preset × trạng thái (§9.1), kiểm tương phản, kiểm popup (§9.2), checklist component (§9.3), trang `_kit` dev, sửa chỗ lệch, sửa **mock** theo §14/§15 (nhãn "Hub", đích owner, header gánh), cập nhật `docs/ARCHITECTURE.md`, `docs/ERRORS.md`, thêm `docs/ADMIN-CONSOLE.md` ngắn nếu cần, cập nhật CLAUDE.md bảng tài liệu.
- **Xong khi:** mọi tiêu chí §9 xanh; ảnh đính vào PR; reviewer sáng/tối đồng ý.
- **Rủi ro:** THẤP. **Ước lượng:** M.

---

## 13. ADR cần ghi (đề xuất; mỗi ADR một file `docs/adr/NNNN-<slug>.md` qua `npm run adr:new -- "<tiêu đề>"`, ADR-267; kiểm số trên master trước vì gate `adr-unique`)

| Số | Chủ đề (3 dòng: vấn đề / chọn / đánh đổi) |
|---|---|
| bổ sung 0275 | `docs/adr/bo-sung/0275-2026-12-17-<slug>.md`: "mỗi lần vào ghi audit `operator.access`" nay = nhật ký admin `project.view` |
| 0276 | Khu admin: MỘT guard (`OperatorGuard`), không quyền có tên, nhiều admin qua cờ + `OPERATOR_EMAILS` (chỉ thăng cấp, chỉ user có `passwordHash`), không UI leo thang |
| 0277 | `admin_audit_log` append-only (REVOKE + trigger UPDATE/DELETE/TRUNCATE) thay `operator.access` ở `audit_logs` tenant; owner không thấy admin vào project (ẩn dòng cũ, `actor='hub'`, che `acknowledgedBy`) |
| 0278 | Khoá tài khoản: điểm chặn `issueSession` + `SessionGuard`, thu hồi phiên, project không khoá theo, `lock_ref`, kháng nghị qua email hỗ trợ |
| 0279 | Khoá project: `423 project_locked`, cờ nạp cùng câu ingest (+0 Redis/+0 truy vấn), worker không đọc, hệ quả với provider không retry |
| 0280 | Bảng feedback/notice/signal/admin_audit không `tenant_id`: diễn giải BB-5 (bảng cấp hub/người dùng) + repository bắt buộc `userId` + gate — **viết trong S1** (bảng đầu tiên), các story sau bổ sung |
| 0281 | Che secret khi lưu góp ý/thông báo: hàm RIÊNG `redactUserText` tái dùng `SECRET_PATTERNS` + mẫu thêm, định dạng `[đã che: …]`, KHÔNG đổi `scrubSecrets` của log/Sentry, không đảm bảo tuyệt đối |
| 0282 | Thông báo từ Hub: đích, `notice_receipts` theo người, 3 banner, outbox email mẫu `alert_emails`, trần Gmail |
| 0283 | Tín hiệu đáng ngờ: 4 luật đếm/tỷ lệ, dedupe + cooldown, job worker + `pg_try_advisory_xact_lock` (không khoá session — pooled DATABASE_URL), escape hatch xuyên tenant |
| 0284 | Quy tắc giao diện bắt buộc: token sáng/tối, popup không remount, bộ component, header admin |
| 0285 | Đổi hạn mức bắt buộc lý do ≥10 ký tự + không thấp hơn mức dùng; audit tenant hiện `actor='hub'` |
| 0286 | **S2b:** hạ quyền admin ở console cũ — bó `OPERATOR_VIEW_SCOPES` thay `ROLE_SCOPES.owner` cho `viaOperator`; tách scope `read:payload` (route trả nội dung) khỏi `read:project`; sửa ADR-056/"operator = owner"; đánh đổi: hỗ trợ khó hơn (phải nhờ owner mời làm thành viên) |
| (trong 0278/0279) | `ADMIN_LOCKS_ENABLED` mặc định BẬT ở production (khác `STORAGE_LOCK_ENABLED`), runbook tắt khẩn cấp; 423 thuộc nhóm retry của catchnet |

---

## 14. Điểm chờ Admin xác nhận

Mặc định đã chốt trong yêu cầu (dùng trong spec cho tới khi Admin đổi):
1. **Bong bóng là đường chính**; mục sidebar "Góp ý" chỉ mở cùng popup (§5.9-7).
2. **Thông báo từ Hub gộp vào chuông cảnh báo hiện có**, hai tab "Cảnh báo"/"Từ Hub", huy hiệu = tổng chưa đọc (§5.9-6) — hệ quả: chuông phải hiện cho **mọi** người dùng.
3. **Phản hồi của admin hiện nhãn "Hub", không badge "admin"** (§5.5, §5.9-5) — mock `user.js` hiện đang có badge, cần sửa.

Điểm spec phát hiện cần Admin quyết (đã chọn mặc định để dev không dừng):
4. **Owner có thấy hạn mức đổi không?** Mặc định: giữ dòng `project.storage_quota_changed` ở nhật ký project với `actor='hub'`, không lý do (§3.1.2-3). Hay ẩn hoàn toàn?
5. **Hạn mức không được thấp hơn mức dùng** (mock bắt, backend hiện cho 1 MB–100 GB). Mặc định: server cũng chặn (`validation_failed`). Admin có muốn cho hạ thấp hơn mức dùng (để cố ý khoá)?
6. **Giáng cấp admin:** hiện chỉ có script/DB (không có UI, không tự giáng khi rời `OPERATOR_EMAILS`). Có cần lệnh `npm run admin:revoke -- <email>` ghi nhật ký? (Mặc định: không làm ở spec này.)
7. **Địa chỉ hỗ trợ** `HUB_SUPPORT_EMAIL` cho người bị khoá tài khoản (chưa có env/hộp thư). Cần Admin cung cấp địa chỉ; chưa có thì màn khoá chỉ hiện mã `LK-…`.
8. **Che chuỗi hex 64 ký tự** (nghi checksum PayOS) trong góp ý — báo nhầm cả sha256 hợp lệ. Mặc định: che. Bỏ?
9. **"So với tuần trước"** ở Tổng quan không tính được từ `source_traffic_minutely` (giữ 7 ngày). Mặc định: bỏ chỉ số này ở v1. Hay chấp nhận truy vấn đếm `events` theo ngày (nặng hơn)?
10. **Lý do khoá có hiện ở danh sách Tài khoản/Project** như mock không? Mặc định: không (chỉ ở Nhật ký admin) vì lý do là nội bộ.
11. **Khoá project có dừng cả giao delivery đang chờ không?** Mặc định: **không** (chỉ chặn ingest). Dừng giao = đổi đường worker, cần ADR riêng.
12. **Tên luật S1** ("sai chữ ký" hay "bị từ chối"): `REJECTED` gồm nhiều lý do. Mặc định đổi nhãn thành "bị từ chối" trừ khi xác minh được phân loại.
13. **Nút sáng/tối riêng ở header admin** (mock có icon mặt trăng/mặt trời đứng riêng) hay dùng bánh răng `DisplaySettings` thật. Mặc định: bánh răng thật (§9.4).
14. **Admin vào console project người khác đọc được payload** qua route cũ (`viaOperator` = owner). **Admin đã chốt: LÀM** (story S2b, ADR 0286, §10.1). Còn mở: **Đã chốt:** (a) bó `OPERATOR_VIEW_SCOPES` = `read:project` + `storage:read`, **bỏ `traffic:read`**; (b) **chặn** admin tự mời mình làm thành viên (§10.1 cuối). Không còn điểm mở ở #14 ngoài bảng route cuối của S2b (dev đính vào PR).

Quyết định đã chốt khi rà soát 2026-12-21 (áp xuống code/story, không còn là điểm chờ): `ADMIN_LOCKS_ENABLED` mặc định BẬT ở production; `423 project_locked` là nhóm retry của catchnet; admin hiện `actor='hub'` ở mọi audit tenant và `acknowledgedBy` bị che ở đường owner; `OPERATOR_EMAILS` chỉ thăng cấp user có `passwordHash`.
15. **Phản hồi của admin có gửi email nhắc người dùng không?** Mặc định: **không** (chỉ chấm/huy hiệu trong console).
16. **Hết hạn mặc định thông báo = 7 ngày; trần 3 thông báo toàn hub/24h; 1 thông báo toàn hub có email/24h; 5 tin/10 phút cho người dùng** — các số này là đề xuất, chờ Admin duyệt.
17. **Đích "một project" = chỉ owner** (đúng yêu cầu) — mock đang ghi "Owner + thành viên".

---

## 15. Rủi ro & giả định chưa kiểm

### Mâu thuẫn giữa yêu cầu và code (phát hiện khi đọc)
- **R1 — "Owner không thấy admin đã vào project" đang SAI trong code hiện tại:** `operator.access` ghi vào `audit_logs` của **tenant** (`project-scope.guard.ts` 74–86, `socket-ticket.service.ts`), và `GET …/audit-logs` (`@RequireScope('read:project')`, `api.controller.ts` ~975) trả cho mọi thành viên. Phải sửa ở L1 (§3.1.2) — đây là thay đổi hành vi có chủ đích, có test.
- **R2 — "Admin không xem payload" mâu thuẫn với `viaOperator` = owner** ở console cũ (§10.1, §14 #14) — **được xử lý bởi S2b** (scope `read:payload`); chưa xong thì cam kết riêng tư chưa được tuyên bố ra ngoài. Rủi ro còn lại: route trả nội dung bị bỏ sót khi phân loại (bảng §10.1 có hàng "chưa đọc"), và socket `tenantRoom` mang payload. (Admin tự mời mình làm thành viên: **đã chốt chặn**, §10.1.)
- **R3 — Ingest/Redis (R1):** yêu cầu "+0 lệnh Redis/+0 truy vấn" **khả thi** với hai đường đã đọc: `/hooks` (đã có `LEFT JOIN hub.projects p` trong câu nạp source) và `publish` (`findApiKeyByHash include project:true`). Nhưng đây là suy luận từ mã đã đọc; **chưa chạy**. Còn phải xác nhận: (i) không có đường ingest thứ ba (vd `lưới hứng/catchnet`, `mock`, `traffic`) nạp project bằng câu khác — `grep` mọi chỗ gọi `findSourceBySourceKeyForIngest`/`findApiKeyByHash`; (ii) các test hiện có mock `findSourceBySourceKeyForIngest`/`publish` cần thêm `projectLocked`/`project.lockedAt` mặc định `false`/`null` (nhiều spec có thể đỏ vì kiểu — chỉnh fixture): **đếm lại thực tế (grep `findSourceBySourceKeyForIngest` trong `apps/hub-api/test` + `libs/database/test`) = 29 file spec** (28 ở `apps/hub-api/test`, 1 ở `libs/database/test/storage-quota-db.spec.ts`), cộng 3 file mock `findApiKeyByHash` (`api-key.guard.spec.ts`, `error-filter.spec.ts`, `libs/database/test/project-schema-db.spec.ts`) — bản trước ghi "~27" là thiếu. (iii) **`apps/catchnet`** KHÔNG nạp project (nó chuyển tiếp/phát lại tới `/hooks` của hub, không gọi `findSourceBySourceKeyForIngest`) nên không có đường ingest thứ ba nạp project bằng câu khác — nhưng **ứng xử của catchnet với 423 phải sửa** (`replayDecision`: 423 ⇒ retry, không `inbox_dead`; `outcomeOf` phía hub phải trả `refused` cho 423) — chi tiết §6.2; quên bước này thì sự kiện đã hứng của project khoá bị mất vĩnh viễn khi mở khoá.
- **R4 — Migration `ALTER TABLE users/projects`:** bảng nóng; dùng `lock_timeout 5s` (khuôn `storage_quota`); trên Neon production chạy ngoài giờ cao điểm; thêm cột nullable không viết lại bảng (PG ≥ 11) — **chưa kiểm** trên Neon (phiên bản PG của Neon: chưa xác minh).
- **R5 — BB-5 cho bảng không `tenant_id`:** diễn giải mới "bảng cấp hub/người dùng" cần ADR 0280 và được gate bảo vệ; reviewer BB có thể phản đối. Giữ `users`/`alert_preferences` làm tiền lệ.
- **R6 — Delivery vẫn chạy khi khoá project** (§6.2): project lạm dụng có thể tiếp tục "xả" hàng đợi tới đích của nó. Chấp nhận v1; nếu lạm dụng là mối lo chính (spam qua webhook), cần quyết §14 #11 sớm.
- **R7 — Project khoá vẫn tạo/sửa được cấu hình** (endpoint, source, key) ở v1; chủ lạm dụng có thể tạo project mới (chặn bằng khoá tài khoản + trần R-14). Không chặn theo IP/thiết bị.
- **R8 — Ngưỡng tín hiệu chưa hiệu chỉnh** (không có dữ liệu thật): sẽ ồn hoặc sót; vì vậy cấu hình bằng env và có cooldown; cần xem lại sau 1–2 tuần chạy. `topIps` chỉ top-5/phút ⇒ S4 là cận dưới. `REJECTED` gộp nhiều lý do ⇒ S1 nhãn tạm.
- **R9 — Nhật ký append-only vs. yêu cầu xoá dữ liệu cá nhân:** `target_label` chứa email; trigger chặn UPDATE/DELETE ⇒ muốn ẩn danh phải có quy trình DB riêng. Chưa có chính sách giữ/xoá nhật ký (đề xuất giữ vô hạn — kích thước nhỏ).
- **R10 — Email thông báo hàng loạt vs giới hạn Gmail** (`libs/common/src/mail/gmail.ts`): trần 500/ngày chỉ là hiểu biết chung, **chưa xác minh** với tài khoản cấu hình thật và chưa tính phần email cảnh báo/xác minh/reset mật khẩu dùng chung hạn mức.
- **R11 — At-least-once cho email thông báo** (worker chết sau gửi trước khi ghi `SENT`) ⇒ có thể trùng một thư (như CB5, ADR-173).
- **R12 — Mock lệch thực tế** (đã ghi từng chỗ): môi trường `production/staging/development` vs `test/live`; hạn mức GB vs mặc định 50 MB; số project vượt trần R-14; "so với tuần trước"; "Độ giống nội dung %"; "Owner + thành viên"; badge `admin` trên tin của Hub; nút sun/moon rời; trang góp ý toàn trang. Dev theo **spec** khi lệch; L7 cập nhật lại mock.

### Chưa kiểm / chưa đọc (dev phải xác minh trước khi code)
- Tên file/vị trí đăng ký module (`AppModule`), cách `ProjectsController.list` trả `locked`, DTO `GET /projects`.
- `apps/web/src/proxy.ts` (middleware) có chặn/đổi hướng `/admin/**` không; CSP ở `next.config.mjs`/`vercel.json`; vị trí layout của `/projects`; `app-sidebar.tsx` xử lý mục không có `url`.
- `libs/database/src/seed.ts` — chỗ chèn `OPERATOR_EMAILS`; luồng tạo user OAuth lần đầu (có thể tạo user mới `locked_at` NULL — đúng).
- `libs/common/src/causes.ts` — bảng `cause`↔mã lỗi cho `account_locked`/`project_locked`.
- CI có Playwright/trình duyệt không; `jest.config.js` có chạy `apps/web` `.spec.ts` (hiện thấy test web nằm trong `src` dạng `.spec.ts`); test web hiện không dùng RTL/jsdom.
- `alerts-api.ts`: owner có thấy "ai đã ack" cảnh báo dung lượng (rò danh tính admin) không.
- Mọi con số/ngưỡng "đề xuất" (rate limit, ngưỡng tín hiệu, trần thông báo, TTL cửa sổ 30 phút) là **giả định thiết kế**, không phải số đo.
- Chưa chạy bất kỳ lệnh nào lên hạ tầng thật (Neon/Render); chưa chạy test/gate/trình duyệt; spec chỉ dựa vào đọc mã và mock.

# S2b — Hạ quyền admin ở console cũ: vào project người khác chỉ thấy siêu dữ liệu, không đọc payload

**Mục tiêu:** Khi admin vào project mà mình KHÔNG là thành viên (`viaOperator`), bó scope mới chỉ cho phép đọc số liệu/siêu dữ liệu — **không** còn đọc được nội dung sự kiện/lượt giao, không polling payload, không replay, không quản key/thành viên — để cam kết "admin không thấy payload/secret/key" (spec §1.1-4, §10.1) đúng trong code chứ không chỉ trong khu admin mới.

- **Phụ thuộc:** S2 (cần `AdminGuard`/sidebar để admin đã có đường riêng; cần ADR 0276). **Cỡ:** M-L (nay có thêm tách scope + phân loại route + socket). **Rủi ro:** TRUNG BÌNH-CAO — đổi quyền ở lõi `resolveProjectScope`, dùng chung HTTP + socket; sai là admin mất xem được số liệu hoặc (tệ hơn) vẫn đọc payload.
- **ADR riêng 0286** (đã thêm vào spec §13 — đề xuất, kiểm số trên master). Admin đã chốt "LÀM" (§14 #14).
- Spec: §10.1 (đã viết lại), §14 #14, §15 R2, §13 (0286), §11.1 (test phân loại scope).

> **Phát hiện làm đổi cách tiếp cận (rà soát C1):** bản story trước định "bỏ `read:events` khỏi bó của `viaOperator`". **Sai:** `read:events` chỉ được `@RequireScope` ở **MỘT** route của **API key** (`service-resources.controller.ts:335`, polling `/v1/p`); **không route console nào** đòi `read:events`. Mọi route console trả nội dung (`GET /events/:id` `api.controller.ts:654`, `GET /events` `:636`, `GET /sources/:id/inspect` `:240`…) đòi **`read:project`** — mà `viaOperator` giữ `read:project` để xem số liệu. Bỏ `read:events` không đổi gì; giữ `read:project` thì admin vẫn đọc payload. ⇒ **phải tách một scope mới cho route trả nội dung**.

## Phạm vi LÀM
1. **Scope mới `read:payload`** (đề xuất tên; Admin có thể đổi) thêm vào `ALL_SCOPES` ở `libs/common/src/auth/roles.ts`: *đọc nội dung thực của sự kiện/lượt giao (body đã parse, `data`, mẫu header/trường, liên kết bắt tay)*. Cấp cho **cả ba role người** qua `VIEWER` (nên developer/owner thừa hưởng) để **hành vi thành viên thật KHÔNG đổi**. **Không** thêm vào `API_SCOPES`/`OWNER_GRANTED_API_SCOPES` (`libs/common/src/api-key.ts`) — API key vẫn dùng `read:events`/`read:unverified` ở đường `/v1/p`, không đổi. Cập nhật `isScope`/test `roles` liên quan (dev `grep -rn "ALL_SCOPES" apps libs`) và web `apps/web/src/lib/hub/` nếu có bảng scope (dev xác minh `effective-role.ts`).
2. **Sửa comment sai trong `libs/common/src/auth/roles.ts`:** comment của `'read:project'` hiện ghi "xem event, delivery, source, endpoint, số liệu (không lộ secret)" — **sai về nội dung** (route `read:project` trả `data`/`body`). Admin nhắc "dòng 10"; trong worktree này comment đó nằm ở **dòng 7** (số dòng lệch — xác minh lại). Đổi: `read:project` = "xem số liệu và siêu dữ liệu (tên, trạng thái, đếm), KHÔNG gồm nội dung sự kiện"; thêm `read:payload` = "nội dung sự kiện/lượt giao". Giữ comment `traffic:read` (dòng 16).
3. **Bó `OPERATOR_VIEW_SCOPES`** ở `roles.ts`: **đề xuất** `read:project`, `storage:read`, `traffic:read` (số liệu/siêu dữ liệu) — **loại** `read:payload`, `read:events`, `publish:events`, `manage:*`, `replay:deliveries`, `storage:write`, `read:unverified`. `traffic:read` trả IP nguồn (siêu dữ liệu nhạy cảm; S6 đã cấm IP trong bằng chứng) — **Admin duyệt** có giữ không. (`ALL_SCOPES` hiện 13 scope + `read:payload` = 14.)
4. **`resolveProjectScope`** (`apps/hub-api/src/modules/console/project-scope.guard.ts`, dòng 38 `scopes: [...ROLE_SCOPES[role ?? 'owner']]`): khi `!role` (viaOperator) dùng `OPERATOR_VIEW_SCOPES` thay `ROLE_SCOPES.owner`. Thành viên thật là operator vẫn dùng role thật.
5. **Phân loại MỌI route console `@RequireScope('read:project')`** (đã `grep -rn "RequireScope('read:project')" apps/hub-api/src`; bảng đầy đủ + quyết định ở **spec §10.1**, dev đính bảng cuối cùng vào PR): 
   - **Chuyển sang `read:payload`:** `GET events` (`api.controller.ts:636`, `findEvents` kèm `deliveries` có `data`), `GET events/:id` (`:654`, trả event + `rawEvent.body`), `GET sources/:id/inspect` (`:240`; tên header/trường + `subscribeUrl` SNS — `source-inspect.ts`), `GET flow/events/:id` (`flow.controller.ts`, `getEventFlow` trả `raw.body`/`event.data` — `flow.service.ts` ~275/292).
   - **Chuyển sang `read:payload` tạm thời, hạ lại nếu xác minh được an toàn:** `GET flow/executions`, `GET deliveries`, `GET dlq` (`listDeliveryPage`, chưa đọc có `lastError` chứa phản hồi của đích không).
   - **Giữ `read:project`:** overview, stats/timeseries, sources/destinations/subscriptions (đã qua `consoleSource`/`publicEndpoint` bỏ secret), badges, audit-logs(+facets), `endpoints/:id`, `raw-events/orphans`, catalog, members, keys, unverified-sources, insights, `flow/topology` — kèm điều kiện "dev xác minh DTO không chứa nội dung" ghi trong bảng spec.
   - Route ghi (`manage:*`, `replay:deliveries`, `storage:write`) đã đòi scope riêng nên tự bị chặn khi bỏ khỏi bó — không đổi, nhưng test xác nhận.
6. **Test phân loại (đóng vòng, VF):** một test duyệt metadata `@RequireScope` của mọi controller `/api/v1/**`: mỗi route `read:project` phải nằm trong danh sách cho phép (spec §10.1); route trả nội dung mà dùng `read:project` ⇒ đỏ. Thêm route mới ngoài danh sách buộc người viết phân loại.
7. **Socket/realtime:** `RealtimeGateway` (`apps/hub-api/src/modules/realtime/realtime.gateway.ts` dòng 298–300) cho **mọi** socket join `tenantRoom` (nhận `events`, `trace.ingested`…) và operator join thêm `opsRoom`. `SocketTicketService.issue` (`socket-ticket.service.ts`) dùng cùng `resolveProjectScope` và chỉ kiểm `read:project`. Với `viaOperator`: **không** join `tenantRoom` (chỉ `opsRoom` cho thông báo cảnh báo), hoặc `issue` đòi `read:payload` để được vé vào room mang payload. **Dev phải đọc từng `emit` (`gateway.ts` dòng 157–201) để biết loại gói nào có nội dung** (chưa đọc) rồi chọn; tiêu chí xong (dưới) có test cho việc này.
8. **Chỗ khác coi operator = owner (đọc được ở `members.service.ts`):** `inviterStillAllowed` dòng 134 (`if (inviter?.isOperator) return true`) và `isOwner` dòng 205 ("Operator không là thành viên = owner") — admin **mời/đổi role thành viên** mà không qua scope `manage:members`, tức tự thêm mình làm `developer`/`owner` thật và vượt S2b. **Sửa `isOwner`/`inviterStillAllowed` để `viaOperator` không còn là owner** (admin muốn thao tác thành viên phải làm thành viên thật qua owner mời), HOẶC ghi rõ trong ADR 0286 là rủi ro còn lại và Admin chấp nhận (§14 #14b). Dev xác minh phạm vi (`grep -rn "isOperator" apps/hub-api/src/modules`).
9. **Sửa test đang dựa "operator = owner":** `apps/hub-api/test/auth-scope.spec.ts`; `verify/scenarios/auth-e2e.ts` **[AU:TA15]** (dòng 367–377 — nếu S1 chưa đổi bước `op.get('/api/v1/events?…')` thì đổi sang route số liệu ở đây, vì sau S2b route đó là 403); `alerts-api.spec.ts`, `storage-*` (dev `grep`); `apps/web/src/lib/hub/effective-role.ts` + `effective-role.spec.ts`.
10. **Web:** `effective-role.ts` (đã xác nhận trả `"owner"` cho operator không là thành viên) phải khớp server — trả bó scope hạn chế (không có `read:payload`) để không hiện nút/tab sẽ 403. Khi admin ở project người khác: ẩn tab dữ liệu nội dung (Events chi tiết, Deliveries, DLQ, Lắng nghe, Flow) hoặc hiện "Admin không xem được nội dung" (chuỗi i18n không chứa chữ "operator"). Dev xác minh trang web nào gọi các route đã chuyển sang `read:payload`.
11. Docs: `docs/ARCHITECTURE.md` (chỗ mô tả `viaOperator`/ADR-056 — dev xác minh vị trí), `docs/ERRORS.md` nếu có mục `missing_scope` liệt kê scope, ADR **0286**: trước = owner, sau = chỉ siêu dữ liệu; lý do tách `read:payload`; hệ quả với khả năng hỗ trợ (phải nhờ owner mời làm thành viên); sửa ADR-056 / "operator = owner"; ADR-275 chỉ nói tên.

## Phạm vi KHÔNG LÀM
- Không thêm đường "đăng nhập thay"/impersonate. Không thêm nút "vào console của project X" ở khu admin.
- Không đổi quyền của thành viên thật (viewer/developer/owner giữ nguyên **mọi** route, kể cả `read:payload` mới). Không đổi API key scope.
- Không xử lý quyền admin ở **khu admin mới** (đã chỉ trả số đếm + siêu dữ liệu từ S1/S2).
- Không đổi `operator.access`/`project.view`/`actor='hub'` (S1).

## Chỗ code chạm
**Đã xác nhận bằng đọc:** `libs/common/src/auth/roles.ts` (ALL_SCOPES, VIEWER/DEVELOPER/OWNER, comment `read:project` dòng 7); `libs/common/src/api-key.ts` (`API_SCOPES`); `apps/hub-api/src/modules/console/project-scope.guard.ts` (dòng 28–38 `viaOperator`); `apps/hub-api/src/modules/auth/socket-ticket.service.ts`; `apps/hub-api/src/modules/realtime/realtime.gateway.ts` (dòng 298–300 join room); `apps/hub-api/src/modules/api/api.controller.ts` (route `read:project`: dòng 149, 174, 185, 240, 274, 401, 636, 654, 674, 681, 692, 974, 981, 1009); `console/endpoints.controller.ts` (108, 115); `console/members.controller.ts`; `console/projects.controller.ts` (209, 291); `flow/flow.controller.ts` (lớp); `insights/insights.controller.ts`; `service-api/source-inspect.ts`; `auth/members.service.ts` (134, 205); `apps/web/src/lib/hub/effective-role.ts` + spec; `traffic.controller.ts` dòng 11 nhắc `viaOperator` = owner.
**Dev phải xác minh:** `listDeliveryPage` (`lastError`/body), `flow.service` DTO đầy đủ, `GET keys` không trả giá trị, nội dung từng `emit` realtime, trang web nào gọi route đã chuyển, test dùng operator-as-owner (`auth-scope.spec.ts`, `alerts-api.spec.ts`, `storage-*`).

## Tiêu chí xong (kiểm được)
- **Tiêu chí chính (không mơ hồ):** admin (không là thành viên project X) gọi **`GET /api/v1/events/:id?projectId=X` ⇒ `403 missing_scope` với `required: 'read:payload'`**; cùng 403 cho `GET /api/v1/events`, `GET /api/v1/sources/:id/inspect`, `GET /api/v1/flow/events/:id`. Gọi route số liệu (`overview`, `stats/timeseries`, `storage`, `traffic`, `audit-logs`) ⇒ 200.
- Test đơn vị `resolveProjectScope`: operator không là thành viên → scopes **không** chứa `read:payload`/`read:events`/`manage:*`/`replay:deliveries`/`storage:write`/`read:unverified`; operator là thành viên thật → role thật; người không phải operator không đổi; viewer/developer/owner đều CÓ `read:payload`.
- Test DB/HTTP (`*-db.spec.ts`): thành viên thật (viewer, developer, owner) gọi mọi route như cũ ⇒ 200 (hồi quy toàn bộ bộ test console, không test đỏ ngoài những cái cập nhật có chủ đích).
- Test phân loại (mục 6) xanh; thử RED: thêm route mới `@RequireScope('read:project')` trả `body` ⇒ test đỏ.
- Socket: ticket cho admin `viaOperator` KHÔNG vào được room mang `events`/payload (test: admin join ⇒ không nhận `events` publish của project; owner thật vẫn nhận).
- `members.service`: admin không là thành viên không còn mời/đổi role được (hoặc ghi rủi ro trong ADR 0286 nếu Admin chấp nhận).
- `effective-role.spec.ts` khớp server (cùng bảng scope).
- `npm run verify:unit`, `verify:db`, `verify:gates`, `biome lint`, `tsc` xanh; `redis-budget.spec.ts` không đổi.
- Chụp console của project người khác ở góc nhìn admin: không có dữ liệu nội dung, có thông báo giải thích.

## Bất biến BB
- **BB-5:** vẫn đi qua `TenantScopedRepository`/`ProjectScopeGuard`; thay đổi chỉ thu hẹp quyền, không thêm đường query.
- **BB-1/2/3/4:** không liên quan. Không đụng ingest/Redis.
- Riêng tư (spec §1.1-4): đây là story khiến cam kết đó thật; thiếu nó thì không được tuyên bố ra ngoài (§14 #14).

## ADR
**0286** (đã có trong spec §13; số đề xuất — kiểm số trên master): hạ quyền `viaOperator` + scope `read:payload`. Vấn đề (admin đọc được payload; `read:events` không phải cửa), chọn (bó siêu dữ liệu + tách `read:payload`), đánh đổi (admin hỗ trợ khó hơn, phải nhờ owner mời làm thành viên). Nêu rõ nó **sửa ADR-056 / hành vi "operator = owner"** (đọc `docs/adr` để dẫn đúng số — dev xác minh) và ADR-275 chỉ nói tên.

## Rollback
Revert PR hoặc (nếu dev thêm) cờ env `OPERATOR_VIEW_ONLY=0` trả lại hành vi cũ — cờ là **đề xuất**, không có trong spec. Rollback không mất dữ liệu; `read:payload` thêm vào role người vô hại.

## Câu hỏi §14 liên quan
- **#14** (chính): Admin đã chốt "LÀM". Còn cần Admin duyệt: bảng route cuối (bước 5), giữ `traffic:read` hay không, và **chặn admin tự mời mình làm thành viên** (bước 8).
- Hỏi thêm: admin có cần xem **trạng thái/mã HTTP delivery (không body)** để hỗ trợ không? (nếu có, `listDeliveryPage` có thể hạ về `read:project` sau khi xác minh không chứa phản hồi đích.)

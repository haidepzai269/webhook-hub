# Nối agent vào hub qua MCP

Agent (Claude Code hoặc MCP client bất kỳ) dùng URL của hub và một token cá nhân để tìm ra vì sao webhook không tới đích rồi gửi lại, dựng đường đi mới, gửi sự kiện thử và dọn cấu hình. Không cài thêm gói nào.

## 1. Tạo token

Console → menu tài khoản → **Token cá nhân** (`/tokens`) → tạo token.

| Mức | Agent làm được |
|---|---|
| Chỉ đọc | 10 công cụ đọc |
| Toàn quyền | thêm 12 công cụ ghi: `replay_delivery`, `send_test_event`, 5 công cụ dựng đường đi, 5 công cụ xoá / lưu trữ |

Token không bao giờ vượt vai trò của bạn trong project: `viewer` không ghi được vào project dù token toàn quyền. Token chỉ hiện **một lần**. Đổi hoặc đặt lại mật khẩu thu hồi mọi token; được cấp quyền admin cũng vậy (đăng nhập lại rồi tạo token mới). Token của admin không có quyền admin: không vào khu `/admin`, không thấy project mình không là thành viên.

## 2. Nối Claude Code

Trang `/tokens` hiện sẵn lệnh này kèm token:

```bash
claude mcp add --transport http webhook-hub http://localhost:4000/mcp --header "Authorization: Bearer whp_…"
claude mcp list    # webhook-hub: … ✔ Connected
```

Lệnh `add` lưu ở phạm vi `local`: chỉ phiên `claude` chạy **từ đúng thư mục đã gõ lệnh** mới thấy server.

Bản deploy: thay URL bằng URL công khai của hub-api (`https://…/mcp`). Gỡ: `claude mcp remove webhook-hub`.

MCP client khác: Streamable HTTP, không session, header `Authorization`. Request có header `Origin` (trình duyệt) chỉ được nhận nếu origin đó nằm trong `WEB_PUBLIC_URL` hoặc `CORS_ORIGINS` của hub-api, không thì 403.

## 3. Công cụ

| Công cụ | Dùng khi |
|---|---|
| `list_projects` | bắt đầu: lấy `projectId` |
| `get_overview` | số tổng của một project |
| `list_dlq` | những lần giao đã bỏ cuộc |
| `list_deliveries` | mọi lần giao, lọc theo trạng thái, đích, mã HTTP |
| `list_events`, `get_event` | sự kiện và mọi lần thử: mã HTTP, phản hồi của đích |
| `list_sources`, `inspect_source` | không thấy sự kiện nào: hub đã nhận và từ chối gì |
| `list_destinations`, `list_subscriptions` | sự kiện đi đâu, đích và đăng ký có đang bật |
| `replay_delivery` | đích đã sửa: gửi lại một lần giao `DEAD` (giống nút Replay, ghi audit kèm token) |
| `send_test_event` | gửi một sự kiện thử (`type`, `data`) để kiểm đường đi; cùng đường với `POST /v1/p/:project/events` |

`send_test_event` phát từ nguồn `api` tên "MCP test events" (tạo ở lần gọi đầu, tính vào trần source): đăng ký lọc theo nguồn khác sẽ không nhận. Không cho `idempotencyKey` thì gửi lại cùng nội dung trả `duplicate: true`.

Chỉ replay được bản `DEAD` mới nhất: gọi lần hai trả `conflict`, không gửi trùng. Lỗi có dạng `{error, message, fix}` như [ERRORS.md](ERRORS.md).

### Dựng đường đi (token toàn quyền)

| Công cụ | Làm gì |
|---|---|
| `create_project` | project mới, bạn là owner |
| `create_source` | nơi provider gửi vào (`github`, `sepay`, `stripe`, `generic`; PayOS nối ở console) |
| `create_endpoint` | đích webhook **kèm subscription**; hub gọi challenge, trả `signingSecret` **một lần** |
| `create_subscription` | thêm kiểu sự kiện cho một đích đã có |
| `set_subscription_active` | bật hoặc tắt một subscription, không sửa gì khác |

Quyền, trần (số project, số source) và audit giống console. `signingSecret` trả cho agent nằm trong lịch sử hội thoại của client; lỡ lộ thì xoay ở console. Đích phải trả lại `challenge` thì mới nhận sự kiện.

### Xoá và lưu trữ (token toàn quyền)

| Công cụ | Làm gì |
|---|---|
| `delete_subscription`, `delete_destination` | xoá hẳn cấu hình chưa từng dùng (còn lịch sử giao / còn subscription thì trả `conflict`) |
| `archive_source`, `archive_destination`, `archive_subscription` | gỡ khỏi luồng, giữ lịch sử. **Không hoàn tác** |

Công cụ xoá / lưu trữ mang annotation `destructiveHint`; lưu trữ source còn xoá khoá provider đã lưu, và cần gỡ URL webhook ở phía provider bằng tay.

Nội dung sự kiện và phản hồi của đích do bên thứ ba gửi. Với token toàn quyền, hãy để Claude Code hỏi trước khi chạy công cụ ghi, nhất là `delete_*` và `archive_*`.

## 4. Thử trên máy (đích trả lỗi)

1. Ở gốc repo: tạo `.env` nếu chưa có (`cp .env.example .env`), rồi `docker compose up -d --build`. Console: <http://localhost:3000>.
   - `.env` vừa chép từ mẫu: đăng nhập `admin@hub.local` / `changeme123` (chỉ dùng ở local).
   - `.env` có sẵn: đăng nhập bằng `OPERATOR_EMAIL` trong file đó và mật khẩu ứng với `OPERATOR_PASSWORD_HASH`. Mỗi lần `hub-api` khởi động, seed tạo tài khoản cho email này nếu chưa có; tài khoản đã có thì **giữ mật khẩu cũ**, đổi hash trong `.env` không đổi được.
2. Chạy đích thử ở một terminal riêng: `STATUS=400 node examples/mcp-demo/destination.js` (PowerShell: `$env:STATUS=400; node examples/mcp-demo/destination.js`).
3. Console, mở <http://localhost:3000/projects> và bấm vào một dự án. Slug của dự án ghi trên thẻ dự án ở trang này (không nằm trên URL).
   - **Đích → Tạo đích webhook**: Tên tuỳ ý, URL `http://host.docker.internal:4555/hook`. Bỏ tick `payment.*` (form tick sẵn), gõ `order.paid` vào ô kiểu tự đặt.
   - **Khoá API → Tạo khoá API**: tick thêm `publish:events` (mặc định không tick). Khoá chỉ hiện một lần.
4. Bắn một sự kiện (thay `<slug>` và khoá).

   PowerShell:

   ```powershell
   Invoke-RestMethod -Method Post -Uri http://localhost:4000/v1/p/<slug>/events `
     -Headers @{ Authorization = "Bearer hk_test_…" } -ContentType 'application/json' `
     -Body '{"type":"order.paid","idempotencyKey":"demo-1","data":{"orderId":"A1"}}'
   ```

   bash:

   ```bash
   curl -X POST http://localhost:4000/v1/p/<slug>/events \
     -H "Authorization: Bearer hk_test_…" -H "Content-Type: application/json" \
     -d '{"type":"order.paid","idempotencyKey":"demo-1","data":{"orderId":"A1"}}'
   ```

   Gửi lại cùng `idempotencyKey` thì hub coi là trùng: muốn có sự kiện mới, đổi `demo-1`.
5. Tạo token **chỉ đọc**, nối Claude Code (mục 2), chạy `claude` từ cùng thư mục, hỏi: *"Vì sao đơn A1 không được báo đã thanh toán ở project <slug>?"*
6. Sửa đích: mở <http://localhost:4555/fix>. Tạo token **toàn quyền**, `claude mcp remove webhook-hub` rồi thêm lại bằng token mới, bảo agent gửi lại.

Dùng `STATUS=400` để có lần giao `DEAD` ngay. Với `503`, hub thử lại 6 lần qua các tầng 10 giây, 1 phút, 5 phút, 30 phút, 2 giờ nên chỉ `DEAD` sau khoảng 2 giờ 36 phút; trong lúc đó agent vẫn đọc được các lần thử bằng `list_deliveries` (trạng thái `RETRYING`).

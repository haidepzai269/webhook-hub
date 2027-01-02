---
id: SPEC-mcp-agent
companions:
  - mcp-tools.md
sources:
  - ../../../docs/superpowers/specs/2026-12-27-mcp-agent-design.md
---

> **Hợp đồng chuẩn.** SPEC này cùng các file trong `companions:` là toàn bộ những gì cần xây và kiểm. File trong `sources:` chỉ để truy vết.

# MCP server cho agent trên Webhook Hub

## Why

Cơ hội kèm hạn chót. Developer dùng hub muốn giao cho agent việc nối webhook và gỡ lỗi giao hàng, giống cách họ dùng MCP của Render. Hiện hub không có MCP; API key chỉ theo từng project, không có hạn, và không xem được lỗi giao hay replay. Đồ án bảo vệ ngày 2026-12-31.

## Capabilities

- **CAP-1**
  - **intent:** Người dùng tạo, xem và thu hồi token cá nhân trong console, hạn 30 ngày, 90 ngày hoặc vĩnh viễn.
  - **success:** Token đầy đủ chỉ hiện một lần lúc tạo; token hết hạn hoặc đã thu hồi nhận 401 ở mọi lời gọi.
- **CAP-2**
  - **intent:** Khi tạo token, người dùng chọn **chỉ đọc** hoặc **toàn quyền**; token không bao giờ vượt vai trò của họ trong từng project.
  - **success:** Token chỉ đọc bị từ chối ở mọi công cụ ghi; token toàn quyền của một `viewer` cũng không ghi được; project mà người đó không là thành viên trả "không tồn tại".
- **CAP-3**
  - **intent:** Agent nối vào hub bằng URL và token, không cài thêm gói nào.
  - **success:** `claude mcp add --transport http` với URL của hub và header `Authorization` liệt kê được công cụ và gọi được `list_projects`.
- **CAP-4**
  - **intent:** Agent tìm ra vì sao một sự kiện không tới đích.
  - **success:** Với một lần giao bị đích trả 503, chỉ bằng công cụ MCP agent chỉ ra đúng sự kiện, đích, mã trạng thái và các lần thử.
- **CAP-5**
  - **intent:** Agent gửi lại một lần giao lỗi.
  - **success:** Sau khi đích được sửa, replay qua MCP tạo lần giao mới thành công, như nút Replay ở console.
- **CAP-6**
  - **intent:** Agent tự dựng đường đi của webhook: project, source, endpoint, subscription, và bật hoặc tắt subscription; nhận secret ký mà hub sinh.
  - **success:** Từ tài khoản chưa có project đó, agent dựng xong và một webhook gửi vào source tới được đích, không thao tác tay trong console; secret ký được trả về một lần lúc tạo.
- **CAP-8**
  - **intent:** Agent gửi một sự kiện thử để kiểm đường đi vừa dựng.
  - **success:** Sự kiện gửi qua MCP đi cùng đường với `POST /v1/p/:project/events` và tới đích đã đăng ký.
- **CAP-9**
  - **intent:** Agent xoá hoặc lưu trữ source, đích và subscription như người làm ở console.
  - **success:** Mục đã xoá hoặc lưu trữ biến khỏi danh sách; subscription còn lịch sử giao bị từ chối xoá như ở console.
- **CAP-7**
  - **intent:** Chủ project biết thao tác nào do agent làm.
  - **success:** Mỗi thao tác ghi qua token có dòng audit ghi người dùng và token đã dùng.

## Constraints

- Công cụ MCP đi qua cùng luật phân quyền với console (`resolveProjectScope`, `ROLE_SCOPES`), không có bộ luật thứ hai; mọi truy vấn theo tenant đi qua `TenantScopedRepository` (BB-5).
- Các trần và kiểm tra của console áp dụng y nguyên, gồm trần số project và yêu cầu xác minh email.
- Đổi hoặc đặt lại mật khẩu thu hồi mọi token của người đó; đăng xuất mọi nơi không thu hồi. Được thăng cấp admin cũng thu hồi mọi token (ADR-308).
- Hub chỉ lưu bản băm của token; token không xuất hiện trong log hay audit.
- Secret ký chỉ trả cho token toàn quyền, không vào log hay audit.
- Không thêm lệnh Redis nào.
- Giao hai đợt: đợt 1 là CAP-1..5 và CAP-7, đợt 2 là CAP-6, CAP-8, CAP-9.

## Non-goals

- Token không tạo token hay API key, không đổi mật khẩu, không quản lý thành viên, không dùng quyền operator.
- Không xoá project; không thao tác xoá nào console không có.
- Không nối provider cần khoá bí mật (PayOS) qua MCP.
- Không OAuth cho MCP, không gói npm chạy stdio.
- Agent không phải bên nhận webhook (không có công cụ chờ sự kiện).

## Success signal

- Trong buổi demo, một agent chỉ có URL và token chỉ đọc nói đúng vì sao một đơn không được báo đã thanh toán; đổi sang token toàn quyền thì agent replay và đơn chuyển PAID.

## Assumptions

- MCP dùng Streamable HTTP, đặt trong `hub-api` tại `/mcp`.

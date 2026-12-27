# Danh mục công cụ MCP

Mỗi công cụ tương ứng một thao tác console sẵn có, giữ nguyên scope yêu cầu. Mọi công cụ theo project nhận `projectId`.

| Công cụ | CAP | Ghi? | Route console tương ứng (`/api/v1`) | Scope |
|---|---|---|---|---|
| `list_projects` | 3 | không | `GET projects` | đã đăng nhập |
| `get_overview` | 4 | không | `GET overview` | `read:project` |
| `list_events`, `get_event` | 4 | không | `GET events`, `events/:id` | `read:project` |
| `list_deliveries`, `list_dlq` | 4 | không | `GET deliveries`, `dlq` | `read:project` |
| `list_sources`, `inspect_source` | 4 | không | `GET sources`, `sources/:id/inspect` | `read:project` |
| `list_destinations`, `list_subscriptions` | 4 | không | `GET destinations`, `subscriptions` | `read:project` |
| `replay_delivery` | 5 | có | `POST deliveries/:id/replay` | `replay:deliveries` |
| `create_project` | 6 | có | `POST projects` | đã đăng nhập |
| `create_source` | 6 | có | `POST sources` | `manage:sources` |
| `create_endpoint` | 6 | có | `POST endpoints` | `manage:endpoints` |
| `create_subscription`, `set_subscription_active` | 6 | có | `POST subscriptions`, `PATCH subscriptions/:id` | `manage:endpoints` |
| `send_test_event` | 8 | có | chưa có ở console; cùng đường `POST /v1/p/:project/events` | `publish:events` |
| `delete_subscription`, `delete_destination` | 9 | có | `DELETE subscriptions/:id`, `destinations/:id` | `manage:endpoints` |
| `archive_source` | 9 | có, không hoàn tác | `POST sources/:id/archive` | `manage:sources` |
| `archive_destination`, `archive_subscription` | 9 | có, không hoàn tác | `POST destinations/:id/archive`, `subscriptions/:id/archive` | `manage:endpoints` |

Token chỉ đọc chỉ gọi được dòng có "Ghi? = không".

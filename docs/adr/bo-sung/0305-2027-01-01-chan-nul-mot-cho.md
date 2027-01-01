# ADR-305 (bổ sung) — chặn ký tự NUL một chỗ cho mọi công cụ MCP (2027-01-01)

**Vấn đề:** Gộp story 6–8 có ba cách chặn NUL (`noNul` ở công cụ setup, `hasNul` ở `send_test_event`, công cụ đọc/xoá dựa vào handler); `noNul` dò chuỗi JSON nên chặn nhầm cả chữ `\u0000` viết ra.

**Chọn:** Một phép kiểm đệ quy (giá trị và tên khoá) trong `register` của `mcp-tools.ts`, sau kiểm mức token, trước handler: 400 `bad_request` kèm `field`. Bỏ hai bản riêng.

**Đánh đổi:** Id có NUL ở công cụ trả `bad_request`, route console cùng id có thể trả `not_found`.

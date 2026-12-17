---
id: common-flow
name: libs/common/src/flow
paths:
  - "libs/common/src/flow/**"
---
Phần dựng đồ thị luồng sự kiện (stages/health/topology cho dashboard). Soi: tính đúng/ thứ tự các stage khớp docs/ARCHITECTURE.md; không rò dữ liệu giữa tenant/project; không hardcode tên provider; hàm thuần phải xác định (cùng đầu vào cùng đầu ra) và có test.

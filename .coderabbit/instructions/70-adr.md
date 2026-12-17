---
id: adr
name: ADR
paths:
  - "docs/adr/**"
---
Mỗi ADR một file `docs/adr/NNNN-<slug>.md` theo khuôn 3 dòng: vấn đề / chọn / đánh đổi. Kiểm: số NNNN không trùng giữa các ADR chính `docs/adr/NNNN-<slug>.md` (KHÔNG tính `docs/adr/bo-sung/*`: file bổ sung dùng lại số của ADR được bổ sung, nên chỉ kiểm số tham chiếu của nó trỏ tới một ADR có thật), bổ sung cho ADR cũ nằm ở `docs/adr/bo-sung/NNNN-YYYY-MM-DD-<slug>.md`, nội dung không mâu thuẫn docs/ARCHITECTURE.md. PR có sửa `docs/adr/README.md` (đã đóng băng) là lỗi.

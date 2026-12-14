# Dự án Bạn Đồng Hành — Runbook làm việc

> File gốc từ brief của người dùng, được dùng để lập kế hoạch. Nội dung trạng thái
>(đã làm chưa) được cập nhật khi nhóm triển khai.

## Cấu trúc thư mục

```
ban-dong-hanh/
├── api/
│   ├── index.py            # Endpoint /api/chat (Vercel serverless + dev_server tái dùng)
│   ├── graph.py            # LangGraph: safety_check → classify → counsel/mindmap → format
│   ├── prompts.py          # System prompt + prompt tình huống + sơ đồ dự phòng đã kiểm duyệt
│   └── safety.py           # Từ khoá nguy cơ (có dấu/không dấu) + thông điệp khẩn cấp cố định
├── public/
│   ├── index.html
│   ├── css/style.css
│   └── js/{app,chat,storage,mindmap}.js
├── tests/
│   ├── test_safety.py
│   ├── test_api.py
│   ├── test_frontend_contract.py
│   └── mock_deepseek_server.py
├── requirements.txt
├── vercel.json
├── .env.example
├── .gitignore
├── README.md
└── read-bao-luc-hoc-duong.md
```

## Trạng thái 4 giai đoạn

### 🧱 Giai đoạn 1 — Backend ✅
- Cấu trúc thư mục, requirements.txt, .gitignore, .env.example.
- safety.py: từ khoá tiếng Việt có dấu/không dấu (đe dọa, bị đánh, tống tiền, xâm hại, tự làm hại, cần giúp, nguy hiểm) + thông điệp khẩn cấp soạn sẵn với 111/113/115.
- prompts.py: system prompt theo mục 2.3 + prompt riêng cho từng tình huống.
- graph.py với các node: safety_check, classify, counsel, mindmap, emergency, format + nhánh khẩn cấp ưu tiên.
- Test local ~15 câu mẫu (kiểm tra được trong tests/test_safety.py, test_api.py).

### 🔌 Giai đoạn 2 — API Connect ✅
- Kết nối DeepSeek qua biến môi trường (DEEPSEEK_API_KEY/BASE_URL/MODEL).
- Endpoint POST /api/chat: input {messages, mode} → output {reply, type, emergency, mindmap?, source?}.
- emergency: true → frontend tô đậm khung 111/113/115.
- Xử lý lỗi thân thiện; kể cả khi AI lỗi vẫn hiển thị khung 111/113/115.
- Chỉ gửi N tin gần nhất, giới hạn độ dài; không ghi nội dung tin nhắn.
- vercel.json: rewrite /api/chat → api/index, phục vụ public/.
- Test bằng curl + kiểm thử tự động.

### 🎨 Giai đoạn 3 — Frontend ✅
- index.html: header, khung khẩn cấp cố định, khu vực chat, ô nhập, quick boxes, ngăn lịch sử.
- Màn hình chào lần đầu: giới thiệu + thông báo quyền riêng tư.
- Quick boxes bấm là gửi (6 mục, gồm Cần giúp ngay).
- Nút Thoát nhanh luôn hiển thị (header + sidebar mobile).
- Lịch sử bằng localStorage, nút Xóa tất cả dễ thấy.
- Mind map SVG tự vẽ (phóng to/thu nhỏ/kéo/tải PNG).
- Hiệu ứng "đang trả lời…", thử lại khi lỗi.

### ✨ Giai đoạn 4 — Final Touch
- Font Inter display=swap chỉ tải weight cần; không thư viện nặng (mind map SVG tự vẽ).
- Kiểm thử an toàn tự động (> 30 testcase), gồm các tình huống nguy hiểm và đảm bảo không bao giờ bỏ khung 111/113/115.
- Responsive tablet/mobile/desktop; kiểm một phần bằng Playwright (headless Edge).
- Accessibility: tương phản, chữ >= 16px trong ô nhập trên mobile, mục tiêu chạm >= 44px, focus rõ.
- Trang "Giới thiệu & Lưu ý" — đã làm trong modal infoDialog.
- Deploy Vercel từ GitHub — cần khoá + biến môi trường, chưa thực hiện.
- Nhờ thầy/cô hoặc cán bộ tâm lý học đường đọc thử nội dung — chưa thực hiện.

## Ghi chú lựa chọn đơn giản/an toàn

- Mind map: không dùng markmap/Mermaid từ CDN (thêm mã lạ, phụ thuộc mạng); tự vẽ SVG. AI sinh dữ liệu JSON, có sơ đồ đã kiểm duyệt dự phòng cho chủ đề quen thuộc khi AI lỗi/không có key.
- SSE/streaming: không dùng để giữ đơn giản và đúng tinh thần "nhanh, nhẹ"; trả JSON trọn câu. Dev server và Vercel tương thích.
- CORS: không mở rộng; frontend và API cùng origin nên không cần.
- vercel.json: chỉ rewrite /api/chat và dựa vào public/ tĩnh của Vercel — tránh xung đột catch-all làm POST /api/* bị 405.
- emergency: thông điệp soạn sẵn, không phụ thuộc AI; kiểm chứng bằng test.

> Khi ra mắt, kiểm tra lại các số 111/113/115 hiện hành và nhờ người có thẩm quyền rà soát nội dung tư vấn.

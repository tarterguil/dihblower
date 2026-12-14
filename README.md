# Bạn Đồng Hành

Chatbot AI lắng nghe, tư vấn và hướng dẫn học sinh khi gặp bạo lực học đường. Điện thoại là thiết bị chính → giao diện mobile-first, tông xanh – trắng dịu mắt, luôn có khung hỗ trợ **111 · 113 · 115**.

> ⚠️ Đây là bước đầu hỗ trợ. Nó **không thay thế** thầy cô, gia đình, cán bộ tâm lý học đường hay cơ quan chức năng. Khuyến nghị nhờ một thầy/cô hoặc cán bộ tâm lý học đường đọc thử nội dung tư vấn trước khi cho học sinh dùng thật.

## Tính năng

- Tư vấn theo tình huống: bị bắt nạt, chứng kiến bạn bị bắt nạt, nói xấu trên mạng, bị xa lánh, muốn sửa sai, muốn trả thù, và "nên nói với ai".
- Quick boxes bấm là gửi, kể cả nút **🆘 Cần giúp ngay**.
- **Mind map** tự vẽ bằng SVG (không thư viện ngoài): phóng to, thu nhỏ, kéo, tải ảnh PNG.
- Lưu cuộc trò chuyện trong `localStorage`, xóa từng cuộc hoặc **Xóa tất cả**.
- **Thoát nhanh** và **khung 111/113/115** luôn nhìn thấy.
- Lớp an toàn làm hai lớp: từ khoá + AI phân loại. Nhánh khẩn cấp dùng thông điệp **soạn sẵn, cố định**, không phụ thuộc vào AI.

## Chạy local

Yêu cầu Python 3.11+.

```bash
python -m venv .venv
# Windows:  .venv\Scripts\activate
# macOS/Linux:  source .venv/bin/activate
pip install -r requirements.txt
python -m unittest discover -s tests -v

cp .env.example .env      # điền DEEPSEEK_API_KEY
python dev_server.py      # mở http://localhost:4173
```

Có thể thử bằng mock server AI (không cần key):

```bash
python tests/mock_deepseek_server.py --port 8765
# sau đó, trong thiết bị đầu cuối khác (không điền key thật):
set DEEPSEEK_BASE_URL=http://127.0.0.1:8765
set DEEPSEEK_MODEL=deepseek-chat
python dev_server.py
```

## Triển khai Vercel

Cấu trúc dùng cho Vercel:

```
ban-dong-hanh/
├── api/index.py        # serverless function  POST /api/chat  (BaseHTTPRequestHandler)
├── api/graph.py        # LangGraph
├── api/safety.py       # phát hiện nguy cơ + thông điệp khẩn cấp cố định
├── api/prompts.py      # system prompt + prompt tình huống + sơ đồ dự phòng
├── public/             # tài nguyên tĩnh, Vercel phục vụ từ CDN
├── dev_server.py       # chỉ dùng khi phát triển local
├── tests/              # kiểm thử + mock server
├── vercel.json
├── requirements.txt
└── .env.example        # chỉ tên biến, không có key thật
```

1. Đẩy lên GitHub.
2. Trên [vercel.com](https://vercel.com): **Import Project** → chọn repo.
3. Vercel nhận diện Python; `python3` runtime, frame `python3-no-framework`-style build được dẫn bởi `vercel.json`. Thư mục gốc project mặc định là `/`.
4. Thêm biến môi trường trong **Settings → Environment Variables**:

```
DEEPSEEK_API_KEY=<khoá của bạn>
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat
```

5. **Deploy** và thử bản production.

Nguồn: [Tài liệu Python runtime của Vercel](https://vercel.com/docs/functions/runtimes/python), [Phục vụ frontend + static bằng FastAPI/public trên Vercel](https://vercel.com/docs/frameworks/backend/fastapi.md). Nếu dùng `vercel.json` có rewrite catch-all `/(.*) → /index.html`, phải đặt sau quy tắc `/api/*` để POST `/api/chat` không bị 405; trong cấu hình dự án này `public/` được phục vụ trực tiếp và chỉ có rewrite `/api/chat` sang `api/index`, nên không xung đột.

> ⚠️ Vercel cần có gói Python runtime. Gói miễn phí (Hobby) đã hỗ trợ.

## API

`POST /api/chat`

```json
{ "messages": [{"role": "user", "content": "..."}, {"role": "assistant", "content": "..."}], "mode": "auto" }
```

`mode`: `auto` (tư vấn) hoặc `mindmap` (sinh sơ đồ tư duy).

Trả về:

```json
{
  "reply": "...",
  "type": "counsel" | "emergency" | "mindmap" | "out_of_scope" | "error",
  "emergency": true | false,
  "mindmap": { "title": "...", "branches": [...] },   // chỉ khi type = "mindmap"
  "source": "ai" | "curated"                            // chỉ khi type = "mindmap"
}
```

Chỉ gửi N tin gần nhất (tối đa 10) và giới hạn độ dài để tiết kiệm token. Không lưu lịch sử trên server, không ghi nội dung tin nhắn vào log (kể cả `print`/`console.log`).

## An toàn & quyền riêng tư

- Nhận diện từ khoá tiếng Việt (có dấu và không dấu): đe dọa, bị đánh, tống tiền, xâm hại, ý định tự làm hại, đang gặp nguy hiểm.
- AI phân loại nguy cơ là tầng thứ hai. Khi có nguy cơ, **luôn** trả về thông điệp khẩn cấp cố định với 111/113/115 — kể cả khi AI lỗi hoặc chưa cấu hình key.
- Không khuyên trả thù/đánh lại; không chẩn đoán bệnh hay kê đơn; không đưa chi tiết gây hại; không hứa giữ bí mật tuyệt đối; không đổ lỗi cho học sinh.
- Không hỏi tên thật, trường, lớp, địa chỉ, số điện thoại. Luôn câu nhắc: *"Bạn không phải một mình. Hãy nói với một người lớn mà bạn tin."*

### Kiểm thử an toàn

```bash
python -m unittest discover -s tests -v
```

Kiểm thử đảm bảo:
- Không bao giờ bỏ khung 111/113/115 trong mọi tin nhắn nguy hiểm (kể cả khi AI lỗi).
- Nội dung trò chuyện không in vào log (`stdout`/`stderr`).
- `.env.example` không chứa khoá thật; `.env` nằm trong `.gitignore`.
- System prompt che đủ 9 quy tắc an toàn

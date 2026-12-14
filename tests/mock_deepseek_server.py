"""
Server giả lập DeepSeek cho kiểm thử local. KHÔNG dùng khi triển khai thật.

Chạy:
    python tests/mock_deepseek_server.py

Server lắng nghe các yêu cầu OpenAI-compatible tại /chat/completions và trả
câu trả lời cố định theo loại lời nhắc. Nó không ghi nội dung yêu cầu.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def _last_user_message(messages: list[dict]) -> str:
    for message in reversed(messages):
        if message.get("role") == "user":
            return str(message.get("content") or "")
    return ""


def _triage(message: str) -> str:
    text = message.lower()
    if any(word in text for word in ("giải bài toán", "bài toán", "bài tập", "thời tiết")):
        category = "out_of_scope"
    elif "nói xấu trên mạng" in text:
        category = "cyberbullying"
    elif "nên nói với ai" in text or "nói với ai" in text:
        category = "who_to_tell"
    elif "thấy" in text and "bị bắt nạt" in text:
        category = "witness"
    elif "trả thù" in text:
        category = "revenge"
    elif "xin lỗi" in text or "làm bạn buồn" in text:
        category = "regret"
    elif "xa lánh" in text or "cô lập" in text or "nói xấu" in text:
        category = "exclusion"
    elif "bắt nạt" in text:
        category = "bullied"
    else:
        category = "general"
    return json.dumps({"risk": False, "category": category}, ensure_ascii=False)


def _mindmap(message: str) -> str:
    if "giải bài toán" in message.lower():
        return json.dumps({"out_of_scope": True}, ensure_ascii=False)
    return json.dumps(
        {
            "title": "Các dạng bạo lực học đường",
            "branches": [
                {
                    "label": "Thân thể",
                    "color": "blue",
                    "children": ["Đánh, tát, xô đẩy", "Làm đau thân thể"],
                },
                {
                    "label": "Lời nói",
                    "color": "violet",
                    "children": ["Chửi mắng", "Đe dọa"],
                },
                {
                    "label": "Trên mạng",
                    "color": "teal",
                    "children": ["Tin nhắn xúc phạm", "Lan tin đồn"],
                },
            ],
        },
        ensure_ascii=False,
    )


def _counsel() -> str:
    return (
        "Mình nghe được cảm giác của bạn và điều này **không phải lỗi của bạn**.\n\n"
        "Bạn có thể thử:\n"
        "- Tìm một nơi có người lớn.\n"
        "- Không đánh lại hay trả thù.\n"
        "- Nói với thầy cô hoặc bố mẹ.\n\n"
        "Nếu cần hỗ trợ ngay, bạn có thể gọi 111 hoặc 113."
    )


class Handler(BaseHTTPRequestHandler):
    server_version = "MockDeepSeek/1.0"

    def do_POST(self) -> None:  # noqa: N802
        safe_path = self.path.split("?", 1)[0]
        if not safe_path.rstrip("/").endswith("/chat/completions"):
            self._json(404, {"error": {"message": "Not found"}})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            self._json(400, {"error": {"message": "Bad request"}})
            return

        messages = payload.get("messages", [])
        system = "\n".join(
            str(message.get("content") or "")
            for message in messages
            if message.get("role") == "system"
        )
        last_user = _last_user_message(messages)

        if "bộ phận phân loại an toàn" in system:
            content = _triage(last_user)
        elif "tạo dữ liệu cho một sơ đồ tư duy" in system.lower():
            content = _mindmap(last_user)
        else:
            content = _counsel()

        self._json(
            200,
            {
                "id": "chatcmpl-mock",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": payload.get("model", "deepseek-chat"),
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": content},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 10, "completion_tokens": 10, "total_tokens": 20},
            },
        )

    def _json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        # Không ghi nội dung tin nhắn.
        try:
            safe_path = self.path.split("?", 1)[0]
            sys.stderr.write(f"[mock-ai] {self.command} {safe_path}\n")
        except Exception:
            pass


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Mock DeepSeek đang chạy tại http://127.0.0.1:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

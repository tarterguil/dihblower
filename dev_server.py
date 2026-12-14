"""
Server local để thử website và endpoint /api/chat mà không cần Vercel CLI.

Chạy từ thư mục gốc dự án:
    python dev_server.py
rồi mở http://localhost:4173

Server này chỉ dùng khi phát triển. Trên Vercel, api/index.py là serverless
function còn public/ được phục vụ như tài nguyên tĩnh.
"""

from __future__ import annotations

import json
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT / "public"
sys.path.insert(0, str(ROOT))

from api.index import (  # noqa: E402
    MAX_BODY_BYTES,
    _error,
    handle_chat_payload,
)


class DevHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] != "/api/chat":
            self.send_error(404, "Not Found")
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except (TypeError, ValueError):
            status, payload = _error(400, "invalid_request")
            self._send_json(status, payload)
            return

        if length < 0:
            status, payload = _error(400, "invalid_request")
            self._send_json(status, payload)
            return
        if length > MAX_BODY_BYTES:
            status, payload = _error(413, "payload_too_large")
            self._send_json(status, payload)
            return

        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
            status, payload = _error(400, "invalid_request")
            self._send_json(status, payload)
            return

        status, payload = handle_chat_payload(data)
        self._send_json(status, payload)

    def do_OPTIONS(self) -> None:  # noqa: N802
        status, payload = _error(405, "method_not_allowed")
        self._send_json(status, payload)

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Không ghi query/body để tránh vô tình ghi nội dung trò chuyện.
        try:
            safe_path = self.path.split("?", 1)[0]
            sys.stderr.write(f"[dev] {self.command} {safe_path}\n")
        except Exception:
            pass


def main() -> None:
    port = int(os.environ.get("PORT", "4173"))
    server = ThreadingHTTPServer(("127.0.0.1", port), DevHandler)
    print(f"Bạn Đồng Hành đang chạy tại http://localhost:{port}")
    print("Nhấn Ctrl+C để dừng.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nĐã dừng server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

"""
Endpoint Vercel cho Bạn Đồng Hành: POST /api/chat.

Input:
    {"messages": [{"role": "user"|"assistant", "content": "..."}], "mode": "auto"|"mindmap"}
Output:
    {"reply": "...", "type": "...", "emergency": false}
    (thêm "mindmap" và "source" khi là sơ đồ tư duy)

Quy tắc bảo mật:
- Chỉ đọc khoá từ biến môi trường, không trả khoá về client.
- Không ghi/phát tán nội dung tin nhắn vào log.
- Kể cả khi lỗi AI, frontend vẫn luôn hiển thị khung 111/113/115.
"""

from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from typing import Any

try:
    from .graph import AIConfigurationError, AIUpstreamError, run_chat
except ImportError:  # Khi runtime nạp file như module độc lập
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from graph import AIConfigurationError, AIUpstreamError, run_chat  # type: ignore[no-redef]


MAX_BODY_BYTES = 64 * 1024
MAX_MESSAGES = 10
MAX_MESSAGE_CHARS = 2000
MAX_TOTAL_CHARS = 9000
ALLOWED_MODES = {"auto", "mindmap"}


_ERROR_REPLIES = {
    "not_configured": (
        "Mình chưa được kết nối với AI nên chưa thể trả lời đầy đủ. Bạn thử lại sau nhé. "
        "Nếu bạn đang gặp nguy hiểm, hãy gọi 111 hoặc 113 ngay."
    ),
    "upstream_error": (
        "Mình chưa kết nối được với AI lúc này. Bạn thử lại sau một chút nhé. "
        "Nếu bạn đang gặp nguy hiểm, hãy gọi 111 hoặc 113 ngay."
    ),
    "invalid_request": (
        "Tin nhắn chưa hợp lệ. Bạn thử gửi lại nhé. "
        "Nếu bạn đang gặp nguy hiểm, hãy gọi 111 hoặc 113 ngay."
    ),
    "message_too_long": (
        "Tin nhắn dài quá mức mình có thể xử lý. Bạn chia nhỏ tin nhắn và gửi lại nhé. "
        "Nếu bạn đang gặp nguy hiểm, hãy gọi 111 hoặc 113 ngay."
    ),
    "payload_too_large": (
        "Nội dung gửi lên quá lớn. Bạn thử gửi ngắn hơn nhé. "
        "Nếu bạn đang gặp nguy hiểm, hãy gọi 111 hoặc 113 ngay."
    ),
    "server_error": (
        "Có lỗi xảy ra khi xử lý tin nhắn. Bạn thử lại nhé. "
        "Nếu bạn đang gặp nguy hiểm, hãy gọi 111 hoặc 113 ngay."
    ),
    "method_not_allowed": "Endpoint này chỉ nhận phương thức POST.",
}


def _error(status: int, code: str) -> tuple[int, dict[str, Any]]:
    return status, {
        "reply": _ERROR_REPLIES.get(code, _ERROR_REPLIES["server_error"]),
        "type": "error",
        "emergency": False,
        "code": code,
    }


def _clean_messages(raw_messages: Any) -> tuple[list[dict[str, str]] | None, str | None]:
    if not isinstance(raw_messages, list) or not raw_messages:
        return None, "invalid_request"

    cleaned: list[dict[str, str]] = []
    for item in raw_messages:
        if not isinstance(item, dict):
            return None, "invalid_request"
        role = item.get("role")
        content = item.get("content")
        if role not in {"user", "assistant"} or not isinstance(content, str):
            return None, "invalid_request"
        text = content.strip()
        if not text:
            return None, "invalid_request"
        if len(text) > MAX_MESSAGE_CHARS:
            return None, "message_too_long"
        cleaned.append({"role": role, "content": text})

    if not cleaned or cleaned[-1]["role"] != "user":
        return None, "invalid_request"

    # Chỉ giữ các tin gần nhất trong ngân sách ký tự để tiết kiệm token.
    recent_reversed: list[dict[str, str]] = []
    total_chars = 0
    for item in reversed(cleaned):
        if len(recent_reversed) >= MAX_MESSAGES:
            break
        if total_chars + len(item["content"]) > MAX_TOTAL_CHARS and recent_reversed:
            break
        recent_reversed.append(item)
        total_chars += len(item["content"])
    recent = list(reversed(recent_reversed))

    # Không gửi lịch sử bắt đầu bằng tin của trợ lý.
    while recent and recent[0]["role"] != "user":
        recent.pop(0)
    if not recent:
        return None, "invalid_request"
    return recent, None


def handle_chat_payload(payload: Any) -> tuple[int, dict[str, Any]]:
    """
    Hàm thuần để test và tái sử dụng bởi dev_server.

    Không ném lỗi ra ngoài; mọi lỗi nội bộ được chuyển thành phản hồi thân thiện.
    """
    if not isinstance(payload, dict):
        return _error(400, "invalid_request")

    mode = payload.get("mode", "auto")
    if mode is None:
        mode = "auto"
    if mode not in ALLOWED_MODES:
        return _error(400, "invalid_request")

    messages, error_code = _clean_messages(payload.get("messages"))
    if error_code:
        return _error(400, error_code)

    try:
        result = run_chat(messages or [], mode)
    except AIConfigurationError:
        return _error(503, "not_configured")
    except AIUpstreamError:
        return _error(502, "upstream_error")
    except Exception:
        # Không in nội dung tin nhắn hay chi tiết ngoại lệ.
        return _error(500, "server_error")

    if not isinstance(result, dict) or not isinstance(result.get("reply"), str):
        return _error(500, "server_error")

    response: dict[str, Any] = {
        "reply": result.get("reply", ""),
        "type": result.get("type", "counsel"),
        "emergency": bool(result.get("emergency", False)),
    }
    if isinstance(result.get("mindmap"), dict):
        response["mindmap"] = result["mindmap"]
        if result.get("source") in {"ai", "curated"}:
            response["source"] = result["source"]
    return 200, response


class handler(BaseHTTPRequestHandler):
    """Điểm vào serverless của Vercel (BaseHTTPRequestHandler)."""

    server_version = "BanDongHanh/1.0"

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self) -> None:  # noqa: N802 - tên do BaseHTTPRequestHandler quy định
        try:
            raw_length = self.headers.get("Content-Length", "0")
            length = int(raw_length)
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
            raw_body = self.rfile.read(length)
            data = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
            status, payload = _error(400, "invalid_request")
            self._send_json(status, payload)
            return
        except Exception:
            status, payload = _error(400, "invalid_request")
            self._send_json(status, payload)
            return

        status, payload = handle_chat_payload(data)
        self._send_json(status, payload)

    def do_GET(self) -> None:  # noqa: N802
        status, payload = _error(405, "method_not_allowed")
        self._send_json(status, payload)

    def do_OPTIONS(self) -> None:  # noqa: N802
        # Không mở CORS rộng: frontend được phục vụ cùng origin với API.
        status, payload = _error(405, "method_not_allowed")
        self._send_json(status, payload)

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Ghi tối thiểu, không bao giờ ghi body/tin nhắn hay query string.
        try:
            safe_path = self.path.split("?", 1)[0]
            sys.stderr.write(f"[bdh] {self.command} {safe_path}\n")
        except Exception:
            pass

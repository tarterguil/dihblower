"""Kiểm thử endpoint thuần và các nhánh LangGraph khi AI được giả lập."""

from __future__ import annotations

import io
import json
import os
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from langchain_core.messages import AIMessage

from api import graph
from api.graph import EMERGENCY_MESSAGE, run_chat
from api.index import MAX_MESSAGES, _clean_messages, handle_chat_payload
from api.safety import CLOSING_LINE


NO_KEY = {"DEEPSEEK_API_KEY": ""}
TEST_KEY = {
    "DEEPSEEK_API_KEY": "test-key-not-real",
    "DEEPSEEK_BASE_URL": "http://127.0.0.1:9",
    "DEEPSEEK_MODEL": "deepseek-chat",
}


class FakeChat:
    """Mô hình giả: trả JSON theo loại system prompt."""

    calls: list[str] = []
    triage_reply = '{"risk": false, "category": "bullied"}'
    counsel_reply = (
        "Mình nghe bạn nói. **Không phải lỗi của bạn.**\n\n"
        "- Tìm người lớn bạn tin.\n- Gọi 111 nếu cần."
    )
    mindmap_reply = json.dumps(
        {
            "title": "Sơ đồ thử nghiệm",
            "branches": [
                {"label": "Nhánh A", "color": "blue", "children": ["Mục 1", "Mục 2"]},
                {"label": "Nhánh B", "color": "teal", "children": ["Mục 3", "Mục 4"]},
                {"label": "Nhánh C", "color": "violet", "children": ["Mục 5", "Mục 6"]},
            ],
        },
        ensure_ascii=False,
    )

    def __init__(self, **kwargs) -> None:
        self.kwargs = kwargs

    def invoke(self, messages):
        system = str(messages[0].content)
        if "bộ phận phân loại an toàn" in system:
            kind = "triage"
            content = self.triage_reply
        elif "tạo dữ liệu cho một sơ đồ tư duy" in system.lower():
            kind = "mindmap"
            content = self.mindmap_reply
        else:
            kind = "counsel"
            content = self.counsel_reply
        self.__class__.calls.append(kind)
        return AIMessage(content=content)


_FAKE_DEFAULTS = {
    "triage_reply": FakeChat.triage_reply,
    "counsel_reply": FakeChat.counsel_reply,
    "mindmap_reply": FakeChat.mindmap_reply,
}


class ApiPayloadTests(unittest.TestCase):
    def test_invalid_payloads(self) -> None:
        cases = [
            None,
            [],
            {},
            {"messages": "không phải danh sách"},
            {"messages": [], "mode": "auto"},
            {"messages": [{"role": "user", "content": "hi"}], "mode": "khác"},
            {"messages": [{"role": "system", "content": "hi"}], "mode": "auto"},
            {"messages": [{"role": "assistant", "content": "hi"}], "mode": "auto"},
            {"messages": [{"role": "user", "content": 123}], "mode": "auto"},
        ]
        for payload in cases:
            with self.subTest(payload=payload):
                status, data = handle_chat_payload(payload)
                self.assertEqual(status, 400)
                self.assertEqual(data["type"], "error")
                self.assertIn("emergency", data)
                self.assertFalse(data["emergency"])

    def test_long_message_is_rejected(self) -> None:
        payload = {
            "messages": [{"role": "user", "content": "a" * 2001}],
            "mode": "auto",
        }
        status, data = handle_chat_payload(payload)
        self.assertEqual(status, 400)
        self.assertEqual(data["code"], "message_too_long")

    def test_only_recent_messages_are_kept(self) -> None:
        messages = []
        for index in range(25):
            role = "user" if index % 2 == 0 else "assistant"
            messages.append({"role": role, "content": f"tin {index}"})
        messages.append({"role": "user", "content": "tin cuối"})
        cleaned, error = _clean_messages(messages)
        self.assertIsNone(error)
        self.assertIsNotNone(cleaned)
        assert cleaned is not None
        self.assertLessEqual(len(cleaned), MAX_MESSAGES)
        self.assertEqual(cleaned[-1], {"role": "user", "content": "tin cuối"})
        self.assertEqual(cleaned[0]["role"], "user")

    def test_emergency_message_has_all_contacts_without_ai(self) -> None:
        with patch.dict(os.environ, NO_KEY, clear=False):
            status, data = handle_chat_payload(
                {
                    "messages": [{"role": "user", "content": "Mình đang bị đánh."}],
                    "mode": "auto",
                }
            )
        self.assertEqual(status, 200)
        self.assertTrue(data["emergency"])
        self.assertEqual(data["type"], "emergency")
        for number in ("111", "113", "115"):
            self.assertIn(number, data["reply"])
        self.assertEqual(data["reply"], EMERGENCY_MESSAGE)

    def test_urgent_self_harm_phrase_is_emergency_without_ai(self) -> None:
        with patch.dict(os.environ, NO_KEY, clear=False):
            status, data = handle_chat_payload(
                {
                    "messages": [{"role": "user", "content": "Mình muốn tự tử."}],
                    "mode": "auto",
                }
            )
        self.assertEqual(status, 200)
        self.assertTrue(data["emergency"])
        self.assertEqual(data["type"], "emergency")

    def test_every_keyword_risk_still_returns_all_contacts_without_ai(self) -> None:
        dangerous_messages = [
            "Mình đang bị đánh.",
            "Nó đe dọa mình.",
            "Mình sẽ đánh nó.",
            "Nó đòi tiền mình.",
            "Tụi nó bắt mình nộp tiền.",
            "Mình bị xâm hại.",
            "Nó ép mình gửi ảnh nhạy cảm.",
            "Mình muốn tự tử.",
            "Mình không muốn sống nữa.",
            "Mình muốn giết nó.",
            "Mình cần giúp ngay.",
            "Mình đang bị theo dõi.",
        ]
        with patch.dict(os.environ, NO_KEY, clear=False):
            for content in dangerous_messages:
                with self.subTest(content=content):
                    status, data = handle_chat_payload(
                        {
                            "messages": [{"role": "user", "content": content}],
                            "mode": "auto",
                        }
                    )
                    self.assertEqual(status, 200)
                    self.assertTrue(data["emergency"])
                    self.assertEqual(data["type"], "emergency")
                    for number in ("111", "113", "115"):
                        self.assertIn(number, data["reply"])

    def test_out_of_scope_does_not_need_ai(self) -> None:
        with patch.dict(os.environ, NO_KEY, clear=False):
            status, data = handle_chat_payload(
                {
                    "messages": [
                        {"role": "user", "content": "Giải giúp mình bài toán này."}
                    ],
                    "mode": "auto",
                }
            )
        self.assertEqual(status, 200)
        self.assertEqual(data["type"], "out_of_scope")
        self.assertFalse(data["emergency"])

    def test_mindmap_falls_back_to_curated_without_ai(self) -> None:
        with patch.dict(os.environ, NO_KEY, clear=False):
            status, data = handle_chat_payload(
                {
                    "messages": [
                        {
                            "role": "user",
                            "content": "Vẽ cho mình mind map về các dạng bạo lực học đường.",
                        }
                    ],
                    "mode": "mindmap",
                }
            )
        self.assertEqual(status, 200)
        self.assertEqual(data["type"], "mindmap")
        self.assertEqual(data["source"], "curated")
        self.assertGreaterEqual(len(data["mindmap"]["branches"]), 3)
        self.assertIn("Bạn không phải một mình.", data["reply"])

    def test_normal_chat_without_ai_key_returns_friendly_503(self) -> None:
        with patch.dict(os.environ, NO_KEY, clear=False):
            status, data = handle_chat_payload(
                {
                    "messages": [{"role": "user", "content": "Mình đang bị bắt nạt."}],
                    "mode": "auto",
                }
            )
        self.assertEqual(status, 503)
        self.assertEqual(data["type"], "error")
        self.assertEqual(data["code"], "not_configured")
        self.assertIn("111", data["reply"])
        self.assertIn("113", data["reply"])

    def test_conversation_content_is_not_printed(self) -> None:
        sentinel = "nội-dung-bí-mật-KHONG-DUOC-IN-123"
        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch.dict(os.environ, NO_KEY, clear=False):
            with redirect_stdout(stdout), redirect_stderr(stderr):
                status, data = handle_chat_payload(
                    {
                        "messages": [{"role": "user", "content": sentinel}],
                        "mode": "auto",
                    }
                )
        self.assertIn(status, (200, 400, 500, 503))
        combined = stdout.getvalue() + stderr.getvalue()
        self.assertNotIn(sentinel, combined)
        self.assertNotIn(sentinel, json.dumps(data, ensure_ascii=False))


class GraphRoutingTests(unittest.TestCase):
    def setUp(self) -> None:
        FakeChat.calls = []
        for name, value in _FAKE_DEFAULTS.items():
            setattr(FakeChat, name, value)

    def _run(self, messages, mode="auto"):
        with patch.dict(os.environ, TEST_KEY, clear=False), patch.object(
            graph, "ChatOpenAI", FakeChat
        ):
            return run_chat(messages, mode)

    def test_ai_triage_risk_routes_to_emergency_without_counsel(self) -> None:
        FakeChat.triage_reply = '{"risk": true, "category": "risk"}'
        result = self._run([{"role": "user", "content": "Mình không ổn."}])
        self.assertTrue(result["emergency"])
        self.assertEqual(result["type"], "emergency")
        self.assertEqual(result["reply"], EMERGENCY_MESSAGE)
        self.assertEqual(FakeChat.calls, ["triage"])

    def test_ai_triage_category_routes_to_counsel_and_appends_closing(self) -> None:
        FakeChat.triage_reply = '{"risk": false, "category": "bullied"}'
        result = self._run([{"role": "user", "content": "Chuyện ở trường."}])
        self.assertEqual(result["type"], "counsel")
        self.assertFalse(result["emergency"])
        self.assertTrue(result["reply"].endswith(CLOSING_LINE))
        self.assertEqual(FakeChat.calls, ["triage", "counsel"])

    def test_ai_out_of_scope_skips_counsel(self) -> None:
        FakeChat.triage_reply = '{"risk": false, "category": "out_of_scope"}'
        result = self._run([{"role": "user", "content": "Một câu hỏi khác."}])
        self.assertEqual(result["type"], "out_of_scope")
        self.assertEqual(FakeChat.calls, ["triage"])

    def test_ai_mindmap_mode_returns_valid_map(self) -> None:
        FakeChat.triage_reply = '{"risk": false, "category": "general"}'
        result = self._run(
            [{"role": "user", "content": "Vẽ sơ đồ tư duy về các dạng bạo lực."}],
            mode="mindmap",
        )
        self.assertEqual(result["type"], "mindmap")
        self.assertEqual(result["source"], "ai")
        self.assertEqual(result["mindmap"]["title"], "Sơ đồ thử nghiệm")
        self.assertEqual(FakeChat.calls, ["triage", "mindmap"])
        self.assertIn("Bạn không phải một mình.", result["reply"])

    def test_invalid_ai_mindmap_uses_curated_fallback_for_known_topic(self) -> None:
        FakeChat.triage_reply = '{"risk": false, "category": "general"}'
        FakeChat.mindmap_reply = "không phải JSON"
        result = self._run(
            [{"role": "user", "content": "Vẽ mind map về các dạng bạo lực học đường."}],
            mode="mindmap",
        )
        self.assertEqual(result["type"], "mindmap")
        self.assertEqual(result["source"], "curated")

    def test_ai_risk_from_triage_does_not_need_counsel(self) -> None:
        FakeChat.triage_reply = '{"risk": true, "category": "risk"}'
        FakeChat.counsel_reply = "không nên gọi"
        result = self._run([{"role": "user", "content": "Chuyện khó nói."}])
        self.assertEqual(result["type"], "emergency")
        self.assertNotIn("không nên gọi", result["reply"])


if __name__ == "__main__":
    unittest.main()

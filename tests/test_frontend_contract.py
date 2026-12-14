"""Kiểm tra các cam kết an toàn tĩnh trong giao diện."""

from __future__ import annotations

import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
HTML = (ROOT / "public" / "index.html").read_text(encoding="utf-8")
NORMALIZED_HTML = re.sub(r"\s+", " ", HTML)


class FrontendSafetyContractTests(unittest.TestCase):
    def test_emergency_strip_is_static_html_and_has_all_numbers(self) -> None:
        self.assertIn('id="safetyStrip"', HTML)
        for number in ("111", "113", "115"):
            self.assertIn(f'href="tel:{number}"', HTML)

    def test_emergency_strip_includes_trusted_adult_line(self) -> None:
        self.assertIn(
            "bố mẹ, thầy cô chủ nhiệm, cán bộ tâm lý học đường",
            NORMALIZED_HTML,
        )
        self.assertIn("111 miễn phí, hoạt động 24/7", NORMALIZED_HTML)

    def test_quick_exit_exists_in_header_and_mobile_sidebar(self) -> None:
        self.assertGreaterEqual(HTML.count("data-quick-exit"), 2)
        self.assertIn("Thoát nhanh", HTML)

    def test_first_open_notice_mentions_privacy_and_shared_device(self) -> None:
        self.assertIn("Trò chuyện được lưu trên thiết bị này", NORMALIZED_HTML)
        self.assertIn("Dùng máy chung thì nên xóa lịch sử sau khi dùng", NORMALIZED_HTML)
        self.assertIn("Mình không lưu lịch sử trò chuyện trên máy chủ", NORMALIZED_HTML)

    def test_history_has_clear_all_button(self) -> None:
        self.assertIn("Xóa tất cả lịch sử", HTML)

    def test_frontend_does_not_console_log_conversation_content(self) -> None:
        call_pattern = re.compile(r"\bconsole\s*\.\s*(?:log|error|warn|info|debug)\s*\(")
        for path in sorted((ROOT / "public" / "js").glob("*.js")):
            text = path.read_text(encoding="utf-8")
            with self.subTest(file=path.name):
                self.assertIsNone(call_pattern.search(text))

    def test_example_env_has_no_secret_value(self) -> None:
        example = (ROOT / ".env.example").read_text(encoding="utf-8")
        self.assertIn("DEEPSEEK_API_KEY=", example)
        self.assertNotIn("sk-", example)
        self.assertIn(".env", (ROOT / ".gitignore").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()

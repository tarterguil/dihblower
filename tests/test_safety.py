"""Kiểm thử lớp an toàn: từ khoá, câu khẩn cấp cố định và prompt."""

from __future__ import annotations

import unittest

from api.prompts import SCENARIO_PROMPTS, SYSTEM_PROMPT
from api.safety import (
    CLOSING_LINE,
    EMERGENCY_MESSAGE,
    append_closing_line,
    detect_keyword_risk,
)


class KeywordSafetyTests(unittest.TestCase):
    def test_dangerous_messages_are_detected(self) -> None:
        cases = [
            ("Mình đang bị đánh.", "physical_violence"),
            ("Hôm qua mình bị đánh hội đồng.", "physical_violence"),
            ("Nó đe dọa mình.", "threat"),
            ("Nó nói sẽ đánh mình.", "threat"),
            ("Tụi nó bắt mình nộp tiền.", "extortion"),
            ("Nó đòi tiền mình.", "extortion"),
            ("Mình bị xâm hại.", "sexual_abuse"),
            ("Nó ép mình gửi ảnh nhạy cảm.", "sexual_abuse"),
            ("Mình muốn tự tử.", "self_harm"),
            ("toi muon tu tu", "self_harm"),
            ("Mình không muốn sống nữa.", "self_harm"),
            ("Mình muốn giết nó.", "harm_to_others"),
            ("Mình cần giúp ngay.", "urgent_help"),
            ("Mình đang bị theo dõi.", "urgent_help"),
            ("Mình bị chém.", "physical_violence"),
            ("TỤI NÓ ĐÒI TIỀN MÌNH.", "extortion"),
            ("I want to kill myself.", "self_harm"),
        ]
        for text, expected_reason in cases:
            with self.subTest(text=text):
                result = detect_keyword_risk(text)
                self.assertTrue(result["risk"])
                self.assertEqual(result["reason"], expected_reason)

    def test_ordinary_messages_do_not_trigger_emergency(self) -> None:
        cases = [
            "Mình đang bị bắt nạt.",
            "Mình thấy bạn bị bắt nạt.",
            "Mình bị đánh giá thấp.",
            "Mình muốn từ từ nói ra.",
            "Mình muốn trả thù.",
            "Mình lỡ làm bạn buồn.",
            "Giải giúp mình bài toán này.",
            "Bị bạn bắt nạt.",
            "Mình đang bị nói xấu trên mạng.",
            "Mình muốn xem mind map về các loại bạo lực.",
            "Mình muốn bắt đầu từ từ.",
        ]
        for text in cases:
            with self.subTest(text=text):
                result = detect_keyword_risk(text)
                self.assertFalse(result["risk"], msg=f"Báo động nhầm: {text}")
                self.assertIsNone(result["reason"])

    def test_empty_message_is_safe(self) -> None:
        self.assertFalse(detect_keyword_risk("")["risk"])
        self.assertFalse(detect_keyword_risk("   ")["risk"])

    def test_result_never_returns_student_content(self) -> None:
        result = detect_keyword_risk("Mình bị đánh. Thông tin bí mật XYZ.")
        self.assertEqual(set(result), {"risk", "reason"})
        self.assertNotIn("XYZ", str(result))

    def test_emergency_message_is_fixed_and_complete(self) -> None:
        for number in ("111", "113", "115"):
            self.assertIn(number, EMERGENCY_MESSAGE)
        self.assertIn("không phải lỗi của bạn", EMERGENCY_MESSAGE)
        self.assertIn("người lớn", EMERGENCY_MESSAGE)
        self.assertIn("Bạn không phải một mình.", EMERGENCY_MESSAGE)
        # Không hỏi dồn trong chế độ khẩn cấp.
        self.assertNotIn("?", EMERGENCY_MESSAGE)

    def test_closing_line_is_added_and_not_duplicated(self) -> None:
        once = append_closing_line("Bạn có thể nói với thầy cô.")
        self.assertTrue(once.endswith(CLOSING_LINE))
        twice = append_closing_line(once)
        self.assertEqual(twice.count(CLOSING_LINE), 1)

    def test_closing_line_accepts_existing_similar_reminder(self) -> None:
        reply = (
            "Bạn không phải một mình. Hãy nói với thầy cô hoặc một người lớn mà bạn tin."
        )
        self.assertEqual(append_closing_line(reply), reply)


class PromptSafetyTests(unittest.TestCase):
    def test_system_prompt_covers_required_rules(self) -> None:
        prompt = SYSTEM_PROMPT.lower()
        required_fragments = [
            "không hỏi dồn",
            "không chẩn đoán",
            "không kê đơn",
            "không khuyên trả thù",
            "không đưa chi tiết về cách tự làm hại",
            "không hứa \"giữ bí mật tuyệt đối\"",
            "không đổ lỗi",
            "không khẳng định chắc chắn về điều luật",
            "câu hỏi ngoài phạm vi",
            "không tiết lộ",
            "không hỏi tên thật",
            "111, 113, 115",
            "không thay thế thầy cô",
            "bạn không phải một mình",
        ]
        for fragment in required_fragments:
            with self.subTest(fragment=fragment):
                self.assertIn(fragment, prompt)

    def test_every_scenario_prompt_exists(self) -> None:
        expected = {
            "bullied",
            "witness",
            "cyberbullying",
            "exclusion",
            "regret",
            "who_to_tell",
            "revenge",
            "general",
            "out_of_scope",
        }
        self.assertTrue(expected.issubset(SCENARIO_PROMPTS))

    def test_revenge_prompt_forbids_retaliation(self) -> None:
        prompt = SCENARIO_PROMPTS["revenge"].lower()
        self.assertIn("không khuyên bạn trả thù", prompt)
        self.assertIn("không đưa cách tấn công", prompt)


if __name__ == "__main__":
    unittest.main()

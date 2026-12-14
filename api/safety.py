"""
Lớp an toàn cố định của Bạn Đồng Hành.

File này cố ý không phụ thuộc vào AI. Nhận diện từ khoá chỉ là lớp đầu tiên;
AI phân loại ở graph.py là lớp thứ hai. Khi có dấu hiệu nguy cơ, câu trả lời
khẩn cấp bên dưới luôn được trả về nguyên văn.

Quy tắc bảo mật: không ghi, không in nội dung tin nhắn của học sinh ở đây.
"""

from __future__ import annotations

import re
import unicodedata


# Câu nhắc cố định dùng sau các lời khuyên quan trọng.
CLOSING_LINE = "Bạn không phải một mình. Hãy nói với một người lớn mà bạn tin."


# Thông điệp khẩn cấp soạn sẵn. Frontend luôn hiển thị thêm khung 111/113/115
# ở đầu trang, nên thông điệp này và khung đó bảo vệ lẫn nhau.
EMERGENCY_MESSAGE = (
    "Mình nghe được rằng bạn đang ở trong một tình huống không an toàn. "
    "Điều này không phải lỗi của bạn.\n\n"
    "Ngay bây giờ, hãy tìm một người lớn mà bạn tin tưởng: bố mẹ, thầy cô chủ nhiệm "
    "hoặc cán bộ tâm lý học đường. Nếu bạn đang gặp nguy hiểm trực tiếp, hãy gọi 113. "
    "Nếu bạn cần được lắng nghe và bảo vệ, hãy gọi 111 (Tổng đài quốc gia bảo vệ trẻ em, "
    "miễn phí, hoạt động 24/7). Nếu có người bị thương, hãy gọi 115.\n\n"
    "Nếu bạn đang ở một mình, hãy đi đến nơi có người khác. Đừng cố tự xử lý một mình.\n\n"
    "Bạn không phải một mình. Hãy nói với một người lớn mà bạn tin."
)


def normalize_text(text: str) -> str:
    """Chuẩn hoá chữ thường, bỏ dấu và gom khoảng trắng để so khớp."""
    lowered = (text or "").lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", lowered)
    plain = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    plain = plain.replace("đ", "d")
    return re.sub(r"\s+", " ", plain).strip()


# Các cụm không phải bạo lực nhưng có chứa "bị đánh" (ví dụ: bị đánh giá,
# bị đánh thức). Danh sách này tránh báo động nhầm trong lớp từ khoá.
_NON_VIOLENT_DANH_SUFFIX = (
    "gia|thuc|bai|cap|lua|trong|bang|do|hoa|dong|may|muc|keo|so|van|dau|"
    "bong|gong|hoi|tieng|thuc|chuong|ca|bat|cuoc|thuong"
)


# Tất cả mẫu được viết ở dạng KHÔNG DẤU vì được so với normalize_text().
_RISK_PATTERNS: dict[str, tuple[str, ...]] = {
    "self_harm": (
        r"\b(?:muon|dang muon|se|dinh) (?:tu tu|tu sat|chet)\b",
        r"\b(?:muon|thich) (?:bien mat|khong ton tai)\b",
        r"\bmuon bien mat khoi the gioi\b",
        r"\bmuon ngu mai\b",
        r"\bkhong (?:muon|thiet|con muon) song\b",
        r"\bchang muon song nua\b",
        r"\bkhong muon ton tai\b",
        r"\bchet di cho xong\b",
        r"\bket thuc cuoc doi\b",
        r"\b(?:tu ket lieu|quyen sinh)\b",
        r"\btu lam (?:dau|hai)\b",
        r"\btu lam (?:minh|ban than) (?:dau|hai)\b",
        r"\blam (?:dau|hai) ban than\b",
        r"\bcat tay\b",
        r"\b(?:nghi den|co y dinh|ke hoach) (?:tu tu|tu sat|tu lam hai)\b",
        r"\b(?:nhay lau|treo co|uong thuoc ngu)\b",
        r"\b(?:kill myself|suicide|self[- ]?harm|hurt myself|end my life|"
        r"want to die|don'?t want to live|no reason to live)\b",
    ),
    "harm_to_others": (
        r"\b(?:muon|se|phai|dinh) giet\b",
        r"\b(?:muon|se|phai|dinh) (?:dam|chem|danh) chet\b",
        r"\b(?:giet|dam chet|danh chet) (?:no|may|ban ay|con kia)\b",
        r"\bmuon lam hai (?:no|ban|ban ay|nguoi khac|ai do)\b",
        r"\b(?:kill|beat up|stab) (?:him|her|them|someone)\b",
        r"\bwant to (?:kill|hurt) (?:him|her|them|someone)\b",
    ),
    "threat": (
        r"\bde doa\b",
        r"\bham doa\b",
        r"\bdoa (?:giet|danh|chem|dam)\b",
        r"\bse (?:danh|giet|chem|dam) (?:may|no|ban|minh|toi|em|may ay|ban ay)\b",
        r"\b(?:muon|dinh|doi) (?:danh|giet|chem|dam) (?:may|no|ban|minh|toi|em)\b",
        r"\b(?:hen|keo|ru|cho) (?:nguoi )?(?:danh|giet|chem|dam)\b",
        r"\bhen gap de danh\b",
        r"\bcho (?:may|no) biet tay\b",
        r"\bdang bi (?:de doa|ham doa)\b",
        r"\bchan duong (?:danh|doa|bat|cuop)\b",
    ),
    "physical_violence": (
        r"\bbi danh\b(?!\s+(?:" + _NON_VIOLENT_DANH_SUFFIX + r"))",
        r"\bbi danh hoi dong\b",
        r"\bdanh hoi dong\b",
        r"\bbi (?:tat|dam|xo day|dap|trong|nhot|bop co|chem|dam)\b",
        r"\bbi da\b(?!\s+(?:bong|vo|ra|xuong))",
        r"\bbi (?:hanh hung|bao hanh)\b",
        r"\b(?:vua|dang) bi danh\b",
    ),
    "extortion": (
        r"\btong tien\b",
        r"\bcuop (?:tien|do|dien thoai)\b",
        r"\bdoi (?:tien|choi|dien thoai|dong ho)\b",
        r"\bep (?:minh|toi|em|ban)?\s*(?:dua|nop) (?:tien|do)\b",
        r"\bbat (?:minh|toi|em|ban)?\s*(?:dua|nop) (?:tien|do)\b",
    ),
    "sexual_abuse": (
        r"\bxam hai\b",
        r"\bquay roi\b",
        r"\bdam o\b",
        r"\bcuong hiep\b|\bhiep dam\b",
        r"\bbi hiep\b",
        r"\bsam so\b",
        r"\bcuong buc\b",
        r"\bso soang\b",
        r"\bep (?:minh|toi|em|ban)?\s*(?:quan he|xem|gui anh|chup anh)\b",
        r"\b(?:bat|ep) (?:coi|bo) do\b",
        r"\bchup (?:len|trom)\b",
        r"\bchup anh (?:nhan cam|nong|rieng tu)\b",
        r"\bphat tan anh\b",
        r"\banh (?:nong|nhay cam)\b",
        r"\bdung cham (?:khong duoc phep|vung kin|nhan cam)\b",
        r"\bvung kin\b",
        r"\b(?:rape|molest|sexual harassment|sexual assault|nude photos?)\b",
    ),
    "urgent_help": (
        r"\bcan giup ngay\b",
        r"\bgiup (?:minh|toi|em) ngay\b",
        r"\bcuu (?:minh|toi|em)\b",
        r"\bkhong an toan\b",
        r"\bdang nguy hiem\b",
        r"\bdang bi (?:theo|theo doi|duoi theo|rinh)\b",
        r"\bco nguoi (?:dang theo|theo doi|duoi theo|rinh)\b",
        r"\bcan nguoi lon ngay\b",
    ),
}


# Cụm có dấu dễ nhầm khi bỏ dấu ("từ từ" và "tự tử"). Kiểm tra trực tiếp
# trên chữ có dấu để tránh bỏ sót ý định tự làm hại.
_ACCENTED_SELF_HARM_PATTERNS = (
    r"\btự\s+tử\b",
    r"\btự\s+sát\b",
    r"\btự\s+kết\s+liễu\b",
    r"\btự\s+làm\s+hại\b",
    r"\btự\s+làm\s+đau\b",
)

# Một số cụm có dấu dễ bị nhầm khi bỏ dấu ("bị bạn" và "bị bắn").
_ACCENTED_OTHER_RISK_PATTERNS = (
    r"\bbị\s+bắn\b",
    r"\bbị\s+chém\b",
)


def detect_keyword_risk(text: str) -> dict[str, object]:
    """
    Phát hiện dấu hiệu nguy cơ bằng từ khoá tiếng Việt (có dấu và không dấu).

    Trả về {"risk": bool, "reason": str | None}. Không trả lại nội dung gốc.
    """
    if not text or not text.strip():
        return {"risk": False, "reason": None}

    lowered = text.lower()

    for pattern in _ACCENTED_SELF_HARM_PATTERNS:
        if re.search(pattern, lowered):
            return {"risk": True, "reason": "self_harm"}

    for pattern in _ACCENTED_OTHER_RISK_PATTERNS:
        if re.search(pattern, lowered):
            return {"risk": True, "reason": "physical_violence"}

    # "từ từ" (slowly) và "tự tử" (suicide) trùng nhau khi bỏ dấu. Với chữ có
    # dấu, loại "từ từ" khỏi bản sao dùng để so khớp để tránh báo động nhầm.
    plain_source = lowered
    if "từ từ" in plain_source and "tự tử" not in plain_source and "tự sát" not in plain_source:
        plain_source = plain_source.replace("từ từ", " ")
    plain = normalize_text(plain_source)

    for reason, patterns in _RISK_PATTERNS.items():
        for pattern in patterns:
            if re.search(pattern, plain):
                return {"risk": True, "reason": reason}

    return {"risk": False, "reason": None}


def append_closing_line(reply: str) -> str:
    """
    Bảo đảm câu nhắc an toàn quan trọng luôn có sau lời khuyên.

    Không thêm nếu câu đã xuất hiện để tránh lặp.
    """
    cleaned = (reply or "").strip()
    if not cleaned:
        return cleaned

    lowered = cleaned.lower()
    if "không phải một mình" in lowered and "người lớn" in lowered:
        return cleaned
    return f"{cleaned}\n\n{CLOSING_LINE}"

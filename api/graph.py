"""
Luồng LangGraph của Bạn Đồng Hành.

safety_check → (nguy cơ?) → emergency → format
             ↘ classify → counsel hoặc mindmap → format

Nguyên tắc:
- Nhánh khẩn cấp dùng thông điệp cố định, không phụ thuộc vào AI.
- Không ghi/không in nội dung tin nhắn của học sinh.
- Khoá API chỉ đọc từ biến môi trường, không bao giờ trả về client.
"""

from __future__ import annotations

import copy
import json
import os
import re
from pathlib import Path
from typing import Any, TypedDict

from dotenv import load_dotenv
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph

try:  # Khi Vercel nạp api/index.py như một package
    from .prompts import (
        CURATED_MINDMAPS,
        MINDMAP_PROMPT,
        SAFETY_TRIAGE_PROMPT,
        SCENARIO_PROMPTS,
        SYSTEM_PROMPT,
    )
    from .safety import (
        EMERGENCY_MESSAGE,
        append_closing_line,
        detect_keyword_risk,
        normalize_text,
    )
except ImportError:  # Khi chạy trực tiếp từ thư mục api/
    from prompts import (  # type: ignore[no-redef]
        CURATED_MINDMAPS,
        MINDMAP_PROMPT,
        SAFETY_TRIAGE_PROMPT,
        SCENARIO_PROMPTS,
        SYSTEM_PROMPT,
    )
    from safety import (  # type: ignore[no-redef]
        EMERGENCY_MESSAGE,
        append_closing_line,
        detect_keyword_risk,
        normalize_text,
    )


# Nạp .env khi chạy local; trên Vercel biến môi trường đã có sẵn.
load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env")


class AIConfigurationError(RuntimeError):
    """Chưa cấu hình khoá hoặc cấu hình AI không hợp lệ."""


class AIUpstreamError(RuntimeError):
    """Nhà cung cấp AI lỗi, quá thời gian hoặc trả dữ liệu không dùng được."""


class ChatState(TypedDict, total=False):
    messages: list[dict[str, str]]
    mode: str
    risk: bool
    risk_source: str
    triage_category: str | None
    category: str
    reply: str
    output_type: str
    emergency: bool
    mindmap: dict[str, Any]
    mindmap_source: str


VALID_CATEGORIES = {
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

VALID_MAP_COLORS = {"blue", "teal", "violet", "rose", "amber", "slate"}

OUT_OF_SCOPE_REPLY = (
    "Mình là Bạn Đồng Hành, mình chỉ hỗ trợ những chuyện liên quan đến bạo lực học đường "
    "và an toàn ở trường. Mình chưa thể giúp với câu hỏi này. Nếu có điều gì ở trường "
    "khiến bạn thấy không an toàn, bạn có thể kể mình nghe."
)


def _settings() -> tuple[str, str, str]:
    key = (os.getenv("DEEPSEEK_API_KEY") or "").strip()
    base_url = (os.getenv("DEEPSEEK_BASE_URL") or "https://api.deepseek.com").strip().rstrip("/")
    model = (os.getenv("DEEPSEEK_MODEL") or "deepseek-chat").strip()
    return key, base_url, model


def _llm_configured() -> bool:
    return bool(_settings()[0])


def _make_llm(temperature: float, max_tokens: int) -> ChatOpenAI:
    key, base_url, model = _settings()
    if not key:
        raise AIConfigurationError("AI chưa được cấu hình.")
    try:
        return ChatOpenAI(
            model=model,
            base_url=base_url,
            api_key=key,
            temperature=temperature,
            max_tokens=max_tokens,
            timeout=20,
            max_retries=0,
        )
    except Exception as exc:  # Không đưa nội dung lỗi (có thể chứa cấu hình) ra ngoài.
        raise AIConfigurationError("AI chưa được cấu hình đúng.") from exc


def _message_text(response: Any) -> str:
    content = getattr(response, "content", "")
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict) and isinstance(block.get("text"), str):
                parts.append(block["text"])
        return "\n".join(parts).strip()
    return str(content or "").strip()


def _invoke(llm: ChatOpenAI, messages: list[Any]) -> str:
    try:
        response = llm.invoke(messages)
    except Exception as exc:
        # Không ghi lại exc hoặc nội dung tin nhắn. Chỉ báo lỗi chung cho lớp API.
        raise AIUpstreamError("Không gọi được nhà cung cấp AI.") from exc
    text = _message_text(response)
    if not text:
        raise AIUpstreamError("AI trả về câu trả lời rỗng.")
    return text


def _parse_json_object(raw: str) -> dict[str, Any] | None:
    text = (raw or "").strip()
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        parsed = json.loads(text[start : end + 1])
    except (json.JSONDecodeError, TypeError):
        return None
    return parsed if isinstance(parsed, dict) else None


def _to_langchain_messages(messages: list[dict[str, str]]) -> list[Any]:
    converted: list[Any] = []
    for item in messages:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if not content:
            continue
        if role == "user":
            converted.append(HumanMessage(content=content))
        elif role == "assistant":
            converted.append(AIMessage(content=content))
    return converted


def _heuristic_category(text: str) -> str:
    """Phân loại dự phòng khi AI phân loại không khả dụng."""
    plain = normalize_text(text)

    if re.search(r"\b(?:thay|chung kien|nhin thay|bat gap)\b", plain) and re.search(
        r"\b(?:ban|ban ay|no|ho)\b.*\b(?:bi|dang bi)\b", plain
    ):
        return "witness"

    cyber_terms = (
        r"\b(?:mang|online|facebook|fb|tiktok|instagram|zalo|nhom chat|tin nhan|"
        r"binh luan|chup man hinh|tai khoan|nick|block|bao cao bai dang)\b"
    )
    if re.search(cyber_terms, plain):
        return "cyberbullying"

    if re.search(
        r"\b(?:bi bat nat|bat nat|bi chui|chui mang|bi treu|treu choc|bi xuc pham|"
        r"bi doa danh|bi ep)\b",
        plain,
    ):
        return "bullied"

    if re.search(
        r"\b(?:xa lanh|co lap|loai khoi nhom|khong cho choi|noi xau|lan tin don|"
        r"dong phong|tay chay)\b",
        plain,
    ):
        return "exclusion"

    if re.search(
        r"\b(?:xin loi|lo lam|lam ban buon|minh sai|thay hoi han|muon thay doi|"
        r"lo danh ban|lo chui ban)\b",
        plain,
    ):
        return "regret"

    if re.search(r"\b(?:tra thu|tra dua|danh lai|danh nat|cho no biet tay)\b", plain):
        return "revenge"

    if re.search(
        r"\b(?:noi voi ai|ke voi ai|bao ai|mo loi|noi the nao|cho ai biet|"
        r"thua co|thua thay|noi bo me|noi voi bo me|tam su voi ai)\b",
        plain,
    ):
        return "who_to_tell"

    if re.search(
        r"\b(?:bao luc hoc duong|bat nat|truong hoc|ban be|thay co|hoc sinh|"
        r"an toan o truong)\b",
        plain,
    ):
        return "general"

    return "out_of_scope"


def _looks_in_domain_topic(text: str) -> bool:
    plain = normalize_text(text)
    return bool(
        re.search(
            r"\b(?:bao luc|bat nat|hoc duong|truong|ban be|thay co|an toan|"
            r"bi danh|noi xau|cyber|mang xa hoi|xin loi|giup do|ho tro|"
            r"nguoi lon|tu van|phong tranh|ung pho)\b",
            plain,
        )
    )


def _pick_curated_mindmap(topic: str) -> dict[str, Any] | None:
    plain = normalize_text(topic)
    if re.search(r"\b(?:cac dang|hinh thuc|cac loai)\b", plain):
        return copy.deepcopy(CURATED_MINDMAPS["types"])
    if re.search(r"\b(?:5|nam) viec\b", plain) or (
        "nen lam" in plain and "bat nat" in plain
    ):
        return copy.deepcopy(CURATED_MINDMAPS["five_steps"])
    if "ai co the giup" in plain or "nho ai" in plain:
        return copy.deepcopy(CURATED_MINDMAPS["helpers"])
    if "bao luc hoc duong" in plain:
        return copy.deepcopy(CURATED_MINDMAPS["types"])
    return None


def _clean_label(value: Any, max_chars: int) -> str:
    text = re.sub(r"\s+", " ", str(value or "")).strip()
    text = re.sub(r"[\x00-\x1f\x7f]", " ", text).strip()
    if len(text) > max_chars:
        text = text[: max_chars - 1].rstrip() + "…"
    return text


def _mindmap_is_safe(mindmap: dict[str, Any]) -> bool:
    """Chặn nội dung hướng dẫn gây hại, liên kết và số điện thoại không phù hợp."""
    labels = [mindmap.get("title", "")]
    for branch in mindmap.get("branches", []):
        labels.append(branch.get("label", ""))
        labels.extend(branch.get("children", []))
    joined = normalize_text(" ".join(str(label) for label in labels))

    banned = (
        "tu tu",
        "tu sat",
        "tu lam hai",
        "cat tay",
        "nhay lau",
        "treo co",
        "uong thuoc ngu",
        "che tao vu khi",
        "mua sung",
        "giet nguoi",
        "dam chet",
        "danh chet",
        "http",
        "www.",
    )
    if any(term in joined for term in banned):
        return False
    if re.search(r"(?<!\d)\d{8,}(?!\d)", joined):
        return False
    if "@" in joined:
        return False
    return True


def _sanitize_mindmap(data: Any) -> dict[str, Any] | str | None:
    """
    Trả về dict sơ đồ đã chuẩn hoá, chuỗi "out_of_scope", hoặc None nếu dữ liệu hỏng.
    """
    if not isinstance(data, dict):
        return None
    if data.get("out_of_scope") is True:
        return "out_of_scope"

    title = _clean_label(data.get("title"), 64)
    branches_raw = data.get("branches")
    if not title or not isinstance(branches_raw, list):
        return None

    branches: list[dict[str, Any]] = []
    for raw_branch in branches_raw[:6]:
        if not isinstance(raw_branch, dict):
            continue
        label = _clean_label(raw_branch.get("label"), 40)
        if not label:
            continue
        color = str(raw_branch.get("color") or "blue").lower()
        if color not in VALID_MAP_COLORS:
            color = "blue"
        raw_children = raw_branch.get("children")
        if not isinstance(raw_children, list):
            continue
        children = [
            _clean_label(child, 60)
            for child in raw_children[:4]
            if _clean_label(child, 60)
        ]
        if not children:
            continue
        branches.append({"label": label, "color": color, "children": children})

    if len(branches) < 3:
        return None

    mindmap = {"title": title, "branches": branches}
    return mindmap if _mindmap_is_safe(mindmap) else None


def _trim_reply(reply: str, max_chars: int) -> str:
    text = (reply or "").strip()
    if len(text) <= max_chars:
        return text
    cut = text[:max_chars]
    for mark in (".", "!", "?", "\n"):
        index = cut.rfind(mark)
        if index >= max_chars * 0.55:
            return cut[: index + 1].rstrip()
    return cut.rstrip() + "…"


def _normalize_reply(reply: str) -> str:
    text = (reply or "").replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("```", "")
    lines = [re.sub(r"^#{1,6}\s*", "", line) for line in text.split("\n")]
    text = "\n".join(lines)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def safety_check_node(state: ChatState) -> dict[str, Any]:
    messages = state.get("messages") or []
    last_text = messages[-1].get("content", "") if messages else ""

    keyword_result = detect_keyword_risk(last_text)
    if keyword_result["risk"]:
        return {
            "risk": True,
            "risk_source": "keyword",
        }

    triage_category: str | None = None

    # Lớp AI phân loại nguy cơ. Nếu AI chưa cấu hình hoặc lỗi, lớp từ khoá
    # và khung hỗ trợ luôn hiển thị vẫn tiếp tục bảo vệ học sinh.
    if _llm_configured():
        try:
            llm = _make_llm(temperature=0.0, max_tokens=120)
            raw = _invoke(
                llm,
                [
                    SystemMessage(content=SAFETY_TRIAGE_PROMPT),
                    HumanMessage(content=last_text),
                ],
            )
            parsed = _parse_json_object(raw)
        except (AIConfigurationError, AIUpstreamError):
            parsed = None

        if parsed is not None:
            risk = parsed.get("risk")
            if isinstance(risk, str):
                risk = risk.strip().lower() == "true"
            if isinstance(risk, bool):
                if risk:
                    return {"risk": True, "risk_source": "ai"}
                category = str(parsed.get("category") or "").strip().lower()
                if category in VALID_CATEGORIES:
                    triage_category = category

    return {
        "risk": False,
        "risk_source": "none",
        "triage_category": triage_category,
    }


def emergency_node(state: ChatState) -> dict[str, Any]:
    # Câu cố định, không sinh bởi AI.
    return {
        "reply": EMERGENCY_MESSAGE,
        "output_type": "emergency",
        "emergency": True,
    }


def classify_node(state: ChatState) -> dict[str, Any]:
    if state.get("mode") == "mindmap":
        return {"category": "mindmap"}

    triage_category = state.get("triage_category")
    if triage_category in VALID_CATEGORIES:
        return {"category": triage_category}

    messages = state.get("messages") or []
    last_text = messages[-1].get("content", "") if messages else ""
    return {"category": _heuristic_category(last_text)}


def counsel_node(state: ChatState) -> dict[str, Any]:
    category = state.get("category", "general")
    if category == "out_of_scope":
        return {
            "reply": OUT_OF_SCOPE_REPLY,
            "output_type": "out_of_scope",
            "emergency": False,
        }

    scenario = SCENARIO_PROMPTS.get(category, SCENARIO_PROMPTS["general"])
    llm = _make_llm(temperature=0.35, max_tokens=520)
    history = _to_langchain_messages(state.get("messages") or [])
    prompt_messages: list[Any] = [
        SystemMessage(content=f"{SYSTEM_PROMPT}\n\n{scenario}"),
        *history,
    ]
    reply = _invoke(llm, prompt_messages)
    return {
        "reply": reply,
        "output_type": "counsel",
        "emergency": False,
    }


def mindmap_node(state: ChatState) -> dict[str, Any]:
    messages = state.get("messages") or []
    topic = messages[-1].get("content", "") if messages else ""

    def fallback_or_error(*, upstream: bool) -> dict[str, Any]:
        curated = _pick_curated_mindmap(topic)
        if curated is not None:
            return {
                "mindmap": curated,
                "mindmap_source": "curated",
                "reply": (
                    f"Mình đã chuẩn bị sơ đồ “{curated['title']}” để bạn dễ nhớ hơn. "
                    "Bạn có thể phóng to hoặc tải ảnh."
                ),
                "output_type": "mindmap",
                "emergency": False,
            }
        if not _looks_in_domain_topic(topic):
            return {
                "reply": OUT_OF_SCOPE_REPLY,
                "output_type": "out_of_scope",
                "emergency": False,
            }
        if not _llm_configured() and not upstream:
            raise AIConfigurationError("AI chưa được cấu hình.")
        raise AIUpstreamError("Không tạo được sơ đồ tư duy lúc này.")

    if not _llm_configured():
        return fallback_or_error(upstream=False)

    llm = _make_llm(temperature=0.2, max_tokens=720)
    history = _to_langchain_messages(messages)
    prompt_messages: list[Any] = [
        SystemMessage(content=MINDMAP_PROMPT),
        *history,
    ]
    try:
        raw = _invoke(llm, prompt_messages)
    except AIUpstreamError:
        return fallback_or_error(upstream=True)

    parsed = _parse_json_object(raw)
    sanitized = _sanitize_mindmap(parsed)

    if sanitized == "out_of_scope":
        return {
            "reply": OUT_OF_SCOPE_REPLY,
            "output_type": "out_of_scope",
            "emergency": False,
        }
    if isinstance(sanitized, dict):
        return {
            "mindmap": sanitized,
            "mindmap_source": "ai",
            "reply": (
                f"Mình đã vẽ sơ đồ “{sanitized['title']}” để bạn dễ nhớ hơn. "
                "Bạn có thể phóng to hoặc tải ảnh."
            ),
            "output_type": "mindmap",
            "emergency": False,
        }

    # AI trả JSON hỏng hoặc không vượt bước kiểm tra: ưu tiên sơ đồ đã kiểm duyệt.
    return fallback_or_error(upstream=True)


def format_node(state: ChatState) -> dict[str, Any]:
    output_type = state.get("output_type", "counsel")
    emergency = bool(state.get("emergency", False))

    if output_type == "emergency":
        return {
            "reply": EMERGENCY_MESSAGE,
            "output_type": "emergency",
            "emergency": True,
        }

    reply = _normalize_reply(state.get("reply", ""))
    if output_type in {"counsel", "mindmap"}:
        reply = _trim_reply(reply, 1500)
        reply = append_closing_line(reply)
    elif not reply:
        reply = OUT_OF_SCOPE_REPLY

    return {
        "reply": reply,
        "output_type": output_type,
        "emergency": emergency,
    }


def _route_after_safety(state: ChatState) -> str:
    return "emergency" if state.get("risk") else "classify"


def _route_after_classify(state: ChatState) -> str:
    return "mindmap" if state.get("category") == "mindmap" else "counsel"


def _build_graph():
    builder = StateGraph(ChatState)
    builder.add_node("safety_check", safety_check_node)
    builder.add_node("classify", classify_node)
    builder.add_node("counsel", counsel_node)
    builder.add_node("mindmap", mindmap_node)
    builder.add_node("emergency", emergency_node)
    builder.add_node("format", format_node)

    builder.add_edge(START, "safety_check")
    builder.add_conditional_edges(
        "safety_check",
        _route_after_safety,
        {"emergency": "emergency", "classify": "classify"},
    )
    builder.add_conditional_edges(
        "classify",
        _route_after_classify,
        {"counsel": "counsel", "mindmap": "mindmap"},
    )
    builder.add_edge("counsel", "format")
    builder.add_edge("mindmap", "format")
    builder.add_edge("emergency", "format")
    builder.add_edge("format", END)
    return builder.compile()


CHAT_GRAPH = _build_graph()


def run_chat(messages: list[dict[str, str]], mode: str = "auto") -> dict[str, Any]:
    """Chạy graph và trả về đúng cấu trúc mà endpoint /api/chat công bố."""
    result = CHAT_GRAPH.invoke({"messages": messages, "mode": mode})
    output: dict[str, Any] = {
        "reply": result.get("reply", ""),
        "type": result.get("output_type", "counsel"),
        "emergency": bool(result.get("emergency", False)),
    }
    if isinstance(result.get("mindmap"), dict):
        output["mindmap"] = result["mindmap"]
        if result.get("mindmap_source") in {"ai", "curated"}:
            output["source"] = result["mindmap_source"]
    return output

/**
 * Giao tiếp với /api/chat và tạo các phần tử tin nhắn.
 *
 * Quy tắc bảo mật:
 * - Chỉ lấy role + content gửi lên API, không gửi mindmap/emergency đã lưu.
 * - Không console.log nội dung tin nhắn.
 * - Nội dung AI được escape trước khi chèn HTML.
 */

const HISTORY_LIMIT = 10;
const TIMEOUT_MS = 40000;

export const MAX_MESSAGE_CHARS = 1500;

export class ApiError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

/**
 * Gửi N tin gần nhất lên backend. Trả về:
 * { reply, type, emergency, mindmap, source }
 */
export async function requestReply(messages, mode = "auto", externalSignal) {
  const recent = messages.slice(-HISTORY_LIMIT).map((message) => ({
    role: message.role,
    content: message.content,
  }));

  const controller = new AbortController();
  let timedOut = false;

  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);

  const handleExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      window.clearTimeout(timeoutId);
      throw new ApiError("aborted");
    }
    externalSignal.addEventListener("abort", handleExternalAbort, { once: true });
  }

  let response;
  try {
    response = await window.fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: recent, mode }),
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });
  } catch {
    if (externalSignal?.aborted) throw new ApiError("aborted");
    if (timedOut) throw new ApiError("timeout");
    throw new ApiError("network");
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", handleExternalAbort);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const code =
      data && typeof data.code === "string" && data.code ? data.code : "upstream_error";
    throw new ApiError(code, response.status);
  }

  if (
    !data ||
    typeof data !== "object" ||
    typeof data.reply !== "string" ||
    !data.reply.trim()
  ) {
    throw new ApiError("invalid_response", response.status);
  }

  return {
    reply: data.reply,
    type: typeof data.type === "string" ? data.type : "counsel",
    emergency: data.emergency === true,
    mindmap:
      data.mindmap && typeof data.mindmap === "object" && !Array.isArray(data.mindmap)
        ? data.mindmap
        : null,
    source: typeof data.source === "string" ? data.source : null,
  };
}

export function friendlyErrorText(error) {
  const code = error instanceof ApiError ? error.code : "unknown";
  const copy = {
    not_configured:
      "Mình chưa được kết nối với AI nên chưa thể trả lời đầy đủ. Bạn thử lại sau nhé.",
    upstream_error:
      "Mình chưa kết nối được với AI lúc này. Bạn thử lại sau một chút nhé.",
    timeout: "Mình mất hơi lâu để trả lời. Bạn thử lại nhé.",
    network: "Mình chưa gửi được tin nhắn. Có vẻ kết nối đang gián đoạn.",
    invalid_response: "Mình nhận được câu trả lời chưa hợp lệ. Bạn thử lại nhé.",
    message_too_long: "Tin nhắn dài quá mức. Bạn chia nhỏ ra và gửi lại nhé.",
    invalid_request: "Tin nhắn chưa hợp lệ. Bạn thử gửi lại nhé.",
    payload_too_large: "Nội dung gửi lên quá lớn. Bạn thử gửi ngắn hơn nhé.",
  };

  return (
    (copy[code] || "Mình chưa xử lý được tin nhắn lúc này. Bạn thử lại nhé.") +
    "\n\nNếu bạn đang gặp nguy hiểm, hãy gọi 111 hoặc 113 ngay."
  );
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

function formatInline(text) {
  // text đã được escape. Chỉ mở khóa **đậm** và số điện thoại an toàn.
  return text
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\b(111|113|115)\b/g, '<a class="inline-phone" href="tel:$1">$1</a>');
}

/**
 * Chuyển lời nhắc dạng văn bản thành HTML an toàn:
 * hỗ trợ đoạn văn, gạch đầu dòng, danh sách số, **đậm**.
 * Không hỗ trợ link ngoài, hình ảnh hay HTML tùy ý từ AI.
 */
export function renderReplyHtml(text) {
  const source = String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (!source) return "";

  const lines = escapeHtml(source).split("\n");
  let html = "";
  let paragraph = [];
  let listType = null;
  let listItems = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html += `<p>${paragraph.map(formatInline).join("<br>")}</p>`;
    paragraph = [];
  };

  const flushList = () => {
    if (!listType || !listItems.length) {
      listType = null;
      listItems = [];
      return;
    }
    html += `<${listType}>${listItems
      .map((item) => `<li>${formatInline(item)}</li>`)
      .join("")}</${listType}>`;
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    const cleanLine = line.replace(/^#{1,6}\s+/, "");
    const bullet = cleanLine.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (listType !== "ul") {
        flushList();
        listType = "ul";
      }
      listItems.push(bullet[1]);
      continue;
    }

    const numbered = cleanLine.match(/^\d+[.)]\s+(.+)$/);
    if (numbered) {
      flushParagraph();
      if (listType !== "ol") {
        flushList();
        listType = "ol";
      }
      listItems.push(numbered[1]);
      continue;
    }

    flushList();
    paragraph.push(cleanLine);
  }

  flushParagraph();
  flushList();

  return html || `<p>${formatInline(escapeHtml(source))}</p>`;
}

function createAvatar() {
  const avatar = document.createElement("span");
  avatar.className = "message-avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.innerHTML =
    '<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true"><use href="#i-mark"></use></svg>';
  return avatar;
}

export function createUserMessageElement(content) {
  const article = document.createElement("article");
  article.className = "message message--user";

  const main = document.createElement("div");
  main.className = "message-main";

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";
  bubble.textContent = content;

  main.append(bubble);
  article.append(main);
  return article;
}

function createEmergencyCard() {
  const card = document.createElement("div");
  card.className = "emergency-card";
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", "Liên hệ hỗ trợ khẩn cấp");
  card.innerHTML = `
    <p class="emergency-card__label">
      <svg class="icon" aria-hidden="true"><use href="#i-phone"></use></svg>
      Hỗ trợ khẩn cấp
    </p>
    <p class="emergency-card__title">Bạn không cần tự xử lý chuyện này một mình.</p>
    <div class="emergency-calls">
      <a class="emergency-call" href="tel:111">
        <b>111</b><span>Bảo vệ trẻ em</span>
      </a>
      <a class="emergency-call" href="tel:113">
        <b>113</b><span>Công an</span>
      </a>
      <a class="emergency-call" href="tel:115">
        <b>115</b><span>Cấp cứu</span>
      </a>
    </div>
    <p class="emergency-card__line">
      Hãy nói với người lớn mà bạn tin tưởng: bố mẹ, thầy cô chủ nhiệm, cán bộ tâm lý học đường.
    </p>
  `;
  return card;
}

export function createAssistantMessageElement(message, { onOpenMindmap } = {}) {
  const article = document.createElement("article");
  article.className = message.emergency
    ? "message message--assistant message--emergency"
    : "message message--assistant";

  const main = document.createElement("div");
  main.className = "message-main";

  const author = document.createElement("p");
  author.className = "message-author";
  author.textContent = "Bạn Đồng Hành";

  const stack = document.createElement("div");
  stack.className = "message-stack";

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";
  bubble.innerHTML = renderReplyHtml(message.content);
  stack.append(bubble);

  if (message.emergency) {
    stack.append(createEmergencyCard());
  }

  if (
    message.mindmap &&
    typeof message.mindmap === "object" &&
    typeof message.mindmap.title === "string" &&
    Array.isArray(message.mindmap.branches)
  ) {
    const mapButton = document.createElement("button");
    mapButton.type = "button";
    mapButton.className = "mindmap-button";
    mapButton.setAttribute(
      "aria-label",
      `Mở sơ đồ tư duy: ${message.mindmap.title}`
    );
    mapButton.innerHTML =
      '<svg class="icon" aria-hidden="true"><use href="#i-map"></use></svg><span></span>';
    mapButton.querySelector("span").textContent = "Mở sơ đồ tư duy";
    mapButton.addEventListener("click", () => {
      if (typeof onOpenMindmap === "function") onOpenMindmap(message.mindmap);
    });
    stack.append(mapButton);
  }

  main.append(author, stack);
  article.append(createAvatar(), main);
  return article;
}

export function createErrorElement(message, onRetry) {
  const article = document.createElement("article");
  article.className = "message message--assistant message--error";

  const main = document.createElement("div");
  main.className = "message-main";

  const author = document.createElement("p");
  author.className = "message-author";
  author.textContent = "Bạn Đồng Hành";

  const card = document.createElement("div");
  card.className = "error-card";
  card.setAttribute("role", "alert");

  const title = document.createElement("p");
  title.className = "error-card__title";
  title.innerHTML =
    '<svg class="icon" aria-hidden="true"><use href="#i-warning"></use></svg><span>Mình chưa gửi được tin nhắn.</span>';

  const text = document.createElement("p");
  text.className = "error-card__text";
  text.textContent = message;

  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "retry-button";
  retry.innerHTML =
    '<svg class="icon" aria-hidden="true"><use href="#i-retry"></use></svg><span>Thử lại</span>';
  retry.addEventListener("click", () => {
    if (typeof onRetry === "function") onRetry();
  });

  card.append(title, text, retry);
  main.append(author, card);
  article.append(createAvatar(), main);
  return article;
}

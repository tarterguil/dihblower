/**
 * Lưu trữ cục bộ của Bạn Đồng Hành.
 *
 * Mọi nội dung trò chuyện chỉ nằm trong localStorage của trình duyệt trên
 * thiết bị người dùng. Không có lời gọi mạng nào ở file này.
 */

const STORAGE_KEY = "bdh.conversations.v1";
const INTRO_KEY = "bdh.intro.v1";

const MAX_CONVERSATIONS = 80;
const MAX_MESSAGES_PER_CONVERSATION = 300;
const MAX_MESSAGE_CHARS = 6000;

function safeRead(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWrite(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Trình duyệt có thể chặn localStorage; không cần làm gì thêm.
  }
}

export function createId() {
  if (typeof window !== "undefined" && window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function cleanText(value, maxChars) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxChars);
}

function sanitizeMindmap(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = cleanText(raw.title, 120);
  if (!title || !Array.isArray(raw.branches)) return null;

  const branches = raw.branches
    .slice(0, 6)
    .map((branch) => {
      if (!branch || typeof branch !== "object") return null;
      const label = cleanText(branch.label, 100);
      const children = Array.isArray(branch.children)
        ? branch.children
            .slice(0, 5)
            .map((child) => cleanText(child, 160))
            .filter(Boolean)
        : [];
      if (!label || !children.length) return null;
      return {
        label,
        color: cleanText(branch.color, 20) || "blue",
        children,
      };
    })
    .filter(Boolean);

  if (!branches.length) return null;
  return { title, branches };
}

function sanitizeMessage(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.role !== "user" && raw.role !== "assistant") return null;
  if (typeof raw.content !== "string") return null;

  const content = raw.content.slice(0, MAX_MESSAGE_CHARS);
  if (!content.trim()) return null;

  const message = {
    id: typeof raw.id === "string" && raw.id ? raw.id : createId(),
    role: raw.role,
    content,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
  };

  if (raw.role === "assistant") {
    if (typeof raw.type === "string") message.type = raw.type.slice(0, 40);
    if (raw.emergency === true) message.emergency = true;

    const mindmap = sanitizeMindmap(raw.mindmap);
    if (mindmap) message.mindmap = mindmap;
  }

  return message;
}

function sanitizeConversation(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!Array.isArray(raw.messages)) return null;

  const messages = raw.messages
    .slice(-MAX_MESSAGES_PER_CONVERSATION)
    .map(sanitizeMessage)
    .filter(Boolean);

  if (!messages.length) return null;

  const createdAt = Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now();
  const updatedAt = Number.isFinite(Number(raw.updatedAt))
    ? Number(raw.updatedAt)
    : messages[messages.length - 1].createdAt || createdAt;

  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : createId(),
    title: cleanText(raw.title, 120) || "Cuộc trò chuyện",
    createdAt,
    updatedAt,
    messages: messages.slice(-MAX_MESSAGES_PER_CONVERSATION),
  };
}

function emptyState() {
  return { conversations: [], activeId: null };
}

function loadState() {
  const raw = safeRead(STORAGE_KEY);
  if (!raw) return emptyState();

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.conversations)) return emptyState();

    const conversations = parsed.conversations
      .slice(0, MAX_CONVERSATIONS)
      .map(sanitizeConversation)
      .filter(Boolean);

    const activeId =
      typeof parsed.activeId === "string" &&
      conversations.some((conversation) => conversation.id === parsed.activeId)
        ? parsed.activeId
        : null;

    return { conversations, activeId };
  } catch {
    return emptyState();
  }
}

function saveState(state) {
  if (!state || !Array.isArray(state.conversations)) return false;

  const sorted = [...state.conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CONVERSATIONS);

  const payload = {
    conversations: sorted,
    activeId:
      state.activeId && sorted.some((conversation) => conversation.id === state.activeId)
        ? state.activeId
        : null,
  };

  return safeWrite(STORAGE_KEY, JSON.stringify(payload));
}

function clearConversations() {
  safeRemove(STORAGE_KEY);
}

function isIntroSeen() {
  return safeRead(INTRO_KEY) === "1";
}

function markIntroSeen() {
  safeWrite(INTRO_KEY, "1");
}

export const storage = {
  loadState,
  saveState,
  clearConversations,
  isIntroSeen,
  markIntroSeen,
};

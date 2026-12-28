/**
 * Bạn Đồng Hành — điều khiển giao diện.
 *
 * Toàn bộ lịch sử nằm trong localStorage. Không ghi nội dung tin nhắn vào
 * console. Khi API lỗi, người dùng vẫn thấy khung 111/113/115 cố định.
 */

import { storage, createId } from "./storage.js";
import { firebase } from "./firebase.js";
import {
  MAX_MESSAGE_CHARS,
  requestReply,
  friendlyErrorText,
  createUserMessageElement,
  createAssistantMessageElement,
  createErrorElement,
} from "./chat.js";
import { MindmapViewer } from "./mindmap.js";

const STARTERS = [
  {
    id: "bullied",
    icon: "😟",
    tone: "blue",
    title: "Mình đang bị bắt nạt",
    hint: "Mình muốn được nghe và tìm cách an toàn.",
    text: "Mình đang bị bắt nạt.",
    mode: "auto",
  },
  {
    id: "witness",
    icon: "👀",
    tone: "violet",
    title: "Mình thấy bạn bị bắt nạt",
    hint: "Mình muốn giúp bạn ấy mà chưa biết làm sao.",
    text: "Mình thấy một bạn bị bắt nạt. Mình muốn giúp bạn ấy.",
    mode: "auto",
  },
  {
    id: "cyber",
    icon: "📱",
    tone: "teal",
    title: "Bị nói xấu trên mạng",
    hint: "Bị nhắn tin, bình luận hoặc đăng bài làm mình tổn thương.",
    text: "Mình đang bị nói xấu trên mạng.",
    mode: "auto",
  },
  {
    id: "who-to-tell",
    icon: "🗣️",
    tone: "amber",
    title: "Nên nói với ai?",
    hint: "Mình chưa biết mở lời với ai và nói thế nào.",
    text: "Mình nên nói với ai? Mình chưa biết mở lời thế nào.",
    mode: "auto",
  },
  {
    id: "mindmap",
    icon: "🗺️",
    tone: "rose",
    title: "Mind map: các dạng bạo lực",
    hint: "Nhìn một lần để dễ nhớ hơn.",
    text: "Vẽ cho mình mind map về các dạng bạo lực học đường.",
    mode: "mindmap",
  },
  {
    id: "help-now",
    icon: "🆘",
    tone: "warm",
    title: "Cần giúp ngay",
    hint: "Mình đang không an toàn hoặc cần người lớn ngay.",
    text: "Mình cần giúp ngay. Mình đang không an toàn.",
    mode: "auto",
    urgent: true,
  },
];

const dom = {
  sidebar: document.getElementById("sidebar"),
  sidebarClose: document.getElementById("sidebarClose"),
  sidebarScrim: document.getElementById("sidebarScrim"),
  newChatButton: document.getElementById("newChatButton"),
  historyList: document.getElementById("historyList"),
  historyEmpty: document.getElementById("historyEmpty"),
  historyCount: document.getElementById("historyCount"),
  clearAllButton: document.getElementById("clearAllButton"),
  workspace: document.getElementById("workspace"),
  menuButton: document.getElementById("menuButton"),
  conversationTitle: document.getElementById("conversationTitle"),
  safetyStrip: document.getElementById("safetyStrip"),
  welcome: document.getElementById("welcome"),
  starterGrid: document.getElementById("starterGrid"),
  messages: document.getElementById("messages"),
  typingIndicator: document.getElementById("typingIndicator"),
  thread: document.getElementById("thread"),
  composerForm: document.getElementById("composerForm"),
  composerInput: document.getElementById("composerInput"),
  sendButton: document.getElementById("sendButton"),
  liveStatus: document.getElementById("liveStatus"),
  toast: document.getElementById("toast"),
  introDialog: document.getElementById("introDialog"),
  introAccept: document.getElementById("introAccept"),
  infoDialog: document.getElementById("infoDialog"),
  infoDeleteButton: document.getElementById("infoDeleteButton"),
  pickerDialog: document.getElementById("mindmapPickerDialog"),
  confirmDialog: document.getElementById("confirmDialog"),
  confirmTitle: document.getElementById("confirmTitle"),
  confirmMessage: document.getElementById("confirmMessage"),
  confirmOk: document.getElementById("confirmOk"),
  confirmCancel: document.getElementById("confirmCancel"),
  authDialog: document.getElementById("authDialog"),
  authModeLogin: document.getElementById("authModeLogin"),
  authModeRegister: document.getElementById("authModeRegister"),
  authGoogleButton: document.getElementById("authGoogleButton"),
  authEmailForm: document.getElementById("authEmailForm"),
  authEmail: document.getElementById("authEmail"),
  authPassword: document.getElementById("authPassword"),
  authLoginButton: document.getElementById("authLoginButton"),
  authError: document.getElementById("authError"),
  authRegisterForm: document.getElementById("authRegisterForm"),
  authRegEmail: document.getElementById("authRegEmail"),
  authRegPassword: document.getElementById("authRegPassword"),
  authRegisterButton: document.getElementById("authRegisterButton"),
  authRegError: document.getElementById("authRegError"),
  authSwitchRegister: document.getElementById("authSwitchRegister"),
  authSwitchLogin: document.getElementById("authSwitchLogin"),
  sidebarAuthButton: document.getElementById("sidebarAuthButton"),
  sidebarAuthButton2: document.getElementById("sidebarAuthButton2"),
  sidebarAuthLabel: document.getElementById("sidebarAuthLabel"),
  sidebarAuthLabel2: document.getElementById("sidebarAuthLabel2"),
  authButtonTop: document.getElementById("authButtonTop"),
  authLabelTop: document.getElementById("authLabelTop"),
};

const desktopQuery = window.matchMedia("(min-width: 1040px)");

let appState = storage.loadState();
let pendingByConversation = new Map();
let failureByConversation = new Map();
let confirmCallback = null;
let storageWarningShown = false;
let safetyAlertTimer = null;
let toastTimer = null;
let toastHideTimer = null;
let announceTimer = null;
let composing = false;
let authUser = null;
let firebaseSyncEnabled = false;

const mindmapViewer = new MindmapViewer(document.getElementById("mindmapDialog"));

/* ==========================================================================
   Tiện ích
   ========================================================================== */

function normalizeForMatch(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function inferMode(text, requestedMode = "auto") {
  if (requestedMode === "mindmap") return "mindmap";
  if (requestedMode !== "auto") return "auto";
  return /\b(?:mind\s*map|so\s*do\s*tu\s*duy)\b/.test(normalizeForMatch(text))
    ? "mindmap"
    : "auto";
}

function titleFromText(text) {
  const single = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!single) return "Cuộc trò chuyện";

  let title = single;
  const mapTopic = single.match(
    /(?:mind\s*map|sơ\s*đồ\s*tư\s*duy|so\s*do\s*tu\s*duy)\s*(?:về|ve)?\s*(.+)$/iu
  );
  if (mapTopic && mapTopic[1]) {
    title = `Mind map: ${mapTopic[1]}`;
  }

  title = title.replace(/[\s.!?…]+$/u, "").trim() || single;
  const maxChars = 48;
  return title.length > maxChars ? `${title.slice(0, maxChars - 1).trimEnd()}…` : title;
}

function formatHistoryTime(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";

  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Hôm qua";

  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  }
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function findConversation(id) {
  return appState.conversations.find((conversation) => conversation.id === id) || null;
}

function getActiveConversation() {
  return appState.activeId ? findConversation(appState.activeId) : null;
}

function persist() {
  const ok = storage.saveState(appState);
  if (!ok && !storageWarningShown) {
    storageWarningShown = true;
    showToast(
      "Trình duyệt không cho lưu lịch sử. Cuộc trò chuyện vẫn dùng được nhưng sẽ mất khi tải lại."
    );
  }
  return ok;
}

function announce(text) {
  if (!dom.liveStatus) return;
  window.clearTimeout(announceTimer);
  dom.liveStatus.textContent = "";
  announceTimer = window.setTimeout(() => {
    dom.liveStatus.textContent = text;
  }, 40);
}

function showToast(message, duration = 3600) {
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastHideTimer);
  dom.toast.textContent = message;
  dom.toast.hidden = false;
  window.requestAnimationFrame(() => dom.toast.classList.add("is-visible"));
  toastTimer = window.setTimeout(() => {
    dom.toast.classList.remove("is-visible");
    toastHideTimer = window.setTimeout(() => {
      dom.toast.hidden = true;
    }, 220);
  }, duration);
}

function highlightSafety() {
  dom.safetyStrip.classList.add("is-alert");
  window.clearTimeout(safetyAlertTimer);
  safetyAlertTimer = window.setTimeout(() => {
    dom.safetyStrip.classList.remove("is-alert");
  }, 9000);
}

/* ==========================================================================
   Sidebar
   ========================================================================== */

function isSidebarOpen() {
  return document.body.classList.contains("sidebar-open");
}

function setWorkspaceInert(value) {
  if (value) {
    dom.workspace.setAttribute("inert", "");
  } else {
    dom.workspace.removeAttribute("inert");
  }
}

function openSidebar() {
  if (desktopQuery.matches || isSidebarOpen()) return;
  document.body.classList.add("sidebar-open");
  dom.menuButton.setAttribute("aria-expanded", "true");
  setWorkspaceInert(true);
  window.requestAnimationFrame(() => {
    dom.sidebarClose.focus({ preventScroll: true });
  });
}

function closeSidebar({ returnFocus = true } = {}) {
  if (!isSidebarOpen()) return;
  document.body.classList.remove("sidebar-open");
  dom.menuButton.setAttribute("aria-expanded", "false");
  setWorkspaceInert(false);
  if (returnFocus && !desktopQuery.matches) {
    window.requestAnimationFrame(() => {
      dom.menuButton.focus({ preventScroll: true });
    });
  }
}

function getFocusable(root) {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "textarea:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");
  return [...root.querySelectorAll(selector)].filter(
    (element) =>
      !element.hasAttribute("hidden") &&
      element.getClientRects().length > 0 &&
      window.getComputedStyle(element).visibility !== "hidden"
  );
}

function trapSidebarFocus(event) {
  if (!isSidebarOpen()) return;
  const focusable = getFocusable(dom.sidebar);
  if (!focusable.length) return;

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function handleDocumentKeydown(event) {
  if (event.key === "Escape" && isSidebarOpen() && !document.querySelector("dialog[open]")) {
    closeSidebar();
    return;
  }
  if (event.key === "Tab") {
    trapSidebarFocus(event);
  }
}

/* ==========================================================================
   Lịch sử trò chuyện
   ========================================================================== */

function renderHistory() {
  const sorted = [...appState.conversations].sort((a, b) => b.updatedAt - a.updatedAt);
  const previouslyFocused = dom.historyList.contains(document.activeElement)
    ? document.activeElement
    : null;
  const focusId = previouslyFocused?.getAttribute("data-conv-id");
  const focusAction = previouslyFocused?.getAttribute("data-conv-action");
  const scrollTop = dom.historyList.parentElement?.scrollTop || 0;

  dom.historyList.replaceChildren();
  dom.historyList.hidden = sorted.length === 0;
  dom.historyEmpty.hidden = sorted.length > 0;
  dom.historyCount.textContent = sorted.length ? String(sorted.length) : "";

  for (const conversation of sorted) {
    const item = document.createElement("div");
    item.className = "conv-item";
    const isActive = conversation.id === appState.activeId;
    if (isActive) item.classList.add("is-active");

    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "conv-open";
    openButton.setAttribute("data-conv-id", conversation.id);
    openButton.setAttribute("data-conv-action", "open");
    openButton.title = conversation.title;
    if (isActive) openButton.setAttribute("aria-current", "true");

    const title = document.createElement("span");
    title.className = "conv-title";
    title.textContent = conversation.title || "Cuộc trò chuyện";

    const time = document.createElement("span");
    time.className = "conv-time";
    time.textContent = formatHistoryTime(conversation.updatedAt);

    openButton.append(title, time);
    openButton.addEventListener("click", () => {
      openConversation(conversation.id);
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "conv-delete";
    deleteButton.setAttribute("data-conv-id", conversation.id);
    deleteButton.setAttribute("data-conv-action", "delete");
    deleteButton.setAttribute(
      "aria-label",
      `Xóa cuộc trò chuyện: ${conversation.title || "Cuộc trò chuyện"}`
    );
    deleteButton.title = "Xóa cuộc trò chuyện";
    deleteButton.innerHTML =
      '<svg class="icon" aria-hidden="true"><use href="#i-trash"></use></svg>';
    deleteButton.addEventListener("click", (event) => {
      event.stopPropagation();
      requestDeleteConversation(conversation);
    });

    item.append(openButton, deleteButton);
    dom.historyList.appendChild(item);
  }

  if (dom.historyList.parentElement) {
    dom.historyList.parentElement.scrollTop = scrollTop;
  }

  if (focusId && focusAction) {
    const selector = `[data-conv-id="${window.CSS?.escape ? window.CSS.escape(focusId) : focusId}"][data-conv-action="${focusAction}"]`;
    const replacement = dom.historyList.querySelector(selector);
    if (replacement) {
      replacement.focus({ preventScroll: true });
    }
  }
}

/* ==========================================================================
   Firebase Auth
   ========================================================================== */

function updateAuthUI() {
  const loggedIn = Boolean(authUser);
  const label = loggedIn
    ? (authUser.displayName || authUser.email || "Đã đăng nhập")
    : "Đăng nhập";
  dom.sidebarAuthLabel.textContent = label;
  dom.sidebarAuthLabel2.textContent = label;
  dom.authLabelTop.textContent = label;
}

function hideAuthError(el) { el.hidden = true; el.textContent = ""; }

function showAuthError(el, msg) { el.textContent = msg; el.hidden = false; }

function authErrorMessage(error) {
  const code = error?.code || "";
  const map = {
    "auth/user-not-found": "Email này chưa được đăng ký.",
    "auth/wrong-password": "Sai mật khẩu. Thử lại nhé.",
    "auth/invalid-credential": "Email hoặc mật khẩu không đúng.",
    "auth/email-already-in-use": "Email này đã được dùng rồi. Bạn thử đăng nhập nhé.",
    "auth/weak-password": "Mật khẩu phải có ít nhất 6 ký tự.",
    "auth/too-many-requests": "Thử lại sau một lúc nhé.",
    "auth/invalid-email": "Email không hợp lệ.",
    "auth/popup-closed-by-user": "",
    "auth/cancelled-popup-request": "",
  };
  return map[code] || "Có lỗi xảy ra. Bạn thử lại nhé.";
}

async function handleSignIn(user) {
  authUser = user;
  updateAuthUI();
  dom.authDialog.close();
  if (!user) return;

  try {
    const remote = await firebase.loadConversationsFromFirestore();
    if (remote.length > 0) {
      for (const rc of remote) {
        const local = appState.conversations.find((c) => c.id === rc.id);
        if (!local) {
          appState.conversations.push(rc);
        } else if (rc.updatedAt > local.updatedAt) {
          Object.assign(local, rc);
        }
      }
      appState.conversations.sort((a, b) => b.updatedAt - a.updatedAt);
      persist();
      renderHistory();
      renderActiveConversation();
      showToast("Đã đồng bộ lịch sử từ đám mây.");
    }
  } catch { /* Lỗi không đồng bộ */ }

  firebaseSyncEnabled = true;
  for (const c of appState.conversations) {
    await firebase.saveConversationToFirestore(c);
  }
}

function syncActiveToFirestore() {
  if (!authUser || !firebaseSyncEnabled) return;
  const active = getActiveConversation();
  if (active) firebase.saveConversationToFirestore(active);
}

function openAuthDialog() {
  if (authUser) {
    firebase.signOutUser();
    showToast("Đã đăng xuất.");
    return;
  }
  dom.authModeLogin.hidden = false;
  dom.authModeRegister.hidden = true;
  hideAuthError(dom.authError);
  hideAuthError(dom.authRegError);
  dom.authEmail.value = "";
  dom.authPassword.value = "";
  dom.authRegEmail.value = "";
  dom.authRegPassword.value = "";
  dom.authDialog.showModal();
}

/* ==========================================================================
   Khu vực trò chuyện
   ========================================================================== */

function currentPending(conversation) {
  return (conversation && pendingByConversation.get(conversation.id)) || null;
}

function updateComposerState() {
  const active = getActiveConversation();
  const pending = Boolean(currentPending(active));
  const hasText = dom.composerInput.value.trim().length > 0;
  dom.sendButton.disabled = pending || !hasText;
  dom.sendButton.setAttribute("aria-busy", pending ? "true" : "false");
}

function scrollThreadToLatest({ typing = false } = {}) {
  window.requestAnimationFrame(() => {
    if (dom.welcome.hidden === false) {
      dom.thread.scrollTop = 0;
      return;
    }

    const last = dom.messages.lastElementChild;
    if (typing || !last) {
      dom.thread.scrollTop = dom.thread.scrollHeight;
      return;
    }

    const threadRect = dom.thread.getBoundingClientRect();
    const messageRect = last.getBoundingClientRect();
    const isAssistant = last.classList.contains("message--assistant");
    const fits = messageRect.height <= dom.thread.clientHeight - 48;

    // Câu trả lời dài hơn khung nhìn: đưa phần mở đầu lên trước để học sinh
    // đọc từ đầu, thay vì nhảy thẳng xuống cuối và bỏ lỡ lời thấu cảm.
    if (isAssistant && !fits) {
      const offset = messageRect.top - threadRect.top;
      dom.thread.scrollTop = Math.max(0, dom.thread.scrollTop + offset - 16);
    } else {
      dom.thread.scrollTop = dom.thread.scrollHeight;
    }
  });
}

function renderActiveConversation() {
  const active = getActiveConversation();
  const title = active?.title || "Bắt đầu khi bạn sẵn sàng";
  dom.conversationTitle.textContent = title;
  dom.conversationTitle.title = title;

  const showMessages = Boolean(active && active.messages.length > 0);

  if (!showMessages) {
    dom.welcome.hidden = false;
    dom.messages.hidden = true;
    dom.messages.replaceChildren();
    dom.messages.setAttribute("aria-busy", "false");
    dom.typingIndicator.hidden = true;
    updateComposerState();
    scrollThreadToLatest();
    return;
  }

  dom.welcome.hidden = true;
  dom.messages.hidden = false;

  const fragment = document.createDocumentFragment();
  for (const message of active.messages) {
    if (message.role === "assistant") {
      fragment.append(
        createAssistantMessageElement(message, {
          onOpenMindmap: (mindmap) => openMindmap(mindmap),
        })
      );
    } else {
      fragment.append(createUserMessageElement(message.content));
    }
  }

  const failure = failureByConversation.get(active.id);
  if (failure) {
    fragment.append(
      createErrorElement(failure.message, () => retryConversation(active.id))
    );
  }

  dom.messages.replaceChildren(fragment);
  const pending = currentPending(active);
  dom.messages.setAttribute("aria-busy", pending ? "true" : "false");
  dom.typingIndicator.hidden = !pending;
  updateComposerState();
  scrollThreadToLatest({ typing: Boolean(pending) });
}

function openConversation(id) {
  const conversation = findConversation(id);
  if (!conversation) return;
  appState.activeId = id;
  persist();
  renderHistory();
  renderActiveConversation();
  closeSidebar();
}

function startNewConversation() {
  appState.activeId = null;
  persist();
  renderHistory();
  renderActiveConversation();
  closeSidebar();
  if (desktopQuery.matches) {
    dom.composerInput.focus({ preventScroll: true });
  }
}

function buildStarters() {
  const fragment = document.createDocumentFragment();

  for (const starter of STARTERS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = starter.urgent ? "starter starter--urgent" : "starter";
    button.setAttribute("data-tone", starter.tone);

    const icon = document.createElement("span");
    icon.className = "starter-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = starter.icon;

    const copy = document.createElement("span");
    copy.className = "starter-copy";

    const title = document.createElement("span");
    title.className = "starter-title";
    title.textContent = starter.title;

    const hint = document.createElement("span");
    hint.className = "starter-hint";
    hint.textContent = starter.hint;

    copy.append(title, hint);
    button.append(icon, copy);
    button.addEventListener("click", () => {
      sendUserMessage(starter.text, { mode: starter.mode });
    });
    fragment.append(button);
  }

  dom.starterGrid.replaceChildren(fragment);
}

function openMindmap(mindmap) {
  const opened = mindmapViewer.open(mindmap);
  if (!opened) {
    showToast("Sơ đồ này chưa hiển thị được. Bạn thử tạo lại nhé.");
  }
}

/* ==========================================================================
   Gửi tin nhắn
   ========================================================================== */

function startReplyRequest(conversation, mode) {
  const controller = new AbortController();
  pendingByConversation.set(conversation.id, { controller, mode });

  void (async () => {
    try {
      const reply = await requestReply(conversation.messages, mode, controller.signal);

      const latest = findConversation(conversation.id);
      if (!latest) return;
      if (pendingByConversation.get(conversation.id)?.controller !== controller) return;

      const assistantMessage = {
        id: createId(),
        role: "assistant",
        content: reply.reply,
        createdAt: Date.now(),
        type: reply.type,
        emergency: reply.emergency,
      };
      if (reply.mindmap) assistantMessage.mindmap = reply.mindmap;

      latest.messages.push(assistantMessage);
      latest.updatedAt = Date.now();
      pendingByConversation.delete(conversation.id);
      failureByConversation.delete(conversation.id);
      persist();
      renderHistory();

      if (appState.activeId === conversation.id) {
        renderActiveConversation();
        if (reply.emergency) {
          highlightSafety();
          announce("Mình đã hiển thị hỗ trợ khẩn cấp.");
        } else if (reply.mindmap) {
          announce("Mình đã tạo sơ đồ tư duy.");
          openMindmap(reply.mindmap);
        } else {
          announce("Mình đã trả lời.");
        }
      }
    } catch (error) {
      if (error?.code === "aborted") {
        if (pendingByConversation.get(conversation.id)?.controller === controller) {
          pendingByConversation.delete(conversation.id);
          if (appState.activeId === conversation.id) {
            renderActiveConversation();
          }
        }
        return;
      }

      const latest = findConversation(conversation.id);
      if (!latest) return;
      if (pendingByConversation.get(conversation.id)?.controller !== controller) return;

      pendingByConversation.delete(conversation.id);
      failureByConversation.set(conversation.id, {
        mode,
        message: friendlyErrorText(error),
      });

      if (appState.activeId === conversation.id) {
        renderActiveConversation();
        announce("Chưa gửi được tin nhắn. Bạn có thể thử lại.");
      }
    }
  })();
}

function sendUserMessage(rawText, { mode = "auto" } = {}) {
  const content = String(rawText ?? "").trim();
  if (!content) return;
  if (content.length > MAX_MESSAGE_CHARS) {
    showToast("Tin nhắn dài quá. Bạn chia nhỏ tin nhắn ra nhé.");
    return;
  }

  let conversation = getActiveConversation();
  if (!conversation) {
    conversation = {
      id: createId(),
      title: titleFromText(content),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    appState.conversations.unshift(conversation);
    appState.activeId = conversation.id;
  }

  if (pendingByConversation.has(conversation.id)) return;

  if (!conversation.title) {
    conversation.title = titleFromText(content);
  }

  conversation.messages.push({
    id: createId(),
    role: "user",
    content,
    createdAt: Date.now(),
  });
  conversation.updatedAt = Date.now();
  failureByConversation.delete(conversation.id);
  persist();

  // Đồng bộ lên Firestore (nếu đã đăng nhập)
  if (authUser && firebaseSyncEnabled) {
    const timer = window.setTimeout(() => {
      window.clearTimeout(timer);
      syncActiveToFirestore();
    }, 2000);
  }

  const effectiveMode = inferMode(content, mode);
  startReplyRequest(conversation, effectiveMode);
  renderHistory();
  renderActiveConversation();
  announce("Mình đang lắng nghe.");
}

function retryConversation(conversationId) {
  const conversation = findConversation(conversationId);
  const failure = failureByConversation.get(conversationId);
  if (!conversation || !failure || pendingByConversation.has(conversationId)) return;

  failureByConversation.delete(conversationId);
  startReplyRequest(conversation, failure.mode);
  if (appState.activeId === conversationId) {
    renderActiveConversation();
  }
  announce("Mình đang thử lại.");
}

/* ==========================================================================
   Xóa lịch sử
   ========================================================================== */

function openConfirm({ title, message, confirmLabel = "Xóa", onConfirm }) {
  dom.confirmTitle.textContent = title;
  dom.confirmMessage.textContent = message;
  dom.confirmOk.textContent = confirmLabel;
  confirmCallback = onConfirm;
  if (!dom.confirmDialog.open) {
    dom.confirmDialog.showModal();
    dom.confirmCancel.focus({ preventScroll: true });
  }
}

function requestDeleteConversation(conversation) {
  openConfirm({
    title: "Xóa cuộc trò chuyện này?",
    message: `“${conversation.title || "Cuộc trò chuyện"}” sẽ bị xóa khỏi thiết bị này. Không thể khôi phục.`,
    confirmLabel: "Xóa cuộc trò chuyện",
    onConfirm: () => deleteConversation(conversation.id),
  });
}

function requestDeleteAll() {
  openConfirm({
    title: "Xóa tất cả lịch sử?",
    message:
      "Toàn bộ cuộc trò chuyện đang lưu trên thiết bị này sẽ bị xóa. Không thể khôi phục.",
    confirmLabel: "Xóa tất cả",
    onConfirm: deleteAllConversations,
  });
}

function moveFocusAfterDelete() {
  window.setTimeout(() => {
    if (desktopQuery.matches) {
      dom.composerInput.focus({ preventScroll: true });
    } else if (isSidebarOpen()) {
      dom.newChatButton.focus({ preventScroll: true });
    }
  }, 0);
}

function deleteConversation(conversationId) {
  const index = appState.conversations.findIndex(
    (conversation) => conversation.id === conversationId
  );
  if (index === -1) return;

  const pending = pendingByConversation.get(conversationId);
  if (pending) {
    pending.controller.abort();
    pendingByConversation.delete(conversationId);
  }
  failureByConversation.delete(conversationId);

  appState.conversations.splice(index, 1);
  if (appState.activeId === conversationId) {
    appState.activeId = null;
  }
  persist();
  if (authUser) firebase.deleteConversationFromFirestore(conversationId);
  renderHistory();
  renderActiveConversation();
  showToast("Đã xóa cuộc trò chuyện.");
  moveFocusAfterDelete();
}

function deleteAllConversations() {
  for (const { controller } of pendingByConversation.values()) {
    controller.abort();
  }
  pendingByConversation = new Map();
  failureByConversation = new Map();
  appState = { conversations: [], activeId: null };
  storage.clearConversations();
  if (authUser) firebase.deleteAllConversationsFromFirestore();
  renderHistory();
  renderActiveConversation();
  showToast("Đã xóa toàn bộ lịch sử trò chuyện.");
  moveFocusAfterDelete();
}

/* ==========================================================================
   Hộp thoại
   ========================================================================== */

function closeDialogsBeforeOpen() {
  if (isSidebarOpen()) {
    closeSidebar({ returnFocus: false });
  }
}

function openInfoDialog() {
  closeDialogsBeforeOpen();
  if (!dom.infoDialog.open) dom.infoDialog.showModal();
}

function openMindmapPicker() {
  closeDialogsBeforeOpen();
  if (!dom.pickerDialog.open) dom.pickerDialog.showModal();
}

/* ==========================================================================
   Ô nhập
   ========================================================================== */

function autoResizeComposer() {
  const input = dom.composerInput;
  input.style.height = "auto";
  const maxHeight = 140;
  const nextHeight = Math.min(input.scrollHeight, maxHeight);
  input.style.height = `${Math.max(nextHeight, 44)}px`;
  input.style.overflowY = input.scrollHeight > maxHeight ? "auto" : "hidden";
}

function handleComposerSubmit(event) {
  event.preventDefault();
  const text = dom.composerInput.value.trim();
  if (!text) return;

  const active = getActiveConversation();
  if (active && pendingByConversation.has(active.id)) return;

  if (text.length > MAX_MESSAGE_CHARS) {
    showToast("Tin nhắn dài quá. Bạn chia nhỏ tin nhắn ra nhé.");
    return;
  }

  dom.composerInput.value = "";
  autoResizeComposer();
  updateComposerState();
  sendUserMessage(text, { mode: "auto" });
}

function handleComposerKeydown(event) {
  if (event.key !== "Enter") return;
  if (event.isComposing || composing) return;
  if (event.shiftKey) return;
  const pointerIsCoarse = window.matchMedia("(pointer: coarse)").matches;
  if (pointerIsCoarse) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  event.preventDefault();
  dom.composerForm.requestSubmit();
}

/* ==========================================================================
   Gắn sự kiện
   ========================================================================== */

function bindEvents() {
  dom.composerForm.addEventListener("submit", handleComposerSubmit);
  dom.composerInput.addEventListener("input", () => {
    autoResizeComposer();
    updateComposerState();
  });
  dom.composerInput.addEventListener("keydown", handleComposerKeydown);
  dom.composerInput.addEventListener("compositionstart", () => {
    composing = true;
  });
  dom.composerInput.addEventListener("compositionend", () => {
    composing = false;
  });

  dom.menuButton.addEventListener("click", openSidebar);
  dom.sidebarClose.addEventListener("click", () => closeSidebar());
  dom.sidebarScrim.addEventListener("click", () => closeSidebar());
  dom.newChatButton.addEventListener("click", startNewConversation);
  dom.clearAllButton.addEventListener("click", requestDeleteAll);

  document.addEventListener("keydown", handleDocumentKeydown);
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => {
      button.closest("dialog")?.close();
    });
  });

  dom.introAccept.addEventListener("click", () => dom.introDialog.close("accept"));
  dom.introDialog.addEventListener("close", () => {
    storage.markIntroSeen();
  });

  document.querySelectorAll("[data-open-info]").forEach((button) => {
    button.addEventListener("click", openInfoDialog);
  });
  document.querySelectorAll("[data-open-mindmap]").forEach((button) => {
    button.addEventListener("click", openMindmapPicker);
  });

  dom.infoDeleteButton.addEventListener("click", () => {
    dom.infoDialog.close();
    requestDeleteAll();
  });

  document.querySelectorAll("[data-map-topic]").forEach((button) => {
    button.addEventListener("click", () => {
      const prompt = button.getAttribute("data-map-prompt") || "";
      button.closest("dialog")?.close();
      if (prompt) sendUserMessage(prompt, { mode: "mindmap" });
    });
  });

  document.querySelectorAll("[data-quick-exit]").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      window.location.replace(link.href);
    });
  });

  // Bấm hộp xác nhận
  dom.confirmCancel.addEventListener("click", () => {
    confirmCallback = null;
    dom.confirmDialog.close("cancel");
  });
  dom.confirmOk.addEventListener("click", () => {
    const callback = confirmCallback;
    confirmCallback = null;
    dom.confirmDialog.close("confirm");
    if (callback) callback();
  });
  dom.confirmDialog.addEventListener("close", () => {
    if (dom.confirmDialog.returnValue !== "confirm") confirmCallback = null;
  });

  // Bấm ra ngoài hộp thoại để đóng (trừ hộp xác nhận thì coi như hủy).
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      if (dialog === dom.confirmDialog) {
        confirmCallback = null;
        dialog.close("cancel");
      } else {
        dialog.close();
      }
    });
  });

  desktopQuery.addEventListener("change", () => {
    if (desktopQuery.matches && isSidebarOpen()) {
      closeSidebar({ returnFocus: false });
    }
  });

  // ========================================================================
  // Auth events
  // ========================================================================

  const authTriggers = [dom.sidebarAuthButton, dom.sidebarAuthButton2, dom.authButtonTop].filter(Boolean);
  authTriggers.forEach((btn) => btn.addEventListener("click", openAuthDialog));

  dom.authGoogleButton.addEventListener("click", async () => {
    dom.authGoogleButton.disabled = true;
    dom.authGoogleButton.textContent = "Đang kết nối...";
    try {
      const user = await firebase.signInGoogle();
      await handleSignIn(user);
    } catch (e) {
      const msg = authErrorMessage(e);
      if (msg) showAuthError(dom.authError, msg);
    } finally {
      dom.authGoogleButton.disabled = false;
      dom.authGoogleButton.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-google"></use></svg> Đăng nhập bằng Google';
    }
  });

  dom.authEmailForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAuthError(dom.authError);
    dom.authLoginButton.disabled = true;
    dom.authLoginButton.textContent = "Đang đăng nhập...";
    try {
      const user = await firebase.signInEmail(dom.authEmail.value.trim(), dom.authPassword.value);
      await handleSignIn(user);
    } catch (error) {
      showAuthError(dom.authError, authErrorMessage(error));
    } finally {
      dom.authLoginButton.disabled = false;
      dom.authLoginButton.textContent = "Đăng nhập";
    }
  });

  dom.authRegisterForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAuthError(dom.authRegError);
    dom.authRegisterButton.disabled = true;
    dom.authRegisterButton.textContent = "Đang tạo...";
    try {
      const user = await firebase.signUpEmail(dom.authRegEmail.value.trim(), dom.authRegPassword.value);
      await handleSignIn(user);
    } catch (error) {
      showAuthError(dom.authRegError, authErrorMessage(error));
    } finally {
      dom.authRegisterButton.disabled = false;
      dom.authRegisterButton.textContent = "Tạo tài khoản";
    }
  });

  dom.authSwitchRegister.addEventListener("click", () => {
    dom.authModeLogin.hidden = true;
    dom.authModeRegister.hidden = false;
    hideAuthError(dom.authError);
    hideAuthError(dom.authRegError);
  });

  dom.authSwitchLogin.addEventListener("click", () => {
    dom.authModeLogin.hidden = false;
    dom.authModeRegister.hidden = true;
    hideAuthError(dom.authError);
    hideAuthError(dom.authRegError);
  });

  // Auth state persistence
  firebase.onAuthChange((user) => {
    if (!user && authUser) {
      authUser = null;
      firebaseSyncEnabled = false;
      updateAuthUI();
    } else if (user && !authUser) {
      authUser = user;
      updateAuthUI();
      handleSignIn(user);
    }
  });
}

function init() {
  buildStarters();
  bindEvents();
  renderHistory();
  renderActiveConversation();
  autoResizeComposer();

  if (!storage.isIntroSeen()) {
    dom.introDialog.showModal();
  }
}

init();

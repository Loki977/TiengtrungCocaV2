import {
  formatLocalKnowledgeResult,
  isDirectLookup,
  loadLocalKnowledge,
  normalizeChineseQuery,
  searchLocalKnowledge,
  toAiContext
} from './ai-chat-knowledge.js';

const HISTORY_KEY = 'cc_ai_chat_history_v1';
const CACHE_KEY = 'cc_ai_chat_cache_v1';
const USAGE_KEY = 'cc_ai_chat_usage_v1';
const THEME_KEY = 'cc_ai_chat_theme';
const MAX_HISTORY = 30;
const MAX_HISTORY_BYTES = 60_000;
const MAX_CACHE_ITEMS = 20;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAILY_LIMIT = 20;
const MAX_INPUT_LENGTH = 1_500;
const MOBILE_QUERY = '(max-width: 899px)';
const SUGGESTIONS = ['Tra từ 认识', 'Sửa câu 我很喜欢学习汉语', 'Giải thích ngữ pháp 把', 'Tìm bài học HSK 1'];
const mascotFolder = new URL('../images/brand/', import.meta.url);
function mascotPicture() {
  return `<picture class="cc-ai-mascot">
    <source media="(prefers-reduced-motion: reduce)" srcset="${mascotFolder}coca-assistant-still.webp">
    <source media="${MOBILE_QUERY}" srcset="${mascotFolder}coca-assistant-small.webp">
    <img src="${mascotFolder}coca-assistant.webp" alt="" decoding="async">
  </picture>`;
}

const state = {
  history: [],
  processing: false,
  controller: null,
  abortReason: '',
  lastFocused: null,
  storageAvailable: true,
  messageDraft: null,
  usageReserved: false,
  vipUnlimited: false
};

let launcher;
let panel;
let messages;
let input;
let sendButton;
let stopButton;
let clearButton;
let closeButton;
let statusText;
let sourceText;
let quotaText;

function safeRead(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch (_) {
    state.storageAvailable = false;
    return fallback;
  }
}

function safeWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (_) {
    state.storageAvailable = false;
    return false;
  }
}

export function clearStoredConversation(storage) {
  try {
    const target = storage || globalThis.localStorage;
    if (!target || typeof target.removeItem !== 'function') return false;
    target.removeItem(HISTORY_KEY);
    target.removeItem(CACHE_KEY);
    return true;
  } catch (_) {
    return false;
  }
}

function todayKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getUsage() {
  const saved = safeRead(USAGE_KEY, null);
  if (!saved || saved.day !== todayKey()) {
    return { day: todayKey(), used: 0, limit: DEFAULT_DAILY_LIMIT, serverRemaining: null, resetAt: null };
  }
  return {
    day: saved.day,
    used: Math.max(0, Number(saved.used) || 0),
    limit: Math.max(1, Number(saved.limit) || DEFAULT_DAILY_LIMIT),
    serverRemaining: Number.isFinite(saved.serverRemaining) ? Math.max(0, saved.serverRemaining) : null,
    resetAt: typeof saved.resetAt === 'string' ? saved.resetAt : null
  };
}

function remainingAiUses() {
  const usage = getUsage();
  const localRemaining = Math.max(0, usage.limit - usage.used);
  return usage.serverRemaining === null ? localRemaining : Math.min(localRemaining, usage.serverRemaining);
}

function syncVipUnlimited() {
  state.vipUnlimited = Boolean(window.CCFirebase?.vip?.isVerifiedActive?.());
  updateQuota();
  return state.vipUnlimited;
}

function reserveAiUse(meta = {}) {
  if (state.usageReserved) return;
  if (meta.unlimited === true) {
    state.vipUnlimited = true;
    updateQuota();
    return;
  }
  state.usageReserved = true;
  const usage = getUsage();
  if (Number.isFinite(meta.limit)) usage.limit = Math.max(1, Number(meta.limit));
  usage.used += 1;
  if (Number.isFinite(meta.remaining)) usage.serverRemaining = Math.max(0, Number(meta.remaining));
  if (typeof meta.resetAt === 'string') usage.resetAt = meta.resetAt;
  safeWrite(USAGE_KEY, usage);
  updateQuota();
}

function setServerLimit(meta = {}) {
  if (meta.unlimited === true) {
    state.vipUnlimited = true;
    updateQuota();
    return;
  }
  if (!Number.isFinite(meta.remaining)) return;
  const usage = getUsage();
  if (Number.isFinite(meta.limit)) usage.limit = Math.max(1, Number(meta.limit));
  usage.serverRemaining = Math.max(0, Number(meta.remaining));
  if (typeof meta.resetAt === 'string') usage.resetAt = meta.resetAt;
  safeWrite(USAGE_KEY, usage);
  updateQuota();
}

function updateQuota() {
  if (!quotaText) return;
  if (state.vipUnlimited) {
    quotaText.textContent = 'Không giới hạn lượt AI · VIP';
    return;
  }
  quotaText.textContent = `${remainingAiUses()}/${getUsage().limit} lượt AI hôm nay`;
}

function loadHistory() {
  const saved = safeRead(HISTORY_KEY, []);
  state.history = (Array.isArray(saved) ? saved : [])
    .filter((item) => ['user', 'assistant'].includes(item?.role) && typeof item?.content === 'string')
    .map((item) => ({
      role: item.role,
      content: item.content.slice(0, 8_000),
      sources: validSources(item.sources),
      source: ['local', 'ai', 'cache', 'policy', 'site'].includes(item.source) ? item.source : '',
      createdAt: Number(item.createdAt) || Date.now()
    }))
    .slice(-MAX_HISTORY);
}

function saveHistory() {
  state.history = state.history.slice(-MAX_HISTORY);
  let serialized = JSON.stringify(state.history);
  while (serialized.length > MAX_HISTORY_BYTES && state.history.length > 2) {
    state.history.shift();
    serialized = JSON.stringify(state.history);
  }
  safeWrite(HISTORY_KEY, state.history);
}

function addHistory(message) {
  state.history.push({ ...message, createdAt: message.createdAt || Date.now() });
  saveHistory();
}

function hashText(value) {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) hash = ((hash << 5) + hash) ^ value.charCodeAt(index);
  return (hash >>> 0).toString(36);
}

function normalizedCacheKey(message, context) {
  const contextIds = context.map((item) => item.id || `${item.kind}:${item.hanzi || item.title || ''}`).join('|');
  return `cam-v1:${hashText(`${normalizeChineseQuery(message)}\n${contextIds}`)}`;
}

function getCachedAnswer(key) {
  const now = Date.now();
  const entries = safeRead(CACHE_KEY, []);
  if (!Array.isArray(entries)) return null;
  const valid = entries.filter((item) => item?.key && item?.answer && now - Number(item.createdAt) < CACHE_TTL_MS).slice(-MAX_CACHE_ITEMS);
  if (valid.length !== entries.length) safeWrite(CACHE_KEY, valid);
  return valid.find((item) => item.key === key) || null;
}

function cacheAnswer(key, answer, sources) {
  if (!key || !answer) return;
  const now = Date.now();
  const entries = safeRead(CACHE_KEY, []);
  const valid = (Array.isArray(entries) ? entries : [])
    .filter((item) => item?.key !== key && item?.answer && now - Number(item.createdAt) < CACHE_TTL_MS)
    .slice(-(MAX_CACHE_ITEMS - 1));
  valid.push({ key, answer: answer.slice(0, 12_000), sources, createdAt: now });
  safeWrite(CACHE_KEY, valid);
}

export function cleanAssistantText(value) {
  return String(value ?? '')
    .replace(/\*+/g, '')
    .replace(/_{2,}/g, '')
    .replace(/`{1,3}/g, '')
    .replace(/^(?:#{1,6})\s+/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function ensureStyles() {
  if (document.querySelector('link[data-cc-ai-chat-style]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../css/ai-chat.css?v=cam-thu-ky-1', import.meta.url).href;
  link.dataset.ccAiChatStyle = 'true';
  document.head.appendChild(link);
}

function sourceLabel(source) {
  if (source === 'local') return 'Tàng Thư nội bộ';
  if (source === 'site') return 'Thông tin website';
  if (source === 'cache' || source === 'ai') return '';
  if (source === 'policy') return 'Bảo vệ an toàn';
  return '';
}

function scrollMessages() {
  requestAnimationFrame(() => {
    messages.scrollTop = messages.scrollHeight;
  });
}

function validSources(sources) {
  if (!Array.isArray(sources)) return [];
  const links = new Map();
  for (const item of sources) {
    if (typeof item?.url !== 'string' || typeof item.title !== 'string') continue;
    if (!/^\/(?:[a-z0-9-]+\.html)?(?:[?#][^\s\\]*)?$/i.test(item.url) || item.url.length > 500) continue;
    if (links.size < 4 && !links.has(item.url)) links.set(item.url, { url: item.url, title: item.title.slice(0, 140) });
  }
  return [...links.values()];
}

function librarySources(results) {
  return results.filter((item) => item.exact).slice(0, 3).map((item) => {
    const tab = item.kind === 'grammar' ? 'grammar' : item.kind === 'idiom' ? 'idioms' : 'dictionary';
    const value = tab === 'dictionary' ? item.hanzi : item.id.slice(2);
    return { title: `${item.title || item.hanzi} · Tàng Thư Các`, url: `/vocabulary.html?q=${encodeURIComponent(value)}#${tab}` };
  });
}

function renderSources(row, sources) {
  const items = validSources(sources);
  if (!items.length) return;
  const links = document.createElement('nav');
  links.className = 'cc-ai-chat__sources';
  links.setAttribute('aria-label', 'Mở kiến thức liên quan');
  for (const source of items) {
    const anchor = document.createElement('a');
    anchor.href = source.url;
    anchor.textContent = source.title;
    links.appendChild(anchor);
  }
  row.appendChild(links);
}

function messageElement(message, options = {}) {
  const row = document.createElement('article');
  row.className = `cc-ai-chat__message cc-ai-chat__message--${message.role}`;
  const bubble = document.createElement('div');
  bubble.className = 'cc-ai-chat__bubble';
  bubble.textContent = message.role === 'assistant' ? cleanAssistantText(message.content) : message.content;
  row.appendChild(bubble);
  renderSources(row, message.sources);

  const meta = document.createElement('div');
  meta.className = 'cc-ai-chat__message-meta';
  const label = document.createElement('span');
  label.textContent = message.role === 'user' ? 'Bạn' : sourceLabel(message.source);
  if (label.textContent) meta.appendChild(label);
  if (message.role === 'assistant' && options.copy !== false) {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'cc-ai-chat__copy';
    copy.textContent = 'Sao chép';
    copy.setAttribute('aria-label', 'Sao chép câu trả lời');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(bubble.textContent || '');
        copy.textContent = 'Đã chép';
        window.setTimeout(() => { copy.textContent = 'Sao chép'; }, 1200);
      } catch (_) {
        copy.textContent = 'Không chép được';
      }
    });
    meta.appendChild(copy);
  }
  row.appendChild(meta);
  messages.appendChild(row);
  scrollMessages();
  return { row, bubble, label };
}

function renderHistory() {
  messages.textContent = '';
  if (!state.history.length) {
    messageElement({
      role: 'assistant',
      source: '',
      content: 'Chào bạn, mình là Cam thư ký! 🍊 Mình có thể tra từ, sửa câu, giải thích ngữ pháp hoặc tìm bài học HSK. Bạn muốn bắt đầu từ đâu?'
    }, { copy: false });
    return;
  }
  state.history.forEach((item) => messageElement(item));
}

function setStatus(text, source = '') {
  statusText.textContent = text;
  sourceText.textContent = source || (state.storageAvailable ? 'Sẵn sàng hỗ trợ' : 'Lịch sử cục bộ đang bị trình duyệt chặn');
}

function setProcessing(processing) {
  state.processing = processing;
  input.disabled = processing;
  sendButton.disabled = processing || !input.value.trim();
  sendButton.hidden = processing;
  stopButton.hidden = !processing;
  stopButton.disabled = !processing;
  clearButton.disabled = processing;
  panel.setAttribute('aria-busy', String(processing));
}

function autoResizeInput() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  sendButton.disabled = state.processing || !input.value.trim();
}

function syncLauncherOffset() {
  launcher.classList.toggle('has-global-fabs', Boolean(document.querySelector('.cc-home-fabs')));
}

function fitChatViewport() {
  if (panel.hidden || !matchMedia(MOBILE_QUERY).matches) return;
  const viewport = window.visualViewport;
  if (!viewport) return;
  panel.style.setProperty('--cc-ai-visible-height', Math.round(viewport.height) + 'px');
  panel.style.setProperty('--cc-ai-viewport-bottom', Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop)) + 'px');
  panel.toggleAttribute('data-short-viewport', viewport.height < 460);
  scrollMessages();
}

function openPanel() {
  if (!panel.hidden) return;
  state.lastFocused = document.activeElement;
  panel.hidden = false;
  panel.removeAttribute('inert');
  panel.setAttribute('aria-hidden', 'false');
  panel.setAttribute('aria-modal', String(matchMedia(MOBILE_QUERY).matches));
  launcher.setAttribute('aria-expanded', 'true');
  document.body.classList.add('cc-ai-chat-open');
  fitChatViewport();
  if (matchMedia(MOBILE_QUERY).matches) closeButton.focus({ preventScroll: true });
  else input.focus();
  scrollMessages();
  setStatus('Cam đang chuẩn bị…', 'Dữ liệu học tập chỉ tải khi bạn mở trợ lý');
  loadLocalKnowledge()
    .then(() => setStatus('Sẵn sàng hỗ trợ'))
    .catch(() => setStatus('AI vẫn sẵn sàng', 'Chưa tải được một phần dữ liệu học tập'));
}

function stopStreaming(reason = 'user') {
  if (!state.controller) return;
  state.abortReason = reason;
  state.controller.abort();
}

function closePanel() {
  if (state.processing) stopStreaming('close');
  panel.hidden = true;
  panel.setAttribute('aria-hidden', 'true');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('inert', '');
  launcher.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('cc-ai-chat-open');
  state.lastFocused?.focus?.();
}

function createTypingMessage() {
  const draft = messageElement({ role: 'assistant', source: 'ai', content: '' }, { copy: false });
  draft.bubble.innerHTML = '<span class="cc-ai-chat__typing" aria-label="Trợ lý đang nhập"><i></i><i></i><i></i></span>';
  return draft;
}

function friendlyFetchError(error) {
  if (error?.name === 'AbortError') return '';
  if (!navigator.onLine) return 'Bạn đang mất kết nối mạng. Một số dữ liệu đã tải trước đó vẫn có thể tra cứu được.';
  return error?.message || 'Trợ lý AI hiện đang bận hoặc đã hết lượt miễn phí. Tra cứu trực tiếp dữ liệu website vẫn hoạt động.';
}

async function readNdjson(response, onEvent) {
  const reader = response.body?.getReader?.();
  if (!reader) throw new Error('Trình duyệt không đọc được luồng trả lời.');
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      let event;
      try { event = JSON.parse(line); } catch (_) { continue; }
      onEvent(event);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) {
    let event;
    try { event = JSON.parse(buffer); } catch (_) { event = null; }
    if (event) onEvent(event);
  }
}

async function requestAi(message, results, cacheKey) {
  state.controller = new AbortController();
  state.abortReason = '';
  state.usageReserved = false;
  const draft = createTypingMessage();
  state.messageDraft = draft;
  let answer = '';
  let completed = false;
  let responseSource = 'ai';
  let sources = [];

  try {
    const previousHistory = state.history.slice(0, -1).slice(-8).map((item) => ({
      role: item.role,
      content: item.content.slice(0, 900)
    }));
    const headers = { 'Content-Type': 'application/json' };
    const currentUser = window.CCFirebase?.getCurrentUser?.();
    if (currentUser?.getIdToken) {
      try {
        const token = await currentUser.getIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch (_) {}
    }
    const response = await fetch('/api/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        message,
        surface: 'coca',
        history: previousHistory,
        context: toAiContext(results, 8)
      }),
      signal: state.controller.signal
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      if (response.status === 429) {
        const usage = getUsage();
        usage.serverRemaining = 0;
        usage.resetAt = payload?.error?.resetAt || usage.resetAt;
        safeWrite(USAGE_KEY, usage);
        updateQuota();
      }
      throw new Error(payload?.error?.message || 'Trợ lý AI hiện chưa sẵn sàng. Tra cứu trực tiếp dữ liệu website vẫn hoạt động.');
    }

    await readNdjson(response, (event) => {
      if (event.event === 'meta') {
        responseSource = event.source || 'ai';
        if (event.unlimited === true) state.vipUnlimited = true;
        if (responseSource === 'ai') reserveAiUse(event);
        const status = 'Cam đang trả lời…';
        setStatus(responseSource === 'policy' ? 'Yêu cầu được xử lý an toàn' : status, sourceLabel(responseSource));
      } else if (event.event === 'delta' && typeof event.text === 'string') {
        answer += event.text;
        draft.bubble.textContent = cleanAssistantText(answer);
        draft.label.textContent = sourceLabel(responseSource);
        scrollMessages();
      } else if (event.event === 'done') {
        completed = true;
        sources = validSources(event.sources);
        setServerLimit(event);
      } else if (event.event === 'error') {
        throw new Error(event.message || 'Luồng trả lời bị gián đoạn.');
      }
    });
    answer = cleanAssistantText(answer);
    if (!completed || !answer) throw new Error('Luồng trả lời kết thúc sớm. Hãy thử lại.');
    draft.bubble.textContent = answer;
    if (responseSource === 'ai') sources = validSources([...sources, ...librarySources(results)]);
    renderSources(draft.row, sources);

    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.className = 'cc-ai-chat__copy';
    copyButton.textContent = 'Sao chép';
    copyButton.setAttribute('aria-label', 'Sao chép câu trả lời');
    copyButton.addEventListener('click', async () => {
      await navigator.clipboard?.writeText(answer);
      copyButton.textContent = 'Đã chép';
      window.setTimeout(() => { copyButton.textContent = 'Sao chép'; }, 1200);
    });
    draft.row.querySelector('.cc-ai-chat__message-meta')?.appendChild(copyButton);
    addHistory({ role: 'assistant', content: answer, source: responseSource, sources });
    if (responseSource === 'ai') cacheAnswer(cacheKey, answer, sources);
    setStatus('Sẵn sàng hỗ trợ', sourceLabel(responseSource));
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    if (aborted) {
      if (answer) draft.bubble.textContent = `${answer}\n\n(Đã dừng trả lời.)`;
      else draft.row.remove();
      setStatus('Đã dừng trả lời', 'Phần trả lời dở không được lưu vào cache');
    } else {
      const messageText = friendlyFetchError(error);
      draft.bubble.textContent = messageText;
      draft.label.textContent = 'Thông báo';
      renderSources(draft.row, librarySources(results));
      setStatus('Sẵn sàng tra cứu nội bộ', 'AI tạm thời không khả dụng');
    }
  } finally {
    state.controller = null;
    state.messageDraft = null;
    setProcessing(false);
    if (!panel.hidden) input.focus();
  }
}

async function handleMessage(rawMessage) {
  const message = String(rawMessage || '').trim();
  if (!message || state.processing) return;
  if (message.length > MAX_INPUT_LENGTH) {
    setStatus(`Câu hỏi tối đa ${MAX_INPUT_LENGTH} ký tự`, 'Hãy rút gọn nội dung');
    return;
  }

  input.value = '';
  autoResizeInput();
  addHistory({ role: 'user', content: message, source: '' });
  messageElement({ role: 'user', content: message, source: '' });
  setProcessing(true);
  setStatus('Đang tra dữ liệu website…', 'Ưu tiên dữ liệu có sẵn');

  let results = [];
  try {
    results = await searchLocalKnowledge(message, { limit: 8 });
  } catch (_) {
    setStatus('Chưa tải được dữ liệu học tập', 'Sẽ tiếp tục tra dữ liệu website');
  }

  if (isDirectLookup(message, results)) {
    const answer = formatLocalKnowledgeResult(results, { limit: 1 });
    const content = `Cam tìm thấy rồi nè ✨\n\n${answer}`;
    const result = { role: 'assistant', content, source: 'local', sources: librarySources(results.slice(0, 1)) };
    messageElement(result);
    addHistory(result);
    setStatus('Sẵn sàng hỗ trợ', 'Đã trả lời bằng Tàng Thư nội bộ · không dùng lượt AI');
    setProcessing(false);
    input.focus();
    return;
  }

  const key = normalizedCacheKey(message, results);
  const cached = getCachedAnswer(key);
  if (cached) {
    const result = { role: 'assistant', content: cached.answer, source: 'cache', sources: validSources(cached.sources) };
    messageElement(result);
    addHistory(result);
    setStatus('Sẵn sàng hỗ trợ', 'Đã dùng bản AI lưu gần đây · không dùng lượt mới');
    setProcessing(false);
    input.focus();
    return;
  }

  await requestAi(message, results, key);
}

function trapMobileFocus(event) {
  if (event.key !== 'Tab' || panel.hidden || !matchMedia(MOBILE_QUERY).matches) return;
  const focusable = [...panel.querySelectorAll(':is(button, select, textarea):not([disabled])')]
    .filter((element) => element.offsetParent !== null);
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

function bindEvents() {
  launcher.addEventListener('click', openPanel);
  window.visualViewport?.addEventListener('resize', fitChatViewport);
  window.visualViewport?.addEventListener('scroll', fitChatViewport);
  window.addEventListener('resize', fitChatViewport);
  closeButton.addEventListener('click', closePanel);
  stopButton.addEventListener('click', () => stopStreaming('user'));
  clearButton.addEventListener('click', () => {
    if (!window.confirm('Xóa toàn bộ hội thoại đã lưu trên trình duyệt này?')) return;
    state.history = [];
    if (!clearStoredConversation()) state.storageAvailable = false;
    renderHistory();
    setStatus('Đã xóa hội thoại', 'Cache câu trả lời AI cũng đã được xóa');
  });
  sendButton.addEventListener('click', () => handleMessage(input.value));
  input.addEventListener('input', autoResizeInput);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    handleMessage(input.value);
  });
  panel.querySelectorAll('[data-cc-ai-suggestion]').forEach((button) => {
    button.addEventListener('click', () => {
      const suggestion = button.dataset.ccAiSuggestion || '';
      input.value = suggestion;
      autoResizeInput();
      handleMessage(suggestion);
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) {
      event.preventDefault();
      closePanel();
      return;
    }
    trapMobileFocus(event);
  });
  window.addEventListener('pagehide', () => {
    if (state.processing) stopStreaming('close');
  });
  window.addEventListener('cc:auth-ready', syncVipUnlimited);
  window.addEventListener('cc:user-stats', syncVipUnlimited);
  window.addEventListener('cc-auth-state-changed', syncVipUnlimited);
}

function buildUi() {
  document.body.insertAdjacentHTML('beforeend', `
    <button class="cc-ai-chat-launcher" type="button" aria-label="Mở Cam thư ký" aria-expanded="false" aria-controls="ccAiChatPanel">
      ${mascotPicture()}
      <span class="cc-ai-chat-launcher__badge" aria-hidden="true"></span>
    </button>
    <section class="cc-ai-chat" id="ccAiChatPanel" role="dialog" aria-modal="false" aria-labelledby="ccAiChatTitle" aria-hidden="true" hidden inert>
      <header class="cc-ai-chat__header">
        <div class="cc-ai-chat__avatar" aria-hidden="true">${mascotPicture()}</div>
        <div class="cc-ai-chat__heading">
          <h2 id="ccAiChatTitle">Cam thư ký</h2>
          <p class="cc-ai-chat__status"><span class="cc-ai-chat__status-dot" aria-hidden="true"></span><span data-cc-ai-status>Sẵn sàng hỗ trợ</span></p>
        </div>
        <div class="cc-ai-chat__header-actions">
          <div class="cc-ai-chat__theme">
            <span class="cc-ai-chat__theme-swatch" aria-hidden="true"></span>
            <select data-cc-ai-theme aria-label="Màu khung trò chuyện" title="Đổi màu khung trò chuyện">
              <option value="gray">Ghi nhạt</option>
              <option value="slate">Xanh xám</option>
              <option value="sand">Kem ấm</option>
            </select>
          </div>
          <button class="cc-ai-chat__icon-button" type="button" data-cc-ai-clear aria-label="Xóa hội thoại" title="Xóa hội thoại">⌫</button>
          <button class="cc-ai-chat__icon-button" type="button" data-cc-ai-close aria-label="Đóng Cam thư ký" title="Đóng">✕</button>
        </div>
      </header>
      <div class="cc-ai-chat__meta" aria-live="polite">
        <span class="cc-ai-chat__source" data-cc-ai-source>Sẵn sàng hỗ trợ</span>
        <span class="cc-ai-chat__quota" data-cc-ai-quota></span>
      </div>
      <div class="cc-ai-chat__messages" data-cc-ai-messages role="log" aria-live="polite" aria-relevant="additions text"></div>
      <div class="cc-ai-chat__suggestions" aria-label="Câu hỏi gợi ý">
        ${SUGGESTIONS.map((suggestion) => `<button class="cc-ai-chat__suggestion" type="button" data-cc-ai-suggestion="${suggestion}">${suggestion}</button>`).join('')}
      </div>
      <div class="cc-ai-chat__composer-wrap">
        <div class="cc-ai-chat__composer">
          <label class="cc-ai-chat__sr-only" for="ccAiChatInput">Nhập câu hỏi tiếng Trung</label>
          <textarea class="cc-ai-chat__input" id="ccAiChatInput" maxlength="${MAX_INPUT_LENGTH}" rows="1" placeholder="Hỏi Cam thư ký…"></textarea>
          <button class="cc-ai-chat__send" type="button" data-cc-ai-send disabled aria-label="Gửi câu hỏi">Gửi</button>
          <button class="cc-ai-chat__stop" type="button" data-cc-ai-stop hidden aria-label="Dừng trả lời">Dừng</button>
        </div>
        <p class="cc-ai-chat__privacy">Không gửi thông tin cá nhân, mật khẩu, giấy tờ hoặc dữ liệu công việc nhạy cảm cho trợ lý AI.</p>
      </div>
    </section>`);

  launcher = document.querySelector('.cc-ai-chat-launcher');
  panel = document.getElementById('ccAiChatPanel');
  messages = panel.querySelector('[data-cc-ai-messages]');
  input = document.getElementById('ccAiChatInput');
  sendButton = panel.querySelector('[data-cc-ai-send]');
  stopButton = panel.querySelector('[data-cc-ai-stop]');
  clearButton = panel.querySelector('[data-cc-ai-clear]');
  closeButton = panel.querySelector('[data-cc-ai-close]');
  statusText = panel.querySelector('[data-cc-ai-status]');
  sourceText = panel.querySelector('[data-cc-ai-source]');
  quotaText = panel.querySelector('[data-cc-ai-quota]');

  const themeSelect = panel.querySelector('[data-cc-ai-theme]');
  themeSelect.value = safeRead(THEME_KEY, 'gray');
  if (!themeSelect.value) themeSelect.value = 'gray';
  panel.dataset.theme = themeSelect.value;
  themeSelect.addEventListener('change', () => {
    panel.dataset.theme = themeSelect.value;
    safeWrite(THEME_KEY, themeSelect.value);
  });
}

function initialize() {
  if (window.CCAIChat || document.querySelector('.cc-ai-chat-launcher')) return;
  if (window.CC_AI_CHAT_DISABLED === true || document.documentElement.dataset.aiChat === 'off') return;
  ensureStyles();
  loadHistory();
  buildUi();
  bindEvents();
  renderHistory();
  updateQuota();
  syncVipUnlimited();
  syncLauncherOffset();
  new MutationObserver(syncLauncherOffset).observe(document.body, { childList: true });
  window.CCAIChat = Object.freeze({ open: openPanel, close: closePanel, clear: () => clearButton.click() });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
}

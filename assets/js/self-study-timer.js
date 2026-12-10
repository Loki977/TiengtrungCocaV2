import { studyAccount } from './self-study-account.js?v=study-time-1';
import { selectedCamVolume } from './self-study-volumes.js';

const timer = document.getElementById('study-timer');
const meta = document.getElementById('study-meta');
const value = document.getElementById('study-time-value');
const status = document.getElementById('study-time-status');
const states = new Map();
const saveInterval = 60000;
const retryDelay = 15000;
const params = new URLSearchParams(location.search);
const volume = selectedCamVolume(params);
const book = volume ? 'cam' + volume : 'hsk6';

let firebase;
let user;
let resolved = false;
let current;

function formatTime(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const remainder = seconds % 60;
  return hours
    ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(remainder).padStart(2, '0')
    : String(minutes).padStart(2, '0') + ':' + String(remainder).padStart(2, '0');
}

function display() {
  if (!current) return;
  const total = current.savedMs + current.pendingMs + current.sendingMs;
  value.textContent = formatTime(total);
  status.parentElement.toggleAttribute('data-loading-time', Boolean(current.uid && !current.loaded));
  if (!current.uid) status.textContent = 'Đăng nhập để lưu';
  else if (!current.loaded) status.textContent = '';
  else if (current.error) status.textContent = 'Đang chờ đồng bộ';
  else status.textContent = document.visibilityState === 'visible' ? 'Đang tính' : 'Đã tạm dừng';
}

function sample() {
  if (!current || current.lastTick === null) return;
  const now = performance.now();
  current.pendingMs += Math.max(0, now - current.lastTick);
  current.lastTick = now;
}

function flush(state) {
  if (state?.saving) return state.flushPromise.then(() => flush(state));
  if (!state?.uid || !state.loaded || state.pendingMs < 1) return Promise.resolve();
  if (firebase?.auth.currentUser?.uid !== state.uid || Date.now() < state.retryAt) return;
  const amount = Math.floor(state.pendingMs);
  state.pendingMs -= amount;
  state.sendingMs = amount;
  state.saving = true;
  state.flushPromise = (async () => {
    try {
      const result = await state.account.updateLesson(state.lessonKey, record => ({
        ...record,
        studyTimeMs: Math.max(0, Number(record.studyTimeMs) || 0) + amount
      }));
      state.savedMs = Math.max(0, Number(result.lessons?.[state.lessonKey]?.studyTimeMs) || 0);
      state.error = false;
      state.retryAt = 0;
    } catch {
      state.pendingMs += amount;
      state.error = true;
      state.retryAt = Date.now() + retryDelay;
    } finally {
      state.sendingMs = 0;
      state.saving = false;
      if (current === state) display();
    }
  })();
  return state.flushPromise;
}

function loadTime(state) {
  if (state.loading) return state.loadPromise;
  if (state.loaded || !state.uid) return Promise.resolve();
  if (firebase?.auth.currentUser?.uid !== state.uid || Date.now() < state.retryAt) return Promise.resolve();
  state.loading = true;
  state.loadPromise = (async () => {
    try {
      const data = await state.account.readLesson(state.lessonKey);
      if (firebase.auth.currentUser?.uid !== state.uid) return;
      state.savedMs = Math.max(0, Number(data.studyTimeMs) || 0);
      state.loaded = true;
      state.error = false;
      state.retryAt = 0;
      void flush(state);
    } catch {
      state.error = true;
      state.retryAt = Date.now() + retryDelay;
    } finally {
      state.loading = false;
      if (current === state) display();
    }
  })();
  return state.loadPromise;
}

function activate() {
  const match = meta.textContent.match(/BÀI\s+(\d+)/i);
  if (!resolved || !match) return;
  const lessonKey = book + '-' + Number(match[1]);
  const uid = user?.uid || '';
  const stateKey = uid + '|' + lessonKey;
  if (current?.stateKey === stateKey) return;

  sample();
  if (current) {
    current.lastTick = null;
    void flush(current);
  }

  if (!states.has(stateKey)) {
    states.set(stateKey, {
      stateKey, lessonKey, uid,
      account: uid ? studyAccount(firebase, uid) : null,
      savedMs: 0, pendingMs: 0, sendingMs: 0,
      loaded: !uid, loading: false, saving: false, error: false, retryAt: 0, lastTick: null
    });
  }
  current = states.get(stateKey);
  if (uid) current.account = studyAccount(firebase, uid);
  current.lastTick = document.visibilityState === 'visible' ? performance.now() : null;
  timer.hidden = false;
  if (uid) void loadTime(current);
  display();
}

function tick() {
  if (!current) return;
  sample();
  if (current.error && !current.loaded) void loadTime(current);
  if (current.pendingMs >= saveInterval || current.error) void flush(current);
  display();
}

document.addEventListener('visibilitychange', () => {
  if (!current) return;
  if (document.visibilityState === 'hidden') {
    sample();
    current.lastTick = null;
    void flush(current);
  } else {
    current.lastTick = performance.now();
    if (current.error && !current.loaded) void loadTime(current);
    else void flush(current);
  }
  display();
});

window.addEventListener('pagehide', () => {
  sample();
  if (current) {
    current.lastTick = null;
    void flush(current);
  }
});
window.addEventListener('pageshow', () => {
  if (current && document.visibilityState === 'visible' && current.lastTick === null) {
    current.lastTick = performance.now();
  }
});

window.CCStudyTimer = {
  async flush() {
    sample();
    const state = current;
    if (!state?.uid) return;
    if (!state.loaded) await loadTime(state);
    if (state.saving) await state.flushPromise;
    await flush(state);
  }
};

new MutationObserver(activate).observe(meta, { childList: true, characterData: true, subtree: true });
setInterval(tick, 1000);

async function connect() {
  if (firebase) return;
  firebase = window.CCFirebase;
  if (!firebase) return;
  try {
    const { onAuthStateChanged } = await import('https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js');
    onAuthStateChanged(firebase.auth, next => {
      user = next;
      resolved = true;
      activate();
    });
  } catch {
    status.textContent = 'Chưa kết nối được tài khoản';
    timer.hidden = false;
  }
}

if (window.CCFirebase) void connect();
else window.addEventListener('firebase-ready', connect, { once: true });
window.addEventListener('load', () => {
  if (!firebase) {
    status.textContent = 'Chưa kết nối được tài khoản';
    timer.hidden = false;
  }
}, { once: true });

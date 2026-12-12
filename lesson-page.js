import "./assets/js/speech-service.js?v=5";
import { doc, getDocFromServer } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
import {
  annotateWritingLesson,
  matchesWritingWord,
  areWritingSentenceTranslationsEquivalent,
  areWritingChineseSentencesEquivalent,
  getWritingAnswerSegments,
  areVocabularyVietnameseAnswersEquivalent,
  formatVocabularyVietnamesePrompt,
  getLessonContent,
  loadWritingAnnotations,
  normalizeAnswer,
  normalizePinyin,
  normalizeWritingLessonContent
} from "./lesson-engine.js?v=201-writing";
import { getLessonConfig } from "./lesson-config.js?v=201-writing";
import { SentenceStructure } from "./assets/js/sentence-structure.js";

const params = new URLSearchParams(window.location.search);
const level = (params.get("level") || "hsk1").toLowerCase();
const lessonId = Number(params.get("lesson") || 1);
const accountData = () => import('./assets/js/account-study-data.js?v=1');
const writingDoc = 'writingProgress-' + level;
let owner = null;
let readyForWrites = false;
let writeTimer;
let cardRevision = 0;
let advanceTimer;
let bookmarkedWords = [];
const resumeStep = Math.max(0, Number(params.get("step")) || 0);
const app = document.getElementById("app");
const sentenceStructure = new SentenceStructure({ level });
const ACCESS_TYPES = new Set(["free", "guided", "vip", "coins"]);
const DISABLE_CARD_ANSWER_LOCK = true;
const TTS_NORMAL_RATE = 0.754; // 0.58 × 1.30; tốc độ nghe thường.
const TTS_SLOW_RATE = 0.35;
const TTS_PITCH = 0.92;
const TTS_VOLUME = 1.0;
const TTS_VOICE_PRIORITIES = [
  "Microsoft Yunxi Online (Natural) - Chinese (Mainland)",
  "Microsoft Xiaoxiao Online (Natural)",
  "Microsoft Yunjian Online (Natural)",
  "Google 普通话（中国大陆）",
  "Apple Ting-Ting"
];

const state = {
  lesson: null,
  config: null,
  currentIndex: 0,
  currentPhase: "vocabulary",
  answered: new Set(),
  revealed: new Set(),
  mode: "cn-to-vi",
  ttsVoice: null,
  ttsVoicesReady: false,
  currentUtterance: null,
  speechRequestId: 0,
  completionSaved: false,
  isCompletingAnswer: false,
  isReadingAnswer: false,
  hasCompletedCurrentQuestion: false,
  firebase: null,
  showSentenceStructureLabels: true
};

function dispatchLearningEvent(name, detail = {}) {
  window.dispatchEvent(new CustomEvent(name, {
    detail: { level, lesson: lessonId, ...detail }
  }));
}

function getLessonListUrl() {
  return level === "hsk1" ? "hsk1-writing-lessons.html" : "hsk-writing.html";
}

function waitForSharedFirebase(timeoutMs = 12000) {
  if (window.CCFirebase?.db) return Promise.resolve(window.CCFirebase);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener("firebase-ready", onReady);
      reject(new Error("Firebase chưa sẵn sàng để xác minh quyền truy cập."));
    }, timeoutMs);
    function onReady() {
      if (!window.CCFirebase?.db) return;
      clearTimeout(timer);
      resolve(window.CCFirebase);
    }
    window.addEventListener("firebase-ready", onReady, { once: true });
  });
}

function getConfiguredLessonAccess(settings = {}) {
  const writingArea = settings?.writing?.courses ? settings.writing : settings;
  const courseValue = writingArea?.courses?.[level] ?? settings?.courses?.[level];
  const course = courseValue && typeof courseValue === "object"
    ? courseValue
    : { enabled: courseValue !== false, lessons: {} };
  const legacyLessons = writingArea?.lessons?.[level] || settings?.lessons?.[level] || {};
  const key = `B${lessonId}`;
  const raw = course.lessons?.[key]
    || course.lessons?.[String(lessonId)]
    || legacyLessons?.[key]
    || legacyLessons?.[String(lessonId)]
    || {};
  const enabled = course.enabled !== false && raw.enabled !== false && raw.unlockType !== "locked";
  const explicitModes = Number(writingArea?.accessModeVersion || 0) >= 2;
  let unlockType = ACCESS_TYPES.has(String(raw.unlockType || "").toLowerCase())
    ? String(raw.unlockType).toLowerCase()
    : (course.guided === false ? "free" : "guided");
  if (!explicitModes && unlockType === "free" && course.guided !== false) unlockType = "guided";
  return { enabled, unlockType, coinCost: Math.max(0, Number(raw.coinCost || 0)) };
}

function userHasCoinUnlock(stats = {}) {
  if (stats.unlockedAll) return true;
  const scoped = stats.unlockedLessons?.[`writing:${level}`];
  const legacy = stats.unlockedLessons?.[level];
  return [scoped, legacy].some((opened) => Array.isArray(opened) && opened.map(String).includes(String(lessonId)));
}

function blockLesson(message, { showVip = false, firebase = null } = {}) {
  app.className = "error";
  app.innerHTML = `<div><p>${message}</p><p><a href="${getLessonListUrl()}">Quay lại danh sách bài</a></p></div>`;
  if (showVip) {
    const openPurchase = firebase?.vip?.openPurchase || window.CCVip?.openPurchase;
    openPurchase?.({
      reason: message,
      user: firebase?.getCurrentUser?.() || null,
      backUrl: getLessonListUrl()
    });
  }
}

async function verifyLessonAccessBeforeLoad() {
  app.className = "loading";
  app.innerHTML = '<cc-data-loading role="status"><span>Now Loading</span></cc-data-loading>';
  const firebase = await waitForSharedFirebase();
  state.firebase = firebase;
  await firebase.authReady;

  let settingsSnap;
  try {
    settingsSnap = await getDocFromServer(doc(firebase.db, "adminSettings", "learning"));
  } catch (error) {
    console.warn("[lesson-page] Không đọc được cấu hình quyền từ Firestore server.", error);
    blockLesson("Không thể xác minh quyền bài học vì kết nối Firestore đang gián đoạn. Nội dung đã được chặn để tránh lộ bài VIP.", { showVip: true, firebase });
    return false;
  }

  const settings = settingsSnap.exists() ? settingsSnap.data() : {};
  state.showSentenceStructureLabels = settings?.writing?.showSentenceStructureLabels !== false;
  const access = getConfiguredLessonAccess(settings);
  if (!access.enabled || access.unlockType === "locked") {
    blockLesson("Bài học này đang được Admin khóa hoặc cập nhật.");
    return false;
  }

  if (access.unlockType === "guided") {
    const writingSettings = settings?.writing?.courses
      ? { courses:settings.writing.courses }
      : settings;
    const path = window.CCHskLearningAccess?.resolveLessonAccess?.({
      level,
      lessonId,
      stats:firebase.getCurrentStats?.() || {},
      settings:writingSettings
    }) || { allowed:true };
    if (!path.allowed) {
      blockLesson(path.message || "Hãy hoàn thành bài học phía trước để mở khóa bài này.");
      return false;
    }
  }

  if (access.unlockType === "vip") {
    const result = await firebase.getFreshVipAccess({ syncUi: true });
    if (!result?.verified || !result?.state?.active) {
      const message = result?.reason === "unavailable"
        ? "Không thể xác minh quyền VIP vì kết nối Firestore đang gián đoạn. Nội dung VIP đã được chặn."
        : result?.reason === "signed-out"
          ? "Bài học này dành cho thành viên VIP. Hãy đăng nhập hoặc chọn gói nâng cấp."
          : result?.state?.expired
            ? "VIP của tài khoản đã hết hạn. Hãy gia hạn để tiếp tục bài học."
            : "Bài học này dành cho thành viên VIP. Chọn gói phù hợp để mở khóa.";
      blockLesson(message, { showVip: true, firebase });
      return false;
    }
  }

  if (access.unlockType === "coins") {
    const stats = firebase.getCurrentStats?.() || {};
    if (!firebase.getCurrentUser?.() || !userHasCoinUnlock(stats)) {
      blockLesson(`Bài học này cần được mở bằng ${access.coinCost} xu từ danh sách bài trước.`);
      return false;
    }
  }

  return true;
}

init();

async function init() {
  try {
    if (!Number.isInteger(lessonId) || lessonId < 1) {
      blockLesson("Mã bài học không hợp lệ.");
      return;
    }
    if (!await verifyLessonAccessBeforeLoad()) return;

    // Dữ liệu JSON/static chỉ được fetch sau khi guard quyền hoàn tất.
    state.config = getLessonConfig(level);
    const staticLesson = await getLessonContent(level, lessonId);
    const annotations = await loadWritingAnnotations();
    state.lesson = annotateWritingLesson(await loadWritingLessonOverride(staticLesson), annotations);

    if (!state.lesson.vocabularies.length) {
      app.className = "error";
      app.textContent = "Bài học này chưa có đủ dữ liệu từ vựng.";
      return;
    }

    owner = state.firebase?.auth.currentUser?.uid || null;
    let stored;
    if (owner) {
      try {
        const { readStudyData } = await accountData();
        const [progress, marks] = await Promise.allSettled([
          readStudyData(owner, writingDoc), readStudyData(owner, 'savedWords')
        ]);
        if (marks.status === 'fulfilled') bookmarkedWords = marks.value.words || [];
        if (progress.status === 'rejected') throw progress.reason;
        stored = progress.value.lessons?.[lessonId];
        readyForWrites = true;
      } catch {
        window.CCFirebase?.showToast?.('Chưa tải được tiến độ luyện viết. Tải lại trang để thử đồng bộ.');
      }
    }
    if (owner !== (state.firebase?.auth.currentUser?.uid || null)) return;
    state.answered = new Set(stored?.answered || []);
    state.revealed = new Set(stored?.revealed || []);
    const sentenceCount = getLessonSentences().length;
    const totalCards = state.lesson.vocabularies.length + sentenceCount;
    const safeResumeStep = Math.min(params.has("step") ? resumeStep : Math.max(0, Number(stored?.step) || 0), Math.max(totalCards - 1, 0));
    if (safeResumeStep >= state.lesson.vocabularies.length && sentenceCount > 0) {
      state.currentPhase = "sentence";
      state.currentIndex = safeResumeStep - state.lesson.vocabularies.length;
    } else {
      state.currentPhase = "vocabulary";
      state.currentIndex = safeResumeStep;
    }

    if (params.has('step')) {
      const address = new URL(location.href);
      address.searchParams.delete('step');
      history.replaceState(null, '', address);
    }
    renderShell();
    bindEvents();
    prepareChineseVoice();
    renderCurrentCard();
  } catch (error) {
    console.error(error);
    app.className = "error";
    app.textContent = "Không tải được bài học. Vui lòng kiểm tra dữ liệu JSON hoặc đường dẫn.";
  }
}

async function loadWritingLessonOverride(fallbackLesson) {
  const firebase = state.firebase || window.CCFirebase;
  if (!firebase?.db) return fallbackLesson;
  try {
    const snap = await getDocFromServer(doc(firebase.db, "writingLessonOverrides", `${level}_${lessonId}`));
    if (!snap.exists()) return fallbackLesson;
    const data = snap.data();
    return normalizeWritingLessonContent(data.content || data, fallbackLesson);
  } catch (error) {
    console.warn("[lesson-page] Không tải được CMS Luyện viết, dùng dữ liệu tĩnh.", error);
    return fallbackLesson;
  }
}

function renderShell() {
  const closeUrl = getLessonListUrl();

  app.className = "";
  app.innerHTML = `
    <main class="lesson-shell">
      <header class="topbar">
        <a class="close-btn" href="${closeUrl}" aria-label="Đóng bài học">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M18 6 6 18"></path>
            <path d="M6 6l12 12"></path>
          </svg>
        </a>

        <div class="progress-wrap">
          <div class="progress-meta">
            <span id="progressLabel">1/${getTotalCardCount()}</span>
            <span id="lessonLabel">${state.config?.label || level.toUpperCase()}</span>
          </div>
          <div class="progress-track">
            <div class="progress-bar" id="progressBar"></div>
          </div>
        </div>

        <div class="mode-switches">
          <label class="mode-switch">
            <input id="modeViToCn" type="checkbox" />
            <span class="mode-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M4 5.5A3.5 3.5 0 0 1 7.5 2H20v17H7.5A3.5 3.5 0 0 0 4 22z"></path>
                <path d="M4 5.5v16"></path>
                <path d="M9 7h6"></path>
                <path d="M9 11h4"></path>
              </svg>
            </span>
            <span>Việt → Trung</span>
          </label>
          <label class="mode-switch">
            <input id="listenWriteMode" type="checkbox" />
            <span class="mode-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M4 13v-2a8 8 0 0 1 16 0v2"></path>
                <path d="M4 13a2 2 0 0 1 2-2h1v8H6a2 2 0 0 1-2-2z"></path>
                <path d="M20 13a2 2 0 0 0-2-2h-1v8h1a2 2 0 0 0 2-2z"></path>
              </svg>
            </span>
            <span>Nghe viết</span>
          </label>
        </div>
      </header>

      <section class="lesson-heading">
        <h1 id="pageTitle">${escapeHtml(state.lesson.title)} – Từ vựng</h1>
        <p id="pageDescription">Học hết từ vựng trước, sau đó luyện viết câu mẫu của bài.</p>
        <div class="writing-tools">
          <button id="openPad" type="button">Luyện nét chữ</button>
          <label><input type="checkbox" id="holdCard"> Dừng để xem ví dụ</label>
        </div>
      </section>
      <dialog id="writingPad" aria-labelledby="padHeading">
        <form method="dialog"><h2 id="padHeading">Tập viết chữ Hán</h2><button aria-label="Đóng bảng viết">×</button></form>
        <div class="pad-letters" id="padLetters"></div>
        <div class="pad-paper"><span id="padGlyph" lang="zh-Hans" aria-hidden="true"></span>
          <canvas width="800" height="800" aria-label="Viết bằng chuột hoặc bút trên ô vuông"></canvas>
        </div>
        <div class="pad-controls">
          <label><input id="padModel" type="checkbox" checked> Chữ mẫu</label>
          <button id="undoStroke" type="button">Hoàn tác</button>
          <button id="clearPad" type="button">Viết lại</button>
        </div>
      </dialog>

      <section class="workspace">
        <article class="study-card">
          <div class="study-inner">
            <span class="badge" id="cardBadge">Từ vựng</span>
            <p class="instruction" id="instruction">Nhìn tiếng Việt, gõ pinyin hoặc chữ Hán.</p>
            <h2 class="prompt-word" id="promptWord"></h2>
            <div class="sentence-reveal" id="sentenceReveal" hidden></div>
            <input class="answer-input" id="answerInput" enterkeyhint="done" autocomplete="off" spellcheck="false" />
            <div class="writing-token-progress" id="answerMeter" aria-label="Tiến độ theo từng từ"></div>
            <button class="check-answer-btn" id="checkAnswerBtn" type="button">Kết quả</button>
            <div class="feedback" id="feedback" aria-live="polite"></div>
          </div>
        </article>

        <nav class="bottom-nav" aria-label="Điều hướng bài học">
          <button class="nav-btn nav-btn--prev" id="prevBtn" type="button">
            <span class="nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M19 12H5"></path><path d="m11 6-6 6 6 6"></path></svg>
            </span>
            <span>Trước</span>
          </button>
          <button class="nav-btn nav-btn--listen" id="listenBtn" type="button">
            <span class="nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4z"></path><path d="M16 9a5 5 0 0 1 0 6"></path><path d="M19 6a9 9 0 0 1 0 12"></path></svg>
            </span>
            <span>Nghe</span>
          </button>
          <button class="nav-btn nav-btn--slow" id="slowListenBtn" type="button">
            <span class="nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M5 15a6 6 0 0 1 6-6h4a4 4 0 0 1 4 4v2"></path><path d="M4 15h16"></path><path d="M7 15v3"></path><path d="M17 15v3"></path><path d="M10 9V6h4v3"></path></svg>
            </span>
            <span>Nghe chậm</span>
          </button>
          <button class="nav-btn nav-btn--save" id="saveBtn" type="button">
            <span class="nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9z"></path></svg>
            </span>
            <span>Lưu</span>
          </button>
          <button class="nav-btn nav-btn--answer" id="showAnswerBtn" type="button">
            <span class="nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M9.1 9a3 3 0 1 1 5.8 1c-.6 1.8-2.9 2-2.9 4"></path><path d="M12 18h.01"></path><circle cx="12" cy="12" r="9"></circle></svg>
            </span>
            <span>Đáp án</span>
          </button>
          <button class="nav-btn nav-btn--next primary" id="nextBtn" type="button">
            <span class="nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg>
            </span>
            <span>Tiếp</span>
          </button>
        </nav>
        <aside class="memory-panel" id="memoryPanel">
          <h2>NỘI DUNG CẦN NHỚ</h2>
          <div id="memoryBox"></div>
        </aside>
      </section>

      <section class="sentence-legend" id="sentenceLegend" hidden aria-labelledby="sentenceLegendTitle">
        <h2 id="sentenceLegendTitle">Ký hiệu cấu trúc câu</h2>
        <div class="sentence-legend__grid" id="sentenceLegendGrid"></div>
        <p>Các nhãn không có ký hiệu chuẩn sẽ hiển thị bằng ${Number(level.replace(/\D/g, "")) >= 4 ? "chữ Hán" : "tiếng Việt"}.</p>
      </section>
    </main>
  `;
}

function syncWritingKeyboard() {
  const viewport = window.visualViewport;
  const typing = document.activeElement?.id === "answerInput";
  document.body.toggleAttribute("data-writing-keyboard", Boolean(typing && viewport && innerHeight - viewport.height > 100));
}

function bindEvents() {
  bindWritingPad();
  const hold = document.getElementById("holdCard");
  try { hold.checked = localStorage.getItem("cc_holdWritingCard") === "1"; } catch {}
  hold.onchange = () => {
    if (hold.checked) clearTimeout(advanceTimer);
    try { localStorage.setItem("cc_holdWritingCard", hold.checked ? "1" : "0"); } catch {}
  };
  window.visualViewport?.addEventListener("resize", syncWritingKeyboard);
  document.addEventListener("focusin", syncWritingKeyboard);
  document.addEventListener("focusout", () => requestAnimationFrame(syncWritingKeyboard));
  document.getElementById("answerInput").addEventListener("input", handleAnswerInput);
  document.getElementById("checkAnswerBtn").addEventListener("click", () => {
    const input = document.getElementById("answerInput");

    if (input.disabled && canGoNext()) {
      goNext();
      return;
    }

    submitCurrentAnswer(input);
  });
  document.getElementById("answerInput").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) submitCurrentAnswer(event.currentTarget);
  });

  document.getElementById("prevBtn").addEventListener("click", goPrev);
  document.getElementById("nextBtn").addEventListener("click", goNext);
  document.getElementById("listenBtn").addEventListener("click", () => playCurrentWithButton("listenBtn", TTS_NORMAL_RATE));
  document.getElementById("slowListenBtn").addEventListener("click", () => playCurrentWithButton("slowListenBtn", TTS_SLOW_RATE));
  document.getElementById("saveBtn").addEventListener("click", saveCurrentWord);
  document.getElementById("showAnswerBtn").addEventListener("click", revealCurrentAnswer);
  document.getElementById("modeViToCn").addEventListener("change", (event) => {
    state.mode = event.target.checked ? "vi-to-cn" : "cn-to-vi";
    renderCurrentCard();
  });
  document.getElementById("listenWriteMode").addEventListener("change", (event) => {
    renderCurrentCard();
    if (event.target.checked) {
      speakCurrent(TTS_NORMAL_RATE);
    }
  });
  document.querySelector(".close-btn")?.addEventListener("click", cancelSpeech);

  window.addEventListener("pagehide", cancelSpeech);
  window.addEventListener("beforeunload", cancelSpeech);
}

function queueWritingProgress() {
  if (!readyForWrites || !owner) return;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(saveWritingProgress, 500);
}

async function saveWritingProgress() {
  clearTimeout(writeTimer);
  writeTimer = 0;
  const uid = owner;
  if (!readyForWrites || !uid || state.firebase?.auth.currentUser?.uid !== uid) return;
  const step = getGlobalCardIndex();
  const answered = [...state.answered];
  const revealed = [...state.revealed];
  try {
    const { changeStudyData } = await accountData();
    await changeStudyData(uid, writingDoc, previous => {
      const lessons = previous.lessons || {};
      const old = lessons[lessonId] || {};
      return { lessons: { ...lessons, [lessonId]: {
        step,
        answered: [...new Set([...(old.answered || []), ...answered])],
        revealed: [...new Set([...(old.revealed || []), ...revealed])]
      } } };
    });
  } catch {
    if (state.firebase?.auth.currentUser?.uid === uid) {
      window.CCFirebase?.showToast?.('Chưa lưu được tiến độ luyện viết. Hãy kiểm tra kết nối.', 'error');
    }
  }
}

window.CCFlushLearningProgress = () => writeTimer ? saveWritingProgress() : undefined;
document.addEventListener('visibilitychange', () => {
  if (document.hidden && writeTimer) void saveWritingProgress();
});
window.addEventListener('cc-auth-state-changed', () => {
  if (!state.lesson || owner === (state.firebase?.auth.currentUser?.uid || null)) return;
  clearTimeout(writeTimer);
  app.replaceChildren();
  location.reload();
});

function renderCurrentCard() {
  cardRevision++;
  clearTimeout(advanceTimer);
  queueWritingProgress();
  cancelSpeech();

  const item = getCurrentItem();
  const isSentence = state.currentPhase === "sentence";
  const globalIndex = getGlobalCardIndex();
  const total = getTotalCardCount();
  const isRevealed = state.revealed.has(getCurrentCardKey());
  const isAnswered = state.answered.has(getCurrentCardKey());
  const prompt = getPrompt(item);
  document.getElementById("writingPad").close();
  document.getElementById("openPad").disabled = expectsChinese() && !isRevealed && !isAnswered;

  state.isCompletingAnswer = false;
  state.isReadingAnswer = false;
  state.hasCompletedCurrentQuestion = isAnswered;

  document.getElementById("progressLabel").textContent = `${globalIndex + 1}/${total}`;
  document.getElementById("progressBar").style.width = `${((globalIndex + 1) / total) * 100}%`;
  const phaseLabel = isSentence ? "Luyện viết câu" : "Từ vựng";
  dispatchLearningEvent("cc:learning-progress", {
    kind: "writing",
    accountUid: owner,
    current: globalIndex + 1,
    total,
    title: state.lesson.title || `Bài ${lessonId}`,
    meta: `Luyện viết ${level.toUpperCase()} · ${phaseLabel}`,
    next: `${phaseLabel}: thẻ ${globalIndex + 1}/${total}`,
    href: `lesson.html?level=${level}&lesson=${lessonId}&step=${globalIndex}`
  });
  document.getElementById("pageTitle").textContent = `${state.lesson.title} – ${isSentence ? "Luyện viết câu" : "Từ vựng"}`;
  document.getElementById("cardBadge").textContent = isSentence ? "Luyện viết câu" : "Từ vựng";
  const workspace = document.querySelector(".workspace");
  document.querySelector(".lesson-shell")?.classList.toggle("is-sentence", isSentence);
  const memoryPanel = document.getElementById("memoryPanel");
  const legend = document.getElementById("sentenceLegend");
  workspace?.classList.toggle("is-sentence", isSentence);
  memoryPanel.hidden = isSentence;
  legend.hidden = !isSentence || !state.showSentenceStructureLabels;
  if (isSentence) sentenceStructure.renderLegend(document.getElementById("sentenceLegendGrid"));
  const promptWord = document.getElementById("promptWord");
  if (isSentence && prompt === item.chinese && item.components?.length) {
    promptWord.classList.add("has-components");
    sentenceStructure.render(promptWord, item.components, { showSymbols: state.showSentenceStructureLabels });
  } else {
    promptWord.classList.remove("has-components");
    promptWord.textContent = prompt;
  }
  document.getElementById("instruction").textContent = getInstructionText(isSentence);
  renderAnswerMeter(item, isAnswered || isRevealed ? getExpectedAnswerValue(item) : "", isAnswered || isRevealed);
  renderBookmarkButton();

  const input = document.getElementById("answerInput");
  input.value = "";
  input.classList.remove("correct", "wrong");
  input.placeholder = getInputPlaceholder(isSentence);
  input.disabled = isAnswered || isRevealed;
  document.getElementById("checkAnswerBtn").disabled = isAnswered || isRevealed;

  document.getElementById("feedback").textContent = isAnswered ? "Chính xác." : "";
  document.getElementById("feedback").className = isAnswered ? "feedback good" : "feedback";
  document.getElementById("prevBtn").disabled = globalIndex === 0;
  setNextButtonState(!canGoNext());

  if (isRevealed || isAnswered) {
    renderMemory(item);
  } else {
    renderMemoryEmpty();
    requestAnimationFrame(() => input.focus());
  }
}

function handleAnswerInput(event) {
  const input = event.target;

  if (state.isCompletingAnswer || state.hasCompletedCurrentQuestion) {
    return;
  }

  if (!input.value.trim()) {
    input.classList.remove("correct", "wrong");
    setFeedback("");
    renderAnswerMeter(getCurrentItem(), "");
    return;
  }

  input.classList.remove("correct", "wrong");
  setFeedback("");
  renderAnswerMeter(getCurrentItem(), input.value, false);
}

function submitCurrentAnswer(input) {
  const item = getCurrentItem();

  if (state.isCompletingAnswer || state.hasCompletedCurrentQuestion || input.disabled) {
    return;
  }

  if (!input.value.trim()) {
    input.classList.remove("correct", "wrong");
    setFeedback("");
    return;
  }

  if (isCorrectAnswer(input.value, item)) {
    if (state.currentPhase === "sentence") {
      completeCurrentSentence(input, item);
      return;
    }

    state.answered.add(getCurrentCardKey());
    queueWritingProgress();
    state.hasCompletedCurrentQuestion = true;
    input.classList.add("correct");
    input.classList.remove("wrong");
    input.disabled = true;
    document.getElementById("checkAnswerBtn").disabled = true;
    setFeedback("Chính xác.", "good");
    renderAnswerMeter(item, getExpectedAnswerValue(item), true);
    renderMemory(item);
    setNextButtonState(false);
    playSuccessSound();

    dispatchLearningEvent("cc:learning-answer", { correct: true, phase: state.currentPhase });
    if (!holdForPractice()) advanceTimer = setTimeout(goNext, 450);
    return;
  }

  input.classList.add("wrong");
  input.classList.remove("correct");

  playFeedbackSound("sad");
  setFeedback("Chưa đúng, thử lại nhé.", "bad");
  renderAnswerMeter(item, input.value, true);
  dispatchLearningEvent("cc:learning-answer", { correct: false, phase: state.currentPhase });
}

async function completeCurrentSentence(input, item) {
  const revision = cardRevision;
  const cardKey = getCurrentCardKey();
  state.isCompletingAnswer = true;
  state.hasCompletedCurrentQuestion = true;
  state.answered.add(cardKey);
  queueWritingProgress();

  input.classList.add("correct");
  input.classList.remove("wrong");
  input.disabled = true;
  document.getElementById("checkAnswerBtn").disabled = true;
  renderAnswerMeter(item, getExpectedAnswerValue(item), true);
  renderMemory(item);
  setFeedback("Chính xác. Đang đọc đáp án...", "good");
  setNextButtonState(true, "Đang đọc đáp án...");

  playSuccessSound();

  dispatchLearningEvent("cc:learning-answer", { correct: true, phase: state.currentPhase });
  state.isReadingAnswer = true;
  await speakChineseAndWait(item.chinese);

  if (revision !== cardRevision || cardKey !== getCurrentCardKey()) return;

  state.isReadingAnswer = false;
  state.isCompletingAnswer = false;
  setFeedback("Chính xác.", "good");
  setNextButtonState(false);
  if (!holdForPractice()) goNext();
}

function setNextButtonState(disabled, label = "Tiếp") {
  const nextButton = document.getElementById("nextBtn");
  if (!nextButton) return;
  nextButton.disabled = disabled;
  const text = nextButton.querySelector("span:last-child");
  if (text) text.textContent = label;
}

function playFeedbackSound(kind = "success") {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const notes = kind === "success" ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 293.66];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + index * (kind === "success" ? 0.11 : 0.18);
      oscillator.type = kind === "success" ? "sine" : "triangle";
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(kind === "success" ? 0.08 : 0.065, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + (kind === "success" ? 0.28 : 0.42));
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + (kind === "success" ? 0.3 : 0.45));
    });

    window.setTimeout(() => context.close().catch(() => {}), 1300);
  } catch (_) {
    // Audio is optional when a browser blocks sound playback.
  }
}

function playSuccessSound() {
  playFeedbackSound("success");
}

function revealCurrentAnswer() {
  state.revealed.add(getCurrentCardKey());
  queueWritingProgress();
  const item = getCurrentItem();
  renderMemory(item);
  renderAnswerMeter(item, getExpectedAnswerValue(item), true);
  document.getElementById("answerInput").disabled = true;
  document.getElementById("checkAnswerBtn").disabled = true;
  document.getElementById("nextBtn").disabled = false;
  setFeedback("Đáp án đã được hiển thị.", "good");
  dispatchLearningEvent("cc:learning-answer", { correct: false, revealed: true, phase: state.currentPhase });
}

function goPrev() {
  if (getGlobalCardIndex() <= 0) {
    return;
  }

  if (state.currentPhase === "sentence" && state.currentIndex === 0) {
    state.currentPhase = "vocabulary";
    state.currentIndex = state.lesson.vocabularies.length - 1;
  } else {
    state.currentIndex -= 1;
  }

  renderCurrentCard();
}

function goNext() {
  clearTimeout(advanceTimer);
  if (!canGoNext()) {
    return;
  }

  const vocabCount = state.lesson.vocabularies.length;
  const sentenceCount = getLessonSentences().length;

  if (state.currentPhase === "vocabulary" && state.currentIndex < vocabCount - 1) {
    state.currentIndex += 1;
    renderCurrentCard();
    return;
  }

  if (state.currentPhase === "vocabulary" && sentenceCount > 0) {
    state.currentPhase = "sentence";
    state.currentIndex = 0;
    renderCurrentCard();
    return;
  }

  if (state.currentPhase === "sentence" && state.currentIndex < sentenceCount - 1) {
    state.currentIndex += 1;
    renderCurrentCard();
    return;
  }

  setFeedback("Bạn đã hoàn thành bài học này.", "good");
  markLessonComplete();
}

function canGoNext() {
  if (state.isCompletingAnswer || state.isReadingAnswer) return false;
  if (DISABLE_CARD_ANSWER_LOCK) return true;
  return state.answered.has(getCurrentCardKey()) || state.revealed.has(getCurrentCardKey());
}

function getCurrentVocabulary() {
  return state.lesson.vocabularies[state.currentIndex];
}

function getCurrentSentence() {
  return getLessonSentences()[state.currentIndex];
}

function getCurrentItem() {
  return state.currentPhase === "sentence" ? getCurrentSentence() : getCurrentVocabulary();
}

function getLessonSentences() {
  return Array.isArray(state.lesson?.sentences) ? state.lesson.sentences : [];
}

function getTotalCardCount() {
  return state.lesson.vocabularies.length + getLessonSentences().length;
}

function getGlobalCardIndex() {
  return state.currentPhase === "sentence"
    ? state.lesson.vocabularies.length + state.currentIndex
    : state.currentIndex;
}

function getCurrentCardKey() {
  return `${state.currentPhase}:${state.currentIndex}`;
}

function getInstructionText(isSentence) {
  if (document.getElementById("listenWriteMode")?.checked) {
    return isSentence ? "Nghe và viết lại cả câu." : "Nghe và viết lại từ.";
  }

  if (isSentence) {
    return state.mode === "vi-to-cn"
      ? "Nhìn nghĩa tiếng Việt, gõ câu tiếng Trung hoặc pinyin."
      : "Nhìn câu tiếng Trung, gõ nghĩa tiếng Việt.";
  }

  return state.mode === "vi-to-cn"
    ? "Nhìn tiếng Việt, gõ pinyin hoặc chữ Hán."
    : "Nhìn chữ Hán, gõ nghĩa tiếng Việt.";
}

function expectsChinese() {
  return state.mode === "vi-to-cn" || document.getElementById("listenWriteMode").checked;
}

function getInputPlaceholder(isSentence) {
  if (!expectsChinese()) {
    return "Nhập nghĩa tiếng Việt";
  }

  return isSentence ? "Nhập câu tiếng Trung hoặc pinyin" : "Nhập pinyin hoặc chữ Hán";
}

function getPrompt(item) {
  if (document.getElementById("listenWriteMode")?.checked) {
    return state.currentPhase === "sentence" ? "Nghe và viết lại câu" : "Nghe và viết lại";
  }

  if (state.mode !== "vi-to-cn") {
    return item.chinese;
  }

  return state.currentPhase === "vocabulary"
    ? formatVocabularyVietnamesePrompt(item.vietnamese)
    : item.vietnamese;
}

function isCorrectAnswer(value, item) {
  if (!expectsChinese()) {
    // Từ đơn may use a natural word order such as "to lớn" instead of
    // "lớn, to". Keep sentence, Chinese and pinyin answers exact.
    return state.currentPhase === "vocabulary"
      ? areVocabularyVietnameseAnswersEquivalent(value, item.vietnamese)
      : areWritingSentenceTranslationsEquivalent(value, item);
  }

  const language = /\p{Script=Han}/u.test(value) ? "zh" : "pinyin";
  if (state.currentPhase === "sentence") return areWritingChineseSentencesEquivalent(value, item, language);
  return matchesWritingWord(value, item, language);
}

function getExpectedAnswerValue(item) {
  if (!expectsChinese()) {
    return String(item.vietnamese || "");
  }

  return normalizePinyin(item.pinyin) || normalizeAnswer(item.chinese);
}

function getTokenStates(item, input, reveal = false) {
  const language = !expectsChinese() ? "vi" : /\p{Script=Han}/u.test(input) ? "zh" : "pinyin";
  const expected = { vi: item.vietnamese, zh: item.chinese, pinyin: item.pinyin }[language] || item.chinese;
  const states = getWritingAnswerSegments(expected, input, language, reveal);
  return reveal && isCorrectAnswer(input, item) ? states.map(() => "correct") : states;
}

function renderAnswerMeter(item, inputValue = "", revealResult = false) {
  const meter = document.getElementById("answerMeter");
  const states = getTokenStates(item, inputValue, revealResult);
  const stateLabels = {
    pending: "chưa nhập",
    typing: "đang nhập",
    correct: "đúng",
    wrong: "sai"
  };

  meter.className = "writing-token-progress";
  meter.style.setProperty("--token-count", Math.max(states.length, 1));
  meter.innerHTML = states.map((tokenState, index) => {
    const label = stateLabels[tokenState];
    return `<span class="writing-token-bar is-${tokenState}" data-state="${tokenState}" aria-label="Từ ${index + 1}: ${label}" title="Từ ${index + 1}: ${label}"></span>`;
  }).join("");
}

function renderMemory(item) {
  document.getElementById("openPad").disabled = false;
  const isSentence = state.currentPhase === "sentence";
  if (isSentence) {
    const reveal = document.getElementById("sentenceReveal");
    if (expectsChinese()) {
      reveal.hidden = false;
      sentenceStructure.render(reveal, item.components, {
        animate: true,
        showSymbols: state.showSentenceStructureLabels
      });
    } else {
      reveal.hidden = false;
      reveal.replaceChildren();
      const translation = document.createElement("p");
      translation.className = "sentence-answer-translation";
      translation.textContent = item.vietnamese || "";
      reveal.append(translation);
    }
    return;
  }
  const wordTypes = Array.isArray(item.wordTypes) ? item.wordTypes : [];
  const chineseContent = escapeHtml(item.chinese || "...");
  const example = item.examples?.find(row => row.chinese && row.vietnamese)
    || getLessonSentences().find(row => row.chinese.includes(item.chinese));

  document.getElementById("memoryBox").innerHTML = `
    <div class="memory-content${wordTypes.length ? " has-word-type" : ""}">
      <div class="memory-word">${chineseContent}</div>
      <p class="memory-pinyin">${escapeHtml(item.pinyin || "")}</p>
      <p class="memory-meaning">${escapeHtml(item.vietnamese || "")}</p>
      ${wordTypes.length ? `<p class="memory-word-type">${wordTypes.map(escapeHtml).join(" / ")}</p>` : ""}
      ${example ? `<div class="word-example"><strong lang="zh-Hans">${escapeHtml(example.chinese)}</strong>
        <span>${escapeHtml(example.pinyin)}</span><span>${escapeHtml(example.vietnamese)}</span></div>` : ""}
      <p class="memory-note${example ? " mobile-note" : ""}">Câu ví dụ của bài được tách sang phần luyện viết sau khi học hết từ vựng.</p>
    </div>
  `;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#039;"
  })[character]);
}

function renderMemoryEmpty() {
  const isSentence = state.currentPhase === "sentence";
  const reveal = document.getElementById("sentenceReveal");
  reveal.replaceChildren();
  reveal.hidden = true;
  if (isSentence) return;
  const guide = state.config.lessons.find(entry => entry.lessonId === lessonId)?.guide;
  document.getElementById("memoryBox").innerHTML = `
    ${guide ? `<details class="word-example writing-guide">
        <summary>Mẫu câu của bài</summary>
        <p>${escapeHtml(guide.tip)}</p>
        <strong lang="zh-Hans">${escapeHtml(guide.zh)}</strong>
        <p>${escapeHtml(guide.py)}</p><p>${escapeHtml(guide.vi)}</p></details>` : ""}
    <div class="memory-empty">
      Trả lời đúng hoặc bấm “Đáp án” để xem từ, pinyin và nghĩa.
    </div>
  `;
}

function setFeedback(message, type = "") {
  const feedback = document.getElementById("feedback");
  feedback.textContent = message;
  feedback.className = type ? `feedback ${type}` : "feedback";
}

async function playCurrentWithButton(buttonId, rate) {
  const button = document.getElementById(buttonId);
  if (!button || button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  try {
    await speakCurrent(rate, { silentOnUnsupported: true });
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

async function speakCurrent(rate = TTS_NORMAL_RATE, options = {}) {
  const item = getCurrentItem();
  if (!item?.chinese) return;
  try {
    await window.CCAudio.speak({
      text: formatChineseSpeechText(item.chinese),
      lookupText: item.chinese,
      pinyin: item.pinyin || '',
      mode: state.currentPhase === "sentence" ? "sentence" : "vocabulary",
      audioUrl: item.audio || item.audioPath || '',
      rate,
      pitch: TTS_PITCH,
      volume: TTS_VOLUME,
      lang: 'zh-CN'
    });
  } catch (error) {
    if (!options.silentOnUnsupported) setFeedback("Không thể phát âm trên trình duyệt này.", "bad");
  }
}

function speakChineseAndWait(text) {
  const spokenText = formatChineseSpeechText(text);
  if (!spokenText || !window.CCAudio?.speak) {
    return Promise.resolve();
  }
  return window.CCAudio.speak({
    text: spokenText,
    lookupText: text,
    mode: "answer",
    rate: TTS_NORMAL_RATE,
    pitch: TTS_PITCH,
    volume: Math.min(TTS_VOLUME, 0.9),
    lang: "zh-CN"
  }).catch(() => {});
}

function cancelSpeech() {
  window.CCAudio?.stop?.();
  state.currentUtterance = null;
  state.speechRequestId += 1;
}

function prepareChineseVoice() {
  return Promise.resolve(null);
}

function normalizeVoiceText(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function formatChineseSpeechText(text) {
  const cleanText = String(text || "").trim();

  if (!cleanText) {
    return "";
  }

  // Web Speech API does not support SSML reliably; final punctuation helps avoid clipping the last syllable.
  return /[。！？!?]$/.test(cleanText) ? cleanText : `${cleanText}。`;
}

async function markLessonComplete() {
  if (state.completionSaved) return;
  state.completionSaved = true;

  const xpReward = Number(state.lesson?.xp || state.config?.xp || 10) || 10;
  const firebase = window.CCFirebase;
  let earnedXp = 0;

  try {
    if (firebase?.completeLesson) {
      const result = await firebase.completeLesson({
        level,
        lessonId,
        title: state.lesson?.title || `Bài ${lessonId}`,
        xp: xpReward,
        meta: state.lesson?.desc || state.lesson?.description || ''
      });
      earnedXp = result.lastXp;
      setFeedback(!earnedXp ? "Bài này đã được ghi nhận trước đó." : `Bạn đã hoàn thành bài học này. +${earnedXp} XP đã được lưu.`, "good");
    } else {
      setFeedback("Đã hoàn thành bài trong phiên này.", "good");
    }
    dispatchLearningEvent("cc:learning-reward", { xp: earnedXp, reason: "lesson-complete" });
  } catch (error) {
    console.error("Không lưu được tiến độ bài học:", error);
    state.completionSaved = false;
    setFeedback("Hoàn thành bài học, nhưng chưa lưu được tiến độ. Vui lòng thử lại.", "bad");
  }
}

function readCompletedLessonMap(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return { ...value };
  if (Array.isArray(value)) return Object.fromEntries(value.map((item) => [String(item), true]));
  return {};
}

function getEstimatedCourseProgress() {
  const knownLessonTotals = { hsk1: 15, hsk2: 15, hsk3: 20, hsk4: 20, hsk5: 36, hsk6: 40 };
  const totalLessons = knownLessonTotals[level] || Math.max(lessonId, 1);
  return Math.min(100, Math.round((lessonId / totalLessons) * 100));
}

function renderBookmarkButton() {
  const button = document.getElementById('saveBtn');
  if (!button) return;
  const word = state.currentPhase === 'vocabulary' ? getCurrentVocabulary() : null;
  const marked = Boolean(word && owner && bookmarkedWords.some(entry => entry.level === level && entry.chinese === word.chinese));
  button.disabled = !word;
  button.setAttribute('aria-pressed', String(marked));
  button.querySelector('span:last-child').textContent = marked ? 'Đã lưu' : 'Lưu';
}

async function saveCurrentWord() {
  if (state.currentPhase === "sentence") {
    setFeedback("Phần câu luyện viết không lưu vào danh sách từ.", "bad");
    return;
  }

  const vocabulary = getCurrentVocabulary();
  const firebase = window.CCFirebase;

  if (!firebase?.getCurrentUser()) {
    window.CCSiteShell?.openLogin?.({ reason: 'Đăng nhập để lưu từ theo tài khoản.', returnUrl: location.href });
    setFeedback("Vui lòng đăng nhập để lưu từ theo tài khoản.", "bad");
    return;
  }

  const uid = firebase.auth.currentUser?.uid;
  try {
    const { changeStudyData } = await accountData();
    const marked = bookmarkedWords.some(entry => entry.level === level && entry.chinese === vocabulary.chinese);
    const saved = await changeStudyData(uid, 'savedWords', previous => {
      const words = Array.isArray(previous.words) ? previous.words : [];
      const matches = item => item.level === level && item.chinese === vocabulary.chinese;
      if (marked) return { ...previous, words: words.filter(item => !matches(item)) };
      if (words.some(matches)) return null;
      return { ...previous, words: [...words, {
        level, lessonId, chinese: vocabulary.chinese,
        pinyin: vocabulary.pinyin || '', vietnamese: vocabulary.vietnamese || ''
      }] };
    });
    if (firebase.auth.currentUser?.uid === uid) bookmarkedWords = saved.words || [];
  } catch {
    if (firebase.auth.currentUser?.uid === uid) setFeedback('Chưa lưu được từ. Vui lòng thử lại.', 'bad');
    return;
  }
  if (firebase.auth.currentUser?.uid !== uid) return;

  renderBookmarkButton();
  const marked = bookmarkedWords.some(entry => entry.level === level && entry.chinese === vocabulary.chinese);
  setFeedback(marked ? "Đã lưu từ này." : "Đã bỏ dấu trang.", "good");
}

function holdForPractice() {
  return matchMedia("(min-width: 900px)").matches
    && (document.getElementById("holdCard").checked || document.getElementById("writingPad").open);
}

// Strokes belong to this card only. The scratchpad never marks an answer correct.
function bindWritingPad() {
  const pad = document.getElementById("writingPad");
  const canvas = pad.querySelector("canvas");
  const model = pad.querySelector("#padGlyph");
  const showModel = pad.querySelector("#padModel");
  const undo = pad.querySelector("#undoStroke");
  const clear = pad.querySelector("#clearPad");
  const letters = pad.querySelector("#padLetters");
  const ctx = canvas.getContext("2d");
  let sheets = new Map();
  let strokes = [];
  let pointer = null;
  let currentCard = "";

  function draw(a, b) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x + .01, b.y);
    ctx.strokeStyle = "#312421";
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.stroke();
  }

  function repaint() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of strokes) {
      stroke.forEach((point, i) => draw(stroke[i - 1] || point, point));
    }
    undo.disabled = clear.disabled = !strokes.length;
  }

  function choose(button) {
    for (const node of letters.children) node.setAttribute("aria-pressed", String(button === node));
    const glyph = button.textContent;
    model.textContent = glyph;
    if (!sheets.has(glyph)) sheets.set(glyph, []);
    strokes = sheets.get(glyph);
    repaint();
  }

  document.getElementById("openPad").onclick = () => {
    clearTimeout(advanceTimer);
    const glyphs = [...new Set(getCurrentItem().chinese.match(/\p{Script=Han}/gu) || [])];
    if (!glyphs.length) return;
    if (currentCard !== getCurrentCardKey()) sheets.clear();
    currentCard = getCurrentCardKey();
    letters.replaceChildren();
    for (const glyph of glyphs) {
      const button = document.createElement("button");
      button.textContent = glyph;
      button.onclick = () => choose(button);
      letters.append(button);
    }
    choose(letters.firstElementChild);
    pad.showModal();
  };
  showModel.onchange = () => { model.hidden = !showModel.checked; };
  undo.onclick = () => { strokes.pop(); repaint(); };
  clear.onclick = () => { strokes.length = 0; repaint(); };
  function trace(event) {
    if (pointer !== event.pointerId) return;
    const box = canvas.getBoundingClientRect();
    const point = { x: (event.clientX - box.left) * canvas.width / box.width,
      y: (event.clientY - box.top) * canvas.height / box.height };
    const stroke = strokes.at(-1);
    draw(stroke.at(-1) || point, point);
    stroke.push(point);
  }
  canvas.onpointerdown = event => {
    if (event.button !== 0 || pointer !== null) return;
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    strokes.push([]);
    undo.disabled = clear.disabled = false;
    trace(event);
  };
  canvas.onpointermove = trace;
  canvas.onlostpointercapture = () => { pointer = null; };
  pad.onclose = () => { pointer = null; };
  matchMedia("(min-width: 900px)").addEventListener("change", () => pad.close());
}

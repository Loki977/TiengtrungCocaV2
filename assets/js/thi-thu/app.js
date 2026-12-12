import { createAuthAdapter } from './auth-adapter.js?v=skills-1';
import { loadConfig, loadExamIndex, loadExam, loadAnswerKey, flattenQuestions } from './data-loader.js?v=skills-1';
import { formatDuration, hasAnswer, scoreExam, evaluateWriting } from './exam-engine.js';
import { SectionTimer } from './timer.js';
import { AttemptStore, createAttemptId, getOwnerId } from './autosave.js?v=mock-ai-1';
import { ExamAudioController } from './audio-controller.js?v=mock-ai-1';
import { ReorderBoard } from './reorder-board.js?v=skills-1';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const SUBJECTIVE_WRITING_TYPES = new Set(['short_writing', 'long_writing', 'summary_writing']);

const els = Object.fromEntries([
  'loadingView', 'homeView', 'introView', 'examView', 'resultView', 'userChip', 'loginBtn', 'logoutBtn',
  'examCount', 'levelCards', 'examListTitle', 'examListSummary', 'examGrid', 'emptyState', 'backToListBtn', 'introLevel', 'introStandard',
  'introTitle', 'introDescription', 'introDuration', 'introTimedDuration', 'introQuestions', 'introPassScore',
  'introSectionCards', 'soundTestBtn', 'introViBtn', 'introZhBtn', 'introAudio', 'resumeBtn', 'startBtn',
  'examLevel', 'examTitle', 'sectionProgress', 'progressText', 'timer', 'pauseBtn', 'draftNote', 'sectionName', 'partName', 'flagBtn',
  'hsk6SourceNotice', 'examAudioPanel', 'examAudioTitle', 'audioRule', 'audioPlayBtn', 'examAudio',
  'questionInstruction', 'questionPrompt', 'questionContext', 'questionContextHanzi', 'questionContextPinyin',
  'questionText', 'questionHanzi', 'questionPinyin', 'questionImage', 'answerArea', 'prevBtn', 'nextBtn',
  'answerSheet', 'closeSheetBtn', 'questionNavigator', 'finishSectionBtn', 'submitBtn', 'openSheetBtn',
  'sheetScrim', 'answeredCount', 'attemptModeLabel', 'resultTitle', 'resultScore', 'resultMaxScore',
  'resultSummary', 'resultSaveStatus', 'writingStatus', 'resultSections', 'correctCount', 'wrongCount', 'unansweredCount',
  'resultTime', 'weakTypes', 'reviewBtn', 'retryBtn', 'resultHomeBtn', 'reviewList', 'toast',
].map(id => [id, document.getElementById(id)]));

const state = {
  config: null,
  auth: null,
  index: [],
  meta: null,
  exam: null,
  questions: [],
  answers: {},
  tokenOrders: {},
  flags: {},
  mode: 'official',
  currentIndex: 0,
  currentSectionIndex: 0,
  unlockedSectionIndex: 0,
  sectionDeadline: 0,
  hsk6Phase: null,
  attemptId: null,
  store: null,
  startedAt: 0,
  pausedAt: 0,
  pausedMs: 0,
  submitted: false,
  lastResult: null,
  answerKey: null,
  timerRemaining: 0,
  preloadAudios: [],
  selectedLevel: 'HSK 1',
  savedResults: [],
  accessSettings: {},
};

const sectionTimer = new SectionTimer({ onTick: updateTimer, onExpire: handleTimerExpired });
const audioController = new ExamAudioController(els.examAudio, renderAudioState);

function showOnly(target) {
  [els.loadingView, els.homeView, els.introView, els.examView, els.resultView].forEach(view => {
    view.hidden = view !== target;
  });
  document.body.classList.toggle('exam-session-active', target === els.examView);
  closeAnswerSheet();
  if (target !== els.examView) audioController.stop();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { els.toast.hidden = true; }, 3600);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/gu, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
  })[char]);
}

function setupUser() {
  const user = state.auth.user;
  els.userChip.hidden = !user;
  els.logoutBtn.hidden = !user;
  els.loginBtn.hidden = Boolean(user);
  if (user) els.userChip.textContent = user.displayName || user.email || 'Đã đăng nhập';
}

function renderLevelCards() {
  const active = state.index.filter(item => item.active !== false);
  const availableLevels = new Set(active.map(item => item.level));
  if (!availableLevels.has(state.selectedLevel)) {
    state.selectedLevel = [...availableLevels][0] || 'HSK 1';
  }

  els.levelCards.replaceChildren();
  for (let levelNumber = 1; levelNumber <= 6; levelNumber += 1) {
    const level = `HSK ${levelNumber}`;
    const examTotal = active.filter(item => item.level === level).length;
    const selected = level === state.selectedLevel;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mock-tab';
    button.dataset.level = level;
    button.dataset.tone = levelNumber <= 3 ? 'yellow' : levelNumber === 4 ? 'orange' : 'red';
    button.setAttribute('aria-pressed', String(selected));
    button.setAttribute('aria-label', `${level}, ${examTotal} đề thi${selected ? ', đang chọn' : ''}`);
    button.textContent = level;
    button.addEventListener('click', () => {
      state.selectedLevel = level;
      $('#findExam').value = '';
      const restoreFocus = document.activeElement === button;
      renderLevelCards();
      renderExamCards();
      if (restoreFocus) els.levelCards.children[levelNumber - 1].focus({ preventScroll: true });
    });
    els.levelCards.append(button);
  }
}

function effectiveAccessType(meta) {
  const configured = state.accessSettings?.exams?.[meta.id]?.accessType;
  return configured === 'vip' || configured === 'free'
    ? configured
    : (meta.accessType === 'vip' ? 'vip' : 'free');
}

function latestResultForExam(examId) {
  return state.savedResults.find(result => result.examId === examId) || null;
}

function resultCardModel(result) {
  if (!result) return null;
  const pending = Number(result.pendingWritingMax || 0) > 0 && !['passed', 'not_passed'].includes(result.finalStatus);
  const earned = Number(result.finalEarned ?? result.objectiveEarned ?? 0);
  const maximum = Number(result.finalMax || result.objectiveMax || 0);
  return {
    pending,
    earned: Math.round(earned * 100) / 100,
    maximum: Math.round(maximum * 100) / 100,
    label: pending ? 'Chờ chấm' : (result.finalStatus === 'passed' ? 'Đạt' : 'Chưa đạt'),
    className: pending ? 'is-pending' : (result.finalStatus === 'passed' ? 'is-passed' : 'is-failed'),
  };
}

async function loadSavedResults() {
  const uid = getOwnerId(state.auth?.user);
  try {
    const results = uid ? await state.auth.listResults() : AttemptStore.listGuestResults();
    if (uid !== (window.CCFirebase?.auth?.currentUser?.uid || '')) return;
    state.savedResults = results.filter(result => result?.examId && result?.attemptId)
      .sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0));
  } catch (error) {
    console.warn('Chưa tải được kết quả từ tài khoản.', error);
    toast('Chưa tải được kết quả thi đã lưu. Vui lòng thử lại.');
  }
}

async function deleteSavedResult(result) {
  if (!window.confirm('Xóa kết quả này? Điểm và bài tự luận đã lưu của lượt thi sẽ bị xóa.')) return;
  try {
    if (state.auth.user) await state.auth.deleteResult(result.attemptId);
    if (!state.auth.user) AttemptStore.deleteGuestResult(result.attemptId);
    await loadSavedResults();
    renderExamCards();
    toast('Đã xóa kết quả lượt thi.');
  } catch (error) {
    console.error(error);
    toast(error.message || 'Không thể xóa kết quả.');
  }
}

function examPath(meta, version) {
  return version === 'skills-1' ? meta.path : './assets/data/mock-tests/archive/' + meta.id + '.json';
}

async function showHistory(meta, saved) {
  try {
    showOnly(els.loadingView);
    state.meta = meta;
    state.exam = await loadExam(examPath(meta, saved.contentVersion));
    state.questions = flattenQuestions(state.exam);
    state.answerKey = await loadAnswerKey(state.exam);
    const unlocked = effectiveAccessType(meta) !== 'vip' || state.auth.isVipActive();
    const details = saved.answers && unlocked ? scoreExam(state.exam, state.questions, state.answerKey, saved.answers).details : [];
    state.lastResult = { ...saved, details, fromHistory: true, cloudSyncStatus: state.auth.user ? 'synced' : 'session_only' };
    state.submitted = true;
    renderResult(false);
    showOnly(els.resultView);
    if (saved.writingSubmissionIds?.length) void refreshGrades(state.lastResult);
  } catch {
    showOnly(els.homeView);
    toast('Chưa mở được kết quả. Vui lòng thử lại.');
  }
}

function renderExamCards() {
  const active = state.index.filter(item => item.active !== false);
  const level = active.filter(item => item.level === state.selectedLevel);
  const query = $('#findExam').value.trim().toLowerCase();
  const exams = level.filter((item, index) => [item.title, item.description, item.id, 'đề ' + (index + 1), 'đề ' + String(index+1).padStart(2,'0')].join(' ').toLowerCase().includes(query));
  els.examCount.textContent = active.length;
  els.examListTitle.textContent = 'Đề thi ' + state.selectedLevel;
  els.examListSummary.textContent = exams.length + ' đề';
  els.emptyState.hidden = exams.length > 0;
  els.examGrid.replaceChildren();
  for (const meta of exams) {
    const vip = effectiveAccessType(meta) === 'vip';
    const locked = vip && !state.auth.isVipActive();
    const result = resultCardModel(latestResultForExam(meta.id));
    const card = document.createElement('article');
    card.className = 'mock-card';
    card.title = meta.description;
    card.innerHTML = '<div class="mock-between"><h3>Đề ' + String(level.indexOf(meta)+1).padStart(2,'0') + '</h3><small>' + (vip ? 'VIP' : 'Miễn phí') + '</small></div>'
      + (result ? '<div class="mock-score ' + result.className + '"><div class="mock-between">' + result.label + '<b>' + result.earned + '/' + result.maximum + '</b></div><progress max="' + result.maximum + '" value="' + result.earned + '"></progress></div>' : '')
      + '<div class="mock-info">' + meta.questionCount + ' câu · ' + meta.officialTotalDurationMinutes + ' phút<br>Nghe, Đọc' + (meta.levelNumber >= 3 ? ', Viết' : '') + '</div>'
      + '<button class="mock-go" data-action="open" type="button">' + (locked ? 'Mở khóa VIP' : result ? 'Làm lại' : 'Bắt đầu') + '</button>';
    card.querySelector('button').onclick = () => openIntro(meta);
    els.examGrid.append(card);
  }
  renderDashboard(level);
  const cards = [...els.examGrid.children];
  AttemptStore.draftsForLevel(getOwnerId(state.auth.user), state.selectedLevel).then(drafts => {
    cards.forEach((card, i) => {
      const meta = exams[i];
      if (!card.isConnected || (effectiveAccessType(meta) === 'vip' && !state.auth.isVipActive())) return;
      const saved = drafts.filter(row => row.examId === meta.id).sort((a,b) => b.savedAt-a.savedAt)[0];
      if (!saved) return;
      const button = card.querySelector('button');
      button.textContent = 'Tiếp tục · ' + Object.values(saved.answers || {}).filter(hasAnswer).length + '/' + meta.questionCount;
      button.onclick = () => {
        const radio = $$('input[name="examMode"]').find(input => input.value === saved.mode);
        if (radio) radio.checked = true;
        openIntro(meta);
      };
    });
  }).catch(() => toast('Chưa tải được tiến độ. Kiểm tra kết nối trước khi bắt đầu.'));
}

function renderDashboard(level) {
  const rows = state.savedResults.filter(r => level.some(m => m.id === r.examId));
  const metaFor = row => level.find(m => m.id === row.examId);
  const recent = rows.slice(0,10);
  const skills = new Map();
  for (const row of recent) for (const section of row.sections || []) {
    const skill = skills.get(section.id) || { earned:0, max:0, title:section.title };
    const writing = section.id === 'writing';
    skill.earned += section.earned + (writing ? row.writingEarned || 0 : 0);
    skill.max += section.objectiveMax + (writing ? row.gradedWritingMax || 0 : 0);
    skills.set(section.id, skill);
  }
  $('#reviewLevel').textContent = state.selectedLevel;
  const weak = $('#weakSkills');
  weak.replaceChildren();
  for (const [id,skill] of skills) {
    if (!skill.max || skill.earned >= .6*skill.max) continue;
    const percent = Math.floor(100*skill.earned/skill.max);
    const line = document.createElement('div');
    line.className = 'skill-row';
    line.innerHTML = '<b style="--pct:' + percent + '%">' + percent + '%</b><strong>' + escapeHtml(skill.title) + '</strong><button class="mock-go">Ôn tối đa 10 câu</button>';
    line.querySelector('button').onclick = () => reviewMistakes(recent, metaFor, id);
    weak.append(line);
  }
  if (!weak.children.length) weak.textContent = rows.length ? 'Chưa có kỹ năng nào dưới 60%.' : 'Hoàn thành một đề để nhận gợi ý ôn tập.';
  const log = $('#attemptLog');
  log.replaceChildren();
  if (!rows.length) log.textContent = state.auth.user ? 'Chưa có lượt thi ở cấp độ này.' : 'Đăng nhập để lưu kết quả và tiếp tục trên máy khác.';
  for (const row of rows) {
    const meta = metaFor(row);
    const model = resultCardModel(row);
    const line = document.createElement('div');
    line.className = 'mock-log';
    const date = new Date(row.submittedAt).toLocaleString('vi-VN',{dateStyle:'short',timeStyle:'short'});
    line.innerHTML = '<button class="mock-link">Đề ' + (level.indexOf(meta)+1) + ' · ' + date + '<br>' + (row.mode === 'practice' ? 'Luyện tập' : 'Thi thật') + ' · ' + formatDuration(row.elapsedSeconds || 0) + '</button><b>' + model.earned + '/' + model.maximum + '<br>' + model.label + '</b><button class="text-button">Xóa</button>';
    line.firstElementChild.onclick = () => showHistory(meta, row);
    line.lastElementChild.onclick = () => deleteSavedResult(row);
    log.append(line);
  }
  const start = new Date();
  start.setHours(0,0,0,0);
  start.setDate(start.getDate() - (start.getDay()+6)%7);
  const best = rows.filter(r => r.submittedAt >= start && !r.pendingWritingMax)
    .sort((a,b) => resultCardModel(b).earned-resultCardModel(a).earned).slice(0,3);
  $('#weeklyBest').innerHTML = best.map((r,i) => '<div class="mock-between"><span>#' + (i+1) + ' · Đề ' + (level.indexOf(metaFor(r))+1) + '</span><b>' + resultCardModel(r).earned + '/' + resultCardModel(r).maximum + '</b></div>').join('') || 'Chưa có bài đã chấm trong tuần này.';
  const n = level[0]?.levelNumber;
  const tips = ['Đọc trước lựa chọn. Khi nghe, chú ý từ phủ định và mốc thời gian.',
    n < 3 ? 'Đối chiếu người, hành động và địa điểm trước khi chọn đúng hoặc sai.' : 'Đọc câu hỏi trước, sau đó tìm đoạn có từ đồng nghĩa với từ khóa.',
    ['','','','Xếp chủ ngữ và vị ngữ trước rồi mới thêm trạng ngữ.', 'Đặt câu ngắn, dùng đúng từ cho sẵn và kiểm tra trật tự từ.', 'Lập dàn ý trước khi viết. Rà lại từ bắt buộc và độ dài đoạn văn.', 'Trong 10 phút đọc, ghi nhớ sự kiện và kết quả. Khi tóm tắt, tránh thêm ý kiến riêng.'][n]];
  $('#examTips').innerHTML = tips.filter(Boolean).map((tip,i) => '<p><b>' + ['Nghe','Đọc','Viết'][i] + '</b> · ' + tip + '</p>').join('');
}

async function reviewMistakes(rows, metaFor, section) {
  const body = $('#revisionBody');
  body.textContent = 'Đang tìm câu cần ôn…';
  $('#revision').showModal();
  const cards = new Map();
  try {
    for (const row of rows) {
      const meta = metaFor(row);
      if (!row.answers || (effectiveAccessType(meta) === 'vip' && !state.auth.isVipActive())) continue;
      const exam = await loadExam(examPath(meta, row.contentVersion));
      const details = scoreExam(exam, flattenQuestions(exam), await loadAnswerKey(exam), row.answers).details;
      for (const d of details) {
        const q = d.question;
        if (q.sectionId !== section || d.isCorrect || cards.size >= 10) continue;
        const key = meta.id + ':' + q.id;
        if (!cards.has(key)) cards.set(key, d);
      }
      if (cards.size === 10) break;
    }
    body.replaceChildren();
    for (const {question:q, userAnswer, keyEntry} of cards.values()) {
      const item = document.createElement('article');
      const answer = keyEntry?.correctAnswer ?? keyEntry?.acceptedAnswers?.join(' / ') ?? 'Xem nhận xét phần viết trong lịch sử.';
      item.innerHTML = '<b>' + escapeHtml(q.prompt || q.instruction) + '</b><p>' + escapeHtml(q.context || '') + ' ' + escapeHtml(q.hanzi || q.tokens?.join(' / ') || q.sourceText || '') + '</p>'
        + (q.options || []).map(o => '<p>' + escapeHtml(o.id + '. ' + o.text) + '</p>').join('')
        + '<details><summary>Xem đáp án</summary><p>Bài làm · ' + escapeHtml(userAnswer || 'Bỏ trống') + '</p><b>' + escapeHtml(answer) + '</b><p>' + escapeHtml(keyEntry?.explanation || q.transcript || '') + '</p></details>';
      if (q.imagePath) {
        const image = new Image();
        image.src = q.imagePath;
        image.alt = q.imageAlt || '';
        image.style.maxWidth = '100%';
        item.prepend(image);
      }
      if (q.audioPath) {
        const audio = new Audio(q.audioPath);
        audio.controls = true;
        audio.preload = 'none';
        item.prepend(audio);
      }
      body.append(item);
    }
    if (!cards.size) body.textContent = 'Lượt thi này chưa có dữ liệu câu hỏi để ôn. Hãy xem điểm trong lịch sử.';
  } catch { body.textContent = 'Chưa tải được câu hỏi. Hãy thử lại.'; }
}

async function openIntro(meta) {
  if (effectiveAccessType(meta) === 'vip' && !state.auth.isVipActive()) {
    if (!state.auth.user) {
      toast('Vui lòng đăng nhập để mở đề VIP.');
      setTimeout(() => state.auth.goToLogin(), 700);
    } else {
      toast('Đề này dành cho tài khoản VIP.');
      state.auth.openVipPurchase();
    }
    return;
  }
  try {
    showOnly(els.loadingView);
    state.meta = meta;
    state.exam = await loadExam(meta.path);
    state.questions = flattenQuestions(state.exam);
    preloadListeningWindow(0, state.exam.levelNumber === 6 ? 5 : 10);
    els.introLevel.textContent = state.exam.level;
    els.introStandard.textContent = 'HSK 2.0 hiện hành';
    els.introTitle.textContent = state.exam.title;
    els.introDescription.textContent = state.exam.description;
    els.introDuration.textContent = `${state.exam.officialTotalDurationMinutes} phút`;
    els.introTimedDuration.textContent = `${state.exam.timedDurationMinutes} phút`;
    els.introQuestions.textContent = state.exam.totalQuestionCount;
    els.introPassScore.textContent = `${state.exam.passPoints}/${state.exam.totalPoints}`;
    els.introSectionCards.replaceChildren();
    state.exam.sections.forEach(section => {
      const card = document.createElement('article');
      card.className = 'intro-section-card';
      card.innerHTML = `<span>${section.id === 'listening' ? '听' : section.id === 'reading' ? '读' : '写'}</span>
        <div><strong>${escapeHtml(section.title)}</strong><small>${section.questionCount} câu · ${section.durationMinutes} phút · ${section.parts.length} phần nhỏ</small></div>`;
      els.introSectionCards.append(card);
    });
    updateResumeButton();
    showOnly(els.introView);
  } catch (error) {
    console.error(error);
    toast(error.message || 'Không tải được đề thi.');
    showOnly(els.homeView);
  }
}

function selectedMode() {
  return $('input[name="examMode"]:checked')?.value || 'official';
}

function latestAttempt(mode = selectedMode()) {
  if (!state.exam) return Promise.resolve(null);
  return AttemptStore.latest({
    ownerId: getOwnerId(state.auth?.user), examId: state.exam.id, level: state.exam.level, mode
  });
}

let resumeRequest = 0;
async function updateResumeButton() {
  const request = ++resumeRequest;
  els.resumeBtn.hidden = true;
  els.startBtn.disabled = true;
  const policy = state.auth.user
    ? 'Tự lưu theo tài khoản. Bấm Tạm dừng trước khi rời để giữ thời gian.'
    : 'Khách chỉ lưu trong phiên này. Đăng nhập trước khi thi để lưu lâu dài.';
  els.draftNote.textContent = policy + (state.questions.some(q => SUBJECTIVE_WRITING_TYPES.has(q.questionType))
    ? ' Khi nộp, nội dung tự luận được gửi tới Gemini để chấm.' : '');
  try {
    const saved = await latestAttempt();
    if (request !== resumeRequest || !saved) return;
    const done = Object.values(saved.answers || {}).filter(hasAnswer).length;
    const time = saved.pausedAt && saved.mode === 'official' ? ' · còn ' + formatDuration(Math.max(0, Math.ceil((saved.sectionDeadline-saved.pausedAt)/1000))) : '';
    els.draftNote.textContent += ' Đã làm ' + done + '/' + state.questions.length + ' câu' + time + '.';
    els.resumeBtn.hidden = false;
    els.resumeBtn.textContent = `Tiếp tục lượt ${saved.mode === 'official' ? 'thi thật' : 'luyện tập'}`;
  } catch {
    if (request === resumeRequest) {
      toast('Chưa tải được lượt thi đang làm. Vui lòng mở lại đề.');
      resumeRequest++;
    }
  } finally {
    if (request === resumeRequest) els.startBtn.disabled = false;
  }
}

function getSectionQuestions(sectionIndex) {
  return state.questions.filter(question => question.sectionIndex === sectionIndex);
}

function preloadListeningWindow(startIndex, count = 3) {
  const listening = state.questions.filter(question => question.sectionId === 'listening' && question.audioPath);
  state.preloadAudios.forEach(audio => {
    audio.removeAttribute('src');
    audio.load();
  });
  state.preloadAudios = listening.slice(startIndex, startIndex + count).map(question => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.src = question.audioPath;
    return audio;
  });
}

function firstIndexOfSection(sectionIndex) {
  return state.questions.findIndex(question => question.sectionIndex === sectionIndex);
}

function lastIndexOfSection(sectionIndex) {
  return state.questions.reduce((last, question, index) => question.sectionIndex === sectionIndex ? index : last, -1);
}

async function startExam(resume = false) {
  if (!resume && !els.resumeBtn.hidden && !confirm('Bắt đầu mới sẽ thay thế lượt đang làm ở chế độ này. Tiếp tục?')) return;
  if (!state.auth.user && state.questions.some(question => SUBJECTIVE_WRITING_TYPES.has(question.questionType))) {
    toast('Vui lòng đăng nhập để bài tự luận được lưu và AI có thể chấm.');
    setTimeout(() => state.auth.goToLogin(), 800);
    return;
  }
  const mode = selectedMode();
  let saved;
  if (resume) {
    const exam = state.exam;
    try {
      saved = await latestAttempt(mode);
    } catch (error) {
      toast(error.message);
      return;
    }
    if (exam !== state.exam || mode !== selectedMode()) return;
    if (!saved) { void updateResumeButton(); return; }
    if (saved.standardVersion && saved.standardVersion !== exam.standardVersion) {
      toast('Đề đã đổi phiên bản. Hãy bắt đầu lượt mới.');
      return;
    }
  }
  const version = resume ? saved.contentVersion || 'original' : 'skills-1';
  if ((state.exam.contentVersion || 'original') !== version) {
    const meta = state.meta;
    try {
      const loaded = await loadExam(examPath(meta, version));
      if (meta !== state.meta || mode !== selectedMode()) return;
      state.exam = loaded;
      state.questions = flattenQuestions(loaded);
      state.answerKey = null;
    } catch (error) {
      toast(error.message);
      return;
    }
  }
  state.store?.close();
  state.mode = mode;
  state.attemptId = saved?.attemptId || createAttemptId();
  state.store = new AttemptStore({
    ownerId: getOwnerId(state.auth.user),
    examId: state.exam.id,
    level: state.exam.level,
    attemptId: state.attemptId,
    mode,
    onError: () => toast('Chưa đồng bộ bản nháp. Hãy kiểm tra mạng.')
  });
  state.answers = saved?.answers || {};
  state.tokenOrders = saved?.tokenOrders || {};
  state.flags = saved?.flags || {};
  state.currentSectionIndex = Number.isInteger(saved?.currentSectionIndex) ? saved.currentSectionIndex : 0;
  state.unlockedSectionIndex = mode === 'practice'
    ? state.exam.sections.length - 1
    : (Number.isInteger(saved?.unlockedSectionIndex) ? saved.unlockedSectionIndex : state.currentSectionIndex);
  state.currentIndex = Number.isInteger(saved?.currentIndex) ? saved.currentIndex : firstIndexOfSection(state.currentSectionIndex);
  const breakMs = saved?.pausedAt ? Math.max(0, Date.now() - saved.pausedAt) : 0;
  state.pausedMs = (saved?.pausedMs || 0) + breakMs;
  state.pausedAt = 0;
  state.sectionDeadline = saved?.sectionDeadline ? saved.sectionDeadline + breakMs : 0;
  state.hsk6Phase = saved?.hsk6Phase || null;
  state.startedAt = Number(saved?.startedAt || Date.now());
  state.submitted = false;
  state.answerKey = null;
  state.lastResult = null;
  audioController.setCounts(saved?.audioPlayCounts || {});

  els.examLevel.textContent = state.exam.level;
  els.examTitle.textContent = state.exam.title;
  els.attemptModeLabel.textContent = mode === 'official' ? 'Chế độ thi thật' : 'Chế độ luyện tập';
  els.finishSectionBtn.hidden = mode !== 'official';
  els.submitBtn.hidden = mode === 'official' && state.currentSectionIndex < state.exam.sections.length - 1;
  if (saved && state.mode === 'official' && state.sectionDeadline && state.sectionDeadline <= Date.now()) {
    showOnly(els.examView);
    renderNavigator();
    handleTimerExpired();
    return;
  }
  setupSectionTimer(Boolean(saved));
  renderNavigator();
  renderQuestion();
  if (saved?.audioQuestion === audioController.questionId) audioController.restorePosition(saved.audioPosition);
  saveProgress();
  showOnly(els.examView);
}

function setupSectionTimer(resuming) {
  sectionTimer.stop();
  if (state.mode === 'practice') {
    els.timer.textContent = 'Luyện tập';
    els.timer.classList.remove('is-warning');
    return;
  }
  const section = state.exam.sections[state.currentSectionIndex];
  if (section.id === 'writing' && state.exam.levelNumber === 6 && !state.hsk6Phase) {
    state.hsk6Phase = 'source_reading';
  }
  let duration = section.durationMinutes * 60;
  if (state.hsk6Phase === 'source_reading') duration = 10 * 60;
  if (state.hsk6Phase === 'summary_writing') duration = 35 * 60;
  const deadline = resuming && state.sectionDeadline ? state.sectionDeadline : 0;
  state.sectionDeadline = sectionTimer.start({ durationSeconds: duration, deadline });
}

function updateTimer(seconds) {
  state.timerRemaining = seconds;
  els.timer.textContent = formatDuration(seconds);
  els.timer.classList.toggle('is-warning', seconds <= 300);
  if (seconds % 10 === 0 && state.timerSaved !== seconds) { state.timerSaved = seconds; saveProgress(); }
}

function handleTimerExpired() {
  if (state.exam.levelNumber === 6 && state.exam.sections[state.currentSectionIndex].id === 'writing' && state.hsk6Phase === 'source_reading') {
    state.hsk6Phase = 'summary_writing';
    state.sectionDeadline = 0;
    setupSectionTimer(false);
    renderQuestion();
    saveProgress();
    toast('Hết 10 phút đọc. Bài nguồn đã được ẩn; bạn có 35 phút để viết tóm tắt.');
    return;
  }
  if (state.currentSectionIndex < state.exam.sections.length - 1) {
    advanceSection(true);
  } else {
    submitExam(true);
  }
}

function currentQuestion() {
  return state.questions[state.currentIndex];
}

function renderQuestion() {
  const question = currentQuestion();
  if (!question) return;
  state.currentSectionIndex = question.sectionIndex;
  const sectionQuestions = getSectionQuestions(question.sectionIndex);
  const answeredInSection = sectionQuestions.filter(item => hasAnswer(state.answers[item.id])).length;

  els.sectionName.textContent = question.sectionTitle;
  els.partName.textContent = question.partTitle;
  els.progressText.textContent = `Câu ${question.examNumber || state.currentIndex + 1}/${state.questions.length}`;
  els.sectionProgress.textContent = `${question.sectionTitle}: ${answeredInSection}/${sectionQuestions.length} câu đã làm`;
  els.questionInstruction.textContent = question.instruction || '';
  els.questionPrompt.textContent = question.prompt || '';
  els.questionPrompt.hidden = question.prompt === question.instruction || question.questionType === 'reorder';
  els.answerArea.classList.toggle('is-visual', !!question.visual);
  els.questionContext.classList.toggle('is-symbol', question.questionType === 'true_false' && /\p{Extended_Pictographic}/u.test(question.context || ''));
  els.questionContextHanzi.textContent = question.context || '';
  if (question.gapNumber) {
    const label = '（' + question.gapNumber + '）';
    els.questionContextHanzi.innerHTML = escapeHtml(question.context).replace(label, '<mark>' + label + '</mark>');
  }
  els.questionContextPinyin.textContent = question.contextPinyin || '';
  els.questionContext.hidden = !question.context;
  els.questionContextPinyin.hidden = !question.contextPinyin;
  els.questionHanzi.textContent = question.hanzi || '';
  els.questionPinyin.textContent = question.pinyin || question.promptPinyin || '';
  els.questionText.hidden = !(question.hanzi || question.promptPinyin);
  els.questionPinyin.hidden = !(question.pinyin || question.promptPinyin);
  els.questionImage.hidden = !question.imagePath;
  if (question.imagePath) {
    els.questionImage.src = question.imagePath;
    els.questionImage.alt = question.imageAlt || 'Hình minh họa câu hỏi';
  } else {
    els.questionImage.removeAttribute('src');
  }

  renderHsk6Source(question);
  renderAnswer(question);
  renderQuestionAudio(question);
  els.flagBtn.classList.toggle('is-flagged', Boolean(state.flags[question.id]));
  els.flagBtn.setAttribute('aria-pressed', String(Boolean(state.flags[question.id])));
  els.flagBtn.textContent = state.flags[question.id] ? 'Đã đánh dấu' : 'Đánh dấu câu';

  const sectionFirst = firstIndexOfSection(question.sectionIndex);
  const sectionLast = lastIndexOfSection(question.sectionIndex);
  els.prevBtn.disabled = state.mode === 'official' ? state.currentIndex <= sectionFirst : state.currentIndex === 0;
  els.nextBtn.textContent = state.currentIndex === sectionLast
    ? (question.sectionIndex === state.exam.sections.length - 1 ? 'Kiểm tra trước khi nộp' : 'Hoàn thành phần')
    : 'Câu tiếp';
  els.finishSectionBtn.hidden = state.mode !== 'official';
  els.submitBtn.hidden = state.mode === 'official' && question.sectionIndex < state.exam.sections.length - 1;
  updateNavigator();
}

function renderHsk6Source(question) {
  const isSummary = question.questionType === 'summary_writing';
  els.hsk6SourceNotice.hidden = !isSummary;
  if (!isSummary) return;
  if (state.mode === 'practice' || state.hsk6Phase === 'source_reading') {
    els.hsk6SourceNotice.innerHTML = `<strong>Giai đoạn đọc bài nguồn</strong><p>${escapeHtml(question.sourceText)}</p>
      <small>Trong chế độ thi thật, ô viết bị khóa trong 10 phút này và bài nguồn sẽ tự ẩn khi hết giờ.</small>`;
  } else {
    els.hsk6SourceNotice.innerHTML = '<strong>Giai đoạn viết tóm tắt</strong><p>Bài nguồn đã được ẩn. Hãy viết khoảng 400 chữ, chỉ tóm tắt nội dung và không thêm quan điểm cá nhân.</p>';
  }
}

function renderAnswer(question) {
  els.answerArea.replaceChildren();
  const saved = state.answers[question.id] ?? '';
  if (question.questionType === 'single_choice') {
    question.options.forEach(option => {
      const label = document.createElement('label');
      label.className = 'answer-option';
      label.innerHTML = `<input type="radio" name="answer" value="${escapeHtml(option.id)}" ${String(saved) === String(option.id) ? 'checked' : ''}>
        <span class="option-copy"><span class="option-hanzi"><strong>${escapeHtml(option.id)}.</strong> ${escapeHtml(option.text)}</span>
        ${option.pinyin ? `<span class="option-pinyin">${escapeHtml(option.pinyin)}</span>` : ''}</span>`;
      label.querySelector('input').addEventListener('change', event => setAnswer(question.id, event.target.value));
      els.answerArea.append(label);
    });
    return;
  }
  if (question.questionType === 'true_false') {
    [['true', 'Đúng'], ['false', 'Sai']].forEach(([id, text]) => {
      const label = document.createElement('label');
      label.className = 'answer-option';
      label.innerHTML = `<input type="radio" name="answer" value="${id}" ${String(saved) === id ? 'checked' : ''}><span>${text}</span>`;
      label.querySelector('input').addEventListener('change', event => setAnswer(question.id, event.target.value));
      els.answerArea.append(label);
    });
    return;
  }
  if (question.questionType === 'reorder' && Array.isArray(question.tokens)) {
    const board = new ReorderBoard({
      questionId: question.id,
      unit: question.unit,
      tokens: question.tokens,
      savedOrder: state.tokenOrders[question.id],
      onChange: (answer, order) => {
        state.tokenOrders[question.id] = order;
        setAnswer(question.id, order.length === question.tokens.length ? answer : '');
      },
    });
    els.answerArea.append(board.element);
    return;
  }
  if (question.tokens) {
    const tokens = document.createElement('div');
    tokens.className = 'word-tokens';
    question.tokens.forEach(token => {
      const span = document.createElement('span');
      span.textContent = token;
      tokens.append(span);
    });
    els.answerArea.append(tokens);
  }
  const long = ['long_writing', 'summary_writing'].includes(question.questionType);
  const input = document.createElement(long ? 'textarea' : 'input');
  input.className = long ? 'answer-textarea' : 'answer-input';
  input.value = saved;
  input.placeholder = question.placeholder || 'Nhập câu trả lời';
  if (long) input.rows = 10;
  const sourceLocked = question.questionType === 'summary_writing'
    && state.mode === 'official'
    && state.hsk6Phase === 'source_reading';
  input.disabled = sourceLocked;
  const helper = document.createElement('div');
  helper.className = 'writing-helper';
  const updateHelper = () => {
    if (!long) return;
    const check = evaluateWriting(question, input.value);
    helper.textContent = `${check.characters} chữ${check.targetCharacters ? ` / mục tiêu ${check.targetCharacters}` : ''}`
      + (check.missingWords.length ? ` · Còn thiếu: ${check.missingWords.join('、')}` : '');
  };
  input.addEventListener('input', event => {
    setAnswer(question.id, event.target.value, false);
    updateHelper();
  });
  input.addEventListener('blur', () => saveProgress());
  els.answerArea.append(input);
  if (long) {
    updateHelper();
    els.answerArea.append(helper);
  }
}

function setAnswer(questionId, value, rerender = true) {
  state.answers[questionId] = value;
  saveProgress();
  if (rerender) updateNavigator();
  else updateAnsweredCount();
}

function renderQuestionAudio(question) {
  const listening = question.sectionId === 'listening' && question.audioPath;
  els.examAudioPanel.hidden = !listening;
  if (!listening) {
    audioController.stop();
    return;
  }
  const changed = audioController.setQuestion(question, state.mode);
  els.examAudioTitle.textContent = `Audio ${question.partTitle.toLowerCase()} · câu ${question.examNumber || state.currentIndex + 1}`;
  els.audioRule.textContent = state.mode === 'official'
    ? `Phát tự động tối đa ${question.repeatCount} lần; không tua hoặc nghe lại.`
    : 'Chế độ luyện tập cho phép nghe lại.';
  if (state.mode === 'official' && changed && audioController.canPlay()) {
    window.setTimeout(() => {
      if (state.pausedAt || state.submitted || audioController.questionId !== question.id) return;
      audioController.play().catch(() => {
      toast('Trình duyệt chặn phát tự động. Hãy bấm “Phát audio”.');
      });
    }, 120);
  }
  const listeningIndex = state.questions.filter(item => item.sectionId === 'listening').findIndex(item => item.id === question.id);
  if (listeningIndex >= 0) preloadListeningWindow(listeningIndex + 1, 3);
}

function renderAudioState(audioState) {
  const playing = Boolean(audioState.playing);
  els.audioPlayBtn.textContent = playing ? 'Đang phát…' : 'Phát audio';
  els.audioPlayBtn.setAttribute('aria-pressed', String(playing));
  els.audioPlayBtn.disabled = playing || (state.mode === 'official' && audioState.ended);
  if (state.store && Number(audioState.playCount) > 0) saveProgress();
}

function renderNavigator() {
  els.questionNavigator.replaceChildren();
  state.exam.sections.forEach((section, sectionIndex) => {
    const group = document.createElement('section');
    group.className = 'navigator-section';
    group.dataset.sectionIndex = sectionIndex;
    group.innerHTML = `<div class="navigator-section__title"><strong>${escapeHtml(section.title)}</strong><span></span></div><div class="navigator-numbers"></div>`;
    const holder = group.querySelector('.navigator-numbers');
    getSectionQuestions(sectionIndex).forEach((question, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nav-number';
      button.textContent = question.examNumber || state.questions.indexOf(question) + 1;
      button.dataset.questionId = question.id;
      button.dataset.index = state.questions.indexOf(question);
      button.setAttribute('aria-label', `${section.title}, câu ${button.textContent}`);
      button.addEventListener('click', () => navigateTo(Number(button.dataset.index)));
      holder.append(button);
    });
    els.questionNavigator.append(group);
  });
  updateNavigator();
}

function updateNavigator() {
  $$('.navigator-section').forEach(group => {
    const sectionIndex = Number(group.dataset.sectionIndex);
    const locked = state.mode === 'official' && sectionIndex !== state.currentSectionIndex;
    group.classList.toggle('is-locked', locked);
    const sectionQuestions = getSectionQuestions(sectionIndex);
    const answered = sectionQuestions.filter(question => hasAnswer(state.answers[question.id])).length;
    group.querySelector('.navigator-section__title span').textContent = `${answered}/${sectionQuestions.length}`;
    group.querySelectorAll('.nav-number').forEach(button => {
      const questionId = button.dataset.questionId;
      button.disabled = locked;
      button.classList.toggle('is-current', Number(button.dataset.index) === state.currentIndex);
      button.classList.toggle('is-answered', hasAnswer(state.answers[questionId]));
      button.classList.toggle('is-flagged', Boolean(state.flags[questionId]));
    });
  });
  updateAnsweredCount();
}

function updateAnsweredCount() {
  const answered = state.questions.filter(question => hasAnswer(state.answers[question.id])).length;
  els.answeredCount.textContent = `${answered}/${state.questions.length}`;
}

function navigateTo(index) {
  const target = state.questions[index];
  if (!target) return;
  if (state.mode === 'official' && target.sectionIndex !== state.currentSectionIndex) {
    toast(target.sectionIndex < state.currentSectionIndex ? 'Phần này đã bị khóa.' : 'Bạn chưa thể mở phần tiếp theo.');
    return;
  }
  state.currentIndex = index;
  renderQuestion();
  saveProgress();
  closeAnswerSheet();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function nextQuestion() {
  const question = currentQuestion();
  const sectionLast = lastIndexOfSection(question.sectionIndex);
  if (state.currentIndex < sectionLast) {
    navigateTo(state.currentIndex + 1);
    return;
  }
  if (state.mode === 'official' && question.sectionIndex < state.exam.sections.length - 1) {
    advanceSection(false);
  } else if (question.sectionIndex === state.exam.sections.length - 1) {
    toast('Bạn đang ở câu cuối. Hãy kiểm tra phiếu trả lời trước khi nộp.');
    openAnswerSheet();
  } else {
    navigateTo(state.currentIndex + 1);
  }
}

function advanceSection(auto) {
  const section = state.exam.sections[state.currentSectionIndex];
  const unanswered = getSectionQuestions(state.currentSectionIndex).filter(question => !hasAnswer(state.answers[question.id])).length;
  if (!auto) {
    const message = unanswered
      ? `Phần ${section.title} còn ${unanswered} câu trống. Khi chuyển phần bạn không thể quay lại. Vẫn tiếp tục?`
      : `Kết thúc phần ${section.title}? Sau khi chuyển phần bạn không thể quay lại.`;
    if (!window.confirm(message)) return;
  }
  audioController.stop();
  state.currentSectionIndex += 1;
  state.unlockedSectionIndex = state.currentSectionIndex;
  state.currentIndex = firstIndexOfSection(state.currentSectionIndex);
  state.sectionDeadline = 0;
  state.hsk6Phase = null;
  setupSectionTimer(false);
  renderNavigator();
  renderQuestion();
  saveProgress();
  toast(auto ? `Hết giờ. Đã chuyển sang phần ${state.exam.sections[state.currentSectionIndex].title}.` : `Đã bắt đầu phần ${state.exam.sections[state.currentSectionIndex].title}.`);
}

async function pauseExam() {
  if (state.submitted || state.pausedAt || !state.store) return;
  if (state.store.conflict) return toast('Lượt thi đang mở ở tab khác.');
  if (state.mode === 'official' && state.sectionDeadline <= Date.now()) return;
  state.pausedAt = Date.now();
  sectionTimer.stop();
  els.examView.inert = true;
  els.examAudio.pause();
  try {
    saveProgress(true);
    await state.store.flush();
    if (state.store.conflict) throw new Error();
    state.store.close();
    state.store = null;
    showOnly(els.introView);
    await updateResumeButton();
    toast(state.auth.user ? 'Đã tạm dừng và lưu vào tài khoản.' : 'Đã dừng. Giữ tab này để làm tiếp.');
  } catch {
    state.pausedAt = 0;
    setupSectionTimer(true);
    saveProgress();
    toast('Chưa lưu được. Đồng hồ đã chạy lại, hãy kiểm tra mạng.');
  } finally {
    els.examView.inert = false;
  }
}

function saveProgress(pausing = false) {
  if (!state.store || state.submitted || (state.pausedAt && !pausing)) return;
  try {
    state.store.save({
      answers: state.answers,
      tokenOrders: state.tokenOrders,
      flags: state.flags,
      currentIndex: state.currentIndex,
      currentSectionIndex: state.currentSectionIndex,
      unlockedSectionIndex: state.unlockedSectionIndex,
      sectionDeadline: state.sectionDeadline,
      hsk6Phase: state.hsk6Phase,
      audioPlayCounts: audioController.getCounts(),
      startedAt: state.startedAt,
      pausedAt: state.pausedAt,
      pausedMs: state.pausedMs,
      audioQuestion: audioController.questionId,
      audioPosition: els.examAudio.ended ? 0 : els.examAudio.currentTime || 0,
      standardVersion: state.exam.standardVersion,
      contentVersion: state.exam.contentVersion || 'original',
    });
  } catch (error) {
    if (pausing) throw error;
    toast(error.message);
  }
}

async function submitExam(auto = false) {
  if (state.submitted || state.pausedAt) return;
  if (state.store?.conflict) { toast('Lượt thi này đang mở ở tab khác.'); return; }
  const unanswered = state.questions.filter(question => !hasAnswer(state.answers[question.id])).length;
  if (!auto && !window.confirm(unanswered ? `Bạn còn ${unanswered} câu trống. Vẫn nộp bài?` : 'Nộp bài ngay?')) return;
  saveProgress();
  state.submitted = true;
  els.examView.inert = true;
  sectionTimer.stop();
  audioController.stop();
  try {
    state.answerKey = await loadAnswerKey(state.exam);
    const result = scoreExam(state.exam, state.questions, state.answerKey, state.answers);
    result.elapsedSeconds = Math.max(0, Math.round((Date.now() - state.startedAt - state.pausedMs) / 1000));
    result.examId = state.exam.id;
    result.answers = structuredClone(state.answers);
    result.attemptId = state.attemptId;
    result.mode = state.mode;
    result.standardVersion = state.exam.standardVersion;
    result.contentVersion = state.exam.contentVersion || 'original';
    const subjectiveAnswers = Object.fromEntries(state.questions
      .filter(question => SUBJECTIVE_WRITING_TYPES.has(question.questionType) && hasAnswer(state.answers[question.id]))
      .map(question => [question.id, state.answers[question.id]]));
    result.writingSyncStatus = Object.keys(subjectiveAnswers).length ? 'syncing' : 'not_needed';
    result.cloudSyncStatus = state.auth.user ? 'syncing' : 'session_only';
    result.writingSubmissionIds = [];
    state.lastResult = result;
    if (state.auth.user) {
      if (Object.keys(subjectiveAnswers).length) {
        try {
          const submitted = await state.auth.submitWritingAttempt({
            attemptId:state.attemptId,
            testId:state.exam.id,
            contentVersion:state.exam.contentVersion || 'original',
            answers:state.answers,
            mode:state.mode,
            elapsedSeconds:result.elapsedSeconds,
          });
          result.writingSyncStatus = 'submitted';
          result.cloudSyncStatus = 'synced';
          result.writingSubmissionIds = submitted.submissions.map(item => item.submissionId);
          result.writingSubmissions = submitted.submissions;
        } catch (error) {
          console.warn('Không gửi được bài tự luận; bản nháp chưa được đóng.', error);
          result.writingSyncStatus = 'failed';
          result.cloudSyncStatus = 'sync_failed';
          result.writingSyncErrorCode = error.code || 'writing_sync_failed';
        }
      } else {
        try {
          await state.auth.syncResult?.(result);
          result.cloudSyncStatus = 'synced';
        } catch (error) {
          result.cloudSyncStatus = 'sync_failed';
          console.warn('Không đồng bộ được kết quả; bản nháp chưa được đóng.', error);
        }
      }
    }
    if (result.cloudSyncStatus !== 'sync_failed') {
      try { await state.store.complete(result); }
      catch (error) { console.warn('Kết quả đã lưu, chưa đóng được bản nháp.', error); }
    } else {
      await state.store.flush().catch(() => {});
    }
    renderResult(auto);
    showOnly(els.resultView);
    if (result.writingSyncStatus === 'submitted') void refreshGrades(result);
  } catch (error) {
    state.submitted = false;
    if (state.sectionDeadline > Date.now()) setupSectionTimer(true);
    console.error(error);
    toast('Chưa thể chấm bài. Bài làm vẫn được lưu, hãy thử lại.');
  } finally {
    els.examView.inert = false;
  }
}

const rounded = value => Math.round(value * 100) / 100;

async function refreshGrades(result) {
  if (result.grading) return;
  result.grading = true;
  result.gradeNotice = 'Đang cập nhật điểm từng câu viết…';
  renderResult(false);
  try {
    const { submissions } = await state.auth.listWritingSubmissions({
      attemptId: result.attemptId, grade: Boolean(result.pendingWritingMax)
    });
    if (state.lastResult !== result) return;
    if (!submissions.length) throw new Error('Chưa tìm thấy bài viết. Hãy cập nhật điểm sau.');
    result.writingSubmissions = submissions;
    const graded = submissions.filter(item => item.finalScore != null);
    const pending = submissions.filter(item => item.finalScore == null);
    result.writingEarned = rounded(graded.reduce((n,item) => n + item.finalScore, 0));
    result.pendingWritingMax = rounded(pending.reduce((n,item) => n + item.maxScore, 0));
    result.finalEarned = rounded(result.objectiveEarned + result.writingEarned);
    result.finalStatus = pending.length ? 'pending_writing' : result.finalEarned >= result.passPoints ? 'passed' : 'not_passed';
    const next = Math.max(...pending.map(item => item.retryAt || 0));
    result.gradeNotice = !pending.length ? 'Đã chấm phần viết' :
      pending.some(item => item.exhausted) ? 'Bài đã lưu, cần giáo viên kiểm tra.' :
      next > Date.now() ? 'Bài đã lưu. Thử chấm lại sau ' + new Date(next).toLocaleString('vi-VN') :
      'Bài đã lưu, còn câu đang chờ chấm.';
  } catch (error) {
    result.gradeNotice = error.message || 'Chưa tải được điểm. Bài đã lưu.';
  } finally {
    result.grading = false;
    if (state.lastResult === result && !els.resultView.hidden) {
      const reviewing = !els.reviewList.hidden;
      renderResult(false);
      if (reviewing) {
        els.reviewList.hidden = false;
        els.reviewBtn.textContent = 'Ẩn đáp án';
      }
    }
  }
}

function writingFeedback(result) {
  const failed = result.writingSyncStatus === 'failed';
  const rows = result.writingSubmissions || [];
  els.writingStatus.hidden = !result.pendingWritingMax && !rows.length && !result.gradeNotice;
  if (els.writingStatus.hidden) return;
  els.writingStatus.innerHTML = '<strong>' + escapeHtml(failed ? 'Chưa gửi được bài tự luận.' : result.gradeNotice || 'Đã lưu bài viết') + '</strong>';
  for (const [i, question] of state.questions.entries()) {
    const row = rows.find(item => item.questionId === question.id);
    if (!row) continue;
    const score = row.finalScore == null ? 'Chờ chấm' : rounded(row.finalScore) + '/' + rounded(row.maxScore);
    const box = document.createElement('article');
    box.className = 'grade-line';
    box.innerHTML = '<b>Câu ' + (i+1) + ' · ' + score + '</b><p lang="zh-CN">' + escapeHtml(row.answer) + '</p>'
      + (row.feedback ? '<p>' + escapeHtml(row.feedback) + '</p>' : '')
      + (row.suggestedAnswer ? '<p><b>Gợi ý sửa</b> · ' + escapeHtml(row.suggestedAnswer) + '</p>' : '');
    els.writingStatus.append(box);
  }
  if (!result.grading && (failed || result.pendingWritingMax || !rows.length)) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost';
    btn.textContent = failed ? 'Gửi lại bài tự luận' : 'Cập nhật điểm viết';
    btn.onclick = failed ? retryWritingSubmission : () => refreshGrades(result);
    els.writingStatus.append(btn);
  }
}

function renderResult(auto) {
  const result = state.lastResult;
  els.resultTitle.textContent = state.exam.title;
  els.resultScore.textContent = result.finalEarned ?? result.objectiveEarned;
  els.resultMaxScore.textContent = result.finalMax;
  els.resultSummary.textContent = auto
    ? 'Hệ thống đã tự kết thúc lượt thi khi hết giờ.'
    : (result.pendingWritingMax ? 'Điểm tạm tính. Còn ' + result.pendingWritingMax + ' điểm tự luận chờ chấm.' : (result.finalStatus === 'passed' ? 'Bạn đã đạt ngưỡng của đề.' : 'Bạn chưa đạt ngưỡng của đề.'));
  els.resultSaveStatus.textContent = result.cloudSyncStatus === 'synced'
    ? 'Đã lưu trong tài khoản.'
    : (result.cloudSyncStatus === 'sync_failed'
      ? 'Chưa gửi được kết quả lên tài khoản. Hãy thử lại.'
      : 'Kết quả chỉ hiển thị trong phiên này.');
  writingFeedback(result);
  els.resultSections.replaceChildren();
  result.sections.forEach(section => {
    const item = document.createElement('article');
    const writing = section.id === 'writing';
    const earned = rounded(section.earned + (writing ? result.writingEarned || 0 : 0));
    const pending = writing ? result.pendingWritingMax : 0;
    item.innerHTML = '<span>' + escapeHtml(section.title) + '</span><strong>' + earned + '/' + rounded(section.objectiveMax + section.pendingMax) + '</strong><small>'
      + (pending ? pending + ' điểm chờ chấm' : writing ? 'Điểm phần viết' : section.correct + '/' + section.total + ' câu đúng') + '</small>';
    els.resultSections.append(item);
  });
  els.correctCount.textContent = result.correct;
  els.wrongCount.textContent = result.wrong;
  els.unansweredCount.textContent = result.unanswered;
  els.resultTime.textContent = formatDuration(result.elapsedSeconds);
  els.weakTypes.hidden = !result.weakTypes.length;
  if (result.weakTypes.length) {
    els.weakTypes.innerHTML = `<strong>Dạng câu cần luyện thêm:</strong> ${result.weakTypes.map(item => `${escapeHtml(item.type)} (${item.correct}/${item.total})`).join(', ')}`;
  }
  if (!result.pendingWritingMax && result.cloudSyncStatus === 'sync_failed') {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn';
    retry.textContent = 'Gửi lại kết quả';
    retry.addEventListener('click', async () => {
      retry.disabled = true;
      try {
        await state.auth.syncResult(result);
        result.cloudSyncStatus = 'synced';
        await state.store.complete(result).catch(() => {});
        renderResult(auto);
      } catch {
        toast('Chưa gửi được kết quả. Hãy thử lại.');
      } finally {
        retry.disabled = false;
      }
    });
    els.resultSaveStatus.append(' ', retry);
  }
  els.reviewBtn.hidden = !result.details?.length;
  els.reviewList.hidden = true;
  els.reviewBtn.textContent = 'Xem đáp án & transcript';
}

async function retryWritingSubmission(event) {
  const button = event?.currentTarget;
  if (!state.auth.user || !state.lastResult || state.lastResult.writingSyncStatus !== 'failed') return;
  button.disabled = true;
  button.textContent = 'Đang gửi…';
  try {
    const submitted = await state.auth.submitWritingAttempt({
      attemptId:state.attemptId,
      testId:state.exam.id,
      contentVersion:state.exam.contentVersion || 'original',
      answers:state.answers,
      mode:state.mode,
      elapsedSeconds:state.lastResult.elapsedSeconds,
    });
    state.lastResult.writingSyncStatus = 'submitted';
    state.lastResult.cloudSyncStatus = 'synced';
    state.lastResult.writingSyncErrorCode = null;
    state.lastResult.writingSubmissionIds = submitted.submissions.map(item => item.submissionId);
    state.lastResult.writingSubmissions = submitted.submissions;
    await state.store.complete(state.lastResult).catch(() => {});
    renderResult(false);
    void refreshGrades(state.lastResult);
  } catch (error) {
    console.warn(error);
    button.disabled = false;
    button.textContent = 'Gửi lại bài tự luận';
    toast('Vẫn chưa gửi được. Bài làm trên thiết bị này chưa bị mất.');
  }
}

function renderReview() {
  if (!state.lastResult || !state.answerKey) return;
  els.reviewList.replaceChildren();
  state.lastResult.details.forEach((detail, index) => {
    const article = document.createElement('article');
    article.className = `review-item ${detail.isCorrect === true ? 'is-correct' : detail.isCorrect === false ? 'is-wrong' : 'is-pending'}`;
    const q = detail.question;
    const code = detail.keyEntry?.correctAnswer;
    const option = q.options?.find(o => o.id === code);
    const answer = option ? code + '. ' + option.text : code === 'true' ? 'Đúng' : code === 'false' ? 'Sai'
      : code ?? detail.keyEntry?.acceptedAnswers?.join(' / ') ?? 'Xem nhận xét phần viết';
    article.innerHTML = `<span class="eyebrow">${escapeHtml(detail.question.sectionTitle)} · Câu ${index + 1}</span>
      <h3>${escapeHtml(q.prompt || q.instruction)}</h3>
      ${q.context ? '<p lang="zh-CN">' + escapeHtml(q.context) + '</p>' : ''}
      ${q.unit === 'clause' ? '<p>' + escapeHtml(q.tokens.join(' / ')) + '</p>' : ''}
      ${(q.options || []).map(o => '<p>' + escapeHtml(o.id + '. ' + o.text) + '</p>').join('')}
      <p><strong>Bạn trả lời:</strong> ${escapeHtml(detail.userAnswer || 'Bỏ trống')}</p>
      <p><strong>Đáp án/chấm:</strong> ${escapeHtml(answer)}</p>
      ${detail.question.transcript ? `<details><summary>Transcript</summary><p lang="zh-CN">${escapeHtml(detail.question.transcript)}</p></details>` : ''}
      ${detail.keyEntry?.explanation ? `<p class="explanation">${escapeHtml(detail.keyEntry.explanation)}</p>` : ''}
      ${detail.writingCheck ? `<p>Kiểm tra cơ bản: ${detail.writingCheck.characters} chữ; ${detail.writingCheck.missingWords.length ? `thiếu ${escapeHtml(detail.writingCheck.missingWords.join('、'))}` : 'đủ từ bắt buộc'}.</p>` : ''}`;
    els.reviewList.append(article);
  });
  els.reviewList.hidden = false;
  els.reviewBtn.textContent = 'Ẩn đáp án';
  els.reviewList.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function playIntro(path, button) {
  if (!path) return;
  try {
    els.introAudio.pause();
    els.introAudio.src = path;
    button.disabled = true;
    await els.introAudio.play();
    els.introAudio.addEventListener('ended', () => { button.disabled = false; }, { once: true });
  } catch (error) {
    button.disabled = false;
    console.error(error);
    toast('Không thể phát audio hướng dẫn.');
  }
}

function openAnswerSheet() {
  els.answerSheet.classList.add('is-open');
  els.sheetScrim.hidden = false;
  els.openSheetBtn.setAttribute('aria-expanded', 'true');
}

function closeAnswerSheet() {
  els.answerSheet?.classList.remove('is-open');
  if (els.sheetScrim) els.sheetScrim.hidden = true;
  els.openSheetBtn?.setAttribute('aria-expanded', 'false');
}

function bindEvents() {
  $('#findExam').oninput = renderExamCards;
  $('#revision').onclose = () => $$('#revision audio').forEach(a => a.pause());
  els.backToListBtn.addEventListener('click', () => {
    renderExamCards();
    showOnly(els.homeView);
  });
  $$('input[name="examMode"]').forEach(input => input.addEventListener('change', updateResumeButton));
  els.startBtn.addEventListener('click', () => startExam(false));
  els.resumeBtn.addEventListener('click', () => startExam(true));
  els.pauseBtn.addEventListener('click', pauseExam);
  els.prevBtn.addEventListener('click', () => navigateTo(state.currentIndex - 1));
  els.nextBtn.addEventListener('click', nextQuestion);
  els.finishSectionBtn.addEventListener('click', () => {
    if (state.currentSectionIndex < state.exam.sections.length - 1) advanceSection(false);
    else submitExam(false);
  });
  els.submitBtn.addEventListener('click', () => submitExam(false));
  els.flagBtn.addEventListener('click', () => {
    const question = currentQuestion();
    state.flags[question.id] = !state.flags[question.id];
    renderQuestion();
    saveProgress();
  });
  els.audioPlayBtn.addEventListener('click', () => audioController.play().catch(error => toast(error.message || 'Không thể phát audio.')));
  els.soundTestBtn.addEventListener('click', () => playIntro(state.exam.introAudio.soundTest, els.soundTestBtn));
  els.introViBtn.addEventListener('click', () => playIntro(state.exam.introAudio.vi, els.introViBtn));
  els.introZhBtn.addEventListener('click', () => playIntro(state.exam.introAudio.zh, els.introZhBtn));
  els.openSheetBtn.addEventListener('click', openAnswerSheet);
  els.closeSheetBtn.addEventListener('click', closeAnswerSheet);
  els.sheetScrim.addEventListener('click', closeAnswerSheet);
  els.reviewBtn.addEventListener('click', () => {
    if (els.reviewList.hidden) renderReview();
    else {
      els.reviewList.hidden = true;
      els.reviewBtn.textContent = 'Xem đáp án & transcript';
    }
  });
  els.retryBtn.addEventListener('click', () => {
    if (state.lastResult?.fromHistory) return openIntro(state.meta);
    showOnly(els.introView);
    updateResumeButton();
  });
  els.resultHomeBtn.addEventListener('click', async () => {
    await loadSavedResults();
    renderExamCards();
    showOnly(els.homeView);
  });
  els.loginBtn.addEventListener('click', () => state.auth.goToLogin());
  els.logoutBtn.addEventListener('click', async () => {
    await state.auth.signOut();
    location.reload();
  });
  window.CCFlushLearningProgress = () => {
    saveProgress();
    return state.store?.flush();
  };
  window.addEventListener('beforeunload', event => {
    saveProgress();
    if (!els.examView.hidden) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      saveProgress();
      state.store?.flush().catch(() => {});
      els.examAudio.pause();
    }
  });
}

async function init() {
  bindEvents();
  try {
    state.config = await loadConfig();
    state.auth = await createAuthAdapter(state.config);
    const ownerId = getOwnerId(state.auth.user);
    window.addEventListener('cc-auth-state-changed', event => {
      if (ownerId === getOwnerId(event.detail?.user)) return;
      sectionTimer.stop();
      state.store?.close();
      state.answers = {};
      state.savedResults = [];
      state.lastResult = null;
      for (const view of [els.examView, els.resultView, els.introView, els.homeView]) view.replaceChildren();
      location.reload();
    });
    setupUser();
    state.index = await loadExamIndex(state.config);
    const [accessSettings] = await Promise.all([
      state.auth.getExamAccessSettings().catch(error => {
        console.warn('Không tải được cấu hình quyền đề thi; dùng cấu hình mặc định.', error);
        return {};
      }),
      loadSavedResults(),
      AttemptStore.migrateOwnedDrafts(ownerId, state.index).catch(() => {
        toast('Chưa chuyển được bản nháp cũ vào tài khoản. Vui lòng kiểm tra mạng.');
      }),
    ]);
    state.accessSettings = accessSettings || {};
    renderLevelCards();
    renderExamCards();
    showOnly(els.homeView);
  } catch (error) {
    console.error(error);
    els.loadingView.innerHTML = `<p>Không thể khởi tạo phòng thi: ${escapeHtml(error.message)}</p>`;
  }
}

init();

import { startFinalQuiz, renderPractice, handlePracticeAction, handlePracticeChange, submitPractice, resetPractice, resetPracticeAccount } from './self-study-practice.js?v=lesson-load-2';

const $ = (selector) => document.querySelector(selector);
const panel = $('#study-panel');
const catalog = $('#study-catalog');
const pageSize = 12;
const cache = new Map();
const emptyProgress = () => ({ personal: [], marks: {} });
let memory = emptyProgress();
let legacy;
let createAccount;
let account;
let accountPhase = 'checking';
const guestLessons = new Map();
const initialParams = new URLSearchParams(location.search);
const requestedVolume = Number(initialParams.get('tap'));
const camVolume = initialParams.get('bo') === 'cam' ? ([3,4,5].includes(requestedVolume) ? requestedVolume : 3) : null;
const book = camVolume ? 'cam' + camVolume : '';
const root = camVolume ? 'assets/courses/cam/' + camVolume + '/' : 'assets/courses/hsk-standard/hsk6/';
const lastLesson = () => book ? memory.lastByBook?.[book] : memory.last;
document.querySelector('[data-study-series="' + (camVolume ? 'cam' : 'hsk') + '"]').setAttribute('aria-current', 'page');
if (camVolume) {
  const volumes = $('#study-volumes');
  volumes.hidden = false;
  volumes.innerHTML = [3,4,5].map(volume =>
    `<a href="tu-hoc.html?bo=cam&amp;tap=${volume}" ${volume === camVolume ? 'aria-current="page"' : ''}>Hán ngữ ${volume}</a>`).join('');
}

const selectedLesson = Number(initialParams.get('bai')) || undefined;
let index;
let annotations = {};
let supplements = {};
const lessonDetails = new Map();
const studyData = 'assets/data/self-study/';
let audioIndex;
let extraWords;

function loadDetails(id) {
  if (camVolume) return;
  if (!lessonDetails.has(id)) {
    const pending = getJson(studyData + 'lessons/' + id + '.json').then(({notes, details}) => {
      annotations[id] = notes;
      supplements[id] = details;
    }).catch(error => {
      lessonDetails.delete(id);
      throw error;
    });
    lessonDetails.set(id, pending);
  }
  return lessonDetails.get(id);
}

async function loadMarkedDetails(marks) {
  if (camVolume) return;
  const ids = new Set(Object.values(marks).map(mark =>
    mark?.word?.id?.match(/^hsk-standard-hsk6-l(\d+)-v\d+$/)?.[1]
  ).filter(id => id >= 21 && id <= 40));
  await Promise.allSettled(Array.from(ids, loadDetails));
}
let camMeaningCorrections = {};
let current;
let view = 'words';
let query = '';
let visible = pageSize;
let showTranslation = !camVolume;
let showPinyin = false;
let activeAudio = 0;
let playingButton;
let loadRequest = 0;
let noticeTimer;
let dictionary;
let lessonBank;
let personalLookup;

export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);
export const simplify = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/đ/g, 'd').replace(/[\p{P}\s]/gu, '');
const e = escapeHtml;

function accountStatus() {
  if (accountPhase === 'ready') return 'Sổ từ và tiến độ được lưu trong tài khoản của bạn.';
  if (accountPhase === 'checking') return 'Đang kiểm tra tài khoản…';
  if (accountPhase === 'loading') return 'Đang tải sổ từ và tiến độ…';
  if (accountPhase === 'error') return 'Chưa kết nối được với tiến độ tài khoản.';
  return 'Đăng nhập để lưu sổ từ và tiến độ trên các thiết bị.';
}

function accountControls() {
  const link = 'profile.html?return=' + encodeURIComponent(location.pathname + location.search);
  if (accountPhase === 'guest') return `<a class="study-btn study-btn--primary" href="${e(link)}">Đăng nhập</a>`;
  if (accountPhase === 'error') return '<button class="study-btn" data-action="retry-account" type="button">Thử lại</button>';
  if (accountPhase === 'ready' && legacy) {
    return '<button class="study-btn" data-action="import-progress" type="button">Nhập sổ từ và tiến độ cũ</button>';
  }
  return '';
}

function updateAccountStatus() {
  $('#study-account-status').textContent = accountStatus();
  $('#study-account-controls').innerHTML = accountControls();
}

function requireAccount() {
  if (accountPhase === 'ready') return true;
  if (accountPhase === 'guest') {
    openView('saved');
  } else {
    announce(accountStatus());
  }
  return false;
}

async function changeProgress(write) {
  const session = account;
  if (!requireAccount()) return false;
  try {
    const next = await write(session);
    if (session !== account) return false;
    memory = next;
    refreshReviewWords();
    if (current) renderProgress();
    return true;
  } catch {
    if (session === account) announce('Chưa lưu được thay đổi. Hãy kiểm tra kết nối rồi thử lại.');
    return false;
  }
}

async function loadAccount(user) {
  const session = user ? createAccount(window.CCFirebase, user.uid) : null;
  if (account !== undefined) {
    resetPracticeAccount();
    guestLessons.clear();
  }
  account = session;
  accountPhase = session ? 'loading' : 'guest';
  memory = emptyProgress();
  showTranslation = !camVolume;
  clearTimeout(personalLookup?.timer);
  personalLookup = null;
  stopAudio();
  updateAccountStatus();
  render();
  if (!session) return;
  try {
    const data = await session.load();
    if (account !== session) return;
    await loadMarkedDetails(data.marks || {});
    if (account !== session) return;
    memory = data;
    refreshReviewWords();
    accountPhase = 'ready';
    updateAccountStatus();
    render();
    if (current) void rememberLesson(current.lessonId);
  } catch {
    if (account !== session) return;
    accountPhase = 'error';
    updateAccountStatus();
    render();
  }
}

function rememberLesson(id) {
  if (accountPhase !== 'ready' || lastLesson() === id) return;
  return changeProgress(session => session.rememberLesson(id, book));
}

function lessonUrl(id, section) {
  const url = new URL('tu-hoc.html', location.href);
  if (camVolume) {
    url.searchParams.set('bo', 'cam');
    url.searchParams.set('tap', camVolume);
  }
  if (id) url.searchParams.set('bai', id);
  if (section) url.searchParams.set('muc', section);
  return url.pathname + url.search;
}

function recordKey(id) { return (book || 'hsk6') + '-' + id; }

function lessonRecord(id) {
  const key = recordKey(id);
  if (account) return memory.lessons?.[key] || {};
  return guestLessons.get(key) || {};
}

async function updateLessonRecord(change) {
  const key = recordKey(current.lessonId);
  if (account) return changeProgress(session => session.updateLesson(key, change));
  if (accountPhase === 'checking' || window.CCFirebase?.auth?.currentUser) {
    announce('Đang kết nối tài khoản. Vui lòng thử lại sau ít giây.');
    return false;
  }
  guestLessons.set(key, change(lessonRecord(current.lessonId)));
  renderMilestones();
  return true;
}

const stepCount = record => [record.words, record.passage, record.result].filter(Boolean).length;
const examScore = result => Math.round(100 * result.correct / result.total);

function renderCatalog() {
  const records = index.map(item => lessonRecord(item.lessonId));
  const done = records.filter(record => stepCount(record) === 3).length;
  const continuing = index.find((item, i) => item.lessonId === lastLesson() && !records[i].result)
    || index.find((item, i) => stepCount(records[i]) > 0 && !records[i].result)
    || index.find((item, i) => !records[i].result);
  const destination = (id, record) => lessonUrl(id, record.result ? 'result' : record.words && !record.passage ? 'passage' : undefined);
  const cards = index.map((item, i) => {
    const record = records[i];
    const steps = stepCount(record);
    const title = supplements[item.lessonId]?.viTitle || item.viTitle || item.title?.split(' - ')[1];
    return `<li><a class="study-path-card" href="${e(destination(item.lessonId, record))}" data-state="${steps === 3 ? 'done' : steps ? 'active' : 'new'}">
      <span class="study-node">${item.lessonId}</span><div class="study-path-body">
      <span class="study-path-meta">Bài ${item.lessonId} · ${steps === 3 ? 'Đã hoàn thành' : steps ? 'Đang học' : 'Chưa học'}</span>
      <strong lang="zh-CN">${e(supplements[item.lessonId]?.hanzi || item.chineseTitle)}</strong>
      ${title ? `<span>${e(title)}</span>` : ''}
      <progress aria-label="Tiến độ bài ${item.lessonId}" value="${steps}" max="3"></progress>
      <small>${steps}/3 phần${record.result ? ' · ' + examScore(record.result) + '/100 điểm' : ''}</small></div>
      <span aria-hidden="true">›</span></a></li>`;
  }).join('');
  catalog.innerHTML = `<header class="study-path-head"><div><p class="study-path-meta">${camVolume ? 'Giáo trình của Cam' : 'Tự học HSK'}</p>
    <h1>${camVolume ? 'Hán ngữ ' + camVolume : 'HSK 6 · Tập 2'}</h1><p>${done}/${index.length} bài đã hoàn thành</p></div>
    ${continuing ? `<a class="study-btn study-btn--primary" href="${e(destination(continuing.lessonId, lessonRecord(continuing.lessonId)))}">Vào bài ${continuing.lessonId} →</a>` : ''}</header>
    <h2 class="study-path-title">Mục lục bài học</h2><ol class="study-path-list">${cards}</ol>`;
}

function renderMilestones() {
  const record = lessonRecord(current.lessonId);
  const steps = stepCount(record);
  const examReady = record.words && record.passage;
  $('#study-milestones').innerHTML = `<div class="study-stage-head"><strong>Tiến độ bài ${current.lessonId}</strong><span>${steps}/3 phần</span></div>
    <progress aria-label="Tiến độ toàn bài" value="${steps}" max="3"></progress>
    <div class="study-row"><button type="button" class="study-btn" data-go="words">${record.words ? '✓' : '1.'} Ôn từ mới</button>
    <button type="button" class="study-btn" data-go="passage">${record.passage ? '✓' : '2.'} Đọc bài khóa</button>
    ${record.result ? `<button type="button" class="study-btn" data-go="result">✓ Kết quả · ${examScore(record.result)}/100</button>` :
      `<button type="button" class="study-btn" data-action="start-final" ${examReady ? '' : 'disabled'}>3. Kiểm tra cuối bài</button>`}</div>
    ${examReady ? '' : '<small>Hoàn tất ôn từ và đọc bài khóa để mở kiểm tra cuối bài.</small>'}`;
}

function beginFinal() {
  const record = lessonRecord(current.lessonId);
  if (!record.words || !record.passage) return;
  startFinalQuiz(current.words);
  openView('practice');
}

async function finishFinal(correct, total, missed) {
  const result = { correct, total, missed: missed.map(word => word.id) };
  return updateLessonRecord(record => ({ ...record, result, best: Math.max(record.best || 0, examScore(result)) }));
}

function renderResult() {
  const record = lessonRecord(current.lessonId);
  if (!record.result) {
    panel.innerHTML = '<p class="study-card">Kết quả sẽ xuất hiện khi bạn hoàn thành kiểm tra cuối bài.</p>';
    return;
  }
  const { correct, total, missed } = record.result;
  const next = index[index.findIndex(item => item.lessonId === current.lessonId) + 1];
  const review = current.words.filter(word => missed.includes(word.id));
  panel.innerHTML = `<section class="study-card study-result"><p class="study-path-meta">Đã hoàn thành bài ${current.lessonId}</p>
    <h2>Kết quả cuối bài</h2><p class="study-score">${examScore(record.result)}<small>/100 điểm</small></p>
    <p>Đúng ${correct}/${total} câu · Điểm cao nhất ${record.best}/100</p>
    ${review.length ? `<h3>Từ cần ôn lại</h3><ul>${review.map(word => `<li><b lang="zh-CN">${e(word.hanzi)}</b> · ${e(word.meaning)}</li>`).join('')}</ul>` : '<p>Bạn đã trả lời đúng tất cả các câu.</p>'}
    <div class="study-row"><a class="study-btn study-btn--primary" href="${e(lessonUrl(next?.lessonId))}">${next ? 'Sang bài ' + next.lessonId : 'Về mục lục'} →</a>
    <button type="button" class="study-btn" data-action="start-final">Làm lại</button></div></section>`;
}

function announce(message) {
  const item = $('#study-notice');
  item.textContent = message;
  item.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { item.hidden = true; }, 4300);
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Không tải được dữ liệu bài học.');
  return response.json();
}

function annotateWord(word, note = {}, revision = {}) {
  return { ...word, ...note, ...revision, type: revision.type || note.type || word.type || word.partOfSpeech };
}

function refreshReviewWords() {
  for (const mark of Object.values(memory.marks)) {
    const word = mark?.word;
    if (word && camMeaningCorrections[word.id]) mark.word = { ...word, meaning: camMeaningCorrections[word.id] };
    const lessonId = word?.id?.match(/^hsk-standard-hsk6-l(\d+)-v\d+$/)?.[1];
    const revisions = supplements[lessonId]?.words;
    if (!revisions) continue;
    const revision = revisions[word.hanzi] || Object.values(revisions).find((entry) => entry.hanzi === word.hanzi);
    mark.word = annotateWord(word, annotations[lessonId]?.[word.id], revision);
    if (mark.word.context && !mark.word.context.includes(mark.word.hanzi)) delete mark.word.context;
  }
}

function makeLesson(raw) {
  const notes = annotations[raw.lessonId] || {};
  const details = supplements[raw.lessonId] || {};
  const passage = makePassage(raw.lessonText, details.passage);
  if (details.readingAudio) {
    passage.forEach((row, i) => { row.playbackRange = details.readingAudio.ranges[i]; });
  }
  const sentences = passage.flatMap((row) => row.chinese.match(/[^。！？；]+[。！？；]?/gu) || []);
  const withNotes = (word) => {
    const result = annotateWord(word, notes[word.id], details.words?.[word.hanzi]);
    result.context = sentences.find((sentence) => sentence.includes(result.hanzi) && sentence.length <= 120) || '';
    return result;
  };
  return {
    ...raw,
    audioFile: raw.audioFile || details.readingAudio?.file,
    chineseTitle: details.hanzi || raw.chineseTitle,
    words: raw.vocabulary.map(withNotes),
    extra: [...raw.extendedVocabulary.map(withNotes), ...(details.extra || [])],
    grammarNotes: raw.grammar || details.grammar || [],
    tasks: raw.exercises || details.exercises || [],
    passage,
    viTitle: raw.viTitle || details.viTitle,
    goal: details.goal || 'Học từ trong ngữ cảnh, nghe bài khóa và vận dụng qua bài tập.'
  };
}

async function start() {
  [index, camMeaningCorrections] = await Promise.all([
    getJson(camVolume ? root + 'index.json' : studyData + 'lessons/index.json'),
    getJson(studyData + 'cam-meaning-corrections.json?v=1').catch(() => ({}))
  ]);
  refreshReviewWords();
  const linked = selectedLesson;
  if (!index.some(item => item.lessonId === linked)) return renderCatalog();
  catalog.hidden = true;
  $('#study-back').href = lessonUrl();
  $('[data-catalog-link]').href = lessonUrl();
  $('#study-lesson-page').hidden = false;
  await loadLesson(linked);
  const section = initialParams.get('muc');
  if (current?.lessonId === linked && ['words', 'extra', 'passage', 'grammar', 'practice','result'].includes(section)) {
    if (section === 'practice') resetPractice('exercises');
    openView(section, false);
    const term = initialParams.get('q')?.slice(0, 100);
    if (term && ['words', 'extra'].includes(section)) {
      query = term;
      render();
    }
  }
}

async function loadLesson(id) {
  const entry = index.find((item) => item.lessonId === id);
  if (!entry) return;
  const request = ++loadRequest;
  stopAudio();
  current = null;
  $('[data-go="quiz"]').disabled = true;
  panel.innerHTML = '<p class="study-card" role="status">Đang tải bài học…</p>';
  try {
    if (!cache.has(id)) {
      const [raw] = await Promise.all([getJson(root + entry.file), loadDetails(id)]);
      if (raw.volume !== (camVolume || 2) || raw.lessonId !== id) throw new Error('Bài không thuộc giáo trình đã chọn.');
      cache.set(id, makeLesson(raw));
    }
    if (request !== loadRequest) return;
    current = cache.get(id);
    if (selectedLesson) void rememberLesson(id);
    const address = new URL(location.href);
    if (Number(address.searchParams.get('bai')) !== id) {
      address.searchParams.delete('muc');
      address.searchParams.delete('q');
    }
    address.searchParams.set('bai', id);
    history.replaceState(null, '', address);
    resetPractice();
    $('#study-title').textContent = current.viTitle || current.title.split(' - ').slice(1).join(' - ') || current.title;
    $('#study-hanzi').textContent = current.chineseTitle;
    $('#study-meta').textContent = `${camVolume ? 'GIÁO TRÌNH CỦA CAM · HÁN NGỮ ' + camVolume : 'HSK 6 · TẬP 2'} · BÀI ${id}`;
    $('#study-goal').textContent = current.goal;
    $('#study-source').textContent = `${camVolume ? 'Hán ngữ ' + camVolume : 'HSK 6 Sách giáo khoa 2'} · trang ${current.sourcePage.at(0)}–${current.sourcePage.at(-1)}`;
    $('[data-go="quiz"]').disabled = false;
    openView('words', false);
  } catch {
    if (request === loadRequest) panel.innerHTML = '<div class="study-card"><p>Không tải được bài học.</p><button type="button" class="study-btn" data-action="retry-lesson">Thử lại</button></div>';
  }
}

function lessonWords() { return [...current.words, ...current.extra]; }
function allWords() { return [...new Map([...current.words, ...current.extra, ...memory.personal, ...savedWords()].map((word) => [word.id, word])).values()]; }
function savedWords() {
  const words = [...cache.values()].flatMap((lesson) => [...lesson.words, ...lesson.extra]);
  const saved = Object.values(memory.marks).filter((mark) => mark.saved && mark.word).map((mark) => mark.word);
  return [...new Map([...saved, ...words.filter((word) => memory.marks[word.id]?.saved), ...memory.personal].map((word) => [word.id, word])).values()];
}
function dueWords() {
  const due = [];
  const now = Date.now();
  const revisedWords = new Map([...cache.values()].flatMap(lesson => [...lesson.words, ...lesson.extra])
    .map(word => [word.id, word]));
  for (const mark of Object.values(memory.marks)) {
    if (mark.word && mark.due && mark.due <= now) due.push(revisedWords.get(mark.word.id) || mark.word);
  }
  return due.sort((a,b) => memory.marks[a.id].due - memory.marks[b.id].due);
}

export async function rateWord(word, remembered) {
  if (!account) return true;
  return changeProgress(session => session.updateWord(word.id, (marks) => {
    const former = marks[word.id] || {};
    const streak = remembered ? Math.min((former.streak || 0) + 1, 5) : 0;
    const delay = remembered ? [1, 3, 7, 14, 30][streak - 1] * 86400000 : 0;
    marks[word.id] = { ...former, word, streak, due: Date.now() + delay };
  }));
}

function renderProgress() {
  renderMilestones();
  const learned = current.words.filter((word) => memory.marks[word.id]?.streak > 0).length;
  $('#study-progress-text').textContent = accountPhase === 'ready' ? `${learned}/${current.words.length} từ đã nhớ` : accountStatus();
  $('#study-progress').hidden = accountPhase !== 'ready';
  $('#study-due').hidden = accountPhase !== 'ready';
  const meter = $('#study-progress');
  meter.max = current.words.length;
  meter.value = learned;
  $('#study-due').textContent = `Đến hạn ôn · ${dueWords().length} từ`;
}

const soundGlyph = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/></svg>';

async function studyAudio(mode, text) {
  audioIndex ??= getJson(studyData + 'audio.json').catch(() => {
    audioIndex = null;
    return {};
  });
  const file = (await audioIndex)[mode]?.[text];
  return /^[a-f0-9]{64}\.mp3$/.test(file || '') ? 'assets/audio/self-study/' + file : '';
}

export function audioButton(text, mode, title = 'Nghe phát âm', lookup = '', id = '') {
  return `<button type="button" class="study-btn study-sound study-btn--icon" data-action="audio" data-text="${e(text)}" data-mode="${mode}" data-lookup="${e(lookup)}" data-id="${e(id)}" aria-label="${e(title)}" title="${e(title)}" aria-pressed="false">${soundGlyph}</button>`;
}

function safeWordAudio(value) {
  if (!value) return '';
  try {
    const url = new URL(value, document.baseURI);
    if (url.origin === location.origin && /^\/assets\/audio\/(?:self-study|learning\/web)\/[a-f0-9]{64}\.mp3$/.test(url.pathname)) {
      return url.pathname + url.search;
    }
  } catch {}
  return '';
}

function stopAudio() {
  activeAudio++;
  window.CCAudio?.stop();
  playingButton?.setAttribute('aria-pressed', 'false');
  playingButton = null;
}

function makePassage(rows, annotations = []) {
  const passage = [];
  for (const [index, row] of rows.entries()) {
    const note = annotations[index];
    if (note?.skip || /^(?:[①-⑩]|[（(]?(?:分别改编|改编|选自|摘自|节选)|作者[：:])/u.test(row.chinese.trim()) || row.speaker === '编著') continue;
    const original = cleanLine(row.chinese);
    const body = note?.zh ?? (note?.replacements || []).reduce((content, [before, after]) => content.replaceAll(before, after), original);
    const prefix = note?.prefix ?? (row.speaker && row.speaker !== 'Bài đọc' ? row.speaker + '：' : '');
    const text = prefix + body;
    if (!text) continue;
    const vi = note?.vi ?? row.vietnamese;
    const previous = note?.continueFromPrevious && passage.at(-1);
    if (previous) {
      previous.chinese += text;
      previous.vietnamese += ' ' + vi;
      previous.endPage = row.sourcePage;
    } else {
      passage.push({ chinese: text, pinyin: row.pinyin, playbackRange: row.playbackRange, vietnamese: vi, sourcePage: row.sourcePage, endPage: row.endPage || row.sourcePage });
    }
  }
  return passage;
}

function cleanLine(text) {
  return text.replace(/^.{0,40}?[（(]\d+\s*字[）)]\s*(?:\d{2}-1\s*)?/u, '').trim();
}

function readingAudio(text, playbackRange) {
  const filename = current.audioFile;
  if (!/^lesson-\d{2}-[a-f0-9]{12}\.mp3$/.test(filename || '')) return null;
  const folder = camVolume ? 'assets/audio/cam/' + camVolume : 'assets/audio/self-study/readings';
  return { text, mode: 'passage', audioSrc: folder + '/' + filename + '?v=reading1',
    allowDirectSource: true, allowBrowserFallback: false, playbackRange };
}

async function play(button, items) {
  const stop = button === playingButton;
  stopAudio();
  if (stop) return;
  const request = activeAudio;
  playingButton = button;
  button.setAttribute('aria-pressed', 'true');
  try {
    if (!window.CCAudio) throw new Error('Speech service unavailable.');
    for (const item of items) {
      if (request !== activeAudio) return;
      if (item.lookupStudyAudio) {
        item.audioSrc = await studyAudio(item.mode, item.text);
        item.allowDirectSource = Boolean(item.audioSrc);
        if (request !== activeAudio) return;
      }
      await window.CCAudio.speak(item);
    }
  } catch {
    if (request === activeAudio) announce('Chưa thể phát audio. Hãy nhấn lại để thử.');
  } finally {
    if (request === activeAudio) {
      playingButton = null;
      button.setAttribute('aria-pressed', 'false');
    }
  }
}

function heading(title, description = '', right = '') {
  return `<header class="study-heading"><div><h2>${e(title)}</h2>${description ? `<p class="study-muted">${e(description)}</p>` : ''}</div>${right}</header>`;
}

function wordCard(word) {
  const saved = Boolean(memory.marks[word.id]?.saved);
  const details = word.example || word.context || word.usage || word.collocations?.length;
  return `<article class="study-card study-word">
    <div class="study-word__head"><div><h3 lang="zh-CN">${e(word.hanzi)}</h3>
      <p class="study-word__pinyin">${e(word.pinyin)}</p><p class="study-word__type">${e(word.type || 'Từ loại cần đối chiếu')}</p></div>
      <div class="study-row">${audioButton(word.hanzi, 'vocabulary', 'Nghe từ ' + word.hanzi, '', word.id)}
        ${word.personal ? '' : `<button type="button" class="study-btn study-btn--icon" data-action="save" data-id="${e(word.id)}" aria-label="${e('Lưu từ ' + word.hanzi)}" aria-pressed="${saved}">${saved ? '★' : '☆'}</button>`}</div></div>
    <p class="study-word__meaning">${e(word.meaning)}</p>
    ${!details && word.sourcePage ? `<p class="study-muted">Tr. ${e(word.sourcePage)}</p>` : ''}
    ${details ? `<details><summary>Ví dụ và cách dùng</summary>
      ${word.sourcePage ? `<p class="study-muted">Tr. ${e(word.sourcePage)}</p>` : ''}
      ${word.usage ? `<p>${e(word.usage)}</p>` : ''}
      ${word.collocations?.length ? `<ul class="study-row study-list">${word.collocations.map((item) => `<li class="study-chip" lang="zh-CN">${e(item)}</li>`).join('')}</ul>` : ''}
      ${word.example ? `<div class="study-example study-line"><div><p lang="zh-CN">${e(word.example.zh)}</p><p class="study-muted">${e(word.example.pinyin)}</p><p>${e(word.example.vi)}</p></div>${audioButton(word.example.zh, 'example', 'Nghe ví dụ')}</div>` : ''}
      ${word.context ? `<p class="study-muted">Trong bài khóa</p><p lang="zh-CN">${e(word.context)}</p>` : ''}</details>` : ''}
    <div class="study-row"><button type="button" class="study-btn study-btn--quiet" data-action="write" data-id="${e(word.id)}">Đặt câu →</button>
      ${word.personal ? `<button type="button" class="study-btn study-btn--quiet" data-action="edit" data-id="${e(word.id)}">Sửa</button>` : ''}</div></article>`;
}

function getGroup() {
  return ({ words: current.words, extra: current.extra, saved: savedWords(), due: dueWords() })[view] || [];
}

function updateWordResults() {
  const group = getGroup();
  const filter = simplify(query);
  const results = group.filter((word) => [word.hanzi, word.pinyin, word.meaning, word.type].some((field) => simplify(field).includes(filter)));
  const message = results.length ? '' : query ? 'Không tìm thấy từ phù hợp.' : view === 'due' ? 'Chưa có từ đến hạn ôn.' : view === 'extra' ? 'Bạn có thể bổ sung từ theo chủ đề vào Sổ từ của tôi.' : 'Sổ từ chưa có mục nào.';
  $('#study-word-count').textContent = `${results.length} từ`;
  $('#study-word-results').innerHTML = results.length ? results.slice(0, visible).map(wordCard).join('') : `<p class="study-card">${message}</p>`;
  $('#study-more').hidden = results.length <= visible;
}

function renderWords() {
  const title = { words:'Từ mới', extra:'Từ mở rộng', saved:'Sổ từ của tôi', due:'Từ đến hạn ôn' }[view];
  if (['saved','due'].includes(view) && accountPhase !== 'ready') {
    panel.innerHTML = heading(title) + `<section class="study-card study-stack"><p>${e(accountStatus())}</p><div>${accountControls()}</div></section>`;
    return;
  }
  const group = getGroup();
  panel.innerHTML = heading(title, '', '<input type="search" id="study-search" placeholder="Chữ Hán, pinyin, nghĩa…" aria-label="Tìm từ">') +
    `<div class="study-row"><span class="study-muted" id="study-word-count" role="status"></span>
      ${group.length ? '<button type="button" class="study-btn" data-action="quiz-group">Kiểm tra nhóm này</button>' : ''}
      ${['saved','extra'].includes(view) ? '<button type="button" class="study-btn" data-action="edit">Thêm từ cá nhân</button>' : ''}
    </div><div class="study-words" id="study-word-results"></div>
    <button type="button" class="study-btn" id="study-more" data-action="more" hidden>Xem thêm từ</button>`;
  $('#study-search').value = query;
  updateWordResults();
}

function readingLine(row, index) {
  const isTitle = /^[（(][一二三四五六七八九十]+[)）]/u.test(row.chinese);
  const speaker = !isTitle && row.chinese.match(/^([\p{Script=Han}·]{1,7})[：:]/u);
  const chinese = speaker
    ? '<strong class="study-speaker">' + e(speaker[0]) + '</strong>' + e(row.chinese.slice(speaker[0].length))
    : e(row.chinese);
  const tag = isTitle ? 'h3' : 'p';
  return `<div class="study-line${isTitle ? ' study-line--title' : ''}"><div>
    <${tag} class="study-original" lang="zh-CN">${chinese}</${tag}>
    ${row.pinyin ? `<p class="study-pinyin-row" lang="zh-Latn" ${showPinyin ? '' : 'hidden'}>${e(row.pinyin)}</p>` : ''}
    ${row.vietnamese ? `<p class="study-translation-row" lang="vi" ${showTranslation ? '' : 'hidden'}>${e(row.vietnamese)}</p>` : ''}</div>
    <button type="button" class="study-btn study-sound study-btn--icon" data-action="passage-audio" data-index="${index}" aria-label="Nghe đoạn ${index + 1}" title="Nghe đoạn ${index + 1}" aria-pressed="false">${soundGlyph}</button></div>`;
}

function renderPassage() {
  const bookName = camVolume ? 'Hán ngữ ' + camVolume : 'HSK 6 · Tập 2';
  panel.innerHTML = `<article class="study-card study-reading" aria-labelledby="reading-title">
    <header class="study-reading__head"><p class="study-reading__meta">${bookName} · Bài ${current.lessonId} · Bài khóa</p>
    <h2 id="reading-title" lang="zh-CN">${e(current.chineseTitle)}</h2>
    ${current.viTitle ? `<p lang="vi" class="study-muted">${e(current.viTitle)}</p>` : ''}
    <div class="study-row">
    <button type="button" class="study-btn" data-action="all-audio" aria-pressed="false">${soundGlyph} Nghe cả bài</button>
    ${camVolume ? `<button type="button" class="study-btn" data-action="pinyin" aria-pressed="${showPinyin}">Pinyin</button>` : ''}
    <button type="button" class="study-btn" data-action="translation" aria-pressed="${showTranslation}">Bản dịch</button></div></header>
    ${current.passage.map(readingLine).join('')}</article>`;
}

let grammarBank;
export async function getGrammar(sentence = '') {
  if (!grammarBank) grammarBank = getJson('assets/data/tang-thu-cac/grammar.json').then((d) => d.items)
    .catch(() => { grammarBank = null; return []; });
  const terms = (value) => String(value).match(/\p{Script=Han}+/gu) || [];
  const raw = current.passage.map((row) => row.chinese).join('');
  const contextual = (items, passage) => items.filter((item) => {
    const keys = terms(item.title).filter((key) => key.length > 1);
    return keys.length && keys.every((key) => passage.includes(key));
  });
  const lessonGrammar = current.grammarNotes;
  const bank = contextual(await grammarBank, sentence || raw);
  return [...lessonGrammar, ...bank.filter((item) => !lessonGrammar.some((note) => note.title === item.title))]
    .slice(0, sentence ? 5 : 8);
}

async function renderGrammar() {
  panel.innerHTML = heading('Ngữ pháp', 'Cấu trúc trong bài và đối chiếu Tàng Thư Các.') + '<p class="study-muted">Đang tải cấu trúc…</p>';
  const lesson = current;
  const items = await getGrammar();
  if (current !== lesson || view !== 'grammar') return;
  panel.innerHTML = heading('Ngữ pháp', 'Cấu trúc trong bài và đối chiếu Tàng Thư Các.', '<a class="study-btn" href="vocabulary.html#grammar">Mở Tàng Thư Các ↗</a>') +
    items.map((item) => `<article class="study-card study-stack"><h3>${e(item.title)}</h3>${item.sourcePage ? `<p class="study-muted">Theo sách · tr. ${e(item.sourcePage)}</p>` : ''}<p class="study-prompt">${e(item.pattern)}</p>
      <p>${e(item.explanation)}</p>${(item.examples || []).slice(0, 2).map((ex) => `<div class="study-example"><p lang="zh-CN">${e(ex.zh)}</p><p>${e(ex.vi)}</p></div>`).join('')}</article>`).join('') +
    (!items.length ? '<p class="study-card">Tra các mẫu câu trong Tàng Thư Các.</p>' : '');
}

const notebookFields = ['pinyin', 'type', 'meaning', 'example'];
const hanziKey = (text) => String(text ?? '').normalize('NFKC').trim();

async function lookupNotebookWord(text) {
  const exact = (word) => hanziKey(word.hanzi) === text || hanziKey(word.traditional) === text;
  const lessonMatch = lessonWords().find(exact);
  if (lessonMatch) return lessonMatch;
  if (!camVolume) {
    extraWords ??= getJson(studyData + 'lessons/extra-words.json').catch(() => {
      extraWords = null;
      return [];
    });
    const extraMatch = (await extraWords).find(exact);
    if (extraMatch) return extraMatch;
  }

  dictionary ??= Promise.allSettled([
    getJson('assets/data/all.json'),
    getJson('assets/data/tang-thu-cac/standard-hanzi-8105-additions.json'),
    getJson('assets/data/tang-thu-cac/hsk-2026-dictionary-additions.json')
      .then(({ items }) => items.map(({ hanzi, readings }) => ({ hanzi, ...readings[0] })))
  ]).then((results) => {
    if (results.some((result) => result.status === 'rejected')) dictionary = null;
    return results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  });
  const entries = await dictionary;
  const entry = entries.find(exact);
  if (entry) {
    const example = entry.examples?.find((item) => item.hanzi);
    return {
      hanzi: entry.hanzi, pinyin: entry.pinyin,
      type: entry.type === 'Chữ Hán chuẩn' ? '' : entry.type,
      meaning: entry.meaning_vi || entry.meaning,
      example: example && { zh: example.hanzi, pinyin: example.pinyin, vi: example.translation }
    };
  }

  lessonBank ??= Promise.allSettled(index.map(async ({ lessonId, file }) => {
    if (cache.has(lessonId)) return cache.get(lessonId);
    const [raw] = await Promise.all([getJson(root + file), loadDetails(lessonId)]);
    return makeLesson(raw);
  })).then((results) => {
    if (results.some((result) => result.status === 'rejected')) lessonBank = null;
    return results.flatMap((result) => result.status === 'fulfilled'
      ? [...result.value.words, ...result.value.extra] : []);
  });
  return (await lessonBank).find(exact);
}

function schedulePersonalLookup(form) {
  const state = personalLookup;
  const text = hanziKey(form.elements.hanzi.value);
  if (state.text === text) return;
  if (playingButton?.dataset.action === 'notebook-audio') stopAudio();
  state.text = text;
  const request = ++state.request;
  state.audio = '';
  state.example = null;
  clearTimeout(state.timer);
  for (const field of notebookFields) {
    if (state.filled.has(field) && form.elements[field].value === state.filled.get(field)) form.elements[field].value = '';
  }
  state.filled.clear();
  form.querySelector('[data-notebook-preview]').hidden = true;
  const status = form.querySelector('[role="status"]');
  if (!/\p{Script=Han}/u.test(text)) {
    status.textContent = '';
    return;
  }
  status.textContent = 'Đang tra trong ngân hàng từ…';
  state.timer = setTimeout(async () => {
    const stillEditing = () => form.isConnected && personalLookup === state && state.request === request;
    const word = await lookupNotebookWord(text).catch(() => null);
    if (!stillEditing()) return;
    if (word) {
      const example = word.example || (word.context ? { zh: word.context } : null);
      const values = { ...word, example: example?.zh };
      for (const field of notebookFields) {
        const input = form.elements[field];
        if (!input.value.trim() && values[field]) {
          input.value = values[field];
          state.filled.set(field, input.value);
        }
      }
      state.example = example;
    }
    status.textContent = word ? 'Đã tra được từ. Bạn có thể bổ sung hoặc sửa các ô trước khi lưu.'
      : 'Chưa thấy từ này trong ngân hàng. Bạn có thể tự điền.';

    const pronunciation = word?.hanzi || text;
    const audio = await studyAudio('vocabulary', pronunciation)
      || await window.CCAudio?.findStaticAudio?.(pronunciation).catch(() => '');
    if (!stillEditing()) return;
    state.audio = safeWordAudio(audio);
    const preview = form.querySelector('[data-notebook-preview]');
    preview.hidden = !state.audio && !word;
    preview.querySelector('span').textContent = state.audio ? 'Nghe phát âm' : 'Nghe bằng giọng trình duyệt';
  }, 250);
}

function personalForm(id) {
  const word = memory.personal.find((x) => x.id === id);
  stopAudio();
  clearTimeout(personalLookup?.timer);
  personalLookup = {
    text: word ? hanziKey(word.hanzi) : '',
    audio: safeWordAudio(word?.audioSrc),
    example: word?.example,
    request: 0,
    filled: new Map()
  };
  panel.innerHTML = heading(word ? 'Sửa từ cá nhân' : 'Thêm từ cá nhân') +
    `<form id="study-personal" class="study-card study-form" data-id="${e(id)}">
      <label>Chữ Hán <input name="hanzi" required maxlength="40" autocomplete="off" aria-describedby="study-word-lookup" value="${e(word?.hanzi)}"></label>
      <p id="study-word-lookup" class="study-muted" role="status">Nhập chữ Hán để tra nghĩa và audio có sẵn.</p>
      <div data-notebook-preview ${personalLookup.audio ? '' : 'hidden'}><button type="button" class="study-btn study-sound" data-action="notebook-audio" aria-pressed="false">${soundGlyph} <span>Nghe phát âm</span></button></div>
      <label>Pinyin <input name="pinyin" required maxlength="100" value="${e(word?.pinyin)}"></label>
      <label>Từ loại <input name="type" maxlength="60" value="${e(word?.type)}"></label>
      <label>Nghĩa tiếng Việt <input name="meaning" required maxlength="160" value="${e(word?.meaning)}"></label>
      <label>Ví dụ tiếng Trung <input name="example" maxlength="240" value="${e(word?.example?.zh)}"></label>
      <button type="submit" class="study-btn study-btn--primary">Lưu vào sổ từ</button>
      <div class="study-row"><button type="button" class="study-btn" data-go="saved">Về sổ từ</button>
      ${word ? `<button type="button" class="study-btn" data-action="remove" data-id="${e(id)}">Xóa từ này</button>` : ''}</div>
    </form>`;
  panel.querySelector('input').focus();
}

const practiceContext = () => ({ lesson: current, words: allWords(), lessonWords: lessonWords(), autoAdvance: Boolean(camVolume), finishFinal, open: openView, render });

function render() {
  if (index && !catalog.hidden) return renderCatalog();
  if (!current) return;
  renderProgress();
  if (['words','extra','saved','due'].includes(view)) renderWords();
  if (view === 'passage') renderPassage();
  if (view === 'grammar') void renderGrammar();
  if (view === 'practice') panel.innerHTML = renderPractice(practiceContext());
  if (view === 'result') renderResult();
  if (view === 'words' || view === 'passage') {
    const label = view === 'words' ? 'Đã ôn từ · Sang bài khóa →' : 'Đã đọc bài khóa · Tiếp tục →';
    panel.insertAdjacentHTML('beforeend', `<button type="button" class="study-btn study-btn--primary study-checkpoint" data-action="checkpoint" data-step="${view}">${label}</button>`);
  }
}

const mobileLayout = window.matchMedia('(max-width: 899px)');
const study = $('#self-study');
const sidebar = $('.study-sidebar');
const sheet = $('#study-contents');
const contentsButton = $('#study-contents-open');

function placeNavigation() {
  if (mobileLayout.matches) {
    sheet.append(sidebar);
    study.classList.add('study-mobile-ready');
  } else {
    if (sheet.open) sheet.close();
    panel.before(sidebar);
    study.classList.remove('study-mobile-ready');
  }
}
placeNavigation();
mobileLayout.addEventListener('change', placeNavigation);

contentsButton.addEventListener('click', () => {
  sheet.showModal();
  contentsButton.setAttribute('aria-expanded', 'true');
});
sheet.querySelector('.study-sheet-close').addEventListener('click', () => sheet.close());
sheet.addEventListener('close', () => contentsButton.setAttribute('aria-expanded', 'false'));
sheet.addEventListener('click', event => {
  if (event.target !== sheet) return;
  const bounds = sheet.getBoundingClientRect();
  if (event.clientY < bounds.top || event.clientX < bounds.left || event.clientX > bounds.right) sheet.close();
});
function syncKeyboard() {
  const typing = panel.contains(document.activeElement) && document.activeElement.matches('input, textarea');
  study.toggleAttribute('data-keyboard', Boolean(typing && window.visualViewport &&
    window.innerHeight - window.visualViewport.height > 100));
}
window.visualViewport?.addEventListener('resize', syncKeyboard);
panel.addEventListener('focusin', syncKeyboard);
panel.addEventListener('focusout', () => requestAnimationFrame(syncKeyboard));

function openView(next, focus = true) {
  if (!current || !['words','extra','passage','grammar','practice','saved','due','quiz','result'].includes(next)) return;
  stopAudio();
  view = next === 'quiz' ? 'practice' : next;
  query = '';
  visible = pageSize;
  if (next === 'quiz') resetPractice('quiz');
  document.querySelectorAll('.study-nav [data-go], .study-dock [data-go], #study-due').forEach((link) => {
    if (link.dataset.go === view) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  });
  contentsButton.classList.toggle('is-section-active', !['words','passage','practice'].includes(view));
  render();
  if (focus) panel.focus();
}

$('#self-study').addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action, go, id } = button.dataset;
  if (go) {
    if (!button.closest('.study-sidebar, .study-dock') || !current) return openView(go);
    if (sheet.open) sheet.close();
    openView(go, false);
    panel.focus({ preventScroll: true });
    const top = panel.getBoundingClientRect().top;
    const inset = 12;
    if (mobileLayout.matches || top < inset || top > window.innerHeight - 60) {
      window.scrollBy({ top: top - inset, behavior: 'instant' });
    }
    return;
  }
  if (action === 'retry-account') {
    if (createAccount) void loadAccount(window.CCFirebase.auth.currentUser);
    else if (window.CCFirebase) void watchStudyAuth();
    else location.reload();
    return;
  }
  if (action === 'import-progress' && legacy) {
    if (!confirm('Nhập dữ liệu cũ trên thiết bị này vào tài khoản đang đăng nhập?')) return;
    button.disabled = true;
    if (await changeProgress(session => session.importLegacy(legacy))) {
      legacy = null;
      updateAccountStatus();
      render();
      announce('Đã nhập sổ từ và tiến độ cũ vào tài khoản.');
    }
    button.disabled = false;
    return;
  }
  if (action === 'retry-lesson') return void loadLesson(selectedLesson);
  if (!current || !action) return;
  if (action === 'checkpoint') {
    const step = button.dataset.step;
    button.disabled = true;
    const saved = await updateLessonRecord(record => ({ ...record, [step]: true }));
    button.disabled = false;
    if (saved && view === step) {
      if (step === 'passage' && lessonRecord(current.lessonId).words) beginFinal();
      else openView(step === 'words' ? 'passage' : 'words');
    }
    return;
  }
  if (action === 'start-final') return beginFinal();
  const word = id ? allWords().find((x) => x.id === id) : null;
  if (action === 'notebook-audio') {
    if (personalLookup?.text) void play(button, [{
      text: personalLookup.text, mode: 'vocabulary', audioSrc: personalLookup.audio,
      allowDirectSource: Boolean(personalLookup.audio), browserOnly: !personalLookup.audio
    }]);
  } else if (action === 'audio') {
    const { text, mode, lookup } = button.dataset;
    const audioSrc = mode === 'vocabulary' && word?.hanzi === text && safeWordAudio(word.audioSrc);
    void play(button, [{ text, mode, lookupText: lookup, audioSrc, lookupStudyAudio: !audioSrc, allowDirectSource: Boolean(audioSrc) }]);
  } else if (action === 'all-audio') {
    const text = current.passage.map(row => row.chinese).join(' ');
    const clip = readingAudio(text);
    if (clip) void play(button, [clip]);
    else announce('Chưa tải được bản đọc Xiaoxiao của bài này.');
  } else if (action === 'passage-audio') {
    const row = current.passage[Number(button.dataset.index)];
    if (row) {
      const clip = row.playbackRange && readingAudio(row.chinese, row.playbackRange);
      if (clip) void play(button, [clip]);
      else announce('Chưa tải được bản đọc Xiaoxiao của đoạn này.');
    }
  } else if (action === 'pinyin') {
    showPinyin = !showPinyin;
    button.setAttribute('aria-pressed', String(showPinyin));
    panel.querySelectorAll('.study-pinyin-row').forEach(line => { line.hidden = !showPinyin; });
  } else if (action === 'translation') {
    showTranslation = !showTranslation;
    button.setAttribute('aria-pressed', String(showTranslation));
    panel.querySelectorAll('.study-translation-row').forEach(line => { line.hidden = !showTranslation; });
  } else if (action === 'save' && word) {
    if (!requireAccount()) return;
    const saved = button.getAttribute('aria-pressed') !== 'true';
    button.disabled = true;
    const committed = await changeProgress(session => session.updateWord(id, marks => {
      marks[id] = { ...marks[id], saved, word };
    }));
    button.disabled = false;
    if (!committed || !button.isConnected) return;
    if (view === 'saved') render();
    else {
      button.setAttribute('aria-pressed', String(saved));
      button.textContent = saved ? '★' : '☆';
    }
    announce(saved ? 'Đã lưu vào sổ từ.' : 'Đã bỏ lưu từ.');
  } else if (action === 'edit') {
    if (requireAccount()) personalForm(id || '');
  } else if (action === 'remove' && word?.personal) {
    if (!requireAccount()) return;
    button.disabled = true;
    const committed = await changeProgress(session => session.updateWord(id, (marks, personal) => {
      delete personal[id];
      delete marks[id];
    }));
    button.disabled = false;
    if (!committed || !button.isConnected) return;
    openView('saved');
    announce('Đã xóa từ khỏi sổ.');
  } else if (action === 'more') {
    const previous = visible;
    visible += pageSize;
    updateWordResults();
    $('#study-word-results').children[previous]?.querySelector('button')?.focus();
  } else if (action === 'quiz-group') {
    resetPractice('quiz', { group: getGroup() });
    openView('practice');
  } else if (action === 'write' && word) {
    resetPractice('write', { selected: word.id });
    openView('practice');
  } else {
    handlePracticeAction(button, practiceContext());
  }
});

panel.addEventListener('input', (event) => {
  const form = event.target.form;
  if (form?.id === 'study-personal') {
    if (event.target.name === 'hanzi' && !event.isComposing) schedulePersonalLookup(form);
  } else if (event.target.id === 'study-search') {
    query = event.target.value;
    visible = pageSize;
    updateWordResults();
  } else if (current) {
    handlePracticeChange(event, practiceContext());
  }
});

panel.addEventListener('compositionend', (event) => {
  if (event.target.name === 'hanzi' && event.target.form?.id === 'study-personal') {
    schedulePersonalLookup(event.target.form);
  }
});

panel.addEventListener('change', (event) => {
  if (current) handlePracticeChange(event, practiceContext());
});

panel.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  if (!current) return;
  if (form.id !== 'study-personal') return void submitPractice(form, practiceContext());
  if (!requireAccount()) return;
  const data = Object.fromEntries([...new FormData(form)].map(([key,value]) => [key,value.trim()]));
  if (!/\p{Script=Han}/u.test(data.hanzi) || !data.pinyin || !data.meaning) {
    announce('Hãy nhập chữ Hán, pinyin và nghĩa.');
    return;
  }
  const id = form.dataset.id || 'personal-' + crypto.randomUUID();
  if (memory.personal.some((item) => item.id !== id && simplify(item.hanzi) === simplify(data.hanzi))) {
    announce('Từ này đã có trong sổ cá nhân.');
    return;
  }
  const match = personalLookup?.text === hanziKey(data.hanzi) ? personalLookup : null;
  const example = !data.example ? null : data.example === match?.example?.zh
    ? match.example : { zh: data.example };
  const word = { ...data, id, personal: true, example, audioSrc: match?.audio || '' };
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  const committed = await changeProgress(session => session.updateWord(id, (marks, personal) => {
    personal[id] = word;
    marks[id] = { ...marks[id], word, due: Date.now() };
  }));
  submit.disabled = false;
  if (!committed || !form.isConnected) return;
  openView('saved');
  announce('Đã lưu từ cá nhân.');
});

async function watchStudyAuth() {
  const firebase = window.CCFirebase;
  try {
    const [{ onAuthStateChanged }, { readLegacyProgress, studyAccount }] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js'),
      import('./self-study-account.js?v=lesson-path-1')
    ]);
    createAccount = studyAccount;
    legacy = readLegacyProgress();
    let observedUid;
    onAuthStateChanged(firebase.auth, user => {
      const uid = user?.uid || null;
      if (observedUid === uid) return;
      observedUid = uid;
      void loadAccount(user);
    });
  } catch {
    showAccountConnectionError();
  }
}

function showAccountConnectionError() {
  accountPhase = 'error';
  updateAccountStatus();
  if (current) renderProgress();
  if (view === 'saved' || view === 'due') render();
}
if (window.CCFirebase) watchStudyAuth();
else window.addEventListener('firebase-ready', watchStudyAuth, { once: true });
window.addEventListener('load', () => {
  if (!window.CCFirebase) showAccountConnectionError();
}, { once: true });
window.addEventListener('pageshow', async event => {
  if (!event.persisted || !index) return;
  const session = account;
  if (session && accountPhase === 'ready') {
    try {
      const progress = await session.load();
      if (session !== account) return;
      memory = progress;
    } catch { return; }
  }
  render();
});
start().catch(() => { catalog.textContent = 'Không tải được danh mục giáo trình. Hãy tải lại trang để thử lại.'; });

import { audioButton, escapeHtml as e, getGrammar, rateWord, simplify } from './self-study.js?v=practice-stickers-1';

const modes = { quiz: 'Kiểm tra từ', write: 'Đặt câu', exercises: 'Bài tập theo bài' };
let mode = 'quiz';
let group;
let selected = '';
let quiz;
let exerciseAnswers = {};
const drafts = new Map();
const grades = new Map();
const gradedItems = new Map();

function reportGrade(key, input, correct) {
  const previous = gradedItems.get(key);
  if (previous?.input === input || (previous?.correct && correct)) return;
  gradedItems.set(key, { input, correct });
  reportAnswer(correct);
}

function reportAnswer(correct) {
  window.dispatchEvent(new CustomEvent('cc:learning-answer', { detail: { correct } }));
}
let generation = 0;
let pending = new Set();
const han = /\p{Script=Han}/u;

export function resetPractice(tab = 'quiz', options = {}) {
  mode = tab;
  group = options.group;
  selected = options.selected || '';
  quiz = null;
  if (!options.selected && !options.group && arguments.length === 0) {
    gradedItems.clear();
    exerciseAnswers = {};
    pending = new Set();
    generation++;
  }
}

export function resetPracticeAccount() {
  drafts.clear();
  grades.clear();
  resetPractice();
}

function button(label, action, extra = '') {
  return `<button type="button" class="study-btn" data-action="${action}" ${extra}>${label}</button>`;
}

export function renderPractice(ctx) {
  if (quiz?.final && mode === 'quiz') {
    return '<header class="study-heading"><h2>Kiểm tra cuối bài</h2></header>' + renderQuiz(ctx);
  }
  return `<header class="study-heading"><h2>Bài tập</h2></header>
    <nav class="study-row" aria-label="Dạng bài tập">${Object.entries(modes).map(([key,label]) =>
    button(label, 'practice-tab', `data-tab="${key}" aria-pressed="${key === mode}"`)).join('')}</nav>
    ${mode === 'quiz' ? renderQuiz(ctx) : mode === 'write' ? renderWriting(ctx) : renderExercises(ctx.lesson)}`;
}

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function renderQuiz(ctx) {
  const source = group || ctx.lessonWords;
  if (!quiz) {
    return `<form class="study-card study-form" id="study-quiz-settings">
      <h3>Kiểm tra ${source.length} từ</h3>
      <label>Thứ tự <select name="order"><option value="ordered">Lần lượt</option><option value="random">Ngẫu nhiên</option></select></label>
      <label>Cách luyện <select name="type"><option value="meaning">Nhìn chữ Hán, chọn nghĩa</option>
        <option value="recall">Nhìn nghĩa, gõ chữ Hán</option><option value="listen">Nghe và gõ chữ Hán</option></select></label>
      <label>Số từ <select name="count">
        ${[10,20].filter((count) => count < source.length).map((count) => `<option value="${count}">${count} từ</option>`).join('')}
        <option value="${source.length}">Tất cả (${source.length})</option></select></label>
      <button class="study-btn study-btn--primary" type="submit" ${source.length ? '' : 'disabled'}>Bắt đầu</button>
    </form>`;
  }
  const question = quiz.items[quiz.position];
  if (!question) {
    return `<section class="study-card study-stack" aria-live="polite"><h3>Kết quả lượt ôn</h3>
      <p class="study-prompt">${quiz.correct}/${quiz.items.length} từ đúng</p>
      ${quiz.missed.length ? `<p>${quiz.missed.length} từ đã được đưa vào lượt ôn lại.</p>
        <div class="study-row">${button('Luyện lại từ sai', 'retry-quiz')} ${button('Thiết lập lượt mới', 'new-quiz')}</div>` :
      button('Thiết lập lượt mới', 'new-quiz')}</section>`;
  }
  const { word, choices } = question;
  const answer = quiz.feedback;
  return `<section class="study-card study-stack">
    <p class="study-muted">Từ ${quiz.position + 1}/${quiz.items.length}</p>
    <progress aria-label="Số từ đã trả lời" max="${quiz.items.length}" value="${quiz.position + Number(Boolean(answer))}"></progress>
    ${quiz.type === 'listen' ? `<div class="study-row">${audioButton(word.hanzi, 'vocabulary', 'Nghe câu hỏi', '', word.id)}<p>Nghe rồi nhập từ bạn vừa nghe.</p></div>` :
      `<p class="study-prompt" ${quiz.type === 'meaning' ? 'lang="zh-CN"' : ''}>${e(quiz.type === 'meaning' ? word.hanzi : word.meaning)}</p>`}
    ${quiz.type === 'meaning' && choices.length > 1 ?
      `<div class="study-stack">${choices.map((choice) => button(e(choice), 'quiz-option',
        `data-answer="${e(choice)}" ${answer ? 'disabled' : ''}`)).join('')}</div>` :
      `<form class="study-form" id="study-quiz-answer"><label>${quiz.type === 'meaning' ? 'Nhập nghĩa' : 'Nhập chữ Hán'}
        <input name="answer" required maxlength="160" value="${e(answer?.input)}" ${answer ? 'disabled' : ''}></label>
        <button class="study-btn" type="submit" ${answer ? 'disabled' : ''}>Kiểm tra</button></form>`}
    ${answer ? `<div class="study-feedback ${answer.correct ? '' : 'study-feedback--retry'}" role="status">
      <strong>${answer.correct ? 'Chính xác!' : 'Cần ôn lại'}</strong>
      <p><span lang="zh-CN">${e(word.hanzi)}</span> · ${e(word.pinyin)} · ${e(word.meaning)}</p></div>
      <div class="study-row">${button(quiz.position + 1 === quiz.items.length ? 'Xem kết quả →' : 'Từ tiếp theo →', 'next-quiz')}</div>` : ''}
    ${button(quiz.final ? 'Thoát kiểm tra' : 'Kết thúc lượt này', 'new-quiz')}
    </section>`;
}

function meaningAnswers(meaning) {
  const withoutNotes = meaning.replace(/\([^()]*\)|（[^（）]*）/gu, '');
  return [meaning, ...withoutNotes.split(/[,;；]/u)].map(simplify).filter(Boolean);
}

function startQuiz(words, type, pool) {
  window.dispatchEvent(new Event('cc:practice-reset'));
  quiz = { type, position: 0, correct: 0, missed: [], feedback: null, pool,
    items: words.map((word) => {
      const correctMeanings = new Set(meaningAnswers(word.meaning));
      const options = new Map();
      for (const candidate of shuffle(pool)) {
        const other = simplify(candidate.meaning);
        if (other && !correctMeanings.has(other)) options.set(other, candidate.meaning);
      }
      return { word, choices: shuffle([word.meaning, ...[...options.values()].slice(0, 3)]) };
    }) };
}

export function startFinalQuiz(words) {
  resetPractice('quiz');
  startQuiz(shuffle(words).slice(0, 10), 'meaning', words);
  quiz.final = true;
}

async function answerQuiz(input, ctx) {
  const activeQuiz = quiz;
  const word = quiz?.items[quiz.position]?.word;
  if (!word || quiz.feedback || quiz.saving || !input.trim()) return;
  const values = quiz.type === 'meaning' ? meaningAnswers(word.meaning) : [simplify(word.hanzi)];
  const correct = values.includes(simplify(input));
  activeQuiz.saving = true;
  const saved = await rateWord(word, correct);
  activeQuiz.saving = false;
  if (!saved || quiz !== activeQuiz) return;
  quiz.feedback = { correct, input };
  reportAnswer(correct);
  if (correct) quiz.correct++;
  else quiz.missed.push(word);
  if (correct) return nextQuestion(ctx);
  ctx.render();
  focus('[data-action="next-quiz"]');
}

const focus = (selector) => document.querySelector('#study-panel ' + selector)?.focus();

async function nextQuestion(ctx) {
  if (quiz.final && quiz.position + 1 === quiz.items.length) {
    const active = quiz;
    if (active.saving) return;
    active.saving = true;
    const saved = await ctx.finishFinal(active.correct, active.items.length, active.missed);
    active.saving = false;
    if (quiz !== active) return;
    if (saved) {
      quiz = null;
      ctx.open('result');
      window.dispatchEvent(new CustomEvent('cc:learning-reward', { detail: { reason: 'lesson-complete' } }));
    } else {
      ctx.render();
      focus('[data-action="next-quiz"]');
    }
    return;
  }
  quiz.position++;
  quiz.feedback = null;
  ctx.render();
  focus(':is([name="answer"], [data-action="quiz-option"], [data-action="audio"], [data-action="retry-quiz"], [data-action="new-quiz"])');
}

function renderWriting({ words }) {
  const word = words.find((item) => item.id === selected) || words[0];
  if (!word) return '<p class="study-card">Thêm từ vào sổ để bắt đầu đặt câu.</p>';
  selected = word.id;
  const draft = drafts.get(selected) || '';
  const grade = grades.get(selected);
  return `<form class="study-card study-form" id="study-writing">
    <label>Từ cần đặt câu <select id="study-write-word" name="word">${words.map((item) =>
      `<option value="${e(item.id)}" ${selected === item.id ? 'selected' : ''}>${e(item.hanzi)} · ${e(item.meaning)}</option>`).join('')}</select></label>
    <div class="study-row">${audioButton(word.hanzi, 'vocabulary', 'Nghe phát âm', '', word.id)}${e([word.pinyin,word.type].filter(Boolean).join(' · '))}</div>
    ${word.collocations?.length ? `<details><summary>Gợi ý kết hợp từ</summary><ul class="study-row study-list">${word.collocations.map((phrase) => `<li class="study-chip" lang="zh-CN">${e(phrase)}</li>`).join('')}</ul></details>` : ''}
    <label>Câu tiếng Trung của bạn <textarea name="sentence" maxlength="450" rows="4" ${pending.has(selected) ? 'readonly' : ''} required placeholder="Viết một câu hoàn chỉnh bằng tiếng Trung…">${e(draft)}</textarea></label>
    <button type="submit" class="study-btn study-btn--primary" ${pending.has(selected) ? 'disabled' : ''}>${pending.has(selected) ? 'Đang nhận xét…' : 'Chấm câu'}</button>
    <p class="study-muted">Khi dịch vụ khả dụng, câu bạn nhập được gửi tới AI để nhận xét.</p>
    ${grade?.draft === draft.trim() ? renderGrade(grade.result) : ''}</form>`;
}

function renderGrade(grade, exercise = false) {
  const textAttributes = exercise ? '' : ' lang="zh-CN"';
  return `<div class="study-feedback" role="status"${exercise ? '' : ' id="study-grade"'} tabindex="-1">
    <strong>${grade.score === null ? 'Kiểm tra cơ bản' : `Điểm AI tham khảo · ${grade.score}/10`}</strong>
    ${grade.rubric ? `<ul class="study-row study-list study-rubric" aria-label="Điểm theo tiêu chí">
      <li class="study-chip">Dùng từ ${e(grade.rubric.word)}/4</li>
      <li class="study-chip">Ngữ pháp ${e(grade.rubric.grammar)}/4</li>
      <li class="study-chip">Độ tự nhiên ${e(grade.rubric.natural)}/2</li>
    </ul>` : ''}
    <p>${e(grade.summary)}</p>
    ${grade.issues?.length ? `<ul>${grade.issues.map((item) => `<li>${item.fragment ? `<span${textAttributes}>${e(item.fragment)}</span> · ` : ''}${e(item.explanation)}</li>`).join('')}</ul>` : ''}
    ${grade.revision ? `<p><strong>${grade.score === null ? 'Ví dụ tham khảo' : exercise ? 'Gợi ý sửa' : 'Câu gợi ý'}</strong></p><p${textAttributes}>${e(grade.revision)}</p>` : ''}
  </div>`;
}

async function requestGrade(data) {
  const response = await fetch('/api/self-study-grade', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  }).catch(() => {
    throw new Error('Kết nối bị gián đoạn. Hãy thử chấm lại.');
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !Number.isInteger(result?.score)) {
    throw new Error(result?.error?.message || 'Chưa nhận được điểm AI. Hãy thử chấm lại.');
  }
  return result;
}

async function gradeSentence(form, ctx) {
  const draft = new FormData(form).get('sentence').trim();
  const word = ctx.words.find((item) => item.id === selected);
  if (!word || pending.has(word.id) || !draft) return;
  const request = generation;
  const id = word.id;
  drafts.set(id, draft);
  const fallback = { score: null, revision: word.example?.zh || '', issues: [] };
  if (!han.test(draft) || simplify(draft) === simplify(word.hanzi)) {
    grades.set(id, { draft, result: { ...fallback, summary: 'Hãy viết một câu hoàn chỉnh bằng tiếng Trung có dùng từ đã chọn.' } });
    ctx.render();
    return focus('#study-grade');
  }
  pending.add(id);
  grades.delete(id);
  ctx.render();
  try {
    const grammar = (await getGrammar(draft).catch(() => [])).map((item) => ({
      title: item.title, pattern: item.pattern, explanation: item.explanation
    }));
    const result = await requestGrade({ sentence: draft, word: word.hanzi, meaning: word.meaning, type: word.type, grammar });
    gradesForRequest(result);
  } catch (err) {
    const hasTarget = simplify(draft).includes(simplify(word.hanzi));
    const base = hasTarget ? 'Đã thấy từ đích trong câu.' : 'Chưa thấy từ đích viết liền. Nếu đã tách từ theo cấu trúc, hãy đối chiếu ví dụ.';
    gradesForRequest({ ...fallback, summary: `${err.message} ${base}` });
  } finally {
    if (request === generation) {
      pending.delete(id);
      if (mode === 'write' && selected === id && document.querySelector('#study-writing')) {
        ctx.render();
        focus('#study-grade');
      }
    }
  }
  function gradesForRequest(result) {
    if (request !== generation || drafts.get(id)?.trim() !== draft) return;
    grades.set(id, { draft, result });
    if (Number.isFinite(result.score) && mode === 'write' && selected === id && document.querySelector('#study-writing')) {
      reportGrade('sentence-' + id, draft, result.score >= 8);
    }
  }
}

function derivedExercises(lesson) {
  const list = [...lesson.tasks];
  const used = new Set();
  for (const word of lesson.words) {
    if (list.length >= lesson.tasks.length + 5) break;
    const context = word.context;
    if (!context || !context.includes(word.hanzi) || used.has(context) || context.length > 95) continue;
    used.add(context);
    list.push({ type: 'fill', question: context.replace(word.hanzi, '____'), answer: word.hanzi,
      explanation: `${word.hanzi} (${word.pinyin}) nghĩa là ${word.meaning}.` });
  }
  return list;
}

function renderExercises(lesson) {
  return `<p class="study-muted">AI chấm theo đề và nội dung bài học. Bài tự luận đạt từ 8/10 được tính vào chuỗi.</p>` +
    derivedExercises(lesson).map((task, id) => {
      const state = exerciseAnswers[id];
      const disabled = state?.pending ? 'disabled' : '';
      return `<form class="study-card study-form" id="study-exercise-${id}" data-exercise="${id}">
        <h3>${id+1}. ${e(task.question)}</h3>
        ${task.sourcePage ? `<p class="study-muted">Luyện theo sách · tr. ${e(task.sourcePage)}</p>` : ''}
        ${task.type === 'open' && task.explanation ? `<p>${e(task.explanation)}</p>` : ''}
        ${task.options ? `<label>Chọn đáp án <select required name="answer" ${disabled}><option value="">Chọn…</option>
          ${task.options.map(option => `<option value="${e(option)}" ${state?.input === option ? 'selected' : ''}>${e(option)}</option>`).join('')}</select></label>` :
          `<label>${task.type === 'open' ? 'Bài làm' : 'Đáp án'} <textarea maxlength="2500" name="answer" rows="${task.type === 'fill' ? 2 : 5}" required ${disabled}>${e(state?.input)}</textarea></label>`}
        <button class="study-btn" type="submit" ${disabled}>${exerciseButton(state)}</button>
        <div data-exercise-feedback${state?.pending || state?.grade || state?.error ? '' : ' hidden'}>${exerciseFeedback(state)}</div></form>`;
    }).join('');
}

function exerciseButton(state) {
  if (state?.pending) return 'Đang chấm…';
  return state?.error ? 'Thử chấm lại' : 'Chấm bằng AI';
}

function exerciseFeedback(state) {
  if (state?.pending) return '<p class="study-muted" role="status">AI đang chấm bài…</p>';
  if (state?.error) return `<div class="study-feedback study-feedback--retry" role="status" tabindex="-1">${e(state.error)}</div>`;
  return state?.grade ? renderGrade(state.grade, true) : '';
}

function updateExerciseForm(form, state) {
  const submit = form.querySelector('[type="submit"]');
  form.elements.answer.disabled = Boolean(state.pending);
  submit.disabled = Boolean(state.pending);
  submit.textContent = exerciseButton(state);
  const feedback = form.querySelector('[data-exercise-feedback]');
  feedback.innerHTML = exerciseFeedback(state);
  feedback.hidden = !feedback.firstElementChild;
}

async function gradeExercise(form, lesson) {
  const id = Number(form.dataset.exercise);
  const task = derivedExercises(lesson)[id];
  const input = form.elements.answer.value;
  const answer = input.trim();
  if (!task || !answer || exerciseAnswers[id]?.pending) return;

  const state = { input, pending: true };
  exerciseAnswers[id] = state;
  const hadFocus = form.contains(document.activeElement);
  updateExerciseForm(form, state);
  const exercise = {
    type: task.options ? 'multiple-choice' : task.type, question: task.question, options: task.options,
    reference: task.answer || task.sampleAnswer, guidance: task.explanation
  };
  if (task.type === 'open') {
    exercise.passage = lesson.passage.map(row => row.chinese).join('\n').slice(0, 2200);
    exercise.vocabulary = lesson.words.map(word => word.hanzi).join('、').slice(0, 1000);
  }
  try {
    state.grade = await requestGrade({ kind: 'exercise', exercise, answer });
  } catch (error) {
    state.error = error.message;
  } finally {
    state.pending = false;
    if (exerciseAnswers[id] === state) {
      const visibleForm = document.getElementById(form.id);
      if (visibleForm) {
        if (state.grade) {
          const correct = task.options ? answer === task.answer : state.grade.score >= 8;
          reportGrade('exercise-' + id, answer, correct);
        }
        updateExerciseForm(visibleForm, state);
        if (visibleForm === form && hadFocus &&
          (document.activeElement === document.body || form.contains(document.activeElement))) {
          visibleForm.querySelector('.study-feedback')?.focus({ preventScroll: true });
        }
      }
    }
  }
}

export function handlePracticeAction(element, ctx) {
  const action = element.dataset.action;
  if (action === 'practice-tab') {
    mode = element.dataset.tab;
    ctx.render();
    focus(`[data-tab="${mode}"]`);
  } else if (action === 'quiz-option') {
    void answerQuiz(element.dataset.answer, ctx);
  } else if (action === 'next-quiz' && quiz?.feedback) {
    nextQuestion(ctx);
  } else if (action === 'new-quiz' || action === 'retry-quiz') {
    if (action === 'retry-quiz' && quiz?.missed.length) startQuiz(quiz.missed, quiz.type, quiz.pool);
    else quiz = null;
    ctx.render();
    focus('select, [data-action="quiz-option"], [data-action="audio"]');
  }
}

export async function submitPractice(form, ctx) {
  const values = new FormData(form);
  if (form.id === 'study-quiz-settings') {
    const source = group || ctx.lessonWords;
    const items = values.get('order') === 'random' ? shuffle(source) : source;
    startQuiz(items.slice(0, Number(values.get('count'))), values.get('type'), ctx.lessonWords);
    ctx.render();
    focus('[name="answer"], [data-action="quiz-option"], [data-action="audio"]');
  } else if (form.id === 'study-quiz-answer') {
    await answerQuiz(values.get('answer'), ctx);
  } else if (form.id === 'study-writing') {
    await gradeSentence(form, ctx);
  } else if (form.dataset.exercise !== undefined) {
    await gradeExercise(form, ctx.lesson);
  }
}

export function handlePracticeChange(event, ctx) {
  if (event.target.name === 'answer' && event.target.form?.dataset.exercise !== undefined) {
    const form = event.target.form;
    const id = Number(form.dataset.exercise);
    const input = event.target.value;
    if (exerciseAnswers[id]?.input !== input) {
      exerciseAnswers[id] = { input };
      updateExerciseForm(form, exerciseAnswers[id]);
    }
    return;
  }
  if (event.target.form?.id === 'study-writing' && event.target.name === 'sentence') {
    drafts.set(selected, event.target.value);
    const feedback = document.querySelector('#study-grade');
    if (feedback) feedback.hidden = grades.get(selected)?.draft !== event.target.value.trim();
    return;
  }
  if (event.type !== 'change' || event.target.id !== 'study-write-word') return;
  const form = event.target.form;
  drafts.set(selected, form.elements.sentence.value);
  selected = event.target.value;
  ctx.render();
  focus('#study-write-word');
}

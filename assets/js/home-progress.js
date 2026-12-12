import { treeProgress } from "./tree-progress.js";
const DEFAULT_PROGRESS = {
  streak: 0,
  xp: 0,
  currentLevel: "HSK 1",
  completedLessons: 0,
  weeklyLessons: 0,
  lastXp: 0,
  dailyGoal: 250,
  todayXp: 0,
  levelPercent: 0,
  xpToNext: 1000,
  currentLesson: {
    level: "hsk1",
    lesson: 1,
    title: "Bài 1: Bắt đầu học HSK 1",
    meta: "Từ vựng · bắt đầu học · ~10 phút",
    progress: 0,
    next: "Bài 2: Tiếp tục học"
  },
  tasks: {
    flashcard: { done: 0, total: 10 },
    listening: { done: 0, total: 1 },
    writing: { done: 0, total: 5 },
    speaking: { done: 0, total: 3 }
  },
  courses: { hsk1: 0, hsk2: 0, hsk3: 0, hsk4: 0, hsk5: 0, hsk6: 0 }
};

function deepMerge(base, extra = {}) {
  const output = { ...base };
  for (const [key, value] of Object.entries(extra || {})) {
    if (value && typeof value === "object" && !Array.isArray(value) && output[key] && typeof output[key] === "object" && !Array.isArray(output[key])) {
      output[key] = deepMerge(output[key], value);
    } else if (value !== undefined) {
      output[key] = value;
    }
  }
  return output;
}

const $ = (selector) => document.querySelector(selector);
const $all = (selector) => [...document.querySelectorAll(selector)];

function setText(selector, value) {
  $all(selector).forEach((el) => { el.textContent = value; });
}

function setWidth(selector, percent) {
  const safePercent = Math.max(0, Math.min(100, Number(percent) || 0));
  $all(selector).forEach((el) => { el.style.width = `${safePercent}%`; });
}

function normalizeProgress(rawProgress) {
  const progress = deepMerge(DEFAULT_PROGRESS, rawProgress || {});
  progress.currentLevel = progress.currentLevel || progress.level || "HSK 1";
  const growth = treeProgress(progress.xp);
  progress.levelPercent = growth.percent;
  progress.xpToNext = growth.remaining;
  progress.tasks = deepMerge(DEFAULT_PROGRESS.tasks, progress.tasks || {});
  progress.courses = deepMerge(DEFAULT_PROGRESS.courses, progress.courses || {});
  progress.currentLesson = deepMerge(DEFAULT_PROGRESS.currentLesson, progress.currentLesson || {});
  return progress;
}

function getSafeLearningHref(activity) {
  const level = /^hsk[1-6]$/i.test(String(activity?.level || ""))
    ? String(activity.level).toLowerCase()
    : "hsk1";
  const lesson = Math.max(1, Number(activity?.lesson) || 1);
  const fallback = activity?.kind === "writing"
    ? `lesson.html?level=${level}&lesson=${lesson}`
    : `hsk.html?level=${level}&lesson=${lesson}`;

  try {
    const url = new URL(String(activity?.href || fallback), window.location.href);
    if (url.origin !== window.location.origin || !["http:", "https:"].includes(url.protocol)) return fallback;
    return `${url.pathname.split("/").pop() || "index.html"}${url.search}${url.hash}`;
  } catch (_) {
    return fallback;
  }
}

function getResumeLesson(progress) {
  const activity = progress.currentLesson || {};
  const hasTrackedActivity = Number(activity.updatedAt) > 0;

  if (!hasTrackedActivity) {
    return {
      empty: true,
      level: "—",
      title: "Chưa có bài học gần đây",
      meta: "Mở Khóa học hoặc Luyện viết để bắt đầu lưu tiến trình.",
      progress: 0,
      next: "Tiến trình thật sẽ xuất hiện tại đây",
      href: "hsk.html"
    };
  }

  const kind = activity.kind === "writing" ? "writing" : "course";
  const level = /^hsk[1-6]$/i.test(String(activity.level || ""))
    ? String(activity.level).toLowerCase()
    : "hsk1";
  const lesson = Math.max(1, Number(activity.lesson) || 1);
  return {
    ...activity,
    empty: false,
    kind,
    level,
    lesson,
    title: String(activity.title || `Bài ${lesson}`),
    meta: String(activity.meta || (kind === "writing" ? "Luyện viết" : "Khóa học")),
    progress: Math.max(0, Math.min(100, Number(activity.progress) || 0)),
    next: String(activity.next || "Tiếp tục từ vị trí gần nhất"),
    href: getSafeLearningHref({ ...activity, kind, level, lesson })
  };
}

function renderTasks(tasks) {
  const taskMap = {
    flashcardTask: tasks.flashcard,
    listeningTask: tasks.listening,
    writingTask: tasks.writing,
    speakingTask: tasks.speaking
  };
  Object.entries(taskMap).forEach(([key, task]) => {
    setText(`[data-progress="${key}"]`, `${Number(task.done) || 0}/${Number(task.total) || 0}`);
    const taskEl = $(`[data-progress="${key}"]`)?.closest(".goal-task");
    if (!taskEl) return;
    const done = Number(task.done) >= Number(task.total);
    taskEl.classList.toggle("completed", done);
    const icon = taskEl.querySelector(".goal-task__check, .goal-task__circle");
    if (icon) {
      icon.className = done ? "goal-task__check" : "goal-task__circle";
      icon.textContent = done ? "✓" : "○";
    }
  });
}

function renderCourses(courses) {
  Object.entries(courses).forEach(([level, percent]) => {
    const safePercent = Math.max(0, Math.min(100, Number(percent) || 0));
    const card = $(`[data-course="${level}"]`);
    const ribbon = $(`[data-course-ribbon="${level}"]`);
    const button = $(`[data-course-button="${level}"]`);
    setWidth(`[data-course-progress="${level}"]`, safePercent);
    setText(`[data-course-percent="${level}"]`, `${safePercent}%`);
    if (!card) return;
    card.classList.remove("course-card--completed", "course-card--active", "course-card--locked");
    if (safePercent >= 100) {
      card.classList.add("course-card--completed");
      if (ribbon) ribbon.textContent = "✓ Hoàn thành";
      if (button) { button.textContent = "Ôn tập"; button.disabled = false; }
    } else if (safePercent > 0 || level === "hsk1") {
      if (safePercent > 0) card.classList.add("course-card--active");
      if (ribbon) ribbon.textContent = safePercent > 0 ? "▶ Đang học" : "Bắt đầu";
      if (button) { button.textContent = safePercent > 0 ? "Tiếp tục" : "Bắt đầu"; button.disabled = false; }
    } else {
      card.classList.add("course-card--locked");
      if (ribbon) ribbon.textContent = "Chưa học";
      if (button) { button.textContent = "🔒 Chưa mở khóa"; button.disabled = true; }
    }
    if (button) button.onclick = () => { if (!button.disabled) location.href = `hsk.html?level=${level}&lesson=1`; };
  });
}

function renderDesktopLesson(lesson, percent) {
  const block = $('.desk-lesson');
  const link = $('.desk-start');
  if (!block || !link) return;
  const heading = block.querySelector('h2');
  if (lesson.empty) {
    heading.innerHTML = 'Xin chào! <span lang="zh-Hans">你好</span>';
  } else {
    heading.textContent = lesson.title;
  }
  block.querySelector('.desk-kicker').textContent = lesson.empty
    ? 'Bài học đầu tiên' : `${lesson.level.toUpperCase()} · ${lesson.kind === 'writing' ? 'Luyện viết' : 'Đang học'} · ${percent}%`;
  block.querySelector('p').textContent = lesson.empty ? 'Học cách chào hỏi bằng tiếng Trung.' : lesson.meta;
  block.querySelector('.desk-meter').hidden = lesson.empty;
  link.href = lesson.empty ? 'hsk.html?level=hsk1&lesson=1' : lesson.href;
  link.querySelector('span').textContent = lesson.empty ? 'Bắt đầu từ HSK 1' : 'Tiếp tục học';
}

function renderProgress(rawProgress) {
  const progress = normalizeProgress(rawProgress);
  const lesson = getResumeLesson(progress);
  const lessonPercent = Math.max(0, Math.min(100, Number(lesson.progress) || 0));
  // A partial resume record should not inherit the sample title or description.
  renderDesktopLesson(getResumeLesson(rawProgress || {}), lessonPercent);
  const dailyGoal = Number(progress.dailyGoal) || 250;
  const todayXp = Number(progress.todayXp) || 0;
  const ringValue = Math.max(0, Math.min(314, Math.round((todayXp / dailyGoal) * 314)));

  setText('[data-progress="streak"]', progress.streak);
  setText('[data-progress="xp"]', Number(progress.xp || 0).toLocaleString("vi-VN"));
  setText('[data-progress="level"]', progress.currentLevel);
  setText('[data-progress="completedLessons"]', progress.completedLessons);
  setText('[data-progress="weeklyLessons"]', `+${progress.weeklyLessons || 0} bài tuần này`);
  setText('[data-progress="lastXp"]', `+${progress.lastXp || 0}`);
  setText('[data-progress="xpToNext"]', progress.xpToNext ? `Cần ${progress.xpToNext} XP để lên cấp` : "Đã đạt cấp tối đa");
  setWidth('[data-progress-style="levelPercent"]', progress.levelPercent);
  setText('[data-progress="currentLessonLevel"]', lesson.empty ? "—" : String(lesson.level || "hsk1").toUpperCase());
  setText('[data-progress="currentLessonTitle"]', lesson.title);
  setText('[data-progress="currentLessonMeta"]', lesson.meta);
  setWidth('[data-progress-style="currentLessonProgress"]', lessonPercent);
  setText('[data-progress="currentLessonProgressLabel"]', `${lessonPercent}%`);
  setText('[data-progress="nextLesson"]', `${lesson.kind === "writing" ? "✍️" : "📖"} ${lesson.next}`);
  setText('[data-progress="todayXp"]', todayXp);
  setText('[data-progress="dailyGoal"]', `/ ${dailyGoal} XP`);
  $all('[data-progress-ring="dailyGoal"]').forEach((circle) => circle.setAttribute("stroke-dasharray", `${ringValue} 314`));
  renderTasks(progress.tasks);
  renderCourses(progress.courses);
  const continueBtn = $("#continueLearningBtn");
  if (continueBtn) {
    continueBtn.textContent = lesson.empty ? "Chọn bài học →" : "Tiếp tục học →";
    continueBtn.onclick = () => { location.href = lesson.href; };
  }
}

function initHomeProgress() {
  const firebase = window.CCFirebase;
  // Render từ cache/stats hiện tại ngay cả khi Firebase Auth còn đang khôi phục session.
  // Việc này tránh nhấp nháy Đăng nhập / 0 XP trong 1-2 giây khi chuyển trang/tab.
  renderProgress(firebase?.getCurrentStats?.() || DEFAULT_PROGRESS);
}

window.addEventListener("cc:user-stats", (event) => renderProgress(event.detail?.stats || DEFAULT_PROGRESS));
window.addEventListener("cc:auth-ready", (event) => renderProgress(event.detail?.stats || DEFAULT_PROGRESS));
window.addEventListener("firebase-ready", initHomeProgress);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initHomeProgress);
} else {
  initHomeProgress();
}

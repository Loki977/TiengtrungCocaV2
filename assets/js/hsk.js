/* =============================================================
   hsk.js — HSK Course Page Logic
   - Tab switching HSK 1-6
   - Lesson list rendering
   - Lesson detail loads JSON from assets/giaotrinhhsk
   Requires:
     assets/js/data.js
     assets/js/lesson-render.js
   ============================================================= */

(function () {
  'use strict';

  const COURSE = window.HSK_COURSE_DATA || {};
  const DISABLE_LESSON_LOCKS = false;
  const FOUNDATION_LESSONS = [
    {
      id: 'hsk1-pinyin-intro',
      href: 'hsk1-pinyin-intro.html',
      icon: 'ā',
      title: 'Pinyin và thanh điệu',
      desc: 'Làm quen với cách phát âm tiếng Trung',
      meta: '🔊 ā · á · ǎ · à',
      aria: 'bài vỡ lòng Pinyin và thanh điệu',
      className: ''
    },
    {
      id: 'hsk1-radicals-intro',
      href: 'hsk1-radicals-intro.html',
      icon: '亻',
      title: 'Bộ thủ và nét chữ',
      desc: 'Hiểu cấu tạo chữ Hán và quy tắc viết',
      meta: '✍️ nét · bộ kiện · bộ thủ',
      aria: 'bài vỡ lòng Bộ thủ và nét chữ',
      className: 'foundation-lesson--radicals'
    }
  ];
  const ACCESS_TYPES = new Set(['free', 'guided', 'vip', 'coins']);

  const panelsWrap = document.getElementById('tabPanels');
  const detailWrap = document.getElementById('lessonDetail');
  const requestedParams = new URLSearchParams(window.location.search);
  const requestedLevelMatch = String(requestedParams.get('level') || '').toLowerCase().match(/^hsk([1-6])$/);
  const requestedTab = requestedLevelMatch ? Number(requestedLevelMatch[1]) : 1;
  const requestedLesson = Math.max(0, Number(requestedParams.get('lesson')) || 0);

  let currentTab = requestedTab;
  let currentLevel = `hsk${requestedTab}`;
  let currentLessonsIndex = [];
  let activeLessonId = null;
  let detailRequest = 0;
  let detailUid = null;
  let currentStats = window.CCFirebase?.getCurrentStats?.() || null;
  let contentDbPromise = null;
  let adminLearningSettings = null;
  let adminLearningSettingsVerifiedAt = 0;

  function waitForSharedFirebase() {
    if (window.CCFirebase?.db) return Promise.resolve(window.CCFirebase);
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        window.removeEventListener('firebase-ready', onReady);
        reject(new Error('Firebase dùng chung chưa sẵn sàng.'));
      }, 8000);
      function onReady() {
        if (!window.CCFirebase?.db) return;
        clearTimeout(timeout);
        resolve(window.CCFirebase);
      }
      window.addEventListener('firebase-ready', onReady, { once: true });
    });
  }

  async function getContentDb() {
    if (contentDbPromise) return contentDbPromise;
    contentDbPromise = (async () => {
      const fsMod = await import('https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js');
      const sharedFirebase = await waitForSharedFirebase();
      return { db: sharedFirebase.db, doc: fsMod.doc, getDoc: fsMod.getDoc, getDocFromServer: fsMod.getDocFromServer };
    })();
    return contentDbPromise;
  }

  function mergeDeep(base, extra) {
    const out = Array.isArray(base) ? [...base] : { ...(base || {}) };
    Object.entries(extra || {}).forEach(([key, value]) => {
      if (value && typeof value === 'object' && !Array.isArray(value) && out[key] && typeof out[key] === 'object' && !Array.isArray(out[key])) out[key] = mergeDeep(out[key], value);
      else if (value !== undefined) out[key] = value;
    });
    return out;
  }

  function defaultLearningSettings() {
    const totals = { hsk1:15, hsk2:15, hsk3:20, hsk4:20, hsk5:36, hsk6:40 };
    const courses = {};
    Object.entries(totals).forEach(([level,total]) => {
      courses[level] = { enabled: true, guided: true, lessons: {} };
      for (let i = 1; i <= total; i++) courses[level].lessons[`B${i}`] = { enabled: true, unlockType: 'guided', coinCost: 0 };
    });
    return { accessModeVersion:2, courses, features:{} };
  }

  function normalizeCourseConfig(cfg, level) {
    const legacyCourseValue = cfg?.courses?.[level];
    const course = (legacyCourseValue && typeof legacyCourseValue === 'object') ? legacyCourseValue : { enabled: legacyCourseValue !== false };
    const legacyLessons = cfg?.lessons?.[level] || {};
    const lessons = { ...(course.lessons || {}) };
    Object.entries(legacyLessons).forEach(([id, value]) => {
      const key = String(id).startsWith('B') ? String(id) : `B${Number(id) || id}`;
      if (typeof value === 'object') lessons[key] = { enabled: value.enabled !== false, unlockType: value.unlockType || (value.enabled === false ? 'locked' : 'free'), coinCost: Number(value.coinCost || 0) };
      else lessons[key] = { enabled: value !== false, unlockType: value === false ? 'locked' : 'free', coinCost: 0 };
    });
    const explicitModes = Number(cfg?.accessModeVersion || 0) >= 2;
    Object.entries(lessons).forEach(([key, value]) => {
      const enabled = value?.enabled !== false && value?.unlockType !== 'locked';
      let unlockType = ACCESS_TYPES.has(String(value?.unlockType || '').toLowerCase())
        ? String(value.unlockType).toLowerCase()
        : (course.guided === false ? 'free' : 'guided');
      if (!explicitModes && unlockType === 'free' && course.guided !== false) unlockType = 'guided';
      lessons[key] = { ...value, enabled, unlockType, coinCost:Math.max(0, Number(value?.coinCost || 0)) };
    });
    return { enabled: course.enabled !== false, guided: course.guided !== false, lessons };
  }

  function getLessonAccessConfig(level, lessonId) {
    const cfg = adminLearningSettings || defaultLearningSettings();
    const course = normalizeCourseConfig(cfg, level);
    const key = `B${Number(lessonId) || 1}`;
    const raw = course.lessons?.[key] || course.lessons?.[String(Number(lessonId) || 1)] || {};
    const enabled = course.enabled !== false && raw.enabled !== false && raw.unlockType !== 'locked';
    const unlockType = ACCESS_TYPES.has(String(raw.unlockType || '').toLowerCase())
      ? String(raw.unlockType).toLowerCase()
      : (course.guided === false ? 'free' : 'guided');
    return { enabled, unlockType, coinCost:Math.max(0, Number(raw.coinCost || 0)) };
  }

  function getLearningPathAccess(level, lessonId) {
    const liveStats = window.CCFirebase?.getCurrentStats?.() || currentStats || {};
    currentStats = liveStats;
    return window.CCHskLearningAccess?.resolveLessonAccess?.({
      level,
      lessonId,
      stats: liveStats,
      settings: adminLearningSettings || defaultLearningSettings()
    }) || { allowed: true, reason: 'open', message: '' };
  }

  function canOpenLesson(level, lessonId) {
    if (currentStats?.unlockedAll) return true;
    const access = getLessonAccessConfig(level, lessonId);
    if (!access.enabled) return false;
    if (access.unlockType === 'guided') return getLearningPathAccess(level, lessonId).allowed;
    if (access.unlockType === 'vip') return Boolean(window.CCFirebase?.vip?.isActive?.(currentStats || {}));
    if (access.unlockType === 'coins') return userHasCoinUnlock(level, lessonId);
    return access.unlockType === 'free';
  }

  function getLessonActionLabel(level, lessonId) {
    const access = getLessonAccessConfig(level, lessonId);
    if (!access.enabled) return 'Đang đóng';
    if (access.unlockType === 'guided' && !getLearningPathAccess(level, lessonId).allowed) return 'Theo lộ trình';
    if (access.unlockType === 'vip' && !canOpenLesson(level, lessonId)) return 'Dành cho VIP';
    if (access.unlockType === 'coins' && !canOpenLesson(level, lessonId)) return `Mở ${access.coinCost} xu`;
    return 'Học ngay';
  }

  function userHasCoinUnlock(level, lessonId) {
    if (currentStats?.unlockedAll) return true;
    const opened = currentStats?.unlockedLessons?.[String(level).toLowerCase()];
    return Array.isArray(opened) && opened.map(String).includes(String(Number(lessonId) || 1));
  }

  async function authorizeLessonAccess(level, lessonId, { interactive = true } = {}) {
    const access = getLessonAccessConfig(level, lessonId);
    if (!access.enabled) {
      if (interactive) toast('Bài học này đang được Admin đóng.');
      return false;
    }
    if (access.unlockType === 'guided') {
      const path = getLearningPathAccess(level, lessonId);
      if (!path.allowed && interactive) toast(path.message || 'Hãy hoàn thành bài học phía trước để mở khóa.');
      return path.allowed;
    }
    if (access.unlockType === 'vip') {
      const firebase = window.CCFirebase;
      const result = await firebase?.getFreshVipAccess?.({ syncUi:true });
      if (result?.verified && result?.state?.active) {
        currentStats = firebase.getCurrentStats?.() || currentStats;
        return true;
      }
      if (interactive) {
        const message = result?.reason === 'signed-out'
          ? 'Bài học này dành cho thành viên VIP. Hãy đăng nhập hoặc chọn gói nâng cấp.'
          : 'Bạn cần VIP còn hiệu lực để mở bài học này.';
        toast(message);
        (firebase?.vip?.openPurchase || window.CCVip?.openPurchase)?.({ reason:message, user:firebase?.getCurrentUser?.() || null, backUrl:'hsk.html' });
      }
      return false;
    }
    if (access.unlockType === 'coins' && !userHasCoinUnlock(level, lessonId)) {
      const firebase = window.CCFirebase;
      if (!interactive) return false;
      if (!firebase?.getCurrentUser?.()) {
        toast('Vui lòng đăng nhập để mở bài bằng xu.');
        return false;
      }
      const cost = Math.max(0, Number(access.coinCost || 0));
      if (!confirm(`Dùng ${cost.toLocaleString('vi-VN')} xu để mở Bài ${lessonId}?`)) return false;
      try {
        currentStats = await firebase.unlockLessonWithCoins({ level, lessonId, coinCost:cost, scope:'course' });
        toast('Đã mở khóa bài học.');
        return true;
      } catch (error) {
        toast(error?.message || 'Không thể mở bài bằng xu.');
        return false;
      }
    }
    return true;
  }

  async function loadAdminLearningSettings(options = {}) {
    const forceServer = options.forceServer === true;
    if (!forceServer && adminLearningSettings) return adminLearningSettings;
    try {
      const { db, doc, getDoc, getDocFromServer } = await getContentDb();
      const ref = doc(db, 'adminSettings', 'learning');
      const snap = forceServer ? await getDocFromServer(ref) : await getDoc(ref);
      const saved = snap.exists() ? snap.data() : null;
      adminLearningSettings = mergeDeep(defaultLearningSettings(), saved || {});
      if (saved && Number(saved.accessModeVersion) < 2) adminLearningSettings.accessModeVersion = 1;
      if (forceServer) adminLearningSettingsVerifiedAt = Date.now();
    } catch (error) {
      if (forceServer) throw error;
      console.warn('[hsk] Không tải được adminSettings/learning, chỉ dùng cấu hình mặc định để hiển thị danh sách.', error);
      adminLearningSettings = defaultLearningSettings();
    }
    return adminLearningSettings;
  }

  async function requireFreshLearningSettings() {
    if (adminLearningSettingsVerifiedAt && Date.now() - adminLearningSettingsVerifiedAt < 5000) return true;
    try {
      await loadAdminLearningSettings({ forceServer: true });
      return true;
    } catch (error) {
      console.warn('[hsk] Không xác minh được cấu hình khóa bài mới nhất.', error);
      toast('Không thể xác minh trạng thái khóa bài vì kết nối đang gián đoạn. Vui lòng kiểm tra mạng rồi thử lại.');
      return false;
    }
  }

  async function loadLessonOverride(level, lessonId) {
    try {
      const { db, doc, getDoc } = await getContentDb();
      const snap = await getDoc(doc(db, 'lessonOverrides', `${level}_${Number(lessonId)}`));
      if (snap.exists()) return snap.data();
    } catch (error) {
      console.warn('[hsk] Không tải được lesson override.', error);
    }
    return null;
  }

  function isCourseUnlocked(level) {
    if (currentStats?.unlockedAll) return true;
    return getLearningPathAccess(level, 1).allowed;
  }

  function isLessonUnlocked(level, lessonId) {
    return canOpenLesson(level, lessonId);
  }

  function toast(msg) {
    const existing = document.querySelector('.hsk-toast');
    existing && existing.remove();

    const el = document.createElement('div');
    el.className = 'hsk-toast';
    el.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:3000;background:var(--charcoal);color:#fff;padding:12px 20px;border-radius:12px;font-family:Poppins,sans-serif;font-size:.875rem;font-weight:500;box-shadow:0 8px 32px rgba(0,0,0,.25);transform:translateY(16px);opacity:0;transition:all .25s ease;max-width:300px;';
    el.textContent = msg;
    document.body.appendChild(el);

    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.transform = 'translateY(0)';
      el.style.opacity = '1';
    }));

    setTimeout(() => {
      el.style.transform = 'translateY(16px)';
      el.style.opacity = '0';
      el.addEventListener('transitionend', () => el.remove());
    }, 3000);
  }


  function getCompletedMap() {
    return currentStats?.completedLessonIds && typeof currentStats.completedLessonIds === 'object' ? currentStats.completedLessonIds : {};
  }

  function getCoursePercent(level, totalLessons) {
    const value = Number(currentStats?.courses?.[level]);
    if (Number.isFinite(value) && value > 0) return Math.min(100, Math.round(value));
    const numericLessonKey = new RegExp(`^${level}-\\d+$`);
    const count = Object.keys(getCompletedMap()).filter((key) => numericLessonKey.test(key)).length;
    return totalLessons ? Math.min(100, Math.round((count / totalLessons) * 100)) : 0;
  }

  function isLessonCompleted(level, lessonId) {
    return Boolean(getCompletedMap()[`${level}-${Number(lessonId)}`]);
  }

  function isFoundationLessonCompleted(id) {
    return Boolean(getCompletedMap()[id]);
  }

  function getFoundationLesson(id) {
    return FOUNDATION_LESSONS.find((lesson) => lesson.id === id) || null;
  }

  function renderFoundationLessonCards() {
    if (currentLevel !== 'hsk1') return '';
    return FOUNDATION_LESSONS.map((lesson) => {
      const completed = isFoundationLessonCompleted(lesson.id);
      return `
      <div class="lesson-item foundation-lesson ${lesson.className} ${completed ? 'completed' : ''} clickable-lesson active-lesson"
           data-foundation-id="${lesson.id}"
           role="button"
           tabindex="0"
           aria-label="${completed ? 'Mở lại' : 'Bắt đầu'} ${lesson.aria}">
        <span class="lesson-status ${completed ? 'lesson-status--done' : 'lesson-status--active'}">${completed ? 'Đã hoàn thành' : 'Khuyên học trước'}</span>
        <div class="lesson-item__icon" aria-hidden="true">${lesson.icon}</div>
        <div class="lesson-item__info">
          <div class="lesson-item__num">BÀI VỠ LÒNG</div>
          <div class="lesson-item__title">${lesson.title}</div>
          <div class="lesson-item__desc">${lesson.desc}</div>
          <div class="lesson-item__bar-row">
            <span class="lesson-item__xp">${lesson.meta}</span>
            <span class="lesson-item__bar-pct">${completed ? 'Đã hoàn thành' : 'Bắt đầu'}</span>
          </div>
        </div>
        <div class="lesson-item__action"><div class="lesson-item__chevron" aria-hidden="true">›</div></div>
      </div>`;
    }).join('');
  }

  async function loadLessonIndex(level) {
    const res = await fetch(`assets/giaotrinhhsk/${level}/index.json`);
    if (!res.ok) throw new Error(`Không tải được danh sách bài ${level}.`);
    return res.json();
  }

  async function loadLessonJson(level, file) {
    const res = await fetch(`assets/giaotrinhhsk/${level}/${file}`);
    if (!res.ok) throw new Error(`Không tải được nội dung bài: ${file}`);
    return res.json();
  }

  function showCoursePanel() {
    activeLessonId = null;
    detailRequest++;
    window.__currentLessonData = null;
    panelsWrap.style.display = '';
    detailWrap.style.display = 'none';
    detailWrap.innerHTML = '';
  }

  async function showDetailPanel(lessonId, { scroll = true, reuseProgress = false } = {}) {
    const request = ++detailRequest;
    activeLessonId = lessonId;
    detailUid = window.CCFirebase?.auth?.currentUser?.uid || null;
    window.__currentLessonData = null;
    panelsWrap.style.display = 'none';
    detailWrap.style.display = 'block';
    detailWrap.innerHTML = '<cc-data-loading role="status"><span>Now Loading</span></cc-data-loading>';
    await renderLessonDetail(lessonId, request, reuseProgress);
    if (scroll && request === detailRequest) detailWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function renderPanel(num) {
    const d = COURSE[num];
    if (!d) return;

    currentLevel = `hsk${num}`;
    const requestedLevel = currentLevel;
    panelsWrap.innerHTML = '<cc-data-loading role="status"><span>Now Loading</span></cc-data-loading>';

    let lessonIndex = [];
    try {
      await loadAdminLearningSettings();
      lessonIndex = await loadLessonIndex(requestedLevel);
      if (requestedLevel !== currentLevel) return;
      currentLessonsIndex = lessonIndex;
    } catch (err) {
      if (requestedLevel !== currentLevel) return;
      currentLessonsIndex = [];
      console.warn(err);
    }

    const isLocked = !DISABLE_LESSON_LOCKS && normalizeCourseConfig(adminLearningSettings || defaultLearningSettings(), currentLevel).enabled === false;
    const progressColor = d.status === 'completed' ? 'var(--green)' : 'var(--orange)';

    const coursePercent = getCoursePercent(currentLevel, lessonIndex.length || d.lessons || 0);
    const lessonRows = lessonIndex.length
      ? lessonIndex.map(l => {
          const access = getLessonAccessConfig(currentLevel, l.lessonId);
          const learningPath = access.unlockType === 'guided' ? getLearningPathAccess(currentLevel, l.lessonId) : { allowed:true, reason:access.unlockType };
          const isAvailable = !isLocked && canOpenLesson(currentLevel, l.lessonId);
          const completed = isLessonCompleted(currentLevel, l.lessonId);
          const lessonProgress = completed ? 100 : Number(l.progress || 0);
          const actionLabel = getLessonActionLabel(currentLevel, l.lessonId);
          const lockIcon = '🔒';
          const statusHtml = completed
            ? '<span class="lesson-status lesson-status--done">Đã học</span>'
            : (isAvailable ? `<span class="lesson-status lesson-status--active">${actionLabel}</span>` : `<span class="lesson-status lesson-status--locked">${lockIcon} ${actionLabel}</span>`);
          const canClick = true;
          return `
            <div class="lesson-item ${completed ? 'completed' : ''} ${canClick ? 'clickable-lesson' : 'locked'} ${isAvailable ? 'active-lesson' : 'needs-unlock'}"
                 data-detail="${l.lessonId}"
                 data-unlock-type="${access.unlockType}"
                 data-path-reason="${learningPath.reason}"
                 data-coin-cost="${access.coinCost}"
                 role="${canClick ? 'button' : 'listitem'}"
                 tabindex="${canClick ? '0' : '-1'}">
              ${statusHtml}
              <div class="lesson-item__icon">${completed ? '✓' : (isAvailable ? (l.icon || '📘') : lockIcon)}</div>
              <div class="lesson-item__info">
                <div class="lesson-item__num">${completed ? 'Đã hoàn thành' : `Bài ${l.lessonId}`}</div>
                <div class="lesson-item__title">${l.title}</div>
                <div class="lesson-item__desc">${l.desc || 'Từ vựng, bài khóa, ngữ pháp và bài tập'}</div>
                <div class="lesson-item__bar-row">
                  <div class="lesson-item__bar">
                    <div class="lesson-item__bar-fill" style="width:${lessonProgress}%"></div>
                  </div>
                  <span class="lesson-item__bar-pct">${lessonProgress}%</span>
                  <span class="lesson-item__xp">+${l.xp || 20} XP</span>
                  <span class="lesson-item__xp">🪙 ${Number(currentStats?.coins || 0).toLocaleString('vi-VN')}</span>
                </div>
              </div>
              <div class="lesson-item__action">
                <div class="lesson-item__chevron" aria-hidden="true">›</div>
              </div>
            </div>
          `;
        }).join('')
      : `<p style="text-align:center;color:var(--text-muted);padding:24px">Chưa có dữ liệu cho ${currentLevel.toUpperCase()}.</p>`;

    const html = `
      <div class="panel-header">
        <div class="panel-header__info">
          <h2>${d.title} <span style="font-size:1.4rem;color:rgba(45,45,45,.15)">${d.chinese || ''}</span></h2>
          <div class="panel-header__meta">
            <span class="ph-stat">📚 <strong>${d.vocab || 0}</strong> từ vựng</span>
            <span class="ph-stat">🎯 <strong>${lessonIndex.length || d.lessons || 0}</strong> bài học</span>
            <span class="ph-stat">⏱ <strong>${d.hours || 0} giờ</strong></span>
            ${d.status === 'completed' ? '<span class="badge" style="background:var(--green-light);color:var(--green-dark)">✓ Hoàn thành</span>' : ''}
            ${d.status === 'active' ? '<span class="badge badge--orange">▶ Đang học</span>' : ''}
            ${isLocked ? '<span class="badge" style="background:var(--border);color:var(--text-light)">🔒 Chưa mở khóa</span>' : ''}
          </div>
        </div>

        ${!isLocked ? `
          <div class="panel-header__progress-wrap">
            <p><span>Tiến độ tổng thể</span><strong style="color:var(--charcoal)">${coursePercent}%</strong></p>
            <div class="ph-bar"><div class="ph-bar__fill" style="width:${coursePercent}%;background:${progressColor}"></div></div>
          </div>
        ` : `
          <div style="display:flex;flex-direction:column;align-items:center;gap:8px;opacity:.6">
            <span style="font-size:2rem">🔒</span>
            <span style="font-size:.8rem;color:var(--text-muted)">Hoàn thành cấp hoặc bài học phía trước để mở khóa</span>
          </div>
        `}
      </div>

      <div class="lesson-list">
        <div class="lesson-chapter">Giáo trình ${currentLevel.toUpperCase()}</div>
        ${renderFoundationLessonCards()}
        ${lessonRows}
      </div>
    `;

    panelsWrap.innerHTML = `<div class="tab-panel active" id="panel-${num}">${html}</div>`;

    panelsWrap.querySelectorAll('.clickable-lesson').forEach(row => {
      row.addEventListener('click', function (e) {
        if (e.target.closest('button')) return;
        const foundationLesson = getFoundationLesson(this.dataset.foundationId);
        if (foundationLesson) {
          location.href = foundationLesson.href;
          return;
        }
        const id = parseInt(this.dataset.detail, 10);
        if (id) handleLessonClick(id);
      });

      row.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          const foundationLesson = getFoundationLesson(this.dataset.foundationId);
          if (foundationLesson) {
            location.href = foundationLesson.href;
            return;
          }
          const id = parseInt(this.dataset.detail, 10);
          if (id) handleLessonClick(id);
        }
      });
    });
  }

  async function handleLessonClick(lessonId) {
    if (!await requireFreshLearningSettings()) return;
    await window.CCFirebase?.authReady;
    if (!await authorizeLessonAccess(currentLevel, lessonId, { interactive:true })) return;
    openLessonDetail(lessonId);
  }

  async function renderLessonDetail(lessonId, request, reuseProgress) {
    const level = currentLevel;
    const tab = currentTab;
    try {
      if (!currentLessonsIndex.length) {
        const lessonIndex = await loadLessonIndex(level);
        if (request !== detailRequest) return;
        currentLessonsIndex = lessonIndex;
      }

      const currentItem = currentLessonsIndex.find(l => Number(l.lessonId) === Number(lessonId));
      if (!currentItem) {
        detailWrap.innerHTML = '<p>Bài học không tồn tại.</p>';
        return;
      }

      detailWrap.innerHTML = '<cc-data-loading role="status"><span>Now Loading</span></cc-data-loading>';

      const settingsReady = await requireFreshLearningSettings();
      if (request !== detailRequest) return;
      if (!settingsReady) {
        showCoursePanel();
        return;
      }
      await window.CCFirebase?.authReady;
      if (request !== detailRequest) return;
      const authorized = await authorizeLessonAccess(level, lessonId, { interactive:false });
      if (request !== detailRequest) return;
      if (!authorized) {
        const access = getLessonAccessConfig(level, lessonId);
        const reason = access.enabled && access.unlockType === 'guided'
          ? getLearningPathAccess(level, lessonId).message
          : 'Bạn chưa có quyền truy cập bài học này.';
        detailWrap.innerHTML = '<p role="status" style="padding:24px;text-align:center"></p>';
        detailWrap.firstElementChild.textContent = '🔒 ' + reason;
        return;
      }

      // Chỉ tải JSON/static lesson sau khi quyền học theo lộ trình đã được xác minh.
      const override = await loadLessonOverride(level, lessonId);
      const lesson = override?.content || await loadLessonJson(level, currentItem.file);
      if (request !== detailRequest) return;
      if (override?.visible === false || lesson.visible === false || override?.isLocked || lesson.isLocked) {
        detailWrap.innerHTML = '<p style="padding:24px;text-align:center;color:#9a3412">🔒 Hãy mở khóa hoặc hoàn thành bài học phía trước trước.</p>';
        return;
      }
      lesson.level = lesson.level || tab;
      lesson.chineseTitle = lesson.chineseTitle || currentItem.chineseTitle || '';
      if ([1, 2, 3].includes(Number(tab))) {
        await window.CoursePinyin?.prepare?.(lesson, Number(tab));
      }

      const currentIndex = currentLessonsIndex.findIndex(l => Number(l.lessonId) === Number(lessonId));
      const prevId = currentIndex > 0 ? currentLessonsIndex[currentIndex - 1].lessonId : null;
      const nextId = currentIndex < currentLessonsIndex.length - 1 ? currentLessonsIndex[currentIndex + 1].lessonId : null;

      if (request !== detailRequest) return;
      const uid = window.CCFirebase?.auth?.currentUser?.uid || null;
      if (uid !== detailUid) {
        void showDetailPanel(lessonId, { scroll: false });
        return;
      }
      try {
        await window.LessonRenderer.loadProgress(lesson, { reuseProgress });
      } catch (error) {
        console.warn('[hsk] Chưa tải được tiến độ bài học', error);
      }
      if (request !== detailRequest || uid !== (window.CCFirebase?.auth?.currentUser?.uid || null)) return;
      detailWrap.innerHTML = window.LessonRenderer.renderLessonContent(lesson, { prevId, nextId });
    } catch (err) {
      if (request !== detailRequest) return;
      detailWrap.innerHTML = `<p style="padding:24px;color:#b91c1c">${err.message}</p>`;
    }
  }

  function openLessonDetail(lessonId, options) {
    showDetailPanel(lessonId, options);
  }
  window.openLessonDetail = openLessonDetail;

  window.backToLessonList = async function () {
    showCoursePanel();
    currentStats = window.CCFirebase?.getCurrentStats?.() || currentStats;
    await renderPanel(currentTab);
  };

  window.handleLocked = function (title) {
    toast(`"${title}" — Hoàn thành các bài trước để mở khóa! 🔒`);
  };

  document.querySelectorAll('.hsk-tab').forEach(tab => {
    tab.addEventListener('click', async function () {
      const num = parseInt(this.dataset.tab, 10);
      if (num === currentTab && detailWrap.style.display === 'none') return;

      document.querySelectorAll('.hsk-tab').forEach(t => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });

      this.classList.add('active');
      this.setAttribute('aria-selected', 'true');

      currentTab = num;
      currentLevel = `hsk${num}`;
      currentLessonsIndex = [];

      showCoursePanel();
      await renderPanel(num);
    });
  });

  window.addEventListener('cc-auth-state-changed', () => {
    const uid = window.CCFirebase?.auth?.currentUser?.uid || null;
    if (activeLessonId && detailUid !== uid) void showDetailPanel(activeLessonId, { scroll: false });
  });

  window.addEventListener('cc:user-stats', async (event) => {
    currentStats = event.detail?.stats || currentStats;
    if (panelsWrap && detailWrap?.style.display !== 'block') await renderPanel(currentTab);
  });

  window.addEventListener('DOMContentLoaded', async () => {
    if (window.LessonRenderer) {
      window.LessonRenderer.bindLessonRenderEvents(document);
    }

    document.querySelectorAll('.hsk-tab').forEach((tab) => {
      const active = Number(tab.dataset.tab) === currentTab;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });

    showCoursePanel();
    await renderPanel(currentTab);
    if (requestedLesson) await handleLessonClick(requestedLesson);
  });
})();

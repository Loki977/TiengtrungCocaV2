(() => {
  'use strict';
  const images = new URL('../images/practice/', document.currentScript.src);
  let streak = 0;
  let timer;
  let bubble;
  let owner = window.CCFirebase?.auth?.currentUser?.uid || null;
  let lessonKey;

  function sticker(name) {
    const picture = document.createElement('picture');
    const still = document.createElement('source');
    still.media = '(prefers-reduced-motion: reduce)';
    still.srcset = new URL(name + '-still.webp', images).href;
    const img = document.createElement('img');
    img.alt = '';
    img.src = new URL(name + '.webp', images).href;
    picture.append(still, img);
    return picture;
  }

  function clear() {
    clearTimeout(timer);
    bubble?.remove();
    bubble = null;
  }

  function setStreak(value) {
    streak = value;
    window.dispatchEvent(new CustomEvent('cc:practice-streak', { detail: { count: value } }));
  }

  function reset() {
    clear();
    setStreak(0);
  }

  function show(kind, text, combo = streak) {
    clear();
    bubble = document.createElement('aside');
    bubble.className = 'practice-reaction practice-reaction--' + kind;
    bubble.setAttribute('role', 'status');
    if (combo >= 5) bubble.dataset.fire = combo >= 10 ? 'ten' : 'five';
    const label = document.createElement('strong');
    label.textContent = text;
    bubble.append(sticker(kind), label);
    if (kind === 'correct' && streak >= 2) {
      const badge = document.createElement('span');
      badge.className = 'practice-reaction__streak';
      if (streak >= 3) badge.dataset.tier = streak >= 10 ? 'ten' : streak >= 5 ? 'five' : 'three';
      badge.append(sticker('streak'), 'Chuỗi ×' + streak);
      bubble.append(badge);
    }
    document.body.append(bubble);
    timer = setTimeout(() => {
      const badge = bubble?.querySelector('.practice-reaction__streak');
      if (!badge) return clear();
      bubble.className = 'practice-reaction practice-reaction--holding';
      bubble.replaceChildren(badge);
    }, kind === 'complete' ? 3500 : 1400);
  }

  window.addEventListener('cc:learning-answer', ({ detail }) => {
    if (typeof detail?.correct !== 'boolean') return;
    setStreak(detail.correct ? streak + 1 : 0);
    show(detail.correct ? 'correct' : 'wrong', detail.correct ? (streak === 1 ? 'Chính xác! ×1' : 'Chính xác!') : 'Thử lại nhé!');
  });
  window.addEventListener('cc:learning-reward', ({ detail }) => {
    if (detail?.reason !== 'lesson-complete') return;
    const finalStreak = streak;
    setStreak(0);
    show('complete', 'Hết bài rùi, bro được của ló!!!', finalStreak);
  });
  window.addEventListener('cc:practice-reset', reset);
  window.addEventListener('cc:learning-progress', ({ detail }) => {
    const key = [detail.level, detail.lesson].join('/');
    if (lessonKey !== undefined && key !== lessonKey) reset();
    lessonKey = key;
  });
  window.addEventListener('cc-auth-state-changed', ({ detail }) => {
    const uid = detail.user?.uid || null;
    if (owner !== uid) reset();
    owner = uid;
  });
  window.addEventListener('pagehide', reset);
})();

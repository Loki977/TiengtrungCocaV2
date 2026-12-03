import { createFlightEffects } from './typing-flight.js?v=3';
import { missions as stages, startingHealth, maxHealth, boostDuration, pickupLifetime, flightPath, flightPosition, rollDrop, imageRoot } from './typing-missions.js?v=3';

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries([
  'arena', 'targets', 'trajectory', 'map-name', 'wave', 'score', 'combo', 'health',
  'record', 'start', 'pause', 'quit', 'cover', 'cover-title', 'cover-copy',
  'answer-form', 'answer', 'fire', 'feedback', 'level', 'mode', 'pace',
  'review', 'review-summary', 'missed', 'exit-overlay', 'expand', 'boost-clock'
].map((id) => [id, $(id)]));
const reducedFlight = matchMedia('(prefers-reduced-motion: reduce)');

const paceScale = { relaxed: 1.42, standard: 1, fast: .78 };
const mapSource = ui.arena.querySelector('.landscape source');
const mapImage = ui.arena.querySelector('.landscape img');
const playerShip = ui.arena.querySelector('.turret img');
const formatNumber = new Intl.NumberFormat('vi');
const dictionaries = new Map();
const effects = createFlightEffects(ui.trajectory);
const mobileLayout = matchMedia('(max-width:760px), (pointer:coarse) and (max-height:600px)');
const field = { width: 0, top: 0, left: 0, height: 0, muzzle: 0 };
let locked;
let manualLock = false;
let pendingHit;
let boostLabel = '';
function measureField() {
  field.width = ui.targets.clientWidth;
  field.height = ui.targets.clientHeight;
  field.top = ui.targets.offsetTop;
  field.left = ui.targets.offsetLeft;
  field.muzzle = document.querySelector('.defense').offsetTop + 6;
}
const fieldObserver = new ResizeObserver(measureField);
fieldObserver.observe(ui.arena);
fieldObserver.observe(ui.targets);
const sizeObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const target = entry.target.flightTarget;
    if (target) {
      target.height = entry.borderBoxSize?.[0]?.blockSize || entry.target.offsetHeight;
      target.width = entry.borderBoxSize?.[0]?.inlineSize || entry.target.offsetWidth;
    }
  }
});
function fitKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport || !mobileLayout.matches) return;
  document.body.style.setProperty('--flight-height', Math.round(viewport.height) + 'px');
  document.body.style.setProperty('--flight-top', Math.round(viewport.offsetTop) + 'px');
}
window.visualViewport?.addEventListener('resize', fitKeyboard);
window.visualViewport?.addEventListener('scroll', fitKeyboard);
mobileLayout.addEventListener('change', fitKeyboard);
fitKeyboard();
let run;
let phase = 'ready';
let frameId;
let lastFrame;
let composing = false;

function fold(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

function pinyinKey(text) {
  const withUmlaut = text.toLowerCase().replace(/u:/g, 'v').normalize('NFD')
    .replace(/u[\u0300-\u036f]*\u0308[\u0300-\u036f]*/g, 'v');
  return fold(withUmlaut).replace(/[\s\p{P}]|[0-5]/gu, '');
}

function meaningKeys(text) {
  return text.split(/[;,/\n]+/).flatMap((chunk) => [
    chunk, chunk.replace(/\([^)]*\)/g, '').replace(/^\s*\[[^\]]+\]/, '')
  ]).map(normalizeMeaning);
}

function normalizeMeaning(text) {
  return fold(text).replace(/[.!?。！？]+$/g, '').trim().replace(/\s+/g, ' ');
}

function makeCard(hanzi, pinyin, meaning, example = false) {
  return {
    hanzi, pinyin, meaning, example,
    pinyinKeys: new Set(pinyin.split(/[;,/]/).map(pinyinKey).filter(Boolean)),
    meaningKeys: new Set([normalizeMeaning(meaning), ...meaningKeys(meaning)].filter(Boolean))
  };
}

function dictionaryFor(level, dictionary) {
  const known = new Set();
  return dictionary.flatMap((entry) => {
    const { hanzi, pinyin, examples } = entry;
    const meaning = entry.meaning_vi || entry.meaning;
    if (Number(entry.hsk) !== level || typeof hanzi !== 'string' || !/^[\p{Script=Han}]{1,6}$/u.test(hanzi)
      || typeof pinyin !== 'string' || !pinyin.trim() || typeof meaning !== 'string' || !meaning.trim()
      || known.has(hanzi)) return [];
    known.add(hanzi);
    return [{ ...makeCard(hanzi, pinyin, meaning), examples: examples || [] }];
  });
}

function shuffle(values) {
  const result = [...values];
  for (let end = result.length - 1; end > 0; end--) {
    const index = Math.floor(Math.random() * (end + 1));
    [result[end], result[index]] = [result[index], result[end]];
  }
  return result;
}

function recordKey() {
  return ['cc-xathu-v1', ui.level.value, ui.mode.value, ui.pace.value].join(':');
}

function savedScore() {
  try { return Math.max(0, Number(localStorage.getItem(recordKey())) || 0); }
  catch { return 0; }
}

function saveScore() {
  try { localStorage.setItem(recordKey(), String(Math.max(run.score, savedScore()))); }
  catch { /* The game can still be played without storage. */ }
}

function updateHud() {
  ui.wave.textContent = run ? (run.stage + 1) + ' / ' + stages.length : '— / ' + stages.length;
  ui.score.textContent = formatNumber.format(run?.score || 0);
  ui.combo.textContent = run?.combo || 0;
  ui.health.textContent = (run?.health ?? startingHealth) + ' / ' + maxHealth;
  ui.record.textContent = formatNumber.format(Math.max(savedScore(), run?.score || 0));
  syncBarrels();
}

function syncBarrels() {
  if (run && run.barrels > 1 && run.elapsed >= run.boostUntil) run.barrels = 1;
  const active = run?.barrels > 1;
  const label = active ? run.barrels + ' nòng · ' + Math.ceil((run.boostUntil - run.elapsed) / 1000) + ' s' : '';
  if (label === boostLabel) return;
  boostLabel = label;
  ui['boost-clock'].textContent = label;
  ui['boost-clock'].hidden = !label;
  ui.arena.classList.toggle('is-boosted', active);
}

function message(text, kind = '') {
  ui.feedback.textContent = text;
  ui.feedback.dataset.kind = kind;
}

function controls() {
  const playing = phase === 'playing';
  const inGame = playing || phase === 'paused';
  for (const setting of [ui.level, ui.mode, ui.pace]) setting.disabled = inGame || phase === 'loading';
  const immersive = inGame || phase === 'loading';
  document.body.classList.toggle('flight-mode', immersive);
  ui['exit-overlay'].hidden = phase !== 'paused';
  if (!playing) clearTimeout(pendingHit);
  ui.answer.disabled = !(playing || phase === 'loading');
  ui.fire.disabled = !playing;
  ui.pause.disabled = !playing;
  ui.quit.hidden = !inGame;
  ui.cover.hidden = playing;
  ui.start.disabled = phase === 'loading';
}

function cover(title, copy, action) {
  ui['cover-title'].textContent = title;
  ui['cover-copy'].textContent = copy;
  ui.start.textContent = action;
}

function positionOf(target) {
  return {
    x: field.left + target.x,
    y: field.top + target.y + Math.min(target.height * .32, 27)
  };
}

function drawBeam(target) {
  const { x, y } = positionOf(target);
  effects.hit(x, y, field.muzzle, target.boss);
}

function removePickup(drop) {
  drop.el.remove();
  run.drops.splice(run.drops.indexOf(drop), 1);
}

function collect(drop) {
  if (phase !== 'playing' || !run.drops.includes(drop)) return;
  removePickup(drop);
  if (drop.kind === 'heart') {
    run.health = Math.min(maxHealth, run.health + 1);
    message('Đã thu tim · ' + run.health + ' / ' + maxHealth + ' máu.', 'good');
  } else {
    run.barrels = Math.min(3, run.barrels + 1);
    run.boostUntil = run.elapsed + boostDuration;
    message('Đã thu lõi · ' + run.barrels + ' nòng trong 5 giây.', 'good');
  }
  effects.burst(field.left + field.width / 2, field.muzzle, drop.kind === 'heart' ? '#ff7298' : '#8eeeff');
  updateHud();
  ui.answer.focus({ preventScroll: true });
}

function createPickup(kind, at) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'falling-item ' + kind;
  el.setAttribute('aria-label', kind === 'heart' ? 'Nhặt tim hồi máu' : 'Nhặt lõi tăng nòng');
  if (kind === 'heart') el.textContent = '♥';
  const drop = { kind, el, x: (at.x - field.left) / Math.max(1, field.width),
    y: (at.y - field.top) / Math.max(1, field.height), age: 0 };
  el.addEventListener('pointerdown', event => event.preventDefault());
  el.addEventListener('click', () => collect(drop));
  run.drops.push(drop);
  ui.arena.append(el);
  placePickup(drop);
}

function placePickup(drop) {
  const t = Math.min(1, drop.age / pickupLifetime);
  const baseY = field.top + drop.y * field.height;
  const y = baseY + (field.muzzle - baseY) * t * t;
  const x = field.left + field.width * drop.x + (reducedFlight.matches ? 0 : 9 * Math.sin(t * Math.PI * 2));
  drop.el.style.transform = 'translate3d(' + (x - 22).toFixed(1) + 'px,' + (y - 22).toFixed(1) + 'px,0)';
}

function applyMissionArt(map) {
  mapSource.srcset = imageRoot + map + '-mobile.webp';
  mapImage.src = imageRoot + map + '.webp';
  playerShip.src = imageRoot + 'fighter-' + map + '.webp';
  ui.arena.querySelector('.launch-ship').src = playerShip.src;
}

function chooseCard(cap = 6, minimum = 1) {
  const candidates = run.deck.filter((card) => card.hanzi.length >= minimum && card.hanzi.length <= cap && !run.used.has(card.hanzi));
  const card = candidates[0] ?? run.deck.find((item) => !run.used.has(item.hanzi)) ?? run.deck[0];
  run.used.add(card.hanzi);
  return card;
}

function bossParts(stage) {
  if (stage.boss === 5 && run.mode === 'pinyin') {
    const example = run.deck.flatMap((card) => card.examples).find((entry) =>
      typeof entry.hanzi === 'string' && /^[\p{Script=Han}，。！？、]{8,18}$/u.test(entry.hanzi)
      && typeof entry.pinyin === 'string' && pinyinKey(entry.pinyin.replace(/[，。！？、,!?]/g, '')).length >= 12
      && typeof entry.translation === 'string' && entry.translation.trim());
    if (example) {
      return [
        chooseCard(4), chooseCard(4),
        makeCard(example.hanzi, example.pinyin.replace(/[，。！？、,!?]/g, ''), example.translation, true)
      ];
    }
  }
  return Array.from({ length: stage.boss }, () => chooseCard(4));
}

function drawBoss(target) {
  const label = document.createElement('small');
  label.textContent = (target.bomb ? 'BOM · ' : 'BOSS · ') + (target.part + 1) + ' / ' + target.cards.length;
  const words = target.cards.map((card, index) => {
    const word = document.createElement(index < target.part ? 's' : index === target.part ? 'strong' : 'span');
    word.lang = 'zh';
    word.textContent = card.hanzi;
    return word;
  });
  const line = document.createElement('div');
  words.forEach((word) => line.append(word, ' '));
  line.className = 'word-line';
  target.el.replaceChildren(label, line, target.echo);
}

function spawn(stage, kind = 'scout', origin) {
  const boss = kind === 'boss';
  const bomb = kind === 'bomb';
  const occupied = new Set(run.targets.filter((target) => !target.boss && !target.bomb && target.age < stage.travel * run.scale * .25)
    .map((target) => target.lane));
  const lanes = shuffle([0, 1, 2]).filter((lane) => !occupied.has(lane));
  if (!boss && !bomb && !lanes.length) return false;
  const lane = boss || bomb ? 1 : lanes[0];
  const el = document.createElement('div');
  el.className = boss ? 'target boss' : bomb ? 'target bomb-target' : 'target';
  el.style.left = '0';
  const minLength = run.stage >= 3 ? 2 : 1;
  const cards = boss ? bossParts(stage) : bomb ? [chooseCard(4, 2), chooseCard(4, 2)] : [chooseCard(stage.length, minLength)];
  const echo = document.createElement('span');
  echo.className = 'echo';
  const originX = origin ? (origin.x - field.left) / Math.max(1, field.width) : [.17, .5, .83][lane];
  const originY = origin ? Math.max(0, Math.min(.64, (origin.y - field.top) / Math.max(1, field.height))) : 0;
  const duration = boss ? (run.stage === 5 ? 42000 : 26500) : bomb ? 11400 : stage.travel;
  const target = { el, echo, lane, boss, bomb, cards, originX, originY, path: flightPath(run.stage),
    part: 0, age: 0, x: originX * field.width, y: originY * field.height, height: 58,
    width: boss ? Math.min(440, field.width * .82) : Math.min(130, field.width * .3),
    travel: duration * run.scale };
  el.style.transform = 'translate3d(calc(' + target.x + 'px - 50%),' + target.y + 'px,0)';
  el.flightTarget = target;
  if (boss || bomb) {
    if (cards.some((card) => card.example)) target.travel *= 1.45;
    drawBoss(target);
  } else {
    const word = document.createElement('span');
    word.className = 'word-line';
    word.textContent = cards[0].hanzi;
    el.append(word, echo);
    el.lang = 'zh';
  }
  run.targets.push(target);
  ui.targets.append(el);
  sizeObserver.observe(el);
  if (ui.answer.value) refreshTyping();
  return true;
}

function removeTarget(target) {
  sizeObserver.unobserve(target.el);
  if (locked === target) {
    clearTimeout(pendingHit);
    locked = undefined;
    manualLock = false;
  }
  target.el.remove();
  run.targets.splice(run.targets.indexOf(target), 1);
}

function beginStage(index) {
  run.stage = index;
  run.spawned = 0;
  run.bossSent = false;
  run.nextSpawn = run.elapsed;
  const stage = stages[index];
  ui.arena.dataset.map = stage.map;
  ui['map-name'].textContent = stage.name;
  applyMissionArt(stage.map);
  message('Đợt ' + (index + 1) + ' · ' + stage.name + (stage.boss ? ' · Có tàu chỉ huy.' : ''));

  updateHud();
}

function loseTarget(target) {
  if (target.bomb) { removeTarget(target); return; }
  for (const card of target.cards.slice(target.part)) run.missed.set(card.hanzi, card);
  const card = target.cards[target.part];
  run.health = Math.max(0, run.health - (target.boss ? 2 : 1));
  run.combo = 0;
  removeTarget(target);
  message('Mục tiêu lọt qua · ' + card.hanzi + ' — ' + card.pinyin + ' — ' + card.meaning, 'error');
  updateHud();
}

function advance(time) {
  if (phase !== 'playing') return;
  const delta = lastFrame === undefined ? 0 : Math.min(80, time - lastFrame);
  lastFrame = time;
  run.elapsed += delta;
  const stage = stages[run.stage];
  syncBarrels();
  for (const drop of [...run.drops]) {
    drop.age += delta;
    if (drop.age >= pickupLifetime) removePickup(drop);
    else placePickup(drop);
  }
  if (run.spawned < stage.count && run.elapsed >= run.nextSpawn && spawn(stage)) {
    run.spawned++;
    run.nextSpawn = run.elapsed + stage.interval * run.scale;
  } else if (stage.boss && run.spawned === stage.count && !run.bossSent && run.elapsed >= run.nextSpawn) {
    spawn(stage, 'boss');
    run.bossSent = true;
    message('Tàu chỉ huy xuất hiện. Gõ lần lượt các phần tô vàng.');
  }

  for (const target of [...run.targets]) {
    target.age += delta;
    const ratio = target.age / target.travel;
    const point = flightPosition(target, Math.min(ratio, 1), field, reducedFlight.matches);
    target.x = point.x;
    target.y = point.y;
    target.el.style.transform = 'translate3d(calc(' + point.x.toFixed(1) + 'px - 50%),' + point.y.toFixed(1) + 'px,0)';
    target.el.classList.toggle('is-near', ratio >= .73);
    if (ratio >= 1) {
      loseTarget(target);
      if (target.boss && run.stage === stages.length - 1) { finish(false); return; }
      if (ui.answer.value) refreshTyping();
    }
    if (!run.health) { finish(false); return; }
  }
  const aim = locked || run.targets[0];
  const focus = aim ? positionOf(aim) : null;
  const bank = focus ? Math.round((focus.x / Math.max(1, field.width) - .5) * 24) : 0;
  if (bank !== run.bank) {
    ui.arena.style.setProperty('--bank', bank + 'deg');
    run.bank = bank;
  }
  const extraTargets = run.barrels > 1 ? nearestTargets().filter(t => t !== aim && !t.boss && !t.bomb).slice(0, run.barrels - 1).map(positionOf) : [];
  effects.tick(delta, focus, extraTargets, run.barrels, field.muzzle);
  if (run.spawned === stage.count && (!stage.boss || run.bossSent) && !run.targets.length) {

    run.advanceAt ??= run.elapsed + 1250;
    if (run.elapsed >= run.advanceAt) {
      delete run.advanceAt;
      if (run.stage + 1 === stages.length) { finish(true); return; }
      beginStage(run.stage + 1);
    }
  }
  frameId = requestAnimationFrame(advance);
}

function matches(card, value) {
  return run.mode === 'pinyin' ? card.pinyinKeys.has(pinyinKey(value)) : card.meaningKeys.has(normalizeMeaning(value));
}

function nearestTargets() {
  return [...run.targets].sort((a, b) => b.age / b.travel - a.age / a.travel);
}

function dropFrom(target) {
  const canDropBomb = run.stage > 0 && run.elapsed >= run.nextBomb && !run.targets.some(t => t.bomb);
  const kind = rollDrop(run.health, canDropBomb);
  if (kind === 'bomb') {
    spawn(stages[run.stage], 'bomb', positionOf(target));
    run.nextBomb = run.elapsed + 12000;
    return 'Bom xuất hiện! Gõ lần lượt hai từ để kích nổ.';
  }
  if (kind) createPickup(kind, positionOf(target));
  return kind === 'heart' ? 'Tim đang rơi.' : kind === 'emitter' ? 'Lõi tăng nòng đang rơi.' : '';
}

function shoot(event) {
  event?.preventDefault();
  if (phase !== 'playing' || composing) return;
  const value = ui.answer.value.trim();
  if (!value) return;
  clearTimeout(pendingHit);
  const target = locked && matches(locked.cards[locked.part], value) ? locked : !manualLock && nearestTargets().find((item) => matches(item.cards[item.part], value));
  if (!target) {
    message(run.targets.length ? 'Chưa khớp mục tiêu nào. Bạn có thể sửa và thử lại.' : 'Chờ mục tiêu tiếp theo.', 'error');
    ui.answer.select();
    return;
  }

  const card = target.cards[target.part];
  run.combo++;
  run.bestCombo = Math.max(run.bestCombo, run.combo);
  run.correct++;
  run.score += (target.boss ? 180 : 100) + Math.min(50, (run.combo - 1) * 5);
  drawBeam(target);
  target.part++;
  if (target.part === target.cards.length) removeTarget(target);
  else drawBoss(target);

  let bonus = '';
  if (target.bomb && target.part === target.cards.length) {
    const victims = [...run.targets];
    for (const victim of victims) {
      drawBeam(victim);
      removeTarget(victim);
      run.score += 20;
    }
    const blast = positionOf(target);
    effects.burst(blast.x, blast.y, '#ffcb6a', true);
    bonus = 'Bom đã quét sạch ' + victims.length + ' mục tiêu.';
  } else if (!target.bomb && run.barrels > 1) {
    for (const extra of nearestTargets().filter(item => !item.boss && !item.bomb && item !== target).slice(0, run.barrels - 1)) {
      drawBeam(extra);
      removeTarget(extra);
      run.score += 25;
    }
  }
  const drop = !target.bomb && target.part === target.cards.length ? dropFrom(target) : '';


  ui.answer.value = '';
  locked = undefined;
  manualLock = false;
  refreshTyping(false);
  message([card.hanzi + ' — ' + card.pinyin + ' — ' + card.meaning, drop || bonus].filter(Boolean).join(' · '), 'good');
  updateHud();
}

function resume() {
  phase = 'playing';
  lastFrame = undefined;
  controls();
  ui.answer.focus({ preventScroll: true });
  frameId = requestAnimationFrame(advance);
}

function pause() {
  if (phase !== 'playing') return;
  phase = 'paused';
  cancelAnimationFrame(frameId);
  composing = false;
  cover('Đang tạm dừng', 'Các mục tiêu đứng yên cho tới khi bạn chơi tiếp.', 'Tiếp tục');
  controls();
  ui.start.focus({ preventScroll: true });
}

function finish(won, abandoned = false) {
  cancelAnimationFrame(frameId);
  phase = 'finished';
  saveScore();
  for (const target of [...run.targets]) removeTarget(target);
  for (const drop of [...run.drops]) removePickup(drop);
  run.barrels = 1;
  setExpanded(false);
  effects.clear();
  composing = false;
  const title = won ? 'Đã bảo vệ Tâm Ngân Hà!' : abandoned ? 'Đã kết thúc lượt' : 'Tuyến phòng thủ đã vỡ';
  cover(title, formatNumber.format(run.score) + ' điểm · ' + run.correct + ' đáp án đúng', 'Chơi lại');
  ui['review-summary'].textContent = 'Chuỗi đúng dài nhất: ' + run.bestCombo + '. ' +
    (run.missed.size ? run.missed.size + ' mục cần ôn lại.' : 'Không có chữ Hán lọt qua.');
  ui.missed.replaceChildren();
  for (const card of run.missed.values()) {
    const item = document.createElement('li');
    const hanzi = document.createElement('strong');
    const pinyin = document.createElement('span');
    const meaning = document.createElement('span');
    hanzi.lang = 'zh';
    hanzi.textContent = card.hanzi;
    pinyin.textContent = card.pinyin;
    meaning.textContent = card.meaning;
    item.append(hanzi, pinyin, meaning);
    ui.missed.append(item);
  }
  ui.review.hidden = false;
  controls();
  updateHud();
  ui.start.focus({ preventScroll: true });
}

async function start() {
  if (phase === 'paused') { resume(); return; }
  if (phase === 'loading' || phase === 'playing') return;
  phase = 'loading';
  ui.answer.value = '';
  cover('Đang tải từ vựng', 'Đang mở ngân hàng HSK của Cam&Coca.', 'Đang tải…');
  controls();
  try {
    const level = Number(ui.level.value);
    if (mobileLayout.matches) ui.answer.focus({ preventScroll: true });
    if (!dictionaries.has(level)) {
      const response = await fetch('assets/data/hsk' + level + '.json');
      if (!response.ok) throw new Error('Dictionary unavailable');
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('Invalid dictionary');
      dictionaries.set(level, dictionaryFor(level, data));
    }
    const deck = shuffle(dictionaries.get(level));
    if (deck.length < 30) throw new Error('Not enough vocabulary');
    run = {
      deck, used: new Set(), targets: [], missed: new Map(), stage: 0, elapsed: 0,
      score: 0, combo: 0, bestCombo: 0, health: startingHealth, barrels: 1, boostUntil: 0, correct: 0,
      drops: [], nextBomb: 0,
      mode: ui.mode.value, scale: paceScale[ui.pace.value]
    };
    ui.review.hidden = true;
    ui.answer.value = '';
    effects.clear();
    measureField();
    beginStage(0);
    resume();
  } catch {
    phase = 'ready';
    cover('Chưa tải được từ vựng', 'Kiểm tra kết nối rồi thử lại.', 'Thử lại');
    controls();
  }
}

function setExpanded(expanded) {
  document.body.classList.toggle('expanded-flight', expanded);
  ui.expand.setAttribute('aria-pressed', String(expanded));
  ui.expand.textContent = expanded ? 'Thu gọn' : 'Mở rộng';
}
ui.expand.addEventListener('click', () => {
  setExpanded(!document.body.classList.contains('expanded-flight'));
  if (phase === 'playing') ui.answer.focus({ preventScroll: true });
});
ui.start.addEventListener('click', start);
ui.pause.addEventListener('click', pause);
ui.quit.addEventListener('click', () => finish(false, true));
ui['answer-form'].addEventListener('submit', shoot);
function refreshTyping(auto = true) {
  clearTimeout(pendingHit);
  if (!run || phase !== 'playing') return;
  const raw = ui.answer.value.trim();
  const key = run.mode === 'pinyin' ? pinyinKey(raw) : normalizeMeaning(raw);
  const ordered = nearestTargets();
  const candidates = key ? ordered.filter((target) => {
    const card = target.cards[target.part];
    const keys = run.mode === 'pinyin' ? card.pinyinKeys : card.meaningKeys;
    return [...keys].some((answer) => answer.startsWith(key));
  }) : [];
  if (!manualLock) {
    const exact = candidates.find((target) => matches(target.cards[target.part], raw));
    locked = raw ? exact || candidates[0] || locked || ordered[0] : undefined;
  }
  for (const target of ordered) {
    const active = target === locked;
    target.el.classList.toggle('is-match', active);
    target.echo.textContent = active ? raw : '';
    target.echo.classList.toggle('wrong', active && !!key && !candidates.includes(target));
  }
  if (!auto || !key || composing || !locked || !matches(locked.cards[locked.part], raw)) return;
  const competing = !manualLock && candidates.some((item) => {
    const card = item.cards[item.part];
    return [...(run.mode === 'pinyin' ? card.pinyinKeys : card.meaningKeys)].some(k => k.length > key.length);
  });
  if (!competing) {
    const expected = locked;
    pendingHit = setTimeout(() => {
      if (expected === locked && phase === 'playing' && !composing && ui.answer.value.trim() === raw) shoot();
    }, 300);
  }
}
ui.targets.addEventListener('pointerdown', (event) => {
  const target = event.target.closest('.target')?.flightTarget;
  if (!target || phase !== 'playing') return;
  event.preventDefault();
  locked = target;
  manualLock = true;
  ui.answer.focus({ preventScroll: true });
  refreshTyping();
});
ui['exit-overlay'].addEventListener('click', () => finish(false, true));
ui.answer.addEventListener('compositionstart', () => { composing = true; clearTimeout(pendingHit); });
ui.answer.addEventListener('compositionend', () => { composing = false; refreshTyping(); });
ui.answer.addEventListener('input', () => refreshTyping());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.shiftKey && phase === 'playing' && !event.isComposing) {
    event.preventDefault();
    if (!event.repeat && run.drops.length) collect(run.drops[0]);
  } else if (event.key === 'Escape' && document.body.classList.contains('expanded-flight')) {
    setExpanded(false);
  } else if (event.key === 'Escape' && phase === 'playing') pause();
});
for (const setting of [ui.level, ui.mode, ui.pace]) {
  setting.addEventListener('change', () => {
    ui.record.textContent = formatNumber.format(savedScore());
    ui.answer.placeholder = ui.mode.value === 'pinyin' ? 'Ví dụ: ni hao' : 'Ví dụ: xin chào';
    message(ui.mode.value === 'pinyin'
      ? 'Gõ pinyin với dấu, số thanh hoặc không dấu, rồi nhấn Enter.'
      : 'Gõ một nghĩa tiếng Việt phù hợp, rồi nhấn Enter.');
  });
}
updateHud();
controls();

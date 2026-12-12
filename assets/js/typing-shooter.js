import './speech-service.js?v=5';
import { createFlightEffects, createFlightAudio } from './typing-flight.js?v=201';
import { missions as stages, startingHealth, maxHealth, boostShots, pickupLifetime, flightPath, flightPosition, rollDrop, imageRoot } from './typing-missions.js?v=201';

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries([
  'arena', 'targets', 'trajectory', 'map-name', 'wave', 'score', 'combo', 'health',
  'record', 'start', 'pause', 'quit', 'cover', 'cover-title', 'cover-copy',
  'answer-form', 'answer', 'fire', 'feedback', 'level', 'mode', 'pace',
  'review', 'review-summary', 'missed', 'exit-overlay', 'expand', 'boost-clock'
].map((id) => [id, $(id)]));
const reducedFlight = matchMedia('(prefers-reduced-motion: reduce)');

const paceScale = { relaxed: 1.42, standard: 1, fast: .78 };
const fleet = ['azure', 'belt', 'pillars', 'harbor', 'flare', 'singularity'];
const mapSource = ui.arena.querySelector('.landscape source');
const mapImage = ui.arena.querySelector('.landscape img');
const playerShip = ui.arena.querySelector('.turret img');
const turret = playerShip.parentElement;
const guns = Object.fromEntries(['center','left','right'].map(side => {
  const port = turret.querySelector('.port-' + side);
  return [side, { port, base: port.querySelector('.gun-base'), tip: port.querySelector('.gun-tip') }];
}));
const gunGroups = [[], [guns.center], [guns.left, guns.right], [guns.center, guns.left, guns.right]];
const formatNumber = new Intl.NumberFormat('vi');
const dictionaries = new Map();
const effects = createFlightEffects(ui.trajectory);
const audio = createFlightAudio();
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
  const defense = ui.arena.querySelector('.defense');
  field.muzzle = defense.offsetTop + defense.offsetHeight * .12;
  field.pivotX = defense.offsetLeft + defense.offsetWidth / 2;
  field.pivotY = defense.offsetTop + defense.offsetHeight / 2;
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

const gameOwner = () => window.CCFirebase?.auth?.currentUser?.uid || null;
const studyData = () => import('./account-study-data.js?v=1');
let records = {};
let currentRecordUid = null;

function savedScore() {
  return Math.max(0, Number(records[recordKey()]) || 0);
}

async function syncRecords() {
  const uid = gameOwner();
  const login = document.getElementById('recordLogin');
  if (login) login.hidden = Boolean(uid);
  if (uid === currentRecordUid) return;
  currentRecordUid = uid;
  records = {};
  ui.record.textContent = '0';
  if (!uid) return;
  try {
    const { readStudyData } = await studyData();
    const saved = await readStudyData(uid, 'shooterRecords');
    if (uid !== currentRecordUid) return;
    for (const [key, value] of Object.entries(saved.records || {})) {
      records[key] = Math.max(records[key] || 0, Number(value) || 0);
    }
    ui.record.textContent = formatNumber.format(savedScore());
  } catch {
    if (uid === currentRecordUid) window.CCFirebase?.showToast?.('Chưa tải được kỷ lục tài khoản.');
  }
}

async function saveScore() {
  const uid = gameOwner();
  if (!run || run.owner !== uid || !run.score) return;
  const key = run.recordKey;
  const score = run.score;
  if (!uid) {
    records[key] = Math.max(score, records[key] || 0);
    return;
  }
  try {
    const { changeStudyData } = await studyData();
    const saved = await changeStudyData(uid, 'shooterRecords', previous => {
      const records = previous.records || {};
      if (score <= Number(records[key] || 0)) return null;
      return { records: { ...records, [key]: score } };
    });
    if (gameOwner() !== uid) return;
    records = { ...records, ...saved.records };
    ui.record.textContent = formatNumber.format(savedScore());
  } catch {
    if (gameOwner() === uid) window.CCFirebase?.showToast?.('Chưa lưu được kỷ lục trận này.', 'error');
  }
}

window.addEventListener('cc-auth-state-changed', syncRecords);
if (window.CCFirebase?.isAuthReady?.()) void syncRecords();

// Keep spoken feedback in order. Prefer recent answers to old splash hits on fast runs.
const spoken = [];
let speechEpoch = 0;
let reading = false;
function stopReading() {
  speechEpoch++;
  spoken.length = 0;
  reading = false;
  window.CCAudio?.stop();
  audio.duck(false);
}
function readHits(cards, replay = false) {
  if (!window.CCAudio || document.hidden) return;
  if (replay) stopReading();
  else if (!audio.enabled.voice || (mobileLayout.matches && !audio.enabled.fx)) return;
  // A new typed word takes priority over collateral hits still waiting to play.
  for (let i = spoken.length - 1; i >= 0; i--) {
    if (spoken[i].extra) spoken.splice(i, 1);
  }
  if (spoken.length > 2) spoken.splice(0, spoken.length - 2);
  spoken.push(...cards.map((card,index) => ({ card, extra:index > 0 })));
  if (!reading) void drainWords(speechEpoch);
}
async function drainWords(epoch) {
  reading = true;
  audio.duck(true);
  while (epoch === speechEpoch && spoken.length) {
    const { card } = spoken.shift();
    try {
      await window.CCAudio.speak({ text:card.hanzi, pinyin:card.pinyin, mode:'vocabulary', rate:.9 });
    } catch { /* An unavailable voice never blocks the next answer. */ }
  }
  if (epoch !== speechEpoch) return;
  reading = false;
  audio.duck(false);
}
function recordHits(cards) {
  readHits(cards);
  if (mobileLayout.matches) return;
  const list = $('hit-history');
  for (const card of cards.slice(0, 5).reverse()) {
    const row = document.createElement('li');
    const play = document.createElement('button');
    play.type = 'button';
    play.title = 'Nghe lại ' + card.hanzi;
    for (const [tag,text] of [['strong',card.hanzi],['span',card.pinyin],['small',card.meaning]]) {
      const part = document.createElement(tag);
      part.textContent = text;
      if (tag === 'strong') part.lang = 'zh';
      play.append(part);
    }
    play.onclick = () => {
      readHits([card], true);
      if (phase === 'playing') ui.answer.focus({ preventScroll:true });
    };
    row.append(play);
    list.prepend(row);
    if (list.children.length > 5) list.lastElementChild.remove();
  }
}
function flightToast(text) {
  $('flight-toast').textContent = text;
  $('flight-toast').hidden = false;
  run.toastUntil = run.elapsed + 1650;
}
function showRoute() {
  if (mobileLayout.matches) return;
  const strip = $('map-strip');
  strip.replaceChildren();
  for (const [index,stage] of stages.entries()) {
    const tile = document.createElement('span');
    tile.style.backgroundImage = 'url(' + imageRoot + stage.map + '-mobile.webp)';
    tile.title = stage.name;
    tile.textContent = index + 1;
    if (index === run.stage) tile.setAttribute('aria-current','step');
    if (index < run.stage) tile.className = 'complete';
    strip.append(tile);
  }
}

function updateHud() {
  ui.wave.textContent = run ? (run.stage + 1) + ' / ' + stages.length : '— / ' + stages.length;
  ui.score.textContent = formatNumber.format(run?.score || 0);
  ui.combo.textContent = run?.combo || 0;
  const hp = run?.health ?? startingHealth;
  ui.health.textContent = '♥'.repeat(hp) + '♡'.repeat(maxHealth - hp);
  ui.health.setAttribute('aria-label', hp + ' trên ' + maxHealth + ' máu');
  $('ship-tier').textContent = (run?.tier ?? 0) + 1;
  ui.record.textContent = formatNumber.format(Math.max(savedScore(), run?.owner === gameOwner() ? run?.score || 0 : 0));
  if (run) {
    const stage = stages[run.stage];
    const total = stage.count + (stage.boss || 0);
    const left = stage.count - run.spawned + run.targets.filter(t => !t.bomb).length + (run.bossSent ? 0 : stage.boss || 0);
    const done = total - left;
    $('stage-progress').textContent = done + ' / ' + total;
    $('stage-title').textContent = stage.name;
    $('streak-meter').value = run.combo % 5;
    $('streak-value').textContent = run.combo % 5 + ' / 5';
    ui.arena.style.setProperty('--progress', (100 * done / total) + '%');
    const scouts = run.targets.filter(t => !t.boss && !t.bomb).length;
    const boss = stage.boss && (!run.bossSent || run.carrier) ? 1 : 0;
    $('enemy-count').textContent = 'Địch: ' + (stage.count - run.spawned + scouts + boss);
  }
  syncBarrels();
}

function syncBarrels() {
  const active = run?.barrels > 1;
  const label = active ? run.barrels + ' nòng · ' + run.charges + ' lượt' : '1 nòng';
  if (label === boostLabel) return;
  boostLabel = label;
  ui.arena.dataset.barrels = String(run?.barrels || 1);
  ui['boost-clock'].textContent = label;
  ui.arena.classList.toggle('is-boosted', active);
}

function message(text, kind = '') {
  ui.feedback.textContent = text;
  ui.feedback.dataset.kind = kind;
}

function controls() {
  const playing = phase === 'playing';
  audio.setPlaying(playing);
  if (phase === 'paused' || phase === 'finished' || phase === 'loading') stopReading();
  const inGame = playing || phase === 'paused' || phase === 'between';
  for (const setting of [ui.level, ui.mode, ui.pace]) setting.disabled = inGame || phase === 'loading';
  const immersive = inGame || phase === 'loading';
  document.body.classList.toggle('flight-mode', immersive);
  ui['exit-overlay'].hidden = phase !== 'paused' && phase !== 'between';
  ui.cover.classList.toggle('stage-clear', phase === 'between');
  if (!playing) clearTimeout(pendingHit);
  ui.answer.disabled = !(playing || phase === 'loading');
  ui.fire.disabled = !playing;
  ui.pause.disabled = !playing;
  ui.quit.hidden = !inGame;
  ui.cover.hidden = playing;
  ui.cover.classList.toggle('opening', phase === 'ready');
  ui.start.disabled = phase === 'loading';
  ui.cover.querySelector('cc-data-loading').hidden = phase !== 'loading';
  ui.cover.querySelector('.cover-card').hidden = phase === 'loading';
}

function cover(title, copy, action) {
  ui['cover-title'].textContent = title;
  ui['cover-copy'].textContent = copy;
  ui.start.textContent = action;
}

function positionOf(target) {
  if (target.boss && target.el.isConnected) {
    const port = target.el.getBoundingClientRect();
    const arena = ui.arena.getBoundingClientRect();
    return { x: port.left - arena.left + port.width / 2, y: port.top - arena.top + port.height / 2 };
  }
  return {
    x: field.left + target.x,
    y: field.top + target.y + Math.min(target.height * .32, 27)
  };
}

function turnShip(point) {
  const angle = point ? Math.atan2(point.x - field.pivotX, field.pivotY - point.y) : 0;
  if (run.bank !== angle) {
    turret.style.setProperty('--bank', angle + 'rad');
    run.bank = angle;
  }
  return angle;
}

function secondaryTargets(primary) {
  return nearestTargets().filter(t => t !== primary && !t.bomb).slice(0, run.barrels - 1);
}

function fireVolley(primary, extras, power = false) {
  const focus = positionOf(primary);
  const bank = turnShip(focus);
  const canvas = ui.trajectory.getBoundingClientRect();
  const shots = gunGroups[run.barrels].map((gun, i) => {
    const base = gun.base.getBoundingClientRect();
    const x = base.x - canvas.x, y = base.y - canvas.y;
    const target = extras[i - 1] || primary;
    const end = target === primary ? focus : positionOf(target);
    const angle = Math.atan2(end.x - x, y - end.y);
    return { gun, target, end, swivel: angle - bank };
  });
  for (const shot of shots) shot.gun.port.style.setProperty('--aim', shot.swivel + 'rad');
  for (const { gun, target, end } of shots) {
    const tip = gun.tip.getBoundingClientRect();
    const x = tip.x - canvas.x, y = tip.y - canvas.y;
    const color = power && target !== primary ? '#c385ff' : power ? '#ffdc88' : gun === guns.center ? '#59e9ff' : '#cf98ff';
    effects.bolt(x, y, end.x, end.y, color, power);
    if (power && target) target.shotOrigin = { x, y };
  }
  audio.cue(power ? 'shot' : 'volley', shots.length > 1);
  run.nextVolley = run.elapsed + (reducedFlight.matches ? 340 : shots.length > 1 ? 118 : 145);
}

function removePickup(drop) {
  drop.el.remove();
  run.drops.splice(run.drops.indexOf(drop), 1);
}

function collect(drop) {
  if (phase !== 'playing' || !run.drops.includes(drop)) return;
  removePickup(drop);
  audio.cue('pickup');
  if (drop.kind === 'heart') {
    run.health = Math.min(maxHealth, run.health + 1);
    message('Đã thu tim · ' + run.health + ' / ' + maxHealth + ' máu.', 'good');
  } else {
    run.barrels = Math.min(3, run.barrels + 1);
    run.charges = Math.min(12, run.charges + boostShots);
    const status = run.barrels + ' nòng · ' + run.charges + ' lượt';
    flightToast('Đã thu lõi · ' + status);
    message('Đã thu lõi · ' + status, 'good');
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
}

function equipShip() {
  playerShip.src = imageRoot + 'fighter-' + fleet[run.tier] + '.webp';
  ui.arena.querySelector('.launch-ship').src = playerShip.src;
}

function bombStatus(available) {
  $('bomb-status').textContent = available ? 'Bom sẵn sàng' : 'Bom chờ';
  $('bomb-status').classList.toggle('available', available);
}

function chooseCard(cap = 6, minimum = 1) {
  let pool = run.deck.filter(card => card.hanzi.length >= minimum && card.hanzi.length <= cap);
  if (!pool.length) pool = run.deck;
  let card = pool.find(item => !run.used.has(item.hanzi));
  if (!card) {
    for (const item of pool) run.used.delete(item.hanzi);
    card = pool[0];
  }
  run.used.add(card.hanzi);
  return card;
}

function launchBoss(stage) {
  const hull = document.createElement('div');
  hull.className = 'carrier';
  const gauge = document.createElement('small');
  gauge.className = 'carrier-gauge';
  hull.append(gauge);
  ui.targets.append(hull);
  run.carrier = hull;
  run.bossSeconds = null;
  run.bossSent = true;
  const stations = stage.boss === 3 ? [[24,55], [50,31], [76,55]]
    : [[17,51], [33,69], [50,29], [67,69], [83,51]];
  const singles = shuffle(run.deck.filter(card => [...card.hanzi].length === 1));
  for (const [x, y] of stations) {
    const el = document.createElement('div');
    el.className = 'target gun-station';
    el.style.left = x + '%';
    el.style.top = y + '%';
    const card = singles.pop() || chooseCard(1);
    run.used.add(card.hanzi);
    const word = document.createElement('strong');
    word.className = 'word-line';
    word.lang = 'zh';
    word.textContent = card.hanzi;
    const echo = document.createElement('span');
    echo.className = 'echo';
    const target = { el, echo, boss: true, cards: [card], part: 0, age: 0, travel: (stage.boss === 3 ? 32000 : 48000) * run.scale };
    el.flightTarget = target;
    el.append(word, echo);
    hull.append(el);
    run.targets.push(target);
  }
  gauge.textContent = 'Ụ súng · ' + stations.length + ' / ' + stage.boss;
  message('Gõ đáp án của bất kỳ ụ súng nào để phá hủy nó.');
  updateHud();
  if (ui.answer.value) refreshTyping();
}

function drawBomb(target) {
  const label = document.createElement('small');
  label.textContent = 'BOM · ' + (target.part + 1) + ' / ' + target.cards.length;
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
  const bomb = kind === 'bomb';
  const occupied = new Set(run.targets.filter((target) => !target.boss && !target.bomb && target.age < stage.travel * run.scale * .25)
    .map((target) => target.lane));
  const lanes = shuffle([0, 1, 2]).filter((lane) => !occupied.has(lane));
  if (!bomb && !lanes.length) return false;
  const lane = bomb ? 1 : lanes[0];
  const el = document.createElement('div');
  el.className = bomb ? 'target bomb-target' : 'target';
  el.style.left = '0';
  const minLength = run.stage >= 3 ? 2 : 1;
  const cards = bomb ? [chooseCard(4, 2), chooseCard(4, 2)] : [chooseCard(stage.length, minLength)];
  if (!bomb && ui.pace.value === 'relaxed') {
    const hint = run.mode === 'pinyin' ? cards[0].pinyin : cards[0].meaning;
    el.dataset.hint = hint.trim().split(/[ ,;/]/u)[0].slice(0, 2) + '…';
  }
  const echo = document.createElement('span');
  echo.className = 'echo';
  const originX = origin ? (origin.x - field.left) / Math.max(1, field.width) : [.17, .5, .83][lane];
  const originY = origin ? Math.max(0, Math.min(.64, (origin.y - field.top) / Math.max(1, field.height))) : 0;
  const duration = bomb ? 11400 : stage.travel;
  const target = { el, echo, lane, boss: false, bomb, cards, originX, originY, path: flightPath(run.stage),
    part: 0, age: 0, x: originX * field.width, y: originY * field.height, height: 58,
    width: Math.min(130, field.width * .3),
    travel: duration * run.scale };
  el.style.transform = 'translate3d(calc(' + target.x + 'px - 50%),' + target.y + 'px,0)';
  el.flightTarget = target;
  if (audio.enabled.voice) {
    for (const card of cards) window.CCAudio?.findStaticAudio(card.hanzi).catch(() => {});
  }
  if (bomb) {
    drawBomb(target);
  } else {
    const word = document.createElement('span');
    word.className = 'word-line';
    word.textContent = cards[0].hanzi;
    el.append(word, echo);
    el.lang = 'zh';
  }
  run.targets.push(target);
  if (bomb) bombStatus(true);
  ui.targets.append(el);
  sizeObserver.observe(el);
  if (ui.answer.value) refreshTyping();
  return true;
}

function removeTarget(target) {
  if (target.bomb) bombStatus(false);
  sizeObserver.unobserve(target.el);
  if (locked === target) {
    clearTimeout(pendingHit);
    locked = undefined;
    manualLock = false;
  }
  target.el.remove();
  run.targets.splice(run.targets.indexOf(target), 1);
  if (target.boss && run.carrier) {
    const count = run.targets.filter(t => t.boss).length;
    if (count) {
      run.carrier.querySelector('.carrier-gauge').textContent = 'Ụ súng · ' + count + ' / ' + stages[run.stage].boss;
    } else {
      if (phase === 'playing') {
        const hull = run.carrier.getBoundingClientRect(), arena = ui.arena.getBoundingClientRect();
        effects.fireball(hull.left - arena.left + hull.width / 2, hull.top - arena.top + hull.height / 2, Math.min(340, hull.width * .75));
        effects.burst(hull.left - arena.left + hull.width / 2, hull.top - arena.top + hull.height / 2, '#ff9665', true);
      }
      run.carrier.remove();
      run.carrier = null;
    }
  }
}

function beginStage(index) {
  run.stage = index;
  showRoute();
  $('flight-toast').hidden = true;
  run.spawned = 0;
  run.bossSent = false;
  run.warningUntil = 0;
  $('warning').hidden = true;
  run.nextSpawn = run.elapsed;
  const stage = stages[index];
  ui.arena.dataset.map = stage.map;
  ui.arena.style.setProperty('--sector', ['#64eafe','#ffce74','#ba97ff','#84ffd8','#ff875e','#f9a1ff'][index]);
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
  audio.cue('damage');
  if (!reducedFlight.matches) {
    ui.health.animate([{ transform: 'scale(1.16)', color: '#fff' }, { transform: 'scale(1)' }], 260);
  }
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
  audio.tick();
  const stage = stages[run.stage];
  syncBarrels();
  if (run.elapsed >= run.toastUntil) $('flight-toast').hidden = true;
  for (const drop of [...run.drops]) {
    drop.age += delta;
    if (drop.age >= pickupLifetime) collect(drop);
    else placePickup(drop);
  }
  if (run.spawned < stage.count && run.elapsed >= run.nextSpawn && spawn(stage)) {
    run.spawned++;
    run.nextSpawn = run.elapsed + stage.interval * run.scale;
  } else if (stage.boss && run.spawned === stage.count && !run.bossSent && !run.targets.length) {
    if (!run.warningUntil) {
      run.warningUntil = run.elapsed + 2600;
      audio.cue('warning');
      $('warning').hidden = false;
    } else if (run.elapsed >= run.warningUntil) {
      $('warning').hidden = true;
      launchBoss(stage);
    }
  }

  for (const target of [...run.targets]) {
    target.age += delta;
    const ratio = target.age / target.travel;
    if (target.boss) {
      const remaining = Math.ceil((target.travel - target.age) / 1000);
      if (run.bossSeconds !== remaining) {
        run.bossSeconds = remaining;
        run.carrier.dataset.time = remaining + ' s';
        run.carrier.classList.toggle('urgent', remaining <= 8);
      }
      if (ratio >= 1) {
        for (const station of run.targets.filter(t => t.boss)) {
          const card = station.cards[0];
          run.missed.set(card.hanzi, card);
        }
        finish(false);
        return;
      }
      continue;
    }
    const point = flightPosition(target, Math.min(ratio, 1), field, reducedFlight.matches);
    target.x = point.x;
    target.y = point.y;
    target.el.style.transform = 'translate3d(calc(' + point.x.toFixed(1) + 'px - 50%),' + point.y.toFixed(1) + 'px,0)';
    target.el.classList.toggle('is-near', ratio >= .73);
    if (ratio >= 1) {
      loseTarget(target);
      if (ui.answer.value) refreshTyping();
    }
    if (!run.health) { finish(false); return; }
  }
  const aim = locked || run.targets[0];
  if (aim && run.elapsed >= run.nextVolley && (mobileLayout.matches || locked)) {
    fireVolley(aim, run.barrels > 1 && !aim.bomb ? secondaryTargets(aim) : []);
  }
  else turnShip(aim ? positionOf(aim) : null);
  effects.tick(delta);
  if (run.spawned === stage.count && (!stage.boss || run.bossSent) && !run.targets.length) {

    run.advanceAt ??= run.elapsed + 1250;
    if (run.elapsed >= run.advanceAt) {
      delete run.advanceAt;
      const lastStage = run.stage + 1 === stages.length;
      if (lastStage && run.tier + 1 === fleet.length) { finish(true); return; }
      for (const drop of [...run.drops]) collect(drop);
      phase = 'between';
      audio.cue('clear');
      cover(lastStage ? 'Đã hạ boss cuối cấp ' + (run.tier + 1) : 'Hoàn thành màn ' + (run.stage + 1),
        lastStage ? 'Phi thuyền mới đã mở khóa. Điểm và số tim được giữ sang cấp tiếp theo.'
          : 'Màn ' + (run.stage + 2) + ' · ' + stages[run.stage + 1].name,
        lastStage ? 'Nhận tàu · Vào cấp ' + (run.tier + 2) : 'Vào màn ' + (run.stage + 2));
      controls();
      ui.start.focus({ preventScroll: true });
      return;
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
  // Every pilot gets a core early, even on a run with unlucky drops.
  run.sinceCore++;
  const kind = run.sinceCore >= (run.coreSeen ? 8 : 4) ? 'emitter' : rollDrop(run.health, canDropBomb);
  if (kind === 'emitter') {
    run.coreSeen = true;
    run.sinceCore = 0;
  }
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
  const streak = run.combo % 5 === 0 ? 100 : 0;
  const points = (target.boss ? 180 : 100) + streak;
  if (streak) flightToast('Chuỗi ' + run.combo + ' · +100 điểm');
  run.score += points;
  const extras = run.barrels > 1 && !target.bomb ? secondaryTargets(target) : [];
  fireVolley(target, extras, true);
  const impact = positionOf(target);
  effects.burst(impact.x, impact.y, target.boss ? '#ff90cf' : '#ffc977');
  target.part++;
  if (target.part === target.cards.length) destroyTarget(target, points);
  else drawBomb(target);

  let bonus = '';
  const hits = [card];
  if (target.bomb && target.part === target.cards.length) {
    const victims = run.targets.filter(item => !item.boss);
    for (const victim of victims) {
      hits.push(victim.cards[victim.part]);
      destroyTarget(victim, 20);
      run.score += 20;
    }
    const blast = positionOf(target);
    effects.burst(blast.x, blast.y, '#ffcb6a', true);
    bonus = 'Bom đã quét sạch ' + victims.length + ' mục tiêu.';
  } else if (!target.bomb && run.barrels > 1) {
    for (const extra of extras) {
      hits.push(extra.cards[extra.part]);
      destroyTarget(extra, 25);
    }
    const reward = 25 * (run.barrels - 1);
    run.score += reward;
    bonus = (extras.length ? 'Hạ thêm ' + extras.length : 'Hội tụ') + ' · +' + reward + ' điểm';
    flightToast(run.barrels + ' nòng · ' + bonus + (streak ? ' · Chuỗi +100' : ''));
    if (--run.charges === 0) run.barrels = 1;
  }
  recordHits(hits);
  const drop = !target.boss && !target.bomb && target.part === target.cards.length ? dropFrom(target) : '';


  ui.answer.value = '';
  locked = undefined;
  manualLock = false;
  refreshTyping(false);
  message([card.hanzi + ' — ' + card.pinyin + ' — ' + card.meaning, bonus, drop].filter(Boolean).join(' · '), 'good');
  updateHud();
}

function destroyTarget(target, points) {
  audio.cue('blast', target.boss || target.bomb);
  const position = positionOf(target);
  const card = target.cards[Math.min(target.part, target.cards.length - 1)];
  const heavy = target.boss || target.bomb;
  effects.destroy(position.x, position.y, card.hanzi, points, heavy, target.shotOrigin);
  if (!mobileLayout.matches && !reducedFlight.matches && (heavy || points === 25)) {
    const shock = document.createElement('i');
    shock.className = 'shockwave';
    shock.style.left = position.x + 'px';
    shock.style.top = position.y + 'px';
    ui.arena.append(shock);
    shock.animate([
      { transform:'translate(-50%,-50%) scale(.18)', opacity:1 },
      { transform:'translate(-50%,-50%) scale(' + (heavy ? 1.65 : 1) + ')', opacity:0 }
    ], {duration:heavy ? 780 : 480, easing:'ease-out'}).finished.finally(() => shock.remove());
  }
  removeTarget(target);
}

function resume() {
  phase = 'playing';
  lastFrame = undefined;
  controls();
  ui.answer.focus({ preventScroll: true });
  refreshTyping();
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
  if (won) audio.cue('clear');
  $('warning').hidden = true;
  saveScore();
  for (const target of [...run.targets]) removeTarget(target);
  for (const drop of [...run.drops]) removePickup(drop);
  run.barrels = 1;
  run.charges = 0;
  $('flight-toast').hidden = true;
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
  $('review-form').hidden = true;
  $('review-start').hidden = !run.missed.size;
  $('review-feedback').textContent = '';
  ui.missed.hidden = false;
  controls();
  updateHud();
  ui.start.focus({ preventScroll: true });
}

let reviewCards = [];
let reviewIndex = 0;

function showReviewCard() {
  const card = reviewCards[reviewIndex];
  const mode = run.mode === 'pinyin' ? 'pinyin' : 'nghĩa tiếng Việt';
  $('review-question').textContent = (reviewIndex + 1) + ' / ' + reviewCards.length + ' · Gõ ' + mode + ' của ' + card.hanzi;
  $('review-input').value = '';
  $('review-input').focus();
}

$('review-start').addEventListener('click', () => {
  reviewCards = [...run.missed.values()];
  reviewIndex = 0;
  ui.missed.hidden = true;
  $('review-start').hidden = true;
  $('review-form').hidden = false;
  $('review-feedback').textContent = '';
  showReviewCard();
});

$('review-form').addEventListener('submit', event => {
  event.preventDefault();
  if (phase !== 'finished' || $('review-form').hidden) return;
  const card = reviewCards[reviewIndex];
  if (!matches(card, $('review-input').value.trim())) {
    $('review-feedback').textContent = 'Thử lại. Gợi ý: ' + (run.mode === 'pinyin' ? card.pinyin : card.meaning);
    $('review-input').select();
    return;
  }
  reviewIndex++;
  if (reviewIndex < reviewCards.length) {
    $('review-feedback').textContent = 'Đúng · ' + card.hanzi + ' — ' + card.meaning;
    showReviewCard();
    return;
  }
  $('review-feedback').textContent = 'Đã ôn đúng cả ' + reviewCards.length + ' mục.';
  $('review-form').hidden = true;
  ui.missed.hidden = false;
  $('review-start').hidden = false;
  $('review-start').focus();
});

async function start() {
  audio.unlock();
  if (phase === 'between') {
    if (run.stage + 1 === stages.length) {
      run.tier++;
      run.scale = paceScale[ui.pace.value] / (1 + .08 * run.tier);
      equipShip();
      beginStage(0);
    } else {
      beginStage(run.stage + 1);
    }
    ui.answer.value = '';
    resume();
    return;
  }
  if (phase === 'paused') { resume(); return; }
  if (phase === 'loading' || phase === 'playing') return;
  phase = 'loading';
  ui.answer.value = '';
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
      deck, used: new Set(), targets: [], missed: new Map(), tier: 0, stage: 0, elapsed: 0,
      score: 0, combo: 0, bestCombo: 0, health: startingHealth, barrels: 1, charges: 0, sinceCore: 0, coreSeen: false, correct: 0,
      drops: [], nextBomb: 0, nextVolley: 0,
      owner: gameOwner(), recordKey: recordKey(),
      mode: ui.mode.value, scale: paceScale[ui.pace.value]
    };
    $('hit-history').replaceChildren();
    ui.review.hidden = true;
    ui.answer.value = '';
    effects.clear();
    measureField();
    equipShip();
    beginStage(0);
    resume();
  } catch {
    phase = 'ready';
    cover('Chưa tải được từ vựng', 'Kiểm tra kết nối rồi thử lại.', 'Thử lại');
    controls();
  }
}

const consolePanel = document.querySelector('.console');
function showExpanded(active) {
  document.body.classList.toggle('expanded-flight', active);
  ui.expand.setAttribute('aria-pressed', String(active));
  ui.expand.textContent = active ? 'Thu gọn' : 'Toàn màn hình';
  ui.expand.title = active ? 'Thu gọn (Esc)' : 'Toàn màn hình (F8)';
  requestAnimationFrame(() => {
    measureField();
    if (phase === 'playing') ui.answer.focus({preventScroll:true});
  });
}
async function setExpanded(active) {
  if (active && mobileLayout.matches) return;
  showExpanded(active);
  try {
    if (active && document.fullscreenEnabled && consolePanel.requestFullscreen) {
      await consolePanel.requestFullscreen();
    } else if (!active && document.fullscreenElement === consolePanel) {
      await document.exitFullscreen();
    }
  } catch {
    // Browser policy may allow only the viewport-sized CSS layout.
    showExpanded(active || document.fullscreenElement === consolePanel);
  }
}
document.addEventListener('fullscreenchange', () => showExpanded(document.fullscreenElement === consolePanel));
mobileLayout.addEventListener('change', () => {
  if (mobileLayout.matches && document.body.classList.contains('expanded-flight')) setExpanded(false);
});
ui.expand.addEventListener('click', () => setExpanded(!document.body.classList.contains('expanded-flight')));
ui.start.addEventListener('click', start);
for (const [key, id, title] of [['voice', 'voice-switch', 'Đọc từ khi bắn trúng'], ['music', 'music-switch', 'Nhạc nền'], ['fx', 'effects-switch', 'Hiệu ứng âm thanh']]) {
  const button = $(id);
  const render = () => {
    button.setAttribute('aria-label', title);
    button.setAttribute('aria-pressed', String(audio.enabled[key]));
    button.title = title + (audio.enabled[key] ? ' · Đang bật' : ' · Đang tắt');
  };
  button.addEventListener('click', () => {
    audio.toggle(key);
    if (!audio.enabled[key] && (key === 'voice' || (key === 'fx' && mobileLayout.matches))) stopReading();
    render();
    if (phase === 'playing') ui.answer.focus({ preventScroll: true });
  });
  render();
}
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
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); stopReading(); audio.hide(); } });
document.addEventListener('keydown', (event) => {
  if (event.key === 'F8' && !mobileLayout.matches && !event.repeat && !event.isComposing) {
    event.preventDefault();
    ui.expand.click();
  } else if (event.key === 'Enter' && event.shiftKey && phase === 'playing' && !event.isComposing) {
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

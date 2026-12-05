import { dailyBonuses, dailyGarden, dayKey, stages, treeProgress } from "./tree-progress.js";

const card = document.querySelector("#learningTree");
const canvas = card.querySelector("canvas");
const format = new Intl.NumberFormat("vi-VN");
let drawnLevel;

// Paint only when the level changes. CSS moves the finished illustration in the breeze.
function paintTree(level, stage) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = 360 * ratio;
  canvas.height = 200 * ratio;
  ctx.scale(ratio, ratio);
  let seed = 127;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function leaf(x, y, length, angle, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(length * .2, -length * .48, length * .75, -length * .3, length, 0);
    ctx.quadraticCurveTo(length * .48, length * .33, 0, 0);
    ctx.fill();
    ctx.strokeStyle = "rgba(230,243,173,.46)";
    ctx.lineWidth = .65;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(length * .78, -.3);
    ctx.stroke();
    ctx.restore();
  }
  const greens = ["#245d40", "#38754b", "#508c52", "#79a85f", "#9cba6c"];
  const tips = [];
  function branch(x, y, length, angle, width, depth) {
    const endX = x + Math.cos(angle) * length;
    const endY = y + Math.sin(angle) * length;
    ctx.strokeStyle = stage < 2 ? "#719649" : "#815e43";
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo((x + endX) / 2 + width * .48, (y + endY) / 2, endX, endY);
    ctx.stroke();
    if (stage >= 3 && depth <= 2 && depth > 0) {
      for (const side of [-1, 1]) {
        leaf((x + endX) / 2, (y + endY) / 2, 8 + stage * .65, angle + side * .9, greens[1 + depth]);
      }
    }
    if (depth === 0) {
      tips.push({ x: endX, y: endY, angle });
      return;
    }
    branch(endX, endY, length * (.67 + random() * .13), angle - .32 - random() * .52, width * .64, depth - 1);
    branch(endX, endY, length * (.71 + random() * .12), angle + .24 + random() * .55, width * .68, depth - 1);
  }
  const height = 24 + level * .19;
  if (stage >= 2) {
    const rootWidth = 4 + level * .14;
    ctx.fillStyle = "#815e43";
    ctx.beginPath();
    ctx.moveTo(179 - rootWidth, 180);
    ctx.quadraticCurveTo(178, 178, 180, 155);
    ctx.quadraticCurveTo(182, 177, 179 + rootWidth * .9, 180);
    ctx.quadraticCurveTo(181, 178, 179 - rootWidth, 180);
    ctx.fill();
  }
  branch(179, 178, height, -1.55, 2 + level * .119, Math.min(6, Math.ceil(stage * .55) + (stage > 0 ? 1 : 0)));
  for (const tip of tips) {
    const size = 12 + Math.min(8, level * .11);
    for (let i = 0; i < 3 + Math.min(3, stage); i++) {
      const spread = i % 2 ? 1 : -1;
      leaf(tip.x + random() * 3, tip.y + random() * 3, size * (.65 + random() * .55),
        tip.angle + spread * (.45 + random() * 1.2), greens[Math.floor(random() * greens.length)]);
    }
    if (stage < 5 || random() > .45) continue;
    const x = tip.x + 2, y = tip.y + 4;
    if (stage === 6 || (stage === 9 && random() < .25)) {
      for (let petal = 0; petal < 5; petal++) {
        leaf(x, y, 5, petal * 2 * Math.PI / 5, "#fff5d6");
      }
    }
    const radius = stage < 7 ? 1.9 : 3.8 + random() * 2;
    const fruit = ctx.createRadialGradient(x - 1, y - 1, .3, x, y, radius);
    const colors = stage === 7 ? ["#c2cc72", "#67904e"] : stage >= 8 ? ["#ffd271", "#d97729"] : ["#fff2b9", "#d4ab62"];
    fruit.addColorStop(0, colors[0]);
    fruit.addColorStop(1, colors[1]);
    ctx.fillStyle = fruit;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function render(stats = {}) {
  const { level, stage, remaining } = treeProgress(stats.xp);
  if (drawnLevel !== level) {
    drawnLevel = level;
    paintTree(level, stage);
    card.dataset.season = stage >= 8 ? "harvest" : stage >= 5 ? "bloom" : "spring";
  }
  card.querySelector("[data-tree-name]").textContent = stages[stage];
  card.querySelector("[data-tree-level]").textContent = "Cấp " + level;
  card.querySelector("[data-tree-next]").textContent = level === 100 ? "Cây đã đạt cấp cao nhất."
    : "Còn " + format.format(remaining) + " XP đến cấp " + (level + 1);
  const garden = dailyGarden(stats);
  const tasks = { login: stats.lastCheckInDate === dayKey(), lesson: garden.lesson, challenge: garden.challenge };
  for (const [id, done] of Object.entries(tasks)) {
    const row = document.querySelector('[data-tree-task="' + id + '"]');
    row.dataset.done = Boolean(done);
    const label = row.querySelector("strong");
    label.textContent = done ? "✓ Đã nhận" : id === "login" ? "Chờ điểm danh" : "+" + dailyBonuses[id] + " XP";
  }
}

window.addEventListener("cc:user-stats", event => render(event.detail?.stats));
render(window.CCFirebase?.getCurrentStats?.());

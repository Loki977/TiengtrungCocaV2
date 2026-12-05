import { dailyBonuses, dailyGarden, dayKey, stages, treeProgress } from "./tree-progress.js";

const card = document.querySelector("#learningTree");
const plant = card.querySelector(".tree-plant");
const landscape = card.querySelector(".tree-landscape");
const format = new Intl.NumberFormat("vi-VN");
let drawnLevel;

function render(stats = {}) {
  const { level, stage, remaining } = treeProgress(stats.xp);
  if (drawnLevel !== level) {
    if (drawnLevel === undefined || stage !== Math.floor((drawnLevel - 1) / 10)) {
      plant.src = new URL(`../images/profile/orchard/tree-${stage}.webp`, import.meta.url).href;
    }
    drawnLevel = level;
    landscape.style.setProperty("--tree-height", (50 + level * .24) + "%");
    landscape.style.setProperty("--tree-width", (64 + level * .29) + "%");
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
// The profile becomes visible after authentication. Fetch only the learner’s current tree.
if (card.getClientRects().length) render(window.CCFirebase?.getCurrentStats?.());

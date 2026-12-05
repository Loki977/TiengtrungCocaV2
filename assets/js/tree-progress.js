export const stages = [
  "Mầm non", "Cây con", "Chồi xanh", "Cành non", "Tán lá xanh",
  "Nụ đầu mùa", "Hoa cam", "Quả xanh", "Cam chín", "Đại thụ mùa vàng"
];

// The first step takes 25 XP. Each subsequent step costs 5 XP more.
export function threshold(level) {
  const steps = level - 1;
  return 25 * steps + 5 * steps * (steps - 1) / 2;
}

export function treeProgress(xp = 0) {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (level < 100 && total >= threshold(level + 1)) level++;
  const stage = Math.floor((level - 1) / 10);
  const next = level === 100 ? total : threshold(level + 1);
  const percent = level === 100 ? 100 : 100 * (total - threshold(level)) / (next - threshold(level));
  return { level, stage, total, remaining: next - total, percent };
}

export function levelSymbols(level) {
  let symbols = "";
  for (const [value, glyph] of [[64, "♛"], [16, "☀"], [4, "☾"], [1, "★"]]) {
    symbols += glyph.repeat(Math.floor(level / value));
    level %= value;
  }
  return symbols;
}

export function dayKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

export const dailyBonuses = { lesson: 15, challenge: 20 };

export function dailyGarden(stats, day = dayKey()) {
  const garden = stats.tasks?.garden;
  return garden?.day === day ? { ...garden } : { day, lesson: false, challenge: false };
}

// Activity and mission credit are committed together with the underlying completion.
export function activityXp(stats, activity, baseXp, day = dayKey()) {
  const garden = dailyGarden(stats, day);
  const bonus = garden[activity] ? 0 : dailyBonuses[activity] || 0;
  const earned = baseXp + bonus;
  if (activity in dailyBonuses) garden[activity] = true;
  const previousToday = stats.tasks?.garden?.day === day ? Number(stats.todayXp) || 0 : 0;
  return { xp: (Number(stats.xp) || 0) + earned, todayXp: previousToday + earned,
    lastXp: earned, tasks: { ...stats.tasks, garden } };
}

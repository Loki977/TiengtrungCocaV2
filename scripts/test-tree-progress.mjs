import assert from "node:assert/strict";
import { activityXp, levelSymbols, stages, threshold, treeProgress } from "../assets/js/tree-progress.js";

for (let level = 1; level <= 100; level++) {
  const growth = treeProgress(threshold(level));
  assert.equal(growth.level, level);
  assert.equal(growth.stage, Math.floor((level - 1) / 10));
  assert.ok(stages[growth.stage]);
  if (level > 1) assert.equal(treeProgress(threshold(level) - 1).level, level - 1);
}
assert.equal(treeProgress(999999).percent, 100);
assert.equal(treeProgress(999999).remaining, 0);
assert.equal(levelSymbols(64), "♛");
assert.equal(levelSymbols(100), "♛☀☀☾");

const today = "2026-12-04";
const legacy = { xp: 3200, tasks: { writing: { done: 2, total: 5 } } };
const lesson = activityXp(legacy, "lesson", 10, today);
assert.equal(lesson.xp, 3225);
assert.deepEqual(lesson.tasks.writing, legacy.tasks.writing);
assert.equal(activityXp(lesson, "lesson", 0, today).xp, 3225);
const challenge = activityXp(lesson, "challenge", 30, today);
assert.equal(challenge.todayXp, 75);
const nextDay = activityXp(challenge, "lesson", 0, "2026-12-05");
assert.equal(nextDay.todayXp, 15);
assert.equal(nextDay.xp, 3290);
assert.equal(nextDay.tasks.garden.challenge, false);
console.log("Learning tree progression and daily XP checks passed.");

import assert from 'node:assert/strict';
import { AttemptStore, getOwnerId } from '../assets/js/thi-thu/autosave.js';

// Browser storage must never be used for a session's new drafts or results.
Object.defineProperty(globalThis, 'localStorage', {
  get() { throw new Error('Test attempts must not access localStorage.'); }
});

const exam = { examId: 'hsk2-mock-001', level: 'HSK 2' };
const official = { ...exam, ownerId: getOwnerId(null), attemptId: 'attempt-1', mode: 'official' };
const practice = { ...exam, ownerId: getOwnerId(null), attemptId: 'attempt-2', mode: 'practice' };
const first = new AttemptStore(official);
const second = new AttemptStore(practice);
try {
  const answers = { q1: 'B' };
  first.save({ answers, flags: { q1: true } });
  answers.q1 = 'C';
  second.save({ answers: { q1: 'A' } });
  assert.deepEqual((await AttemptStore.latest(official)).answers, { q1: 'B' });
  assert.deepEqual((await AttemptStore.latest(practice)).answers, { q1: 'A' });

  await first.complete({ ...official, objectiveEarned: 140 });
  assert.equal(await AttemptStore.latest(official), null);
  assert.ok(await AttemptStore.latest(practice));
  await second.complete({ ...practice, objectiveEarned: 100 });

  assert.deepEqual(AttemptStore.listGuestResults().map(item => item.attemptId),
    [official.attemptId, practice.attemptId]);
  AttemptStore.deleteGuestResult(practice.attemptId);
  assert.deepEqual(AttemptStore.listGuestResults().map(item => item.attemptId), [official.attemptId]);
} finally {
  first.close();
  second.close();
}

console.log('Mock exam session tests passed.');

import { doc, getDocFromServer, runTransaction, writeBatch } from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js';

const levels = ['hsk1', 'hsk2', 'hsk3', 'hsk4', 'hsk5', 'hsk6'];
const progressRef = (db, uid, level) => doc(db, 'users', uid, 'private', 'courseProgress-' + level);

function requireUser(auth, uid) {
  if (!uid || auth.currentUser?.uid !== uid) throw new Error('Tài khoản đã thay đổi.');
}

export async function readCourseLesson({ auth, db }, uid, level, lessonId) {
  requireUser(auth, uid);
  const snapshot = await getDocFromServer(progressRef(db, uid, level));
  requireUser(auth, uid);
  return snapshot.data()?.lessons?.[lessonId] ?? null;
}

export async function updateCourseLesson({ auth, db }, uid, level, lessonId, change) {
  const ref = progressRef(db, uid, level);
  const result = await runTransaction(db, async transaction => {
    requireUser(auth, uid);
    const snapshot = await transaction.get(ref);
    requireUser(auth, uid);
    const lessons = snapshot.data()?.lessons || {};
    const previous = lessons[lessonId] ?? null;
    const next = change(previous);
    if (next) transaction.set(ref, { lessons: { ...lessons, [lessonId]: next } });
    return next || previous;
  });
  requireUser(auth, uid);
  return result;
}

export async function removeCourseAccountData(db, uid) {
  const batch = writeBatch(db);
  levels.forEach(level => batch.delete(progressRef(db, uid, level)));
  await batch.commit();
}

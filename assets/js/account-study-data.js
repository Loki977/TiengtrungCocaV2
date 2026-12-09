import { doc, getDocFromServer, runTransaction, writeBatch } from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js';

const levels = ['hsk1', 'hsk2', 'hsk3', 'hsk4', 'hsk5', 'hsk6'];
const documents = [
  'savedWords', 'vocabularyPractice', 'libraryReading', 'shooterRecords',
  ...levels.flatMap(level => [
    `flashcards-${level}`, `writingProgress-${level}`, `mockDrafts-${level}`, `wordPractice-${level}`
  ])
];

function reference(uid, key) {
  const firebase = window.CCFirebase;
  if (!uid || firebase?.auth?.currentUser?.uid !== uid) throw new Error('Tài khoản đã thay đổi.');
  if (!documents.includes(key)) throw new Error('Loại dữ liệu học không hợp lệ.');
  return { firebase, ref: doc(firebase.db, 'users', uid, 'private', key) };
}

export async function readStudyData(uid, key) {
  const { ref } = reference(uid, key);
  const snapshot = await getDocFromServer(ref);
  reference(uid, key);
  return snapshot.data() || {};
}

export async function changeStudyData(uid, key, change) {
  const { firebase, ref } = reference(uid, key);
  const result = await runTransaction(firebase.db, async transaction => {
    reference(uid, key);
    const previous = (await transaction.get(ref)).data() || {};
    reference(uid, key);
    const next = change(previous);
    if (next) transaction.set(ref, next);
    return next || previous;
  });
  reference(uid, key);
  return result;
}

export async function deleteSiteStudyData(db, uid, batch = writeBatch(db)) {
  for (const key of documents) batch.delete(doc(db, 'users', uid, 'private', key));
  await batch.commit();
}

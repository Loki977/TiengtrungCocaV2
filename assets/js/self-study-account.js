import { doc, getDocFromServer, runTransaction, writeBatch } from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js';

const legacyKey = 'cc-self-study-hsk6-v2';
const metaName = 'selfStudy';
const wordDocuments = Array.from({ length: 8 }, (_, i) => 'selfStudyWords' + i);
const names = [metaName, ...wordDocuments];
const ref = (db, uid, name) => doc(db, 'users', uid, 'private', name);

function wordDocument(id) {
  let hash = 0;
  for (const char of id) hash = (Math.imul(31, hash) + char.codePointAt(0)) >>> 0;
  return wordDocuments[hash % wordDocuments.length];
}

const emptyProgress = () => ({ last: undefined, personal: [], marks: {} });

export function readLegacyProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(legacyKey));
    if (!raw) return null;
    const personal = Array.isArray(raw.personal) ? raw.personal.filter(word => typeof word?.id === 'string') : [];
    const marks = Object.fromEntries(Object.entries(raw.marks || {}).filter(([, mark]) => mark?.word));
    const last = Number.isInteger(raw.last) ? raw.last : undefined;
    return last || personal.length || Object.keys(marks).length ? { last, personal, marks } : null;
  } catch {
    return null;
  }
}

export async function removeStudyAccountData(db, uid) {
  const batch = writeBatch(db);
  names.forEach(name => batch.delete(ref(db, uid, name)));
  const { removeCourseAccountData } = await import('./course-study-account.js?v=1');
  const { deleteSiteStudyData } = await import('./account-study-data.js?v=1');
  await Promise.all([deleteSiteStudyData(db, uid, batch), removeCourseAccountData(db, uid)]);
}

export function studyAccount(firebase, uid) {
  const { db, auth } = firebase;
  const documents = new Map();
  let pending = Promise.resolve();
  const isCurrent = () => auth.currentUser?.uid === uid;
  function combine() {
    const progress = emptyProgress();
    progress.last = documents.get(metaName)?.last;
    progress.lastByBook = documents.get(metaName)?.lastByBook || {};
    progress.lessons = documents.get(metaName)?.lessons || {};
    for (const name of wordDocuments) {
      const stored = documents.get(name);
      Object.assign(progress.marks, stored?.marks);
      progress.personal.push(...Object.values(stored?.personal || {}));
    }
    return progress;
  }
  const update = (keys, change) => {
    const result = pending.then(async () => {
      if (!isCurrent()) throw new Error('Tài khoản đã thay đổi.');
      const next = await runTransaction(db, async (transaction) => {
        const refs = keys.map(name => ref(db, uid, name));
        const snapshots = await Promise.all(refs.map(reference => transaction.get(reference)));
        const data = snapshots.map(snapshot => snapshot.data() || {});
        change(data);
        if (!isCurrent()) throw new Error('Tài khoản đã thay đổi.');
        data.forEach((value, i) => transaction.set(refs[i], JSON.parse(JSON.stringify(value))));
        return data;
      });
      next.forEach((value, i) => documents.set(keys[i], value));
      return combine();
    });
    pending = result.catch(() => {});
    return result;
  };
  return {
    async load() {
      const snapshots = await Promise.all(names.map(name => getDocFromServer(ref(db, uid, name))));
      snapshots.forEach((snapshot, i) => documents.set(names[i], snapshot.data() || {}));
      return combine();
    },
    async readLesson(key) {
      if (!isCurrent()) throw new Error('Tài khoản đã thay đổi.');
      const snapshot = await getDocFromServer(ref(db, uid, metaName));
      if (!isCurrent()) throw new Error('Tài khoản đã thay đổi.');
      return snapshot.data()?.lessons?.[key] || {};
    },
    rememberLesson(last, book) {
      return update([metaName], ([meta]) => {
        if (!book) meta.last = last;
        else meta.lastByBook = { ...meta.lastByBook, [book]: last };
      });
    },
    updateLesson(key, change) {
      return update([metaName], ([meta]) => {
        meta.lessons ||= {};
        meta.lessons[key] = change(meta.lessons[key] || {});
      });
    },
    updateWord(id, change) {
      return update([wordDocument(id)], ([words]) => {
        words.marks ||= {};
        words.personal ||= {};
        change(words.marks, words.personal);
      });
    },
    async importLegacy(legacy) {
      const result = await update(names, ([meta, ...buckets]) => {
        if (legacy.last) meta.last ??= legacy.last;
        const byName = new Map(wordDocuments.map((name, i) => [name, buckets[i]]));
        for (const [id, mark] of Object.entries(legacy.marks)) {
          const words = byName.get(wordDocument(id));
          words.marks ||= {};
          if (!Object.hasOwn(words.marks, id)) words.marks[id] = mark;
        }
        for (const word of legacy.personal) {
          const words = byName.get(wordDocument(word.id));
          words.personal ||= {};
          if (!Object.hasOwn(words.personal, word.id)) words.personal[word.id] = word;
        }
      });
      if (isCurrent()) {
        try { localStorage.removeItem(legacyKey); } catch {}
      }
      return result;
    }
  };
}

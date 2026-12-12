const studyData = () => import('../account-study-data.js?v=1');

const guestDrafts = new Map();
const guestResults = new Map();
const scopeKey = (examId, mode) => examId + ':' + mode;
const draftDoc = level => 'mockDrafts-hsk' + (String(level).match(/[1-6]/)?.[0] || '1');

export function getOwnerId(user) {
  return user?.uid || '';
}

export function createAttemptId() {
  return 'attempt-' + crypto.randomUUID();
}

export class AttemptStore {
  constructor({ ownerId, examId, level, attemptId, mode, onError }) {
    this.ownerId = ownerId;
    this.key = scopeKey(examId, mode);
    this.doc = draftDoc(level);
    this.meta = { ownerId, examId, attemptId, mode };
    this.onError = onError;
    this.tabId = crypto.randomUUID();
    this.channel = typeof window !== 'undefined' && 'BroadcastChannel' in window ? new BroadcastChannel('thi-thu:' + attemptId) : null;
    this.channel?.addEventListener('message', ({ data }) => {
      if (!data || data.tabId === this.tabId) return;
      if (data.type === 'hello') this.channel?.postMessage({ type: 'active', tabId: this.tabId });
      if (data.type === 'active' || data.type === 'complete') this.conflict = true;
    });
    this.channel?.postMessage({ type: 'hello', tabId: this.tabId });
  }

  async flush() {
    clearTimeout(this.timer);
    this.timer = 0;
    if (this.saving) await this.saving;
    const payload = this.pending;
    if (!payload || this.conflict) return;
    this.pending = null;
    this.saving = studyData().then(({ changeStudyData }) => changeStudyData(this.ownerId, this.doc, previous => {
      const drafts = previous.drafts || {};
      const old = drafts[this.key];
      if (old?.attemptId === payload.attemptId && (old.completed || old.savedAt > payload.savedAt)) return null;
      if (old?.attemptId !== payload.attemptId && old?.startedAt > payload.startedAt) return null;
      return { drafts: { ...drafts, [this.key]: payload } };
    }));
    try {
      const saved = await this.saving;
      const stored = saved?.drafts?.[this.key];
      if (stored && (stored.completed || stored.attemptId !== payload.attemptId || stored.savedAt > payload.savedAt)) {
        this.conflict = true;
        throw new Error('Đã có lượt thi mới hơn trên thiết bị khác.');
      }
    } catch (error) {
      if (!this.pending) this.pending = payload;
      throw error;
    } finally {
      this.saving = null;
    }
  }

  save(state) {
    if (this.conflict) throw new Error('Lượt thi này đang mở ở tab khác.');
    const payload = structuredClone({ ...state, ...this.meta, savedAt: Date.now() });
    if (!this.ownerId) {
      guestDrafts.set(this.key, payload);
      return;
    }
    this.pending = payload;
    if (!this.timer) this.timer = setTimeout(() => {
      this.flush().catch(error => this.onError?.(error));
    }, 1500);
  }

  async complete(result) {
    if (this.ownerId) {
      await this.flush();
      const { changeStudyData } = await studyData();
      await changeStudyData(this.ownerId, this.doc, previous => {
        const drafts = previous.drafts || {};
        const draft = drafts[this.key];
        if (draft?.attemptId !== this.meta.attemptId) return null;
        const { attemptId, startedAt, savedAt } = draft;
        return { drafts: { ...drafts, [this.key]: { attemptId, startedAt, savedAt, completed: true } } };
      });
    } else {
      guestDrafts.delete(this.key);
      guestResults.set(result.attemptId, { ...result, submittedAt: Date.now() });
    }
    this.channel?.postMessage({ type: 'complete', tabId: this.tabId });
  }

  static async migrateOwnedDrafts(ownerId, examIndex) {
    if (!ownerId) return;
    let storage;
    try { storage = localStorage; } catch { return; }
    const prefix = 'thi-thu:latest:' + ownerId + ':';
    const batches = new Map();
    const byId = new Map(examIndex.map(meta => [meta.id, meta]));
    for (const key of Object.keys(storage).filter(key => key.startsWith(prefix))) {
      try {
        const scope = key.slice(prefix.length);
        const split = scope.lastIndexOf(':');
        const examId = scope.slice(0, split);
        const mode = scope.slice(split + 1);
        const meta = byId.get(examId);
        if (!meta || !['official', 'practice'].includes(mode)) continue;
        const attemptId = storage.getItem(key);
        const oldKey = `thi-thu:attempt:${ownerId}:${scope}:${attemptId}`;
        const old = JSON.parse(storage.getItem(oldKey) || 'null');
        if (old?.ownerId !== ownerId || old.examId !== examId || old.mode !== mode || old.attemptId !== attemptId) continue;
        const doc = draftDoc(meta.level);
        if (!batches.has(doc)) batches.set(doc, []);
        batches.get(doc).push({ key, oldKey, scope, draft: old });
      } catch {
        // Invalid records cannot be imported into an account.
      }
    }
    const { changeStudyData } = batches.size ? await studyData() : {};
    for (const [doc, rows] of batches) {
      await changeStudyData(ownerId, doc, previous => {
        const drafts = { ...previous.drafts };
        let changed = false;
        for (const { scope, draft } of rows) {
          if (!drafts[scope]) {
            drafts[scope] = draft;
            changed = true;
          }
        }
        return changed ? { drafts } : null;
      });
      for (const { key, oldKey } of rows) {
        storage.removeItem(oldKey);
        storage.removeItem(key);
      }
    }
    const resultPrefix = 'thi-thu:attempt:' + ownerId + ':';
    // Results already live in the exam-history collection; never import a
    // locally graded or unsubmitted result over a submitted account result.
    for (const key of Object.keys(storage)) {
      if (key.startsWith(resultPrefix) && key.endsWith(':result')) storage.removeItem(key);
    }
  }

  static async draftsForLevel(ownerId, level) {
    if (!ownerId) return [...guestDrafts.values()];
    const { readStudyData } = await studyData();
    const data = await readStudyData(ownerId, draftDoc(level));
    return Object.values(data.drafts || {}).filter(row => !row.completed);
  }

  static async latest({ ownerId, examId, level, mode }) {
    const key = scopeKey(examId, mode);
    let saved = guestDrafts.get(key);
    if (ownerId) {
      const { readStudyData } = await studyData();
      saved = (await readStudyData(ownerId, draftDoc(level))).drafts?.[key];
    }
    return saved?.completed ? null : saved || null;
  }

  static listGuestResults() { return [...guestResults.values()]; }

  static deleteGuestResult(attemptId) { guestResults.delete(attemptId); }

  close() {
    clearTimeout(this.timer);
    this.pending = null;
    this.channel?.close();
  }
}

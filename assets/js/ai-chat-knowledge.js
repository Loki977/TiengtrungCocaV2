const KNOWLEDGE_FILES = Object.freeze({
  dictionary: new URL('../data/all.json', import.meta.url),
  grammar: new URL('../data/tang-thu-cac/grammar.json', import.meta.url),
  idioms: new URL('../data/tang-thu-cac/idioms.json', import.meta.url)
});

const AI_INTENT_PATTERN = /\b(dich|translate|sua|chinh sua|giai thich|vi sao|tai sao|phan biet|so sanh|tao|dat cau|bai tap|kiem tra|luyen tap|ngu phap|phan tich|viet|hay|giup(?:\s+toi)?|cho\s+toi|chao|hoi|tra\s+loi|noi)\b|翻译|解释|修改|纠正|比较|练习|为什么/u;
const LOOKUP_PREFIX_PATTERN = /^(?:tra(?:\s+cuu)?|tim|tu|cum\s+tu|nghia(?:\s+cua)?|pinyin(?:\s+cua)?|thanh\s+ngu)\s*[:：-]?\s*/i;
const HANZI_TOKEN_PATTERN = /[\p{Script=Han}]{1,16}/gu;
const MAX_RESULTS = 8;

let loadedRecords = null;
let loadingPromise = null;

export function normalizeChineseQuery(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[“”‘’"'`´]/g, '')
    .replace(/[，。！？；：、,.!?;:()[\]{}<>/\\|_+=~@#$%^&*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compact(value) {
  return normalizeChineseQuery(value).replace(/\s+/g, '');
}

function clean(value, maxLength = 900) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function firstExample(item) {
  const example = Array.isArray(item?.examples) ? item.examples[0] : item?.example;
  if (!example || typeof example !== 'object') return null;
  return {
    zh: clean(example.hanzi || example.zh, 240),
    pinyin: clean(example.pinyin, 300),
    vi: clean(example.translation || example.vi, 360)
  };
}

function recordSearchFields(record) {
  const fields = [
    record.hanzi,
    record.traditional,
    record.pinyin,
    record.meaning,
    record.partOfSpeech,
    record.title,
    record.keyword,
    record.structure,
    record.explanation,
    record.usage,
    record.example?.zh,
    record.example?.pinyin,
    record.example?.vi,
    record.hsk
  ].filter(Boolean);
  const normalizedFields = fields.map(normalizeChineseQuery).filter(Boolean);
  const compactFields = normalizedFields.map((value) => value.replace(/\s+/g, ''));
  return { normalizedFields, compactFields };
}

function withSearchFields(record) {
  return Object.freeze({ ...record, _search: recordSearchFields(record) });
}

export function createKnowledgeIndex(payloads = {}) {
  const dictionary = Array.isArray(payloads.dictionary) ? payloads.dictionary : [];
  const grammar = Array.isArray(payloads.grammar?.items) ? payloads.grammar.items : [];
  const idioms = Array.isArray(payloads.idioms?.items) ? payloads.idioms.items : [];

  return [
    ...dictionary.map((item, index) => withSearchFields({
      id: `v:${clean(item.id || index, 80)}`,
      kind: 'vocabulary',
      hanzi: clean(item.hanzi, 80),
      traditional: clean(item.traditional, 80),
      pinyin: clean(item.pinyin, 160),
      meaning: clean(item.meaning_vi || item.meaning, 420),
      hsk: item.hsk === null || item.hsk === undefined || item.hsk === '' ? '' : `HSK ${clean(item.hsk, 12)}`,
      partOfSpeech: clean(item.type, 120),
      example: firstExample(item)
    })),
    ...grammar.map((item, index) => withSearchFields({
      id: `g:${clean(item.id || index, 80)}`,
      kind: 'grammar',
      title: clean(item.title, 240),
      keyword: clean(item.keyword, 160),
      structure: clean(item.pattern || item.structure, 500),
      explanation: clean(item.explanation, 900),
      usage: clean(item.usage, 600),
      hsk: Array.isArray(item.levels) ? item.levels.map((level) => clean(level, 20)).filter(Boolean).join(', ') : '',
      example: firstExample(item)
    })),
    ...idioms.map((item, index) => withSearchFields({
      id: `i:${clean(item.id || index, 80)}`,
      kind: 'idiom',
      hanzi: clean(item.hanzi, 80),
      pinyin: clean(item.pinyin, 160),
      meaning: clean(item.equivalentVi || item.meaning, 420),
      hsk: item.hsk ? `HSK ${clean(item.hsk, 12)}` : '',
      usage: clean(item.usage, 600),
      category: clean(item.category, 120),
      example: firstExample(item)
    }))
  ].filter((record) => record.hanzi || record.title);
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: 'force-cache', credentials: 'same-origin' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function loadLocalKnowledge() {
  if (loadedRecords) return loadedRecords;
  if (loadingPromise) return loadingPromise;

  loadingPromise = Promise.allSettled(Object.entries(KNOWLEDGE_FILES).map(async ([key, url]) => [key, await fetchJson(url)]))
    .then((settled) => {
      const payloads = {};
      settled.forEach((result) => {
        if (result.status === 'fulfilled') payloads[result.value[0]] = result.value[1];
      });
      const records = createKnowledgeIndex(payloads);
      if (!records.length) throw new Error('Không tải được dữ liệu Tàng Thư.');
      loadedRecords = records;
      return records;
    })
    .finally(() => {
      loadingPromise = null;
    });

  return loadingPromise;
}

function diceSimilarity(left, right) {
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.length < 2 || right.length < 2) return left.includes(right) || right.includes(left) ? 0.6 : 0;
  const pairs = new Map();
  for (let index = 0; index < left.length - 1; index += 1) {
    const pair = left.slice(index, index + 2);
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
  }
  let overlap = 0;
  for (let index = 0; index < right.length - 1; index += 1) {
    const pair = right.slice(index, index + 2);
    const count = pairs.get(pair) || 0;
    if (!count) continue;
    overlap += 1;
    pairs.set(pair, count - 1);
  }
  return (2 * overlap) / (left.length + right.length - 2);
}

function extractSearchTerms(query) {
  const normalized = normalizeChineseQuery(query);
  const terms = new Set([normalized]);
  const withoutPrefix = normalizeChineseQuery(normalized.replace(LOOKUP_PREFIX_PATTERN, ''));
  if (withoutPrefix) terms.add(withoutPrefix);
  for (const token of String(query).match(HANZI_TOKEN_PATTERN) || []) terms.add(normalizeChineseQuery(token));
  normalized.split(' ').filter((token) => token.length >= 2).forEach((token) => terms.add(token));
  return [...terms].filter(Boolean).sort((left, right) => right.length - left.length).slice(0, 10);
}

function scoreRecord(record, terms) {
  let best = 0;
  let exact = false;
  const primaryHanzi = compact(record.hanzi || record.title);
  const primaryPinyin = compact(record.pinyin);
  const primaryMeaning = compact(record.meaning || record.keyword || record.explanation);
  const grammarKeyword = record.kind === 'grammar' ? compact(record.keyword) : '';

  for (const term of terms) {
    const normalizedTerm = normalizeChineseQuery(term);
    const compactTerm = compact(term);
    if (!compactTerm) continue;

    if ((primaryHanzi && compactTerm === primaryHanzi) || (grammarKeyword && compactTerm === grammarKeyword)) {
      best = Math.max(best, 1200);
      exact = true;
    } else if (primaryPinyin && compactTerm === primaryPinyin) {
      best = Math.max(best, 1150);
      exact = true;
    } else if (primaryMeaning && compactTerm === primaryMeaning) {
      best = Math.max(best, 1100);
      exact = true;
    }

    for (let index = 0; index < record._search.compactFields.length; index += 1) {
      const field = record._search.compactFields[index];
      if (!field) continue;
      if (field === compactTerm) best = Math.max(best, 1000 - index);
      else if (field.startsWith(compactTerm)) best = Math.max(best, 780 - index);
      else if (field.includes(compactTerm)) best = Math.max(best, 600 - index);
      else if (compactTerm.length >= 3) {
        const similarity = diceSimilarity(compactTerm, field.slice(0, Math.max(compactTerm.length + 4, compactTerm.length)));
        if (similarity >= 0.56) best = Math.max(best, Math.round(similarity * 420));
      }
    }
  }
  if (record.kind === 'vocabulary') best += 3;
  if (record.kind === 'idiom') best += 2;
  return { score: best, exact };
}

export async function searchLocalKnowledge(query, options = {}) {
  const records = Array.isArray(options.records) ? options.records : await loadLocalKnowledge();
  const limit = Math.max(1, Math.min(Number(options.limit) || MAX_RESULTS, MAX_RESULTS));
  const terms = extractSearchTerms(query);
  if (!terms.length) return [];

  return records
    .map((record) => ({ record, ...scoreRecord(record, terms) }))
    .filter((item) => item.score >= 220)
    .sort((left, right) => right.score - left.score || left.record.id.localeCompare(right.record.id, 'vi'))
    .slice(0, limit)
    .map(({ record, score, exact }) => ({ ...record, score, exact, _search: undefined }));
}

function addLine(lines, label, value) {
  const text = clean(value, 1000);
  if (text) lines.push(`${label}: ${text}`);
}

export function formatLocalKnowledgeResult(results, options = {}) {
  const rows = Array.isArray(results) ? results : [];
  const limit = Math.max(1, Math.min(Number(options.limit) || 1, 3));
  return rows.slice(0, limit).map((item) => {
    const lines = [item.hanzi || item.title || 'Kết quả Tàng Thư'];
    addLine(lines, 'Pinyin', item.pinyin);
    addLine(lines, 'Nghĩa', item.meaning);
    addLine(lines, 'HSK', item.hsk);
    addLine(lines, 'Từ loại', item.partOfSpeech);
    addLine(lines, 'Cấu trúc', item.structure);
    addLine(lines, 'Giải thích', item.explanation);
    addLine(lines, 'Cách dùng', item.usage);
    addLine(lines, 'Chủ đề', item.category);
    addLine(lines, 'Ví dụ', item.example?.zh);
    addLine(lines, 'Pinyin ví dụ', item.example?.pinyin);
    addLine(lines, 'Dịch', item.example?.vi);
    return lines.join('\n');
  }).join('\n\n—\n\n');
}

export function toAiContext(results, limit = MAX_RESULTS) {
  return (Array.isArray(results) ? results : []).slice(0, Math.min(limit, MAX_RESULTS)).map((item) => ({
    type: item.kind,
    title: clean(item.title, 180),
    hanzi: clean(item.hanzi, 80),
    pinyin: clean(item.pinyin, 140),
    meaning: clean(item.meaning, 320),
    hsk: clean(item.hsk, 60),
    partOfSpeech: clean(item.partOfSpeech, 100),
    structure: clean(item.structure, 360),
    explanation: clean(item.explanation, 600),
    usage: clean(item.usage, 360),
    example: item.example ? {
      zh: clean(item.example.zh, 180),
      pinyin: clean(item.example.pinyin, 220),
      vi: clean(item.example.vi, 260)
    } : null
  }));
}

export function requiresAiAnswer(query) {
  const normalized = normalizeChineseQuery(query);
  if (!normalized) return false;
  return AI_INTENT_PATTERN.test(normalized)
    || String(query).length > 64
    || /[。！？!?]/u.test(String(query))
    || normalized.split(' ').length > 3;
}

export function isDirectLookup(query, results) {
  if (requiresAiAnswer(query)) return false;
  const first = Array.isArray(results) ? results[0] : null;
  if (!first?.exact || first.score < 1000) return false;
  const normalized = normalizeChineseQuery(query);
  const lookupText = normalizeChineseQuery(normalized.replace(LOOKUP_PREFIX_PATTERN, ''));
  const requested = compact(lookupText || normalized);
  if (!requested) return false;
  return [first.hanzi, first.title, first.pinyin, first.meaning, first.keyword]
    .filter(Boolean)
    .some((value) => compact(value) === requested);
}

export function clearKnowledgeCacheForTests() {
  loadedRecords = null;
  loadingPromise = null;
}

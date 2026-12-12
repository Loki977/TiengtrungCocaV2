import { getLessonConfig } from "./lesson-config.js?v=201-writing";

const dataCache = new Map();
const lessonCache = new Map();
let writingAnnotationsPromise = null;

// Replace repeated HSK 1 examples in place. The card positions are saved per account.
const starterExamples = new Map([
  ["二", ["今天是星期二。", "Jīntiān shì xīngqī'èr.", "Hôm nay là thứ Ba.", "今天", "是", "星期二。"]],
  ["看", ["我在看书。", "Wǒ zài kàn shū.", "Tôi đang đọc sách.", "我", "在看", "书。"]],
  ["你", ["你喜欢喝茶。", "Nǐ xǐhuan hē chá.", "Bạn thích uống trà.", "你", "喜欢喝", "茶。"]],
  ["钱", ["他有五块钱。", "Tā yǒu wǔ kuài qián.", "Anh ấy có năm tệ.", "他", "有", "五块钱。"]],
  ["前面", ["前面是学校。", "Qiánmiàn shì xuéxiào.", "Phía trước là trường học.", "前面", "是", "学校。"]],
  ["水", ["她喝了一杯水。", "Tā hē le yì bēi shuǐ.", "Cô ấy đã uống một cốc nước.", "她", "喝了", "一杯水。"]]
]);

function refineStarterExample(word) {
  const row = starterExamples.get(word.chinese);
  if (!row) return word;
  const [chinese, pinyin, vietnamese, subject, predicate, object] = row;
  const components = [
    { key: "subject", label: "Chủ ngữ", text: subject },
    { key: "predicate", label: "Vị ngữ", text: predicate },
    { key: "object", label: "Tân ngữ", text: object }
  ];
  return { ...word, examples: [{ chinese, pinyin, vietnamese, components, sourceIndex: 0, audio: "" }] };
}

// Corrections are scoped to Luyện viết. They make the Vietnamese prompt natural
// and keep common equivalent meanings available for offline grading.
const WRITING_VIETNAMESE_GLOSS_CORRECTIONS = new Map([
  ["大", "to lớn, lớn, to"],
  ["汉语", "tiếng Hán, tiếng Trung"],
  ["件", "lượng từ cho áo quần và sự việc"],
  ["了", "trợ từ chỉ sự hoàn thành hoặc thay đổi"],
  ["下", "xuống, dưới"],
  ["老板", "ông chủ, bà chủ, chủ"],
  ["麻烦", "phiền phức, làm phiền"],
  ["演出", "biểu diễn, buổi biểu diễn"],
  ["怪", "lạ, kỳ lạ, trách"],
  ["棒", "cây gậy, giỏi, tốt, tuyệt"],
  ["配偶", "bạn đời, vợ, chồng"],
  ["百分之", "phần trăm"]
]);

// Keep the published Chinese and its audio together. Correct the Vietnamese
// prompt here so both exercise directions use the same wording.
const WRITING_SENTENCE_TRANSLATIONS = new Map([
  ["现在是三点。", ["Bây giờ là ba giờ.", "Bây giờ là 3 giờ.", "Hiện tại là ba giờ."]],
  ["我有一个钱包。", ["Tôi có một chiếc ví.", "Tôi có một cái ví.", "Tôi có một cái ví tiền."]],
  ["这个苹果很甜。", ["Quả táo này rất ngọt.", "Trái táo này rất ngọt."]],
  ["我的工作很忙。", ["Tôi rất bận với công việc.", "Công việc của tôi rất bận."]],
  ["我在学汉语。", ["Tôi đang học tiếng Trung.", "Tôi đang học tiếng Hán.", "Tôi đang học tiếng Hoa."]],
  ["我喜欢下象棋。", ["Tôi thích chơi cờ tướng.", "Tôi thích đánh cờ tướng."]],
  ["我被大家称为“老李”。", ["Mọi người gọi tôi là Lão Lý.", "Tôi được mọi người gọi là Lão Lý."]],
  ["他的演讲发挥了最好的水平。", ["Trong bài phát biểu, anh ấy đã thể hiện tốt nhất khả năng của mình."]],
  ["他的对象是一个演员。", ["Người yêu của anh ấy là một diễn viên."]],
  ["早上地铁上非常拥挤。", ["Buổi sáng trên tàu điện ngầm rất đông đúc.", "Buổi sáng tàu điện ngầm rất chật chội."]],
  ["这道菜是我们家常的做法。", ["Đây là cách nhà chúng tôi thường nấu món này."]],
  ["他们进行了一场口头辩论。", ["Họ đã có một cuộc tranh luận trực tiếp bằng lời."]],
  ["这个问题本身很复杂。", ["Bản thân vấn đề này đã rất phức tạp.", "Bản thân vấn đề này rất phức tạp."]],
  ["我的压力很大。", ["Tôi chịu rất nhiều áp lực.", "Tôi rất căng thẳng.", "Áp lực của tôi rất lớn."]],
  ["提高效率是我们的目标。", ["Nâng cao hiệu quả là mục tiêu của chúng tôi.", "Mục tiêu của chúng tôi là nâng cao hiệu quả."]],
]);

export function areWritingSentenceTranslationsEquivalent(value, item) {
  const alternatives = WRITING_SENTENCE_TRANSLATIONS.get(item.chinese.trim()) || [];
  return [item.vietnamese, ...alternatives].some(answer => areAnswersExactlyEquivalent(value, answer, "vi"));
}

const WRITING_CHINESE_VARIANTS = new Map([
  ["我坐出租车。", [["我打车。", "wǒ dǎchē"], ["我坐计程车。", "wǒ zuò jìchéngchē"]]],
  ["我在学汉语。", [["我在学中文。", "wǒ zài xué Zhōngwén"], ["我正在学汉语。", "wǒ zhèngzài xué Hànyǔ"], ["我正在学中文。", "wǒ zhèngzài xué Zhōngwén"]]],
  ["现在是三点。", [["现在三点。", "xiànzài sān diǎn"]]],
  ["明天见。", [["明天再见。", "míngtiān zàijiàn"]]],
  ["我喜欢下象棋。", [["我喜欢下中国象棋。", "wǒ xǐhuan xià Zhōngguó xiàngqí"]]],
]);

export function areWritingChineseSentencesEquivalent(value, item, language) {
  const index = language === "zh" ? 0 : 1;
  const variants = WRITING_CHINESE_VARIANTS.get(item.chinese.trim()) || [];
  const target = language === "zh" ? item.chinese : item.pinyin;
  return areAnswersExactlyEquivalent(value, target, language)
    || variants.some(variant => areAnswersExactlyEquivalent(value, variant[index], language));
}

export function getWritingAnswerSegments(expected, input, language, reveal = false) {
  const normalize = language === "pinyin" ? normalizePinyin
    : language === "zh" ? normalizeAnswer : normalizeVietnameseStrict;
  const parts = language === "zh"
    ? typeof Intl.Segmenter === "function"
      ? [...new Intl.Segmenter("zh", { granularity: "word" }).segment(expected)].map(({segment}) => segment)
      : Array.from(expected)
    : expected.trim().split(/\s+/u);
  const tokens = parts.map(normalize).filter(Boolean);
  const actual = normalize(input);
  const words = language === "vi" ? actual.split(/\s+/u) : null;
  let offset = 0;
  return tokens.map((token, index) => {
    const fragment = words ? words[index] : actual.slice(offset, offset + token.length);
    offset += token.length;
    if (!fragment) return "pending";
    if (!reveal) return "typing";
    if (fragment === token) return "correct";
    return token.startsWith(fragment) ? "typing" : "wrong";
  });
}

export function loadWritingAnnotations() {
  if (!writingAnnotationsPromise) {
    writingAnnotationsPromise = fetch("assets/data/writing/annotations.json")
      .then((response) => {
        if (!response.ok) throw new Error("Khong tai duoc chu giai Luyen viet");
        return response.json();
      });
  }
  return writingAnnotationsPromise;
}

export function annotateWritingLesson(lesson, annotations = {}) {
  const wordTypes = annotations?.wordTypes || {};
  const sentenceComponents = annotations?.sentences || {};
  return {
    ...lesson,
    vocabularies: (lesson?.vocabularies || []).map((item) => ({
      ...item,
      wordTypes: Array.isArray(item.wordTypes) && item.wordTypes.length
        ? item.wordTypes
        : wordTypes[item.chinese] || []
    })),
    sentences: (lesson?.sentences || []).map((item) => ({
      ...item,
      components: Array.isArray(item.components) && item.components.length
        ? item.components
        : sentenceComponents[item.chinese] || []
    }))
  };
}

export async function loadHSKData(level) {
  const key = normalizeLevel(level);

  if (dataCache.has(key)) {
    return dataCache.get(key);
  }

  const dataPath = ["hsk2", "hsk3", "hsk4", "hsk5", "hsk6"].includes(key)
    ? `assets/data/writing/${key}.json`
    : `assets/data/${key}.json`;
  const response = await fetch(dataPath);

  if (!response.ok) {
    throw new Error(`Không tải được dữ liệu ${key}.json`);
  }

  const rawItems = await response.json();
  const words = rawItems.map(normalizeVocabulary).filter((item) => item.chinese || item.pinyin || item.vietnamese);
  const normalized = key === "hsk1" ? words.map(refineStarterExample) : words;

  dataCache.set(key, normalized);
  return normalized;
}

export async function generateLessons(level, lessonConfig = getLessonConfig(level)) {
  const key = normalizeLevel(level);

  if (!lessonConfig) {
    throw new Error(`Chưa có cấu hình bài học cho ${key}`);
  }

  const cacheKey = `${key}:${JSON.stringify(lessonConfig.lessons.map((item) => [item.lessonId, item.vocabularyCount, item.sentenceCount]))}`;

  if (lessonCache.has(cacheKey)) {
    return lessonCache.get(cacheKey);
  }

  const vocabularies = await loadHSKData(key);
  const configs = buildConcreteLessonConfig(key, lessonConfig, vocabularies.length);
  const hasExplicitLessons = vocabularies.some((item) => {
    const explicitLesson = item.lessonId ?? item.lesson;
    return explicitLesson !== null
      && explicitLesson !== undefined
      && explicitLesson !== ""
      && Number.isFinite(Number(explicitLesson));
  });
  let cursor = 0;

  const lessons = configs.map((config) => {
    const requestedCount = config.vocabularyCount;
    const vocabSlice = hasExplicitLessons
      ? vocabularies.filter((item) => Number(item.lessonId ?? item.lesson) === Number(config.lessonId))
      : vocabularies.slice(cursor, cursor + requestedCount);

    if (!hasExplicitLessons) {
      cursor += requestedCount;
    }

    if (vocabSlice.length < requestedCount) {
      console.warn(
        `[lesson-engine] ${key} bài ${config.lessonId} thiếu ${requestedCount - vocabSlice.length} từ vựng. ` +
        `Yêu cầu ${requestedCount}, còn ${vocabSlice.length}.`
      );
    }

    const sentences = pickSentences(
      collectSentences(vocabSlice, {
        primaryExamplesOnly: ["hsk2", "hsk3", "hsk4", "hsk5", "hsk6"].includes(key)
      }),
      config.sentenceCount,
      `${key}-${config.lessonId}`
    );

    return {
      lessonId: config.lessonId,
      title: config.title,
      vocabularyCount: vocabSlice.length,
      sentenceCount: sentences.length,
      vocabularies: vocabSlice,
      sentences
    };
  });

  if (!hasExplicitLessons && cursor < vocabularies.length) {
    console.warn(`[lesson-engine] ${key} còn ${vocabularies.length - cursor} từ vựng chưa được phân vào bài học.`);
  }

  lessonCache.set(cacheKey, lessons);
  return lessons;
}

export async function getLessonContent(level, lessonId) {
  const key = normalizeLevel(level);
  const lessons = await generateLessons(key, getLessonConfig(key));
  const id = Number(lessonId || 1);
  const lesson = lessons.find((item) => item.lessonId === id);

  if (!lesson) {
    throw new Error(`Không tìm thấy ${key} bài ${id}`);
  }

  return lesson;
}

export function normalizePinyin(value) {
  return String(value || "")
    .normalize("NFKC")
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[üÜ]/g, "u")
    .replace(/v/g, "u")
    .replace(/[1-5]/g, "")
    .replace(/[’'·]/g, "")
    .replace(/[^a-z\s]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

export function normalizeAnswer(value) {
  return String(value || "").normalize("NFKC")
    .replace(/[，。！？；：、,.!?;:()[\]{}"“”‘’]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase()
    .trim();
}

export function areAnswersEquivalent(value, expected, language = "vi") {
  const mode = String(language || "vi").toLowerCase();

  if (mode === "pinyin") {
    return isCloseSequence(normalizePinyin(value), normalizePinyin(expected));
  }

  if (mode === "zh" || mode === "chinese") {
    return isCloseSequence(normalizeAnswer(value), normalizeAnswer(expected));
  }

  const actualText = normalizeVietnameseForComparison(value);
  const expectedText = normalizeVietnameseForComparison(expected);

  if (!actualText || !expectedText) {
    return false;
  }

  if (actualText === expectedText) {
    return true;
  }

  const actualTokens = getMeaningTokens(actualText);
  const expectedTokens = getMeaningTokens(expectedText);

  if (!actualTokens.length || !expectedTokens.length || hasConflictingNegation(actualTokens, expectedTokens)) {
    return false;
  }

  const actualSet = new Set(actualTokens);
  const expectedSet = new Set(expectedTokens);
  const overlap = [...expectedSet].filter((token) => actualSet.has(token)).length;
  const expectedCoverage = overlap / expectedSet.size;
  const actualCoverage = overlap / actualSet.size;
  const requiredCoverage = expectedSet.size <= 2 ? 1 : expectedSet.size <= 4 ? 0.75 : 0.65;

  return expectedCoverage >= requiredCoverage && actualCoverage >= 0.6;
}

export function areVocabularyVietnameseAnswersEquivalent(value, expected) {
  const source = String(expected || "").trim();
  if (!source) {
    return false;
  }

  const withoutNotes = source.replace(/\s*\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const candidates = new Set([source, withoutNotes]);

  // Top-level glosses are alternatives, not a requirement to repeat every
  // meaning. Punctuation inside usage notes remains part of that note.
  splitVocabularyVietnameseGlosses(source).forEach((part) => {
    candidates.add(part);
    candidates.add(part.replace(/\s*\([^)]*\)/g, " ").replace(/\s+/g, " ").trim());
  });

  return [...candidates]
    .filter(Boolean)
    .some((candidate) => areAnswersEquivalent(value, candidate, "vi"));
}

export function formatVocabularyVietnamesePrompt(value) {
  const glosses = splitVocabularyVietnameseGlosses(value);
  return glosses.length > 1 ? glosses.join(" / ") : String(value || "").trim();
}

export function areAnswersExactlyEquivalent(value, expected, language = "vi") {
  const mode = String(language || "vi").toLowerCase();
  if (mode === "pinyin") {
    const actual = normalizePinyin(value);
    const target = normalizePinyin(expected);
    return Boolean(actual && target && actual === target);
  }
  if (mode === "zh" || mode === "chinese") {
    const actual = normalizeAnswer(value);
    const target = normalizeAnswer(expected);
    return Boolean(actual && target && actual === target);
  }
  const actual = normalizeVietnameseStrict(value);
  const target = normalizeVietnameseStrict(expected);
  return Boolean(actual && target && actual === target);
}

export function matchesWritingWord(value, word, language) {
  const target = language === "zh" ? word.chinese : word.pinyin;
  if (areAnswersExactlyEquivalent(value, target, language)) return true;
  if (word.chinese !== "哪里 (哪儿)") return false;
  return (language === "zh" ? ["哪里", "哪儿"] : ["nǎlǐ", "nǎr"])
    .some(form => areAnswersExactlyEquivalent(value, form, language));
}

export function normalizeWritingLessonContent(content = {}, fallback = {}) {
  const source = content && typeof content === "object" ? content : {};
  const vocabularies = Array.isArray(source.vocabularies)
    ? source.vocabularies.map(normalizeVocabulary).filter((item) => item.chinese && item.pinyin && item.vietnamese)
    : fallback.vocabularies || [];
  const sentences = Array.isArray(source.sentences)
    ? source.sentences.map((item, index) => ({
        chinese: String(item?.chinese || item?.hanzi || "").trim(),
        pinyin: String(item?.pinyin || "").trim(),
        vietnamese: capitalizeVietnameseLines(WRITING_SENTENCE_TRANSLATIONS.get(String(item?.chinese || item?.hanzi || "").trim())?.[0]
          || item?.vietnamese || item?.translation || item?.meaning || ""),
        answerTokens: Array.isArray(item?.answerTokens) ? item.answerTokens : null,
        components: Array.isArray(item?.components) ? item.components : null,
        audio: String(item?.audio || "").trim(),
        vocabulary: { lessonId: Number(source.lessonId || fallback.lessonId || 1), chinese: String(item?.keyword || item?.vocabulary?.chinese || "").trim() },
        sourceIndex: index
      })).filter((item) => item.chinese && item.pinyin && item.vietnamese)
    : fallback.sentences || [];
  return {
    ...fallback,
    ...source,
    lessonId: Number(source.lessonId || fallback.lessonId || 1),
    title: String(source.title || fallback.title || "Bài luyện viết").trim(),
    vocabularies,
    sentences,
    vocabularyCount: vocabularies.length,
    sentenceCount: sentences.length
  };
}

function normalizeLevel(level) {
  return String(level || "hsk1").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeVocabulary(item) {
  const chinese = item.hanzi || item.chinese || item.word || "";
  const examples = Array.isArray(item.examples)
    ? item.examples.map((example, sourceIndex) => ({
      chinese: example.hanzi || example.chinese || "",
      pinyin: example.pinyin || "",
      vietnamese: capitalizeVietnameseLines(WRITING_SENTENCE_TRANSLATIONS.get(String(example.hanzi || example.chinese || "").trim())?.[0]
        || example.vietnamese || example.translation || example.meaning_vi || example.meaning || ""),
      audio: String(example.audio || example.audioPath || "").trim(),
      answerTokens: Array.isArray(example.answerTokens) ? example.answerTokens : null,
      components: Array.isArray(example.components) ? example.components : null,
      sourceIndex
    })).filter((example) => example.chinese || example.pinyin || example.vietnamese)
    : [];

  return {
    id: item.id,
    level: item.hsk ? `hsk${item.hsk}` : "",
    chinese,
    pinyin: item.pinyin || "",
    vietnamese: capitalizeVietnameseLines(
      WRITING_VIETNAMESE_GLOSS_CORRECTIONS.get(chinese)
        || item.meaning_vi
        || item.meaning
        || item.vietnamese
        || item.translation
        || ""
    ),
    audio: String(item.audio || item.audioPath || "").trim(),
    lesson: item.lesson,
    lessonId: item.lessonId || item.lesson,
    examples,
    wordTypes: Array.isArray(item.wordTypes) ? item.wordTypes : null
  };
}

function splitVocabularyVietnameseGlosses(value) {
  const source = String(value || "").trim();
  if (!source) return [];

  const parts = [];
  let current = "";
  let parenthesisDepth = 0;

  for (const character of source) {
    if (character === "(") parenthesisDepth += 1;
    if (character === ")") parenthesisDepth = Math.max(0, parenthesisDepth - 1);

    if (parenthesisDepth === 0 && /[,;/]/u.test(character)) {
      if (current.trim()) parts.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }

  if (current.trim()) parts.push(current.trim());
  return parts;
}

function capitalizeVietnameseLines(value) {
  return String(value || "").replace(
    /(^|[\r\n]+)([^\p{L}\r\n]*)(\p{L})/gu,
    (_, lineBreak, prefix, letter) => `${lineBreak}${prefix}${letter.toLocaleUpperCase("vi-VN")}`
  );
}

function buildConcreteLessonConfig(level, config, totalVocabulary) {
  if (!config.splitEvenly) {
    return config.lessons;
  }

  const lessonCount = config.lessons.length;
  const baseCount = Math.floor(totalVocabulary / lessonCount);
  const remainder = totalVocabulary % lessonCount;

  return config.lessons.map((lesson, index) => ({
    ...lesson,
    vocabularyCount: baseCount + (index < remainder ? 1 : 0)
  }));
}

function collectSentences(vocabularies, { primaryExamplesOnly = false } = {}) {
  const seen = new Set();

  return vocabularies.flatMap((item) => {
    const examples = primaryExamplesOnly
      ? item.examples.filter((example) => example.sourceIndex === 0)
      : item.examples;

    return examples.map((example) => ({
      vocabulary: item,
      chinese: example.chinese,
      pinyin: example.pinyin,
      vietnamese: example.vietnamese,
      audio: example.audio,
      answerTokens: example.answerTokens,
      components: example.components
    }));
  }).filter((item) => {
    if (!item.chinese && !item.pinyin && !item.vietnamese) {
      return false;
    }

    const key = normalizeSentenceKey(item);

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function pickSentences(pool, count, seedText) {
  if (!count || !pool.length) {
    return [];
  }

  if (pool.length < count) {
    console.warn(`[lesson-engine] Thiếu câu mẫu cho ${seedText}. Yêu cầu ${count}, có ${pool.length}.`);
  }

  return seededShuffle(pool, seedText).slice(0, Math.min(count, pool.length));
}

function normalizeSentenceKey(item) {
  return [item.chinese, item.pinyin, item.vietnamese]
    .map((value) => String(value || "").replace(/\s+/g, "").toLowerCase().trim())
    .join("|");
}

function seededShuffle(items, seedText) {
  const result = [...items];
  const random = mulberry32(hashString(seedText));

  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }

  return result;
}

function hashString(value) {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

function mulberry32(seed) {
  return function random() {
    let value = seed += 0x6D2B79F5;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

const VIETNAMESE_FILLER_WORDS = new Set([
  "anh", "ay", "ban", "cac", "cai", "chi", "chiec", "cho", "chung", "co",
  "con", "cua", "do", "em", "la", "ma", "minh", "mot", "nay", "nguoi",
  "nhung", "o", "ta", "thi", "toi"
]);

const NEGATION_TOKENS = new Set(["chang", "chua", "dung", "khong"]);

function normalizeVietnameseForComparison(value) {
  return String(value || "")
    .normalize("NFKC")
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeVietnameseStrict(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("vi-VN")
    .replace(/[，。！？；：、,.!?;:()[\]{}"“”‘’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getMeaningTokens(value) {
  const tokens = String(value || "").split(/\s+/).filter(Boolean);
  const meaningful = tokens.filter((token) => !VIETNAMESE_FILLER_WORDS.has(token));
  return meaningful.length ? meaningful : tokens;
}

function hasConflictingNegation(actualTokens, expectedTokens) {
  const actualNegation = actualTokens.some((token) => NEGATION_TOKENS.has(token));
  const expectedNegation = expectedTokens.some((token) => NEGATION_TOKENS.has(token));
  return actualNegation !== expectedNegation;
}

function isCloseSequence(actual, expected) {
  if (!actual || !expected) {
    return false;
  }

  if (actual === expected) {
    return true;
  }

  const longestLength = Math.max(actual.length, expected.length);

  if (longestLength < 4) {
    return false;
  }

  const distance = levenshteinDistance(actual, expected);
  const similarity = 1 - distance / longestLength;
  const allowedSingleSlip = longestLength >= 6 && distance === 1;
  return allowedSingleSlip || (longestLength >= 10 && similarity >= 0.88);
}

function levenshteinDistance(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];

    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + substitutionCost
      );
    }

    previous.splice(0, previous.length, ...current);
  }

  return previous[right.length];
}

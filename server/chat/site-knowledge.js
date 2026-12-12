const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const VIP_PLANS = Object.freeze([
  { label: '1 tháng', amount: 69_000 },
  { label: '6 tháng', amount: 299_000 },
  { label: '1 năm', amount: 389_000 },
  { label: 'Vĩnh viễn', amount: 459_000 }
]);
const COURSE_LESSONS = Object.freeze({ HSK1: 15, HSK2: 15, HSK3: 20, HSK4: 20, HSK5: 36, HSK6: 40 });
const SITE_ROUTES = Object.freeze([
  { title: 'Trang chủ', url: '/', keywords: 'trang chủ giới thiệu tính năng tiến độ' },
  { title: 'Khóa học', url: '/hsk.html', keywords: 'khóa học giáo trình coca giáo trình chuẩn hsk bài học' },
  { title: 'Tự Học HSK 6 tập 2', url: '/tu-hoc.html', keywords: 'tự học từ mới từ mở rộng bài khóa ngữ pháp bài tập đặt câu' },
  { title: 'Luyện viết', url: '/hsk-writing.html', keywords: 'luyện viết đặt câu từ vựng đáp án' },
  { title: 'Flashcard', url: '/flashcard.html', keywords: 'flashcard thẻ ghi nhớ ôn từ' },
  { title: 'Tàng Thư Các', url: '/vocabulary.html', keywords: 'từ điển từ vựng ngữ pháp thành ngữ bộ thủ chữ hán' },
  { title: 'Thi thử HSK', url: '/ThiThu.html', keywords: 'thi thử đề thi hsk kiểm tra' },
  { title: 'Thử thách dịch', url: '/challenge.html', keywords: 'thử thách dịch câu việt trung trung việt' },
  { title: 'Hồ sơ', url: '/profile.html', keywords: 'hồ sơ tài khoản tiến độ vip cấp độ hsk' }
]);

let factsCache = null;
let siteDocumentsCache = null;

function readJson(relativePath, fallback = []) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalized(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasAny(value, patterns) {
  return patterns.some((pattern) => value.includes(pattern));
}

function money(amount) {
  return new Intl.NumberFormat('vi-VN').format(amount) + 'đ';
}

function countBy(items, key) {
  return items.reduce((result, item) => {
    const value = String(item?.[key] || '').trim();
    if (value) result[value] = (result[value] || 0) + 1;
    return result;
  }, {});
}

function collectFacts() {
  if (factsCache) return factsCache;

  const baseDictionary = list(readJson('assets/data/all.json'));
  const standardCharacters = list(readJson('assets/data/tang-thu-cac/standard-hanzi-8105-additions.json'));
  const uniqueEntries = new Set([...baseDictionary, ...standardCharacters]
    .map((item) => String(item?.hanzi || '').trim())
    .filter(Boolean));
  const standardManifest = readJson('assets/data/tang-thu-cac/standard-hanzi-8105-manifest.json', {});
  const standardCourseManifest = readJson('assets/courses/hsk-standard/source-manifest.json', {});
  const courseCatalog = readJson('assets/data/course-catalog.json', {});
  const grammar = readJson('assets/data/tang-thu-cac/grammar.json', {});
  const idioms = readJson('assets/data/tang-thu-cac/idioms.json', {});
  const radicals = readJson('assets/data/tang-thu-cac/radicals.json', {});
  const mockExams = list(readJson('assets/data/mock-tests/exams/index.json')).filter((item) => item?.active !== false);
  const translationChallenge = readJson('assets/data/translation-challenge/manifest.json', {});

  const hskLessons = {};
  const hskLessonIndexes = {};
  Object.entries(COURSE_LESSONS).forEach(([level, fallback]) => {
    const key = level.toLowerCase();
    const count = number(standardCourseManifest?.levels?.[key]?.published, fallback);
    hskLessons[level] = count > 0 ? count : fallback;
    hskLessonIndexes[level] = list(readJson(`assets/courses/hsk-standard/${key}/index.json`));
  });

  const writingByLevel = {};
  for (let level = 1; level <= 6; level += 1) {
    writingByLevel[`HSK${level}`] = list(readJson(`assets/data/writing/hsk${level}.json`)).length;
  }

  const mockExamByLevel = mockExams.reduce((result, exam) => {
    const key = String(exam?.level || `HSK ${exam?.levelNumber || ''}`).replace(/\s+/g, '').toUpperCase();
    if (key) result[key] = (result[key] || 0) + 1;
    return result;
  }, {});

  factsCache = Object.freeze({
    baseVocabularyCount: baseDictionary.length || 5_002,
    dictionaryEntryCount: uniqueEntries.size || 12_430,
    standardCharacterCount: number(standardManifest?.official_character_count, 8_105),
    grammarCount: number(grammar?.meta?.count, list(grammar?.items).length),
    idiomCount: number(idioms?.meta?.count, list(idioms?.items).length),
    radicalCount: number(radicals?.meta?.count, list(radicals?.items).length || 214),
    commonRadicalCount: number(radicals?.meta?.commonCount, 60),
    courseCatalog: list(courseCatalog?.courses),
    courseCount: list(courseCatalog?.courses).length || 2,
    courseName: String(standardCourseManifest?.courseName || 'Giáo trình chuẩn HSK'),
    hskLessons: Object.freeze(hskLessons),
    hskLessonIndexes: Object.freeze(hskLessonIndexes),
    hskLessonTotal: Object.values(hskLessons).reduce((sum, count) => sum + count, 0),
    hskVocabularyTotal: Object.values(hskLessonIndexes).flat().reduce((sum, lesson) => sum + number(lesson?.vocabularyCount), 0),
    writingByLevel: Object.freeze(writingByLevel),
    writingItemCount: Object.values(writingByLevel).reduce((sum, count) => sum + count, 0),
    mockExams: Object.freeze(mockExams),
    mockExamCount: mockExams.length,
    mockExamByLevel: Object.freeze(mockExamByLevel),
    freeMockExamCount: mockExams.filter((item) => item?.accessType === 'free').length,
    vipMockExamCount: mockExams.filter((item) => item?.accessType === 'vip').length,
    translationChallengeTotal: number(translationChallenge?.total, 180),
    translationChallengeByLevel: Object.freeze(translationChallenge?.levels || {}),
    siteRoutes: SITE_ROUTES
  });
  return factsCache;
}

function createDocument(id, type, title, content, keywords, url = '') {
  const document = { id, type, title, content, keywords, url };
  return Object.freeze({ ...document, searchText: normalized([title, content, keywords].join(' ')) });
}

function buildSiteKnowledge() {
  if (siteDocumentsCache) return siteDocumentsCache;
  const facts = collectFacts();
  const lessonSummary = Object.entries(facts.hskLessons).map(([level, count]) => `${level}: ${count} bài`).join(', ');
  const examSummary = Object.entries(facts.mockExamByLevel).map(([level, count]) => `${level}: ${count} đề`).join(', ');
  const writingSummary = Object.entries(facts.writingByLevel).filter(([, count]) => count > 0).map(([level, count]) => `${level}: ${count} mục`).join(', ');
  const prices = VIP_PLANS.map((plan) => `${plan.label}: ${money(plan.amount)}`).join('; ');

  const documents = [
    createDocument('self-study', 'feature', 'Tự Học HSK 6 tập 2',
      'Tự Học có bài 21–40 của HSK 6 Sách giáo khoa 2. Bạn có thể nghe bài khóa, tra từ mới, làm bài tập, ôn sổ từ và đặt câu.',
      'tự học 自学 hsk6 tập 2 sách giáo khoa 2', '/tu-hoc.html'),
    createDocument('site-overview', 'website', 'Tiếng Trung Cam & Coca',
      'Website học tiếng Trung gồm Giáo trình Coca, Giáo trình chuẩn HSK1–HSK6, Tàng Thư Các, Flashcard, Luyện viết, Thi thử HSK, Thử thách dịch, audio phát âm, theo dõi tiến độ và Cam thư ký.',
      'website trang web tính năng học gì giới thiệu cam coca'),
    createDocument('site-navigation', 'website', 'Các khu vực chính',
      SITE_ROUTES.map((item) => `${item.title}: ${item.url}`).join('; '),
      SITE_ROUTES.map((item) => item.keywords).join(' ')),
    createDocument('vip', 'account', 'Gói VIP',
      `Các gói hiện có: ${prices}. VIP mở nội dung được đánh dấu VIP và tài khoản VIP đã xác thực được hỏi Cam thư ký không giới hạn lượt theo ngày.`,
      'vip giá nâng cấp quyền lợi thanh toán gói tháng năm vĩnh viễn', '/profile.html'),
    createDocument('chatbot', 'feature', 'Cam thư ký',
      'Cam thư ký tra dữ liệu có sẵn trong toàn website trước, gồm khóa học, bài học, từ điển, ngữ pháp, thành ngữ, bộ thủ, luyện viết, thi thử và chức năng tài khoản. Khi cần giải thích hoặc diễn đạt thêm, trợ lý dùng AI và giữ câu trả lời ngắn gọn.',
      'chatbot cam thư ký trợ lý coca ai hỏi đáp dữ liệu website'),
    createDocument('chat-quota', 'account', 'Lượt hỏi Cam thư ký',
      'Người dùng thường có tối đa 20 lượt AI mỗi ngày. Tra cứu dữ liệu website và dữ liệu nội bộ không trừ lượt. Tài khoản VIP đã xác thực không giới hạn lượt AI theo ngày; giới hạn kỹ thuật của nhà cung cấp vẫn có thể áp dụng.',
      'bao nhiêu lượt giới hạn ai chatbot vip'),
    createDocument('library', 'library', 'Tàng Thư Các',
      `Tàng Thư Các có ${facts.baseVocabularyCount.toLocaleString('vi-VN')} mục từ/cụm từ gốc, ${facts.dictionaryEntryCount.toLocaleString('vi-VN')} mục tra cứu sau bổ sung, ${facts.standardCharacterCount.toLocaleString('vi-VN')} chữ Hán chuẩn, ${facts.grammarCount.toLocaleString('vi-VN')} điểm ngữ pháp, ${facts.idiomCount.toLocaleString('vi-VN')} thành ngữ và ${facts.radicalCount} bộ thủ Khang Hy.`,
      'tàng thư từ điển từ vựng chữ hán ngữ pháp thành ngữ bộ thủ', '/vocabulary.html'),
    createDocument('courses', 'course', 'Các giáo trình',
      `Website có ${facts.courseCount} bộ giáo trình: ${facts.courseCatalog.map((course) => `${course.courseName} — ${course.description}`).join('; ')}.`,
      'khóa học giáo trình coca giáo trình chuẩn hsk', '/hsk.html'),
    createDocument('hsk-standard', 'course', facts.courseName,
      `${facts.courseName} có HSK1–HSK6, tổng ${facts.hskLessonTotal} bài (${lessonSummary}). Các bài có từ vựng, bài khóa, ngữ pháp, bài tập và audio theo dữ liệu từng bài.`,
      'giáo trình chuẩn hsk bài học lộ trình khóa học', '/hsk.html?course=hsk-standard'),
    createDocument('writing', 'feature', 'Luyện viết',
      `Khu vực Luyện viết dùng dữ liệu theo cấp HSK để luyện từ, đặt câu và kiểm tra đáp án. Dữ liệu hiện có ${facts.writingItemCount.toLocaleString('vi-VN')} mục (${writingSummary || 'được chia theo cấp HSK'}).`,
      'luyện viết viết chữ đặt câu đáp án từ đơn', '/hsk-writing.html'),
    createDocument('flashcard', 'feature', 'Flashcard',
      'Flashcard giúp ôn từ vựng theo cấp HSK bằng thẻ ghi nhớ; người học có thể dùng dữ liệu từ vựng sẵn có trên website để ôn nhanh.',
      'flashcard thẻ ghi nhớ ôn từ từ vựng', '/flashcard.html'),
    createDocument('mock-exams', 'feature', 'Thi thử HSK',
      `Website có ${facts.mockExamCount} đề thi thử đang hoạt động (${examSummary}); trong đó ${facts.freeMockExamCount} đề miễn phí và ${facts.vipMockExamCount} đề VIP. Mỗi đề có thời lượng, số câu và quyền truy cập ghi trực tiếp trong dữ liệu đề.`,
      'thi thử đề thi hsk số đề miễn phí vip kiểm tra', '/ThiThu.html'),
    createDocument('translation-challenge', 'feature', 'Thử thách dịch',
      `Thử thách dịch có ${facts.translationChallengeTotal} câu, chia đều HSK1–HSK6; mỗi cấp ${number(facts.translationChallengeByLevel?.hsk1, 30)} câu.`,
      'thử thách dịch câu hsk việt trung trung việt', '/challenge.html'),
    createDocument('audio', 'feature', 'Audio và phát âm',
      'Website có audio tiếng Trung cho từ vựng, câu ví dụ, bài khóa và một số bài luyện tập. Giáo trình chuẩn HSK dùng giọng tiếng Trung tự nhiên đã cấu hình trong dữ liệu khóa học.',
      'audio phát âm tts nghe giọng đọc xiaozhi natural'),
    createDocument('account', 'account', 'Tài khoản và tiến độ',
      'Người học có thể đăng ký hoặc đăng nhập bằng email/mật khẩu hoặc Google. Đăng nhập giúp đồng bộ tiến độ, hồ sơ học tập và xác thực quyền VIP của tài khoản.',
      'đăng nhập đăng ký google tài khoản quên mật khẩu tiến độ hồ sơ', '/profile.html'),
    createDocument('pinyin', 'feature', 'Pinyin và cách học bài khóa',
      'Bài học có thể hiển thị pinyin theo cấu hình. Ở bài khóa, nghĩa tiếng Việt được ẩn và chỉ hiện khi người học bấm vào từ; từ được chọn có thể hiển thị pinyin, nghĩa và nút nghe phát âm.',
      'pinyin thanh điệu bài khóa ẩn nghĩa bấm từ phát âm')
  ];

  facts.courseCatalog.forEach((course) => {
    documents.push(createDocument(`course-${course.courseId}`, 'course', course.courseName,
      `${course.description} Có các cấp ${list(course.levels).map((level) => `HSK${level}`).join(', ')}.`,
      `${course.series || ''} ${course.courseId || ''} giáo trình khóa học`, `/hsk.html?course=${course.courseId}`));
  });

  Object.entries(facts.hskLessonIndexes).forEach(([level, lessons]) => {
    documents.push(createDocument(`level-${level}`, 'course-level', `${facts.courseName} ${level}`,
      `${level} có ${lessons.length || facts.hskLessons[level]} bài trong lộ trình. Tổng số từ mới được ghi trong danh sách bài là ${lessons.reduce((sum, lesson) => sum + number(lesson?.vocabularyCount), 0)}.`,
      `${level} bài học từ vựng giáo trình chuẩn`, `/hsk.html?course=hsk-standard&level=${level.replace('HSK', '')}`));
    lessons.forEach((lesson) => {
      documents.push(createDocument(`lesson-${level}-${lesson.lessonId}`, 'lesson', `${level} bài ${lesson.lessonId}: ${lesson.title}`,
        `${lesson.desc || 'Nội dung bài học theo giáo trình chuẩn HSK.'} Bài có ${number(lesson.vocabularyCount)} từ mới, thời lượng dự kiến ${number(lesson.estimatedMinutes)} phút.`,
        `${level} bài ${lesson.lessonId} ${lesson.chineseTitle || ''} ${lesson.title || ''} chủ đề học gì`,
        `/lesson.html?course=hsk-standard&level=${level.replace('HSK', '')}&lesson=${lesson.lessonId}`));
    });
  });

  facts.mockExams.forEach((exam) => {
    documents.push(createDocument(`exam-${exam.id}`, 'exam', exam.title,
      `${exam.description || ''} Đề có ${number(exam.questionCount)} câu, thời gian làm bài ${number(exam.timedDurationMinutes)} phút, quyền truy cập: ${exam.accessType === 'free' ? 'miễn phí' : 'VIP'}.`,
      `${exam.level || ''} thi thử đề ${exam.id || ''}`, '/ThiThu.html'));
  });

  const study = readJson('assets/data/self-study/supplements.json', {});
  for (let id = 21; id <= 40; id++) {
    const details = study[id];
    if (!details) continue;
    const lesson = lessonData({ level: 6, lesson: id });
    if (!lesson) continue;
    const title = details.viTitle || lesson.title;
    const label = `Tự Học bài ${id} · ${title}`;
    const url = `/tu-hoc.html?bai=${id}`;
    const description = `Bài có ${list(lesson.vocabulary).length} từ mới. ${details.goal || ''}`;
    documents.push({
      ...createDocument(`study-${id}`, 'study-lesson', label, description,
        `HSK 6 tập 2 sách giáo khoa 2 bài ${id} ${details.hanzi || lesson.chineseTitle}`, url),
      grammarTitles: list(details.grammar).map((entry) => entry.title).join(', ')
    });
    for (const [section, words] of [['words', list(lesson.vocabulary)], ['extra', list(details.extra)]]) {
      for (const word of words) {
        const entry = section === 'words' ? { ...word, ...details.words?.[word.hanzi] } : word;
        const term = entry.hanzi;
        const definition = [entry.pinyin, entry.type || entry.partOfSpeech, entry.meaning].filter(Boolean).join(' · ');
        const content = [definition, entry.usage, list(entry.collocations).join('、'), entry.example?.zh, entry.example?.vi].filter(Boolean).join('\n');
        const link = `${url}&muc=${section}&q=${encodeURIComponent(term)}`;
        const document = createDocument(`study-${id}-${word.id}`, 'study-word', `${term} · Tự Học bài ${id}`, content, term, link);
        documents.push({ ...document, term, pinyin: normalized(entry.pinyin), lesson: id });
      }
    }
    for (const [index, note] of list(details.grammar).entries()) {
      const terms = note.title.match(/[\p{Script=Han}]+/gu) || [];
      const example = note.examples?.[0];
      const content = [note.pattern, note.explanation, example?.zh, example?.vi].filter(Boolean).join('\n');
      const document = createDocument(`study-${id}-grammar-${index}`, 'study-grammar', `${note.title} · Tự Học bài ${id}`, content,
        terms.join(' '), `${url}&muc=grammar`);
      documents.push({ ...document, terms, lesson: id });
    }
  }
  siteDocumentsCache = Object.freeze(documents);
  return siteDocumentsCache;
}

function queryTokens(query) {
  const stopWords = new Set(['la', 'co', 'cua', 'cho', 'toi', 'minh', 'ban', 'nhu', 'nao', 'gi', 've', 'trong', 'tren', 'duoc', 'khong']);
  return normalized(query).split(' ').filter((token) => token.length >= 2 && !stopWords.has(token));
}

function lessonReference(query) {
  const normalizedQuery = normalized(query);
  const levelFirst = normalizedQuery.match(/hsk\s*([1-6]).{0,24}(?:bai|lesson)\s*0*(\d{1,2})/i);
  if (levelFirst) return { level: number(levelFirst[1]), lesson: number(levelFirst[2]) };
  const lessonFirst = normalizedQuery.match(/(?:bai|lesson)\s*0*(\d{1,2}).{0,24}hsk\s*([1-6])/i);
  return lessonFirst ? { level: number(lessonFirst[2]), lesson: number(lessonFirst[1]) } : null;
}

function studyReference(query) {
  if (!/\b(?:tu hoc|hsk\s*6\s+tap\s*2|sach giao khoa\s*2)\b|自学/u.test(query)) return null;
  const lesson = /\b(?:bai|lesson)\s*(2[1-9]|3\d|40)\b/.exec(query);
  return lesson ? Number(lesson[1]) : null;
}

function searchSiteKnowledge(message, options = {}) {
  const query = normalized(message);
  if (!query) return [];
  const limit = Math.max(1, Math.min(number(options.limit, 6), 8));
  const tokens = queryTokens(query);
  const lessonMatch = lessonReference(query);
  const studyLesson = studyReference(query);
  const hanzi = new Set((query.match(/\p{Script=Han}+/gu) || []).map((token) =>
    token.replace(/(?:是什么意思|什么意思|怎么用|怎么读)$/u, '')));
  const allowPinyin = !hanzi.size && /\bpinyin\b/.test(query);

  return buildSiteKnowledge()
    .map((document) => {
      if (document.type === 'study-word') {
        const knownTerm = hanzi.has(document.term);
        const pinyin = document.pinyin && allowPinyin && ` ${query} `.includes(` ${document.pinyin} `);
        const score = knownTerm || pinyin ? 900 + (studyLesson === document.lesson ? 500 : 0) : 0;
        return { ...document, score, searchText: undefined };
      }
      if (document.type === 'study-grammar') {
        const matched = document.terms.some((term) => term.length >= 2 && hanzi.has(term))
          || (document.terms.length > 0 && document.terms.every((term) => hanzi.has(term)));
        const score = matched ? 710 + (studyLesson === document.lesson ? 500 : 0) : 0;
        return { ...document, score, searchText: undefined };
      }
      let score = 0;
      const title = normalized(document.title);
      if (document.searchText.includes(query)) score += 500;
      if (title === query) score += 800;
      if (title.includes(query) || query.includes(title)) score += 220;
      tokens.forEach((token) => {
        if (title.includes(token)) score += 70;
        else if (document.searchText.includes(token)) score += 24;
      });
      if (lessonMatch && document.id === `lesson-HSK${lessonMatch.level}-${lessonMatch.lesson}`) score += 1_500;
      if (studyLesson && document.id === `study-${studyLesson}`) score += 2_000;
      return { ...document, score, searchText: undefined };
    })
    .filter((document) => document.score >= 48)
    .sort((left, right) => right.score - left.score || left.title.localeCompare(right.title, 'vi'))
    .slice(0, limit);
}

function studyAnswer(message, results) {
  const query = normalized(message);
  const lesson = studyReference(query);
  const match = lesson && results.find((item) => item.id === `study-${lesson}`);
  const explains = /\b(?:phan biet|so sanh|giai thich|tai sao|vi sao|dat cau|viet lai|dich)\b/.test(query);
  const words = results.filter((item) => item.type === 'study-word');
  const word = words[0];
  const wantsLocation = /\b(?:bai nao|thuoc bai|o bai|o dau)\b/.test(query);
  if (!explains && word && new Set(words.map((item) => item.term)).size === 1
    && (wantsLocation || query === word.term || /\b(?:nghia|pinyin|tra cuu)\b|是什么意思|什么意思/u.test(query))) {
    const label = wantsLocation ? word.title : word.term;
    return { answer: `${label}\n${word.content}`, sources: [word] };
  }
  if (!explains && match) {
    const section = /\bngu phap\b/.test(query) ? 'grammar' : /\bbai khoa\b/.test(query) ? 'passage'
      : /\b(?:bai tap|luyen tap)\b/.test(query) ? 'practice' : /\btu mo rong\b/.test(query) ? 'extra' : 'words';
    const notes = section === 'grammar' ? match.grammarTitles : '';
    const source = { ...match, url: `${match.url}&muc=${section}` };
    return { answer: `${match.title}\n${section === 'grammar' && notes ? notes : match.content}`, sources: [source] };
  }
  if (!explains && /\btu hoc\b|自学/u.test(query) && !/\p{Script=Han}/u.test(query.replaceAll('自学', ''))
    && !/\bbai\s+\d+/u.test(query)) {
    const overview = results.find((item) => item.id === 'self-study');
    if (overview) return { answer: overview.content, sources: [overview] };
  }
  return null;
}

function isSiteRelatedQuestion(message, results = searchSiteKnowledge(message, { limit: 2 })) {
  const query = normalized(message);
  if (!query) return false;
  if (hasAny(query, [
    'website', 'trang web', 'web co', 'tinh nang', 'chuc nang', 'vip', 'goi vip', 'gia vip',
    'giao trinh', 'khoa hoc', 'bai hoc', 'luyen viet', 'flashcard', 'thi thu', 'de thi',
    'thu thach dich', 'tang thu', 'thu vien', 'tai khoan', 'dang nhap', 'dang ky', 'tien do',
    'cam thu ky', 'tro ly coca', 'chatbot', 'luot ai', 'audio', 'giong doc'
  ])) return true;
  if (lessonReference(query)) return true;
  if (/(?:bai nao|chu de nao|o dau|co bao nhieu)/i.test(query) && number(results?.[0]?.score) >= 180) return true;
  return false;
}

function formatSiteKnowledgeAnswer(message, results) {
  const rows = list(results);
  if (!rows.length) return '';
  const first = rows[0];
  if (first.type === 'lesson') {
    return `Trong dữ liệu ${first.title}. ${first.content} Bạn có thể mở bài tại mục Giáo trình chuẩn HSK.`;
  }
  if (first.type === 'exam') {
    return `${first.title}: ${first.content} Bạn có thể vào mục Thi thử HSK để làm đề.`;
  }
  return `${first.content}${first.url ? ` Bạn có thể xem tại mục ${first.title} trên website.` : ''}`;
}

function lessonData(reference) {
  if (!reference) return null;
  const level = `hsk${reference.level}`;
  const lesson = String(reference.lesson).padStart(2, '0');
  const data = readJson(`assets/courses/hsk-standard/${level}/lesson-${lesson}.json`, null);
  return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
}

function shortJoined(items, formatter, limit = 8) {
  return list(items).slice(0, limit).map(formatter).filter(Boolean).join('; ');
}

function answerLessonQuestion(message, reference, fallbackResults = []) {
  const lesson = lessonData(reference);
  if (!lesson) return formatSiteKnowledgeAnswer(message, fallbackResults);
  const query = normalized(message);
  const label = `HSK${reference.level} bài ${reference.lesson} “${lesson.title || lesson.chineseTitle || ''}”`;
  const vocabulary = list(lesson.vocabulary);
  const grammar = list(lesson.grammar);
  const lessonText = list(lesson.lessonText);
  const exercises = list(lesson.exercises);

  if (hasAny(query, ['tu vung', 'tu moi', 'co nhung tu gi', 'bao nhieu tu'])) {
    const examples = shortJoined(vocabulary, (item) => `${item.hanzi}${item.pinyin ? ` (${item.pinyin})` : ''}: ${item.meaning || ''}`, 6);
    return `${label} có ${vocabulary.length} từ mới. Một số từ đầu bài: ${examples}. Bạn có thể mở bài để xem đầy đủ và nghe phát âm từng từ.`;
  }

  if (hasAny(query, ['ngu phap', 'cau truc'])) {
    const topics = shortJoined(grammar, (item) => item.title || item.pattern, 6);
    return `${label} có ${grammar.length} mục ngữ pháp/cấu trúc${topics ? `, gồm: ${topics}` : ''}. Cam lấy danh sách này trực tiếp từ dữ liệu bài học.`;
  }

  if (hasAny(query, ['bai khoa', 'hoi thoai', 'bai doc', 'noi dung doc'])) {
    const lines = shortJoined(lessonText, (item) => item.chinese, 3);
    const objectives = shortJoined(lesson.objectives, (item) => item, 3);
    return `${label} tập trung vào: ${objectives || lesson.chineseTitle}. Bài khóa có ${lessonText.length} dòng; phần mở đầu gồm: ${lines}. Trong trang học, nghĩa tiếng Việt chỉ hiện khi bạn bấm vào từ.`;
  }

  if (hasAny(query, ['bai tap', 'luyen tap', 'dap an'])) {
    const types = [...new Set(exercises.map((item) => String(item?.type || '').trim()).filter(Boolean))].join(', ');
    return `${label} có ${exercises.length} bài tập${types ? ` thuộc các dạng: ${types}` : ''}. Đáp án được lưu cùng dữ liệu bài để hệ thống chấm và ôn lại.`;
  }

  if (hasAny(query, ['audio', 'nghe', 'giong doc', 'phat am'])) {
    const audio = lesson.audio || {};
    return audio.enabled
      ? `${label} có audio. Dữ liệu bài đang dùng giọng ${audio.voice || 'tiếng Trung tự nhiên'}, gồm phát âm từ vựng và bài khóa theo tốc độ đã cấu hình.`
      : `${label} hiện chưa bật audio trong dữ liệu bài học.`;
  }

  const objectives = shortJoined(lesson.objectives, (item) => item, 3);
  return `${label} có ${vocabulary.length} từ mới, ${lessonText.length} dòng bài khóa, ${grammar.length} mục ngữ pháp và ${exercises.length} bài tập. Nội dung chính: ${objectives || lesson.chineseTitle}. Đây là dữ liệu trực tiếp của bài học trên website.`;
}

function answerSiteQuestion(message, results, direct = studyAnswer(message, results || searchSiteKnowledge(message))) {
  const query = normalized(message);
  if (!query) return '';
  if (direct) return direct.answer;
  if (/\p{Script=Han}/u.test(query)) return '';
  if (/\b(?:phan biet|so sanh|giai thich|dat cau|sua cau|viet lai|dich cau)\b/.test(query)
    && !/\b(?:chatbot|cam thu ky|tro ly coca|cam coca)\b/.test(query)) return '';
  const facts = collectFacts();

  if (hasAny(query, ['vip', 'thanh vien vip', 'goi vip', 'nang cap', 'gia vip'])) {
    const prices = VIP_PLANS.map((plan) => `${plan.label}: ${money(plan.amount)}`).join('; ');
    return `VIP hiện có các gói: ${prices}. VIP mở các nội dung được đánh dấu VIP và tài khoản đã xác thực được hỏi Cam thư ký không giới hạn lượt AI theo ngày. Lộ trình Giáo trình chuẩn HSK vẫn mở theo tiến độ học, không đồng nhất với mở VIP.`;
  }

  if (hasAny(query, ['bao nhieu luot', 'gioi han luot', 'luot ai', 'hoi duoc bao nhieu', 'gioi han chatbot'])) {
    return 'Tài khoản thường có tối đa 20 lượt AI mỗi ngày; câu hỏi lấy trực tiếp từ dữ liệu website không trừ lượt. Tài khoản VIP đã xác thực không giới hạn lượt AI theo ngày, dù giới hạn kỹ thuật của nhà cung cấp vẫn có thể áp dụng.';
  }

  const referencedLesson = lessonReference(query);
  if (referencedLesson) {
    return answerLessonQuestion(message, referencedLesson, searchSiteKnowledge(message, { limit: 3 }));
  }

  const asksVocabulary = hasAny(query, ['tu vung', 'tu moi', 'muc tu', 'tu dien', 'thu vien tu']);
  const asksCharacters = hasAny(query, ['chu han', 'han tu', 'thu vien chu', '8105', 'tam nghin']);
  if (asksVocabulary && asksCharacters) {
    return `Dữ liệu website có ${facts.baseVocabularyCount.toLocaleString('vi-VN')} mục từ/cụm từ gốc, ${facts.dictionaryEntryCount.toLocaleString('vi-VN')} mục tra cứu sau bổ sung và ${facts.standardCharacterCount.toLocaleString('vi-VN')} chữ Hán chuẩn. Đây là các nhóm thống kê khác nhau nên Cam tách riêng để bạn dễ hiểu.`;
  }
  if (asksVocabulary) {
    return `Tàng Thư Các có ${facts.baseVocabularyCount.toLocaleString('vi-VN')} mục từ/cụm từ gốc và ${facts.dictionaryEntryCount.toLocaleString('vi-VN')} mục tra cứu sau khi bổ sung thư viện chữ Hán chuẩn. Bạn có thể tìm bằng Hán tự, pinyin hoặc nghĩa tiếng Việt.`;
  }
  if (asksCharacters) {
    return `Thư viện có ${facts.standardCharacterCount.toLocaleString('vi-VN')} chữ Hán chuẩn theo 《通用规范汉字表》. Ngoài ra, website còn có ${facts.radicalCount} bộ thủ Khang Hy để hỗ trợ phân tích cấu tạo chữ.`;
  }

  if (hasAny(query, ['bao nhieu ngu phap', 'diem ngu phap', 'bao nhieu thanh ngu', 'bao nhieu bo thu'])
    || (hasAny(query, ['ngu phap', 'thanh ngu', 'bo thu']) && hasAny(query, ['bao nhieu', 'may muc', 'may bo']))) {
    return `Tàng Thư Các hiện có ${facts.grammarCount.toLocaleString('vi-VN')} điểm ngữ pháp, ${facts.idiomCount.toLocaleString('vi-VN')} thành ngữ và ${facts.radicalCount} bộ thủ Khang Hy. Bạn có thể hỏi Cam một mục cụ thể để xem cách dùng và ví dụ.`;
  }

  if (hasAny(query, ['bao nhieu de', 'bao nhieu bai thi', 'de thi co bao nhieu', 'may de'])
    && hasAny(query, ['thi', 'de', 'hsk'])) {
    const summary = Object.entries(facts.mockExamByLevel).map(([level, count]) => `${level}: ${count} đề`).join(', ');
    return `Khu vực Thi thử hiện có ${facts.mockExamCount} đề đang hoạt động (${summary}); gồm ${facts.freeMockExamCount} đề miễn phí và ${facts.vipMockExamCount} đề VIP. Mỗi đề ghi rõ số câu và thời gian làm bài.`;
  }

  if (hasAny(query, ['thu thach dich', 'luyen dich'])) {
    return `Thử thách dịch có ${facts.translationChallengeTotal} câu, chia đều từ HSK1 đến HSK6, mỗi cấp 30 câu. Đây là phần luyện phản xạ dịch ngắn theo cấp độ.`;
  }

  if (query.includes('luyen viet') && hasAny(query, ['bao nhieu', 'may bai', 'may tu', 'may muc'])) {
    return `Dữ liệu Luyện viết hiện có ${facts.writingItemCount.toLocaleString('vi-VN')} mục được chia theo cấp HSK có dữ liệu. Phần này dùng để luyện từ, đặt câu và kiểm tra đáp án.`;
  }

  const specificResults = results || searchSiteKnowledge(message, { limit: 3 });

  if (hasAny(query, ['hsk', 'giao trinh', 'khoa hoc', 'giao trinh chuan'])
    || (query.includes('bai hoc') && !hasAny(query, ['luyen viet', 'flashcard', 'thi thu', 'thu thach']))) {
    const lessonSummary = Object.entries(facts.hskLessons).map(([level, count]) => `${level}: ${count} bài`).join(', ');
    return `Website có ${facts.courseCount} bộ giáo trình: ${facts.courseCatalog.map((course) => course.courseName).join(' và ')}. ${facts.courseName} có HSK1–HSK6, tổng ${facts.hskLessonTotal} bài (${lessonSummary}); mỗi bài có nội dung theo dữ liệu gốc như từ vựng, bài khóa, ngữ pháp, bài tập và audio.`;
  }

  if (hasAny(query, ['tang thu', 'thu vien', 'bo thu', 'thanh ngu'])) {
    return `Tàng Thư Các là thư viện tra cứu gồm từ điển, ${facts.grammarCount.toLocaleString('vi-VN')} điểm ngữ pháp, ${facts.idiomCount.toLocaleString('vi-VN')} thành ngữ, ${facts.radicalCount} bộ thủ và thư viện chữ Hán chuẩn. Bạn có thể tìm bằng Hán tự, pinyin hoặc nghĩa tiếng Việt.`;
  }

  if (hasAny(query, ['audio', 'phat am', 'tts', 'nghe', 'giong doc'])) {
    return 'Website có audio tiếng Trung cho từ vựng, câu ví dụ, bài khóa và một số bài luyện tập. Khi dữ liệu bài có audio, Cam ưu tiên phát file sẵn có để giọng đọc ổn định và tự nhiên.';
  }

  if (hasAny(query, ['dang nhap', 'tai khoan', 'dang ky', 'quen mat khau'])) {
    return 'Bạn có thể đăng ký hoặc đăng nhập bằng email/mật khẩu hoặc Google. Đăng nhập giúp đồng bộ tiến độ, hồ sơ học tập và xác thực quyền VIP nếu tài khoản đã được kích hoạt.';
  }

  if (hasAny(query, ['chatbot', 'cam thu ky', 'tro ly coca', 'gemini'])) {
    return 'Cam thư ký có thể trả lời về toàn bộ nội dung công khai của website, đồng thời hỗ trợ tra từ, dịch, sửa câu, giải thích từ vựng và giải thích ngữ pháp tiếng Trung. Khi website đã có dữ liệu phù hợp, Cam lấy dữ liệu đó làm câu trả lời chính rồi diễn đạt thêm ngắn gọn, tự nhiên; chỉ dùng kiến thức AI bổ sung khi cần.';
  }

  if (hasAny(query, ['web co gi', 'website co gi', 'website gom', 'trang web gom', 'tinh nang', 'chuc nang', 'hoc duoc gi', 'gioi thieu web', 'cam coca'])
    || (hasAny(query, ['website', 'trang web']) && hasAny(query, ['noi dung', 'co nhung gi', 'lam duoc gi']))) {
    return 'Tiếng Trung Cam & Coca có Giáo trình Coca, Giáo trình chuẩn HSK1–HSK6, Tàng Thư Các, Flashcard, Luyện viết, Thi thử HSK, Thử thách dịch, audio phát âm, theo dõi tiến độ và Cam thư ký. Bạn cứ hỏi tên một khu vực hoặc nội dung cụ thể, Cam sẽ lấy dữ liệu đang có trên web để trả lời.';
  }

  if (hasAny(query, ['flashcard', 'the ghi nho', 'luyen viet', 'viet chu', 'thi thu', 'de thi'])) {
    return `Website có Flashcard để ôn từ, Luyện viết để luyện đặt câu và Thi thử với ${facts.mockExamCount} đề HSK đang hoạt động. Một số nội dung miễn phí, một số được đánh dấu VIP trực tiếp trong dữ liệu.`;
  }

  if (hasAny(query, ['pinyin', 'thanh dieu'])) {
    return 'Các bài học có thể hiển thị pinyin theo cấu hình. Trong bài khóa, nghĩa tiếng Việt được ẩn; khi bạn bấm vào một từ, hệ thống mới hiện pinyin, nghĩa và tùy chọn nghe phát âm của từ đó.';
  }

  if (isSiteRelatedQuestion(message, specificResults)) return formatSiteKnowledgeAnswer(message, specificResults);
  return '';
}

function clearSiteKnowledgeCacheForTests() {
  factsCache = null;
  siteDocumentsCache = null;
}

module.exports = {
  VIP_PLANS,
  answerSiteQuestion,
  answerLessonQuestion,
  buildSiteKnowledge,
  clearSiteKnowledgeCacheForTests,
  collectFacts,
  formatSiteKnowledgeAnswer,
  isSiteRelatedQuestion,
  searchSiteKnowledge,
  studyAnswer
};

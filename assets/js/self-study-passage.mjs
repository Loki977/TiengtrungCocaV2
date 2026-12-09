export function makePassage(rows, annotations = []) {
  const passage = [];
  for (const [index, row] of rows.entries()) {
    const note = annotations[index];
    if (note?.skip || /^(?:[①-⑩]|[（(]?(?:分别改编|改编|选自|摘自|节选)|作者[：:])/u.test(row.chinese.trim()) || row.speaker === '编著') continue;
    const original = cleanLine(row.chinese);
    const body = note?.zh ?? (note?.replacements || []).reduce((content, [before, after]) => content.replaceAll(before, after), original);
    const prefix = note?.prefix ?? (row.speaker && row.speaker !== 'Bài đọc' ? row.speaker + '：' : '');
    const text = prefix + body;
    if (!text) continue;
    const vi = note?.vi ?? row.vietnamese;
    const previous = note?.continueFromPrevious && passage.at(-1);
    if (previous) {
      previous.chinese += text;
      previous.vietnamese += ' ' + vi;
      previous.endPage = row.sourcePage;
    } else {
      passage.push({ chinese: text, pinyin: row.pinyin, playbackRange: row.playbackRange, vietnamese: vi, sourcePage: row.sourcePage, endPage: row.endPage || row.sourcePage });
    }
  }
  return passage;
}

function cleanLine(text) {
  return text.replace(/^.{0,40}?[（(]\d+\s*字[）)]\s*(?:\d{2}-1\s*)?/u, '').trim();
}

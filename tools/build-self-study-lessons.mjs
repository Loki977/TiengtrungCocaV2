import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makePassage } from '../assets/js/self-study-passage.mjs';

const base = new URL('../assets/data/self-study/', import.meta.url);
const course = new URL('../../courses/hsk-standard/hsk6/', base);
const read = url => JSON.parse(fs.readFileSync(url, 'utf8'));
const notes = read(new URL('word-notes.json', base));
const details = read(new URL('supplements.json', base));
const index = read(new URL('index.json', course)).filter(({ lessonId }) => lessonId >= 21 && lessonId <= 40);
const out = new URL('lessons/', base);
const pinyinFile = new URL('reading-pinyin.json', base);
const check = process.argv.includes('--check');

function emit(url, value) {
  const json = JSON.stringify(value) + '\n';
  if (check) {
    if (fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n') !== json) throw Error('Regenerate ' + fileURLToPath(url));
  } else fs.writeFileSync(url, json);
}

const passages = Object.fromEntries(index.map(({ lessonId, file }) => {
  const supplement = details[lessonId];
  if (!notes[lessonId] || !supplement) throw Error('Missing lesson data for ' + lessonId);
  const passage = makePassage(read(new URL(file, course)).lessonText, supplement.passage);
  if (passage.some(row => !row.vietnamese?.trim())) throw Error('Missing Vietnamese translation for ' + lessonId);
  const audio = supplement.readingAudio;
  if (audio?.ranges.length !== passage.length || audio.ranges.some(([start, end]) => (
    !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start
  ))) throw Error('Invalid reading audio ranges for ' + lessonId);
  return [lessonId, passage.map(row => row.chinese)];
}));

const passageHash = lines => createHash('sha256').update(JSON.stringify(lines)).digest('hex');
if (process.argv.includes('--refresh-pinyin') && !check) {
  // python must have the dependencies in scripts/requirements-content.txt.
  const code = `
import json, sys
from course_content_tools import sentence_pinyin
passages = json.load(sys.stdin)
json.dump({key: [sentence_pinyin(line) for line in lines] for key, lines in passages.items()}, sys.stdout)
`;
  const pinyin = JSON.parse(execFileSync(process.env.CONTENT_PYTHON || 'python', ['-c', code], {
    cwd: fileURLToPath(new URL('../scripts/', import.meta.url)),
    input: JSON.stringify(passages), encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }
  }));
  const aligned = Object.fromEntries(Object.entries(passages).map(([id, lines]) => [id, {
    sourceHash: passageHash(lines), pinyin: pinyin[id]
  }]));
  emit(pinyinFile, aligned);
}
const readingPinyin = read(pinyinFile);

if (!check) fs.mkdirSync(out, { recursive: true });
const catalog = index.map(item => {
  const id = item.lessonId;
  const { sourceHash, pinyin } = readingPinyin[id] || {};
  if (sourceHash !== passageHash(passages[id]) || pinyin?.length !== passages[id].length || pinyin.some(line => !line.trim())) {
    throw Error('Update reading Pinyin for lesson ' + id + ' with --refresh-pinyin');
  }
  const supplemental = details[id];
  emit(new URL(id + '.json', out), { notes: notes[id], details: { ...supplemental, readingPinyin: pinyin } });
  return { ...item, viTitle: supplemental.viTitle || item.viTitle, chineseTitle: supplemental.hanzi || item.chineseTitle };
});
emit(new URL('index.json', out), catalog);
emit(new URL('extra-words.json', out), Object.values(details).flatMap(lesson => lesson.extra || []));

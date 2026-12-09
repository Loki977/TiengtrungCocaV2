import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = new URL('../assets/data/self-study/', import.meta.url);
const read = url => JSON.parse(fs.readFileSync(url, 'utf8'));
const notes = read(new URL('word-notes.json', base));
const details = read(new URL('supplements.json', base));
const index = read(new URL('../../courses/hsk-standard/hsk6/index.json', base));
const out = new URL('lessons/', base);
const check = process.argv.includes('--check');
if (!check) fs.mkdirSync(out, { recursive: true });
function emit(name, value) {
  const url = new URL(name, out);
  const json = JSON.stringify(value) + '\n';
  if (check) {
    if (fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n') !== json) throw Error('Regenerate ' + fileURLToPath(url));
  } else fs.writeFileSync(url, json);
}
const catalog = index.filter(({lessonId}) => lessonId >= 21 && lessonId <= 40).map(item => {
  const id = item.lessonId;
  if (!notes[id] || !details[id]) throw Error('Missing lesson data for ' + id);
  emit(id + '.json', { notes: notes[id], details: details[id] });
  return { ...item, viTitle: details[id].viTitle || item.viTitle, chineseTitle: details[id].hanzi || item.chineseTitle };
});
emit('index.json', catalog);
emit('extra-words.json', Object.values(details).flatMap(lesson => lesson.extra || []));

import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../assets/audio/pinyin/', import.meta.url);
const check = process.argv.includes('--check');
const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', root), 'utf8'));
const items = [];
for (const { id, category, label, input, pinyin, qcStatus, file, sha256 } of manifest.items) {
  if (qcStatus !== 'automated-pass') continue;
  const wav = new URL(file, root);
  if (createHash('sha256').update(fs.readFileSync(wav)).digest('hex') !== sha256) throw Error('Source mismatch: ' + id);
  const target = file.replace(/\.wav$/, '.mp3');
  const mp3 = new URL(target, root);
  if (!check) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', fileURLToPath(wav), '-map_metadata', '-1',
    '-c:a', 'libmp3lame', '-b:a', '64k', fileURLToPath(mp3)]);
  const digest = createHash('sha256').update(fs.readFileSync(mp3)).digest('hex');
  items.push({id, category, label, input, pinyin, qcStatus, path: 'assets/audio/pinyin/' + target,
    sha256: digest, sourceHash: sha256.slice(0, 12)});
}
const output = new URL('playback.json', root);
const json = JSON.stringify({items}) + '\n';
if (!check) fs.writeFileSync(output, json);
else if (fs.readFileSync(output, 'utf8').replace(/\r\n/g, '\n') !== json) throw Error('Rebuild the Pinyin playback library');

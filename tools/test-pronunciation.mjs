import assert from 'node:assert/strict';
import { analyze, compare, rate } from '../assets/js/pronunciation-score.mjs';

// Deterministic synthetic harmonics. Tests exercise signal handling, not
// calibration of the score against a human pronunciation rubric.
function voice(start, end, gain = .3, offset = .1, seconds = .6) {
  const samples = new Float32Array(Math.round((offset + seconds + .2)*rate));
  let phase = 0;
  for (let i = 0; i < seconds*rate; i++) {
    const t = i / (seconds*rate);
    phase += 2*Math.PI*(start + (end-start)*t)/rate;
    samples[i + Math.round(offset*rate)] = gain * Math.sin(Math.PI*t) *
      (Math.sin(phase) + .4*Math.sin(phase*3) + .25*Math.sin(phase*6));
  }
  return samples;
}

const reference = analyze(voice(150, 230));
assert(!reference.error);
assert.equal(compare(reference, reference).score, 100);
const softer = compare(reference, analyze(voice(150,230,.05,.57)));
assert(softer.score > 95);
const falling = compare(reference, analyze(voice(230,150)));
assert(falling.tone < 55 && falling.score < softer.score);
const longer = compare(reference, analyze(voice(150,230,.3,.1,1.2)));
assert(longer.rhythm < 60);
const higher = compare(reference, analyze(voice(195,299)));
assert(higher.tone > 85);
for (const trial of [softer, falling, longer, higher]) {
  for (const key of ['score', 'sound', 'tone', 'rhythm']) {
    assert(Number.isInteger(trial[key]) && trial[key] >= 0 && trial[key] <= 100);
  }
}
let seed = 1;
const noise = Float32Array.from({length:rate}, () => {
  seed = (seed*16807)%2147483647;
  return seed/2147483647 - .5;
});
const clipped = voice(150,230,4).map(v => Math.min(1,Math.max(-1,v)));
for (const input of [new Float32Array(rate), noise, clipped, voice(150,230,.0001), voice(150,230,.3,.1,.05)]) {
  assert(analyze(input).error);
}
console.log('Pronunciation signal tests passed');

// Offline, single-word comparison. The percentages describe similarity to one
// recording, not probabilities of a correct phoneme or Mandarin tone.
export const rate = 12000;
const hop = rate / 100; // 10 ms
const clamp = x => Math.min(1, Math.max(0, x));
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const median = a => [...a].sort((a, b) => a - b)[Math.floor(a.length / 2)];
const table = (n, fn) => Float64Array.from({length: n}, (_, i) => fn(i));

// Estimate fundamental frequency by normalized autocorrelation. Prefer the
// first strong peak over its multiples, then interpolate between integer lags.
function pitch(x, start) {
  const a = table(240, i => (x[start + i*2] + x[start + i*2 + 1]) / 2);
  const corr = table(83, lag => {
    if (lag < 12) return 0;
    let cross = 0, power = 0;
    for (let i = lag; i < a.length; i++) {
      const u = a[i], v = a[i-lag];
      cross += u*v;
      power += u*u + v*v;
    }
    return 2 * cross / (power || 1);
  });
  const threshold = Math.max(.55, Math.max(...corr) * .9);
  for (let i = 13; i < corr.length - 1; i++) {
    const l = corr[i-1], m = corr[i], r = corr[i+1];
    if (m >= threshold && m > l && m >= r) {
      return 6000 / (i + .5 * (l-r) / (l - 2*m + r));
    }
  }
  return 0;
}

// Windowed Goertzel filters on a mel scale. Ignore absolute gain and broad
// spectral tilt so volume and microphone response have less influence.
const windowFn = table(300, i => .5 - .5 * Math.cos(2*Math.PI*i/299));
const bands = 28;
const filters = table(bands*4, i => {
  const hz = 700 * (Math.pow(1 + 5500/700, (i+1)/(bands*4)) - 1);
  return 2 * Math.cos(2 * Math.PI * hz / rate);
});
const dct = Array.from({length: 12}, (_, k) =>
  table(bands, i => Math.cos(Math.PI * (i+.5) * (k+2) / bands)));

function spectrum(x, center) {
  const samples = table(windowFn.length, i => {
    const j = center - windowFn.length/2 + i;
    return (x[j] - .96*x[j-1]) * windowFn[i];
  });
  const power = new Float64Array(bands);
  for (let k = 0; k < filters.length; k++) {
    const c = filters[k];
    let a = 0, b = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i] + c*a - b;
      b = a;
      a = s;
    }
    power[k >> 2] += a*a + b*b - c*a*b;
  }
  const floor = Math.max(...power) * 1e-5 + 1e-14;
  const log = power.map(p => Math.log(p + floor));
  const coeff = dct.map(row => row.reduce((s, c, i) => s + c*log[i], 0));
  const norm = Math.hypot(...coeff) || 1;
  return coeff.map(v => v/norm);
}

export function analyze(samples) {
  const quiet = 'Chưa nghe rõ giọng đọc. Hãy đưa micro lại gần và đọc trọn từ.';
  const noisy = 'Chưa tách được giọng đọc. Hãy thử lại ở nơi yên tĩnh.';
  const x = new Float32Array(samples.length + 4*hop);
  let clipped = 0;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= .995) clipped++;
    // DC and low-frequency rumble removal
    x[i+2*hop] = samples[i] - (samples[i-1] || 0) + .97*x[i+2*hop-1];
  }
  const rms = Array.from({length: Math.floor(samples.length/hop)}, (_, i) => {
    let sum = 0;
    for (let j = 0; j < hop; j++) sum += x[(i+2)*hop+j] ** 2;
    return Math.sqrt(sum/hop);
  });
  const peak = Math.max(0, ...rms);
  if (peak < .003) return {error: quiet};
  const floor = [...rms].sort((a,b) => a-b)[Math.floor(.1*rms.length)];
  if (floor > .42*peak) return {error: noisy};
  const gate = Math.max(.042*peak, floor*2);
  const active = (_, i) => rms[i] > gate && (rms[i+1] > gate || rms[i-1] > gate);
  const first = rms.findIndex(active);
  let last = rms.length - 1;
  while (last >= 0 && !active(null, last)) last--;
  if (first < 0 || last-first < 11) return {error: quiet};
  if (clipped > .015*(last-first+1)*hop) return {error: 'Âm bị vỡ. Hãy lùi xa micro một chút.'};
  const frames = [];
  for (let i = first; i <= last; i++) {
    const level = rms[i]/peak;
    frames.push({
      level: Math.sqrt(level),
      hz: level > .06 ? pitch(x, i*hop) : 0,
      shape: spectrum(x, (i+2)*hop)
    });
  }
  const voiced = frames.filter(f => f.hz);
  if (voiced.length < Math.max(7, frames.length*.18)) return {error: noisy};
  // Compare movement in semitones, not the speaker's habitual register.
  const base = median(voiced.map(f => f.hz));
  let previous = 0;
  voiced.forEach((f, i) => {
    const hz = median(voiced.slice(Math.max(0,i-2), i+3).map(v => v.hz));
    let tone = 12*Math.log2(hz/base);
    // Creaky syllable endings can make the pitch detector lock to half F0.
    if (Math.abs(tone) > 8 && Math.abs(tone-previous) > 8) tone -= Math.sign(tone)*12;
    f.tone = previous = Math.max(-10, Math.min(10, tone));
  });
  return {frames, contour: voiced.map(f => f.tone)};
}

// Constrained dynamic time warping aligns sounds without letting an extra
// syllable match an arbitrarily short segment of the reference.
function soundDistance(a, b) {
  let prev = new Float64Array(b.length + 1).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= a.length; i++) {
    const row = new Float64Array(b.length + 1).fill(Infinity);
    const u = a[i-1];
    for (let j = 1; j <= b.length; j++) {
      if (Math.abs(i/a.length - j/b.length) > .2) continue;
      const v = b[j-1];
      const cos = u.shape.reduce((sum, c, k) => sum + c*v.shape[k], 0);
      const cost = .8 * Math.max(0, 1-cos) + .2*Math.abs(u.level-v.level)
        + (Boolean(u.hz) === Boolean(v.hz) ? 0 : .14);
      row[j] = Math.min(prev[j-1]+2*cost, prev[j]+cost+.06, row[j-1]+cost+.06);
    }
    prev = row;
  }
  return prev[b.length]/(a.length+b.length);
}

function at(a, t) {
  const i = t*(a.length-1), j = Math.floor(i);
  return a[j] + (i-j)*((a[j+1] ?? a[j])-a[j]);
}

export function compare(ref, take) {
  const ratio = take.frames.length/ref.frames.length;
  const shape = soundDistance(ref.frames, take.frames);
  const delta = mean(table(40, i => Math.abs(at(ref.contour, i/39) - at(take.contour, i/39))));
  const a = ref.frames.map(f => f.level), b = take.frames.map(f => f.level);
  const envelope = mean(table(40, i => Math.abs(at(a, i/39) - at(b, i/39))));
  // Heuristic scales; duration on its own cannot compensate for different sounds.
  const sound = clamp(1 - shape*1.65);
  const tone = clamp(1 - delta/4.5);
  const rhythm = clamp(1 - Math.abs(Math.log(ratio))*.8 - envelope*.75);
  const score = (.56*sound + .31*tone + .13*rhythm) * Math.min(1, sound*2.4, rhythm*3);
  const percent = v => Math.round(100*v);
  return {score: percent(score), sound: percent(sound), tone: percent(tone), rhythm: percent(rhythm), ratio};
}

/* The canvas is decorative. Vocabulary, input and hit detection stay in the DOM. */
export function createFlightEffects(canvas) {
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const bolts = [], sparks = [], rings = [];
  const shards = [], awards = [], beams = [];
  // Cuzco, "explosion", CC0. https://opengameart.org/content/explosion
  // Spark layer by Sinestesia, CC0. https://opengameart.org/content/2d-explosion-animations-3-frame-by-frame
  const atlas = new Image();
  atlas.src = new URL('../images/typing-shooter/explosion.webp', import.meta.url).href;
  const explosions = [];
  const glowTextures = new Map();
  function glowTexture(color) {
    if (glowTextures.has(color)) return glowTextures.get(color);
    const texture = document.createElement('canvas');
    texture.width = texture.height = 96;
    const paint = texture.getContext('2d');
    const halo = paint.createRadialGradient(48, 48, 0, 48, 48, 48);
    halo.addColorStop(0, '#fff8ed');
    halo.addColorStop(.16, color);
    halo.addColorStop(.5, color + '68');
    halo.addColorStop(1, color + '00');
    paint.fillStyle = halo;
    paint.fillRect(0, 0, 96, 96);
    glowTextures.set(color, texture);
    return texture;
  }
  const stars = Array.from({ length: 38 }, (_, i) => ({
    x: ((i * 197 + 31) % 997) / 997, y: ((i * 281 + 17) % 983) / 983,
    speed: 4 + i % 9, radius: i % 3 === 0 ? 1.25 : .7
  }));
  let width = 1, height = 1;

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio || 1, 1.75);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  function bolt(x, y, destX, destY, color, power) {
    const dx = destX - x, dy = destY - y;
    const length = Math.max(1, Math.hypot(dx, dy));
    if (power && !reduced.matches) {
      beams.push({ x, y, destX, destY, color, life:.22 });
      return;
    }
    const speed = Math.max(620, height * 1.9);
    bolts.push({ x, y, dx: dx / length, dy: dy / length, speed, left: length, traveled: 0, color, power });
  }

  function burst(x, y, color = '#7ff6ff', large = false) {
    if (!ctx) return;
    rings.push({ x, y, life: 1, large, color });
    const count = reduced.matches ? 3 : large ? 34 : 21;
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count + .32 * Math.sin(i + x);
      const speed = 30 + (i * 29 % 105);
      sparks.push({ x, y, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed, life: .42 + (i % 4) * .11, color, dust: i % 3 === 0 });
    }
  }

  function fireball(x, y, diameter) {
    if (ctx && atlas.complete && atlas.naturalWidth) {
      explosions.push({ x, y, diameter, elapsed: 0, duration: reduced.matches ? 220 : 690 });
    }
  }

  function destroy(x, y, word, points, heavy, origin) {
    if (!ctx) return;
    const color = heavy ? '#ff84be' : '#ffd387';
    burst(x, y, color, heavy);
    fireball(x, y, heavy ? 155 : 98);
    awards.push({ x, y, points, life: .8 });
    if (reduced.matches) return;
    if (origin) {
      const dx = x - origin.x, dy = y - origin.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const trail = heavy ? 96 : 58;
      bolt(x, y, x + dx / distance * trail, y + dy / distance * trail, '#fff3a8', true);
    }
    const glyphs = [...word].slice(0, 4);
    glyphs.forEach((glyph, i) => {
      for (const side of [-1, 1]) {
        shards.push({ glyph, side, color, life: .65, angle: 0,
          x: x + (i - (glyphs.length - 1) / 2) * 16, y,
          vx: side * (36 + Math.random() * 80), vy: -45 - Math.random() * 85 });
      }
    });
  }

  function tick(ms) {
    if (!ctx || !height) return;
    const dt = ms / 1000;
    ctx.clearRect(0, 0, width, height);
    for (const star of stars) {
      if (!reduced.matches) star.y = (star.y + dt * star.speed / height) % 1;
      ctx.fillStyle = star.radius > 1 ? '#c0e9ff99' : '#a2cbff65';
      ctx.fillRect(star.x * width, star.y * height, star.radius, star.radius);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    // Draw the instant hit in the same frame as its impact.
    for (let i = beams.length - 1; i >= 0; i--) {
      const beam = beams[i];
      beam.life -= dt;
      if (beam.life <= 0) { beams.splice(i, 1); continue; }
      ctx.beginPath();
      ctx.moveTo(beam.x, beam.y);
      ctx.lineTo(beam.destX, beam.destY);
      for (const [width, opacity] of [[20,.12],[8,.55],[2,1]]) {
        ctx.globalAlpha = opacity * beam.life / .22;
        ctx.strokeStyle = width === 2 ? '#ffffff' : beam.color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i], step = Math.min(b.left, b.speed * dt);
      b.x += b.dx * step; b.y += b.dy * step; b.left -= step;
      b.traveled += step;
      const tail = Math.min(b.traveled, b.power ? 34 : 16);
      ctx.beginPath(); ctx.moveTo(b.x - b.dx * tail, b.y - b.dy * tail); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = b.color; ctx.lineWidth = b.power ? 7 : 4; ctx.globalAlpha = .28; ctx.stroke();
      ctx.lineWidth = b.power ? 2.8 : 1.4; ctx.globalAlpha = .96; ctx.stroke();
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(Math.atan2(b.dy, b.dx));
      ctx.fillStyle = b.power ? '#ffdb76' : b.color;
      ctx.beginPath(); ctx.moveTo(6, 0); ctx.quadraticCurveTo(2, -3.5, -8, -2.5);
      ctx.lineTo(-8, 2.5); ctx.quadraticCurveTo(2, 3.5, 6, 0); ctx.fill();
      ctx.fillStyle = '#fffbea'; ctx.fillRect(-5, -1.5, 6, 1.2);
      ctx.restore();
      if (b.left <= 0) bolts.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.life -= dt;
      if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.x += s.dx * dt; s.y += s.dy * dt;
      if (s.dust) {
        s.dx *= Math.max(0, 1 - dt * 2.5);
        s.dy += dt * 16;
        ctx.globalAlpha = Math.min(.48, s.life);
        ctx.drawImage(glowTexture(s.color), s.x - 4, s.y - 4, 8, 8);
        continue;
      }
      ctx.globalAlpha = Math.min(1, s.life * 3.5); ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.7; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.dx * .038, s.y - s.dy * .038); ctx.stroke();
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i]; ring.life -= dt * 2.8;
      if (ring.life <= 0) { rings.splice(i, 1); continue; }
      if (!reduced.matches) {
        const size = (ring.large ? 120 : 72) * (1.3 - ring.life * .6);
        ctx.globalAlpha = ring.life * .78;
        ctx.drawImage(glowTexture(ring.color), ring.x - size / 2, ring.y - size / 2, size, size);
      }
      ctx.globalAlpha = ring.life; ctx.strokeStyle = ring.color; ctx.lineWidth = ring.life * 3;
      ctx.beginPath(); ctx.arc(ring.x, ring.y, (1 - ring.life) * (ring.large ? 53 : 27) + 3, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    for (let i = explosions.length - 1; i >= 0; i--) {
      const blast = explosions[i];
      blast.elapsed += ms;
      const t = blast.elapsed / blast.duration;
      if (t >= 1) { explosions.splice(i, 1); continue; }
      const frame = reduced.matches ? 11 : Math.floor(t * 48);
      const size = blast.diameter * (reduced.matches ? 1 : .88 + .22 * t);
      ctx.globalAlpha = reduced.matches ? 1 - t : 1;
      ctx.drawImage(atlas, frame % 8 * 128, Math.floor(frame / 8) * 128, 128, 128,
        blast.x - size / 2, blast.y - size / 2, size, size);
    }
    ctx.restore();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 20px "Microsoft YaHei", sans-serif';
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      s.life -= dt;
      if (s.life <= 0) { shards.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 280 * dt;
      s.angle += s.side * dt * 4;
      ctx.save();
      ctx.translate(s.x, s.y); ctx.rotate(s.angle);
      ctx.beginPath(); ctx.rect(s.side < 0 ? -13 : 0, -14, 13, 28); ctx.clip();
      ctx.globalAlpha = Math.min(1, s.life * 3);
      ctx.fillStyle = s.color;
      ctx.fillText(s.glyph, 0, 0);
      ctx.restore();
    }
    ctx.font = 'bold 16px monospace';
    for (let i = awards.length - 1; i >= 0; i--) {
      const a = awards[i];
      a.life -= dt;
      if (a.life <= 0) { awards.splice(i, 1); continue; }
      if (!reduced.matches) a.y -= dt * 30;
      ctx.globalAlpha = Math.min(1, a.life * 4);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#081321'; ctx.fillStyle = '#fff4ae';
      ctx.strokeText('+' + a.points, a.x, a.y - 17);
      ctx.fillText('+' + a.points, a.x, a.y - 17);
    }
    ctx.restore();
  }
  return {
    tick, bolt, burst, destroy, fireball,
    clear() {
      beams.length = bolts.length = sparks.length = rings.length = shards.length = awards.length = explosions.length = 0;
      ctx?.clearRect(0, 0, width, height);
    }
  };
}

// Both buses use the same audio clock. Gameplay calls tick only while time advances.
export function createFlightAudio() {
  let ctx, music, fx, noise, nextBeat = 0, step = 0, playing = false;
  let laser;
  // "Pew Laser fire Sound" by sketcherskt (CC0).
  // https://opengameart.org/content/pew-laser-fire-sound
  const laserFile = fetch(new URL('../audio/typing-shooter/laser-pew.ogg', import.meta.url))
    .then(response => response.ok ? response.arrayBuffer() : null)
    .catch(() => null);
  let speaking = false;
  const enabled = { music: true, fx: true, voice: true };
  for (const key of Object.keys(enabled)) {
    try { enabled[key] = localStorage.getItem('cc-flight-' + key) !== 'off'; } catch {}
  }

  function unlock() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      if (!ctx) {
        ctx = new Context();
        music = ctx.createGain(); fx = ctx.createGain();
        music.gain.value = playing && enabled.music ? .42 : 0;
        fx.gain.value = enabled.fx ? .62 : 0;
        music.connect(ctx.destination); fx.connect(ctx.destination);
        noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .85), ctx.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        laserFile.then(bytes => bytes && ctx.decodeAudioData(bytes)).then(buffer => {
          laser = buffer;
        }).catch(() => {});
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch { /* Audio is optional on devices without an output. */ }
  }

  function voice(source, bus, when, duration, level, filter) {
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(.0001, when);
    envelope.gain.exponentialRampToValueAtTime(level, when + .009);
    envelope.gain.exponentialRampToValueAtTime(.0001, when + duration);
    source.connect(filter || envelope);
    if (filter) filter.connect(envelope);
    envelope.connect(bus);
    source.onended = () => { source.disconnect(); filter?.disconnect(); envelope.disconnect(); };
    source.start(when); source.stop(when + duration + .01);
  }

  function tone(bus, time, pitch, duration, level, type = 'sine', endPitch = pitch) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(pitch, time);
    osc.frequency.exponentialRampToValueAtTime(endPitch, time + duration);
    voice(osc, bus, time, duration, level);
  }

  function hiss(bus, time, duration, level, cutoff, endCutoff) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
    source.buffer = noise;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, time);
    filter.frequency.exponentialRampToValueAtTime(endCutoff, time + duration);
    voice(source, bus, time, duration, level, filter);
  }

  function fireLaser(time, rate, volume) {
    if (!laser) {
      tone(fx, time, 1280 * rate, .10, volume * .4, 'triangle', 260);
      return;
    }
    const shot = ctx.createBufferSource();
    const gain = ctx.createGain();
    shot.buffer = laser;
    shot.playbackRate.value = rate;
    const end = time + Math.min(.21, laser.duration / rate);
    gain.gain.setValueAtTime(volume, time);
    gain.gain.setValueAtTime(volume, Math.max(time, end - .025));
    gain.gain.linearRampToValueAtTime(0, end);
    shot.connect(gain).connect(fx);
    shot.onended = () => { shot.disconnect(); gain.disconnect(); };
    shot.start(time);
    shot.stop(end);
  }

  const roots = [146.83, 116.54, 174.61, 130.81];
  const motif = [1, 1.5, 1.78, 2.25, 2, 1.78, 1.5, 1.335];
  function tick() {
    if (!playing || !enabled.music || ctx?.state !== 'running') return;
    const now = ctx.currentTime;
    if (nextBeat < now) nextBeat = now;
    while (nextBeat < now + .10) {
      const root = roots[Math.floor(step / 16) % roots.length];
      const slot = step % 16;
      if (slot % 4 === 0) {
        tone(music, nextBeat, 115, .12, .15, 'sine', 41);
        tone(music, nextBeat, root / 2, .36, .13, 'triangle');
      }
      if (slot % 2 === 0) {
        tone(music, nextBeat, root * 2 * motif[slot / 2], .31, .074, 'sine');
        tone(music, nextBeat + .10, root * 2 * motif[slot / 2], .19, .018);
      } else if (slot % 4 === 3) {
        hiss(music, nextBeat, .055, .055, 6500, 2500);
      }
      nextBeat += .145;
      step = (step + 1) % 64;
    }
  }

  function mix() {
    if (!music || !fx) return;
    music.gain.setTargetAtTime(playing && enabled.music ? (speaking ? .13 : .42) : 0, ctx.currentTime, .018);
    fx.gain.setTargetAtTime(enabled.fx ? (speaking ? .20 : .62) : 0, ctx.currentTime, .012);
  }

  function cue(event, heavy = false) {
    if (!enabled.fx || ctx?.state !== 'running' || document.hidden) return;
    const t = ctx.currentTime;
    switch (event) {
      case 'volley':
        fireLaser(t, heavy ? 1.37 : 1.53, heavy ? .28 : .23);
        break;
      case 'shot': fireLaser(t, heavy ? 1.02 : 1.17, .49); break;
      case 'blast':
        hiss(fx, t, heavy ? .67 : .32, heavy ? .36 : .23, 3200, 170);
        tone(fx, t, heavy ? 110 : 145, heavy ? .46 : .23, .19, 'sine', 37);
        break;
      case 'pickup':
        [540, 720, 960].forEach((hz,i) => tone(fx, t + i * .055, hz, .14, .13)); break;
      case 'warning':
        [0, .28, .56].forEach(delay => tone(fx, t + delay, 430, .16, .11, 'triangle', 330)); break;
      case 'damage': tone(fx, t, 175, .24, .18, 'triangle', 65); break;
      case 'clear':
        [392, 494, 587, 784].forEach((hz,i) => tone(fx, t + i * .09, hz, .24, .11)); break;
    }
  }
  return { unlock, tick, cue, enabled,
    duck(active) { speaking = active; mix(); },
    setPlaying(active) {
      playing = active; nextBeat = 0; mix();
    },
    toggle(key) {
      enabled[key] = !enabled[key];
      try { localStorage.setItem('cc-flight-' + key, enabled[key] ? 'on' : 'off'); } catch {}
      unlock(); mix();
    },
    hide() { if (ctx?.state === 'running') ctx.suspend().catch(() => {}); }
  };
}

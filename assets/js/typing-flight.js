/* The canvas is decorative. Vocabulary, input and hit detection stay in the DOM. */
export function createFlightEffects(canvas) {
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const bolts = [], sparks = [], rings = [];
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
  let width = 1, height = 1, cooldown = 0, alternate = false;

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
    const speed = Math.max(620, height * 1.9);
    bolts.push({ x, y, dx: dx / length, dy: dy / length, speed, left: length, color, power });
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

  function tick(ms, aim, extraAims, barrels, muzzle) {
    if (!ctx || !height) return;
    const dt = ms / 1000;
    ctx.clearRect(0, 0, width, height);
    for (const star of stars) {
      if (!reduced.matches) star.y = (star.y + dt * star.speed / height) % 1;
      ctx.fillStyle = star.radius > 1 ? '#c0e9ff99' : '#a2cbff65';
      ctx.fillRect(star.x * width, star.y * height, star.radius, star.radius);
    }
    cooldown -= ms;
    if (cooldown <= 0) {
      cooldown = reduced.matches ? 340 : barrels > 1 ? 118 : 145;
      alternate = !alternate;
      const destX = aim?.x ?? width * .5, destY = aim?.y ?? -14;
      const offset = alternate ? -5 : 5;
      bolt(width * .5 + offset, muzzle, destX, destY, '#59e9ff', false);
      for (let i = 1; i < barrels; i++) {
        const direction = i === 1 ? -1 : 1;
        const sideAim = extraAims[i - 1];
        bolt(width * .5 + direction * 12, muzzle + 4, sideAim?.x ?? destX + direction * 14, sideAim?.y ?? destY, '#c898ff', false);
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i], step = Math.min(b.left, b.speed * dt);
      b.x += b.dx * step; b.y += b.dy * step; b.left -= step;
      const tail = b.power ? 34 : 16;
      ctx.beginPath(); ctx.moveTo(b.x - b.dx * tail, b.y - b.dy * tail); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = b.color; ctx.lineWidth = b.power ? 7 : 4; ctx.globalAlpha = .28; ctx.stroke();
      ctx.lineWidth = b.power ? 2.8 : 1.4; ctx.globalAlpha = .96; ctx.stroke();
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
  }
  return {
    tick, burst,
    hit(x, y, muzzle, boss) {
      bolt(width * .5, muzzle, x, y, '#ffdc88', true);
      burst(x, y, boss ? '#ff90cf' : '#ffc977', boss);
    },
    clear() {
      bolts.length = sparks.length = rings.length = 0;
      cooldown = 0;
      ctx?.clearRect(0, 0, width, height);
    }
  };
}

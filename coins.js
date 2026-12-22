/* Monedas: dibujo (oro y plata), física y sonido. */
const Coins = (() => {
  const METAL = {
    a: { hi: '#fff6d6', lt: '#f3d587', md: '#d9a94a', dk: '#9a6622', ink: '#6b4210', glow: 'rgba(255,246,214,.75)' },
    b: { hi: '#ffffff', lt: '#e6e9ed', md: '#b9c0c9', dk: '#767e89', ink: '#474e58', glow: 'rgba(255,255,255,.85)' }
  };
  const TAU = Math.PI * 2;
  const DPR = () => Math.min(window.devicePixelRatio || 1, 3);

  /* ---------- Dibujo ---------- */

  function conic(g, r, m, stops) {
    const c = g.createConicGradient(-Math.PI / 2, 0, 0);
    stops.forEach(([p, k]) => c.addColorStop(p, m[k]));
    return c;
  }

  // Cuerpo de la moneda, centrado en 0,0. La luz viene siempre de arriba (la ranura).
  function body(g, r, m) {
    const disc = (rad, fill) => { g.beginPath(); g.arc(0, 0, rad, 0, TAU); g.fillStyle = fill; g.fill(); };
    disc(r, conic(g, r, m, [[0, 'hi'], [.12, 'md'], [.24, 'dk'], [.36, 'lt'], [.5, 'dk'], [.64, 'lt'], [.76, 'dk'], [.88, 'md'], [1, 'hi']]));
    // Canto estriado
    const n = Math.round(r * 2.1);
    g.save();
    g.globalAlpha = .4; g.strokeStyle = m.dk; g.lineWidth = r * .07;
    g.setLineDash([TAU * r * .965 / n / 2, TAU * r * .965 / n / 2]);
    g.beginPath(); g.arc(0, 0, r * .965, 0, TAU); g.stroke();
    g.restore();
    // Bisel y cara
    disc(r * .885, m.dk);
    disc(r * .865, conic(g, r, m, [[0, 'lt'], [.1, 'hi'], [.2, 'md'], [.32, 'lt'], [.46, 'md'], [.56, 'lt'], [.7, 'md'], [.84, 'hi'], [.92, 'md'], [1, 'lt']]));
    // Perlas
    if (r > 17) {
      const k = Math.round(r > 60 ? 64 : r * .55 + 16);
      g.fillStyle = m.dk;
      for (let i = 0; i < k; i++) {
        const t = i / k * TAU;
        g.beginPath(); g.arc(Math.cos(t) * r * .765, Math.sin(t) * r * .765, r * .017, 0, TAU); g.fill();
      }
    }
    // Brillo superior y sombra inferior
    let s = g.createLinearGradient(0, -r, 0, r);
    s.addColorStop(0, 'rgba(255,255,255,.42)'); s.addColorStop(.42, 'rgba(255,255,255,0)');
    s.addColorStop(.6, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(40,10,0,.42)');
    disc(r, s);
  }

  // Grabado: hundido, con el filo de abajo iluminado.
  function engrave(g, r, m, text) {
    if (text === '+') {
      const a = r * .34, w = r * .1;
      const plus = (dy, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(-a, dy); g.lineTo(a, dy); g.moveTo(0, dy - a); g.lineTo(0, dy + a); g.stroke(); };
      plus(r * .025, m.glow); plus(0, m.ink);
      return;
    }
    let size = r * .82;
    const font = () => { g.font = `600 ${size}px -apple-system, "SF Pro Display", Inter, system-ui, sans-serif`; };
    font();
    const w = g.measureText(text).width;
    if (w > r * 1.26) { size *= r * 1.26 / w; font(); }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const b = g.measureText(text), y = (b.actualBoundingBoxAscent - b.actualBoundingBoxDescent) / 2;
    g.fillStyle = m.glow; g.fillText(text, 0, y + Math.max(.7, r * .022));
    g.fillStyle = m.ink; g.fillText(text, 0, y);
  }

  function sheet(px) { const c = document.createElement('canvas'); c.width = c.height = px; return c; }

  // Moneda suelta en un <canvas> del documento
  function paint(cv, who, text) {
    const css = cv.clientWidth || parseFloat(getComputedStyle(cv).width) || 100;
    const px = Math.round(css * DPR());
    if (cv.width !== px) cv.width = cv.height = px;
    const g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, px, px);
    g.translate(px / 2, px / 2);
    body(g, px / 2 - 1, METAL[who]);
    if (text) engrave(g, px / 2 - 1, METAL[who], text);
  }

  const cache = new Map();
  function sprite(key, r, draw) {
    const id = key + '|' + r;
    let c = cache.get(id);
    if (!c) {
      if (cache.size > 500) cache.clear();
      const px = Math.ceil(r * 2 * dpr) + 2;
      c = sheet(px);
      const g = c.getContext('2d');
      g.translate(px / 2, px / 2); draw(g, r * dpr);
      cache.set(id, c);
    }
    return c;
  }
  let shade;
  function shadow() {
    if (shade) return shade;
    shade = sheet(128);
    const g = shade.getContext('2d'), s = g.createRadialGradient(64, 64, 34, 64, 64, 64);
    s.addColorStop(0, 'rgba(10,0,3,.62)'); s.addColorStop(1, 'rgba(10,0,3,0)');
    g.fillStyle = s; g.fillRect(0, 0, 128, 128);
    return shade;
  }

  /* ---------- Física ---------- */

  let cv, ctx, W = 0, H = 0, dpr = 1, slotY = 26, pins = [];
  let coins = [], queue = [], grav = { x: 0, y: 1 }, held = null, raf = 0, last = 0, still = 0, nextIn = 0;
  const still0 = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const G = 2600, SUB = 6;

  // Tamaño según el importe (en céntimos)
  const size = c => Math.max(15, Math.min(60, 15 * Math.pow(c / 100, .24)));

  function rescale() {
    const live = coins.filter(k => !k.out).concat(queue);
    const area = live.reduce((s, k) => s + Math.PI * size(k.c) ** 2, 0);
    const s = Math.min(1.12, Math.sqrt(W * H * .34 / (area || 1)));
    live.forEach(k => { k.tr = Math.max(9, size(k.c) * s); });
  }

  function layout(el, slot, buttons) {
    cv = el; ctx = cv.getContext('2d');
    const box = cv.getBoundingClientRect();
    W = box.width; H = box.height; dpr = DPR();
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cache.clear();
    slotY = slot;
    pins = buttons.map(b => { const r = b.getBoundingClientRect(); return { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2, r: r.width / 2 + 3 }; });
    rescale(); wake();
  }

  function make(d) {
    return { id: d.id, who: d.who, c: d.c, text: d.text, x: W / 2, y: 0, vx: 0, vy: 0, r: 0, tr: 20, a: 0, w: 0, a0: (Math.random() - .5) * .7, age: 0 };
  }

  // Deja en la hucha exactamente estas monedas. how: 'rain' (al abrir) o 'slot' (por la ranura)
  function set(list, how) {
    const want = new Map(list.map(d => [d.id, d]));
    for (const k of coins) {
      const d = want.get(k.id);
      if (!d) { if (!k.out) { k.out = 1; k.age = 0; if (held && held.k === k) held = null; } continue; }
      if (k.out) { k.out = 0; k.in = 0; }
      k.c = d.c; k.text = d.text; want.delete(k.id);
    }
    queue = queue.filter(k => { const d = want.get(k.id); if (d) { k.c = d.c; k.text = d.text; want.delete(k.id); } return d; });
    const fresh = [...want.values()].map(make);
    if (how === 'slot') queue.push(...fresh);
    else coins.push(...fresh);
    rescale();
    if (how !== 'slot') fresh.forEach((k, i) => {
      k.r = k.tr; k.x = k.r + Math.random() * (W - 2 * k.r); k.y = -k.r - i * 26; k.rain = 1; k.a = Math.random() * 6;
    });
    if (still0) { for (let i = 0; i < 700; i++) frame(1 / 60); draw(); }
    wake();
  }

  function contact(list, i, j, nx, ny, vn, mu) { list.push(i, j, nx, ny, vn, mu); }

  function sub(h, hits) {
    const n = coins.length, con = [];
    for (const k of coins) {
      if (k.out) continue;
      if (held && held.k === k) { k.vx = (held.x - k.x) * 16; k.vy = (held.y - k.y) * 16; }
      else { k.vx += grav.x * G * h; k.vy += grav.y * G * h; }
      const v = Math.hypot(k.vx, k.vy);
      if (v > 2600) { k.vx *= 2600 / v; k.vy *= 2600 / v; }
      if (v < 16) { k.vx *= .9; k.vy *= .9; }
      k.qx = k.vx; k.qy = k.vy; k.px = k.x; k.py = k.y;
      k.x += k.vx * h; k.y += k.vy * h;
      if (k.in) k.x = k.ix;
    }
    for (let i = 0; i < n; i++) {
      const a = coins[i]; if (a.out) continue;
      for (let j = i + 1; j < n; j++) {
        const b = coins[j]; if (b.out) continue;
        const dx = a.x - b.x, dy = a.y - b.y, R = a.r + b.r, d2 = dx * dx + dy * dy;
        if (d2 >= R * R || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, ma = 1 / (a.r * a.r), mb = 1 / (b.r * b.r), p = (R - d) / (ma + mb);
        contact(con, a, b, nx, ny, (a.qx - b.qx) * nx + (a.qy - b.qy) * ny, .16);
        a.x += nx * p * ma; a.y += ny * p * ma; b.x -= nx * p * mb; b.y -= ny * p * mb;
      }
    }
    for (const k of coins) {
      if (k.out) continue;
      for (const s of pins) {
        const dx = k.x - s.x, dy = k.y - s.y, R = k.r + s.r, d = Math.hypot(dx, dy) || 1;
        if (d < R) { const nx = dx / d, ny = dy / d; contact(con, k, null, nx, ny, k.qx * nx + k.qy * ny, .1); k.x = s.x + nx * R; k.y = s.y + ny * R; }
      }
      if (k.x < k.r) { contact(con, k, null, 1, 0, k.qx, .05); k.x = k.r; }
      if (k.x > W - k.r) { contact(con, k, null, -1, 0, -k.qx, .05); k.x = W - k.r; }
      if (k.y > H - k.r) { contact(con, k, null, 0, -1, -k.qy, .2); k.y = H - k.r; }
      if (!k.in && !k.rain && k.y < slotY + 10 + k.r) { contact(con, k, null, 0, 1, k.qy, .1); k.y = slotY + 10 + k.r; }
      k.vx = (k.x - k.px) / h; k.vy = (k.y - k.py) / h;
      if (k.in && k.y - k.r > slotY) { k.in = 0; k.vx = (Math.random() - .5) * 170; }
      if (k.rain && k.y > slotY + 12 + k.r) k.rain = 0;
    }
    for (let i = 0; i < con.length; i += 6) {
      const a = con[i], b = con[i + 1], nx = con[i + 2], ny = con[i + 3], q = con[i + 4], mu = con[i + 5];
      const rvx = a.vx - (b ? b.vx : 0), rvy = a.vy - (b ? b.vy : 0), vn = rvx * nx + rvy * ny, tx = -ny, ty = nx, vt = rvx * tx + rvy * ty;
      const dn = (q < -130 ? -q * .24 : 0) - vn, dt = -vt * mu;
      const ma = 1 / (a.r * a.r), mb = b ? 1 / (b.r * b.r) : 0, s = 1 / (ma + mb);
      const ix = (nx * dn + tx * dt) * s, iy = (ny * dn + ty * dt) * s;
      a.vx += ix * ma; a.vy += iy * ma;
      if (Math.abs(vt) > 40) a.w += ((vt / a.r) - a.w) * .12;
      if (b) { b.vx -= ix * mb; b.vy -= iy * mb; if (Math.abs(vt) > 40) b.w += ((vt / b.r) - b.w) * .12; }
      if (q < -230 && (a.snd > 0 || (b && b.snd > 0))) hits.push([-q, Math.min(a.r, b ? b.r : 99)]);
    }
  }

  function frame(dt) {
    let move = 0;
    const hits = [];
    if (queue.length && (nextIn -= dt) <= 0) {
      const k = queue.shift();
      k.r = k.tr; k.ix = k.x = W / 2 + (Math.random() * 2 - 1) * Math.max(3, 64 - k.r); k.y = slotY - k.r; k.in = 1; k.vy = 60; k.snd = 1.6; k.a = k.a0;
      coins.push(k); nextIn = .3;
    }
    coins.forEach(k => { k.fx = k.x; k.fy = k.y; if (k.snd > 0) k.snd -= dt; if (!k.out && Math.abs(k.tr - k.r) > .05) { k.r += (k.tr - k.r) * .12; move = 9; } });
    for (let i = 0; i < SUB; i++) sub(dt / SUB, hits);
    for (const k of coins) {
      if (k.out) { // Sale por la ranura
        k.age += dt; move = 9;
        const t = Math.min(1, k.age / .5), e = t * t;
        if (k.age - dt <= 0) { k.ox = k.x; k.oy = k.y; }
        k.x = k.ox + (W / 2 - k.ox) * Math.min(1, t * 1.25); k.y = k.oy + (slotY - k.r * 1.1 - k.oy) * e;
        k.a += (0 - k.a) * .2;
        continue;
      }
      // Tienden a quedarse del derecho, para que se lea el número
      k.a = ((k.a + Math.PI) % TAU + TAU) % TAU - Math.PI;
      k.w += (k.a0 - k.a) * 26 * dt; k.w *= 1 - 5 * dt; k.a += k.w * dt;
      move = Math.max(move, Math.abs(k.x - k.fx), Math.abs(k.y - k.fy), Math.abs(k.a0 - k.a) > .04 || Math.abs(k.w) > .1 ? 1 : 0);
    }
    coins = coins.filter(k => !(k.out && k.age >= .5));
    if (hits.length) { hits.sort((a, b) => b[0] - a[0]); clink(hits[0][0], hits[0][1]); }
    still = move < .16 && !queue.length && !held ? still + 1 : 0;
  }

  function draw() {
    const g = ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const sh = shadow();
    for (const k of coins) if (!k.in && !k.out) { const s = k.r * 2.62; g.drawImage(sh, k.x - s / 2, k.y - s / 2 + k.r * .16, s, s); }
    for (const k of coins) {
      const thru = k.in || k.out;
      if (thru) { g.save(); g.beginPath(); g.rect(0, slotY, W, H); g.clip(); }
      const q = Math.max(8, Math.round(k.tr)), s = k.r * 2, m = METAL[k.who];
      g.drawImage(sprite(k.who, q, (c, r) => body(c, r, m)), k.x - k.r, k.y - k.r, s, s);
      if (k.r > 10) {
        g.save(); g.translate(k.x, k.y); g.rotate(k.a);
        g.drawImage(sprite(k.who + k.text, q, (c, r) => engrave(c, r, m, k.text)), -k.r, -k.r, s, s);
        g.restore();
      }
      if (thru) g.restore();
    }
  }

  function loop(t) {
    const dt = Math.min(.033, (t - last) / 1000 || .016); last = t;
    if (W) { frame(dt); draw(); }
    raf = still > 40 ? 0 : requestAnimationFrame(loop);
  }
  function wake() { still = 0; if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });

  function gravity(x, y) {
    if (Math.hypot(x - grav.x, y - grav.y) < .045) return;
    grav = { x, y }; wake();
  }

  const at = (x, y) => coins.find(k => !k.out && Math.hypot(k.x - x, k.y - y) <= k.r);
  function hold(k, x, y) { held = k ? { k, x, y } : null; wake(); }

  /* ---------- Sonido ---------- */

  let ac, lastHit = 0, mute = false;
  function unlock() {
    if (mute) return;
    try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { /* sin audio */ }
  }
  function clink(v, r) {
    if (mute || !ac || ac.state !== 'running' || document.hidden) return;
    const t = ac.currentTime; if (t - lastHit < .045) return; lastHit = t;
    const vol = Math.min(1, v / 1300) ** 1.4 * .16, f = 2500 * Math.pow(26 / Math.max(12, r), .55) * (1 + Math.random() * .06);
    [[1, 1, .42], [1.51, .6, .3], [2.27, .42, .2], [3.18, .2, .12]].forEach(([m, a, d]) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f * m; g.gain.setValueAtTime(vol * a, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d);
    });
  }

  return {
    paint, layout, set, gravity, at, hold, wake, unlock,
    sound(on) { mute = !on; if (on) unlock(); },
    get slotY() { return slotY; },
    debug: () => ({ n: coins.length, q: queue.length, still, raf, coins: coins.map(k => [k.id, Math.round(k.x), Math.round(k.y), Math.round(k.r)]) })
  };
})();

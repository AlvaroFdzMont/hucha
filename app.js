/* Hucha para dos. Los importes van siempre en céntimos. */
(() => {
  const $ = s => document.querySelector(s);
  const DB = window.HUCHA_DB;
  const KEY = 'hucha';
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin I, O, 0, 1
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* no vibra */ } };
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const icon = n => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;

  /* ---------- Estado ---------- */

  const blank = () => ({ code: '', me: '', data: { p: {}, m: {} }, out: [], synced: false, sound: true, tilt: false, tip: false });
  let S = blank();
  try { S = Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* vacío */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* sin sitio */ } };

  function put(root, path, val) {
    const ks = path.split('/').filter(Boolean), last = ks.pop();
    let o = root;
    for (const k of ks) o = o[k] && typeof o[k] === 'object' ? o[k] : (o[k] = {});
    if (val === null) delete o[last]; else o[last] = val;
  }

  // Lo que se ve = lo del servidor + lo que aún no ha salido de este móvil
  function view() {
    const v = JSON.parse(JSON.stringify(S.data));
    v.p = v.p || {}; v.m = v.m || {};
    S.out.forEach(o => put(v, o.path, o.val));
    return v;
  }
  let V = view();

  const name = w => (V.p[w] && V.p[w].n) || (w === S.me ? 'Yo' : 'Mi pareja');
  const moves = () => Object.entries(V.m).map(([id, m]) => ({ id, ...m })).filter(m => Number.isFinite(m.c) && (m.w === 'a' || m.w === 'b')).sort((x, y) => x.t - y.t || (x.id < y.id ? -1 : 1));

  const nf = (c, d) => new Intl.NumberFormat('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: true, minimumGroupingDigits: 1 }).format(c / 100).replace(/^(-?\d)(\d{3})(?=,|$)/, '$1.$2');
  const num = c => nf(c, c % 100 ? 2 : 0).replace('-', '−');
  const eur = c => num(c) + ' €';
  const sign = c => (c > 0 ? '+' : '') + eur(c);

  function sums() {
    const n = { a: 0, b: 0 };
    moves().forEach(m => { n[m.w] += m.c; });
    return { ...n, total: n.a + n.b };
  }

  // Monedas que quedan dentro: lo sacado se lleva primero las más antiguas. Suman el total.
  function pile() {
    const box = { a: [], b: [] }, all = moves();
    all.forEach(m => { if (m.c > 0) box[m.w].push({ id: m.id, who: m.w, c: m.c, t: m.t }); });
    const take = (w, c) => { while (c > 0 && box[w].length) { const k = box[w][0], x = Math.min(c, k.c); k.c -= x; c -= x; if (!k.c) box[w].shift(); } return c; };
    all.forEach(m => { if (m.c < 0) { const rest = take(m.w, -m.c); if (rest) take(m.w === 'a' ? 'b' : 'a', rest); } });
    let list = [...box.a, ...box.b].sort((x, y) => x.t - y.t);
    if (list.length > 56) { // Las viejas se funden en una por persona
      const old = list.slice(0, list.length - 52); list = list.slice(-52);
      ['b', 'a'].forEach(w => { const c = old.filter(k => k.who === w).reduce((s, k) => s + k.c, 0); if (c) list.unshift({ id: 'old-' + w, who: w, c }); });
    }
    list.forEach(k => { k.text = num(k.c); });
    return list;
  }

  /* ---------- Sincronización (Firebase Realtime Database, sin librerías) ---------- */

  let es, online = navigator.onLine, retry, busy = false;

  function setOnline(v) { if (v !== online) { online = v; paintSum(); } }

  function connect() {
    clearTimeout(retry);
    if (es) es.close();
    if (!S.code || !DB) return;
    es = new EventSource(`${DB}/h/${S.code}.json`);
    const on = kind => e => {
      const { path, data } = JSON.parse(e.data);
      setOnline(true);
      receive(kind, path, data);
      flush();
    };
    es.addEventListener('put', on('put'));
    es.addEventListener('patch', on('patch'));
    es.onerror = () => { setOnline(false); if (es.readyState === 2) { clearTimeout(retry); retry = setTimeout(connect, 4000); } };
  }

  function receive(kind, path, data) {
    const before = V;
    if (path === '/' && kind === 'put') {
      if (!data) return; // nunca vaciar el móvil por una respuesta vacía
      S.data = { p: data.p || {}, m: data.m || {} };
    } else if (kind === 'patch') Object.entries(data || {}).forEach(([k, v]) => put(S.data, path + '/' + k, v));
    else put(S.data, path, data);
    const first = !S.synced; S.synced = true;
    changed(before, first ? 'rain' : 'slot', !first);
  }

  async function flush() {
    if (busy || !S.code || !DB) return; // sin base de datos, todo espera en el móvil
    busy = true;
    while (S.out.length) {
      const o = S.out[0];
      let r;
      try { r = await fetch(`${DB}/h/${S.code}/${o.path}.json`, { method: 'PUT', body: JSON.stringify(o.val) }); }
      catch (e) { setOnline(false); break; }
      if (r.status >= 500 || r.status === 429) break;
      if (r.ok) put(S.data, o.path, o.val);
      S.out.shift(); save();
      if (!r.ok) { const b = V; V = view(); changed(b, 'slot', false); isle({ text: 'No se ha podido guardar' }); }
      else setOnline(true);
    }
    busy = false; paintSum();
  }

  function write(path, val) {
    const before = V;
    S.out.push({ path, val });
    changed(before, 'slot', false);
    flush();
  }

  // Repinta y, si algo viene del otro móvil, lo cuenta en la ranura
  function changed(before, how, tell) {
    V = view(); save();
    if ($('#dock').hidden) return;
    paintSum(); Coins.set(pile(), how);
    if (tell) {
      const news = { a: 0, b: 0 };
      Object.entries(V.m).forEach(([id, m]) => { if (!before.m[id]) news[m.w] += m.c; });
      ['a', 'b'].forEach(w => { if (news[w]) { isle({ who: w, text: name(w), sum: news[w] }); buzz([12, 60, 18]); } });
      if (!before.p.b && V.p.b && S.me === 'a') isle({ who: 'b', text: name('b') + ' está dentro' });
    }
    if ($('#s-list').classList.contains('on')) paintList();
  }

  addEventListener('online', () => { connect(); flush(); });
  addEventListener('offline', () => setOnline(false));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) { connect(); flush(); } });
  setInterval(() => { if (S.out.length && navigator.onLine) flush(); }, 15000);

  /* ---------- La ranura habla ---------- */

  const says = []; let saying = null;
  function isle(msg) {
    const same = msg.sum && says.find(m => m.sum && m.who === msg.who); // varias seguidas, un solo aviso
    if (same) same.sum += msg.sum; else says.push(msg);
    if (!saying) sayNext();
  }
  function sayNext() {
    saying = says.shift();
    if (!saying) return;
    const { who, text, sum, action, run } = saying, amount = sum && sign(sum);
    $('#isle').innerHTML = `${who ? '<canvas></canvas>' : ''}<b class="${who ? '' : 'nocoin'}">${esc(text)}</b>${amount ? `<em>${amount}</em>` : ''}${action ? `<button>${action}</button>` : ''}`;
    if (who) Coins.paint($('#isle canvas'), who, name(who)[0].toUpperCase());
    let t;
    const close = () => { clearTimeout(t); $('#slot').classList.remove('open'); setTimeout(sayNext, 520); };
    if (action) $('#isle button').onclick = () => { run(); close(); };
    requestAnimationFrame(() => $('#slot').classList.add('open'));
    t = setTimeout(close, action ? 4600 : 2900);
  }

  /* ---------- Total ---------- */

  let shown = null, tween;
  function paintSum() {
    const s = sums();
    $('#stage').classList.toggle('off', !online);
    $('#split').innerHTML = ['a', 'b'].filter(w => V.p[w]).map(w => `<span><i class="dot ${w}"></i>${esc(name(w))} <b>${num(s[w])}</b></span>`).join('') +
      (DB && (!online || S.out.length) ? `<span title="Sin conexión" aria-label="Sin conexión">${icon('off')}</span>` : '');
    if (shown === s.total) return;
    const from = shown === null ? s.total : shown, t0 = performance.now();
    shown = s.total; cancelAnimationFrame(tween);
    const cents = s.total % 100 !== 0;
    const step = t => {
      const k = Math.min(1, (t - t0) / 700), v = Math.round(from + (s.total - from) * (1 - (1 - k) ** 4));
      drawTotal(k < 1 ? v : s.total, cents);
      if (k < 1) tween = requestAnimationFrame(step);
    };
    drawTotal(from, cents);
    if (from !== s.total) { tween = requestAnimationFrame(step); setTimeout(() => drawTotal(shown, shown % 100 !== 0), 800); }
  }
  function drawTotal(c, cents) {
    const neg = c < 0 ? '−' : '', a = Math.abs(c), el = $('#total');
    const whole = nf(cents ? a - a % 100 : Math.round(a / 100) * 100, 0);
    el.innerHTML = `${neg}${whole}<small>${cents ? ',' + String(a % 100).padStart(2, '0') : ''} €</small>`;
    el.style.fontSize = '';
    const max = $('#stage').clientWidth - 48, w = el.offsetWidth;
    if (w > max) el.style.fontSize = 92 * max / w + 'px';
  }

  /* ---------- Hojas (con el botón Atrás de Android) ---------- */

  let open = null;
  function show(el) {
    if (open) { open.classList.remove('on'); open = el; }
    else { open = el; history.pushState({ hoja: 1 }, ''); }
    el.style.transform = '';
    el.classList.add('on'); $('#veil').classList.toggle('on', el.id !== 'card');
  }
  function hide() { if (open) history.back(); }
  addEventListener('popstate', () => {
    if (!open) return;
    if (document.activeElement) document.activeElement.blur();
    open.style.transform = ''; open.classList.remove('on', 'drag'); $('#veil').classList.remove('on'); open = null;
  });
  $('#veil').onclick = hide;
  addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  document.querySelectorAll('.grab').forEach(g => {
    const sheet = g.parentElement; let y0 = null, dy = 0, t0 = 0;
    g.onpointerdown = e => { y0 = e.clientY; dy = 0; t0 = e.timeStamp; g.setPointerCapture(e.pointerId); sheet.classList.add('drag'); };
    g.onpointermove = e => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); sheet.style.transform = `translateY(${dy}px)`; };
    g.onpointerup = g.onpointercancel = e => {
      if (y0 === null) return; y0 = null; sheet.classList.remove('drag');
      if (dy > 110 || dy / (e.timeStamp - t0 + 1) > .6) hide(); else sheet.style.transform = '';
    };
  });

  /* ---------- Meter y sacar ---------- */

  let A = { mode: 1, who: 'a', txt: '' };
  const cents = () => { const [i, d = ''] = A.txt.split(','); return (parseInt(i || '0', 10) * 100) + parseInt((d + '00').slice(0, 2), 10); };
  const typed = () => {
    if (!A.txt) return '0';
    const [i, d] = A.txt.split(',');
    return nf(parseInt(i || '0', 10) * 100, 0) + (d === undefined ? '' : ',' + d);
  };

  $('#chips').innerHTML = [5, 10, 20, 50, 100].map(n => `<button data-n="${n}">${n}</button>`).join('');
  $('#keys').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, ',', 0].map(k => `<button data-k="${k}">${k}</button>`).join('') + `<button data-k="del" aria-label="Borrar">${icon('del')}</button>`;

  function paintAdd() {
    const c = cents(), out = A.mode < 0;
    Coins.paint($('#face canvas'), A.who, (out && c ? '−' : '') + typed());
    $('#who span').textContent = name(A.who);
    $('#who').style.visibility = $('#who').disabled ? 'hidden' : '';
    $('#chips').classList.toggle('b', A.who === 'b');
    $('#mode').classList.toggle('r', out);
    const ok = $('#ok');
    ok.classList.toggle('b', A.who === 'b');
    ok.textContent = out ? 'Sacar' : 'Meter';
    ok.disabled = !c;
  }
  function bump(cls) { const f = $('#face'); f.classList.remove('bump', 'no'); void f.offsetWidth; f.classList.add(cls); }

  $('#b-add').onclick = () => { A = { mode: 1, who: S.me, txt: '' }; $('#note').value = ''; buzz(8); show($('#s-add')); paintAdd(); };
  $('#mode').onclick = e => { const b = e.target.closest('button'); if (b) { A.mode = +b.dataset.m; paintAdd(); } };
  $('#chips').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const c = cents() + b.dataset.n * 100;
    if (c > 9999999) return bump('no');
    A.txt = c % 100 ? `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}` : String(c / 100);
    buzz(8); paintAdd(); bump('bump');
  };
  $('#keys').onclick = e => { const b = e.target.closest('button'); if (b) key(b.dataset.k); };
  function key(k) {
    const [i, d] = A.txt.split(',');
    if (k === 'del') A.txt = A.txt.slice(0, -1);
    else if (k === ',') { if (d === undefined) A.txt = (i || '0') + ','; }
    else if (d !== undefined ? d.length >= 2 : i.length >= 5) return bump('no');
    else A.txt = A.txt === '0' ? k : A.txt + k;
    buzz(6); paintAdd();
  }
  addEventListener('keydown', e => {
    if (open !== $('#s-add') || document.activeElement === $('#note')) return;
    if (/^\d$/.test(e.key)) key(e.key);
    else if (e.key === ',' || e.key === '.') key(',');
    else if (e.key === 'Backspace') key('del');
    else if (e.key === 'Enter' && !$('#ok').disabled) { e.preventDefault(); $('#ok').click(); }
  });
  $('#note').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };

  const flip = () => {
    const f = $('#face'); f.classList.add('flip'); buzz(8);
    setTimeout(() => { A.who = A.who === 'a' ? 'b' : 'a'; paintAdd(); f.classList.remove('flip'); }, 220);
  };
  $('#who').onclick = $('#face').onclick = flip;

  $('#ok').onclick = () => {
    const c = cents(); if (!c) return;
    if (A.mode < 0 && c > sums().total) { bump('no'); buzz([20, 40, 20]); return isle({ text: 'Solo hay ' + eur(Math.max(0, sums().total)) }); }
    const n = $('#note').value.trim().slice(0, 40), t = Date.now();
    const id = t.toString(36) + rnd(5).toLowerCase();
    const m = { w: A.who, c: c * A.mode, t }; if (n) m.n = n;
    buzz(14);
    if (A.mode > 0) launch();
    hide();
    setTimeout(() => write('m/' + id, m), A.mode > 0 ? 430 : 260);
  };

  // La moneda vuela del teclado a la ranura
  function launch() {
    const src = $('#face canvas'), r = src.getBoundingClientRect(), s = $('#slot').getBoundingClientRect();
    if (!src.animate) return;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.className = 'fly';
    c.getContext('2d').drawImage(src, 0, 0);
    Object.assign(c.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    document.body.append(c);
    const dx = s.left + s.width / 2 - r.left - r.width / 2, dy = s.top - r.top - r.height / 2;
    c.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${dx * .6}px, ${dy * .75}px) scale(.62) rotateX(30deg)`, opacity: 1, offset: .7 },
      { transform: `translate(${dx}px, ${dy}px) scale(.42) rotateX(84deg)`, opacity: .2 }
    ], { duration: 430, easing: 'cubic-bezier(.45,.05,.55,.95)', fill: 'forwards' });
    setTimeout(() => c.remove(), 430);
  }

  /* ---------- Movimientos ---------- */

  const day = t => {
    const d = new Date(t), h = new Date(), y = new Date(); y.setDate(h.getDate() - 1);
    const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === h.toDateString()) return 'Hoy, ' + hm;
    if (d.toDateString() === y.toDateString()) return 'Ayer, ' + hm;
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', ...(d.getFullYear() !== h.getFullYear() && { year: 'numeric' }) });
  };

  function paintList() {
    const by = new Map();
    moves().reverse().forEach(m => {
      const d = new Date(m.t), k = d.getFullYear() * 12 + d.getMonth();
      if (!by.has(k)) by.set(k, { d, list: [], sum: 0 });
      const g = by.get(k); g.list.push(m); g.sum += m.c;
    });
    $('#list').innerHTML = [...by.values()].map(g => {
      const mes = g.d.toLocaleDateString('es-ES', { month: 'long', ...(g.d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
      return `<div class="month"><span>${mes[0].toUpperCase() + mes.slice(1)}</span><span>${sign(g.sum)}</span></div><div class="group">` +
        g.list.map(m => `<button class="row" data-id="${esc(m.id)}"><i class="dot ${m.w}"></i><span class="t"><b>${esc(m.n || name(m.w))}</b><small>${m.n ? esc(name(m.w)) + ' · ' : ''}${day(m.t)}</small></span><em class="${m.c < 0 ? 'neg' : ''}">${sign(m.c)}</em></button>`).join('') + '</div>';
    }).join('') || '<p class="empty">Aún está vacía</p>';
  }
  $('#b-list').onclick = () => { paintList(); $('#list').scrollTop = 0; show($('#s-list')); };
  $('#list').onclick = e => { const r = e.target.closest('[data-id]'); if (r) card(r.dataset.id); };

  function card(id) {
    const m = V.m[id]; if (!m) return;
    $('#card').innerHTML = `<canvas></canvas><h2>${esc(name(m.w))}</h2>${m.n ? `<p class="note">${esc(m.n)}</p>` : ''}<p>${day(m.t)}</p><button aria-label="Eliminar">${icon('trash')}</button>`;
    show($('#card'));
    Coins.paint($('#card canvas'), m.w, num(m.c));
    $('#card button').onclick = () => {
      hide(); buzz(12);
      setTimeout(() => {
        const keep = { ...m };
        write('m/' + id, null);
        isle({ text: 'Eliminado', action: 'Deshacer', run: () => write('m/' + id, keep) });
      }, 260);
    };
  }
  $('#card').onclick = e => { if (!e.target.closest('button')) hide(); };

  /* ---------- Opciones ---------- */

  const pretty = c => c.match(/.{1,4}/g).join('-');
  const link = () => location.origin + location.pathname + '#' + S.code;
  let installer = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; });

  async function invite() {
    const data = { title: 'Hucha', text: 'Nuestra hucha', url: link() };
    try { if (navigator.share) return await navigator.share(data); } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(link()); isle({ text: 'Enlace copiado' }); } catch (e) { prompt('', link()); }
  }

  function install() {
    if (installer) { installer.prompt(); installer.userChoice.finally(() => { installer = null; }); return; }
    $('#more').innerHTML = `<div class="group">` + (iOS
      ? `<div class="row">${icon('share')}<span class="t"><b>Compartir</b></span></div><div class="row">${icon('plus')}<span class="t"><b>Añadir a pantalla de inicio</b></span></div>`
      : `<div class="row">${icon('more')}<span class="t"><b>Menú del navegador</b></span></div><div class="row">${icon('plus')}<span class="t"><b>Instalar aplicación</b></span></div>`) + '</div>';
    show($('#s-more'));
  }

  function paintMore() {
    const tiltable = iOS && window.DeviceMotionEvent && DeviceMotionEvent.requestPermission;
    $('#more').innerHTML = `
      <div class="group">${['a', 'b'].filter(w => V.p[w]).map(w => `<label class="row"><i class="dot ${w}"></i><input data-w="${w}" maxlength="16" value="${esc(name(w))}" aria-label="Nombre" autocomplete="off" enterkeyhint="done"></label>`).join('')}</div>
      <div class="group"><button class="row" id="o-inv">${icon('share')}<span class="t"><b>Invitar</b></span><code>${pretty(S.code)}</code></button>
      ${standalone ? '' : `<button class="row" id="o-ins">${icon('plus')}<span class="t"><b>Instalar</b></span></button>`}</div>
      <div class="group"><button class="row" id="o-snd" role="switch" aria-checked="${S.sound}"><span class="t">Sonido</span><i class="sw"></i></button>
      ${tiltable ? `<button class="row" id="o-tilt" role="switch" aria-checked="${S.tilt}"><span class="t">Inclinar</span><i class="sw"></i></button>` : ''}</div>
      <div class="group"><button class="row bad" id="o-out"><span class="t">Salir</span></button></div>`;
    $('#more').querySelectorAll('input').forEach(i => {
      i.onchange = () => { const v = i.value.trim().slice(0, 16); if (v && v !== name(i.dataset.w)) write(`p/${i.dataset.w}/n`, v); else i.value = name(i.dataset.w); };
      i.onkeydown = e => { if (e.key === 'Enter') i.blur(); };
    });
    $('#o-inv').onclick = invite;
    if ($('#o-ins')) $('#o-ins').onclick = install;
    $('#o-snd').onclick = e => { S.sound = !S.sound; save(); Coins.sound(S.sound); e.currentTarget.setAttribute('aria-checked', S.sound); };
    if ($('#o-tilt')) $('#o-tilt').onclick = async e => {
      const b = e.currentTarget;
      S.tilt = !S.tilt && await tilt(); if (!S.tilt) Coins.gravity(0, 1);
      save(); b.setAttribute('aria-checked', S.tilt);
    };
    let sure = false;
    $('#o-out').onclick = e => {
      if (S.out.length) return isle({ text: 'Falta por guardar' });
      if (!sure) { sure = true; e.currentTarget.firstElementChild.textContent = 'Salir de esta hucha en este móvil'; return; }
      if (es) es.close();
      localStorage.removeItem(KEY); location.replace(location.pathname);
    };
  }
  $('#b-more').onclick = () => { paintMore(); show($('#s-more')); };

  /* ---------- Tocar, arrastrar e inclinar ---------- */

  const cv = $('#pile'); let P = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.onpointerdown = e => { const [x, y] = pos(e); P = { x, y, k: Coins.at(x, y), t: e.timeStamp }; if (P.k) cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!P || !P.k) return; const [x, y] = pos(e); if (P.drag || Math.hypot(x - P.x, y - P.y) > 8) { P.drag = true; Coins.hold(P.k, x, y); } };
  cv.onpointerup = cv.onpointercancel = e => {
    if (!P) return; const p = P; P = null;
    if (p.drag) return Coins.hold(null);
    if (e.type !== 'pointerup' || $('#dock').hidden) return;
    if (p.k) { buzz(8); return V.m[p.k.id] ? card(p.k.id) : $('#b-list').click(); }
    const r = $('#sum').getBoundingClientRect();
    if (e.clientY > r.top && e.clientY < r.bottom) $('#b-list').click();
  };
  addEventListener('pointerdown', () => Coins.unlock(), true);

  async function tilt() {
    try {
      if (DeviceMotionEvent.requestPermission && await DeviceMotionEvent.requestPermission() !== 'granted') return false;
      addEventListener('devicemotion', e => {
        const a = e.accelerationIncludingGravity; if (!a || a.x === null || (iOS && !S.tilt)) return;
        const s = iOS ? -1 : 1;
        Coins.gravity(Math.max(-1.2, Math.min(1.2, -a.x * s / 9.8)), Math.max(.35, Math.min(1.6, a.y * s / 9.8)));
      });
      return true;
    } catch (e) { return false; }
  }

  /* ---------- Entrada ---------- */

  function rnd(n) { return [...crypto.getRandomValues(new Uint8Array(n))].map(b => ABC[b % 32]).join(''); }
  const clean = s => s.toUpperCase().replace(/^.*#/, '').replace(/[^A-Z0-9]/g, '');
  const good = c => /^[A-HJ-NP-Z2-9]{12}$/.test(c);

  function screen(html) { const i = $('#intro'); i.hidden = false; i.innerHTML = html; i.querySelectorAll('canvas').forEach(c => Coins.paint(c, c.dataset.w, c.dataset.t || '')); return i; }
  const back = `<button class="back" aria-label="Atrás">${icon('go')}</button>`;

  function welcome() {
    const i = screen(`<div class="duo"><canvas data-w="a" data-t="1"></canvas><canvas data-w="b" data-t="1"></canvas></div><h1>Una hucha para dos</h1><button class="cta" id="w-new">Crear</button><button class="cta ghost" id="w-join">Tengo un código</button>`);
    i.querySelector('#w-new').onclick = () => askName('a', rnd(12));
    i.querySelector('#w-join').onclick = askCode;
  }

  function askCode() {
    const i = screen(`${back}<h1>Código</h1><p class="err" role="alert"></p><input class="code" maxlength="90" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Código" placeholder="XXXX-XXXX-XXXX"><button class="cta">Entrar</button>`);
    const f = i.querySelector('input'), b = i.querySelector('.cta');
    i.querySelector('.back').onclick = welcome;
    f.focus();
    b.onclick = async () => {
      const c = clean(f.value);
      if (!good(c)) { i.querySelector('.err').textContent = 'Revisa el código'; return; }
      b.disabled = true;
      const e = await join(c); b.disabled = false;
      if (e) i.querySelector('.err').textContent = e;
    };
    f.onkeydown = e => { if (e.key === 'Enter') b.click(); };
  }

  // Devuelve un texto si no se ha podido entrar
  async function join(code) {
    let p;
    try { const r = await fetch(`${DB}/h/${code}/p.json`); if (!r.ok) throw 0; p = await r.json(); }
    catch (e) { return 'Sin conexión'; }
    if (!p || !p.a) return 'Esa hucha no existe';
    if (!p.b) { askName('b', code, p); return; }
    const i = screen(`<h1>¿Quién eres?</h1><div class="pick">${['a', 'b'].map(w => `<button data-p="${w}"><canvas data-w="${w}" data-t="${esc(p[w].n[0].toUpperCase())}"></canvas>${esc(p[w].n)}</button>`).join('')}</div>`);
    i.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => { begin(code, b.dataset.p, p); start(); }; });
  }

  function askName(w, code, p) {
    const i = screen(`${back}<div class="duo" style="grid-template-columns:auto"><canvas data-w="${w}" style="margin:0"></canvas></div><h1>¿Cómo te llamas?</h1><input maxlength="16" autocomplete="off" autocapitalize="words" aria-label="Tu nombre" enterkeyhint="done"><button class="cta ${w}" disabled>Seguir</button>`);
    const f = i.querySelector('input'), b = i.querySelector('.cta');
    i.querySelector('.back').onclick = welcome;
    f.oninput = () => { const v = f.value.trim(); b.disabled = !v; Coins.paint(i.querySelector('canvas'), w, v ? v[0].toUpperCase() : ''); };
    f.onkeydown = e => { if (e.key === 'Enter' && !b.disabled) b.click(); };
    b.onclick = () => {
      f.blur();
      begin(code, w, p);
      S.out.push({ path: `p/${w}/n`, val: f.value.trim().slice(0, 16) }); V = view(); save();
      if (w === 'b') return start();
      flush();
      const j = screen(`<div class="duo"><canvas data-w="a" data-t="${esc(name('a')[0].toUpperCase())}"></canvas><canvas data-w="b" data-t="?"></canvas></div><h1>Invita a tu pareja</h1><p class="big">${pretty(code)}</p><button class="cta">Enviar</button><button class="cta ghost">Entrar</button>`);
      const [x, y] = j.querySelectorAll('.cta'); x.onclick = invite; y.onclick = start;
    };
  }

  function begin(code, me, p) {
    S = Object.assign(blank(), { code, me, data: { p: p || {}, m: {} }, sound: S.sound });
    V = view(); save();
    history.replaceState(null, '', '#' + code); // en iPhone el icono guarda esta dirección
  }

  function start() {
    $('#intro').hidden = true; $('#sum').hidden = false; $('#dock').hidden = false;
    fit(); paintSum(); Coins.set(pile(), 'rain');
    connect(); flush();
    if (!iOS && 'DeviceMotionEvent' in window && matchMedia('(pointer: coarse)').matches) tilt();
    if (iOS && S.tilt) addEventListener('click', () => tilt(), { once: true }); // iPhone pide permiso en cada arranque
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    if (!standalone && !S.tip && matchMedia('(pointer: coarse)').matches) { S.tip = true; save(); setTimeout(() => isle({ text: 'Ponla en tu inicio', action: 'Instalar', run: install }), 3500); }
  }

  function fit() {
    const s = $('#slot'), st = $('#stage').getBoundingClientRect(), y = s.getBoundingClientRect().top - st.top + 9;
    Coins.layout(cv, y, $('#dock').hidden ? [] : [...document.querySelectorAll('#dock button')]);
    if (!$('#dock').hidden) Coins.paint($('#b-add canvas'), S.me, '+');
  }
  let fw = innerWidth, fh = innerHeight;
  addEventListener('resize', () => { if (innerWidth === fw && Math.abs(innerHeight - fh) < 2) return; fw = innerWidth; fh = innerHeight; fit(); shown = null; paintSum(); });

  if (iOS) { const m = $('link[rel=manifest]'); if (m) m.remove(); }
  Coins.sound(S.sound);

  (document.fonts ? Promise.race([document.fonts.load('600 20px Inter'), new Promise(r => setTimeout(r, 900))]) : Promise.resolve()).finally(async () => {
    fit();
    const c = clean(location.hash);
    if (S.code && S.me && (!good(c) || c === S.code)) { history.replaceState(null, '', '#' + S.code); return start(); }
    if (S.code && S.me && !confirm('¿Cambiar de hucha?')) { history.replaceState(null, '', '#' + S.code); return start(); }
    welcome();
    if (good(c)) { const e = await join(c); if (e) { askCode(); $('#intro .err').textContent = e; $('#intro input').value = pretty(c); } }
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
})();

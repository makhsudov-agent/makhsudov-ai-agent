'use strict';
/* Virtual Ofis: holat (botning snapshot'i va namoyish) shu yerda, chizish office-scene.js da. */
const Office = (() => {
  const TAU = Math.PI * 2;
  const CAST = [
    { key: 'boss', name: 'Rahbar', role: 'Rahbar', x: 600, y: 96, color: '#f2b13c', hair: '#2b2118', skin: '#e8b58e', zone: 'Rahbar xonasi' },
    { key: 'kibriddin', name: 'Sardor', role: 'Boshqaruvchi', x: 600, y: 262, color: '#6c72f5', hair: '#1c1c22', skin: '#d9a37c' },
    { key: 'reception', name: 'Zilola', role: 'Qabulxona', x: 170, y: 190, color: '#ec5fa0', hair: '#4a2b1d', skin: '#f0c4a0', long: true },
    { key: 'akkaunt', name: 'Akkaunt', role: 'Telegram hisobi', x: 1030, y: 110, color: '#38bdf8', hair: '#33291f', skin: '#e3ad84' },
    { key: 'gemini', name: 'Gemini', role: 'Maslahatchi AI', x: 1030, y: 262, color: '#22d3c5', robot: true },
    { key: 'peter', name: 'Peter', role: 'Reja (SPEC)', x: 140, y: 500, color: '#2f9be0', hair: '#7a4a22', skin: '#f2c6a2' },
    { key: 'mark', name: 'Mark', role: 'Dizayn', x: 370, y: 500, color: '#a272f7', hair: '#d0a15a', skin: '#efc09a', beret: true },
    { key: 'jackson', name: 'Jackson', role: 'Kod', x: 600, y: 500, color: '#2fbf8a', hair: '#16130f', skin: '#8d5a3b', phones: true },
    { key: 'tester', name: 'Tester', role: 'Sinov', x: 830, y: 500, color: '#f59e42', hair: '#3b2a22', skin: '#e6b08a', glasses: true },
    { key: 'abbos-marketing', name: 'Abbos', role: 'Taqdimot', x: 1060, y: 500, color: '#ef6461', hair: '#241a14', skin: '#d8a074' },
  ];

  let canvas, ctx, raf = 0, last = 0, t = 0, dpr = 1;
  let actors = {}, feed = [], selected = null, caption = null;
  let prev = { jobId: null, steps: {}, chatId: null };
  let demoUntil = 0, demoTimers = [], lastSnap = null;
  let sound = false, audio = null, timers = [];

  function makeActors() {
    actors = {};
    for (const c of CAST) actors[c.key] = { ...c, say: null, working: false, task: '', phase: Math.random() * TAU };
  }

  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const say = (a, text, s = 3.2) => { a.say = { text: clip(text, 46), until: t + s }; };
  // zarralar oqimi yetib borguncha kutadigan kechiktirish (sahna vaqtida)
  const later = (s, fn) => timers.push({ at: t + s, fn });
  const fx = (kind, key) => window.OfficeScene?.fx(kind, key);
  const announce = (title, sub, color) => { caption = { title: clip(title, 70), sub, color, from: t, until: t + 4.5 }; };

  function beep(freq, dur = 0.09, when = 0) {
    if (!sound) return;
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + when;
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0.06, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + dur);
  }

  function log(key, text) {
    const a = actors[key];
    feed.unshift({ time: new Date().toLocaleTimeString('uz-UZ', { hour12: false }), name: a ? a.name : key, color: a ? a.color : '#94a3b8', text: clip(text, 110) });
    feed.length = Math.min(feed.length, 30);
    renderFeed();
  }

  function renderFeed() {
    const el = document.getElementById('officeFeed');
    if (!el) return;
    el.textContent = '';
    if (!feed.length) { const p = document.createElement('p'); p.className = 'off-empty'; p.textContent = "Hozircha harakat yo'q. Vazifa bering yoki «Namoyish» tugmasini bosing."; el.appendChild(p); return; }
    for (const f of feed) {
      const row = document.createElement('div'); row.className = 'off-row';
      const tm = document.createElement('time'); tm.textContent = f.time;
      const who = document.createElement('b'); who.textContent = f.name; who.style.color = f.color;
      const tx = document.createElement('span'); tx.textContent = f.text;
      row.append(tm, who, tx); el.appendChild(row);
    }
  }

  /* ---------- hodisalar (jonli va namoyish uchun umumiy) ---------- */
  const ev = {
    jobStart(text) {
      say(actors.boss, text || 'Yangi vazifa', 3);
      const m = actors.kibriddin; m.working = true; m.task = text || '';
      fx('start'); beep(523, 0.2); beep(784, 0.25, 0.12);
      announce(text || 'Yangi vazifa', 'Yangi vazifa qabul qilindi', '#7fe9ff');
      log('boss', `Yangi vazifa: ${text || ''}`);
    },
    stepStart(key, desc) {
      const a = actors[key]; if (!a) return;
      a.working = true; a.task = desc || '';
      say(actors.kibriddin, `${a.name}ga: ${desc || 'topshiriq'}`, 2.6);
      later(0.9, () => { fx('hit', key); beep(880, 0.06); say(a, 'Boshladim', 1.8); });
      log('kibriddin', `${a.name}ga topshiriq: ${desc || '-'}`);
    },
    progress(key, text) {
      const a = actors[key]; if (!a) return;
      a.task = text; say(a, text, 3); log(key, text);
    },
    stepEnd(key, ok) {
      const a = actors[key]; if (!a) return;
      a.working = false; a.task = '';
      say(a, ok ? 'Tayyor ✓' : 'Xato chiqdi', 2.6);
      fx(ok ? 'hit' : 'fail', key); beep(ok ? 1047 : 200, ok ? 0.12 : 0.4);
      log(key, ok ? 'Ishni tugatdi va natijani topshirdi' : 'Xato bilan qaytdi');
    },
    jobEnd() {
      const m = actors.kibriddin, title = m.task;
      for (const a of Object.values(actors)) { a.working = false; a.task = ''; }
      say(m, 'Hisobot tayyor ✓', 3);
      fx('done'); [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.18, i * 0.11));
      announce('Vazifa bajarildi', title, '#8dffcf');
      log('kibriddin', 'Ish tugadi, hisobot topshirildi');
    },
    chat(text) {
      const r = actors.reception;
      r.working = true; r.task = text || ''; say(r, 'Hozir javob beraman', 2.5);
      fx('hit', 'reception');
      log('reception', `Savol: ${text || ''}`);
    },
    chatEnd() {
      const r = actors.reception; r.working = false; r.task = '';
      say(r, 'Javob yuborildi ✓', 2.5); fx('hit', 'reception');
      log('reception', 'Javob yuborildi');
    },
  };

  function update(s) {
    lastSnap = s;
    if (!ctx) return;
    panel();
    const names = s.settings?.agents || {};
    for (const [k, a] of Object.entries(actors)) if (names[k]?.name) a.name = names[k].name;
    if (s.managerName) actors.kibriddin.name = s.managerName;
    if (s.receptionName) actors.reception.name = s.receptionName;
    if (s.boss?.name) actors.boss.name = s.boss.name;
    if (demoUntil > t) { if (!s.current) return; stopDemo(); }

    const cur = s.current;
    if ((cur?.id ?? null) !== prev.jobId) {
      if (prev.jobId !== null) ev.jobEnd();
      prev.jobId = cur?.id ?? null; prev.steps = {};
      if (cur) ev.jobStart(cur.text);
    }
    (cur?.steps || []).forEach((st, i) => {
      const id = `${i}:${st.agent}`;
      const old = prev.steps[id];
      if (!old) { ev.stepStart(st.agent, st.desc); if (st.endedAt) ev.stepEnd(st.agent, st.status !== 'error'); }
      else {
        if (st.progress && st.progress !== old.progress && !st.endedAt) ev.progress(st.agent, st.progress);
        if (st.endedAt && !old.endedAt) ev.stepEnd(st.agent, st.status !== 'error');
      }
      prev.steps[id] = { progress: st.progress, endedAt: st.endedAt };
    });
    const chatId = s.chat?.id ?? null;
    if (chatId !== prev.chatId) { if (prev.chatId !== null) ev.chatEnd(); prev.chatId = chatId; if (s.chat) ev.chat(s.chat.text); }
    hud(cur ? `Ishlanmoqda: ${clip(cur.text, 60)}` : s.chat ? 'Qabulxona javob yozmoqda' : "Jamoa bo'sh, vazifa kutmoqda", !!(cur || s.chat));
  }

  function hud(text, busy) {
    const el = document.getElementById('hudActiveJob');
    if (el) { el.textContent = text; el.dataset.busy = busy ? '1' : ''; }
  }

  /* ---------- namoyish ---------- */
  function stopDemo() {
    demoTimers.forEach(clearTimeout); demoTimers = []; demoUntil = 0; timers = []; caption = null;
    for (const a of Object.values(actors)) { a.working = false; a.task = ''; a.say = null; }
    const b = document.getElementById('btnOfficeDemo'); if (b) b.textContent = '▶ Namoyish';
  }

  function demo() {
    if (demoUntil > t) { stopDemo(); hud("Jamoa bo'sh, vazifa kutmoqda", false); return; }
    stopDemo(); demoUntil = t + 62;
    document.getElementById('btnOfficeDemo').textContent = "■ To'xtatish";
    hud('Namoyish: ish qanday taqsimlanadi (haqiqiy vazifa emas)', true);
    const at = (s, fn) => demoTimers.push(setTimeout(fn, s * 1000));
    at(0, () => ev.jobStart('Do\'kon uchun sayt yasab ber'));
    at(2.5, () => ev.stepStart('peter', 'Texnik reja tuzish'));
    at(10, () => ev.progress('peter', 'SPEC.md yozyapman'));
    at(14, () => ev.stepEnd('peter', true));
    at(19, () => ev.stepStart('mark', 'Dizayn va ranglar'));
    at(27, () => ev.stepEnd('mark', true));
    at(31, () => ev.stepStart('jackson', 'Saytni kodlash'));
    at(39, () => ev.progress('jackson', 'index.html va app.js yozyapman'));
    at(43, () => ev.stepEnd('jackson', true));
    at(47, () => ev.stepStart('tester', 'Sinovdan o\'tkazish'));
    at(54, () => ev.stepEnd('tester', true));
    at(59, () => ev.jobEnd());
    at(68, () => { stopDemo(); hud("Jamoa bo'sh, vazifa kutmoqda", false); });
  }

  /* ---------- jamoa qatori: kim ishlayapti, bosilsa inspektor ochiladi ---------- */
  function roster() {
    const box = document.getElementById('officeRoster');
    if (!box) return;
    const list = Object.values(actors);
    if (box.childElementCount !== list.length) {
      box.textContent = '';
      for (const a of list) {
        const b = el('button', 'off-chip');
        b.type = 'button'; b.dataset.key = a.key;
        b.append(el('i'), el('b'), el('span'));
        box.appendChild(b);
      }
    }
    list.forEach((a, i) => {
      const b = box.children[i];
      b.dataset.key = a.key;
      b.style.setProperty('--c', a.color);
      b.classList.toggle('busy', !!a.working);
      b.classList.toggle('sel', selected === a.key);
      b.setAttribute('aria-pressed', String(selected === a.key));
      const name = b.children[1], sub = b.children[2];
      if (name.textContent !== a.name) name.textContent = a.name;
      const text = a.working ? clip(a.task || 'Ishlayapti', 34) : a.role;
      if (sub.textContent !== text) sub.textContent = text;
      b.title = a.working && a.task ? `${a.name}: ${a.task}` : `${a.name} · ${a.role}`;
    });
  }

  let pendingSelect = null;
  function select(key) {
    if (!ctx) { pendingSelect = key; return; }
    if (!actors[key]) return;
    selected = key; inspector(); roster();
    document.getElementById('officeAgent')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  const has = (key) => CAST.some((c) => c.key === key);

  const todayDone = () => { const d = new Date().toDateString(); return (lastSnap?.history || []).filter((h) => h.status === 'done' && new Date(h.endedAt || h.createdAt).toDateString() === d).length; };

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  function panel() {
    roster();
    const s = lastSnap;
    const stats = document.getElementById('officeStats');
    if (stats && s) {
      const rows = [['Ishlayotganlar', Object.values(actors).filter((a) => a.working).length], ['Navbatda', s.queue?.length || 0], ['Bugun tayyor', todayDone()], ['Bugungi xarajat', `$${Number(s.daily?.at(-1)?.usd ?? s.cost?.today ?? 0).toFixed(2)}`], ['AI dvigatel', s.engine || '-'], ['Ruxsat', s.modeText || s.mode || '-']];
      stats.textContent = '';
      for (const [k, v] of rows) { const c = el('div', 'off-stat'); c.append(el('span', '', k), el('b', '', v)); stats.appendChild(c); }
    }
    const pipe = document.getElementById('officePipe');
    if (pipe) {
      pipe.textContent = '';
      const steps = s?.current?.steps || [];
      if (!s?.current) pipe.appendChild(el('p', 'off-empty', "Faol ish yo'q. Personajni bosib vazifa bering."));
      else {
        pipe.appendChild(el('b', 'off-job', clip(s.current.text, 120)));
        for (const st of steps) { const c = el('div', `off-step ${st.status}`, `${actors[st.agent]?.name || st.agent}: ${clip(st.progress || st.desc, 60)}`); pipe.appendChild(c); }
        if (!steps.length) pipe.appendChild(el('div', 'off-step running', `${actors.kibriddin.name} rejalashtirmoqda`));
      }
    }
  }

  function inspector() {
    const box = document.getElementById('officeAgent');
    if (!box) return;
    box.textContent = '';
    box.hidden = !selected;
    if (!selected) return;
    const a = actors[selected];
    const runs = (lastSnap?.history || []).filter((h) => h.agentsMs?.[a.key]);
    const mins = runs.reduce((n, h) => n + h.agentsMs[a.key], 0) / 60000;
    const head = el('b', 'off-job', `${a.name} · ${a.role}`); head.style.color = a.color;
    box.append(head, el('p', 'off-empty', `${a.working ? 'Ishlayapti' : "Bo'sh"}. Tarixda ${runs.length} ta ishda, jami ${mins.toFixed(1)} daqiqa ishlagan.`));
    if (a.key === 'boss') return;
    const form = el('form', 'off-form'), input = el('input'), btn = el('button', 'btn small primary', 'Topshirish');
    input.placeholder = `${a.name}ga vazifa yozing`; input.maxLength = 2000; btn.type = 'submit';
    form.append(input, btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      btn.disabled = true;
      const target = a.key === 'kibriddin' || a.key === 'gemini' || a.key === 'reception' ? 'all' : a.key;
      const res = await apiCall('/api/task', 'POST', { text: value, target });
      btn.disabled = false;
      if (res && res.ok !== false) { input.value = ''; say(actors.boss, value); fx('hit', a.key); log('boss', `${a.name}ga vazifa: ${value}`); showToast('Vazifa yuborildi', 'success'); }
      else showToast(res?.error || 'Vazifa yuborilmadi', 'error');
    });
    box.appendChild(form);
    input.focus({ preventScroll: true });
  }


  /* ---------- sahna ---------- */
  // ekran chastotasi: 120 Hz gacha har kadr, undan yuqorisida butun songa bo'linadi (240 -> 120)
  const RATES = [60, 75, 90, 100, 120, 144, 165, 180, 240, 360];
  const pace = { hz: 0, div: 1, base: 1, retry: 0, tick: 0, samples: [], prev: 0, frames: 0, from: 0, level: 0, hold: 0, good: 0, fps: 0 };
  const recalibrate = () => { pace.hz = 0; pace.samples = []; pace.prev = 0; };

  // sahna chizilmayotgan paytda bir necha kadr oralig'ini o'lchaymiz
  function calibrate(now) {
    if (pace.prev) pace.samples.push(now - pace.prev);
    pace.prev = now;
    if (pace.samples.length < 30) return;
    const ms = pace.samples.sort((a, b) => a - b)[8];
    pace.hz = RATES.reduce((best, r) => (Math.abs(r - 1000 / ms) < Math.abs(best - 1000 / ms) ? r : best), 60);
    pace.base = pace.div = Math.max(1, Math.ceil(pace.hz / 125));
    pace.from = now; pace.frames = 0;
  }

  // kadr yetishmasa sifatni bir pog'ona pasaytiramiz, bemalol bo'lsa qaytaramiz
  function adapt(now) {
    pace.frames++;
    const span = now - pace.from;
    if (span < 1000) return;
    pace.fps = Math.round((pace.frames * 1000) / span);
    pace.from = now; pace.frames = 0;
    if (document.hidden || span > 1600) return;
    const goal = pace.hz / pace.div;
    // 120 ga ulgurmasa: notekis 70-90 o'rniga tekis 60
    if (goal >= 100 && pace.fps < goal * 0.85) { pace.div *= 2; pace.good = 0; pace.retry = now + 60000; return; }
    let next = pace.level;
    if (pace.fps < Math.min(57, goal * 0.92)) next = Math.min(2, pace.level + 1);
    pace.good = pace.fps >= goal * 0.95 ? pace.good + 1 : 0;
    if (next === pace.level && pace.good >= 5 && now > pace.hold && pace.level > 0) next = pace.level - 1;
    // yuklama kamaygan bo'lsa, vaqti-vaqti bilan yana 120 ni sinab ko'radi
    else if (next === pace.level && pace.good >= 5 && pace.level === 0 && pace.div > pace.base && now > pace.retry) { pace.div = pace.base; pace.good = 0; return; }
    if (next === pace.level) return;
    if (next > pace.level) pace.hold = now + 30000;
    pace.level = next; pace.good = 0;
    window.OfficeScene?.setLevel(next);
  }

  function frame(now) {
    if (!canvas.offsetParent) { raf = 0; return; }
    if (!pace.hz) { calibrate(now); raf = requestAnimationFrame(frame); return; }
    if (pace.tick++ % pace.div) { raf = requestAnimationFrame(frame); return; }
    adapt(now);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.008);
    last = now; t += dt;
    for (const x of timers.filter((x) => t >= x.at)) x.fn();
    timers = timers.filter((x) => t < x.at);
    for (const a of Object.values(actors)) if (a.say && t > a.say.until) a.say = null;
    if (caption && t > caption.until) caption = null;

    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h) {
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const shown = caption && { ...caption, alpha: Math.max(0, Math.min(1, (t - caption.from) * 2, caption.until - t)) };
      window.OfficeScene?.render(ctx, { actors, t, w, h, selected, caption: shown, info, fps: pace.fps ? `${pace.fps} FPS · ${pace.hz} Hz` : '' });
    }
    raf = requestAnimationFrame(frame);
  }

  const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; };
  const info = (key) => {
    const runs = (lastSnap?.history || []).filter((h) => h.agentsMs?.[key]);
    return { runs: runs.length, mins: runs.reduce((n, h) => n + h.agentsMs[key], 0) / 60000 };
  };

  function init() {
    canvas = document.getElementById('pix');
    if (!canvas) return false;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    window.addEventListener('resize', recalibrate);
    ctx = canvas.getContext('2d');
    makeActors();
    const scene3d = () => window.OfficeScene;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      const p = at(e); scene3d()?.down(p.x, p.y);
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = at(e); scene3d()?.look(p.x / p.w - 0.5, p.y / p.h - 0.5);
      const over = scene3d()?.move(p.x, p.y);
      canvas.style.cursor = e.buttons & 1 ? 'grabbing' : over ? 'pointer' : 'grab';
    });
    const release = (e) => {
      const p = at(e), key = scene3d()?.up(p.x, p.y);
      canvas.style.cursor = 'grab';
      if (key === undefined) return;
      selected = key === selected ? null : key; inspector(); roster();
    };
    document.getElementById('officeRoster')?.addEventListener('click', (e) => {
      const b = e.target.closest('.off-chip');
      if (!b || !actors[b.dataset.key]) return;
      selected = b.dataset.key === selected ? null : b.dataset.key;
      inspector(); roster();
    });
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => scene3d()?.leave());
    // Scroll (4 tomonga): aylantirish. Pinch yoki Ctrl + scroll: zoom. Shift + scroll: surish.
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = at(e), k = e.deltaMode === 1 ? 32 : 1, dx = e.deltaX * k, dy = e.deltaY * k;
      if (e.ctrlKey) scene3d()?.zoom(Math.exp(-Math.max(-60, Math.min(60, dy)) / 160), p.x, p.y);
      else if (e.shiftKey) scene3d()?.pan(dx || dy, dx ? dy : 0);
      else scene3d()?.rotate(dx, dy);
    }, { passive: false });
    canvas.addEventListener('dblclick', () => scene3d()?.reset());
    document.getElementById('btnSceneIn')?.addEventListener('click', () => scene3d()?.zoom(1.3));
    document.getElementById('btnSceneOut')?.addEventListener('click', () => scene3d()?.zoom(1 / 1.3));
    document.getElementById('btnSceneReset')?.addEventListener('click', () => scene3d()?.reset());
    document.getElementById('btnOfficeSound')?.addEventListener('click', (e) => { sound = !sound; e.currentTarget.textContent = sound ? '🔔 Ovoz yoqiq' : '🔕 Ovoz o\'chiq'; beep(660); });
    document.getElementById('btnOfficeFull')?.addEventListener('click', (e) => {
      const v = document.getElementById('pixViewport');
      if (!v) return;
      const focused = v.classList.toggle('office-focus');
      e.currentTarget.textContent = focused ? '⛶ Kichik' : "⛶ To'liq ekran";
      window.dispatchEvent(new Event('resize'));
    });
    document.addEventListener('keydown', (e) => {
      const v = document.getElementById('pixViewport');
      const b = document.getElementById('btnOfficeFull');
      if (e.key === 'Escape' && v?.classList.contains('office-focus')) {
        v.classList.remove('office-focus');
        if (b) b.textContent = "⛶ To'liq ekran";
        window.dispatchEvent(new Event('resize'));
      }
    });
    document.getElementById('btnOfficeDemo')?.addEventListener('click', demo);
    setInterval(() => { if (canvas.offsetParent) panel(); }, 2000);
    renderFeed(); panel();
    return true;
  }

  function start() {
    if (!ctx) { if (!init()) return; if (lastSnap) update(lastSnap); }
    if (!raf) { recalibrate(); last = performance.now(); raf = requestAnimationFrame(frame); }
    if (pendingSelect) { const key = pendingSelect; pendingSelect = null; select(key); }
  }

  return { start, update, demo, select, has, _state: () => ({ actors, feed }) };
})();

function renderOfficeCanvas() { requestAnimationFrame(() => Office.start()); }

'use strict';
/* Virtual ofis: holat va boshqaruv shu yerda. Chizish: office-floor.js (ofis xonasi) va office-scene.js (yadro). Grafiklar: office-panels.js. */
const Office = (() => {
  const CAST = [
    { key: 'boss', name: 'Rahbar', role: 'Rahbar', x: 600, y: 96, color: '#f2b13c', hair: '#2b2118', skin: '#e8b58e' },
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
  // har rol uchun tayyor topshiriqlar: bosilsa faqat maydonga yoziladi, o'zi yuborilmaydi
  const IDEAS = {
    kibriddin: ['Loyihani boshidan oxirigacha bajar', "Bugungi ishlarni qisqa hisobot qil"], reception: ["Bugun nimalar bajarildi?", 'Keyingi qadamlarni taklif qil'],
    akkaunt: ["O'qilmagan xabarlarni qisqacha ayt"], gemini: ['Loyihadagi zaif joylarni top', "Rejaga ikkinchi fikr bildir"], peter: ['Texnik reja (SPEC) tuz', 'Vazifani bosqichlarga ajrat'],
    mark: ['Dizaynni zamonaviylashtir', 'Ranglar va shriftlarni tanla'], jackson: ['Xatolarni topib tuzat', 'Kodni tezlashtir'], tester: ["To'liq sinovdan o'tkaz", 'Telefon ekranida tekshir'], 'abbos-marketing': ['Taqdimot matnini yoz', "Ijtimoiy tarmoq uchun post yoz"],
  };
  const $id = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const span = (ms) => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = (n) => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s % 60)}` : `${p(m)}:${p(s % 60)}`; };

  let pix = null, stage = null, raf = 0, last = 0, t = 0, seen = true, dpr = 1;
  let actors = {}, feed = [], selected = null, hover = null, caption = null, pendingSelect = null;
  let prev = { jobId: null, steps: {}, chatId: null }, lastSnap = null, load = {}, board = null, stepShare = {};
  let demoUntil = 0, demoTimers = [], demoJob = null, audio = null, timers = [];
  const ui = { mode: 'floor', theme: 'kosmos', tour: false, cap: 120, sound: false };
  try { Object.assign(ui, JSON.parse(localStorage.getItem('office.ui') || '{}')); } catch { /* buzilgan yozuv: standart holat */ }
  const keep = () => { try { localStorage.setItem('office.ui', JSON.stringify(ui)); } catch { /* joy yo'q: faqat shu seansda */ } };
  const view = () => (ui.mode === 'core' ? window.OfficeScene : window.OfficeFloor) || window.OfficeScene;

  function makeActors() { for (const c of CAST) actors[c.key] = { ...c, say: null, working: false, task: '', phase: Math.random() * Math.PI * 2 }; }
  const say = (a, text, s = 3.2) => { a.say = { text: clip(text, 46), until: t + s }; };
  const later = (s, fn) => timers.push({ at: t + s, fn }); // sahna vaqtida: oqim yetib borguncha kutadi
  const fx = (kind, key) => view()?.fx(kind, key);

  function announce(title, sub, tone) {
    caption = { until: t + 4.5 };
    const box = $id('officeCaption'); if (!box) return;
    box.replaceChildren(el('b', '', clip(title, 70)), el('span', '', sub || '')); box.dataset.tone = tone; box.hidden = false; box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
  }
  function beep(freq, dur = 0.09, when = 0) {
    if (!ui.sound) return;
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + when;
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0.06, at); g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + dur);
  }
  function log(key, text, kind = 'step') {
    const a = actors[key];
    feed.unshift({ at: Date.now(), key, name: a ? a.name : key, color: a ? a.color : '#94a3b8', text: clip(text, 140), kind, demo: demoUntil > t });
    feed.length = Math.min(feed.length, 80); panel();
  }

  /* ---------- hodisalar (jonli va namoyish uchun umumiy) ---------- */
  const ev = {
    jobStart(text) {
      say(actors.boss, text || 'Yangi vazifa', 3);
      const m = actors.kibriddin; m.working = true; m.task = text || '';
      fx('start'); beep(523, 0.2); beep(784, 0.25, 0.12);
      announce(text || 'Yangi vazifa', 'Yangi vazifa qabul qilindi', 'new');
      log('boss', `Yangi vazifa: ${text || ''}`, 'job');
    },
    stepStart(key, desc) {
      const a = actors[key]; if (!a) return;
      a.working = true; a.task = desc || '';
      if (key !== 'kibriddin') { say(actors.kibriddin, `${a.name}ga: ${desc || 'topshiriq'}`, 2.6); fx('send', key); }
      later(0.95, () => { fx('hit', key); beep(880, 0.06); say(a, 'Boshladim', 1.8); });
      log('kibriddin', `${a.name}ga topshiriq: ${desc || '-'}`);
    },
    progress(key, text) { const a = actors[key]; if (!a) return; a.task = text; say(a, text, 3); log(key, text); },
    stepEnd(key, ok) {
      const a = actors[key]; if (!a) return;
      a.working = false; a.task = ''; say(a, ok ? 'Tayyor' : 'Xato chiqdi', 2.6);
      if (!ok) fx('fail', key); else if (key !== 'kibriddin') fx('back', key);
      beep(ok ? 1047 : 200, ok ? 0.12 : 0.4);
      log(key, ok ? 'Ishni tugatdi va natijani topshirdi' : 'Xato bilan qaytdi', ok ? 'ok' : 'error');
    },
    jobEnd(ok = true) {
      const m = actors.kibriddin, title = m.task;
      for (const a of Object.values(actors)) { a.working = false; a.task = ''; }
      say(m, ok ? 'Hisobot tayyor' : 'Ish yakunlanmadi', 3); fx(ok ? 'done' : 'fail', ok ? undefined : 'kibriddin');
      if (ok) [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.18, i * 0.11)); else beep(200, 0.4);
      announce(ok ? 'Vazifa bajarildi' : "Vazifa to'xtadi", title, ok ? 'ok' : 'bad');
      log('kibriddin', ok ? 'Ish tugadi, hisobot topshirildi' : "Ish xato bilan yoki bekor qilinib to'xtadi", ok ? 'job' : 'error');
    },
    chat(text) { const r = actors.reception; r.working = true; r.task = text || ''; say(r, 'Hozir javob beraman', 2.5); fx('hit', 'reception'); log('reception', `Savol: ${text || ''}`, 'chat'); },
    chatEnd() { const r = actors.reception; r.working = false; r.task = ''; say(r, 'Javob yuborildi', 2.5); fx('hit', 'reception'); log('reception', 'Javob yuborildi', 'chat'); },
  };

  const jobNow = () => lastSnap?.current || (demoUntil > t ? demoJob : null);
  const runsOf = (key) => (lastSnap?.history || []).filter((h) => h.agentsMs?.[key] > 0);
  function figures() { // agentlar ulushi va devordagi ekran: snapshot kelganda bir marta hisoblanadi
    const total = {}; for (const h of lastSnap?.history || []) for (const [k, ms] of Object.entries(h.agentsMs || {})) total[k] = (total[k] || 0) + ms;
    const top = Math.max(1, ...Object.values(total)); load = Object.fromEntries(Object.entries(total).map(([k, ms]) => [k, ms / top]));
    const now = new Date(), days = (lastSnap?.usage?.days || []).slice(-7), names = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'], f = window.OfficePanels?.facts(lastSnap) || {};
    const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'], week = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
    board = { time: now.toTimeString().slice(0, 5), date: `${now.getDate()}-${months[now.getMonth()]}, ${week[now.getDay()]}`, stats: [['bugun tayyor', f.today || 0], ['navbatda', lastSnap?.queue?.length || 0], ['ishlayapti', busy()]], week: days.map((d) => ({ d: names[new Date(`${d.date}T12:00`).getDay()], n: d.jobs || 0 })) };
    stepShare = {}; for (const s of jobNow()?.steps || []) if (!s.endedAt) { const m = /(\d{1,3})\s?%/.exec(s.progress || ''); if (m) stepShare[s.agent] = Math.min(1, +m[1] / 100); } // faqat agentning o'zi foiz aytgan bo'lsa
  }
  const busy = () => Object.values(actors).filter((a) => a.working).length;
  const done = () => { const steps = jobNow()?.steps || []; return steps.length ? [steps.filter((s) => s.endedAt).length, steps.length] : null; };

  function update(s) {
    lastSnap = s;
    if (!pix) return;
    const names = s.settings?.agents || {};
    for (const [k, a] of Object.entries(actors)) if (names[k]?.name) a.name = names[k].name;
    if (s.managerName) actors.kibriddin.name = s.managerName;
    if (s.receptionName) actors.reception.name = s.receptionName;
    if (s.boss?.name) actors.boss.name = s.boss.name;
    if (demoUntil > t) { if (!s.current) { panel(); return; } stopDemo(); }
    const cur = s.current;
    if ((cur?.id ?? null) !== prev.jobId) {
      if (prev.jobId !== null) { const past = (s.history || []).find((h) => h.id === prev.jobId); ev.jobEnd(!past || past.status === 'done'); }
      prev.jobId = cur?.id ?? null; prev.steps = {};
      if (cur) ev.jobStart(cur.text);
    }
    (cur?.steps || []).forEach((st, i) => {
      const id = `${i}:${st.agent}`, old = prev.steps[id];
      if (!old) { if (st.endedAt) log(st.agent, `Tugatgan: ${st.desc || '-'}`, st.status === 'error' ? 'error' : 'ok'); else ev.stepStart(st.agent, st.desc); }
      else {
        if (st.progress && st.progress !== old.progress && !st.endedAt) ev.progress(st.agent, st.progress);
        if (st.endedAt && !old.endedAt) ev.stepEnd(st.agent, st.status !== 'error');
      }
      prev.steps[id] = { progress: st.progress, endedAt: st.endedAt };
    });
    // bitta agentda bir necha qadam bo'lsa: hali tugamagani bor ekan, u ishlayapti
    for (const st of cur?.steps || []) if (!st.endedAt && actors[st.agent]) { const a = actors[st.agent]; a.working = true; a.task ||= st.progress || st.desc || ''; }
    const chatId = s.chat?.id ?? null;
    if (chatId !== prev.chatId) { if (prev.chatId !== null) ev.chatEnd(); prev.chatId = chatId; if (s.chat) ev.chat(s.chat.text); }
    figures(); panel();
  }

  /* ---------- namoyish ---------- */
  const demoLabel = (on) => { const b = $id('btnOfficeDemo'); if (b) { b.querySelector('path')?.setAttribute('d', window.StudioIcons.paths[on ? 'stop' : 'play']); b.querySelector('span').textContent = on ? "To'xtatish" : 'Namoyish'; } };
  function stopDemo() {
    demoTimers.forEach(clearTimeout); demoTimers = []; demoUntil = 0; demoJob = null; timers = []; caption = null; feed = feed.filter((f) => !f.demo);
    const box = $id('officeCaption'); if (box) box.hidden = true;
    for (const a of Object.values(actors)) { a.working = false; a.task = ''; a.say = null; }
    demoLabel(false);
  }
  function demo() {
    if (demoUntil > t) { stopDemo(); figures(); panel(); return; }
    if (lastSnap?.current) { showToast("Hozir haqiqiy ish ketyapti: ofis uni jonli ko'rsatib turibdi", 'info'); return; }
    stopDemo(); demoUntil = t + 66; demoLabel(true);
    demoJob = { id: 'demo', demo: true, text: "Do'kon uchun sayt yasab ber", startedAt: Date.now(), steps: [] };
    const at = (s, fn) => demoTimers.push(setTimeout(() => { fn(); figures(); panel(); }, s * 1000));
    const work = (from, to, agent, desc, notes = []) => {
      let st; at(from, () => { st = { agent, desc, progress: '', startedAt: Date.now(), endedAt: null, status: 'running' }; demoJob.steps.push(st); ev.stepStart(agent, desc); });
      for (const [s, text] of notes) at(s, () => { st.progress = text; ev.progress(agent, text); });
      at(to, () => { st.endedAt = Date.now(); st.status = 'done'; ev.stepEnd(agent, true); });
    };
    at(0, () => ev.jobStart(demoJob.text));
    work(2.5, 13, 'peter', 'Texnik reja tuzish', [[8, 'SPEC.md yozyapman 60%']]);
    work(15, 27, 'mark', 'Dizayn va ranglar', [[21, 'Ranglar palitrasi 50%']]);
    work(18, 41, 'jackson', 'Saytni kodlash', [[25, 'index.html yozyapman 30%'], [34, 'app.js yozyapman 80%']]);
    work(43, 52, 'tester', "Sinovdan o'tkazish", [[48, '12 ta sinovdan 9 tasi o\'tdi 75%']]);
    work(45, 56, 'abbos-marketing', 'Taqdimot matni');
    at(59, () => ev.jobEnd());
    at(66, stopDemo);
  }

  /* ---------- jamoa qatori, holat, kartalar ---------- */
  function roster() {
    const box = $id('officeRoster'); if (!box) return;
    const list = Object.values(actors);
    if (box.childElementCount !== list.length) { box.textContent = ''; for (const a of list) { const b = el('button', 'of-chip'); b.type = 'button'; b.dataset.key = a.key; b.append(el('i'), el('b'), el('span')); b.style.setProperty('--c', a.color); box.appendChild(b); } }
    list.forEach((a, i) => {
      const b = box.children[i], text = a.working ? clip(a.task || 'Ishlayapti', 34) : a.role, sig = `${a.name}|${text}|${a.working}|${selected === a.key}`;
      if (b._sig === sig) return; b._sig = sig;
      b.classList.toggle('busy', !!a.working); b.classList.toggle('sel', selected === a.key); b.setAttribute('aria-pressed', String(selected === a.key));
      b.children[0].textContent = a.name.slice(0, 1).toUpperCase(); b.children[1].textContent = a.name; b.children[2].textContent = text; b.title = a.working && a.task ? `${a.name}: ${a.task}` : `${a.name} · ${a.role}`;
    });
  }
  function status() {
    const cur = jobNow(), chat = lastSnap?.chat, box = $id('hudActiveJob'); if (!box) return;
    const text = cur ? clip(cur.text, 56) : chat ? 'Qabulxona javob yozmoqda' : "Jamoa bo'sh, vazifa kutmoqda", time = cur?.startedAt ? span(Date.now() - cur.startedAt) : '', d = done();
    const sig = [text, time, d, !!cur?.demo].join('|'); if (box._sig === sig) return; box._sig = sig;
    box.dataset.busy = cur || chat ? '1' : ''; box.children[1].textContent = text; box.children[2].textContent = [cur?.demo ? 'namoyish' : '', d ? `${d[0]}/${d[1]} qadam` : '', time].filter(Boolean).join(' · ');
  }
  let panelAt = 0;
  function panel() { if (panelAt || !pix) return; panelAt = requestAnimationFrame(() => { panelAt = 0; roster(); status(); window.OfficePanels?.render({ snap: lastSnap, actors, feed, job: jobNow() }); card(); }); }

  function tip() { // ko'rsatkich ostidagi agent haqida
    const box = $id('officeTip'), a = hover && !selected ? actors[hover] : null, p = a && view()?.at(hover);
    if (!p) { if (!box.hidden) box.hidden = true; return; }
    const sig = `${a.key}|${a.working}|${a.task}|${lastSnap?.history?.length}`;
    if (box._sig !== sig) {
      box._sig = sig; const runs = runsOf(a.key), ms = runs.reduce((n, h) => n + h.agentsMs[a.key], 0), ok = runs.filter((h) => h.status === 'done').length; box.style.setProperty('--c', a.color);
      box.replaceChildren(el('b', '', a.name), el('em', '', a.role), el('p', '', a.working ? clip(a.task || 'Ishlayapti', 90) : "Bo'sh, vazifa kutmoqda"), el('small', '', runs.length ? `${runs.length} ta ish · ${window.OfficePanels.dur(ms)} · ${Math.round(ok / runs.length * 100)}% tayyor` : "Tarixda ishi yo'q"));
    }
    box.hidden = false; const right = p.x + (p.r || 40) + 236 < pix.clientWidth;
    box.style.transform = `translate(${Math.round(right ? p.x + (p.r || 40) * 0.7 + 10 : p.x - (p.r || 40) * 0.7 - 236)}px, ${Math.round(clamp(p.y - 46, 64, pix.clientHeight - 130))}px)`;
  }

  function card() { // tanlangan agent kartasi: raqamlar yangilanadi, yozilayotgan matnga tegilmaydi
    const box = $id('officeAgent'); if (!box) return;
    box.hidden = !selected; if (!selected) { box.dataset.key = ''; return; }
    const a = actors[selected];
    if (box.dataset.key !== selected) {
      box.dataset.key = selected; box.style.setProperty('--c', a.color); box.replaceChildren();
      const top = el('header'), who = el('div'), x = el('button', 'of-x'); x.type = 'button'; x.title = 'Yopish'; x.innerHTML = window.OfficePanels.icon('close'); x.addEventListener('click', () => choose(null));
      who.append(el('b'), el('span', '', a.role)); top.append(el('i', '', a.name.slice(0, 1).toUpperCase()), who, x); box.append(top, el('div', 'of-live'), el('div', 'of-facts'));
      if (a.key !== 'boss') box.append(taskForm(a));
    }
    box.querySelector('header b').textContent = a.name;
    const live = box.querySelector('.of-live'), text = a.working ? a.task || 'Ishlayapti' : "Bo'sh, vazifa kutmoqda"; if (live.textContent !== text) live.textContent = text; live.classList.toggle('on', a.working);
    window.OfficePanels.agent(box.querySelector('.of-facts'), a, runsOf(a.key));
  }
  function taskForm(a) {
    const form = el('form', 'of-form'), input = el('textarea'), row = el('div'), btn = el('button', 'btn small primary', 'Topshirish'), ideas = el('div', 'of-ideas');
    input.placeholder = `${a.name}ga vazifa yozing`; input.maxLength = 2000; input.rows = 2; btn.type = 'submit';
    for (const text of IDEAS[a.key] || []) { const b = el('button', '', text); b.type = 'button'; b.addEventListener('click', () => { input.value = text; input.focus(); }); ideas.append(b); }
    row.append(el('small', '', 'Enter: yuborish · Shift+Enter: yangi qator'), btn); form.append(ideas, input, row);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); const value = input.value.trim(); if (!value || btn.disabled) return;
      btn.disabled = true;
      const target = ['kibriddin', 'gemini', 'reception'].includes(a.key) ? 'all' : a.key;
      const res = await apiCall('/api/task', 'POST', { text: value, target });
      btn.disabled = false;
      if (res && res.ok !== false) { input.value = ''; say(actors.boss, value); fx('hit', a.key); log('boss', `${a.name}ga vazifa: ${value}`, 'job'); showToast('Vazifa yuborildi', 'success'); }
      else showToast(res?.error || 'Vazifa yuborilmadi', 'error');
    });
    return form;
  }
  function choose(key) { selected = key && actors[key] ? key : null; roster(); card(); if (selected) $id('officeAgent')?.querySelector('textarea')?.focus({ preventScroll: true }); }
  function select(key) { if (!pix) { pendingSelect = key; return; } if (!actors[key]) return; choose(key); stage.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  const has = (key) => CAST.some((c) => c.key === key);

  /* ---------- kadrlar: 120 Hz ekranda 120 kadr, sifat videokartaga qarab o'zi moslashadi ---------- */
  const RATES = [60, 75, 90, 100, 120, 144, 165, 180, 240, 360];
  const pace = { hz: 0, div: 1, tick: 0, samples: [], prev: 0, frames: 0, from: 0, fps: 0, q: 0.75, hold: 0, calm: 0, poor: 0, retry: 0 };
  const recalibrate = () => { pace.hz = 0; pace.samples = []; pace.prev = 0; view()?.resetGpu(); };
  const divider = () => Math.max(1, Math.ceil(pace.hz / (ui.cap * 1.05)));
  function calibrate(now) { // sahna chizilmayotganda bir necha kadr oralig'i o'lchanadi
    if (pace.prev) pace.samples.push(now - pace.prev);
    pace.prev = now; if (pace.samples.length < 24) return;
    const ms = pace.samples.sort((a, b) => a - b)[7];
    pace.hz = RATES.reduce((best, r) => (Math.abs(r - 1000 / ms) < Math.abs(best - 1000 / ms) ? r : best), 60);
    pace.div = divider(); pace.from = now; pace.frames = 0;
  }
  // ochilish payti band bo'lsa ekran chastotasi past o'lchanib qolishi mumkin: ish davomida tezroq kelgan kadrlar uni to'g'rilaydi
  const beat = [];
  function retune(now) {
    if (pace.prev) beat.push(now - pace.prev); pace.prev = now; if (beat.length < 48) return;
    const ms = beat.sort((a, b) => a - b)[14]; beat.length = 0;
    const hz = RATES.reduce((best, r) => (Math.abs(r - 1000 / ms) < Math.abs(best - 1000 / ms) ? r : best), 60);
    if (hz > pace.hz) { pace.hz = hz; pace.div = divider(); pace.calm = 0; }
  }
  function adapt(now) {
    pace.frames++; const gone = now - pace.from; if (gone < 500) return;
    const fps = Math.round(pace.frames * 1000 / gone); pace.from = now; pace.frames = 0;
    if (gone > 900) return; // oyna yashirin edi yoki dastur band bo'ldi: bu o'lchov hisobga olinmaydi
    pace.fps = fps;
    const goal = pace.hz / pace.div, room = 1000 / goal, ms = view()?.gpu() || 0, slow = fps < goal * 0.93;
    let q = pace.q;
    if (ms > room * 0.84 || (slow && (!ms || ms > room * 0.6))) { q -= ms > room * 1.3 ? 0.2 : 0.1; pace.hold = now + 15000; pace.calm = 0; }
    else if (!slow && now > pace.hold && ms < Math.min(room, 1000 * divider() / pace.hz) * 0.6) { if (++pace.calm > 4) { q += 0.05; pace.calm = 0; } } else pace.calm = 0;
    q = clamp(Math.round(q * 20) / 20, 0.2, 1); if (q !== pace.q) { pace.q = q; view()?.setQuality(q); view()?.resetGpu(); }
    // eng past sifatda ham ulgurmasa: notekis kadrdan ko'ra tekis yarim chastota yaxshi, keyin qayta sinaladi
    pace.poor = pace.q <= 0.2 && fps < goal * 0.7 ? pace.poor + 1 : 0;
    if (pace.poor > 8 && goal > 70) { pace.div *= 2; pace.poor = 0; pace.retry = now + 30000; } else if (pace.div > divider() && now > pace.retry) pace.div = divider();
    const chip = $id('officeFps'); if (chip) { chip.textContent = `${pace.fps} FPS`; chip.title = `Ekran: ${pace.hz} Hz · videokarta: ${ms ? `${ms.toFixed(1)} ms` : 'o\'lchanmadi'} · tiniqlik: ${Math.round(pace.q * 100)}%`; chip.dataset.ok = fps >= goal * 0.9 ? '1' : ''; }
  }
  function frame(now) {
    if (!pix.offsetParent || !seen || document.hidden) { raf = 0; return; }
    raf = requestAnimationFrame(frame);
    if (!pace.hz) { calibrate(now); return; }
    retune(now);
    if (pace.tick++ % pace.div) return;
    adapt(now);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.008); last = now; t += dt;
    if (timers.length) { const due = timers.filter((x) => t >= x.at); if (due.length) { timers = timers.filter((x) => t < x.at); due.forEach((x) => x.fn()); } }
    for (const k in actors) { const a = actors[k]; if (a.say && t > a.say.until) a.say = null; }
    if (caption && t > caption.until) { caption = null; $id('officeCaption').hidden = true; }
    const w = pix.clientWidth, h = pix.clientHeight, scene = view(); if (!w || !h || !scene) return;
    const d = done(); scene.setTheme(ui.theme);
    scene.render(pix, { actors, t, w, h, dpr, selected, caption, load, steps: stepShare, board, tour: ui.tour, progress: d ? d[0] / d[1] : null, progressText: d ? `${d[0]} / ${d[1]}` : '' });
    if (ui.tour && ui.mode === 'core' && !hover) scene.rotate(0.55 * dt * 120, 0);
    tip();
  }
  function wake() { if (raf || !pix) return; last = performance.now(); pace.from = last; pace.frames = 0; raf = requestAnimationFrame(frame); }

  /* ---------- boshqaruv ---------- */
  function apply() { // tanlovlarni tugmalarda va sahnada ko'rsatadi
    document.querySelectorAll('#officeMode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === ui.mode)));
    document.querySelectorAll('#officeTheme button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tone === ui.theme)));
    $id('btnOfficeTour')?.setAttribute('aria-pressed', String(ui.tour)); const cap = $id('btnOfficeCap'); if (cap) { cap.textContent = String(ui.cap); cap.title = `Kadr chegarasi: sekundiga ${ui.cap}. Bosilsa almashadi (60 batareyani tejaydi)`; }
    const s = $id('btnOfficeSound'); if (s) { s.setAttribute('aria-pressed', String(ui.sound)); s.title = ui.sound ? "Ovozni o'chirish" : 'Ovozni yoqish'; s.querySelector('path').setAttribute('d', window.StudioIcons.paths[ui.sound ? 'volume' : 'volumeOff']); }
    pix.parentElement.querySelectorAll('canvas').forEach((c) => { c.hidden = c.classList.contains('scene-floor') !== (ui.mode === 'floor'); });
    stage.dataset.mode = ui.mode; view()?.setQuality(pace.q); keep();
  }
  function setMode(mode) { if (mode === ui.mode) return; view()?.leave(); ui.mode = mode; hover = null; pace.q = 0.75; pace.hold = 0; apply(); recalibrate(); requestAnimationFrame(apply); }
  function focusMode(on) {
    const now = stage.classList.toggle('office-focus', on), b = $id('btnOfficeFull'); b?.querySelector('path').setAttribute('d', window.StudioIcons.paths[now ? 'shrink' : 'expand']); if (b) b.title = now ? 'Kichraytirish (Esc)' : "To'liq ekran (F)";
    window.dispatchEvent(new Event('resize'));
  }
  function snapshot() { // joriy kadrni PNG qilib saqlaydi
    const c = view()?.canvas(); if (!c) return; frameOnce();
    c.toBlob((blob) => { if (!blob) { showToast('Rasm olinmadi', 'error'); return; } const a = el('a'); a.href = URL.createObjectURL(blob); a.download = `virtual-ofis-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); });
  }
  const frameOnce = () => { const d = done(); view().render(pix, { actors, t, w: pix.clientWidth, h: pix.clientHeight, dpr, selected, caption, load, steps: stepShare, board, progress: d ? d[0] / d[1] : null, progressText: d ? `${d[0]} / ${d[1]}` : '' }); };

  const at = (e) => { const r = pix.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; };
  function init() {
    pix = $id('pix'); stage = $id('pixViewport'); if (!pix) return false;
    const fit = () => { dpr = Math.min(2, window.devicePixelRatio || 1); recalibrate(); }; fit(); window.addEventListener('resize', fit);
    makeActors();
    new IntersectionObserver((list) => { seen = list.at(-1).isIntersecting; if (seen) wake(); }, { threshold: 0.02 }).observe(stage);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    pix.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; pix.setPointerCapture(e.pointerId); const p = at(e); view()?.down(p.x, p.y); pix.style.cursor = 'grabbing'; pix.focus({ preventScroll: true }); });
    let moving = null; // sichqoncha 1000 Hz bo'lsa ham bir kadrda bir marta hisoblanadi
    pix.addEventListener('pointermove', (e) => {
      const first = !moving; moving = e; if (!first) return;
      requestAnimationFrame(() => { const m = moving; moving = null; if (!m || !view()) return; const p = at(m); view().look(p.x / p.w - 0.5, p.y / p.h - 0.5); hover = view().move(p.x, p.y) || null; pix.style.cursor = m.buttons & 1 ? 'grabbing' : hover ? 'pointer' : 'grab'; });
    });
    const release = (e) => { const p = at(e), key = view()?.up(p.x, p.y); pix.style.cursor = 'grab'; if (key !== undefined) choose(key === selected ? null : key); };
    pix.addEventListener('pointerup', release); pix.addEventListener('pointercancel', release);
    pix.addEventListener('pointerleave', () => { moving = null; hover = null; view()?.leave(); if (document.activeElement === pix) pix.blur(); });
    // Pinch yoki Ctrl: kattalashtirish. Shift: surish. Oddiy scroll sahna bosilgandan keyin (yoki to'liq ekranda) kamerani aylantiradi, undan oldin sahifani.
    pix.addEventListener('wheel', (e) => {
      const mine = stage.classList.contains('office-focus') || document.activeElement === pix || Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5; if (!e.ctrlKey && !e.shiftKey && !mine) return;
      e.preventDefault(); const p = at(e), k = e.deltaMode === 1 ? 32 : 1, dx = e.deltaX * k, dy = e.deltaY * k;
      if (e.ctrlKey) view()?.zoom(Math.exp(-clamp(dy, -60, 60) / 160), p.x, p.y); else if (e.shiftKey) view()?.pan(dx || dy, dx ? dy : 0); else view()?.rotate(dx, dy);
    }, { passive: false });
    pix.addEventListener('dblclick', () => view()?.reset());
    pix.addEventListener('keydown', (e) => {
      const turn = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -45], ArrowDown: [0, 45] }[e.key], list = Object.keys(actors);
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (turn) view()?.rotate(...turn); else if (e.key === '+' || e.key === '=') view()?.zoom(1.25); else if (e.key === '-') view()?.zoom(0.8);
      else if (/^[0-9]$/.test(e.key)) choose(list[(+e.key + 9) % 10]); else if (e.key === 'f') focusMode(); else if (e.key === 'r') view()?.reset(); else if (e.key === 'v') setMode(ui.mode === 'core' ? 'floor' : 'core'); else return;
      e.preventDefault();
    });
    const on = (id, fn) => $id(id)?.addEventListener('click', fn);
    $id('officeRoster')?.addEventListener('click', (e) => { const b = e.target.closest('.of-chip'); if (b) choose(b.dataset.key === selected ? null : b.dataset.key); });
    $id('officeMode')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); });
    $id('officeTheme')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { ui.theme = b.dataset.tone; apply(); } });
    on('btnSceneIn', () => view()?.zoom(1.3)); on('btnSceneOut', () => view()?.zoom(1 / 1.3)); on('btnSceneReset', () => { choose(null); view()?.reset(); });
    on('btnOfficeTour', () => { ui.tour = !ui.tour; if (!ui.tour) view()?.reset(); apply(); }); on('btnOfficeCap', () => { ui.cap = ui.cap === 120 ? 60 : 120; pace.div = divider(); apply(); });
    on('btnOfficeShot', snapshot); on('btnOfficeSound', () => { ui.sound = !ui.sound; apply(); beep(660); }); on('btnOfficeFull', () => focusMode()); on('btnOfficeDemo', demo);
    document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !pix.offsetParent) return; if (selected) choose(null); else if (stage.classList.contains('office-focus')) focusMode(false); });
    setInterval(() => { if (pix.offsetParent && !document.hidden) { figures(); panel(); } }, 1000);
    window.OfficePanels?.init({ choose, actors: () => actors, refresh: panel });
    figures(); apply(); panel();
    return true;
  }
  function start() {
    if (!pix) { if (!init()) return; if (lastSnap) update(lastSnap); }
    recalibrate(); wake(); requestAnimationFrame(() => requestAnimationFrame(apply));
    if (pendingSelect) { const key = pendingSelect; pendingSelect = null; select(key); }
  }
  return { start, update, demo, select, has, _state: () => ({ actors, feed, ui, load, board }), _pace: () => ({ ...pace, samples: undefined, gpu: +(view()?.gpu() || 0).toFixed(2) }), _set: setMode };
})();

function renderOfficeCanvas() { requestAnimationFrame(() => Office.start()); }

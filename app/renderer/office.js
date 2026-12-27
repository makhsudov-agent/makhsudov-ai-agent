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
  let rosterQuery = '', rosterFilter = 'all', sceneQuality = 'auto', sceneRenderFailed = false;
  let historySignature = '', resultRequest = 0;

  function makeActors() {
    actors = {};
    for (const c of CAST) actors[c.key] = { ...c, say: null, working: false, task: '', phase: Math.random() * TAU };
  }

  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const timeLabel = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '—';
    const date = new Date(n);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString('uz-UZ', { hour12: false });
  };
  const durationLabel = (start, end) => {
    const from = Number(start), to = Number(end);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to < from) return '';
    const seconds = Math.max(0, Math.round((to - from) / 1000));
    return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} daq ${seconds % 60} s`;
  };
  const targetFor = (key) => ['kibriddin', 'gemini', 'reception'].includes(key) ? 'all' : key;
  const specialistKeys = ['peter', 'mark', 'jackson', 'tester', 'abbos-marketing'];
  const STEP_STATUS = { running: 'Ishlayapti', done: 'Tayyor', error: 'Xato', pending: 'Kutyapti' };
  const JOB_STATUS = { ...STEP_STATUS, queued: 'Navbatda', failed: 'Xato', timeout: 'Vaqt tugadi', cancelled: 'Bekor qilindi' };
  const terminalStatus = (snapshot, id) => (Array.isArray(snapshot?.history) ? snapshot.history : []).find((job) => job.id === id)?.status;
  const filterActors = (list, query = '', filter = 'all') => {
    const q = String(query || '').trim().toLocaleLowerCase('uz');
    return (Array.isArray(list) ? list : []).filter((a) => {
      if (filter === 'busy' && !a.working) return false;
      if (filter === 'idle' && a.working) return false;
      if (!q) return true;
      return [a.key, a.name, a.role, a.task].join(' ').toLocaleLowerCase('uz').includes(q);
    });
  };
  const say = (a, text, s = 3.2) => { if (a) a.say = { text: clip(text, 46), until: t + s }; };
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
    feed.unshift({ time: new Date().toLocaleTimeString('uz-UZ', { hour12: false }), name: demoUntil > 0 ? 'Namoyish' : a ? a.name : key, color: a ? a.color : '#94a3b8', text: clip(text, 110) });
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
    jobEnd(status) {
      const m = actors.kibriddin, title = m.task;
      for (const a of Object.values(actors)) { a.working = false; a.task = ''; }
      if (!status) return;
      const done = status === 'done';
      const label = done ? 'Vazifa yakunlandi' : JOB_STATUS[status] || status;
      say(m, label, 3);
      fx(done ? 'done' : 'fail', 'kibriddin');
      if (done) [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.18, i * 0.11));
      announce(label, title, done ? '#8dffcf' : '#fda4af');
      log('kibriddin', label);
    },
    chat(text) {
      const r = actors.reception;
      r.working = true; r.task = text || ''; say(r, 'Hozir javob beraman', 2.5);
      fx('hit', 'reception');
      log('reception', `Savol: ${text || ''}`);
    },
    chatEnd(status) {
      const r = actors.reception; r.working = false; r.task = '';
      if (!status) return;
      const label = status === 'done' ? 'Javob tayyor' : JOB_STATUS[status] || status;
      say(r, label, 2.5);
      log('reception', label);
    },
  };

  function renderConnection() {
    const stamp = Number(lastSnap?.now);
    const date = Number.isFinite(stamp) && stamp > 0 ? new Date(stamp) : null;
    const live = !!date && Math.abs(Date.now() - stamp) < 30000;
    const connection = document.getElementById('officeConnectionText');
    if (connection) connection.textContent = live ? 'Jonli ulanish' : 'Ulanish kutilmoqda';
    const connectionDot = document.getElementById('officeConnectionDot');
    if (connectionDot) connectionDot.classList.toggle('offline', !live);
    const updated = document.getElementById('officeLastUpdate');
    if (updated) updated.textContent = date ? timeLabel(stamp) : '—';
  }

  function update(s) {
    lastSnap = s || null;
    s = s || {};
    renderConnection();
    if (!ctx) return;
    const names = s.settings?.agents || {};
    for (const [k, a] of Object.entries(actors)) if (names[k]?.name) a.name = names[k].name;
    if (s.managerName) actors.kibriddin.name = s.managerName;
    if (s.receptionName) actors.reception.name = s.receptionName;
    if (s.boss?.name) actors.boss.name = s.boss.name;
    if (demoUntil > 0) { if (!s.current && !s.chat) { panel(); return; } stopDemo(); }

    const cur = s.current;
    if ((cur?.id ?? null) !== prev.jobId) {
      if (prev.jobId !== null) ev.jobEnd(terminalStatus(s, prev.jobId));
      prev.jobId = cur?.id ?? null; prev.steps = {};
      if (cur) ev.jobStart(cur.text);
    }
    (cur?.steps || []).forEach((st, i) => {
      const id = `${i}:${st.agent}`;
      const old = prev.steps[id];
      if (!old) { ev.stepStart(st.agent, st.desc); if (st.endedAt) ev.stepEnd(st.agent, st.status === 'done'); }
      else {
        if (st.progress && st.progress !== old.progress && !st.endedAt) ev.progress(st.agent, st.progress);
        if (st.endedAt && !old.endedAt) ev.stepEnd(st.agent, st.status === 'done');
      }
      prev.steps[id] = { progress: st.progress, endedAt: st.endedAt };
    });
    const chatId = s.chat?.id ?? null;
    if (chatId !== prev.chatId) { if (prev.chatId !== null) ev.chatEnd(terminalStatus(s, prev.chatId)); prev.chatId = chatId; if (s.chat) ev.chat(s.chat.text); }
    hud(cur ? `Ishlanmoqda: ${clip(cur.text, 60)}` : s.chat ? 'Qabulxona javob yozmoqda' : "Jamoa bo'sh, vazifa kutmoqda", !!(cur || s.chat));
    panel();
  }

  function hud(text, busy) {
    const el = document.getElementById('hudActiveJob');
    if (el) { el.textContent = text; el.dataset.busy = busy ? '1' : ''; }
  }

  /* ---------- namoyish ---------- */
  function stopDemo() {
    demoTimers.forEach(clearTimeout); demoTimers = []; demoUntil = 0; timers = []; caption = null;
    for (const a of Object.values(actors)) { a.working = false; a.task = ''; a.say = null; }
    const b = document.getElementById('btnOfficeDemo'); if (b) { b.textContent = '▶ Namoyish'; b.setAttribute('aria-pressed', 'false'); }
  }

  function demo() {
    if (demoUntil > 0) { stopDemo(); update(lastSnap); return; }
    if (lastSnap?.current || lastSnap?.chat) { showToast('Namoyishni boshlash uchun faol vazifa yakunlanishini kuting.', 'warn'); return; }
    stopDemo(); demoUntil = 1;
    const demoButton = document.getElementById('btnOfficeDemo');
    demoButton.textContent = "■ To'xtatish";
    demoButton.setAttribute('aria-pressed', 'true');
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
    at(59, () => ev.jobEnd('done'));
    at(68, () => { stopDemo(); update(lastSnap); });
  }

  /* ---------- jamoa qatori: kim ishlayapti, bosilsa inspektor ochiladi ---------- */
  function roster() {
    const box = document.getElementById('officeRoster');
    if (!box) return;
    const all = Object.values(actors);
    const list = filterActors(all, rosterQuery, rosterFilter);
    const existing = new Map(Array.from(box.children).filter((b) => b.classList.contains('off-chip')).map((b) => [b.dataset.key, b]));
    const wanted = new Set(list.map((a) => a.key));
    for (const [key, b] of existing) if (!wanted.has(key)) b.remove();
    list.forEach((a) => {
      let b = existing.get(a.key);
      if (!b) {
        b = el('button', 'off-chip');
        b.type = 'button'; b.dataset.key = a.key;
        const copy = el('span', 'off-chip-copy');
        copy.append(el('b'), el('span'));
        const dot = el('i', 'off-chip-status');
        dot.setAttribute('aria-hidden', 'true');
        b.append(avatarFor(a, 'off-chip-avatar'), copy, dot);
        existing.set(a.key, b);
      }
      box.appendChild(b);
      b.dataset.key = a.key;
      b.style.setProperty('--c', a.color);
      b.classList.toggle('busy', !!a.working);
      b.classList.toggle('sel', selected === a.key);
      b.setAttribute('aria-pressed', String(selected === a.key));
      let avatar = b.querySelector('.off-chip-avatar');
      if (avatar && avatar.dataset.name !== a.name) {
        const next = avatarFor(a, 'off-chip-avatar');
        avatar.replaceWith(next); avatar = next;
      }
      if (avatar) {
        avatar.dataset.name = a.name;
        avatar.dataset.color = a.color;
        avatar.style.setProperty('--avatar-c', a.color);
      }
      const copy = b.querySelector('.off-chip-copy');
      const name = copy?.querySelector('b'), sub = copy?.querySelector('span');
      if (name && name.textContent !== a.name) name.textContent = a.name;
      const text = a.working ? clip(a.task || 'Ishlayapti', 34) : a.role;
      if (sub && sub.textContent !== text) sub.textContent = text;
      b.title = a.working && a.task ? `${a.name}: ${a.task}` : `${a.name} · ${a.role}`;
      b.setAttribute('aria-label', `${a.name}, ${a.role}${a.working ? `, ${a.task || 'ishlayapti'}` : ", bo'sh"}`);
    });
    const empty = document.getElementById('officeRosterEmpty');
    if (empty) {
      empty.hidden = list.length > 0;
      empty.textContent = rosterQuery ? 'Qidiruvga mos agent topilmadi.' : rosterFilter === 'busy' ? "Ishlaydigan agent yo'q." : "Bo'sh agent yo'q.";
    }
    const count = document.getElementById('officeRosterCount');
    if (count) count.textContent = `${list.length} / ${all.length} agent`;
  }

  let pendingSelect = null;
  function select(key) {
    if (!ctx) { pendingSelect = key; return; }
    if (!actors[key]) return;
    selected = key; inspector(); roster();
    document.getElementById('officeAgent')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  const has = (key) => CAST.some((c) => c.key === key);

  const historyRows = () => Array.isArray(lastSnap?.history) ? lastSnap.history : [];
  const todayDone = () => {
    const today = new Date().toDateString();
    return historyRows().filter((h) => {
      const date = new Date(h.endedAt || h.createdAt);
      return h.kind !== 'chat' && h.status === 'done' && !Number.isNaN(date.getTime()) && date.toDateString() === today;
    }).length;
  };

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const initials = (name) => {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    return `${[...(words[0] || 'A')][0] || 'A'}${[...(words[1] || '')][0] || ''}`;
  };
  const avatarFor = (a, cls = '') => {
    if (window.StudioIcons?.avatar) return window.StudioIcons.avatar(a.key, a.name, a.color, cls);
    const node = el('span', `agent-avatar ${cls}`.trim());
    node.dataset.agentAvatar = a.key; node.dataset.agent = a.key;
    node.dataset.name = a.name; node.dataset.color = a.color;
    node.style.setProperty('--avatar-c', a.color); node.setAttribute('aria-hidden', 'true');
    node.textContent = initials(a.name);
    return node;
  };
  let quickTargetSig = '';
  function quickTargetOptions() {
    const live = Array.isArray(lastSnap?.agents) && lastSnap.agents.length ? lastSnap.agents : Object.values(actors);
    const seen = new Set();
    return live.filter((a) => {
      if (!specialistKeys.includes(a?.key) || seen.has(a.key)) return false;
      seen.add(a.key); return true;
    });
  }

  function refreshQuickTargets() {
    const select = document.getElementById('officeQuickTaskTarget');
    if (!select) return;
    const options = quickTargetOptions();
    const sig = options.map((a) => `${a.key}:${a.name}:${a.role || ''}`).join('|');
    if (sig === quickTargetSig) return;
    quickTargetSig = sig;
    const current = select.value || 'all';
    select.textContent = '';
    const all = el('option'); all.value = 'all'; all.textContent = 'Barcha jamoaga · avto taqsimot'; select.appendChild(all);
    for (const a of options) {
      const option = el('option'); option.value = a.key; option.textContent = clip(`${a.name} · ${a.role || a.title || ''}`, 70); select.appendChild(option);
    }
    select.value = current === 'all' || options.some((a) => a.key === current) ? current : 'all';
  }

  async function sendOfficeTask(text, target = 'all', style = '') {
    const value = String(text || '').trim();
    if (!value) return { ok: false, error: 'Vazifa matni kiritilmadi' };
    if (value.length > 2000) return { ok: false, error: 'Vazifa 2000 belgidan oshmasin' };
    const res = await apiCall('/api/task', 'POST', { text: value, target: target || 'all', ...(style ? { style } : {}) });
    if (!res || res.ok === false) return { ok: false, error: res?.error || res?.detail || res?.reason || 'Vazifa yuborilmadi' };
    if (target === 'all') log('boss', `Barcha jamoaga vazifa: ${value}`);
    else {
      const meta = (Array.isArray(lastSnap?.agents) ? lastSnap.agents : []).find((item) => item.key === target) || {};
      const actor = actors[target] || meta;
      say(actors.boss, value);
      if (actors[target]) fx('hit', target);
      log('boss', `${actor.name || target}ga vazifa: ${value}`);
    }
    window.requestStateRefresh?.();
    return { ok: true, response: res };
  }

  function planSummary(plan) {
    const names = (plan.team || []).map((key) => actors[key]?.name || key);
    const effort = { low: 'past', medium: 'o‘rta', high: 'yuqori' }[plan.effort];
    return [plan.departmentName, names.length ? names.join(' → ') : actors.kibriddin?.name || 'Boshqaruvchi',
      effort ? `Model sa’y-harakati · ${effort}` : ''].filter(Boolean).join(' / ');
  }

  function renderPipeline() {
    const pipe = document.getElementById('officePipe');
    if (!pipe) return;
    pipe.textContent = '';
    const current = lastSnap?.current;
    if (!current) { pipe.appendChild(el('p', 'off-empty', lastSnap ? 'Faol vazifa yo‘q.' : 'Bot holati kutilmoqda.')); return; }
    const currentStatus = ['running', 'done', 'error', 'pending'].includes(current.status) ? current.status : 'running';
    const head = el('div', 'off-job-head');
    const title = el('div', 'off-job-title');
    title.append(el('b', 'off-job', clip(current.text || 'Vazifa', 160)), el('span', 'off-job-meta', `#${current.id ?? '—'} · ${current.source || 'panel'}${current.project ? ` · ${current.project}` : ''}`));
    head.append(title, el('span', `off-status-pill ${currentStatus === 'running' ? 'busy' : currentStatus}`, STEP_STATUS[currentStatus] || current.status || 'Faol'));
    pipe.appendChild(head);
    const meta = el('div', 'off-job-meta-row');
    meta.append(el('span', '', `Boshlangan: ${timeLabel(current.startedAt || current.createdAt)}`));
    if (current.mode) meta.appendChild(el('span', '', `Rejim: ${current.mode}`));
    pipe.appendChild(meta);
    if (current.plan) pipe.appendChild(el('p', 'off-job-route', planSummary(current.plan)));
    const steps = Array.isArray(current.steps) ? current.steps : [];
    if (!steps.length) { pipe.appendChild(el('div', 'off-step running', `${actors.kibriddin?.name || 'Boshqaruvchi'} rejalashtirmoqda`)); return; }
    for (const st of steps) {
      const status = ['running', 'done', 'error', 'pending'].includes(st.status) ? st.status : 'running';
      const row = el('div', `off-step ${status}`);
      const body = el('div', 'off-step-body');
      const stepTitle = el('div', 'off-step-title');
      stepTitle.append(el('b', '', actors[st.agent]?.name || st.agent || 'Agent'), el('span', `off-step-status ${status}`, STEP_STATUS[status] || status));
      body.append(stepTitle, el('p', 'off-step-desc', clip(st.progress || st.desc || '—', 180)));
      const duration = durationLabel(st.startedAt, st.endedAt);
      body.appendChild(el('div', 'off-step-time', `${timeLabel(st.startedAt)}${st.endedAt ? ` → ${timeLabel(st.endedAt)}` : ''}${duration ? ` · ${duration}` : ''}`));
      row.appendChild(body); pipe.appendChild(row);
    }
  }

  function renderQueue() {
    const box = document.getElementById('officeQueue');
    if (!box) return;
    const queue = Array.isArray(lastSnap?.queue) ? lastSnap.queue : [];
    const count = document.getElementById('officeQueueCount');
    if (count) count.textContent = `${queue.length} ta`;
    box.textContent = '';
    if (!queue.length) { box.appendChild(el('p', 'off-empty', 'Navbat bo‘sh.')); return; }
    queue.slice(0, 8).forEach((job, index) => {
      const row = el('div', 'off-queue-item');
      const head = el('div', 'off-queue-item-head');
      head.append(el('span', 'off-queue-index', `#${job.id ?? index + 1}`), el('b', '', clip(job.text || 'Vazifa', 120)));
      row.appendChild(head);
      const meta = el('div', 'off-queue-meta');
      meta.append(el('span', '', job.source || 'panel'), el('span', '', timeLabel(job.createdAt)));
      if (job.project) meta.appendChild(el('span', '', job.project));
      if (job.plan?.departmentName) meta.appendChild(el('span', '', job.plan.departmentName));
      row.appendChild(meta); box.appendChild(row);
    });
    if (queue.length > 8) box.appendChild(el('p', 'off-empty', `Yana ${queue.length - 8} ta vazifa navbatda.`));
  }

  function renderHistory() {
    const box = document.getElementById('officeHistory');
    if (!box) return;
    const filter = document.getElementById('officeHistoryFilter')?.value || 'all';
    const rows = historyRows().filter((job) => job.kind !== 'chat'
      && (filter === 'all' || (filter === 'done' ? job.status === 'done' : job.status !== 'done')));
    const signature = JSON.stringify([!!lastSnap, filter, ...rows]);
    if (signature === historySignature) return;
    historySignature = signature;
    box.replaceChildren();
    if (!rows.length) box.appendChild(el('p', 'off-empty', lastSnap ? 'Mos vazifa topilmadi.' : 'Bot holati kutilmoqda.'));
    for (const job of rows) {
      const button = el('button', 'off-history-item');
      button.type = 'button';
      button.dataset.jobId = String(job.id);
      const title = el('span', 'off-history-copy');
      const date = new Date(job.endedAt || job.createdAt);
      title.append(el('b', '', clip(job.text || 'Vazifa', 115)), el('small', '',
        [`#${job.id}`, Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('uz-UZ'), job.plan?.departmentName].filter(Boolean).join(' · ')));
      button.append(title, el('span', `off-status-pill ${job.status === 'done' ? 'done' : 'error'}`, JOB_STATUS[job.status] || job.status));
      box.appendChild(button);
    }
  }

  async function openResult(jobId) {
    const box = document.getElementById('officeResult');
    const request = ++resultRequest;
    box.hidden = false;
    box.textContent = `#${jobId} natijasi yuklanmoqda…`;
    try {
      const result = await apiCall('/api/job-result', 'POST', { id: jobId });
      if (request !== resultRequest) return;
      if (!result?.found) { box.textContent = result?.error || 'Vazifa natijasi mavjud emas.'; return; }
      const close = el('button', 'off-icon-button', '×');
      close.type = 'button'; close.setAttribute('aria-label', 'Natijani yopish');
      close.addEventListener('click', () => { box.hidden = true; });
      const header = el('div', 'off-result-head');
      header.append(el('b', '', `#${jobId} · ${JOB_STATUS[result.status] || result.status}`), close);
      const verdict = { PASS: 'Agent tekshiruvidan o‘tdi', FAIL: 'Agent tekshiruvidan o‘tmadi', UNVERIFIED: 'Tekshiruv tasdiqlanmagan' }[result.verdict];
      const meta = [verdict, result.tokens ? `${result.tokens.toLocaleString()} token` : '',
        Number.isFinite(result.costUsd) ? `$${result.costUsd.toFixed(3)}` : ''].filter(Boolean);
      box.replaceChildren(header);
      if (meta.length) box.appendChild(el('p', 'off-job-route', meta.join(' · ')));
      box.appendChild(el('p', 'off-result-text', result.text || 'Natija matni arxivda mavjud emas.'));
      if (result.files?.length) {
        const files = el('ul', 'off-result-files');
        for (const file of result.files) files.appendChild(el('li', '', file));
        box.appendChild(files);
      }
      box.scrollIntoView?.({ block: 'nearest' });
    } catch (error) {
      if (request === resultRequest) box.textContent = error?.message || 'Natija yuklanmadi.';
    }
  }

  function panel() {
    roster();
    refreshQuickTargets();
    const s = lastSnap;
    const stats = document.getElementById('officeStats');
    if (stats) {
      stats.textContent = '';
      if (!s) {
        stats.appendChild(el('p', 'off-empty', 'Bot snapshot kutilmoqda. Jamoa statistikasi uchun bot ulanishi kerak.'));
      } else {
        const daily = Array.isArray(s.daily) ? s.daily.at(-1) : null;
        const cost = Number(daily?.usd ?? s.cost?.today ?? 0);
        const rows = [['Faol vazifalar', s.current ? 1 : 0], ['Navbatda', Array.isArray(s.queue) ? s.queue.length : 0], ['Bugun tayyor', todayDone()], ['Bugungi xarajat', `$${Number.isFinite(cost) ? cost.toFixed(2) : '0.00'}`], ['AI dvigatel', s.engine || '—'], ['Ruxsat rejimi', s.modeText || s.mode || '—']];
        for (const [k, v] of rows) { const c = el('div', 'off-stat'); c.append(el('span', '', k), el('b', '', v)); stats.appendChild(c); }
      }
    }
    renderPipeline();
    renderQueue();
    renderHistory();
    window.OfficePanels?.update(lastSnap, actors);
  }

  function inspector() {
    const box = document.getElementById('officeAgent');
    if (!box) return;
    box.textContent = '';
    box.hidden = !selected;
    if (!selected) return;
    const a = actors[selected];
    if (!a) { selected = null; box.hidden = true; return; }
    const runs = historyRows().filter((h) => h.agentsMs?.[a.key]);
    const mins = runs.reduce((n, h) => n + h.agentsMs[a.key], 0) / 60000;
    const meta = (Array.isArray(lastSnap?.agents) ? lastSnap.agents : []).find((item) => item.key === a.key) || {};
    const head = el('div', 'off-inspector-head');
    const identity = el('div', 'off-inspector-id');
    identity.append(el('b', 'off-job', a.name), el('span', 'off-inspector-role', a.role));
    if (meta.title) identity.appendChild(el('small', 'off-inspector-title', meta.title));
    head.append(avatarFor(a, 'off-inspector-avatar'), identity);
    const close = el('button', 'off-icon-button', '×');
    close.type = 'button'; close.setAttribute('aria-label', 'Agent inspektorini yopish');
    close.addEventListener('click', () => { selected = null; inspector(); roster(); });
    head.appendChild(close);
    const status = el('span', `off-status-pill ${a.working ? 'busy' : 'idle'}`, a.working ? 'Ishlayapti' : "Bo'sh");
    const stats = el('div', 'off-inspector-stats');
    for (const [label, value] of [['Ish', runs.length], ['Ish vaqti', `${mins.toFixed(1)} daq`]]) {
      const item = el('div'); item.append(el('span', '', label), el('b', '', value)); stats.appendChild(item);
    }
    const description = a.working
      ? `Faol topshiriq: ${clip(a.task || 'ishlayapti', 100)}`
      : `Hozircha bo'sh · Tarixda ${runs.length} ta ish, jami ${mins.toFixed(1)} daqiqa.`;
    box.append(head, status, el('p', 'off-empty', description), stats);
    if (meta.bio) box.appendChild(el('p', 'off-inspector-bio', meta.bio));
    if (!specialistKeys.includes(a.key) && a.key !== 'kibriddin') return;
    const form = el('form', 'off-form'), input = el('input'), btn = el('button', 'btn small primary', 'Topshiriq yuborish');
    input.type = 'text'; input.placeholder = `${a.name}ga vazifa yozing`; input.maxLength = 2000; btn.type = 'submit';
    input.setAttribute('aria-label', `${a.name}ga vazifa matni`);
    form.append(input, btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const value = input.value.trim();
      if (!value) return;
      btn.disabled = true;
      const target = targetFor(a.key);
      try {
        const result = await sendOfficeTask(value, target);
        if (result.ok) { input.value = ''; showToast('Vazifa yuborildi', 'success'); }
        else showToast(result.error || 'Vazifa yuborilmadi', 'error');
      } catch (error) {
        showToast(error?.message || 'Vazifa yuborilmadi', 'error');
      } finally {
        btn.disabled = false;
      }
    });
    box.appendChild(form);
    input.focus({ preventScroll: true });
  }


  /* ---------- sahna ---------- */
  // ekran chastotasi: 120 Hz gacha har kadr, undan yuqorisida butun songa bo'linadi (240 -> 120)
  const RATES = [60, 75, 90, 100, 120, 144, 165, 180, 240, 360];
  const pace = { hz: 0, div: 1, base: 1, retry: 0, tick: 0, samples: [], prev: 0, frames: 0, from: 0, level: 0, hold: 0, good: 0, fps: 0, manual: false };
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
    if (document.hidden || span > 1600 || pace.manual) return;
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
      const fallback = document.getElementById('officeSceneFallback');
      if (!window.OfficeScene) {
        if (fallback) fallback.hidden = false;
      } else if (!sceneRenderFailed) {
        try {
          window.OfficeScene.render(ctx, { actors, t, w, h, selected, caption: shown, info, fps: pace.fps ? `${pace.fps} FPS · ${pace.hz} Hz` : '' });
          if (fallback) fallback.hidden = true;
        } catch {
          sceneRenderFailed = true;
          if (fallback) fallback.hidden = false;
        }
      }
    }
    raf = requestAnimationFrame(frame);
  }

  const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; };
  const info = (key) => {
    const runs = historyRows().filter((h) => h.agentsMs?.[key]);
    return { runs: runs.length, mins: runs.reduce((n, h) => n + h.agentsMs[key], 0) / 60000 };
  };

  function initQuickTask() {
    const form = document.getElementById('officeQuickTask');
    const input = document.getElementById('officeQuickTaskInput');
    const target = document.getElementById('officeQuickTaskTarget');
    const button = document.getElementById('officeQuickTaskSend');
    const status = document.getElementById('officeQuickTaskStatus');
    if (!form || !input || !target || !button) return;
    const style = document.getElementById('officeQuickTaskStyle');
    const preview = document.getElementById('officeTaskPlan');
    const previewButton = document.getElementById('btnOfficePlan');
    let previewVersion = 0;
    const clearPreview = () => {
      previewVersion += 1;
      if (preview) preview.hidden = true;
    };
    input.addEventListener('input', clearPreview);
    target.addEventListener('change', clearPreview);
    style?.addEventListener('change', clearPreview);
    const setStatus = (text, type = '') => { if (status) { status.textContent = text; status.dataset.type = type; } };
    refreshQuickTargets();
    previewButton?.addEventListener('click', async () => {
      const text = input.value.trim();
      if (!text) { setStatus('Vazifa matnini kiriting.', 'error'); input.focus(); return; }
      const version = ++previewVersion;
      setStatus('');
      preview.hidden = false;
      preview.textContent = 'Reja hisoblanmoqda…';
      try {
        const result = await apiCall('/api/task', 'POST', { preview: true, text, target: target.value, style: style?.value });
        if (version !== previewVersion) return;
        if (!result?.plan) { preview.textContent = result?.error || 'Reja mavjud emas.'; return; }
        preview.replaceChildren(el('b', '', planSummary(result.plan)), el('span', '', result.plan.why));
      } catch (error) {
        if (version === previewVersion) preview.textContent = error?.message || 'Rejani yuklab bo‘lmadi.';
      }
    });
    document.getElementById('btnOfficeCompose')?.addEventListener('click', () => input.focus());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (button.disabled) return;
      const value = input.value.trim();
      if (!value) { setStatus('Vazifa matni kiritilmadi', 'error'); input.focus(); return; }
      const oldLabel = button.textContent;
      button.disabled = true; button.textContent = 'Yuborilmoqda...'; setStatus('Vazifa yuborilmoqda...', 'busy');
      try {
        const result = await sendOfficeTask(value, target.value || 'all', style?.value);
        if (!result.ok) { setStatus(result.error || 'Vazifa yuborilmadi', 'error'); showToast(result.error || 'Vazifa yuborilmadi', 'error'); return; }
        if (input.value.trim() === value) { input.value = ''; clearPreview(); }
        const id = result.response?.job?.id;
        setStatus(id ? `Vazifa #${id} qabul qilindi` : 'Vazifa qabul qilindi', 'success');
      } catch (error) {
        setStatus(error?.message || 'Vazifa yuborilmadi', 'error'); showToast(error?.message || 'Vazifa yuborilmadi', 'error');
      } finally {
        button.disabled = false; button.textContent = oldLabel;
      }
    });
  }

  function init() {
    canvas = document.getElementById('pix');
    if (!canvas) return false;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    window.addEventListener('resize', recalibrate);
    ctx = canvas.getContext('2d');
    makeActors();
    initQuickTask();
    document.getElementById('officeHistoryFilter')?.addEventListener('change', () => {
      resultRequest += 1;
      document.getElementById('officeResult').hidden = true;
      renderHistory();
    });
    document.getElementById('officeHistory')?.addEventListener('click', (event) => {
      const job = event.target.closest('[data-job-id]');
      if (job) openResult(Number(job.dataset.jobId));
    });
    document.getElementById('officeRosterSearch')?.addEventListener('input', (e) => { rosterQuery = e.target.value; roster(); });
    document.getElementById('officeRosterFilter')?.addEventListener('change', (e) => { rosterFilter = e.target.value; roster(); });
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
    canvas.addEventListener('keydown', (e) => {
      const scene = scene3d();
      if (!scene) return;
      if (e.key === '+' || e.key === '=') { e.preventDefault(); scene.zoom(1.3); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); scene.zoom(1 / 1.3); }
      else if (e.key === '0') { e.preventDefault(); scene.reset(); }
      else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const dx = e.key === 'ArrowLeft' ? -45 : e.key === 'ArrowRight' ? 45 : 0;
        const dy = e.key === 'ArrowUp' ? -35 : e.key === 'ArrowDown' ? 35 : 0;
        scene.rotate(dx, dy);
      }
    });
    document.getElementById('officeSceneQuality')?.addEventListener('change', (e) => {
      sceneQuality = e.target.value;
      if (sceneQuality === 'auto') {
        pace.manual = false; pace.level = 0; pace.good = 0; pace.hold = 0;
        window.OfficeScene?.setLevel(0);
      } else {
        pace.manual = true; pace.level = Number(sceneQuality);
        window.OfficeScene?.setLevel(pace.level);
      }
    });
    document.getElementById('btnSceneIn')?.addEventListener('click', () => scene3d()?.zoom(1.3));
    document.getElementById('btnSceneOut')?.addEventListener('click', () => scene3d()?.zoom(1 / 1.3));
    document.getElementById('btnSceneReset')?.addEventListener('click', () => scene3d()?.reset());
    document.getElementById('btnOfficeSound')?.addEventListener('click', (e) => {
      sound = !sound;
      e.currentTarget.textContent = sound ? '🔔 Ovoz yoqiq' : '🔕 Ovoz o\'chiq';
      e.currentTarget.setAttribute('aria-pressed', String(sound));
      beep(660);
    });
    document.getElementById('btnOfficeFull')?.addEventListener('click', (e) => {
      const v = document.getElementById('pixViewport');
      if (!v) return;
      const focused = v.classList.toggle('office-focus');
      e.currentTarget.textContent = focused ? '⛶ Kichik' : "⛶ To'liq ekran";
      e.currentTarget.setAttribute('aria-pressed', String(focused));
      window.dispatchEvent(new Event('resize'));
    });
    document.addEventListener('keydown', (e) => {
      const v = document.getElementById('pixViewport');
      const b = document.getElementById('btnOfficeFull');
      if (e.key === 'Escape' && v?.classList.contains('office-focus')) {
        v.classList.remove('office-focus');
        if (b) { b.textContent = "⛶ To'liq ekran"; b.setAttribute('aria-pressed', 'false'); }
        window.dispatchEvent(new Event('resize'));
      }
    });
    const sceneToggle = document.getElementById('btnOfficeScene');
    const viewport = document.getElementById('pixViewport');
    const demoButton = document.getElementById('btnOfficeDemo');
    const fullButton = document.getElementById('btnOfficeFull');
    sceneToggle?.addEventListener('click', () => {
      if (!viewport) return;
      if (demoUntil > 0) { stopDemo(); update(lastSnap); }
      viewport.hidden = !viewport.hidden;
      sceneToggle.setAttribute('aria-expanded', String(!viewport.hidden));
      sceneToggle.textContent = viewport.hidden ? '3D sahnani ochish' : '3D sahnani yig‘ish';
      if (demoButton) demoButton.disabled = viewport.hidden;
      if (fullButton) fullButton.disabled = viewport.hidden;
      if (!viewport.hidden) start();
    });
    demoButton?.addEventListener('click', demo);
    setInterval(() => { if (document.getElementById('view-ofis')?.classList.contains('active')) renderConnection(); }, 2000);
    renderFeed(); panel();
    return true;
  }

  function start() {
    if (!ctx) { if (!init()) return; if (lastSnap) update(lastSnap); }
    if (!raf) { recalibrate(); last = performance.now(); raf = requestAnimationFrame(frame); }
    if (pendingSelect) { const key = pendingSelect; pendingSelect = null; select(key); }
  }

  return { start, update, demo, select, has, _helpers: { filterActors, timeLabel, durationLabel, targetFor, sendOfficeTask }, _state: () => ({ actors, feed, rosterQuery, rosterFilter, sceneQuality }) };
})();

function renderOfficeCanvas() { requestAnimationFrame(() => Office.start()); }

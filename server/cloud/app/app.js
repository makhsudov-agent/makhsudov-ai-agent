'use strict';
/*
 * Makhsudov AI Agent: Telegram Mini App (bulutda, doim ishlaydi).
 * Kirish faqat Telegram imzosi bilan (initData): server uni Telegram'ning Ed25519 kaliti bilan tekshiradi.
 * Kompyuterda (Telegram Desktop) to'liq ekranda ilova ko'rinishida, telefonda oddiy ilova bo'lib ochiladi.
 */
(() => {
  const tg = window.Telegram && window.Telegram.WebApp;
  // Android ilovasi (WebView) o'zining ko'prigini beradi: sessiya telefonda saqlanadi, Telegram kerak emas
  const native = window.MakhsudovNative || null;
  const nat = (fn, ...a) => { try { return native && native[fn] ? native[fn](...a) : null; } catch { return null; } };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => '$' + (Number(v) || 0).toFixed(2);
  const STATUS = { interrupted: '⚠️', done: '✅', error: '❌', failed: '❌', timeout: '⌛', cancelled: '➖', running: '⏳', queued: '🕒' };
  const AGENTS = [
    { key: 'kibriddin', icon: '👔', role: 'Boshqaruvchi', def: 'Sardor' },
    { key: 'reception', icon: '💁', role: 'Qabulxona', def: 'Zilola' },
    { key: 'peter', icon: '📝', role: 'Prompter', def: 'Peter' },
    { key: 'mark', icon: '🎨', role: 'Dizayner', def: 'Mark' },
    { key: 'jackson', icon: '💻', role: 'Dasturchi', def: 'Jackson' },
    { key: 'tester', icon: '🧪', role: 'Tekshiruvchi', def: 'Tester' },
    { key: 'abbos-marketing', icon: '📊', role: 'Taqdimotchi', def: 'Abbos' },
  ];
  const IDEAS = [
    'Bugungi ishlarim uchun aniq reja tuzib ber',
    'Mahsulotim uchun bir sahifalik sayt yasab ber',
    'Yuklamalar papkasini turlar bo\'yicha tartibla',
    'Shu hafta uchun 5 ta Instagram post g\'oyasi va matni',
  ];
  const DESKTOP = ['tdesktop', 'macos', 'weba', 'webk', 'web', 'unigram'];

  const qs = new URLSearchParams(location.search);
  const startParam = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || '';
  const loginNonce = qs.get('login') || (startParam.startsWith('login_') ? startParam.slice(6) : '');
  let inst = (qs.get('i') || (startParam.startsWith('i_') ? startParam.slice(2) : '') || store('get', 'mk_i') || '').toLowerCase();
  let session = native ? String(nat('getSession') || '') : (store('get', 'mk_s', true) || '');
  let me = null;
  let view = null;
  let kind = 'task';
  let mkind = 'fact';
  let pollT = 0;
  let editing = '';

  function store(op, k, temp, v) {
    try { const s = temp ? sessionStorage : localStorage; if (op === 'get') return s.getItem(k); if (op === 'set') s.setItem(k, v); else s.removeItem(k); } catch { /* yopiq */ }
    return null;
  }
  const haptic = (k) => { try { if (k === 'ok' || k === 'err') tg.HapticFeedback.notificationOccurred(k === 'ok' ? 'success' : 'error'); else tg.HapticFeedback.impactOccurred('light'); } catch { /* */ } };
  function toast(text, ms = 2800) {
    const t = $('toast'); t.textContent = text; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
  }
  function gate(text, err = false, retry = false) {
    $('gateText').textContent = text; $('gate').classList.toggle('err', err); $('gate').hidden = false;
    $('gateRetry').hidden = !retry; $('app').hidden = true; $('loginDone').hidden = true;
  }
  const confirmBox = (text) => new Promise((resolve) => { if (tg && tg.showConfirm) tg.showConfirm(text, (ok) => resolve(!!ok)); else resolve(window.confirm(text)); });

  function setupTelegram() {
    if (!tg) return;
    try { tg.ready(); } catch { /* */ }
    const desktop = DESKTOP.includes(tg.platform);
    document.documentElement.classList.toggle('desktop', desktop);
    try { tg.expand(); } catch { /* */ }
    // To'liq ekran (requestFullscreen) ataylab so'ralmaydi: Telegram Desktop'da (Windows, WebView2) oyna to'liq
    // ekranga o'tayotganda WebView yiqiladi va «Произошёл сбой WebView» chiqadi (kirish ham, boshqaruv ham ochilmaydi).
    // Kompyuterda oynani Telegram'ning o'zida kattalashtirish mumkin; telefonda expand() yetarli.
    try { if (tg.disableVerticalSwipes) tg.disableVerticalSwipes(); } catch { /* */ }
    const paint = () => {
      const light = tg.colorScheme === 'light';
      document.documentElement.classList.toggle('light', light);
      try { tg.setHeaderColor(light ? '#f3f3f6' : '#07070a'); tg.setBackgroundColor(light ? '#f3f3f6' : '#07070a'); } catch { /* */ }
    };
    paint();
    try { if (tg.onEvent) tg.onEvent('themeChanged', paint); } catch { /* */ }
  }

  // ------------------------------------------------------------------ server
  async function call(path, body, retried) {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(session ? { authorization: 'Bearer ' + session } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && native && session) { nat('sessionExpired'); }
    if (res.status === 401 && !retried && inst && tg && tg.initData) { session = ''; await authByInstance(); return call(path, body, true); }
    if (!res.ok || data.ok === false) { const e = new Error(data.error || ('Xato ' + res.status)); e.status = res.status; throw e; }
    return data;
  }
  function setSession(s) { if (native) return; session = s || ''; if (s) store('set', 'mk_s', true, s); else store('del', 'mk_s', true); }
  function setInst(i) { inst = String(i || '').toLowerCase(); if (inst) store('set', 'mk_i', false, inst); }

  async function authByInstance() {
    const r = await fetch('/api/app/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ i: inst, initData: tg.initData }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.session) { const e = new Error(d.error || 'Kirish rad etildi'); e.status = r.status; throw e; }
    setSession(d.session);
    return d;
  }

  // ------------------------------------------------------------------ kirish
  async function start() {
    if (native) {
      document.documentElement.classList.add('native');
      if (!session) { nat('showPairing'); return gate('Telefonni hisobga ulang…'); }
      return openApp();
    }
    setupTelegram();
    if (!tg || !tg.initData) return gate('Bu ilova Telegram ichida ochiladi: botingizdagi «Boshqaruv» tugmasini bosing.', true);
    if (loginNonce && !store('get', 'mk_done_' + loginNonce, true)) {
      const approved = await confirmBox('Kompyuterdagi dastur hisobingizga kirishga ruxsat berasizmi? Faqat siz ochgan havolani tasdiqlang.');
      if (!approved) return gate('Kirish rad etildi. Hech qanday sessiya yaratilmadi.', true);
      return confirmLogin();
    }
    try {
      if (inst) {
        const d = await authByInstance();
        if (d.isNew) return welcomeNew(d.account);
      } else if (!session) return gate('Botingizdagi «Boshqaruv» menyu tugmasidan oching. Agar kompyuterdagi dasturda hali kirmagan bo\'lsangiz, dasturda «Telegram orqali kirish»ni bosing.', true);
    } catch (e) {
      if (e.status === 404 && inst) store('del', 'mk_i');
      return gate(e.message, true, true);
    }
    return openApp();
  }

  async function confirmLogin() {
    gate('Kirish tasdiqlanmoqda…');
    let d;
    try {
      const r = await fetch('/api/login/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nonce: loginNonce, initData: tg.initData, confirm: true }) });
      d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || 'Kirish rad etildi');
    } catch (e) { haptic('err'); return gate(e.message, true); }
    store('set', 'mk_done_' + loginNonce, true, '1');
    setSession(d.session);
    haptic('ok');
    me = { account: d.account, instances: [] };
    $('gate').hidden = true; $('loginDone').hidden = false;
    if (d.isNew) {
      $('ldTitle').textContent = 'Xush kelibsiz!';
      $('ldText').textContent = 'Hisobingiz yaratildi. Dastur o\'zi kiradi. Endi ismingiz va agentlaringiz nomlarini kiriting.';
      fillProfile('r', d.account);
      $('regForm').hidden = false;
    } else {
      $('ldTitle').textContent = `Xush kelibsiz, ${d.account.firstName || ''}`.trim();
      $('ldText').textContent = 'Kirish tasdiqlandi. Kompyuterdagi dastur hisobingizga o\'zi kiradi va eski ma\'lumotlaringiz (ismlar, xotira) tiklanadi.';
      $('ldOpen').hidden = false;
    }
    return undefined;
  }

  /** Menyu tugmasidan birinchi kirish: hisob yaratildi, ismlar kompyuterdagi sozlamalardan oldindan to'ldiriladi. */
  async function welcomeNew(account) {
    me = { account, instances: [] };
    const prof = { ...(account.profile || {}) };
    try {
      const st = (await call('/api/state?i=' + encodeURIComponent(inst))).state || {};
      if (!prof.team_name && st.teamName) prof.team_name = st.teamName;
      if (!prof.agents && Array.isArray(st.agents)) { prof.agents = {}; for (const a of st.agents) if (a && a.key && a.name) prof.agents[a.key] = { name: a.name }; }
    } catch { /* holat hali kelmagan: standart nomlar */ }
    $('gate').hidden = true; $('loginDone').hidden = false;
    $('ldTitle').textContent = 'Xush kelibsiz!';
    $('ldText').textContent = 'Hisobingiz yaratildi. Ismingiz va agentlaringiz nomlarini tekshirib, saqlang: ular hisobingizda turadi va boshqa kompyuterda ham tiklanadi.';
    fillProfile('r', { ...account, profile: prof });
    $('regForm').hidden = false;
    haptic('ok');
  }

  async function openApp() {
    gate('Yuklanmoqda…');
    try { await loadMe(); } catch (e) {
      const c = !e.status ? readCache() : null;
      if (!c) return gate(!e.status ? 'Internet yo\'q. Ulanishni tekshirib, qayta urinib ko\'ring.' : e.message, true, true);
      me = c.me; if (c.view) view = c.view;
    }
    if (!inst && me.instances.length) setInst(me.instances[0].id);
    $('gate').hidden = true; $('loginDone').hidden = true; $('app').hidden = false;
    renderAccount();
    await refresh();
    schedule();
    return undefined;
  }

  async function loadMe() {
    me = await call('/api/me');
    writeCache();
    return me;
  }
  // Oxirgi holat telefonda saqlanadi: internet bo'lmasa ham ilova oxirgi ma'lumotni ko'rsatadi
  function readCache() { try { const c = JSON.parse(store('get', 'mk_cache') || 'null'); return c && c.me ? c : null; } catch { return null; } }
  function writeCache() { try { store('set', 'mk_cache', false, JSON.stringify({ me, view, at: Date.now() })); } catch { /* */ } }

  // ------------------------------------------------------------------ holat
  async function refresh() {
    if (!inst) { renderNoComputer(); return; }
    try {
      view = await call('/api/state?i=' + encodeURIComponent(inst));
      writeCache();
      render();
    } catch (e) {
      if (e.status === 404) { renderNoComputer(); return; }
      const c = readCache();
      if (!view && c && c.view) { view = { ...c.view, online: false }; render(); }
      setLive(false, 'aloqa yo\'q' + (c && c.at ? ' · ' + ago(c.at) : ''));
    }
  }
  function schedule() {
    clearInterval(pollT);
    pollT = setInterval(() => { if (document.visibilityState === 'visible' && !editing) refresh(); }, 4000);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !$('app').hidden) refresh(); });
  setInterval(() => {
    const t = document.querySelector('.timer[data-start]');
    if (t) t.textContent = dur(Date.now() - Number(t.dataset.start));
  }, 1000);

  function setLive(on, text) {
    const p = $('live'); p.classList.toggle('on', !!on); p.classList.toggle('off', !on);
    p.querySelector('b').textContent = text;
    $('offline').hidden = !!on || !inst;
  }
  function dur(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)} soat ${m % 60} daq` : `${m}:${String(s % 60).padStart(2, '0')}`;
  }
  function ago(t) {
    if (!t) return '';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'hozirgina';
    if (m < 60) return `${m} daq oldin`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h} soat oldin` : `${Math.round(h / 24)} kun oldin`;
  }
  const agentName = (key) => {
    const p = (me && me.account && me.account.profile && me.account.profile.agents) || {};
    const s = (view && view.state && (view.state.agents || []).find((a) => a.key === key)) || null;
    const d = AGENTS.find((a) => a.key === key) || { icon: '🤖', def: key };
    return { name: (p[key] && p[key].name) || (s && s.name) || d.def, icon: (s && s.icon) || d.icon };
  };

  function renderNoComputer() {
    $('team').textContent = (me && me.account && me.account.profile && me.account.profile.team_name) || 'Boshqaruv';
    $('sub').textContent = 'Kompyuter ulanmagan';
    setLive(false, 'ulanmagan');
    $('offline').hidden = false;
    $('offline').textContent = 'Bu hisobga hali kompyuter ulanmagan. Kompyuterda Makhsudov AI Agent dasturini o\'rnating va «Telegram orqali kirish»ni bosing.';
    $('now').innerHTML = '<div class="idle"><span class="big">💻</span><div><b>Kompyuter kutilmoqda</b><p class="muted">Dastur ulanishi bilan bu yerda ishlar ko\'rinadi.</p></div></div>';
    renderMemory(); renderComputers();
  }

  function render() {
    const s = (view && view.state) || {};
    const prof = (me && me.account && me.account.profile) || {};
    $('team').textContent = s.teamName || prof.team_name || 'Boshqaruv';
    $('sub').textContent = [s.managerName ? `${s.managerName} boshqaradi` : '', s.modeText || ''].filter(Boolean).join(' · ') || '—';
    $('offline').textContent = 'Kompyuteringiz hozir oflayn. Buyruqlar navbatda turadi va dastur ishga tushishi bilan bajariladi.';
    setLive(view.online, view.online ? (s.current ? 'ishlayapti' : 'onlayn') : (view.seenAt ? 'oflayn · ' + ago(view.seenAt) : 'oflayn'));
    const cost = s.cost || {};
    $('kToday').textContent = money(cost.today);
    $('kWeek').textContent = money(cost.week);
    const h = s.history || [];
    const fin = h.filter((x) => x && x.status !== 'cancelled');
    $('kRate').textContent = fin.length ? Math.round(100 * fin.filter((x) => x.status === 'done').length / fin.length) + '%' : '—';
    const tk = s.tokens ? s.tokens.today : 0;
    $('kTok').textContent = tk >= 1e6 ? (tk / 1e6).toFixed(1) + 'M' : tk >= 1e3 ? Math.round(tk / 1e3) + 'K' : String(tk || 0);
    $('qMode').textContent = s.mode === 'full' ? 'To\'liq' : 'Xavfsiz';
    $('sMode').textContent = s.mode === 'full' ? 'To\'liq' : 'Xavfsiz';
    $('sMode').classList.toggle('full', s.mode === 'full');
    if (s.engine && document.activeElement !== $('sEngine')) {
      const v = ['claude', 'openbot', 'antigravity', 'gateway', 'zaxira'].includes(s.engine) ? (s.engine === 'zaxira' ? 'gateway' : s.engine) : 'auto';
      $('sEngine').value = v;
    }
    renderNow(s); renderChart(s); renderHistory(s); renderThread(); renderComputers();
    $('railFoot').textContent = view.stateAt ? 'Yangilandi: ' + ago(view.stateAt) : '';
  }

  function renderNow(s) {
    const c = s.current;
    if (!c) {
      const q = (s.queue || []).length;
      $('now').innerHTML = `<div class="idle"><span class="big">${view.online ? '😴' : '🌙'}</span><div><b>${view.online ? 'Hozir bo\'sh' : 'Kompyuter oflayn'}</b><p class="muted">${q ? `Navbatda ${q} ta vazifa` : 'Yangi buyruq berish uchun «Buyruq» bo\'limiga o\'ting.'}</p></div></div>`;
      return;
    }
    const steps = (c.steps || []).map((st) => {
      const a = agentName(st.agent);
      const cls = st.status === 'running' ? 'run' : st.status === 'done' ? 'done' : '';
      return `<span class="step ${cls}">${esc(a.icon)} ${esc(a.name)} ${st.status === 'running' ? '⏳' : st.status === 'done' ? '✓' : '!'}</span>`;
    }).join('');
    $('now').innerHTML = `<p class="label">Ishlayapti · #${esc(c.id)} · <span class="timer" data-start="${Number(c.startedAt) || Date.now()}">${dur(Date.now() - (Number(c.startedAt) || Date.now()))}</span></p>
      <p class="title">${esc(c.text)}</p><div class="steps">${steps}</div>
      <button class="danger" data-act="cancel">To'xtatish</button>`;
  }

  function renderChart(s) {
    const days = s.daily || [];
    const max = Math.max(0.01, ...days.map((d) => Number(d.cost) || 0));
    const w = 320 / Math.max(1, days.length);
    const bars = days.map((d, i) => {
      const v = Number(d.cost) || 0;
      const hh = Math.max(v > 0 ? 3 : 1, (v / max) * 96);
      return `<rect x="${(i * w + 2).toFixed(1)}" y="${(104 - hh).toFixed(1)}" width="${Math.max(1, w - 4).toFixed(1)}" height="${hh.toFixed(1)}" rx="3" class="${i === days.length - 1 ? 'today' : ''}"><title>${esc(d.date)}: ${money(v)}</title></rect>`;
    }).join('');
    $('chart').innerHTML = `<line x1="0" y1="104.5" x2="320" y2="104.5"/>${bars}`;
    $('chartSum').textContent = days.length ? 'jami ' + money(days.reduce((a, d) => a + (Number(d.cost) || 0), 0)) : '';
    $('cx0').textContent = days[0] ? String(days[0].date || '').slice(5).split('-').reverse().join('.') : '';
  }

  function renderHistory(s) {
    const h = (s.history || []).filter(Boolean).slice(0, 8);
    $('qCount').textContent = (s.queue || []).length ? `navbatda ${(s.queue || []).length}` : '';
    $('history').innerHTML = h.length ? h.map((x) => `<li><span class="ico">${STATUS[x.status] || '•'}</span><span class="t">${esc(x.text)}<small>${ago(x.endedAt || x.startedAt)}</small></span><span class="m">${x.costUsd != null ? money(x.costUsd) : ''}<br>${x.durationMs ? dur(x.durationMs) : ''}</span></li>`).join('') : '<li class="empty">Hali ish bajarilmagan</li>';
  }

  const KIND_TEXT = { cancel: '⏹ Joriy ishni to\'xtatish', clear_queue: '🧹 Navbatni tozalash', new_session: '🆕 Yangi suhbat', call: '📞 Qo\'ng\'iroq', mode: '🔐 Rejimni o\'zgartirish', engine: '⚙️ AI dvigateli', settings: '⚙️ Sozlamalar' };
  function renderThread() {
    const list = ((view && view.commands) || []).slice().reverse();
    $('cmdCount').textContent = list.length ? `${list.length} ta` : '';
    if (!list.length) { $('thread').innerHTML = '<li class="empty">Hali buyruq berilmagan. Chapdagi maydonga yozing.</li>'; return; }
    $('thread').innerHTML = list.map((c) => {
      const p = c.payload || {};
      const mine = (c.kind === 'task' || c.kind === 'chat') ? `${c.kind === 'task' ? '🧠 ' : ''}${p.text || ''}` : (KIND_TEXT[c.kind] || c.kind) + (p.mode ? `: ${p.mode === 'full' ? 'to\'liq' : 'xavfsiz'}` : p.engine ? `: ${p.engine}` : '');
      let ai;
      if (c.status === 'new') ai = `<div class="bubble ai wait">${view.online ? 'Kompyuterga yuborilmoqda…' : 'Navbatda: kompyuter yoqilishi bilan bajariladi'}</div>`;
      else if (c.status === 'sent') ai = '<div class="bubble ai wait">Bajarilmoqda…</div>';
      else ai = `<div class="bubble ai ${c.status === 'error' ? 'err' : ''}">${esc(c.result || (c.status === 'done' ? 'Bajarildi' : 'Xato'))}</div>`;
      return `<li class="msg"><div class="bubble me">${esc(mine)}</div>${ai}<span class="meta">${ago(c.createdAt)}</span></li>`;
    }).join('');
  }

  function renderComputers() {
    const list = (me && me.instances) || [];
    $('computers').innerHTML = list.length ? list.map((x) => `<li><span class="ico">${x.online ? '🟢' : '⚪'}</span><span class="t">${esc(x.computer || x.product || 'Kompyuter')}<small>${x.bot ? '@' + esc(x.bot) + ' · ' : ''}${x.online ? 'onlayn' : 'oflayn' + (x.seenAt ? ', ' + ago(x.seenAt) : '')}</small></span>${x.id === inst ? '<span class="m">tanlangan</span>' : `<button class="ghost" data-pick="${esc(x.id)}">Tanlash</button>`}</li>`).join('') : '<li class="empty">Kompyuter ulanmagan</li>';
  }

  function renderAccount() {
    const a = (me && me.account) || {};
    $('brandUser').textContent = [a.firstName, a.lastName].filter(Boolean).join(' ') || (a.username ? '@' + a.username : '');
    $('accInfo').textContent = `Telegram: ${a.username ? '@' + a.username : a.tgId || ''} · Hisob ochilgan: ${a.createdAt ? new Date(a.createdAt).toLocaleDateString('uz') : '—'}`;
    fillProfile('p', a);
    renderMemory();
  }

  function fillProfile(prefix, a) {
    const p = (a && a.profile) || {};
    $(prefix + 'First').value = p.first_name || a.firstName || (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.first_name) || '';
    $(prefix + 'Last').value = p.last_name ?? a.lastName ?? '';
    $(prefix + 'Title').value = p.owner_title || '';
    $(prefix + 'Team').value = p.team_name || '';
    const box = $(prefix + 'Agents');
    box.innerHTML = AGENTS.map((ag) => `<label><span aria-hidden="true">${ag.icon}</span><input data-agent="${ag.key}" maxlength="40" value="${esc((p.agents && p.agents[ag.key] && p.agents[ag.key].name) || ag.def)}" aria-label="${esc(ag.role)} ismi"><small>${esc(ag.role)}</small></label>`).join('');
  }
  function readProfile(prefix) {
    const agents = {};
    for (const inp of $(prefix + 'Agents').querySelectorAll('input[data-agent]')) if (inp.value.trim()) agents[inp.dataset.agent] = { name: inp.value.trim() };
    const first = $(prefix + 'First').value.trim();
    return { first_name: first, last_name: $(prefix + 'Last').value.trim(), founder_name: first, owner_title: $(prefix + 'Title').value.trim(), team_name: $(prefix + 'Team').value.trim(), agents };
  }

  // ------------------------------------------------------------------ xotira
  function renderMemory() {
    const all = ((me && me.account && me.account.memory) || []).slice().sort((x, y) => (y.updated || 0) - (x.updated || 0));
    const f = $('memFind').value.trim().toLowerCase();
    const list = f ? all.filter((m) => m.text.toLowerCase().includes(f)) : all;
    $('memCount').textContent = all.length ? `${all.length} ta` : '';
    $('memList').innerHTML = list.length ? list.map((m) => (editing === m.id
      ? `<li data-id="${esc(m.id)}"><span class="tag ${m.kind === 'rule' ? 'rule' : ''}">${m.kind === 'rule' ? 'qoida' : 'fakt'}</span><span class="t"><textarea id="memEdit" maxlength="400">${esc(m.text)}</textarea></span><span class="acts"><button class="icon-b" data-mem="save" title="Saqlash" aria-label="Saqlash">✓</button><button class="icon-b" data-mem="cancel" title="Bekor qilish" aria-label="Bekor qilish">✕</button></span></li>`
      : `<li data-id="${esc(m.id)}"><span class="tag ${m.kind === 'rule' ? 'rule' : ''}">${m.kind === 'rule' ? 'qoida' : 'fakt'}</span><span class="t">${esc(m.text)}<small>${m.source === 'app' ? 'siz qo\'shgansiz' : m.source === 'agent' ? 'agent o\'rgangan' : 'kompyuterdan'} · ${ago(m.updated)}</small></span><span class="acts"><button class="icon-b" data-mem="edit" title="Tahrirlash" aria-label="Tahrirlash">✎</button><button class="icon-b" data-mem="del" title="O'chirish" aria-label="O'chirish">🗑</button></span></li>`)).join('')
      : `<li class="empty">${f ? 'Topilmadi' : 'Xotira bo\'sh. Agent siz bilan ishlagan sari o\'zi ham o\'rganadi, yoki chapda o\'zingiz qo\'shing.'}</li>`;
  }
  async function memOp(body) {
    const r = await call('/api/memory', body);
    me.account.memory = r.memory;
    renderMemory();
    return r;
  }

  // ------------------------------------------------------------------ amallar
  async function command(k, payload, okText) {
    if (!inst) return toast('Avval kompyuterni ulang');
    const r = await call('/api/command', { i: inst, kind: k, payload: payload || {} });
    haptic('ok');
    toast(okText || (r.delivered ? 'Kompyuterga yuborildi' : (r.online ? 'Yuborildi' : 'Kompyuter oflayn: navbatga qo\'yildi')));
    setTimeout(refresh, 600);
    return r;
  }

  async function act(name) {
    haptic();
    const s = (view && view.state) || {};
    try {
      if (name === 'cancel') { if (!await confirmBox('Joriy ishni to\'xtataymi?')) return; await command('cancel', {}, 'To\'xtatish buyrug\'i yuborildi'); }
      if (name === 'new_session') await command('new_session', {}, 'Yangi suhbat boshlanadi');
      if (name === 'call') { if (!await confirmBox('Agent hozir sizga Telegramda qo\'ng\'iroq qilsinmi?')) return; await command('call', {}, 'Qo\'ng\'iroq so\'raldi, chaqiruvni qabul qiling'); }
      if (name === 'mode') {
        const toFull = s.mode !== 'full';
        if (toFull && !await confirmBox('To\'liq rejimda agent kompyuteringizni so\'rovsiz boshqaradi: dastur o\'rnatadi, fayllarni o\'zgartiradi, buyruq bajaradi. Yoqaymi?')) return;
        await command('mode', { mode: toFull ? 'full' : 'safe' }, toFull ? 'To\'liq rejim so\'raldi' : 'Xavfsiz rejim so\'raldi');
      }
    } catch (e) { haptic('err'); toast(e.message); }
  }

  document.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    if (a) { act(a.dataset.act); return; }
    const t = e.target.closest('[data-tab]');
    if (t) {
      haptic();
      for (const b of document.querySelectorAll('.tab')) { b.classList.toggle('on', b === t); b.setAttribute('aria-selected', String(b === t)); }
      for (const v of document.querySelectorAll('.view')) v.hidden = v.dataset.view !== t.dataset.tab;
      window.scrollTo(0, 0);
      return;
    }
    const k = e.target.closest('[data-kind]');
    if (k) { kind = k.dataset.kind; for (const b of document.querySelectorAll('[data-kind]')) { b.classList.toggle('on', b === k); b.setAttribute('aria-checked', String(b === k)); } return; }
    const mk = e.target.closest('[data-mkind]');
    if (mk) { mkind = mk.dataset.mkind; for (const b of document.querySelectorAll('[data-mkind]')) { b.classList.toggle('on', b === mk); b.setAttribute('aria-checked', String(b === mk)); } return; }
    const idea = e.target.closest('[data-idea]');
    if (idea) { $('cmdText').value = idea.dataset.idea; $('cmdText').focus(); return; }
    const pick = e.target.closest('[data-pick]');
    if (pick) { setInst(pick.dataset.pick); view = null; toast('Kompyuter tanlandi'); refresh(); return; }
    const m = e.target.closest('[data-mem]');
    if (m) {
      const id = m.closest('li').dataset.id;
      try {
        if (m.dataset.mem === 'edit') { editing = id; renderMemory(); const ta = $('memEdit'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }
        if (m.dataset.mem === 'cancel') { editing = ''; renderMemory(); }
        if (m.dataset.mem === 'save') { const text = $('memEdit').value.trim(); if (!text) return; await memOp({ op: 'update', id, text }); editing = ''; renderMemory(); haptic('ok'); toast('Saqlandi'); }
        if (m.dataset.mem === 'del') { if (!await confirmBox('Bu yozuv xotiradan o\'chirilsinmi?')) return; editing = ''; await memOp({ op: 'delete', id }); haptic('ok'); toast('O\'chirildi'); }
      } catch (err) { haptic('err'); toast(err.message); }
    }
  });

  $('cmdSend').addEventListener('click', async () => {
    const text = $('cmdText').value.trim();
    if (!text) { toast('Buyruq matnini yozing'); return; }
    $('cmdSend').disabled = true;
    try { await command(kind, { text }); $('cmdText').value = ''; }
    catch (e) { haptic('err'); toast(e.message); }
    finally { $('cmdSend').disabled = false; }
  });
  $('ideas').innerHTML = IDEAS.map((t) => `<button class="idea" data-idea="${esc(t)}">${esc(t)}</button>`).join('');

  $('memAdd').addEventListener('click', async () => {
    const text = $('memText').value.trim();
    if (text.length < 2) { toast('Matn yozing'); return; }
    $('memAdd').disabled = true;
    try { const r = await memOp({ op: 'add', text, kind: mkind }); $('memText').value = ''; haptic('ok'); toast(r.duplicate ? 'Bu allaqachon xotirada bor' : 'Xotiraga qo\'shildi'); }
    catch (e) { haptic('err'); toast(e.message); }
    finally { $('memAdd').disabled = false; }
  });
  $('memFind').addEventListener('input', renderMemory);

  $('sMode').addEventListener('click', () => act('mode'));
  $('sEngine').addEventListener('change', async () => {
    try { await command('engine', { engine: $('sEngine').value }, 'AI dvigateli o\'zgartirilmoqda'); } catch (e) { haptic('err'); toast(e.message); }
  });

  async function saveProfile(prefix) {
    const profile = readProfile(prefix);
    if (!profile.first_name) { toast('Ismingizni yozing'); return false; }
    const r = await call('/api/profile', { profile });
    me.account = { ...me.account, ...r.account, memory: me.account.memory || r.account.memory };
    haptic('ok');
    return true;
  }
  $('profForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { if (await saveProfile('p')) { renderAccount(); toast('Saqlandi. Kompyuterdagi agent nomlari ham yangilanadi.'); } } catch (err) { haptic('err'); toast(err.message); }
  });
  $('regForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      if (!await saveProfile('r')) return;
      $('regForm').hidden = true;
      $('ldTitle').textContent = 'Hisob tayyor';
      $('ldText').textContent = 'Kompyuterdagi dastur hisobingizga kirdi va agentlaringiz yangi nomlarni oladi.';
      $('ldOpen').hidden = false;
    } catch (err) { haptic('err'); toast(err.message); }
  });
  $('ldOpen').addEventListener('click', async () => {
    try {
      await loadMe();
      if (!me.instances.length) { toast('Kompyuter hali ulanmadi: dasturda kirish tugashini kuting', 3600); return; }
      if (!inst || !me.instances.some((x) => x.id === inst)) setInst(me.instances[0].id);
      openApp();
    } catch (e) { toast(e.message); }
  });
  $('logout').addEventListener('click', async () => {
    if (!await confirmBox('Bu qurilmada hisobdan chiqasizmi? Kompyuterdagi agent ishlashda davom etadi.')) return;
    try { await call('/api/logout', {}); } catch { /* */ }
    store('del', 'mk_cache');
    if (native) { nat('logout'); return; }
    setSession(''); clearInterval(pollT);
    gate('Hisobdan chiqdingiz. Qayta kirish uchun botdagi «Boshqaruv» tugmasini bosing.', false);
    try { tg.close(); } catch { /* */ }
  });
  $('gateRetry').addEventListener('click', () => { $('gateRetry').hidden = true; start(); });
  $('live').addEventListener('click', () => { haptic(); refresh(); });

  // ------------------------------------------------------------------ boshqa qurilmani ulash
  let pairT = 0;
  $('pairBtn').addEventListener('click', async () => {
    $('pairBtn').disabled = true;
    try {
      const r = await call('/api/pair/create', {});
      $('pairCode').textContent = r.code; $('pairBox').hidden = false; haptic('ok');
      clearInterval(pairT);
      const tick = () => {
        const left = Math.max(0, Math.round((r.expiresAt - Date.now()) / 1000));
        $('pairLeft').textContent = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} amal qiladi` : 'Kod eskirdi, yangisini oling';
        if (!left) clearInterval(pairT);
      };
      tick(); pairT = setInterval(tick, 1000);
    } catch (e) { haptic('err'); toast(e.message); }
    finally { $('pairBtn').disabled = false; }
  });
  if (native) {
    $('nativeCard').hidden = false;
    $('nativeVer').textContent = 'Android ilova ' + (nat('appVersion') || '');
    $('nativeUpd').addEventListener('click', () => nat('checkUpdate'));
  }

  start();
})();

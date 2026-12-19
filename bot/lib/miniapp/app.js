'use strict';
/* Telegram Mini App: dashboard. Ma'lumot faqat /app/auth (Telegram imzosi) bergan sessiya tokeni bilan olinadi. */
(() => {
  const tg = window.Telegram && window.Telegram.WebApp;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => '$' + (Number(v) || 0).toFixed(2);
  const STATUS = { interrupted: '⚠️', done: '✅', error: '❌', failed: '❌', timeout: '⌛', cancelled: '➖', running: '⏳', queued: '🕒' };
  let token = '';
  let state = null;
  let timer = 0;

  const haptic = (kind) => { try { if (kind === 'ok' || kind === 'err') tg.HapticFeedback.notificationOccurred(kind === 'ok' ? 'success' : 'error'); else tg.HapticFeedback.impactOccurred('light'); } catch { /* eski mijoz */ } };
  function toast(text, ms = 2600) {
    const t = $('toast'); t.textContent = text; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
  }
  function gate(text, err = false) {
    $('gateText').textContent = text; $('gate').classList.toggle('err', err); $('gate').hidden = false; $('app').hidden = true;
  }
  const confirmBox = (text) => new Promise((resolve) => { if (tg && tg.showConfirm) tg.showConfirm(text, (ok) => resolve(!!ok)); else resolve(window.confirm(text)); });

  function setupTelegram() {
    if (!tg) return;
    try { tg.ready(); } catch { /* eski Telegram mijozi */ }
    try { tg.expand(); } catch { /* eski Telegram mijozi */ }
    // Telegram Desktop (Windows WebView2) requestFullscreen() chaqirig'ida
    // butun WebView avariya qiladi. Expand yetarli; to'liq ekran Telegram'ning o'zida.
    try { if (tg.disableVerticalSwipes) tg.disableVerticalSwipes(); } catch { /* */ }
    const light = tg.colorScheme === 'light';
    document.documentElement.classList.toggle('light', light);
    try { tg.setHeaderColor(light ? '#f3f3f6' : '#07070a'); tg.setBackgroundColor(light ? '#f3f3f6' : '#07070a'); } catch { /* */ }
    try { if (tg.onEvent) tg.onEvent('themeChanged', () => document.documentElement.classList.toggle('light', tg.colorScheme === 'light')); } catch { /* */ }
  }

  async function api(path, body) {
    const res = await fetch('/app/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { await auth(); throw new Error('Sessiya yangilandi, qayta urining'); }
    if (!res.ok || data.ok === false) throw new Error(data.error || ('Xato ' + res.status));
    return data;
  }

  async function auth() {
    if (!tg || !tg.initData) { gate('Bu sahifa Telegram ichida ochiladi: botdagi «📊 Dashboard» tugmasini bosing.', true); throw new Error('telegram yo\'q'); }
    const res = await fetch('/app/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: tg.initData }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) { gate(data.error || 'Kirish rad etildi', true); throw new Error('auth'); }
    token = data.token;
  }

  function dur(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)} soat ${m % 60} daq` : `${m}:${String(s % 60).padStart(2, '0')}`;
  }
  const agentOf = (key) => (state.agents || []).find((a) => a.key === key) || { name: key, icon: '🤖' };

  function renderNow() {
    const c = state.current;
    if (!c) {
      $('now').innerHTML = `<div class="idle"><span class="big">😴</span><div><b>Hozir bo'sh</b><p class="muted">Yangi vazifa berish uchun «Vazifa» bo'limiga o'ting.</p></div></div>`;
      return;
    }
    const steps = (c.steps || []).map((s) => {
      const a = agentOf(s.agent);
      const cls = s.status === 'running' ? 'run' : s.status === 'done' ? 'done' : '';
      return `<span class="step ${cls}">${esc(a.icon)} ${esc(a.name)} ${s.status === 'running' ? '⏳' : s.status === 'done' ? '✓' : '!'}</span>`;
    }).join('');
    $('now').innerHTML = `<p class="label">Ishlayapti · #${c.id} · <span class="timer" data-start="${c.startedAt || state.now}">${dur((state.now || Date.now()) - (c.startedAt || Date.now()))}</span></p>
      <p class="title">${esc(c.text)}</p><div class="steps">${steps}</div>
      <button class="danger" data-act="cancel">To'xtatish</button>`;
  }

  function renderChart() {
    const days = state.daily || [];
    const max = Math.max(0.01, ...days.map((d) => d.cost));
    const w = 320 / Math.max(1, days.length);
    const bars = days.map((d, i) => {
      const h = Math.max(d.cost > 0 ? 3 : 1, (d.cost / max) * 96);
      return `<rect x="${(i * w + 2).toFixed(1)}" y="${(104 - h).toFixed(1)}" width="${(w - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="3" class="${i === days.length - 1 ? 'today' : ''}"><title>${esc(d.date)}: ${money(d.cost)}</title></rect>`;
    }).join('');
    $('chart').innerHTML = `<line x1="0" y1="104.5" x2="320" y2="104.5"/>${bars}`;
    $('chartSum').textContent = 'jami ' + money(days.reduce((a, d) => a + d.cost, 0));
    $('cx0').textContent = days[0] ? days[0].date.slice(5).split('-').reverse().join('.') : '';
  }

  function renderLists() {
    const q = state.queue || [];
    $('qCount').textContent = q.length ? `${q.length} ta` : '';
    $('queue').innerHTML = q.length ? q.map((x) => `<li><span class="ico">🕒</span><span class="t">${esc(x.text)}</span></li>`).join('') : '<li class="empty">Navbat bo\'sh</li>';
    const h = state.history || [];
    $('history').innerHTML = h.length ? h.map((x) => `<li><span class="ico">${STATUS[x.status] || '•'}</span><span class="t">${esc(x.text)}</span><span class="m">${x.costUsd != null ? money(x.costUsd) : ''}<br>${x.durationMs ? dur(x.durationMs) : ''}</span></li>`).join('') : '<li class="empty">Hali ish bajarilmagan</li>';
    const p = state.projects || [];
    $('projects').innerHTML = p.length ? p.map((x) => `<li><span class="ico">📁</span><span class="t">${esc(x.name)}</span></li>`).join('') : '<li class="empty">Loyiha yo\'q</li>';
    $('agents').innerHTML = (state.agents || []).map((a) => `<li><span class="av">${esc(a.icon)}</span><span><b>${esc(a.name)}</b><small>${esc(a.role || '')}</small></span></li>`).join('');
  }

  function renderHealth() {
    const c = state.call || {};
    const chain = state.ai && Array.isArray(state.ai.chain) ? state.ai.chain : [];
    const rows = [
      ['Bot', 'ok', 'ishlayapti'],
      ['Ruxsat rejimi', state.mode === 'full' ? 'warn' : 'ok', state.modeText || state.mode],
      ['AI dvigateli', 'ok', state.engine || '—'],
      ['Chatbot zanjiri', chain.length ? 'ok' : 'warn', chain.slice(0, 3).join(' → ') || 'kalit yo\'q'],
      ['Qo\'ng\'iroq', c.active ? 'ok' : c.ok ? 'ok' : c.enabled ? 'bad' : 'warn', c.active ? 'davom etmoqda' : c.ok ? 'tayyor' : (c.reason || 'o\'chiq')],
      ['Ovoz', state.voice && state.voice.ok ? 'ok' : 'warn', state.voice ? (state.voice.ok ? state.voice.provider : 'o\'chiq') : '—'],
      ['Xotira', state.memory && state.memory.ok ? 'ok' : 'warn', state.memory && state.memory.ok ? `${state.memory.notes} yozuv` : 'o\'chiq'],
    ];
    $('health').innerHTML = rows.map(([k, s, v]) => `<li><span><i class="dot ${s}"></i>${esc(k)}</span><b>${esc(v)}</b></li>`).join('');
  }

  function render() {
    $('team').textContent = state.teamName || 'Boshqaruv';
    $('sub').textContent = `${state.managerName ? state.managerName + ' boshqaradi · ' : ''}${state.modeText || ''}`;
    const cost = state.cost || {};
    $('kToday').textContent = money(cost.today);
    $('kWeek').textContent = money(cost.week);
    const h = state.history || [];
    const fin = h.filter((x) => x.status !== 'cancelled');
    $('kRate').textContent = fin.length ? Math.round(100 * fin.filter((x) => x.status === 'done').length / fin.length) + '%' : '—';
    const tk = state.tokens ? state.tokens.today : 0;
    $('kJobs').textContent = tk >= 1e6 ? (tk / 1e6).toFixed(1) + 'M' : tk >= 1e3 ? Math.round(tk / 1e3) + 'K' : String(tk);
    $('qMode').textContent = state.mode === 'full' ? 'To\'liq' : 'Xavfsiz';
    renderNow(); renderChart(); renderLists(); renderHealth();
    $('live').classList.remove('off'); $('live').querySelector('b').textContent = state.current ? 'ishlayapti' : 'onlayn';
  }

  async function refresh() {
    try { state = await api('state'); render(); }
    catch (e) { $('live').classList.add('off'); $('live').querySelector('b').textContent = 'aloqa yo\'q'; }
  }
  function schedule() {
    clearInterval(timer);
    timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 3500);
  }
  // ish vaqtini har soniya yangilash (so'rovsiz)
  setInterval(() => {
    const t = document.querySelector('.timer[data-start]');
    if (t) t.textContent = dur(Date.now() - Number(t.dataset.start));
  }, 1000);

  async function act(name) {
    haptic();
    try {
      if (name === 'cancel') { if (!await confirmBox('Joriy ishni to\'xtataymi?')) return; await api('cancel', {}); toast('To\'xtatilmoqda'); }
      if (name === 'new') { await api('new', {}); toast('Yangi suhbat boshlandi'); }
      if (name === 'call') { if (!await confirmBox('Agent hozir sizga Telegramda qo\'ng\'iroq qilsinmi?')) return; await api('call', {}); toast('Qo\'ng\'iroq qilinmoqda, chaqiruvni qabul qiling'); }
      if (name === 'mode') {
        const toFull = state.mode !== 'full';
        if (toFull && !await confirmBox('To\'liq rejimda agentlar kompyuteringizda istalgan buyruqni so\'rovsiz bajaradi. Yoqaymi?')) return;
        await api('mode', { mode: toFull ? 'full' : 'safe' });
        toast(toFull ? 'To\'liq rejim yoqildi' : 'Xavfsiz rejim yoqildi');
      }
      haptic('ok');
      refresh();
    } catch (e) { haptic('err'); toast(e.message); }
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (a) return act(a.dataset.act);
    const t = e.target.closest('[data-tab]');
    if (!t) return undefined;
    haptic();
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('on', b === t);
    for (const v of document.querySelectorAll('.view')) v.hidden = v.dataset.view !== t.dataset.tab;
    window.scrollTo(0, 0);
    return undefined;
  });

  $('taskSend').addEventListener('click', async () => {
    const text = $('taskText').value.trim();
    if (!text) return toast('Vazifa matnini yozing');
    $('taskSend').disabled = true;
    try {
      const r = await api('task', { text });
      $('taskText').value = '';
      haptic('ok'); toast(`Vazifa #${r.id} jamoaga topshirildi`);
      refresh();
    } catch (e) { haptic('err'); toast(e.message); }
    finally { $('taskSend').disabled = false; }
    return undefined;
  });

  (async () => {
    setupTelegram();
    try { await auth(); } catch { return; }
    await refresh();
    if (!state) return gate('Bot bilan aloqa yo\'q. Kompyuterdagi dastur ishlayotganini tekshiring.', true);
    $('gate').hidden = true; $('app').hidden = false;
    schedule();
    return undefined;
  })();
})();

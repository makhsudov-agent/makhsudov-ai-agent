'use strict';
/**
 * Agentlar Dossieri: jamoa a'zolari botning jonli snapshot'idan chiziladi.
 * Hech qanday o'ylab topilgan model yoki raqam yo'q: holat s.current/s.chat dan,
 * statistika s.history (agentsMs, durationMs) dan hisoblanadi.
 */
(function () {
  // Bot ulanmagan paytdagi asos: bot/lib/agents.js dagi standart qiymatlar.
  const BASE = [
    { key: 'jarvis', name: 'JARVIS', role: 'Oliy Boshqaruvchi', title: 'Chief Autonomous Intelligence & Lead Systems Architect', icon: '🧠', color: '#06b6d4' },
    { key: 'kibriddin', name: 'Sardor', role: 'Boshqaruvchi', title: 'Bosh Boshqaruvchi & Executive PM', icon: '👔', color: '#6366f1' },
    { key: 'reception', name: 'Zilola', role: 'Qabulxona', title: 'Tezkor Qabulxona & Front-Desk', icon: '💁‍♀️', color: '#ec4899' },
    { key: 'peter', name: 'Peter', role: 'Arxitektor', title: 'Bosh SPEC & Prompt Arxitektori', icon: '📝', color: '#0284c7' },
    { key: 'mark', name: 'Mark', role: 'Dizayner', title: 'Lead UI/UX & Art Direktor', icon: '🎨', color: '#8b5cf6' },
    { key: 'jackson', name: 'Jackson', role: 'Koder', title: 'Katta Fullstack & Terminal Muhandisi', icon: '💻', color: '#10b981' },
    { key: 'tester', name: 'Tester', role: 'Tekshiruvchi', title: 'QA & Kiberxavfsizlik Skaneri', icon: '🧪', color: '#f59e0b' },
    { key: 'abbos-marketing', name: 'Abbos Marketing', role: 'Taqdimot', title: 'Media & Pitch Deck Direktori', icon: '📊', color: '#db2777' },
    { key: 'gemini', name: 'Gemini Core', role: 'Kognitiv AI', title: 'Bosh Kognitiv AI Maslahatchi', icon: '⚡', color: '#38bdf8' },
  ];
  const CACHE_KEY = 'mk.agents.v1';
  const esc = (v) => (typeof escapeHtml === 'function' ? escapeHtml(String(v ?? '')) : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const str = (v, n = 400) => String(v ?? '').slice(0, n);
  const color = (v, d) => (/^#[0-9a-f]{3,8}$/i.test(String(v || '')) ? v : d);
  const list = (v, n = 24) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, n).map((x) => str(x, 80)) : []);

  function slim(a) {
    if (!a || typeof a !== 'object' || !a.key) return null;
    return {
      key: str(a.key, 40), name: str(a.name || a.key, 60), role: str(a.role, 60), title: str(a.title, 120),
      icon: str(a.icon, 8), color: color(a.color, '#6366f1'), motto: str(a.motto, 240), bio: str(a.bio, 600),
      skills: list(a.skills), tools: list(a.tools), badge: str(a.badge, 60),
      voice: a.voice && typeof a.voice === 'object' ? { name: str(a.voice.name, 60), style: str(a.voice.style, 80) } : null,
    };
  }

  function fmtDur(ms) {
    const m = (Number(ms) || 0) / 60000;
    if (m <= 0) return '—';
    if (m < 1) return '<1 daq';
    if (m < 90) return `${Math.round(m)} daq`;
    return `${(m / 60).toFixed(m < 600 ? 1 : 0)} soat`;
  }

  function fmtAgo(at, now = Date.now()) {
    if (!at) return '—';
    const s = Math.max(0, (now - at) / 1000);
    if (s < 60) return 'hozirgina';
    if (s < 3600) return `${Math.floor(s / 60)} daq oldin`;
    if (s < 86400) return `${Math.floor(s / 3600)} soat oldin`;
    return `${Math.floor(s / 86400)} kun oldin`;
  }

  /** Sof funksiya: snapshot -> ko'rinish modeli (testlanadi). */
  function buildModel(s, fallback) {
    const live = !!(s && s.now);
    const source = live && Array.isArray(s.agents) && s.agents.length ? s.agents : (Array.isArray(fallback) && fallback.length ? fallback : BASE);
    const agents = source.map(slim).filter(Boolean);
    const history = live && Array.isArray(s.history) ? s.history : [];
    const cur = live ? s.current : null;
    const steps = Array.isArray(cur?.steps) ? cur.steps : [];
    const rows = agents.map((a) => {
      let runs = 0, ok = 0, ms = 0, lastAt = 0;
      for (const h of history) {
        const chat = h.kind === 'chat';
        const v = a.key === 'reception' ? (chat ? h.durationMs || 1 : 0)
          : chat ? 0
            : a.key === 'kibriddin' ? h.durationMs : h.agentsMs?.[a.key];
        if (!v) continue;
        runs++; ms += Number(v) || 0;
        if (h.status === 'done') ok++;
        lastAt = Math.max(lastAt, Number(h.endedAt || h.startedAt || h.createdAt) || 0);
      }
      let status = 'idle', now = '';
      const mine = steps.filter((st) => st.agent === a.key);
      const running = mine.find((st) => !st.endedAt);
      const last = mine[mine.length - 1];
      if (running) { status = 'busy'; now = running.progress || running.desc || ''; }
      else if (a.key === 'kibriddin' && cur) { status = 'busy'; now = steps.length ? `Jamoani boshqaryapti: ${str(cur.text, 120)}` : `Rejalashtirmoqda: ${str(cur.text, 120)}`; }
      else if (a.key === 'reception' && live && s.chat) { status = 'busy'; now = 'Suhbatga javob yozmoqda'; }
      else if (last) { status = last.status === 'error' ? 'error' : 'done'; now = last.desc || ''; }
      return { ...a, runs, ok, ms, lastAt, status, now: str(now, 200) };
    });
    const done = history.filter((h) => h.status === 'done').length;
    return {
      live,
      engine: live ? str(s.engine, 40) : '',
      queue: live && Array.isArray(s.queue) ? s.queue.length : 0,
      busy: rows.filter((r) => r.status === 'busy').length,
      histTotal: history.length,
      histDone: done,
      histFailed: history.filter((h) => h.status && h.status !== 'done' && h.status !== 'cancelled').length,
      agentMs: rows.reduce((n, r) => n + (r.key === 'kibriddin' ? 0 : r.ms), 0),
      agents: rows,
    };
  }

  function filterRows(rows, { query = '', filter = 'all', sort = 'team' } = {}) {
    const q = String(query).trim().toLocaleLowerCase('uz');
    let out = rows.filter((r) => {
      if (filter === 'busy' && r.status !== 'busy') return false;
      if (filter === 'idle' && r.status === 'busy') return false;
      if (!q) return true;
      return [r.name, r.role, r.title, r.key, r.bio, ...(r.skills || [])].join(' ').toLocaleLowerCase('uz').includes(q);
    });
    if (sort === 'runs') out = out.slice().sort((a, b) => b.runs - a.runs || b.ms - a.ms);
    else if (sort === 'recent') out = out.slice().sort((a, b) => (b.status === 'busy') - (a.status === 'busy') || b.lastAt - a.lastAt);
    return out;
  }

  /* ---------------- DOM ---------------- */
  const ui = { query: '', filter: 'all', sort: 'team', open: new Set(), snap: null, cached: null, sig: '', frame: 0, bound: false };
  const $id = (id) => document.getElementById(id);
  const visible = () => !!$id('view-agents')?.classList.contains('active');

  function readCache() {
    if (ui.cached) return ui.cached;
    try { const v = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); ui.cached = Array.isArray(v) ? v.map(slim).filter(Boolean) : null; }
    catch { ui.cached = null; }
    return ui.cached;
  }
  function writeCache(agents) {
    try {
      const rows = agents.map(slim).filter(Boolean);
      const text = JSON.stringify(rows);
      if (localStorage.getItem(CACHE_KEY) !== text) localStorage.setItem(CACHE_KEY, text);
      ui.cached = rows;
    } catch { /* localStorage yopiq bo'lsa ham ishlayveradi */ }
  }

  const STATUS = { busy: 'Ishlayapti', done: 'Bosqich tayyor', error: 'Xato bilan qaytdi', idle: "Bo'sh" };
  const officeHas = (key) => typeof Office !== 'undefined' && typeof Office.has === 'function' && Office.has(key);

  function card(r) {
    const open = ui.open.has(r.key);
    const rate = r.runs ? `${Math.round((r.ok / r.runs) * 100)}%` : '—';
    const skills = r.skills || [];
    const shownSkills = open ? skills : skills.slice(0, 4);
    const more = skills.length - shownSkills.length;
    const role = [r.role, r.title].filter(Boolean).join(' · ');
    return `
      <article class="ad-card is-${r.status}" data-key="${esc(r.key)}" style="--ad-c:${esc(r.color)}">
        <header class="ad-head">
          <div class="ad-avatar-wrap"><div class="adc-avatar" data-agent="${esc(r.key)}">${esc(r.icon || '🤖')}</div><span class="ad-dot" aria-hidden="true"></span></div>
          <div class="ad-id">
            <div class="ad-name">${esc(r.name)}</div>
            <div class="ad-role" title="${esc(role)}">${esc(role)}</div>
          </div>
          <span class="ad-pill ${r.status}">${STATUS[r.status]}</span>
        </header>
        ${r.now ? `<div class="ad-now ${r.status}"><span class="ad-now-dot" aria-hidden="true"></span><span>${esc(r.now)}</span></div>` : ''}
        ${r.motto ? `<p class="ad-motto">${esc(r.motto)}</p>` : ''}
        <div class="ad-stats">
          <div><b>${r.runs}</b><span>ish</span></div>
          <div><b>${rate}</b><span>muvaffaqiyat</span></div>
          <div><b>${fmtDur(r.ms)}</b><span>ish vaqti</span></div>
          <div><b>${fmtAgo(r.lastAt)}</b><span>oxirgi faollik</span></div>
        </div>
        ${shownSkills.length ? `<div class="ad-skills">${shownSkills.map((x) => `<span>${esc(x)}</span>`).join('')}${more > 0 ? `<span class="ad-more-chip">+${more}</span>` : ''}</div>` : ''}
        ${open ? `<div class="ad-detail">
          ${r.bio ? `<p>${esc(r.bio)}</p>` : ''}
          ${(r.tools || []).length ? `<div class="ad-kv"><span>Asboblar</span><div class="ad-tools">${r.tools.map((x) => `<code>${esc(x)}</code>`).join('')}</div></div>` : ''}
          ${r.voice?.name ? `<div class="ad-kv"><span>Ovoz</span><b>${esc(r.voice.name)}${r.voice.style ? ` · ${esc(r.voice.style)}` : ''}</b></div>` : ''}
          ${r.badge ? `<div class="ad-kv"><span>Daraja</span><b>${esc(r.badge)}</b></div>` : ''}
        </div>` : ''}
        <footer class="ad-actions">
          <button type="button" class="btn small primary" data-ad="task">Topshiriq berish</button>
          ${officeHas(r.key) ? `<button type="button" class="btn small" data-ad="office">Ofisda ko'rish</button>` : ''}
          <button type="button" class="btn small ad-ghost" data-ad="more" aria-expanded="${open}">${open ? 'Yig\'ish' : 'Batafsil'}</button>
        </footer>
      </article>`;
  }

  function summary(m) {
    const box = $id('agentsSummary');
    if (!box) return;
    if (!m.live) {
      box.innerHTML = `<div class="ad-offline">Bot hozir ishlamayapti. Jonli holat va ish statistikasi bot ishga tushgach shu yerda chiqadi.</div>`;
      return;
    }
    const cells = [
      ['Jamoa', `${m.agents.length} agent`],
      ['Hozir ishlayapti', m.busy],
      ['Navbatda', m.queue],
      ["So'nggi ishlar", m.histTotal ? `${m.histDone} tayyor · ${m.histFailed} xato` : '—'],
      ['Agentlar ish vaqti', fmtDur(m.agentMs)],
      ['AI dvigatel', m.engine || '—'],
    ];
    box.innerHTML = cells.map(([k, v]) => `<div class="ad-sum"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
  }

  function render() {
    ui.frame = 0;
    const grid = $id('agentsDossierGrid');
    if (!grid) return;
    const m = buildModel(ui.snap, readCache());
    const rows = filterRows(m.agents, ui);
    const sig = JSON.stringify([rows, m.live, m.queue, m.histTotal, m.engine, ui.query, ui.filter, ui.sort, [...ui.open], Math.floor(Date.now() / 60000)]);
    if (sig === ui.sig) return;
    ui.sig = sig;
    summary(m);
    const count = $id('agentsCountChip');
    if (count) count.textContent = `${m.agents.length} ta agent`;
    const busy = $id('agentsBusyChip');
    if (busy) { busy.hidden = !m.busy; busy.textContent = `${m.busy} tasi ishlayapti`; }
    grid.innerHTML = rows.map(card).join('');
    const empty = $id('agentsEmpty');
    if (empty) empty.hidden = rows.length > 0;
  }

  const schedule = () => { if (!ui.frame) ui.frame = requestAnimationFrame(render); };

  function act(kind, key) {
    if (kind === 'more') {
      if (ui.open.has(key)) ui.open.delete(key); else ui.open.add(key);
      ui.sig = ''; schedule();
      return;
    }
    if (kind === 'task') {
      const sel = $id('taskTargetAgent');
      if (sel) sel.value = [...sel.options].some((o) => o.value === key) ? key : 'all';
      if (typeof switchView === 'function') switchView('chat');
      $id('taskInput')?.focus();
      return;
    }
    if (kind === 'office' && officeHas(key)) {
      if (typeof switchView === 'function') switchView('ofis');
      Office.select(key);
    }
  }

  function bind() {
    if (ui.bound) return;
    ui.bound = true;
    $id('agentsDossierGrid')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ad]');
      const cardEl = e.target.closest('.ad-card');
      if (btn && cardEl) act(btn.dataset.ad, cardEl.dataset.key);
    });
    $id('agentsSearch')?.addEventListener('input', (e) => { ui.query = e.target.value; schedule(); });
    $id('agentsSort')?.addEventListener('change', (e) => { ui.sort = e.target.value; schedule(); });
    $id('agentsFilter')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      ui.filter = b.dataset.filter;
      for (const x of $id('agentsFilter').querySelectorAll('[data-filter]')) {
        const on = x === b; x.classList.toggle('active', on); x.setAttribute('aria-selected', String(on));
      }
      schedule();
    });
  }

  window.AgentsDossier = {
    update(s) {
      if (!s || !s.now) return;
      ui.snap = s;
      if (Array.isArray(s.agents) && s.agents.length) writeCache(s.agents);
      if (visible()) schedule();
    },
    activate() { bind(); ui.sig = ''; schedule(); },
    _buildModel: buildModel,
    _filterRows: filterRows,
    _fmtDur: fmtDur,
    _fmtAgo: fmtAgo,
  };
  if (typeof document !== 'undefined' && document.readyState !== 'loading') bind();
  else if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', bind);
})();

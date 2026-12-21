'use strict';
/**
 * Makhsudov Agents - Desktop Renderer Logic
 * Windows Native Application Controller v2.0
 */

// Global State
const state = {
  activeView: 'overview',
  server: { running: false, pid: null, uptime: 0, port: 8787 },
  apiUrl: 'http://127.0.0.1:8787',
  previewKey: '',
  theme: 'dark',
  mediaRecorder: null,
  audioChunks: [],
  isRecording: false,
  recStartTime: 0,
  recInterval: null,
  activeBlob: null,
  activeBase64: null,
  callSession: {
    active: false,
    startTime: 0,
    timerInterval: null,
    history: [],
    muted: false,
    mediaRecorder: null,
    audioChunks: [],
    isListening: false,
    stream: null
  },
  chatHistory: [],
  agents: [],
  projects: [],
  logs: [],
  selectedProject: null,
  officeZoom: 1.0,
};

// DOM Helpers
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// Toast Notification
function showToast(text, type = 'info') {
  const container = $('#toastContainer');
  if (!container) return;
  const item = document.createElement('div');
  item.className = 'toast-item';
  const icon = type === 'success' ? '✅' : type === 'error' ? '❌' : type === 'warn' ? '⚠️' : 'ℹ️';
  item.innerHTML = `<span>${icon}</span> <span>${escapeHtml(text)}</span>`;
  container.appendChild(item);
  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transform = 'translateY(10px)';
    item.style.transition = 'all .3s ease';
    setTimeout(() => item.remove(), 300);
  }, 4000);
}

// -------------------------------------------------------------
// 1. WINDOW CONTROLS & DESKTOP API
// -------------------------------------------------------------
function initWindowControls() {
  if (window.desktopAPI) {
    $('#btnMinimize')?.addEventListener('click', () => desktopAPI.windowAction('minimize'));
    $('#btnMaximize')?.addEventListener('click', () => desktopAPI.windowAction('maximize'));
    $('#btnClose')?.addEventListener('click', () => desktopAPI.windowAction('close'));

    desktopAPI.onMaximizeChange((maxed) => {
      const btn = $('#btnMaximize');
      if (btn) btn.textContent = maxed ? '🗗' : '🗖';
    });
  }
}

// -------------------------------------------------------------
// 2. NAVIGATION & VIEW SWITCHER
// -------------------------------------------------------------
function initNavigation() {
  $$('.nav-item').forEach((item) => {
    item.addEventListener('click', () => {
      const view = item.getAttribute('data-view');
      switchView(view);
    });
  });
}

function switchView(viewName) {
  state.activeView = viewName;
  $$('.nav-item').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-view') === viewName);
  });
  $$('.view-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `view-${viewName}`);
  });

  // Activity dashboard: start/stop polling based on view visibility
  if (typeof ActivityDashboard !== 'undefined') {
    if (viewName === 'activity') ActivityDashboard.activate();
    else ActivityDashboard.deactivate();
  }
  if (typeof AccountChat !== 'undefined') {
    if (viewName === 'account') AccountChat.activate();
    else AccountChat.deactivate();
  }

  if (viewName === 'ofis') renderOfficeCanvas();
  if (viewName === 'projects') loadProjects();
  if (viewName === 'settings') { loadSettingsFromEnv(); if (typeof showSection === 'function') showSection(CC.sec); }
  if (viewName === 'agents' && typeof AgentsDossier !== 'undefined') AgentsDossier.activate();
  if (viewName === 'terminal' && typeof refreshTerminalLogs === 'function') refreshTerminalLogs();
  if (viewName === 'updates') checkUpdatesAndRender(true);
}

// -------------------------------------------------------------
// 3. SERVER PROCESS & INTERNAL TERMINAL CONTROLLER
// -------------------------------------------------------------
/** Terminal ko'rinishga qaytganda yig'ilgan loglarni chizadi (initTerminalController o'rnatadi). */
let refreshTerminalLogs = null;
const LOG_LIMIT = 2000;

function initTerminalController() {
  const logBody = $('#terminalLogBody');
  const searchInput = $('#terminalFilter');
  // Har bir log satri uchun butun ro'yxat qayta chizilmaydi: yangilari kadrda bir marta
  // qo'shiladi, terminal yashirin bo'lsa umuman chizilmaydi.
  let frame = 0, full = true, pending = [];
  const filterText = () => (searchInput?.value || '').trim().toLowerCase();
  const matches = (l, f) => !f || String(l.text || '').toLowerCase().includes(f) || String(l.type || '').toLowerCase().includes(f);

  function lineEl(log) {
    const div = document.createElement('div');
    div.className = 'log-line';
    const type = String(log.type || 'info').replace(/[^a-z0-9_-]/gi, '').slice(0, 16) || 'info';
    const time = document.createElement('span'); time.className = 'log-time'; time.textContent = String(log.time || '');
    const kind = document.createElement('span'); kind.className = `log-type ${type}`; kind.textContent = type;
    const text = document.createElement('span'); text.className = 'log-text'; text.textContent = String(log.text ?? '');
    div.append(time, kind, text);
    return div;
  }

  function flushLogs() {
    frame = 0;
    if (!logBody || !logBody.offsetParent) return; // yashirin: ko'rinishga qaytganda chiziladi
    const f = filterText();
    const stick = full || logBody.scrollTop + logBody.clientHeight >= logBody.scrollHeight - 48;
    const frag = document.createDocumentFragment();
    if (full) {
      for (const log of state.logs) if (matches(log, f)) frag.appendChild(lineEl(log));
      logBody.replaceChildren(frag);
    } else {
      for (const log of pending) if (matches(log, f)) frag.appendChild(lineEl(log));
      logBody.appendChild(frag);
      let extra = logBody.childElementCount - LOG_LIMIT;
      while (extra-- > 0) logBody.firstElementChild?.remove();
    }
    full = false; pending = [];
    if (stick) logBody.scrollTop = logBody.scrollHeight;
    const countBadge = $('#logCountBadge');
    if (countBadge) countBadge.textContent = `${f ? logBody.childElementCount : state.logs.length} ta log`;
  }

  function renderLogs(rebuild = true, line = null) {
    if (rebuild) { full = true; pending = []; }
    else if (line && !full) { pending.push(line); if (pending.length > 400) { full = true; pending = []; } }
    if (!frame) frame = requestAnimationFrame(flushLogs);
  }
  refreshTerminalLogs = () => renderLogs(true);

  searchInput?.addEventListener('input', () => renderLogs(true));

  const runServerCommand = async (fn, successText, successType = 'info') => {
    try {
      const st = await fn();
      updateServerUI(st);
      if (st?.error) showToast(st.error, 'error');
      else if (successText) showToast(successText, successType);
    } catch (e) { showToast(`Server amali xatosi: ${e.message}`, 'error'); }
  };

  $('#btnTermClear')?.addEventListener('click', async () => {
    state.logs = [];
    if (window.desktopAPI) await desktopAPI.clearServerLogs();
    renderLogs();
    showToast('Terminal loglari tozalandi', 'info');
  });

  $('#btnTermCopy')?.addEventListener('click', () => {
    const text = state.logs.map((l) => `[${l.time}] [${l.type.toUpperCase()}] ${l.text}`).join('\n');
    navigator.clipboard.writeText(text);
    showToast('Loglar clipboardga nusxalandi', 'success');
  });

  $('#btnTermStart')?.addEventListener('click', () => {
    if (window.desktopAPI) runServerCommand(() => desktopAPI.startServer(), "Server ishga tushirilmoqda...");
  });

  $('#btnTermStop')?.addEventListener('click', () => {
    if (window.desktopAPI) runServerCommand(() => desktopAPI.stopServer(), "Server to'xtatildi", 'warn');
  });

  $('#btnTermRestart')?.addEventListener('click', () => {
    if (window.desktopAPI) runServerCommand(() => desktopAPI.restartServer(), 'Server qayta yuklanmoqda...');
  });

  $('#btnRestartServer')?.addEventListener('click', () => {
    if (window.desktopAPI) runServerCommand(() => desktopAPI.restartServer(), 'Server qayta yuklanmoqda...');
  });

  if (window.desktopAPI) {
    desktopAPI.onServerStatusChange((status) => {
      updateServerUI(status);
    });

    desktopAPI.onServerLog((line) => {
      if (!line) return;
      state.logs.push(line);
      if (state.logs.length > LOG_LIMIT + 200) state.logs.splice(0, state.logs.length - LOG_LIMIT);
      renderLogs(false, line);
    });

    // Dastur ochilganda oldingi loglar ham ichidagi terminalga yuklanadi.
    desktopAPI.getServerLogs(2000).then((logs) => {
      if (!Array.isArray(logs)) return;
      const key = (line) => line.id || `${line.time || ''}|${line.text || ''}`;
      const existing = new Set(state.logs.map(key));
      const incoming = logs.filter((line) => !existing.has(key(line)));
      state.logs = [...incoming, ...state.logs].slice(-LOG_LIMIT);
      renderLogs(true);
    }).catch((e) => console.warn('Server loglarini o\'qish xatosi:', e.message));

    desktopAPI.getServerStatus().then((status) => {
      updateServerUI(status);
    }).catch((e) => console.warn('Server holatini o\'qish xatosi:', e.message));
  }
}

function updateServerUI(status) {
  if (!status) return;
  state.server = status;
  state.apiUrl = `http://127.0.0.1:${status.port || 8787}`;

  const restarting = !!status.restarting;
  const running = status.running || restarting;
  const tbBadge = $('#tbServerStatus');
  const tbText = $('#tbServerStatusText');
  const sscTitle = $('#sscTitle');
  const sscSub = $('#sscSubtitle');

  if (running) {
    if (tbBadge) tbBadge.className = 'top-chip live';
    if (tbText) tbText.textContent = restarting ? 'Server: Qayta yoqilmoqda...' : `Server: Faol (PID: ${status.pid || 'OK'})`;
    if (sscTitle) sscTitle.innerHTML = `<span class="dot" style="background:var(--emerald)"></span> ${restarting ? 'Bot: Qayta yoqilmoqda' : 'Bot: Faol'}`;
    if (sscSub) sscSub.textContent = restarting
      ? 'Fon boti qayta ishga tushirilmoqda'
      : status.external
        ? `Port: ${status.port} · fon rejimida (PID ${status.pid})`
        : `Port: ${status.port} · Uptime: ${status.uptime}s`;
    const navTerm = $('#navTerminalStatus');
    if (navTerm) {
      navTerm.textContent = restarting ? 'Restart' : 'Online';
      navTerm.style.color = restarting ? 'var(--warn)' : 'var(--emerald)';
    }
  } else {
    if (tbBadge) tbBadge.className = 'top-chip offline';
    if (tbText) tbText.textContent = 'Server: To\'xtatilgan';
    if (sscTitle) sscTitle.innerHTML = `<span class="dot" style="background:var(--rose)"></span> Bot: To'xtagan`;
    if (sscSub) sscSub.textContent = 'Ishga tushirish uchun bosing';
    const navTerm = $('#navTerminalStatus');
    if (navTerm) {
      navTerm.textContent = 'Offline';
      navTerm.style.color = 'var(--rose)';
    }
  }
}

// -------------------------------------------------------------
// 4. API REQUESTS & DATA SYNC (BACKEND BOT INTEGRATION)
// -------------------------------------------------------------
// Renderer panelga o'zi fetch qilmaydi (CSP: connect-src 'none'): so'rovni main jarayon
// token bilan yuboradi (app/panel-proxy.js). Token bu oynaga umuman berilmaydi.
async function apiCall(endpoint, method = 'GET', body = null) {
  if (!window.desktopAPI || !desktopAPI.panelApi) {
    return { ok: false, error: 'Desktop API mavjud emas' };
  }
  try {
    const res = await desktopAPI.panelApi(endpoint, method, body);
    return res || { ok: false, error: 'Bo\'sh javob' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Jonli holat sinxroni. Bir vaqtda faqat bitta so'rov; oyna yashirin bo'lsa 15 soniyada
 * bir; o'zgarmagan snapshot qayta chizilmaydi (faol ish bo'lmasa, 15 soniyagacha).
 */
const sync = { inFlight: false, sig: '', renderedAt: 0, timer: 0, fails: 0 };
const SYNC_VISIBLE_MS = 3000;
const SYNC_HIDDEN_MS = 15000;

function snapshotSignature(s) {
  try { return JSON.stringify(s, (k, v) => (k === 'now' ? undefined : v)); } catch { return String(s.now); }
}

function initDataSync() {
  const schedule = (ms) => {
    clearTimeout(sync.timer);
    const base = document.hidden ? SYNC_HIDDEN_MS : SYNC_VISIBLE_MS;
    // ketma-ket xatoda biroz sekinlashadi (ko'pi 15 s), muvaffaqiyatda darhol tiklanadi
    sync.timer = setTimeout(tick, ms ?? Math.min(SYNC_HIDDEN_MS, base * (1 + Math.min(sync.fails, 4))));
  };
  async function tick() {
    sync.timer = 0;
    if (state.server.running && !sync.inFlight) {
      sync.inFlight = true;
      try {
        const s = await apiCall('/api/state');
        if (s && s.now) {
          sync.fails = 0;
          state.previewKey = s.previewKey || state.previewKey;
          const sig = snapshotSignature(s);
          if (sig !== sync.sig || s.current || s.chat || Date.now() - sync.renderedAt > 15000) {
            sync.sig = sig; sync.renderedAt = Date.now();
            renderSnapshotData(s);
          }
        } else sync.fails++;
      } catch (e) { sync.fails++; console.warn('holat sinxroni:', e.message); }
      finally { sync.inFlight = false; }
    }
    schedule();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(120); });
  window.requestStateRefresh = () => schedule(0);
  schedule(SYNC_VISIBLE_MS);
}

/** Ega ismi, unvoni va jamoa nomi sozlamadan: qattiq yozilgan ism yo'q (har o'rnatmada o'z egasi). */
let ownerLabel = 'Rahbar';
function applyIdentity(s) {
  const name = (s.boss && s.boss.name) || '';
  if (name && name !== ownerLabel) {
    ownerLabel = name;
    document.querySelectorAll('.ownerName').forEach((el) => { el.textContent = name; });
  }
  const title = (s.boss && s.boss.title) || '';
  if (title) document.querySelectorAll('.ownerTitle').forEach((el) => { if (el.textContent !== title) el.textContent = title; });
  const product = (s.brand && s.brand.product) || '';
  if (product) {
    document.querySelectorAll('.platformName').forEach((el) => { if (el.textContent !== product) el.textContent = product; });
    const t = `${product} · Boshqaruv Markazi`;
    if (document.title !== t) document.title = t;
  }
  if (s.brand && s.brand.credit) document.querySelectorAll('.brandCredit').forEach((el) => { if (el.textContent !== s.brand.credit) el.textContent = s.brand.credit; });
  const team = s.teamName || (s.settings && s.settings.team_name) || '';
  if (team) document.querySelectorAll('.teamName').forEach((el) => { if (el.textContent !== team) el.textContent = team; });
  const manager = s.managerName || (s.settings && s.settings.manager_name) || '';
  if (manager) document.querySelectorAll('.managerName').forEach((el) => { el.textContent = manager; });
}

function renderSnapshotData(s) {
  applyIdentity(s);
  if (s.mode) {
    const modeEl = $('#tbModeText');
    const bypass = s.mode === 'full' && s.settings?.automation?.permanent_full;
    if (modeEl) modeEl.textContent = bypass ? 'bypass (doimiy)' : s.mode === 'full' ? 'to\'liq' : 'xavfsiz';
    const chip = $('#tbModeChip');
    if (chip) chip.dataset.mode = bypass ? 'bypass' : s.mode;
  }
  if (s.engine) {
    const engEl = $('#tbEngineText');
    if (engEl) engEl.textContent = `AI: ${s.engine}`;
  }
  if (typeof Office !== 'undefined') { try { Office.update(s); } catch (e) { console.warn('office:', e); } }
  // Bosh panel va Sozlamalar (control.js) jonli holatni shu yerdan oladi
  if (typeof onControlSnapshot === 'function') { try { onControlSnapshot(s); } catch (e) { console.warn('control:', e); } }

  // Active Job Pipeline
  const activeCard = $('#activePipelineCard');
  if (activeCard) {
    if (s.current) {
      activeCard.style.display = 'block';
      const titleEl = $('#pipelineTaskTitle');
      if (titleEl) titleEl.textContent = s.current.text || 'Vazifa bajarilmoqda...';
      const badge = $('#navJobsBadge');
      if (badge) {
        badge.style.display = 'inline-block';
        badge.textContent = '1';
      }

      const stepsDiv = $('#pipelineSteps');
      if (stepsDiv) {
        stepsDiv.innerHTML = '';
        const steps = s.current.steps || [];
        // Bot qadami: { agent, desc, progress, startedAt, endedAt, status } (bot/lib/jobs.js serialize)
        const names = {};
        for (const a of Array.isArray(s.agents) ? s.agents : []) if (a && a.key) names[a.key] = a.name || a.key;
        for (const st of steps) {
          const stepItem = document.createElement('div');
          stepItem.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12.5px;padding:6px 10px;background:var(--bg-input);border-radius:8px';
          const failed = st.status === 'error';
          const done = !failed && (st.status === 'done' || !!st.endedAt);
          const icon = failed ? '❌' : done ? '✅' : '⏳';
          const text = !st.endedAt && st.progress ? st.progress : (st.desc || st.title || '');
          stepItem.innerHTML = `<span>${icon}</span> <b>${escapeHtml(names[st.agent] || st.agent || 'Agent')}:</b> <span>${escapeHtml(text)}</span>`;
          stepsDiv.appendChild(stepItem);
        }
      }

      if (s.current.line) {
        const outEl = $('#pipelineOutput');
        if (outEl) outEl.textContent = s.current.line;
      }
    } else {
      activeCard.style.display = 'none';
      const badge = $('#navJobsBadge');
      if (badge) badge.style.display = 'none';
    }
  }

  // Jobs History (faqat ro'yxat o'zgarganda qayta chiziladi)
  const historySig = Array.isArray(s.history) ? s.history.slice(0, 10).map((h) => `${h.id}:${h.status}:${h.costUsd}`).join('|') : '';
  if (s.history && s.history.length && historySig !== renderSnapshotData.historySig) {
    renderSnapshotData.historySig = historySig;
    const list = $('#jobsHistoryList');
    if (list) {
      list.innerHTML = '';
      for (const h of s.history.slice(0, 10)) {
        const item = document.createElement('div');
        item.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:var(--bg-input);border-radius:10px;font-size:13px;border:1px solid var(--border)';
        const statusIcon = h.status === 'done' ? '✅' : h.status === 'cancelled' ? '⏹' : '❌';
        item.innerHTML = `
          <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1">
            <span>${statusIcon}</span>
            <span style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(h.text || '')}</span>
          </div>
          <div style="display:flex;gap:12px;color:var(--ink-secondary);font-size:12px;flex-shrink:0">
            <span>${escapeHtml(h.project || 'Umumiy')}</span>
            <span>$${(h.costUsd || 0).toFixed(3)}</span>
            <span>${Math.round((h.durationMs || 0) / 1000)}s</span>
          </div>
        `;
        list.appendChild(item);
      }
    }
  }

  renderKpis(s);

  // Agents: dossier faqat ko'rinib turganda chiziladi
  if (s.agents && s.agents.length) state.agents = s.agents;
  if (typeof AgentsDossier !== 'undefined') { try { AgentsDossier.update(s); } catch (e) { console.warn('agents:', e); } }
}

/**
 * "Holat & Xarajat" kartalari. Bot alohida `kpis` yubormaydi, shuning uchun
 * qiymatlar snapshotdan hisoblanadi:
 *  - cost    = budget.summary(): { today, week, total, jobs } (barcha vaqt)
 *  - history = oxirgi 50 ta tugagan ish: { status, costUsd, ... }
 *  - projects = [{ name, mtime }] (eng ko'pi 80 ta)
 */
function renderKpis(s) {
  const setKpi = (id, value, trend) => {
    const el = $(id);
    if (!el) return;
    el.textContent = value;
    const tr = trend != null && el.parentElement && el.parentElement.querySelector('.kpi-trend');
    if (tr) tr.textContent = trend;
  };
  const usd = (n) => `$${(Number(n) || 0).toFixed(2)}`;
  const cost = s.cost || {};
  const history = Array.isArray(s.history) ? s.history : [];

  // Jami ishlar: budget hamma vaqt bo'yicha sanaydi, tarix esa 50 tagacha saqlanadi.
  setKpi('#kpiTotalJobs', Math.max(Number(cost.jobs) || 0, history.length));

  // Tokenlar: bugun va 7 kun (bot/lib/usage.js, faqat shu kompyuterda saqlanadi)
  if (s.usage && Array.isArray(s.usage.days)) {
    const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
    const tok = (d) => (Number(d.tokensIn) || 0) + (Number(d.tokensOut) || 0);
    const days = s.usage.days;
    const today = days.length ? tok(days[days.length - 1]) : 0;
    const week = days.slice(-7).reduce((a, d) => a + tok(d), 0);
    setKpi('#kpiTokensToday', fmtTok(today), `🔢 7 kun: ${fmtTok(week)}`);
  }

  // Jami xarajat: budget jami (tarixda bo'lmagan eski ishlar ham kiradi).
  const total = cost.total != null ? cost.total : history.reduce((a, h) => a + (Number(h.costUsd) || 0), 0);
  setKpi('#kpiTotalCost', usd(total), `💵 Bugun ${usd(cost.today)} · 7 kun ${usd(cost.week)}`);

  // Muvaffaqiyat: egasi bekor qilgan ishlar xato hisoblanmaydi.
  const judged = history.filter((h) => h.status !== 'cancelled');
  const ok = judged.filter((h) => h.status === 'done').length;
  if (judged.length) {
    setKpi('#kpiSuccessRate', `${Math.round((ok / judged.length) * 100)}%`, `⚡ Oxirgi ${judged.length} ta ishdan ${ok} tasi muvaffaqiyatli`);
  } else {
    setKpi('#kpiSuccessRate', '—', '⚡ Hali tugagan ish yo\'q');
  }

  if (Array.isArray(s.projects)) {
    const n = s.projects.length >= 80 ? Math.max(80, state.projects.length || 0) : s.projects.length;
    setKpi('#kpiTotalProjects', n);
  }
}

// -------------------------------------------------------------
// 5. MISSION CONTROL: INTERACTIVE TWO-WAY CHAT & TASK FEED
// -------------------------------------------------------------
function formatMarkdown(text) {
  let raw = escapeHtml(text || '');
  // Code blocks: ```lang ... ```
  raw = raw.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const id = 'code-' + Math.random().toString(36).slice(2, 7);
    return `<div style="position:relative;margin:8px 0">
      <div style="display:flex;justify-content:space-between;align-items:center;background:#10141d;padding:4px 10px;border-radius:6px 6px 0 0;font-size:11px;color:#94a3b8">
        <span>${lang || 'code'}</span>
        <button class="btn small" style="padding:2px 8px;font-size:11px" data-copy-target="${id}">Nusxa olish</button>
      </div>
      <pre id="${id}" style="margin:0;border-top-left-radius:0;border-top-right-radius:0"><code>${code}</code></pre>
    </div>`;
  });
  // Inline code: `code`
  raw = raw.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold: **text**
  raw = raw.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  // Italic: *text*
  raw = raw.replace(/\*([^*]+)\*/g, '<i>$1</i>');
  // Newlines to <br>
  raw = raw.replace(/\n/g, '<br>');
  return raw;
}

function addChatMessageToFeed(role, text, meta = {}) {
  const feed = $('#chatFeed');
  if (!feed) return;

  const row = document.createElement('div');
  row.className = `chat-message-row ${role === 'user' ? 'user' : 'ai'}`;

  const time = new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });
  const avatar = role === 'user' ? '👑' : (meta.icon || '👔');
  const name = role === 'user' ? `${ownerLabel} (Siz)` : (meta.agentName ? `${meta.agentName} · ${meta.role || 'Agent'}` : 'Sardor · Executive PM');

  row.innerHTML = `
    <div class="cm-avatar">${avatar}</div>
    <div class="cm-content">
      <div class="cm-header">
        <b>${escapeHtml(name)}</b>
        <span class="cm-time">${time}</span>
      </div>
      <div class="cm-body">
        ${formatMarkdown(text)}
      </div>
    </div>
  `;

  feed.appendChild(row);
  feed.scrollTop = feed.scrollHeight;
}

function showChatTypingIndicator(agentName = 'Agent') {
  const feed = $('#chatFeed');
  if (!feed) return;
  const existing = $('#chatTypingRow');
  if (existing) existing.remove();

  const row = document.createElement('div');
  row.className = 'chat-message-row ai';
  row.id = 'chatTypingRow';
  row.innerHTML = `
    <div class="cm-avatar">⏳</div>
    <div class="cm-content">
      <div class="cm-header">
        <b>${escapeHtml(agentName)}</b>
        <span class="cm-time">O'ylanmoqda...</span>
      </div>
      <div class="cm-body">
        <div class="chat-typing-dots">
          <span></span><span></span><span></span>
        </div>
      </div>
    </div>
  `;
  feed.appendChild(row);
  feed.scrollTop = feed.scrollHeight;
}

function removeChatTypingIndicator() {
  const existing = $('#chatTypingRow');
  if (existing) existing.remove();
}

function initTaskComposer() {
  // Kod bloklaridagi "Nusxa olish" tugmalari (CSP inline onclick'ni taqiqlaydi, shuning uchun delegatsiya)
  $('#chatFeed')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-copy-target]');
    if (!btn) return;
    const pre = document.getElementById(btn.getAttribute('data-copy-target'));
    if (!pre) return;
    navigator.clipboard.writeText(pre.innerText)
      .then(() => showToast('Kod nusxalandi!', 'success'))
      .catch(() => showToast('Nusxa olib bo\'lmadi', 'error'));
  });

  // Quick Prompt Chips
  $$('.chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => {
      const prompt = chip.getAttribute('data-prompt');
      const input = $('#taskInput');
      if (input) {
        input.value = prompt;
        input.focus();
      }
    });
  });

  // Clear chat
  $('#btnClearChatHistory')?.addEventListener('click', () => {
    const feed = $('#chatFeed');
    if (feed) {
      feed.innerHTML = `
        <div class="chat-message-row ai">
          <div class="cm-avatar">👔</div>
          <div class="cm-content">
            <div class="cm-header">
              <b>Sardor · Executive PM</b>
              <span class="cm-time">Hozirgina</span>
            </div>
            <div class="cm-body">
              Chat tozalandi. Qanday yangi topshiriq yoki savol bor?
            </div>
          </div>
        </div>
      `;
      showToast('Chat tarixi tozalandi', 'info');
    }
  });

  // Enter to send, Shift+Enter for newline
  $('#taskInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('#btnSubmitTask')?.click();
    }
  });

  // Submit button
  $('#btnSubmitTask')?.addEventListener('click', async () => {
    const input = $('#taskInput');
    const text = input ? input.value.trim() : '';
    if (!text) {
      showToast('Iltimos, avval vazifa yoki xabar matnini yozing!', 'warn');
      return;
    }

    const target = $('#taskTargetAgent')?.value || 'all';
    // Bo'sh = joriy rejim saqlanadi (doimiy bypass yoki /rejim tanlovi tasodifan bosib ketilmasin)
    const mode = $('#taskModeSelect')?.value || undefined;

    // Add user message to chat feed immediately
    addChatMessageToFeed('user', text);
    input.value = '';
    const attachEl = $('#attachedFileName');
    if (attachEl) attachEl.textContent = '';

    const btnSubmit = $('#btnSubmitTask');
    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.textContent = 'Bajarilmoqda...';
    }

    const targetNames = {
      all: 'Barcha Jamoa',
      kibriddin: 'Sardor',
      peter: 'Peter',
      mark: 'Mark',
      jackson: 'Jackson',
      tester: 'Tester',
      'abbos-marketing': 'Abbos',
      reception: 'Zilola',
      gemini: 'Gemini Core'
    };

    showChatTypingIndicator(targetNames[target] || 'Agentlar');

    try {
      // 1. Send to chat message endpoint for instant intelligent response
      const chatRes = await apiCall('/api/chat-message', 'POST', {
        message: text,
        target,
        history: state.chatHistory.slice(-8)
      });

      removeChatTypingIndicator();

      if (chatRes && chatRes.ok && chatRes.reply) {
        addChatMessageToFeed('ai', chatRes.reply, {
          agentName: chatRes.agentName || targetNames[target],
          role: chatRes.role || 'Mutaxassis',
          icon: chatRes.icon || '👔'
        });

        state.chatHistory.push({ role: 'user', text });
        state.chatHistory.push({ role: 'model', text: chatRes.reply });

        // Optional speech synthesis if voice reply is active
        if ($('#setVoiceReply')?.value === 'on') {
          speakWithTTS(chatRes.reply.slice(0, 300));
        }
      }

      // 2. Also register as formal project task in jobs engine
      apiCall('/api/task', 'POST', { text, target, mode }).then((taskRes) => {
        if (taskRes && taskRes.ok) {
          showToast('Vazifa loyiha navbatiga muvaffaqiyatli qo\'shildi!', 'success');
        }
      });

    } catch (err) {
      removeChatTypingIndicator();
      addChatMessageToFeed('ai', `Kechirasiz, javob olishda texnik xato: ${err.message}`, {
        agentName: 'Tizim Nazoratchisi',
        icon: '⚠️'
      });
    } finally {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.textContent = '🚀 Yuborish';
      }
    }
  });

  $('#btnCancelCurrent')?.addEventListener('click', async () => {
    const res = await apiCall('/api/cancel', 'POST', {});
    if (res.ok) showToast('Joriy vazifa to\'xtatildi', 'info');
  });

  $('#btnNewSession')?.addEventListener('click', async () => {
    const res = await apiCall('/api/new-session', 'POST', {});
    if (res.ok) {
      state.chatHistory = [];
      showToast('Yangi toza sessiya boshlandi', 'success');
    }
  });

  $('#btnClearQueue')?.addEventListener('click', async () => {
    const res = await apiCall('/api/clear-queue', 'POST', {});
    if (res.ok) showToast('Navbat tozalandi', 'info');
  });

  $('#btnAttachFile')?.addEventListener('click', async () => {
    if (window.desktopAPI) {
      const file = await desktopAPI.chooseFile({
        title: 'Vazifa uchun fayl yoki rasmni tanlang',
      });
      if (file) {
        const attachEl = $('#attachedFileName');
        if (attachEl) attachEl.textContent = `Biriktirildi: ${file.split(/[\\/]/).pop()}`;
        const input = $('#taskInput');
        if (input) input.value += `\n[Fayl: ${file}]`;
      }
    }
  });

  $('#btnQuickRecord')?.addEventListener('click', () => {
    switchView('voice');
  });
}

// -------------------------------------------------------------
// 6. VOICE STUDIO: MICROPHONE RECORDING & STT / TTS
// -------------------------------------------------------------
function initVoiceStudio() {
  const triggerBtn = $('#btnRecordVoice');
  const timerLabel = $('#recTimer');
  const previewBox = $('#voicePreviewBox');
  const audioPreview = $('#audioPreview');
  const transcribedText = $('#transcribedText');
  const canvas = $('#voiceVisualizer');
  if (!triggerBtn || !canvas) return;

  const canvasCtx = canvas.getContext('2d');
  let sharedAudioContext = null;
  let analyser = null;
  let animFrame = null;

  function drawWaveform() {
    animFrame = requestAnimationFrame(drawWaveform);
    if (!analyser) return;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    analyser.getByteTimeDomainData(dataArray);

    canvasCtx.fillStyle = '#080a10';
    canvasCtx.fillRect(0, 0, canvas.width, canvas.height);

    canvasCtx.lineWidth = 2.5;
    canvasCtx.strokeStyle = state.isRecording ? '#f43f5e' : '#3b82f6';
    canvasCtx.beginPath();

    const sliceWidth = canvas.width / bufferLength;
    let x = 0;
    for (let i = 0; i < bufferLength; i++) {
      const v = dataArray[i] / 128.0;
      const y = (v * canvas.height) / 2;
      if (i === 0) canvasCtx.moveTo(x, y);
      else canvasCtx.lineTo(x, y);
      x += sliceWidth;
    }
    canvasCtx.lineTo(canvas.width, canvas.height / 2);
    canvasCtx.stroke();
  }

  triggerBtn.addEventListener('click', async () => {
    if (!state.isRecording) {
      // Start Recording
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!sharedAudioContext) {
          sharedAudioContext = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (sharedAudioContext.state === 'suspended') {
          await sharedAudioContext.resume();
        }
        analyser = sharedAudioContext.createAnalyser();
        const source = sharedAudioContext.createMediaStreamSource(stream);
        source.connect(analyser);
        analyser.fftSize = 256;
        drawWaveform();

        state.audioChunks = [];
        state.mediaRecorder = new MediaRecorder(stream);
        state.mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) state.audioChunks.push(e.data);
        };

        state.mediaRecorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          cancelAnimationFrame(animFrame);
          const blob = new Blob(state.audioChunks, { type: 'audio/webm' });
          state.activeBlob = blob;
          audioPreview.src = URL.createObjectURL(blob);
          previewBox.style.display = 'block';

          // Convert to base64 for API
          const reader = new FileReader();
          reader.readAsDataURL(blob);
          reader.onloadend = async () => {
            const base64data = reader.result.split(',')[1];
            state.activeBase64 = base64data;
            transcribedText.textContent = 'Transkripsiya qilinmoqda (Gemini / Whisper)...';

            const sttRes = await apiCall('/api/stt', 'POST', {
              audioBase64: base64data,
              mime: 'audio/webm',
            });

            if (sttRes && sttRes.ok && sttRes.text) {
              transcribedText.textContent = sttRes.text;
              addVoiceHistoryItem('user', sttRes.text, blob);
            } else {
              // Local Web Speech Fallback if available
              transcribedText.textContent = sttRes.error || 'Ovoz tanilmadi. Iltimos, qayta gapiring.';
            }
          };
        };

        state.mediaRecorder.start();
        state.isRecording = true;
        triggerBtn.classList.add('recording');
        triggerBtn.textContent = '⏹';
        state.recStartTime = Date.now();
        state.recInterval = setInterval(() => {
          const diff = Math.floor((Date.now() - state.recStartTime) / 1000);
          const m = String(Math.floor(diff / 60)).padStart(2, '0');
          const s = String(diff % 60).padStart(2, '0');
          timerLabel.textContent = `${m}:${s}`;
        }, 1000);

        showToast('Ovoz yozilmoqda. Buyrug\'ingizni ayting...', 'info');
      } catch (err) {
        showToast(`Mikrofon xatosi: ${err.message}`, 'error');
      }
    } else {
      // Stop Recording
      if (state.mediaRecorder && state.mediaRecorder.state === 'recording') {
        state.mediaRecorder.stop();
      }
      state.isRecording = false;
      clearInterval(state.recInterval);
      triggerBtn.classList.remove('recording');
      triggerBtn.textContent = '🎙️';
      showToast('Ovoz yozish to\'xtatildi. Tahlil qilinmoqda...', 'info');
    }
  });

  $('#btnDiscardRecording')?.addEventListener('click', () => {
    previewBox.style.display = 'none';
    state.activeBlob = null;
    state.activeBase64 = null;
    timerLabel.textContent = '00:00';
  });

  $('#btnCopyTranscribed')?.addEventListener('click', () => {
    const text = transcribedText.textContent;
    if (text) {
      navigator.clipboard.writeText(text);
      showToast('Matn nusxalandi!', 'success');
    }
  });

  $('#btnSpeakTranscribed')?.addEventListener('click', () => {
    const text = transcribedText.textContent;
    if (text && !text.startsWith('Tahlil')) {
      speakWithTTS(text);
    }
  });

  $('#btnExecuteVoiceTask')?.addEventListener('click', async () => {
    const text = transcribedText.textContent;
    if (!text || text.startsWith('Tahlil') || text.startsWith('Ovoz tanilmadi')) {
      showToast('Aniqlangan matn mavjud emas', 'warn');
      return;
    }
    previewBox.style.display = 'none';
    switchView('chat');
    const input = $('#taskInput');
    if (input) input.value = text;
    $('#btnSubmitTask')?.click();
  });

  $('#btnTestVoiceReply')?.addEventListener('click', async () => {
    speakWithTTS(`Assalomu alaykum, ${ownerLabel}! Jamoaning barcha tizimlari a'lo darajada ishlamoqda.`);
  });
}

function speakWithTTS(text) {
  showToast('Ovoz sintez qilinmoqda...', 'info');
  apiCall('/api/tts', 'POST', {
    text: text.slice(0, 400),
    voice: $('#setTtsVoice')?.value || 'uz-UZ-MadinaNeural',
    engine: $('#setTtsEngine')?.value || 'edge',
  }).then((res) => {
    if (res && res.ok && res.audioBase64) {
      const snd = new Audio(`data:audio/${res.format || 'mp3'};base64,${res.audioBase64}`);
      snd.play();
      addVoiceHistoryItem('agent', text, null, res.audioBase64);
    } else {
      // Browser SpeechSynthesis fallback
      if (window.speechSynthesis) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'uz-UZ';
        window.speechSynthesis.speak(u);
        showToast('Brauzer lokal ovozida ijro etildi', 'info');
      } else {
        showToast(`Ovoz chiqarishda xato: ${res?.error || 'TTS ulanmadi'}`, 'error');
      }
    }
  });
}

function addVoiceHistoryItem(role, text, blob = null, audioBase64 = null) {
  const list = $('#voiceHistoryList');
  if (!list) return;
  const empty = list.querySelector('div');
  if (empty && empty.textContent.includes('bo\'sh')) empty.remove();

  const item = document.createElement('div');
  item.className = 'voice-history-item';
  const roleLabel = role === 'user' ? `👑 ${ownerLabel} (Siz)` : '👔 Sardor (Ovozli javob)';
  const time = new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });

  item.innerHTML = `
    <div class="vhi-head">
      <b>${roleLabel}</b>
      <span>${time}</span>
    </div>
    <div class="vhi-text">${escapeHtml(text)}</div>
  `;

  if (blob) {
    const aud = document.createElement('audio');
    aud.controls = true;
    aud.src = URL.createObjectURL(blob);
    aud.style.width = '100%';
    aud.style.marginTop = '6px';
    item.appendChild(aud);
  } else if (audioBase64) {
    const aud = document.createElement('audio');
    aud.controls = true;
    aud.src = `data:audio/mp3;base64,${audioBase64}`;
    aud.style.width = '100%';
    aud.style.marginTop = '6px';
    item.appendChild(aud);
  }

  list.insertBefore(item, list.firstChild);
}

// -------------------------------------------------------------
// 7. TELEPHONY & LIVE VOICE CALL CENTER
// -------------------------------------------------------------
function initTelephonyHub() {
  const btnStart = $('#btnStartInAppCall');
  const btnEnd = $('#btnEndInAppCall');
  const btnMute = $('#btnMuteInAppCall');
  const statusLabel = $('#callStatusLabel');
  const timer = $('#callLiveTimer');
  const ring1 = $('#callRing1');
  const ring2 = $('#callRing2');
  const transcriptLog = $('#callTranscriptLog');
  if (!btnStart || !btnEnd) return;

  btnStart.addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.callSession.stream = stream;
      state.callSession.active = true;
      state.callSession.startTime = Date.now();
      btnStart.style.display = 'none';
      btnEnd.style.display = 'grid';
      btnMute.style.display = 'grid';
      if (ring1) ring1.style.display = 'block';
      if (ring2) ring2.style.display = 'block';
      statusLabel.textContent = 'Muloqot boshlandi · Sizni eshitmoqda';
      const navBadge = $('#navCallBadge');
      if (navBadge) navBadge.style.display = 'inline-block';

      state.callSession.timerInterval = setInterval(() => {
        const sec = Math.floor((Date.now() - state.callSession.startTime) / 1000);
        const m = String(Math.floor(sec / 60)).padStart(2, '0');
        const s = String(sec % 60).padStart(2, '0');
        timer.textContent = `${m}:${s}`;
      }, 1000);

      // Play greeting speech
      playCallGreeting();
      startContinuousSpeechListening(stream);
    } catch (e) {
      showToast(`Mikrofon ulanmadi: ${e.message}`, 'error');
    }
  });

  async function playCallGreeting() {
    const res = await apiCall('/api/tts', 'POST', {
      text: `Assalomu alaykum, ${ownerLabel}! Men Sardorman. Sizni eshitaman, marhamat, gapiring.`,
    });
    if (res && res.ok && res.audioBase64) {
      const aud = new Audio(`data:audio/mp3;base64,${res.audioBase64}`);
      statusLabel.textContent = 'Sardor gapirmoqda...';
      aud.play();
      aud.onended = () => {
        statusLabel.textContent = 'Sizni tinglamoqda... Gapiring';
      };
    }
  }

  function startContinuousSpeechListening(stream) {
    if (!state.callSession.active) return;
    state.callSession.audioChunks = [];
    let mr;
    try {
      mr = new MediaRecorder(stream);
      state.callSession.mediaRecorder = mr;
    } catch (e) {
      return;
    }

    mr.ondataavailable = (e) => {
      if (e.data.size > 0) state.callSession.audioChunks.push(e.data);
    };

    mr.onstop = async () => {
      if (!state.callSession.active) return;
      const blob = new Blob(state.callSession.audioChunks, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.readAsDataURL(blob);
      reader.onloadend = async () => {
        const b64 = reader.result.split(',')[1];
        statusLabel.textContent = 'Javob o\'ylanmoqda...';

        const callRes = await apiCall('/api/call-turn', 'POST', {
          audioBase64: b64,
          mime: 'audio/webm',
          history: state.callSession.history,
        });

        if (callRes && callRes.ok && callRes.heard) {
          addCallBubble('user', callRes.heard);
          state.callSession.history.push({ role: 'user', text: callRes.heard });

          if (callRes.said) {
            addCallBubble('ai', callRes.said);
            state.callSession.history.push({ role: 'model', text: callRes.said });
          }

          if (callRes.audioBase64) {
            statusLabel.textContent = 'Sardor javob bermoqda...';
            const aud = new Audio(`data:audio/mp3;base64,${callRes.audioBase64}`);
            aud.play();
            aud.onended = () => {
              if (state.callSession.active) {
                statusLabel.textContent = 'Sizni tinglamoqda...';
                startContinuousSpeechListening(stream);
              }
            };
          } else {
            if (state.callSession.active) startContinuousSpeechListening(stream);
          }
        } else {
          if (state.callSession.active) startContinuousSpeechListening(stream);
        }
      };
    };

    mr.start();
    // Continuous turn capture
    setTimeout(() => {
      if (mr.state === 'recording') mr.stop();
    }, 4500);
  }

  function addCallBubble(role, text) {
    if (!transcriptLog) return;
    const b = document.createElement('div');
    b.className = `ct-bubble ${role === 'user' ? 'user' : 'ai'}`;
    b.textContent = text;
    transcriptLog.appendChild(b);
    transcriptLog.scrollTop = transcriptLog.scrollHeight;
  }

  btnEnd.addEventListener('click', () => {
    state.callSession.active = false;
    clearInterval(state.callSession.timerInterval);
    if (state.callSession.mediaRecorder && state.callSession.mediaRecorder.state === 'recording') {
      try { state.callSession.mediaRecorder.stop(); } catch {}
    }
    if (state.callSession.stream) {
      state.callSession.stream.getTracks().forEach((t) => t.stop());
      state.callSession.stream = null;
    }
    btnStart.style.display = 'grid';
    btnEnd.style.display = 'none';
    btnMute.style.display = 'none';
    if (ring1) ring1.style.display = 'none';
    if (ring2) ring2.style.display = 'none';
    statusLabel.textContent = 'Qo\'ng\'iroq yakunlandi';
    timer.textContent = '00:00';
    const navBadge = $('#navCallBadge');
    if (navBadge) navBadge.style.display = 'none';
    showToast('Qo\'ng\'iroq tugatildi', 'info');
  });

  btnMute.addEventListener('click', () => {
    state.callSession.muted = !state.callSession.muted;
    if (state.callSession.stream) {
      state.callSession.stream.getAudioTracks().forEach((t) => {
        t.enabled = !state.callSession.muted;
      });
    }
    btnMute.textContent = state.callSession.muted ? '🔇' : '🎤';
    showToast(state.callSession.muted ? 'Mikrofon o\'chirildi' : 'Mikrofon yoqildi', 'info');
  });
}

// -------------------------------------------------------------
// 8. AGENTS DOSSIER: agents-dossier.js (jonli snapshot asosida)
// -------------------------------------------------------------

// -------------------------------------------------------------
// 9. PROJECTS EXPLORER & SANDBOX PREVIEW
// -------------------------------------------------------------
async function loadProjects() {
  const res = await apiCall('/api/projects');
  const grid = $('#projectsGrid');
  if (!grid) return;
  grid.innerHTML = '';

  const projects = Array.isArray(res) ? res : [];
  state.projects = projects;
  const kpiProj = $('#kpiTotalProjects');
  if (kpiProj) kpiProj.textContent = projects.length;

  if (!projects.length) {
    grid.innerHTML = '<div style="color:var(--ink-muted);padding:30px">Hali hech qanday loyiha yaratilmagan. Agentlarga topshiriq bering!</div>';
    return;
  }

  const countEls = [];
  for (const p of projects) {
    const name = escapeHtml(p.name);
    const card = document.createElement('div');
    card.className = 'proj-card';
    card.innerHTML = `
      <div>
        <div class="proj-header">
          <div class="proj-icon">💻</div>
          <div class="proj-title">${name}</div>
        </div>
        <div class="proj-desc"><span class="proj-files">… fayl</span> · Oxirgi o'zgarish: ${formatDateTime(p.mtime)}</div>
      </div>
      <div class="proj-actions">
        <button class="btn small btn-preview-proj" data-name="${name}">👁 Ko'rish</button>
        <button class="btn small btn-explorer-proj" data-name="${name}">📂 Explorer</button>
      </div>
    `;
    grid.appendChild(card);
    countEls.push([p, card.querySelector('.proj-files')]);
  }
  fillProjectFileCounts(countEls);

  $$('.btn-preview-proj').forEach((b) => {
    b.addEventListener('click', () => openProjectPreview(b.getAttribute('data-name')));
  });

  $$('.btn-explorer-proj').forEach((b) => {
    b.addEventListener('click', () => {
      const name = b.getAttribute('data-name');
      if (window.desktopAPI) desktopAPI.openPath(`projects/${name}`);
    });
  });
}

function formatDateTime(ms) {
  const n = Number(ms);
  if (!n) return 'noma\'lum';
  const d = new Date(n);
  const p2 = (x) => String(x).padStart(2, '0');
  return `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

// Fayl soni: /api/projects faqat { name, mtime } beradi, shuning uchun har loyiha
// daraxtidan sanaladi (panel 300 ta yozuvgacha qaytaradi). Natija mtime bo'yicha keshlanadi.
const TREE_LIMIT = 300;
const fileCountCache = new Map(); // name -> { mtime, text }
async function fillProjectFileCounts(items) {
  const queue = items.slice();
  const worker = async () => {
    while (queue.length) {
      const [p, el] = queue.shift();
      const cached = fileCountCache.get(p.name);
      if (cached && cached.mtime === p.mtime) { if (el) el.textContent = cached.text; continue; }
      const tree = await apiCall(`/api/project/${encodeURIComponent(p.name)}/tree`);
      let text = '? fayl';
      if (Array.isArray(tree)) {
        const files = tree.filter((f) => !(f.dir || f.isDir)).length;
        text = `${files}${tree.length >= TREE_LIMIT ? '+' : ''} ta fayl`;
        fileCountCache.set(p.name, { mtime: p.mtime, text });
      }
      if (el) el.textContent = text;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

async function openProjectPreview(name) {
  state.selectedProject = name;
  const detail = $('#projectDetailCard');
  if (!detail) return;
  detail.style.display = 'block';
  $('#selectedProjTitle').textContent = `Loyiha: ${name}`;

  // Tree
  const treeRes = await apiCall(`/api/project/${encodeURIComponent(name)}/tree`);
  const treeBox = $('#projTreeBox');
  if (treeBox) {
    treeBox.innerHTML = '';
    if (Array.isArray(treeRes)) {
      for (const f of treeRes) {
        const line = document.createElement('div');
        line.style.padding = '3px 0';
        line.textContent = `${(f.dir || f.isDir) ? '📁' : '📄'} ${f.path || f.name}`;
        treeBox.appendChild(line);
      }
    }
  }

  // Sandbox iframe
  const iframe = $('#projSandboxIframe');
  if (iframe) {
    iframe.src = `${state.apiUrl}/p/${state.previewKey}/${encodeURIComponent(name)}/index.html`;
  }

  $('#btnCloseProjectDetail').onclick = () => {
    detail.style.display = 'none';
  };
  $('#btnOpenSelectedInExplorer').onclick = () => {
    if (window.desktopAPI) desktopAPI.openPath(`projects/${name}`);
  };
  $('#btnDownloadSelectedZip').onclick = () => {
    if (window.desktopAPI) desktopAPI.openExternal(`${state.apiUrl}/api/project/${encodeURIComponent(name)}/zip`);
  };
}

// 10. SOZLAMALAR: control.js (loadSettingsFromEnv, initSettingsController) ga ko'chirildi.

// Virtual ofis sahnasi: office.js

// -------------------------------------------------------------
// 12. MODALS & THEME TOGGLE
// -------------------------------------------------------------
function initModals() {
  // Reception (Zilola) Modal
  $('#btnReceptionQuick')?.addEventListener('click', () => $('#modalReception')?.classList.add('open'));
  $('#btnCloseReception')?.addEventListener('click', () => $('#modalReception')?.classList.remove('open'));

  $('#btnSendReception')?.addEventListener('click', async () => {
    const input = $('#receptionInput');
    const prompt = input ? input.value.trim() : '';
    if (!prompt) return;
    const log = $('#receptionChatLog');

    const uBubble = document.createElement('div');
    uBubble.className = 'ct-bubble user';
    uBubble.textContent = prompt;
    log.appendChild(uBubble);
    input.value = '';

    const res = await apiCall('/api/reception-chat', 'POST', { prompt });
    const aBubble = document.createElement('div');
    aBubble.className = 'ct-bubble ai';
    aBubble.textContent = res.reply || 'Zilola javob berdi';
    log.appendChild(aBubble);
    log.scrollTop = log.scrollHeight;
  });

  // Gemini Advisor Modal
  $('#btnGeminiQuick')?.addEventListener('click', () => $('#modalGemini')?.classList.add('open'));
  $('#btnOfficeGemini')?.addEventListener('click', () => $('#modalGemini')?.classList.add('open'));
  $('#btnCloseGemini')?.addEventListener('click', () => $('#modalGemini')?.classList.remove('open'));

  $('#btnSendGemini')?.addEventListener('click', async () => {
    const input = $('#geminiInput');
    const prompt = input ? input.value.trim() : '';
    if (!prompt) return;
    const log = $('#geminiChatLog');

    const uBubble = document.createElement('div');
    uBubble.className = 'ct-bubble user';
    uBubble.textContent = prompt;
    log.appendChild(uBubble);
    input.value = '';

    const res = await apiCall('/api/gemini-ask', 'POST', { prompt });
    const aBubble = document.createElement('div');
    aBubble.className = 'ct-bubble ai';
    aBubble.textContent = res.reply || 'Maslahat olinmadi';
    log.appendChild(aBubble);
    log.scrollTop = log.scrollHeight;
  });

  // Theme Toggle
  $('#btnThemeToggle')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.body.setAttribute('data-theme', state.theme);
  });

  // Open projects folder in explorer
  $('#btnOpenProjectsFolder')?.addEventListener('click', () => {
    if (window.desktopAPI) desktopAPI.openPath('projects');
  });

  $('#btnRefreshProjects')?.addEventListener('click', loadProjects);
}

// -------------------------------------------------------------
// 11. AUDIO FEEDBACK & SYNTHESIZED SOUNDS
// -------------------------------------------------------------
function playChimeSound(type = 'success') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (type === 'success') {
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.1);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.2);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
    } else {
      osc.frequency.setValueAtTime(659.25, now);
      osc.frequency.exponentialRampToValueAtTime(880.00, now + 0.12);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  } catch {}
}

// -------------------------------------------------------------
// 12. SOFTWARE UPDATER & VERSION CONTROL
// -------------------------------------------------------------
let updateSimulationActive = false;
let updateReleasesUrl = '';
let updateNoticeVersion = '';
let updatePollTimer = null;
let updateCheckInFlight = false;

function notifyUpdate(res, force = false) {
  if (!res.hasUpdate || !res.latestVersion) return;
  const version = String(res.latestVersion);
  const isNew = updateNoticeVersion !== version;
  if (isNew) updateNoticeVersion = version;
  if (!isNew && !force) return;
  showToast(`🚀 Yangi dastur talqini topildi: v${version}!`, 'success');
  playChimeSound('alert');
}

function startUpdatePolling() {
  if (updatePollTimer) return;
  updatePollTimer = setInterval(() => {
    // Updates viewingda qo'lda tekshirish yetarli; fonda esa yangi release
    // bildirishnomasi bir marta ko'rsatiladi.
    if (state.activeView !== 'updates') checkUpdatesAndRender(true);
  }, 15 * 60 * 1000);
}

function renderUpdateChangelog(res) {
  const version = res.hasUpdate ? (res.latestVersion || res.currentVersion) : (res.currentVersion || res.latestVersion);
  const chip = $('#changelogVerChip');
  if (chip) chip.textContent = `v${version || '—'} Yangiliklari`;
  const container = $('#changelogItemsContainer');
  if (!container) return;
  const notes = Array.isArray(res.changelog)
    ? res.changelog.map((note) => String(note || '').trim()).filter(Boolean)
    : [];
  container.innerHTML = notes.length
    ? notes.map((note) => `<div class="changelog-item"><span class="ci-bullet">•</span><div><p>${escapeHtml(note)}</p></div></div>`).join('')
    : '<div class="changelog-item"><div><p>Bu release uchun changelog manbada ko\'rsatilmagan.</p></div></div>';
}

function renderUpdateHero(res) {
  const subtitle = $('#updateHeroSubtitle');
  if (!subtitle) return;
  const parts = [`Joriy versiya: v${res.currentVersion || '—'}`];
  if (res.hasUpdate) parts.push(`Yangi versiya: v${res.latestVersion || '—'}`);
  if (res.releaseName) parts.push(res.releaseName);
  if (res.releaseDate) parts.push(`Release sanasi: ${res.releaseDate}`);
  if (res.assetSize) parts.push(`Hajmi: ${res.assetSize}`);
  subtitle.textContent = parts.join(' · ');
}

async function checkUpdatesAndRender(silent = false) {
  if (!window.desktopAPI || updateCheckInFlight) return;
  updateCheckInFlight = true;
  const btnCheck = $('#btnCheckUpdatesNow');
  if (btnCheck && !silent) {
    btnCheck.disabled = true;
    btnCheck.textContent = 'Tekshirilmoqda...';
  }

  try {
    const res = await desktopAPI.checkUpdate({ simulate: updateSimulationActive });
    if (!res || res.ok === false) throw new Error((res && res.error) || 'Update so’rovi bajarilmadi.');
    updateReleasesUrl = res.releasesUrl || '';
    renderUpdateChangelog(res);
    renderUpdateHero(res);
    if (res.updateError && !silent) showToast(`Update manifestini bo'lmadi: ${res.updateError}`, 'warn');
    const releasesButton = $('#btnOpenReleasesPage');
    if (releasesButton) releasesButton.style.display = updateReleasesUrl ? 'inline-flex' : 'none';
    const currentVerBadge = $('#currentVerBadge');
    const updateStateBadge = $('#updateStateBadge');
    const lastCheckTime = $('#lastCheckTime');
    const btnDownload = $('#btnStartUpdateDownload');
    const tbUpdateAlertChip = $('#tbUpdateAlertChip');
    const tbUpdateVerText = $('#tbUpdateVerText');
    const navUpdateBadge = $('#navUpdateBadge');
    const updateHeroSubtitle = $('#updateHeroSubtitle');

    if (currentVerBadge) currentVerBadge.textContent = `v${res.currentVersion || '—'}`;
    if (lastCheckTime) lastCheckTime.textContent = new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });

    if (res.hasUpdate) {
      if (tbUpdateAlertChip) {
        tbUpdateAlertChip.style.display = 'inline-flex';
        if (tbUpdateVerText) tbUpdateVerText.textContent = `Yangi: v${res.latestVersion || '—'}`;
      }
      if (navUpdateBadge) navUpdateBadge.style.display = 'inline-block';

      if (updateStateBadge) {
        updateStateBadge.className = 'key-status-badge untested';
        updateStateBadge.textContent = `🚀 Yangi talqin: v${res.latestVersion}`;
      }
      if (btnDownload) {
        btnDownload.style.display = res.updateConfigured === false ? 'none' : 'inline-flex';
        btnDownload.textContent = `⚡ Hozir yangilash (v${res.latestVersion})`;
      }
      if (res.updateConfigured === false && updateHeroSubtitle) {
        updateHeroSubtitle.textContent = 'Update manzili sozlanmagan. Yangi release’ni manuel yuklang.';
      }

      notifyUpdate(res, !silent);
    } else if (res.updateError) {
      if (tbUpdateAlertChip) tbUpdateAlertChip.style.display = 'none';
      if (navUpdateBadge) navUpdateBadge.style.display = 'none';
      if (updateStateBadge) {
        updateStateBadge.className = 'key-status-badge untested';
        updateStateBadge.textContent = '⚠️ Update tekshirilmadi';
      }
      if (updateHeroSubtitle) updateHeroSubtitle.textContent = 'Update serveriga ulanib bo‘lmadi. Keyingi safar qayta urinib ko‘ring.';
      if (btnDownload) btnDownload.style.display = 'none';
    } else {
      if (tbUpdateAlertChip) tbUpdateAlertChip.style.display = 'none';
      if (navUpdateBadge) navUpdateBadge.style.display = 'none';

      if (updateStateBadge) {
        updateStateBadge.className = 'key-status-badge success';
        updateStateBadge.textContent = '🟢 Tizim yangilangan';
      }
      if (btnDownload) btnDownload.style.display = 'none';

      if (!silent) {
        showToast('Dastur eng so\'nggi versiyada ishlamoqda.', 'info');
        playChimeSound('success');
      }
    }
  } catch (err) {
    if (!silent) showToast(`Yangilanishni tekshirishda xato: ${err.message}`, 'error');
  } finally {
    updateCheckInFlight = false;
    if (btnCheck) {
      btnCheck.disabled = false;
      btnCheck.textContent = '🔄 Yangilanishlarni tekshirish';
    }
  }
}

function initUpdaterController() {
  $('#btnCheckUpdatesNow')?.addEventListener('click', () => checkUpdatesAndRender(false));

  $('#tbUpdateAlertChip')?.addEventListener('click', () => {
    switchView('updates');
  });

  $('#btnSimulateUpdateToggle')?.addEventListener('click', async () => {
    updateSimulationActive = !updateSimulationActive;
    showToast(updateSimulationActive ? 'Sinov rejimida yangi versiya koʻrinishi faollashtirildi' : 'Sinov rejimi o\'chirildi', 'info');
    await checkUpdatesAndRender(false);
  });

  $('#btnOpenReleasesPage')?.addEventListener('click', () => {
    if (updateReleasesUrl && window.desktopAPI) desktopAPI.openExternal(updateReleasesUrl);
    else showToast('Release manzili hali sozlanmagan.', 'info');
  });

  const btnDownload = $('#btnStartUpdateDownload');
  const downloadBox = $('#updateDownloadBox');
  const progressFill = $('#updateProgressBarFill');
  const progressPercent = $('#updateProgressPercent');
  const progressLabel = $('#updateProgressLabel');
  const transferMeta = $('#updateTransferMeta');
  const btnApplyRestart = $('#btnApplyUpdateRestart');

  if (btnDownload) {
    btnDownload.addEventListener('click', async () => {
      btnDownload.style.display = 'none';
      if (downloadBox) downloadBox.style.display = 'block';
      if (progressFill) progressFill.style.width = '0%';
      if (progressPercent) progressPercent.textContent = '0%';
      if (progressLabel) progressLabel.textContent = 'Yangilanish paketi yuklab olinmoqda...';

      if (window.desktopAPI) {
        desktopAPI.onUpdateProgress((p) => {
          if (progressFill) progressFill.style.width = `${p.percent}%`;
          if (progressPercent) progressPercent.textContent = `${p.percent}%`;
          if (transferMeta) transferMeta.textContent = `Yuklandi: ${p.transferredMb} MB / ${p.totalMb} MB`;
        });

        let res;
        try { res = await desktopAPI.downloadUpdate(); }
        catch (e) { res = { ok: false, error: e.message || 'Update so’rovi bajarilmadi.' }; }
        if (res && res.ok) {
          if (progressLabel) progressLabel.textContent = '✅ Yangilanish muvaffaqiyatli yuklandi!';
          if (btnApplyRestart) btnApplyRestart.style.display = 'inline-flex';
          showToast('Yangilanish tayyor! “O‘rnatish & Qayta ishga tushirish” tugmasini bosing.', 'success');
          playChimeSound('success');
        } else {
          const message = res && res.error ? res.error : 'Update yuklanmadi.';
          if (progressLabel) progressLabel.textContent = message;
          if (btnDownload) btnDownload.style.display = 'inline-flex';
          showToast(message, 'error');
        }
      }
    });
  }

  if (btnApplyRestart) {
    btnApplyRestart.addEventListener('click', async () => {
      if (!window.desktopAPI) return;
      let res;
      try { res = await desktopAPI.applyUpdate(); }
      catch (e) { res = { ok: false, error: e.message || 'Installer ochilmadi.' }; }
      if (!res || !res.ok) showToast((res && res.error) || 'Installer ochilmadi.', 'error');
      else showToast(res.message || 'Installer ochildi.', 'info');
    });
  }
}

// -------------------------------------------------------------
// 13. SYSTEM DIAGNOSTICS CONTROLLER (6-POINT HEALTH CHECK)
// -------------------------------------------------------------
function initDiagnosticsController() {
  const btnRun = $('#btnRunFullDiagnostics');
  if (!btnRun) return;

  btnRun.addEventListener('click', async () => {
    btnRun.disabled = true;
    btnRun.textContent = 'Tekshirilmoqda...';

    const list = $('#diagnosticsList');
    if (list) {
      list.innerHTML = '<div style="padding:16px;text-align:center;color:var(--ink-secondary);font-size:12.5px">Diagnostika bajarilmoqda... ⏳</div>';
    }

    try {
      if (!window.desktopAPI) return;
      const res = await desktopAPI.runDiagnostics();
      if (res && res.ok && list) {
        list.innerHTML = '';
        for (const item of (res.checks || [])) {
          const div = document.createElement('div');
          div.className = 'diag-item';
          const badgeClass = item.status === 'pass' ? 'success' : item.status === 'warn' ? 'untested' : 'error';
          const badgeText = item.status === 'pass' ? '🟢 PASS' : item.status === 'warn' ? '🟡 DIQQAT' : '🔴 XATO';

          div.innerHTML = `
            <div class="diag-left">
              <span class="diag-icon">${item.icon || '🔧'}</span>
              <div class="diag-meta">
                <h4>${escapeHtml(item.name)}</h4>
                <p>${escapeHtml(item.desc)}</p>
              </div>
            </div>
            <div class="diag-right">
              <span class="diag-latency">${escapeHtml(item.latency)}</span>
              <span class="key-status-badge ${badgeClass}">${badgeText}</span>
            </div>
          `;
          list.appendChild(div);
        }

        const overallBadge = $('#diagOverallBadge');
        if (overallBadge) {
          overallBadge.textContent = `${res.overall || 'Mukammal'} (${res.timestamp})`;
        }
        showToast('Tizim diagnostikasi muvaffaqiyatli yakunlandi!', 'success');
        playChimeSound('success');
      }
    } catch (err) {
      showToast(`Diagnostika xatosi: ${err.message}`, 'error');
    } finally {
      btnRun.disabled = false;
      btnRun.textContent = '🩺 Tizim Diagnostikasi';
    }
  });
}

// -------------------------------------------------------------
// 14. COMMAND PALETTE (SPOTLIGHT SEARCH CTRL+K)
// -------------------------------------------------------------
const COMMANDS = [
  { id: 'view:overview', title: 'Bosh panel', desc: 'Jonli holat, xarajat va natijalar', icon: '◉', cat: 'Bo\'limlar', action: () => switchView('overview') },
  { id: 'view:chat', title: 'Buyruqlar & Jonli Muloqot Markazi', desc: 'Asosiy chat va vazifalar tasmasi', icon: '💬', cat: 'Bo\'limlar', action: () => switchView('chat') },
  { id: 'view:ofis', title: 'Virtual Ofis (Pixel HQ)', desc: 'Interaktiv piksel ofis xaritasi', icon: '🏢', cat: 'Bo\'limlar', action: () => switchView('ofis') },
  { id: 'view:voice', title: 'Ovozli Xabarlar Studiyasi (STT / TTS)', desc: 'Mikrofon orqali gapiring va ovozli topshiriq bering', icon: '🎙️', cat: 'Bo\'limlar', action: () => switchView('voice') },
  { id: 'view:call', title: 'Qo\'ng\'iroq Markazi (Telephony)', desc: 'Sardor bilan jonli telefon va audio muloqot', icon: '📞', cat: 'Bo\'limlar', action: () => switchView('call') },
  { id: 'view:account', title: 'Telegram Akkaunt Chat', desc: 'Agent hisobingiz suhbatlar va xabar yuborish', icon: '📱', cat: 'Bo\'limlar', action: () => switchView('account') },
  { id: 'view:agents', title: 'Agentlar Dossieri & Jamoa', desc: '8 ta mutaxassis profili va ixtisosliklari', icon: '👥', cat: 'Bo\'limlar', action: () => switchView('agents') },
  { id: 'view:projects', title: 'Loyihalar & Sandbox', desc: 'Yaratilgan veb-saytlar va kodlarni ko\'rish', icon: '📁', cat: 'Bo\'limlar', action: () => switchView('projects') },
  { id: 'view:metrics', title: 'Tizim Holati & Xarajatlar Tahlili', desc: 'KPI, statistika va AI sarf-xarajati', icon: '📊', cat: 'Bo\'limlar', action: () => switchView('metrics') },
  { id: 'view:activity', title: 'Jonli Faoliyat Dashboard', desc: 'Agentlar harakatlari real-vaqt kuzatuvi', icon: '📡', cat: 'Bo\'limlar', action: () => switchView('activity') },
  { id: 'view:terminal', title: 'Ichki Server Terminali', desc: 'Fon bot jarayoni stdout/stderr loglari', icon: '🖥️', cat: 'Bo\'limlar', action: () => switchView('terminal') },
  { id: 'view:settings', title: 'Sozlamalar', desc: 'Ruxsatlar, Telegram bot, agent hisobi, AI jamoa va kalitlar', icon: '⚙️', cat: 'Bo\'limlar', action: () => switchView('settings') },
  { id: 'view:updates', title: 'Yangilanishlar & Tizim Nazorati', desc: 'Dastur versiyasi, 1-klik yangilash va diagnostika', icon: '🚀', cat: 'Bo\'limlar', action: () => switchView('updates') },

  { id: 'act:diag', title: 'Tizim Diagnostikasini Ishga Tushirish', desc: '6 nuqtali apparat va internet tekshiruvi', icon: '🩺', cat: 'Amallar', action: () => { switchView('updates'); $('#btnRunFullDiagnostics')?.click(); } },
  { id: 'act:check-up', title: 'Yangi Versiyalarni Tekshirish', desc: 'Eng so\'nggi barqaror yangilanishni aniqlash', icon: '🔄', cat: 'Amallar', action: () => { switchView('updates'); $('#btnCheckUpdatesNow')?.click(); } },
  { id: 'act:restart', title: 'Serverni Qayta Ishga Tushirish', desc: 'Fon bot jarayonini yangidan boshlash', icon: '🔄', cat: 'Amallar', action: () => $('#btnRestartServer')?.click() },
  { id: 'act:theme', title: 'Mavzuni O\'zgartirish (Dark / Light)', desc: 'Qorong\'i va yorug\' interfeys rejimini almashtirish', icon: '🌓', cat: 'Amallar', action: () => $('#btnThemeToggle')?.click() },
  { id: 'act:clear-chat', title: 'Chat Tarixini Tozalash', desc: 'Joriy muloqot tasmasini tozalash', icon: '🧹', cat: 'Amallar', action: () => $('#btnClearChatHistory')?.click() },

  { id: 'agent:sardor', title: 'Sardor (Executive PM) ga buyruq berish', desc: 'Loyiha boshqaruvi va vazifalar taqsimoti', icon: '👔', cat: 'Agentlar', action: () => { switchView('chat'); if ($('#taskTargetAgent')) $('#taskTargetAgent').value = 'kibriddin'; $('#taskInput')?.focus(); } },
  { id: 'agent:peter', title: 'Peter (SPEC Arxitektor) ga buyruq berish', desc: 'Texnik topshiriq (SPEC) va arxitektura', icon: '📝', cat: 'Agentlar', action: () => { switchView('chat'); if ($('#taskTargetAgent')) $('#taskTargetAgent').value = 'peter'; $('#taskInput')?.focus(); } },
  { id: 'agent:mark', title: 'Mark (UI/UX Dizayner) ga buyruq berish', desc: 'Interfeys, responsive dizayn va CSS', icon: '🎨', cat: 'Agentlar', action: () => { switchView('chat'); if ($('#taskTargetAgent')) $('#taskTargetAgent').value = 'mark'; $('#taskInput')?.focus(); } },
  { id: 'agent:jackson', title: 'Jackson (Fullstack Koder) ga buyruq berish', desc: 'Backend, frontend va to\'liq dasturlash', icon: '💻', cat: 'Agentlar', action: () => { switchView('chat'); if ($('#taskTargetAgent')) $('#taskTargetAgent').value = 'jackson'; $('#taskInput')?.focus(); } },
  { id: 'agent:tester', title: 'Tester (QA Sentinel) ga buyruq berish', desc: 'Avtotestlar, xavfsizlik va xatoliklarni tekshirish', icon: '🧪', cat: 'Agentlar', action: () => { switchView('chat'); if ($('#taskTargetAgent')) $('#taskTargetAgent').value = 'tester'; $('#taskInput')?.focus(); } },
  { id: 'agent:zilola', title: 'Zilola (Tezkor Qabulxona) bilan suhbat', desc: 'Tezkor koordinatsiya va savol-javob', icon: '💁‍♀️', cat: 'Agentlar', action: () => $('#btnReceptionQuick')?.click() },
  { id: 'agent:gemini', title: 'Gemini Kognitiv Maslahatchi', desc: 'Strategik maslahat va tahlillar', icon: '⚡', cat: 'Agentlar', action: () => $('#btnGeminiQuick')?.click() }
];

function initCommandPaletteController() {
  const overlay = $('#cmdPaletteOverlay');
  const input = $('#cpSearchInput');
  const resultsContainer = $('#cpResultsList');
  const triggerBtn = $('#tbCommandPaletteBtn');
  const escBtn = $('#btnCpClose');
  let selectedIndex = 0;
  let currentFiltered = [];

  function openPalette() {
    if (!overlay || !input) return;
    overlay.classList.add('open');
    input.value = '';
    renderFilteredCommands('');
    input.focus();
  }

  function closePalette() {
    if (!overlay) return;
    overlay.classList.remove('open');
  }

  function renderFilteredCommands(query) {
    if (!resultsContainer) return;
    const q = String(query || '').toLowerCase().trim();
    currentFiltered = q
      ? COMMANDS.filter((c) => c.title.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q) || c.cat.toLowerCase().includes(q))
      : COMMANDS;

    resultsContainer.innerHTML = '';
    selectedIndex = 0;

    if (!currentFiltered.length) {
      resultsContainer.innerHTML = '<div style="padding:24px;text-align:center;color:var(--ink-muted);font-size:13px">Mos keluvchi buyruq topilmadi.</div>';
      return;
    }

    const categories = ['Bo\'limlar', 'Amallar', 'Agentlar'];
    for (const cat of categories) {
      const itemsInCat = currentFiltered.filter((c) => c.cat === cat);
      if (!itemsInCat.length) continue;

      const catTitle = document.createElement('div');
      catTitle.className = 'cp-section-title';
      catTitle.textContent = cat;
      resultsContainer.appendChild(catTitle);

      for (const item of itemsInCat) {
        const itemIdx = currentFiltered.indexOf(item);
        const div = document.createElement('div');
        div.className = `cp-item ${itemIdx === 0 ? 'selected' : ''}`;
        div.setAttribute('data-idx', String(itemIdx));

        div.innerHTML = `
          <span class="cp-item-icon">${item.icon}</span>
          <div class="cp-item-info">
            <div class="cp-item-title">${escapeHtml(item.title)}</div>
            <div class="cp-item-desc">${escapeHtml(item.desc)}</div>
          </div>
          <span class="cp-item-badge">${escapeHtml(item.cat)}</span>
        `;

        div.addEventListener('click', () => {
          closePalette();
          item.action();
        });

        div.addEventListener('mouseenter', () => {
          $$('.cp-item').forEach((el) => el.classList.remove('selected'));
          div.classList.add('selected');
          selectedIndex = itemIdx;
        });

        resultsContainer.appendChild(div);
      }
    }
  }

  function updateSelection() {
    const items = $$('.cp-item');
    items.forEach((el, idx) => {
      el.classList.toggle('selected', idx === selectedIndex);
      if (idx === selectedIndex) {
        el.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  triggerBtn?.addEventListener('click', openPalette);
  escBtn?.addEventListener('click', closePalette);
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) closePalette();
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (overlay?.classList.contains('open')) {
        closePalette();
      } else {
        openPalette();
      }
    }
  });

  input?.addEventListener('input', (e) => {
    renderFilteredCommands(e.target.value);
  });

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closePalette();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentFiltered.length > 0) {
        selectedIndex = (selectedIndex + 1) % currentFiltered.length;
        updateSelection();
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentFiltered.length > 0) {
        selectedIndex = (selectedIndex - 1 + currentFiltered.length) % currentFiltered.length;
        updateSelection();
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (currentFiltered[selectedIndex]) {
        closePalette();
        currentFiltered[selectedIndex].action();
      }
    }
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// -------------------------------------------------------------
// APP INITIALIZATION
// -------------------------------------------------------------
window.addEventListener('DOMContentLoaded', () => {
  initWindowControls();
  initNavigation();
  initTerminalController();
  initTaskComposer();
  initVoiceStudio();
  initTelephonyHub();
  initSettingsController();
  initModals();
  initDataSync();

  // New Pro Features: Updater, Diagnostics & Command Palette
  initUpdaterController();
  initDiagnosticsController();
  initCommandPaletteController();

  // Live Activity Dashboard
  if (typeof ActivityDashboard !== 'undefined') {
    ActivityDashboard.init();
  }

  // Load all saved settings and keys immediately on startup!
  loadSettingsFromEnv();

  // Render initial views
  if (typeof AgentsDossier !== 'undefined' && state.activeView === 'agents') AgentsDossier.activate();
  renderOfficeCanvas();

  // Auto-check for updates in background on startup!
  setTimeout(() => {
    checkUpdatesAndRender(true);
  }, 1200);
  startUpdatePolling();
});

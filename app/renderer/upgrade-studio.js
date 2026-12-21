/* Upgrade Studio — owner-only local renderer. Faqat apiCall/desktopAPI orqali panelga so'raydi. */
(() => {
  const S = {
    initialized: false, active: false, loading: false, busy: false,
    ownerConfigured: false, verified: false, engines: [], providers: [], capabilities: {}, history: [],
    historySig: '', requestSeq: 0,
  };
  const el = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);
  const esc = (value) => {
    if (typeof escapeHtml === 'function') return escapeHtml(String(value ?? ''));
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  };
  const setText = (id, value) => { const n = el(id); if (n) n.textContent = String(value ?? ''); };
  const setHidden = (id, hidden) => { const n = el(id); if (n) n.hidden = !!hidden; };
  const toast = (text, type = 'info') => { if (typeof showToast === 'function') showToast(text, type); };
  const api = (endpoint, method = 'GET', body = null) => {
    if (typeof apiCall !== 'function') return Promise.resolve({ ok: false, error: 'Desktop API mavjud emas' });
    return apiCall(endpoint, method, body);
  };
  const engineReady = (engine) => {
    if (!engine) return false;
    if (engine.id === 'openbot') return !!(engine.connected && engine.reachable);
    return !!(engine.installed && engine.ready);
  };
  const engineLabel = (engine) => `${engine.name || engine.id}${engineReady(engine) ? ' ✅' : engine.installed ? ' ⚠️ kirish kerak' : ' — o\'rnatilmagan'}`;

  function messageNode(role, text) {
    const node = document.createElement('div');
    node.className = `upgrade-message ${role === 'user' ? 'user' : 'assistant'}`;
    const head = document.createElement('div');
    head.className = 'upgrade-message-head';
    head.textContent = role === 'user' ? 'Siz' : 'Upgrade agent';
    const body = document.createElement('div');
    body.className = 'upgrade-message-body';
    body.textContent = String(text ?? '');
    node.append(head, body);
    return node;
  }
  function renderHistory(force = false) {
    const log = el('upgradeChatLog');
    if (!log) return;
    const sig = JSON.stringify(S.history);
    if (!force && sig === S.historySig) return;
    const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    S.historySig = sig;
    log.replaceChildren();
    if (!S.history.length) {
      const empty = document.createElement('div');
      empty.className = 'upgrade-empty';
      empty.textContent = 'Upgrade bo\'limini tanlang va agentga topshiring.';
      log.append(empty);
      return;
    }
    for (const item of S.history) log.append(messageNode(item.role, item.text));
    if (stick) log.scrollTop = log.scrollHeight;
  }
  function appendMessage(role, text) {
    const log = el('upgradeChatLog');
    if (!log) return;
    log.querySelector('.upgrade-empty')?.remove();
    const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    log.append(messageNode(role, text));
    if (stick) log.scrollTop = log.scrollHeight;
  }

  function renderCapabilities() {
    const box = el('upgradeCapabilities');
    if (!box) return;
    const c = S.capabilities || {};
    const groups = [
      ['MCP', (c.mcp || []).flatMap((m) => (m.tools || []).map((t) => t.name)).filter(Boolean)],
      ['Plugin', (c.plugins || []).map((p) => p.name)],
      ['Skill', (c.skills || []).map((s) => s.name)],
    ];
    box.replaceChildren();
    for (const [title, names] of groups) {
      const group = document.createElement('div');
      group.className = 'upgrade-cap-group';
      const h = document.createElement('h4'); h.textContent = title;
      const list = document.createElement('div'); list.className = 'upgrade-cap-list';
      const unique = [...new Set(names)].slice(0, 30);
      if (!unique.length) {
        const empty = document.createElement('span'); empty.className = 'upgrade-muted'; empty.textContent = 'hali topilmadi'; list.append(empty);
      } else for (const name of unique) {
        const chip = document.createElement('span'); chip.className = 'upgrade-chip'; chip.textContent = name; list.append(chip);
      }
      group.append(h, list); box.append(group);
    }
    const mcpCount = (c.mcp || []).reduce((n, m) => n + (m.tools || []).length, 0);
    setText('upgradeCapabilityState', `${mcpCount} MCP · ${(c.plugins || []).length} plugin · ${(c.skills || []).length} skill`);
  }

  function renderEngineList() {
    const box = el('upgradeEngineList');
    if (!box) return;
    box.replaceChildren();
    for (const engine of S.engines) {
      const row = document.createElement('div'); row.className = `upgrade-engine-row ${engineReady(engine) ? 'ready' : ''}`;
      const info = document.createElement('div');
      const name = document.createElement('b'); name.textContent = engine.name || engine.id;
      const status = document.createElement('small'); status.textContent = engineReady(engine) ? 'tayyor' : engine.installed ? 'kirish kerak' : 'o\'rnatilmagan';
      info.append(name, status); row.append(info);
      if (engineReady(engine)) {
        const pick = document.createElement('button'); pick.type = 'button'; pick.className = 'btn small ghost'; pick.textContent = 'Tanlash'; pick.dataset.engine = engine.id;
        row.append(pick);
      }
      box.append(row);
    }
  }

  function fillSelectors() {
    const engineSelect = el('upgradeEngine');
    const providerSelect = el('upgradeProvider');
    if (engineSelect) {
      const previous = engineSelect.value || 'llm';
      engineSelect.replaceChildren();
      const auto = document.createElement('option'); auto.value = 'llm'; auto.textContent = `AI zanjiri (${S.providers.filter((p) => p.configured).length} provider)`; engineSelect.append(auto);
      for (const engine of S.engines) {
        const option = document.createElement('option'); option.value = engine.id; option.textContent = engineLabel(engine); option.disabled = !engineReady(engine); engineSelect.append(option);
      }
      engineSelect.value = S.engines.some((e) => e.id === previous && engineReady(e)) || previous === 'llm' ? previous : 'llm';
    }
    if (providerSelect) {
      const previous = providerSelect.value || '';
      providerSelect.replaceChildren();
      const auto = document.createElement('option'); auto.value = ''; auto.textContent = 'Avto provider'; providerSelect.append(auto);
      for (const provider of S.providers.filter((p) => p.configured)) {
        const option = document.createElement('option'); option.value = provider.name; option.textContent = provider.name + (provider.skipped ? ' (vaqtincha o\'chirilgan)' : ''); providerSelect.append(option);
      }
      providerSelect.value = [...providerSelect.options].some((o) => o.value === previous) ? previous : '';
    }
  }

  function renderLocked(message = '') {
    setHidden('upgradeLocked', false); setHidden('upgradeUnlocked', true); setHidden('upgradeLock', true);
    setText('upgradeOwnerBadge', 'Qulf'); setText('upgradeOwnerState', 'Qulf');
    const start = el('upgradeOwnerStart'); if (start) start.disabled = !S.ownerConfigured;
    if (message) setText('upgradeOwnerMsg', message);
  }
  function renderUnlocked() {
    setHidden('upgradeLocked', true); setHidden('upgradeUnlocked', false); setHidden('upgradeLock', false);
    setText('upgradeOwnerBadge', '✓ Ega'); setText('upgradeOwnerState', 'Telegram tasdig\'i faol');
    const ready = S.engines.filter(engineReady).length;
    setText('upgradeEngineState', `${ready} ta tayyor engine`);
    setText('upgradeChatSubtitle', 'Intentsiz, ayrı text chat · jamoa/account amallari yo\'q');
    fillSelectors(); renderEngineList(); renderCapabilities(); renderHistory();
  }
  function render() {
    const nav = el('navUpgradeBtn'); if (nav) nav.hidden = !(S.ownerConfigured || S.verified);
    if (!S.verified) renderLocked(); else renderUnlocked();
  }

  async function load({ deep = false } = {}) {
    if (S.loading) return;
    S.loading = true;
    try {
      const r = await api(`/api/upgrade-studio${deep ? '?deep=1' : ''}`);
      if (!r || r.ok === false) {
        S.verified = false; S.engines = []; S.providers = []; S.capabilities = {}; S.history = []; S.historySig = '';
        if (S.active) renderLocked(r?.error || 'Upgrade Studio holati olinmadi');
        return;
      }
      S.ownerConfigured = !!r.owner?.configured;
      S.verified = !!r.owner?.verified;
      if (!S.verified) {
        S.engines = []; S.providers = []; S.capabilities = {}; S.history = []; S.historySig = '';
      } else {
        S.engines = Array.isArray(r.engines) ? r.engines : [];
        S.providers = Array.isArray(r.providers) ? r.providers : [];
        S.capabilities = r.capabilities || {};
        S.history = Array.isArray(r.history) ? r.history : [];
      }
      render();
    } catch (e) {
      S.verified = false; S.engines = []; S.providers = []; S.capabilities = {}; S.history = []; S.historySig = '';
      if (S.active) renderLocked(e.message || 'Upgrade Studio holati olinmadi');
    } finally { S.loading = false; }
  }

  async function ownerStart() {
    setText('upgradeOwnerMsg', 'Telegram kod yuborilmoqda...');
    const r = await api('/api/upgrade-studio/owner', 'POST', { action: 'start' });
    if (!r?.ok) { setText('upgradeOwnerMsg', r?.error || 'Kod yuborilmadi'); return; }
    setHidden('upgradeVerifyRow', false);
    setText('upgradeOwnerMsg', '✓ Kod Telegramga yuborildi. 5 minut ichida kiriting.');
    el('upgradeOwnerCode')?.focus();
  }
  async function ownerVerify() {
    const input = el('upgradeOwnerCode');
    const code = String(input?.value || '').replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(code)) { setText('upgradeOwnerMsg', 'Kod 6 raqamlardan iborat bo\'lishi kerak'); return; }
    setText('upgradeOwnerMsg', 'Tasdiqlanmoqda...');
    const r = await api('/api/upgrade-studio/owner', 'POST', { action: 'verify', code });
    if (!r?.ok) { setText('upgradeOwnerMsg', r?.error || 'Kod noto\'g\'ri'); return; }
    if (input) input.value = '';
    setHidden('upgradeVerifyRow', true);
    toast('Upgrade Studio ega tasdig\'idan o\'tdi', 'success');
    await load();
  }
  async function lock() {
    const r = await api('/api/upgrade-studio/owner', 'POST', { action: 'lock' });
    if (!r?.ok) { toast(r?.error || 'Qulflanmadi', 'error'); return; }
    S.verified = false; S.engines = []; S.providers = []; S.capabilities = {}; S.history = []; S.historySig = '';
    setHidden('upgradeVerifyRow', true); renderLocked('Sessiya qulflandi');
  }

  async function send(safeRun = false) {
    if (S.busy) return;
    if (!S.verified) { renderLocked('Avval ega tasdig\'idan o\'ting'); return; }
    const input = el('upgradeInput');
    const message = String(input?.value || '').trim();
    if (!message) { setText('upgradeChatMsg', 'Xabar matni bo\'sh'); input?.focus(); return; }
    const engine = el('upgradeEngine')?.value || 'llm';
    const allowEdits = !!el('upgradeAllowEdits')?.checked;
    const upgradeRun = safeRun === true || allowEdits;
    if (upgradeRun && (engine === 'llm' || engine === 'auto')) {
      setText('upgradeChatMsg', 'Upgrade uchun explicit CLI engine tanlang'); return;
    }
    const draft = message;
    if (input) input.value = '';
    appendMessage('user', message);
    S.busy = true; const sendBtn = el('upgradeSend'); if (sendBtn) sendBtn.disabled = true;
    setText('upgradeChatMsg', upgradeRun ? 'Upgrade so\'rovi bajarilmoqda...' : 'Agent javob bermoqda...');
    const seq = ++S.requestSeq;
    const endpoint = upgradeRun ? '/api/upgrade-studio/run' : '/api/upgrade-studio/chat';
    const body = upgradeRun
      ? { message, engine, confirm: 'upgrade', allowEdits }
      : { message, engine, provider: el('upgradeProvider')?.value || '' };
    try {
      const r = await api(endpoint, 'POST', body);
      if (seq !== S.requestSeq) return;
      if (!r?.ok) {
        if (input && !input.value) input.value = draft;
        appendMessage('assistant', `⚠️ ${r?.error || 'Xato yuz berdi'}`);
        setText('upgradeChatMsg', r?.error || 'Xato yuz berdi');
        if (r?.code === 'owner_required') { S.verified = false; renderLocked(r.error); }
      } else {
        appendMessage('assistant', r.reply || 'Natija yo\'q');
        setText('upgradeChatMsg', upgradeRun ? '✓ Upgrade so\'rovi bajarildi' : '✓ Jawob olindi');
      }
    } catch (e) {
      if (input && !input.value) input.value = draft;
      setText('upgradeChatMsg', e.message || 'So\'rov bajarilmadi');
    } finally {
      if (seq === S.requestSeq) {
        S.busy = false; if (sendBtn) sendBtn.disabled = false;
      }
    }
  }
  async function reset() {
    if (!S.verified) return;
    const r = await api('/api/upgrade-studio/reset', 'POST', {});
    if (!r?.ok) { toast(r?.error || 'Chat tozalanmadi', 'error'); return; }
    S.history = []; S.historySig = ''; renderHistory(true); setText('upgradeChatMsg', 'Yangi chat boshlandi');
  }

  function init() {
    if (S.initialized || typeof document === 'undefined') return;
    S.initialized = true;
    el('upgradeOwnerStart')?.addEventListener('click', ownerStart);
    el('upgradeOwnerVerify')?.addEventListener('click', ownerVerify);
    el('upgradeOwnerCode')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') ownerVerify(); });
    el('upgradeLock')?.addEventListener('click', lock);
    el('upgradeRefresh')?.addEventListener('click', () => load());
    el('upgradeRefreshEngines')?.addEventListener('click', () => load({ deep: true }));
    el('upgradeSend')?.addEventListener('click', () => send());
    el('upgradeSafeRun')?.addEventListener('click', () => send(true));
    el('upgradeReset')?.addEventListener('click', reset);
    el('upgradeInput')?.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); send(); } });
    el('upgradeEngineList')?.addEventListener('click', (e) => {
      const id = e.target?.dataset?.engine;
      const select = el('upgradeEngine');
      if (id && select) { select.value = id; select.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    load();
  }
  function activate() { S.active = true; load(); }
  function deactivate() {
    S.active = false; S.requestSeq++; S.busy = false;
    const sendBtn = el('upgradeSend'); if (sendBtn) sendBtn.disabled = false;
  }

  const exported = { init, activate, deactivate, load, send, ownerStart, ownerVerify, lock, reset, engineReady, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (typeof window !== 'undefined') window.UpgradeStudio = exported;
})();

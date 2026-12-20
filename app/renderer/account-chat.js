/* Desktop ichidagi Telegram Akkaunt chat: sidecar + agent chat */
(() => {
  const S = {
    ready: false, active: false, mode: 'telegram', dialogs: [], currentPeer: null,
    currentName: '', messages: [], agentHistory: [], pending: null, loading: false,
  };
  const el = (id) => document.getElementById(id);
  const esc = (value) => escapeHtml(String(value ?? ''));
  const fmtTime = (value) => {
    const n = Number(value || 0);
    if (!n) return '';
    const d = new Date(n < 1e12 ? n * 1000 : n);
    return d.toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };
  const setText = (id, value) => { const node = el(id); if (node) node.textContent = value; };

  function connection(ok, reason = '') {
    const chip = el('accountConnectionChip');
    if (chip) { chip.textContent = ok ? 'Onlayn' : 'Ulanmagan'; chip.title = reason || ''; }
    const badge = el('navAccountBadge');
    if (badge) badge.style.display = ok ? 'inline-flex' : 'none';
  }

  function setMode(mode) {
    S.mode = mode === 'agent' ? 'agent' : 'telegram';
    const agent = S.mode === 'agent';
    el('accountChatLayout')?.classList.toggle('agent-mode', agent);
    el('btnAccountTelegramMode')?.classList.toggle('active', !agent);
    el('btnAccountAgentMode')?.classList.toggle('active', agent);
    setText('accountChatTitle', agent ? 'Agent bilan chat' : (S.currentName || 'Suhbatni tanlang'));
    setText('accountChatSubtitle', agent ? 'Makhsudov agents jamoasining AI agenti bilan muloqot' : 'Agent hisobingiz orqali xabar yozing');
    setText('accountPeerChip', agent ? 'AI Agent' : 'Telegram');
    const input = el('accountMessageInput');
    if (input) input.placeholder = agent ? 'Agentga savol yoki topshiriq yozing...' : 'Agent hisobingiz nomidan xabar yozing...';
    const send = el('btnAccountSend');
    if (send) send.textContent = agent ? 'Agentga yuboring' : 'Yubor';
    if (agent) hideConfirm();
    renderMessages();
  }

  function renderDialogList() {
    const box = el('accountDialogList');
    if (!box) return;
    const query = (el('accountDialogSearch')?.value || '').trim().toLowerCase();
    const rows = S.dialogs.filter((d) => !query || `${d.name || ''} ${d.username || ''}`.toLowerCase().includes(query));
    setText('accountDialogCount', String(S.dialogs.length));
    if (!rows.length) { box.innerHTML = '<div class="account-empty">Suhbat topilmadi.</div>'; return; }
    box.innerHTML = rows.map((d) => {
      const name = d.name || d.username || String(d.id);
      const last = d.last || (d.unread ? `${d.unread} ta o'qilmagan` : '');
      const initial = esc(String(name).trim().charAt(0).toUpperCase() || '?');
      return `<button type="button" class="account-dialog-item${String(d.id) === String(S.currentPeer) ? ' active' : ''}" data-peer="${esc(d.id)}" data-name="${esc(name)}">
        <span class="account-dialog-avatar">${initial}</span>
        <span class="account-dialog-meta"><span class="account-dialog-name">${esc(name)}${d.username ? ` @${esc(d.username)}` : ''}</span><span class="account-dialog-last">${esc(last || fmtTime(d.date))}</span></span>
        ${d.unread ? `<span class="account-dialog-unread">${esc(d.unread)}</span>` : ''}
      </button>`;
    }).join('');
  }

  function messageHtml(m, agent = false) {
    const out = agent ? m.role === 'user' : !!m.out;
    const from = agent ? (out ? 'Siz' : (m.name || 'AI Agent')) : (out ? 'Agent hisobi' : (m.from_name || 'Telegram'));
    const text = m.text || (m.kind ? `[${m.kind}]` : '');
    return `<div class="account-message ${out ? 'out' : 'in'}"><span class="account-message-meta">${esc(from)}</span>${esc(text)}<span class="account-message-time">${esc(fmtTime(m.date))}</span></div>`;
  }

  function renderMessages() {
    const box = el('accountMessages');
    if (!box) return;
    if (S.mode === 'agent') {
      box.innerHTML = S.agentHistory.length ? S.agentHistory.map((m) => messageHtml(m, true)).join('') : '<div class="account-empty">Agent bilan chatni boshlang.</div>';
      box.scrollTop = box.scrollHeight;
      return;
    }
    if (!S.currentPeer) { box.innerHTML = '<div class="account-empty">Chapdagi suhbatni tanlang.</div>'; return; }
    box.innerHTML = S.messages.length ? S.messages.map((m) => messageHtml(m)).join('') : '<div class="account-empty">Bu chatda xabar yo\'q.</div>';
    box.scrollTop = box.scrollHeight;
  }

  async function openDialog(peer, name) {
    const id = String(peer);
    S.currentPeer = id;
    S.currentName = name || S.dialogs.find((d) => String(d.id) === id)?.name || id;
    if (S.mode !== 'telegram') setMode('telegram');
    setText('accountChatTitle', S.currentName);
    setText('accountChatSubtitle', 'Agent hisobingiz orqali xabar yozing');
    renderDialogList();
    const box = el('accountMessages');
    if (box) box.innerHTML = '<div class="account-empty">Xabarlar yuklanmoqda...</div>';
    const r = await apiCall('/api/account', 'POST', { action: 'read', peer: id, limit: 60 });
    if (String(S.currentPeer) !== id) return;
    if (!r?.ok) { if (box) box.innerHTML = `<div class="account-empty">${esc(r?.error || 'Xabarlar olinmadi')}</div>`; return; }
    S.messages = Array.isArray(r.messages) ? r.messages.slice().reverse() : [];
    renderMessages();
  }

  async function loadDialogs() {
    if (S.loading) return;
    S.loading = true;
    try {
      const r = await apiCall('/api/account', 'POST', { action: 'dialogs', limit: 50 });
      if (!r?.ok) {
        connection(false, r?.error || 'sidecar javob bermayapti');
        const box = el('accountDialogList');
        if (box) box.innerHTML = `<div class="account-empty">${esc(r?.error || 'Suhbatlar yuklanmadi')}</div>`;
        return;
      }
      S.dialogs = Array.isArray(r.dialogs) ? r.dialogs : [];
      connection(true);
      renderDialogList();
      if (S.mode === 'telegram' && !S.currentPeer && S.dialogs.length) await openDialog(S.dialogs[0].id, S.dialogs[0].name);
      else if (S.mode === 'telegram' && S.currentPeer) setText('accountChatTitle', S.currentName);
    } finally { S.loading = false; }
  }

  function hideConfirm() { const box = el('accountSendConfirm'); if (box) box.hidden = true; S.pending = null; }

  function requestSend() {
    if (S.mode === 'agent') return sendAgent();
    if (!S.currentPeer) return showToast('Avval suhbatni tanlang.', 'warn');
    const input = el('accountMessageInput');
    const text = input?.value.trim();
    if (!text) return showToast('Xabar matnini kiriting.', 'warn');
    S.pending = { peer: S.currentPeer, name: S.currentName, text };
    setText('accountConfirmText', `${S.currentName}: ${text}`);
    const box = el('accountSendConfirm'); if (box) box.hidden = false;
  }

  async function confirmSend() {
    const p = S.pending;
    if (!p) return;
    const button = el('btnAccountConfirmSend');
    if (button) button.disabled = true;
    try {
      const r = await apiCall('/api/account', 'POST', { action: 'send', peer: p.peer, text: p.text, source: 'desktop', confirm: true });
      if (!r?.ok) return showToast(`Yuborilmadi: ${r?.error || 'noma\'lum xato'}`, 'error');
      showToast(`✅ ${p.name} ga agent hisobidan yuborildi.`, 'success');
      const input = el('accountMessageInput'); if (input) input.value = '';
      hideConfirm();
      await openDialog(p.peer, p.name);
    } finally { if (button) button.disabled = false; }
  }

  async function sendAgent() {
    const input = el('accountMessageInput');
    const text = input?.value.trim();
    if (!text) return showToast('Agentga xabar yozing.', 'warn');
    S.agentHistory.push({ role: 'user', text });
    if (input) input.value = '';
    renderMessages();
    const history = S.agentHistory.slice(0, -1).slice(-20).map((m) => ({ role: m.role, text: m.text }));
    const r = await apiCall('/api/chat-message', 'POST', { message: text, target: 'kibriddin', history });
    if (!r?.ok) {
      S.agentHistory.push({ role: 'model', text: `Xato: ${r?.error || 'agent javob bermayapti'}` });
      renderMessages();
      return showToast(`Agent javob bermadi: ${r?.error || 'noma\'lum xato'}`, 'error');
    }
    S.agentHistory.push({ role: 'model', text: r.reply || 'Javob olindi.', name: r.agentName || 'AI Agent', date: Math.floor(Date.now() / 1000) });
    renderMessages();
  }

  function openNewChat() {
    const input = el('accountNewPeer');
    const peer = input?.value.trim();
    if (!peer) return showToast('@username yoki Telegram ID kiriting.', 'warn');
    if (!/^@[A-Za-z0-9_]{3,32}$|^-?\d{5,15}$/.test(peer)) return showToast('To\'g\'ri format: @username yoki raqamli ID.', 'warn');
    if (input) input.value = '';
    openDialog(peer, peer);
  }

  function bind() {
    if (S.ready) return;
    S.ready = true;
    el('btnAccountRefresh')?.addEventListener('click', loadDialogs);
    el('btnAccountNewChat')?.addEventListener('click', openNewChat);
    el('accountNewPeer')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); openNewChat(); } });
    el('accountDialogSearch')?.addEventListener('input', renderDialogList);
    el('accountDialogList')?.addEventListener('click', (event) => {
      const item = event.target.closest('.account-dialog-item');
      if (item) openDialog(item.dataset.peer, item.dataset.name);
    });
    el('btnAccountTelegramMode')?.addEventListener('click', () => setMode('telegram'));
    el('btnAccountAgentMode')?.addEventListener('click', () => setMode('agent'));
    el('btnAccountSend')?.addEventListener('click', requestSend);
    el('btnAccountConfirmSend')?.addEventListener('click', confirmSend);
    el('btnAccountCancelSend')?.addEventListener('click', hideConfirm);
    el('accountMessageInput')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); requestSend(); }
    });
  }

  async function activate() {
    bind();
    S.active = true;
    if (!S.agentHistory.length) S.agentHistory.push({ role: 'model', text: 'Assalomu alaykum! Men Makhsudov agents AI agentiman. Sizga qanday yordam bera olaman?', name: 'AI Agent', date: Math.floor(Date.now() / 1000) });
    setMode(S.mode);
    await loadDialogs();
  }
  function deactivate() { S.active = false; hideConfirm(); }

  window.AccountChat = { activate, deactivate, loadDialogs, openDialog, setMode };
})();

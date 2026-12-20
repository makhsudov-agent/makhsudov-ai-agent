/* Desktop ichidagi Telegram Akkaunt chat: sidecar + agent chat + Telegram Live core */
(() => {
  const S = {
    ready: false, active: false, mode: "telegram", dialogs: [], currentPeer: null,
    currentName: "", messages: [], agentHistory: [], pending: null, loading: false,
    replyTo: 0, replyName: "", replyText: "", replyProtected: false,
    attachment: null, storyAttachment: null, storyRows: [], modalApply: null,
    messageQuery: "", mediaPreview: null, mediaRequest: 0, dialogRequest: 0, messageRevision: 0,
    liveTimer: null, liveGeneration: 0, liveRequest: 0, liveRequestSeq: 0, connected: false,
    voice: { recorder: null, stream: null, chunks: [], blob: null, url: "", recording: false, timer: null, startedAt: 0, cancelled: false },
  };
  const el = (id) => document.getElementById(id);
  const esc = (value) => escapeHtml(String(value ?? ""));
  const fmtTime = (value) => {
    const n = Number(value || 0);
    if (!n) return "";
    const d = new Date(n < 1e12 ? n * 1000 : n);
    return d.toLocaleString("uz-UZ", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  };
  const setText = (id, value) => { const node = el(id); if (node) node.textContent = value; };
  const messageId = (m) => String(m?.msg_id ?? m?.id ?? "");

  function connection(ok, reason = "") {
    S.connected = !!ok;
    const live = S.connected && S.active && S.mode === "telegram";
    const chip = el("accountConnectionChip");
    if (chip) {
      chip.textContent = S.connected ? (live ? "Onlayn · Live" : "Onlayn") : "Ulanmagan";
      chip.title = reason || (live ? "Har 5 soniyada avtomatik yangilanadi" : "");
      chip.classList.toggle("live", live);
    }
    const badge = el("navAccountBadge");
    if (badge) badge.style.display = S.connected ? "inline-flex" : "none";
  }

  function setMode(mode) {
    S.mode = mode === "agent" ? "agent" : "telegram";
    const agent = S.mode === "agent";
    el("accountChatLayout")?.classList.toggle("agent-mode", agent);
    el("btnAccountTelegramMode")?.classList.toggle("active", !agent);
    el("btnAccountAgentMode")?.classList.toggle("active", agent);
    setText("accountChatTitle", agent ? "Agent bilan chat" : (S.currentName || "Suhbatni tanlang"));
    setText("accountChatSubtitle", agent ? "Makhsudov agents jamoasining AI agenti bilan muloqot" : "Agent hisobingiz orqali xabar yozing");
    setText("accountPeerChip", agent ? "AI Agent" : "Telegram");
    const input = el("accountMessageInput");
    if (input) input.placeholder = agent ? "Agentga savol yoki topshiriq yozing..." : "Agent hisobingiz nomidan xabar yozing...";
    const send = el("btnAccountSend");
    if (send) send.textContent = agent ? "Agentga yuboring" : "Yubor";
    const toolbar = el("accountLiveToolbar");
    if (toolbar) toolbar.style.display = agent ? "none" : "";
    if (agent) {
      stopLivePolling();
      if (S.voice.recording) cancelVoiceRecording();
      closeMediaPreview();
      hideConfirm(); closeModal();
      const replyBar = el("accountReplyBar"); if (replyBar) replyBar.hidden = true;
      const attachmentBar = el("accountAttachmentBar"); if (attachmentBar) attachmentBar.hidden = true;
    } else {
      updateContextBars();
      if (S.active) startLivePolling();
    }
    connection(S.connected);
    renderMessages();
  }

  function renderDialogList() {
    const box = el("accountDialogList");
    if (!box) return;
    const query = (el("accountDialogSearch")?.value || "").trim().toLowerCase();
    const rows = S.dialogs.filter((d) => !query || `${d.name || ""} ${d.username || ""}`.toLowerCase().includes(query));
    setText("accountDialogCount", String(S.dialogs.length));
    if (!rows.length) { box.innerHTML = '<div class="account-empty">Suhbat topilmadi.</div>'; return; }
    box.innerHTML = rows.map((d) => {
      const name = d.name || d.username || String(d.id);
      const last = d.last || (d.unread ? `${d.unread} ta o'qilmagan` : "");
      const initial = esc(String(name).trim().charAt(0).toUpperCase() || "?");
      return `<button type="button" class="account-dialog-item${String(d.id) === String(S.currentPeer) ? " active" : ""}" data-peer="${esc(d.id)}" data-name="${esc(name)}">
        <span class="account-dialog-avatar">${initial}</span>
        <span class="account-dialog-meta"><span class="account-dialog-name">${esc(name)}${d.username ? ` @${esc(d.username)}` : ""}</span><span class="account-dialog-last">${esc(last || fmtTime(d.date))}</span></span>
        ${d.unread ? `<span class="account-dialog-unread">${esc(d.unread)}</span>` : ""}
      </button>`;
    }).join("");
  }

  function messageHtml(m, agent = false) {
    const out = agent ? m.role === "user" : !!m.out;
    const from = agent ? (out ? "Siz" : (m.name || "AI Agent")) : (out ? "Agent hisobi" : (m.from_name || "Telegram"));
    const text = m.text || "";
    const meta = `<span class="account-message-meta">${esc(from)}</span>`;
    const time = `<span class="account-message-time">${esc(fmtTime(m.date))}</span>`;
    if (agent) return `<div class="account-message ${out ? "out" : "in"}">${meta}<span class="account-message-text">${esc(text)}</span>${time}</div>`;
    const id = messageId(m);
    const protectedMessage = m.protected === true || m.view_once === true || Number(m.ttl || 0) > 0 || Number(m.ttl_period || 0) > 0 || Number(m.media_ttl || 0) > 0 || m.noforwards === true;
    const hasMedia = !!(m.has_media || m.media_kind);
    const actions = [];
    if (id) {
      actions.push(["reply", "↩ Reply"]);
      if (hasMedia && !protectedMessage) actions.push(["preview", "👁 Ko'rish"], ["download", "⬇ Yuklab olish"]);
      if (!protectedMessage) actions.push(["forward", "↗ Forward"], ["copy", "⧉ Copy"]);
      if (out) actions.push(["edit", "✏ Tahrirla"]);
      actions.push(["reaction", "😊 Reaksiya"], [m.pinned ? "unpin" : "pin", m.pinned ? "📌 Unpin" : "📌 Pin"], ["delete", "🗑 O'chir"]);
    }
    const buttons = actions.map(([action, label]) => `<button type="button" class="account-message-action" data-live-action="${action}" data-msg-id="${esc(id)}">${esc(label)}</button>`).join("");
    const reply = m.reply_to ? `<button type="button" class="account-reply-quote" data-jump-to="${esc(m.reply_to)}"><b>Reply #${esc(m.reply_to)}</b>${esc(m.reply_protected ? "Maxfiy replied xabar" : (m.reply_text || "Xabar matni yo'q"))}</button>` : "";
    const mediaBadge = hasMedia ? `<span class="account-media-badge${protectedMessage ? " protected" : ""}">${protectedMessage ? "🔒 Maxfiy media" : `📎 ${esc(m.media_kind || m.kind || "media")}${m.media_size ? ` · ${Math.max(1, Math.round(Number(m.media_size) / 1024))} KB` : ""}`}</span>` : "";
    const body = text ? `<span class="account-message-text">${esc(text)}${m.kind && !hasMedia ? ` <small>[${esc(m.kind)}]</small>` : ""}</span>` : "";
    return `<div class="account-message ${out ? "out" : "in"}" data-message-id="${esc(id)}">${meta}${reply}${mediaBadge}${body}${id ? `<span class="account-message-actions">${buttons}</span>` : ""}${time}</div>`;
  }

  function renderMessages({ preserveScroll = false } = {}) {
    const box = el("accountMessages");
    if (!box) return;
    const oldHeight = Number(box.scrollHeight) || 0;
    const oldTop = Number(box.scrollTop) || 0;
    const viewport = Number(box.clientHeight) || 0;
    const stickToBottom = !preserveScroll || !oldHeight || oldTop + viewport >= oldHeight - 80;
    if (S.mode === "agent") {
      box.innerHTML = S.agentHistory.length ? S.agentHistory.map((m) => messageHtml(m, true)).join("") : '<div class="account-empty">Agent bilan chatni boshlang.</div>';
      box.scrollTop = box.scrollHeight;
      return;
    }
    if (!S.currentPeer) { box.innerHTML = '<div class="account-empty">Chapdagi suhbatni tanlang.</div>'; return; }
    box.innerHTML = S.messages.length ? S.messages.map((m) => messageHtml(m)).join("") : `<div class="account-empty">${S.messageQuery ? `“${esc(S.messageQuery)}” bo‘yicha natija topilmadi.` : "Bu chatda xabar yo'q."}</div>`;
    box.scrollTop = stickToBottom ? box.scrollHeight : oldTop;
  }

  function clearReply() {
    S.replyTo = 0; S.replyName = ""; S.replyText = ""; S.replyProtected = false;
    const bar = el("accountReplyBar"); if (bar) bar.hidden = true;
    setText("accountReplyText", "");
  }

  function clearAttachment(release = true) {
    const old = S.attachment;
    S.attachment = null;
    const bar = el("accountAttachmentBar"); if (bar) bar.hidden = true;
    setText("accountAttachmentText", "");
    const preview = el("accountAttachmentPreview");
    if (preview) {
      preview.querySelectorAll("audio").forEach((audio) => audio.pause());
      preview.textContent = "";
    }
    if (old?.previewUrl?.startsWith("blob:")) {
      try { URL.revokeObjectURL(old.previewUrl); } catch { /* sudah cleanup */ }
    }
    if (release && old?.file && window.desktopAPI?.accountRelease) {
      try { Promise.resolve(window.desktopAPI.accountRelease(old.file)).catch(() => {}); } catch { /* eskisi cleanup */ }
    }
  }

  function updateContextBars() {
    const replyBar = el("accountReplyBar");
    if (replyBar) replyBar.hidden = !S.replyTo;
    if (S.replyTo) setText("accountReplyText", `Reply: ${S.replyName || S.currentName} #${S.replyTo}${S.replyText ? ` · ${S.replyText.slice(0, 80)}` : ""}`);
    const attachmentBar = el("accountAttachmentBar");
    if (attachmentBar) attachmentBar.hidden = !S.attachment;
    const preview = el("accountAttachmentPreview");
    if (preview) {
      preview.querySelectorAll("audio").forEach((audio) => audio.pause());
      preview.textContent = "";
      if (S.attachment?.previewUrl && S.attachment.kind === "photo") {
        const image = document.createElement("img"); image.src = S.attachment.previewUrl; image.alt = "Tanlangan rasm"; preview.appendChild(image);
      } else if (S.attachment?.previewUrl && ["voice", "audio"].includes(S.attachment.kind)) {
        const audio = document.createElement("audio"); audio.controls = true; audio.src = S.attachment.previewUrl; preview.appendChild(audio);
      }
    }
    if (S.attachment) setText("accountAttachmentText", `📎 ${S.attachment.name} (${Math.max(1, Math.round(S.attachment.size / 1024))} KB)`);
  }

  async function openDialog(peer, name, query = "") {
    if (peer === null || peer === undefined || String(peer).trim() === "") return showToast("Avval suhbatni tanlang.", "warn");
    const id = String(peer);
    const request = ++S.dialogRequest;
    const revision = ++S.messageRevision;
    if (String(S.currentPeer || "") !== id) {
      clearReply();
      clearAttachment(true);
    }
    S.currentPeer = id;
    S.currentName = name || S.dialogs.find((d) => String(d.id) === id)?.name || id;
    S.messageQuery = String(query || "").trim().slice(0, 100);
    const search = el("accountMessageSearch"); if (search) search.value = S.messageQuery;
    if (S.mode !== "telegram") setMode("telegram");
    setText("accountChatTitle", S.currentName);
    setText("accountChatSubtitle", S.messageQuery ? `“${S.messageQuery}” bo‘yicha natija` : "Agent hisobingiz orqali xabar yozing");
    renderDialogList();
    const box = el("accountMessages");
    if (box) box.innerHTML = '<div class="account-empty">Xabarlar yuklanmoqda...</div>';
    const r = await apiCall("/api/account", "POST", { action: "read", peer: id, limit: 60, query: S.messageQuery });
    if (String(S.currentPeer) !== id || request !== S.dialogRequest || revision !== S.messageRevision) return;
    if (!r?.ok) { if (box) box.innerHTML = `<div class="account-empty">${esc(r?.error || "Xabarlar olinmadi")}</div>`; return; }
    S.messages = Array.isArray(r.messages) ? r.messages.slice().reverse() : [];
    renderMessages();
  }

  async function loadDialogs() {
    if (S.loading) return;
    S.loading = true;
    try {
      const r = await apiCall("/api/account", "POST", { action: "dialogs", limit: 50 });
      if (!r?.ok) {
        connection(false, r?.error || "sidecar javob bermayapti");
        const box = el("accountDialogList");
        if (box) box.innerHTML = `<div class="account-empty">${esc(r?.error || "Suhbatlar yuklanmadi")}</div>`;
        return;
      }
      S.dialogs = Array.isArray(r.dialogs) ? r.dialogs : [];
      connection(true);
      renderDialogList();
      if (S.mode === "telegram" && !S.currentPeer && S.dialogs.length) await openDialog(S.dialogs[0].id, S.dialogs[0].name);
      else if (S.mode === "telegram" && S.currentPeer) setText("accountChatTitle", S.currentName);
    } finally { S.loading = false; }
  }

  function stopLivePolling() {
    S.liveGeneration += 1;
    if (S.liveTimer !== null) {
      clearInterval(S.liveTimer);
      S.liveTimer = null;
    }
    // Eski so'rov kelganda yangi sessiya natijasini o'chirmasin.
    S.liveRequest = 0;
  }

  function startLivePolling() {
    if (!S.active || S.mode !== "telegram" || S.liveTimer !== null) return;
    const generation = ++S.liveGeneration;
    S.liveTimer = setInterval(() => pollLive(generation), 5000);
  }

  /** Faqat ko'rinadigan Telegram chatni yangilanadi; input/reply/attachment state saqlanadi. */
  async function pollLive(expectedGeneration = S.liveGeneration) {
    if (!S.active || S.mode !== "telegram" || expectedGeneration !== S.liveGeneration || S.loading || S.liveRequest) return;
    const generation = expectedGeneration;
    const request = ++S.liveRequestSeq;
    S.liveRequest = request;
    const peer = S.currentPeer === null || S.currentPeer === undefined ? "" : String(S.currentPeer);
    const query = S.messageQuery;
    const revision = S.messageRevision;
    try {
      const [dialogsResult, messagesResult] = await Promise.all([
        apiCall("/api/account", "POST", { action: "dialogs", limit: 50 }),
        peer ? apiCall("/api/account", "POST", { action: "read", peer, limit: 60, query }) : Promise.resolve(null),
      ]);
      if (!S.active || generation !== S.liveGeneration) return;
      if (dialogsResult?.ok) {
        S.dialogs = Array.isArray(dialogsResult.dialogs) ? dialogsResult.dialogs : [];
        connection(true);
        renderDialogList();
        const current = S.dialogs.find((d) => String(d.id) === peer);
        if (current?.name && !query) {
          S.currentName = current.name;
          setText("accountChatTitle", current.name);
        }
      } else if (!messagesResult?.ok) {
        connection(false, dialogsResult?.error || messagesResult?.error || "Live yangilanish xatosi");
      }
      if (peer && messagesResult?.ok && String(S.currentPeer) === peer && S.messageQuery === query && revision === S.messageRevision) {
        S.messages = Array.isArray(messagesResult.messages) ? messagesResult.messages.slice().reverse() : [];
        renderMessages({ preserveScroll: true });
      }
    } catch (e) {
      if (S.active && generation === S.liveGeneration) connection(false, e.message || "Live ulanish xatosi");
    } finally {
      if (S.liveRequest === request) S.liveRequest = 0;
    }
  }

  async function refreshAccount() {
    await loadDialogs();
    await pollLive();
  }

  function hideConfirm() { const box = el("accountSendConfirm"); if (box) box.hidden = true; S.pending = null; }

  function setPending(pending, label) {
    S.pending = pending;
    setText("accountConfirmText", label);
    const box = el("accountSendConfirm"); if (box) box.hidden = false;
  }

  function scheduleValue() {
    const raw = el("accountScheduleInput")?.value || "";
    if (!raw) return 0;
    const value = new Date(raw).getTime();
    if (!Number.isFinite(value) || value <= Date.now()) throw new Error("Keyingi vaqt hozirgi vaqtdan keyinga bo'lishi kerak.");
    return value;
  }

  function fileKind(file) {
    if (file?.kind) return file.kind;
    const ext = String(file.name || "").toLowerCase().split(".").pop();
    if (["jpg", "jpeg", "png", "webp"].includes(ext)) return "photo";
    if (["mp4", "mov", "mkv"].includes(ext)) return "video";
    if (["ogg", "opus"].includes(ext)) return "voice";
    if (["webm"].includes(ext)) return file?.mime?.startsWith("video/") ? "video" : "voice";
    if (["mp3", "wav", "m4a"].includes(ext)) return "audio";
    return "document";
  }

  function requestSend() {
    if (S.mode === "agent") return sendAgent();
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    const input = el("accountMessageInput");
    const text = input?.value.trim() || "";
    if (!text && !S.attachment) return showToast("Xabar matnini kiriting yoki fayl tanlang.", "warn");
    let scheduleAt = 0;
    try { scheduleAt = scheduleValue(); } catch (e) { return showToast(e.message, "warn"); }
    const advanced = !!S.attachment || !!scheduleAt;
    const payload = {
      action: S.replyTo ? "reply" : "send", peer: S.currentPeer, text,
      replyTo: S.replyTo || 0, scheduleAt,
    };
    if (S.attachment) { payload.file = S.attachment.file; payload.kind = fileKind(S.attachment); }
    if (advanced) {
      setPending({ live: true, peer: S.currentPeer, name: S.currentName, payload }, `${S.currentName}: ${text || S.attachment.name}${scheduleAt ? " (keyinchalik)" : ""}`);
      return;
    }
    setPending({ live: false, peer: S.currentPeer, name: S.currentName, text, replyTo: S.replyTo || 0 }, `${S.currentName}: ${text}`);
  }

  async function confirmSend() {
    const p = S.pending;
    if (!p) return;
    const button = el("btnAccountConfirmSend");
    if (button) button.disabled = true;
    try {
      const r = p.live
        ? await apiCall("/api/live", "POST", { ...p.payload, source: "desktop", confirm: true })
        : await apiCall("/api/account", "POST", { action: "send", peer: p.peer, text: p.text, replyTo: p.replyTo || 0, source: "desktop", confirm: true });
      if (!r?.ok) return showToast(`Bajarilmadi: ${r?.error || "noma'lum xato"}`, "error");
      const attachment = p.payload?.file;
      if (attachment && window.desktopAPI?.accountRelease) {
        try { await window.desktopAPI.accountRelease(attachment); } catch { /* sidecar faylini keyinchalik cleanup qiladi */ }
      }
      if (p.story) clearStoryAttachment(false);
      showToast(`✅ ${p.name}: Telegram Live amali bajarildi.`, "success");
      const input = el("accountMessageInput"); if (input) input.value = "";
      const schedule = el("accountScheduleInput"); if (schedule) schedule.value = "";
      clearReply(); clearAttachment(false); resetVoice(false); hideConfirm();
      setText("accountLiveStatus", "Har bir amal ✅ tasdig‘idan sonra");
      if (S.currentPeer) await openDialog(S.currentPeer, S.currentName);
    } finally { if (button) button.disabled = false; }
  }

  async function sendAgent() {
    const input = el("accountMessageInput");
    const text = input?.value.trim();
    if (!text) return showToast("Agentga xabar yozing.", "warn");
    S.agentHistory.push({ role: "user", text });
    if (input) input.value = "";
    renderMessages();
    const history = S.agentHistory.slice(0, -1).slice(-20).map((m) => ({ role: m.role, text: m.text }));
    const r = await apiCall("/api/chat-message", "POST", { message: text, target: "kibriddin", history });
    if (!r?.ok) {
      S.agentHistory.push({ role: "model", text: `Xato: ${r?.error || "agent javob bermayapti"}` });
      renderMessages();
      return showToast(`Agent javob bermadi: ${r?.error || "noma'lum xato"}`, "error");
    }
    S.agentHistory.push({ role: "model", text: r.reply || "Javob olindi.", name: r.agentName || "AI Agent", date: Math.floor(Date.now() / 1000) });
    renderMessages();
  }

  function openNewChat() {
    const input = el("accountNewPeer");
    const peer = input?.value.trim();
    if (!peer) return showToast("@username yoki Telegram ID kiriting.", "warn");
    if (!/^@[A-Za-z0-9_]{3,32}$|^-?\d{5,15}$/.test(peer)) return showToast("To'g'ri format: @username yoki raqamli ID.", "warn");
    if (input) input.value = "";
    openDialog(peer, peer);
  }

  function closeModal() {
    const modal = el("accountLiveModal"); if (modal) modal.hidden = true;
    S.modalApply = null;
  }

  function openModal(title, fields, apply) {
    setText("accountLiveModalTitle", title);
    const box = el("accountLiveFields"); if (box) box.innerHTML = fields;
    S.modalApply = apply;
    const modal = el("accountLiveModal"); if (modal) modal.hidden = false;
  }

  function modalValue(id) { return el(id)?.value ?? ""; }
  function requirePeer(value) {
    const peer = String(value || "").trim();
    if (!/^@[A-Za-z0-9_]{3,32}$|^-?\d{5,15}$/.test(peer)) throw new Error("To'g'ri format: @username yoki raqamli ID.");
    return peer;
  }

  function queueLive(action, payload, label) {
    closeModal();
    setPending({ live: true, story: String(action).startsWith("story_"), peer: payload.peer, name: label || payload.peer, payload: { action, ...payload } }, label || `${action}: ${payload.peer}`);
  }

  function openMessageAction(action, id) {
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    const m = S.messages.find((row) => messageId(row) === String(id));
    if (!m) return showToast("Xabar topilmadi; chatni yangilang.", "warn");
    const msgId = messageId(m);
    if (action === "reply") {
      S.replyTo = Number(msgId) || msgId; S.replyName = m.from_name || S.currentName;
      S.replyText = m.text || ""; S.replyProtected = m.protected === true;
      updateContextBars(); el("accountMessageInput")?.focus(); return;
    }
    if (action === "preview") return openMediaPreview(m);
    if (action === "download") return downloadMedia(m);
    if (action === "forward" || action === "copy") {
      if (m.protected === true || m.view_once === true || Number(m.ttl || 0) > 0 || Number(m.ttl_period || 0) > 0 || Number(m.media_ttl || 0) > 0 || m.noforwards === true) return showToast("Bu maxfiy kontent forward/copy qilinmaydi.", "warn");
      openModal(action === "forward" ? "Xabarni forward qilish" : "Xabarni nusxalash", `
        <label>Kimga? <input id="accountLivePeer" placeholder="@username yoki Telegram ID" autocomplete="off"></label>
        <p class="account-modal-note">${action === "copy" ? "Forward sarlavhasi bo'lmagan nusxa yuboriladi; maxfiylik cheklovi saqlanadi." : "Telegram forward sarlavhasi saqlanadi."}</p>`,
      () => {
        const peer = requirePeer(modalValue("accountLivePeer"));
        queueLive(action, { peer, fromPeer: S.currentPeer, msgId }, `${action === "forward" ? "Forward" : "Copy"}: ${peer}`);
      });
      return;
    }
    if (action === "edit") {
      openModal("Xabarni tahrirlash", `<label>Yangilangan matn <textarea id="accountLiveText">${esc(m.text || "")}</textarea></label>`, () => {
        const text = modalValue("accountLiveText").trim();
        if (!text) throw new Error("Matn bo'sh qoldirilmasligi kerak.");
        queueLive("edit", { peer: S.currentPeer, msgId, text }, `Tahrirlash: #${msgId}`);
      });
      return;
    }
    if (action === "delete") {
      openModal("Xabarni o'chirish", `
        <label class="account-check"><input type="checkbox" id="accountLiveRevoke"> Hamma uchun o'chirish (revoke)</label>
        <p class="account-modal-note">Private/basic group'da default lokal o'chiradi. Kanal/megagroup'da Hamma uchun (revoke) explicitly tanlash shart; revoke faqat o'z xabaringizda ishlaydi.</p>`,
      () => {
        const revoke = !!el("accountLiveRevoke")?.checked;
        queueLive("delete", { peer: S.currentPeer, msgId, revoke }, `O'chirish: #${msgId} · ${revoke ? "hamma uchun" : "lokal"}`);
      });
      return;
    }
    if (action === "reaction") {
      openModal("Reaksiya qo'shish", `<label>Emoji <input id="accountLiveReaction" value="👍" maxlength="64"></label><p class="account-modal-note">Bo'sh qoldirsangiz reaksiyani olib tashlaysiz.</p>`, () => {
        queueLive("reaction", { peer: S.currentPeer, msgId, reaction: modalValue("accountLiveReaction") }, `Reaksiya: #${msgId}`);
      });
      return;
    }
    if (action === "pin" || action === "unpin") {
      queueLive(action, { peer: S.currentPeer, msgId, notify: false }, `${action === "pin" ? "Pin" : "Unpin"}: #${msgId}`);
    }
  }

  async function attachFile() {
    if (!window.desktopAPI?.accountAttach) return showToast("Fayl tanlash API mavjud emas.", "error");
    let r;
    try { r = await window.desktopAPI.accountAttach(); }
    catch (e) { return showToast(e.message || "Fayl tanlanmadi", "error"); }
    if (r?.canceled) return;
    if (!r?.ok) return showToast(r?.error || "Fayl tanlanmadi", "error");
    const kind = fileKind({ name: r.name, mime: r.mime });
    let previewUrl = "";
    if (["photo", "voice", "audio", "video"].includes(kind) && window.desktopAPI?.accountRead) {
      try {
        const preview = await window.desktopAPI.accountRead(r.file);
        if (preview?.ok && /^(data:image\/|data:audio\/|data:video\/)/.test(preview.dataUrl || "")) previewUrl = preview.dataUrl;
      } catch { /* preview ixtiyoriy; fayl hali relay'da */ }
    }
    clearAttachment(true);
    S.attachment = { file: r.file, name: r.name, size: Number(r.size) || 0, kind, mime: r.mime || "", previewUrl };
    updateContextBars();
    setText("accountLiveStatus", "Fayl relay'da — yuborishdan oldin ✅ bossangiz");
    return S.attachment;
  }

  async function openMediaStudio() {
    const current = S.attachment || await attachFile();
    if (!current) return;
    if (current.kind && current.kind !== "photo") return showToast("Media Studio faqat rasm fayllari uchun.", "warn");
    if (!window.MediaStudio?.open) return showToast("Media Studio moduli yuklanmadi.", "error");
    window.MediaStudio.open({
      attachment: current,
      onSave: (staged) => {
        clearAttachment(true);
        S.attachment = staged;
        updateContextBars();
        setText("accountLiveStatus", "Media Studio natijasi relay'da — yuborish uchun ✅ bossangiz");
      },
    });
  }

  function clearStoryAttachment(release = true) {
    const old = S.storyAttachment; S.storyAttachment = null;
    setText("accountStoryAttachmentText", "");
    if (release && old?.file && window.desktopAPI?.accountRelease) {
      try { Promise.resolve(window.desktopAPI.accountRelease(old.file)).catch(() => {}); } catch { /* cleanup */ }
    }
  }

  async function attachStoryFile() {
    if (!window.desktopAPI?.accountAttach) return showToast("Fayl tanlash API mavjud emas.", "error");
    let r;
    try { r = await window.desktopAPI.accountAttach(); }
    catch (e) { return showToast(e.message || "Fayl tanlanmadi", "error"); }
    if (r?.canceled) return null;
    if (!r?.ok) return showToast(r?.error || "Fayl tanlanmadi", "error");
    clearStoryAttachment(true);
    S.storyAttachment = { file: r.file, name: r.name, size: Number(r.size) || 0 };
    setText("accountStoryAttachmentText", `📎 ${r.name}`);
    return S.storyAttachment;
  }

  function storyRowsHtml(rows) {
    if (!rows.length) return '<div class="account-empty">Hozircha story yo\'q.</div>';
    return rows.map((story) => {
      const id = String(story.id || "");
      const actions = [["views", "👁 Ko'rishlar"], ["edit", "✏ Tahrirla"], ["delete", "🗑 O'chir"], ["repost", "↗ Repost"], ["reaction", "😊 Reaksiya"]];
      return `<div class="account-context-bar"><span><b>#${esc(id)}</b> ${esc(story.caption || story.media_kind || "Story")} · ${esc(fmtTime(story.date))} · ${esc(story.views_count || 0)} ko'rish</span><span class="account-message-actions">${actions.map(([action, label]) => `<button type="button" class="account-message-action" data-story-action="${action}" data-story-id="${esc(id)}">${esc(label)}</button>`).join("")}</span></div>`;
    }).join("");
  }

  async function openStories() {
    const r = await apiCall("/api/live", "POST", { action: "stories", peer: "me", source: "desktop", confirm: false });
    if (!r?.ok) return showToast(r?.error || "Stories yuklanmadi", "error");
    S.storyRows = Array.isArray(r.stories) ? r.stories : [];
    const attachment = S.storyAttachment ? `📎 ${esc(S.storyAttachment.name)}` : "Fayl tanlanmagan";
    openModal("Mening istoriyalarim", `
      <div id="accountStoryList">${storyRowsHtml(S.storyRows)}</div>
      <label>Story izohi <input id="accountStoryCaption" maxlength="2048" placeholder="Istoriya izohi"></label>
      <label>Kimlarga ko'rinsin? <input id="accountStoryPrivacy" value="contacts" placeholder="contacts / all / close_friends"></label>
      <button type="button" class="btn small" id="btnAccountStoryAttach">📎 Story uchun fayl tanlash</button>
      <span id="accountStoryAttachmentText" class="account-modal-note">${attachment}</span>
      <p class="account-modal-note">Yaratish uchun fayl tanlab, ✅ Tasdiq bossangiz. Default privacy: contacts.</p>`,
    () => {
      if (!S.storyAttachment) throw new Error("Avval story uchun rasm/video fayl tanlang.");
      const caption = modalValue("accountStoryCaption").trim();
      const privacy = modalValue("accountStoryPrivacy").trim() || "contacts";
      queueLive("story_send", { peer: "me", file: S.storyAttachment.file, caption, privacy }, `Story: ${caption || S.storyAttachment.name}`);
    });
    el("btnAccountStoryAttach")?.addEventListener("click", attachStoryFile);
  }

  async function openStoryAction(action, id) {
    const story = S.storyRows.find((row) => String(row.id) === String(id));
    if (action === "views") {
      const r = await apiCall("/api/live", "POST", { action: "story_views", storyId: id, source: "desktop", confirm: false });
      if (!r?.ok) return showToast(r?.error || "Ko'rishlar yuklanmadi", "error");
      const box = el("accountStoryList");
      if (box) box.innerHTML = `<div class="account-context-bar"><b>#${esc(id)} ko'rishlari: ${esc(r.count || 0)}</b></div>` + (r.views || []).map((v) => `<div class="account-context-bar"><span>User #${esc(v.user_id)} · ${esc(fmtTime(v.date))} ${esc(v.reaction || "")}</span></div>`).join("");
      return;
    }
    if (action === "edit") {
      openModal(`Story #${id} tahrirlash`, `
        <label>Yangilangan izoh <input id="accountStoryEditCaption" maxlength="2048" value="${esc(story?.caption || "")}"></label>
        <label>Privacy <input id="accountStoryEditPrivacy" value="${esc(story?.privacy || "contacts")}"></label>`,
      () => queueLive("story_edit", { peer: "me", storyId: id, caption: modalValue("accountStoryEditCaption").trim(), privacy: modalValue("accountStoryEditPrivacy").trim() || "contacts" }, `Story tahrir: #${id}`));
      return;
    }
    if (action === "delete") return queueLive("story_delete", { peer: "me", storyId: id }, `Story o'chirish: #${id}`);
    if (action === "repost") {
      openModal(`Story #${id} repost`, `
        <label>Manba akun @username yoki ID <input id="accountStoryRepostPeer" placeholder="@username yoki ID"></label>
        <label>Izoh <input id="accountStoryRepostCaption" maxlength="2048"></label>
        <label>Privacy <input id="accountStoryRepostPrivacy" value="contacts"></label>`,
      () => {
        const fromPeer = requirePeer(modalValue("accountStoryRepostPeer"));
        queueLive("story_repost", { peer: "me", fromPeer, storyId: id, caption: modalValue("accountStoryRepostCaption").trim(), privacy: modalValue("accountStoryRepostPrivacy").trim() || "contacts" }, `Repost: #${id}`);
      });
      return;
    }
    if (action === "reaction") {
      openModal(`Story #${id} reaksiyasi`, `<label>Emoji <input id="accountStoryReaction" value="👍" maxlength="64"></label>`,
      () => queueLive("story_reaction", { peer: "me", storyId: id, reaction: modalValue("accountStoryReaction") }, `Story reaksiyasi: #${id}`));
    }
  }

  function openPoll() {
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    openModal("So'rovnoma yaratish", `
      <label>Savol <input id="accountLiveQuestion" maxlength="300" placeholder="Savolni yozing"></label>
      <label>Variantlar (har biriga yangi satr) <textarea id="accountLiveOptions" placeholder="Ha\nYo'q"></textarea></label>
      <label class="account-check"><input type="checkbox" id="accountLiveMultiple"> Bir nechta variantni tanlash mumkin</label>`,
    () => {
      const question = modalValue("accountLiveQuestion").trim();
      const options = modalValue("accountLiveOptions").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      if (!question || options.length < 2) throw new Error("Savol va kamida 2 ta variant kiriting.");
      queueLive("poll", { peer: S.currentPeer, question, options, multiple_choice: !!el("accountLiveMultiple")?.checked }, `So'rovnoma: ${question}`);
    });
  }

  function openContact() {
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    openModal("Kontakt yuborish", `
      <label>Telefon raqami <input id="accountLivePhone" placeholder="+998901234567"></label>
      <label>Ism <input id="accountLiveFirstName" maxlength="64"></label>
      <label>Familiya <input id="accountLiveLastName" maxlength="64"></label>`,
    () => {
      const phone = modalValue("accountLivePhone").trim(); const firstName = modalValue("accountLiveFirstName").trim();
      if (!phone || !firstName) throw new Error("Telefon raqami va ism kerak.");
      queueLive("contact", { peer: S.currentPeer, phone, firstName, lastName: modalValue("accountLiveLastName").trim() }, `Kontakt: ${firstName}`);
    });
  }

  function openLocation() {
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    openModal("Joylashuv yuborish", `
      <label>Kenglik (lat) <input id="accountLiveLat" inputmode="decimal" placeholder="41.311081"></label>
      <label>Uzunlik (lon) <input id="accountLiveLon" inputmode="decimal" placeholder="69.279826"></label>`,
    () => {
      const lat = Number(modalValue("accountLiveLat")); const lon = Number(modalValue("accountLiveLon"));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("Koordinatalarni son ko'rinishida kiriting.");
      queueLive("location", { peer: S.currentPeer, lat, lon }, `Joylashuv: ${lat}, ${lon}`);
    });
  }

  function blobDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Audio o'qib bo'lmadi"));
      reader.readAsDataURL(blob);
    });
  }

  function resetVoice(release = true) {
    const voice = S.voice;
    if (voice.timer) clearInterval(voice.timer);
    if (voice.recorder && voice.recorder.state === "recording") {
      voice.cancelled = true;
      try { voice.recorder.stop(); } catch { /* already stopped */ }
    }
    voice.stream?.getTracks().forEach((track) => track.stop());
    if (release && voice.url) { try { URL.revokeObjectURL(voice.url); } catch { /* already revoked */ } }
    S.voice = { recorder: null, stream: null, chunks: [], blob: null, url: "", recording: false, timer: null, startedAt: 0, cancelled: false };
    const bar = el("accountVoiceBar"); if (bar) bar.hidden = true;
    setText("accountVoiceStatus", "");
  }

  function stopVoiceRecording() {
    if (!S.voice.recording) return;
    S.voice.recording = false;
    if (S.voice.timer) clearInterval(S.voice.timer);
    setText("accountVoiceStatus", "Ovoz tayyorlanmoqda...");
    try { S.voice.recorder?.stop(); } catch (e) { showToast(e.message || "Ovoz to’xtatilmadi", "error"); }
  }

  function cancelVoiceRecording() {
    S.voice.cancelled = true;
    resetVoice(true);
    showToast("Ovoz yozish bekor qilindi.", "info");
  }

  async function stageRecordedVoice(voice, blob) {
    if (!window.desktopAPI?.accountStageAudio) throw new Error("Audio staging API mavjud emas");
    const dataUrl = await blobDataUrl(blob);
    if (S.voice !== voice) return;
    const staged = await window.desktopAPI.accountStageAudio(dataUrl);
    if (!staged?.ok) throw new Error(staged?.error || "Ovoz relay’ga saqlanmadi");
    if (S.voice !== voice) { await window.desktopAPI.accountRelease?.(staged.file); return; }
    clearAttachment(true);
    S.attachment = {
      file: staged.file, name: staged.name || `voice-${Date.now()}.webm`, size: Number(staged.size) || blob.size,
      kind: "voice", mime: staged.mime || blob.type || "audio/webm", previewUrl: voice.url,
    };
    updateContextBars();
    setText("accountLiveStatus", "Ovoz relay’da — yuborishdan oldin ✅ bossangiz");
    setText("accountVoiceStatus", "Ovoz tayyor. Transkript tayyorlanmoqda...");
    try {
      const stt = await apiCall("/api/stt", "POST", { audioBase64: dataUrl.split(",")[1] || "", mime: blob.type || "audio/webm" });
      if (S.voice !== voice) return;
      if (stt?.ok && stt.text) {
        const input = el("accountMessageInput");
        if (input && !input.value.trim()) input.value = stt.text;
        setText("accountLiveStatus", "Ovoz va transkript tayyor — ✅ confirmation’dan keyin yuboriladi");
      } else {
        setText("accountLiveStatus", "Ovoz tayyor. STT mavjud emas; voice'ni ✅ bilan yuborishingiz mumkin");
      }
    } catch {
      setText("accountLiveStatus", "Ovoz tayyor. Transkript mavjud emas; voice'ni ✅ bilan yuborishingiz mumkin");
    }
  }

  async function toggleVoiceRecording() {
    if (S.voice.recording) return stopVoiceRecording();
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return showToast("Bu ilova mikrofon recording’ni qo’llab-quvvatlamaydi.", "error");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const supported = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((type) => MediaRecorder.isTypeSupported?.(type));
      const recorder = supported ? new MediaRecorder(stream, { mimeType: supported }) : new MediaRecorder(stream);
      const voice = { recorder, stream, chunks: [], blob: null, url: "", recording: true, timer: null, startedAt: Date.now(), cancelled: false };
      S.voice = voice;
      recorder.ondataavailable = (event) => { if (event.data?.size) voice.chunks.push(event.data); };
      recorder.onerror = () => { showToast("Mikrofon recording xatosi.", "error"); resetVoice(true); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (voice.timer) clearInterval(voice.timer);
        if (voice.cancelled) return;
        const blob = new Blob(voice.chunks, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) return showToast("Ovoz bo’sh yozildi.", "warn");
        voice.blob = blob; voice.url = URL.createObjectURL(blob); voice.recording = false;
        const bar = el("accountVoiceBar"); if (bar) bar.hidden = true;
        try { await stageRecordedVoice(voice, blob); }
        catch (e) { showToast(e.message || "Ovoz staging xatosi", "error"); setText("accountLiveStatus", "Ovoz saqlanmadi. Qayta yozib ko’ring."); }
      };
      clearAttachment(true);
      recorder.start(1000);
      const bar = el("accountVoiceBar"); if (bar) bar.hidden = false;
      setText("accountVoiceStatus", "Ovoz yozilmoqda... (maks 5 daqiqa)");
      voice.timer = setInterval(() => {
        const seconds = Math.floor((Date.now() - voice.startedAt) / 1000);
        setText("accountVoiceStatus", `Ovoz yozilmoqda... ${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`);
        if (seconds >= 300) stopVoiceRecording();
      }, 1000);
      showToast("Mikrofon yoqildi. Ovozli xabaringizni ayting.", "info");
    } catch (e) {
      stream?.getTracks().forEach((track) => track.stop());
      showToast(`Mikrofon xatosi: ${e.message}`, "error");
    }
  }

  async function fetchAccountMedia(message) {
    const r = await apiCall("/api/account", "POST", { action: "media", peer: S.currentPeer, msgId: messageId(message) });
    if (!r?.ok || !r.dataUrl) throw new Error(r?.error || "Media yuklanmadi");
    return r;
  }

  function closeMediaPreview() {
    S.mediaRequest += 1;
    const modal = el("accountMediaModal"); if (modal) modal.hidden = true;
    const box = el("accountMediaPreview");
    if (box) { box.querySelectorAll("audio,video").forEach((media) => media.pause()); box.textContent = ""; }
    setText("accountMediaMeta", "");
    S.mediaPreview = null;
  }

  function paintMediaPreview(result) {
    const box = el("accountMediaPreview"); if (!box) return;
    box.textContent = "";
    const mime = String(result.mime || "application/octet-stream").toLowerCase();
    if (mime.startsWith("image/")) {
      const image = document.createElement("img"); image.src = result.dataUrl; image.alt = result.name || "Telegram rasm"; box.appendChild(image);
    } else if (mime.startsWith("audio/")) {
      const audio = document.createElement("audio"); audio.controls = true; audio.src = result.dataUrl; box.appendChild(audio);
    } else if (mime.startsWith("video/")) {
      const video = document.createElement("video"); video.controls = true; video.playsInline = true; video.src = result.dataUrl; box.appendChild(video);
    } else {
      const file = document.createElement("div"); file.className = "account-media-file"; file.textContent = `Fayl tayyor: ${result.name || "telegram-media"}`; box.appendChild(file);
    }
    setText("accountMediaMeta", `${result.name || "telegram-media"} · ${mime} · ${Math.max(1, Math.round(Number(result.size || 0) / 1024))} KB`);
  }

  async function openMediaPreview(message) {
    const request = ++S.mediaRequest;
    S.mediaPreview = null;
    const modal = el("accountMediaModal"); if (modal) modal.hidden = false;
    setText("accountMediaTitle", "Telegram media yuklanmoqda...");
    const box = el("accountMediaPreview"); if (box) box.textContent = "Yuklanmoqda...";
    try {
      const result = await fetchAccountMedia(message);
      if (request !== S.mediaRequest) return;
      S.mediaPreview = result;
      setText("accountMediaTitle", result.name || "Telegram media");
      paintMediaPreview(result);
    } catch (e) {
      if (request === S.mediaRequest) { if (box) box.textContent = e.message; setText("accountMediaTitle", "Media ochilmadi"); }
    }
  }

  async function saveCurrentMedia() {
    if (!S.mediaPreview) return showToast("Avval media oching.", "warn");
    if (!window.desktopAPI?.accountSaveMedia) return showToast("Save API mavjud emas.", "error");
    try {
      const result = await window.desktopAPI.accountSaveMedia(S.mediaPreview.dataUrl, S.mediaPreview.name);
      if (result?.canceled) return showToast("Saqlash bekor qilindi.", "info");
      if (!result?.ok) throw new Error(result?.error || "Media saqlanmadi");
      showToast(`✅ Media saqlandi: ${result.name || result.path}`, "success");
    } catch (e) { showToast(e.message || "Media saqlanmadi", "error"); }
  }

  async function downloadMedia(message) {
    if (!window.desktopAPI?.accountSaveMedia) return showToast("Save API mavjud emas.", "error");
    try {
      const result = await fetchAccountMedia(message);
      const saved = await window.desktopAPI.accountSaveMedia(result.dataUrl, result.name);
      if (saved?.canceled) return showToast("Yuklab olish bekor qilindi.", "info");
      if (!saved?.ok) throw new Error(saved?.error || "Media saqlanmadi");
      showToast(`✅ Yuklab olindi: ${saved.name || saved.path}`, "success");
    } catch (e) { showToast(e.message || "Yuklab bo’lmadi", "error"); }
  }

  function jumpToMessage(id) {
    const row = [...(el("accountMessages")?.querySelectorAll("[data-message-id]") || [])].find((node) => node.dataset.messageId === String(id));
    if (!row) return showToast("Bu xabar joriy yuklangan davrda emas. Chatni yangilang.", "info");
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.classList.add("pending");
    setTimeout(() => row.classList.remove("pending"), 900);
  }

  function bind() {
    if (S.ready) return;
    S.ready = true;
    el("btnAccountRefresh")?.addEventListener("click", refreshAccount);
    el("btnAccountNewChat")?.addEventListener("click", openNewChat);
    el("accountNewPeer")?.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); openNewChat(); } });
    el("accountDialogSearch")?.addEventListener("input", renderDialogList);
    el("accountDialogList")?.addEventListener("click", (event) => {
      const item = event.target.closest(".account-dialog-item");
      if (item) openDialog(item.dataset.peer, item.dataset.name);
    });
    el("accountMessages")?.addEventListener("click", (event) => {
      const jump = event.target.closest("[data-jump-to]");
      if (jump) return jumpToMessage(jump.dataset.jumpTo);
      const button = event.target.closest("[data-live-action]");
      if (button) openMessageAction(button.dataset.liveAction, button.dataset.msgId);
    });
    el("btnAccountMessageSearch")?.addEventListener("click", () => openDialog(S.currentPeer, S.currentName, el("accountMessageSearch")?.value || ""));
    el("accountMessageSearch")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); openDialog(S.currentPeer, S.currentName, event.target.value || ""); }
    });
    el("btnAccountMessageSearchClear")?.addEventListener("click", () => openDialog(S.currentPeer, S.currentName, ""));
    el("btnAccountVoice")?.addEventListener("click", toggleVoiceRecording);
    el("btnAccountVoiceStop")?.addEventListener("click", stopVoiceRecording);
    el("btnAccountVoiceCancel")?.addEventListener("click", cancelVoiceRecording);
    el("btnAccountTelegramMode")?.addEventListener("click", () => setMode("telegram"));
    el("btnAccountAgentMode")?.addEventListener("click", () => setMode("agent"));
    el("btnAccountSend")?.addEventListener("click", requestSend);
    el("btnAccountConfirmSend")?.addEventListener("click", confirmSend);
    el("btnAccountCancelSend")?.addEventListener("click", hideConfirm);
    el("accountMessageInput")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); requestSend(); }
    });
    el("btnAccountAttach")?.addEventListener("click", attachFile);
    el("btnAccountMediaStudio")?.addEventListener("click", openMediaStudio);
    el("btnAccountStories")?.addEventListener("click", openStories);
    el("btnAccountPoll")?.addEventListener("click", openPoll);
    el("btnAccountContact")?.addEventListener("click", openContact);
    el("btnAccountLocation")?.addEventListener("click", openLocation);
    el("btnAccountReplyCancel")?.addEventListener("click", clearReply);
    el("btnAccountAttachmentCancel")?.addEventListener("click", () => clearAttachment(true));
    el("btnAccountLiveClose")?.addEventListener("click", closeModal);
    el("btnAccountLiveCancel")?.addEventListener("click", closeModal);
    el("btnAccountLiveApply")?.addEventListener("click", async () => {
      if (!S.modalApply) return;
      try { await S.modalApply(); } catch (e) { showToast(e.message || "Maydonlarni tekshiring", "warn"); }
    });
    el("accountLiveFields")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-story-action]");
      if (button) openStoryAction(button.dataset.storyAction, button.dataset.storyId).catch((e) => showToast(e.message || "Story amali xatosi", "error"));
    });
    el("accountLiveModal")?.addEventListener("click", (event) => { if (event.target === el("accountLiveModal")) closeModal(); });
    el("btnAccountMediaClose")?.addEventListener("click", closeMediaPreview);
    el("btnAccountMediaCancel")?.addEventListener("click", closeMediaPreview);
    el("btnAccountMediaDownload")?.addEventListener("click", saveCurrentMedia);
    el("accountMediaModal")?.addEventListener("click", (event) => { if (event.target === el("accountMediaModal")) closeMediaPreview(); });
  }

  async function activate() {
    bind();
    S.active = true;
    if (!S.agentHistory.length) S.agentHistory.push({ role: "model", text: "Assalomu alaykum! Men Makhsudov agents AI agentiman. Sizga qanday yordam bera olaman?", name: "AI Agent", date: Math.floor(Date.now() / 1000) });
    setMode(S.mode);
    await loadDialogs();
    startLivePolling();
  }
  function deactivate() {
    S.active = false;
    stopLivePolling();
    connection(S.connected);
    if (S.voice.recording) cancelVoiceRecording(); else resetVoice(false);
    closeMediaPreview(); hideConfirm(); closeModal();
  }

  window.AccountChat = { activate, deactivate, loadDialogs, openDialog, setMode, refreshLive: pollLive };
})();

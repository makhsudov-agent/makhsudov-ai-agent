/* Telegram Akkaunt 2.0: Telegram uslubidagi desktop chat.
   Ghost rejim: o'qish xabarni «o'qilgan» qilmaydi. Har bir yuborish/amal faqat ✅ tasdiqdan keyin.
   Maxfiy (TTL / view-once / noforwards) media hech qachon ko'rsatilmaydi, yuklanmaydi va forward qilinmaydi. */
(() => {
  const S = {
    ready: false, active: false, mode: "telegram", dialogs: [], currentPeer: null,
    currentName: "", messages: [], agentHistory: [], pending: null, loading: false,
    replyTo: 0, replyName: "", replyText: "", replyProtected: false,
    attachment: null, storyAttachment: null, storyRows: [], modalApply: null,
    messageQuery: "", mediaPreview: null, mediaRequest: 0, dialogRequest: 0, messageRevision: 0,
    liveTimer: null, liveGeneration: 0, liveRequest: 0, liveRequestSeq: 0, connected: false,
    voice: { recorder: null, stream: null, chunks: [], blob: null, url: "", recording: false, timer: null, startedAt: 0, cancelled: false },
    // 2.0
    tick: 0, folder: "all", foldersHtml: "", dialogsSig: "", messagesSig: "", hasMore: true, loadingOlder: false,
    unreadFromId: "", newCount: 0, infoOpen: false, searchOpen: false, agentBusy: false,
    avatarOff: false, thumbOff: false, thumbConfirmed: false, pinnedIndex: 0, ctxMsgId: "",
    ai: { busy: false, mode: "", text: "", error: "", peer: "" }, drafts: new Map(), lastKeyAt: 0,
  };
  const READ_LIMIT = 60;
  const OLDER_LIMIT = 40;
  const QUICK_REACTIONS = ["👍", "❤", "🔥", "🤣", "😱", "😢", "🙏", "👏"];
  const EMOJIS = "😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😜 🤪 🤗 🤔 🤨 😐 😏 😒 🙄 😬 😌 😔 😴 😷 🤒 🤯 🥳 😎 🤓 😕 😟 😮 😲 😳 🥺 😢 😭 😱 😤 😡 🤬 👍 👎 👌 ✌️ 🤝 🙏 👏 💪 👀 🙌 🤞 👋 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 💯 🔥 ✨ ⭐ 🎉 🎁 ✅ ❌ ⚠️ 📌 📎 📷 🎤 ☕ 🍀 🌙 ☀️ 🚀 💡 📅 ⏰ 💰".split(" ");
  const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
  const WEEKDAYS = ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"];
  const KINDS = {
    "rasm": ["🖼", "Rasm"], "video": ["🎬", "Video"], "ovozli xabar": ["🎤", "Ovozli xabar"], "dumaloq video": ["📹", "Dumaloq video"],
    "gif": ["🎞", "GIF"], "stiker": ["🎭", "Stiker"], "audio": ["🎵", "Audio"], "fayl": ["📄", "Fayl"],
    "joylashuv": ["📍", "Joylashuv"], "kontakt": ["👤", "Kontakt"], "so'rovnoma": ["📊", "So'rovnoma"],
  };
  const VISUAL_KINDS = new Set(["rasm", "video", "gif", "dumaloq video", "stiker"]);
  const DOWNLOADABLE = new Set(["rasm", "video", "gif", "dumaloq video", "stiker", "ovozli xabar", "audio", "fayl"]);
  const FOLDERS = [
    ["all", "Hammasi", (d) => !d.archived],
    ["private", "Shaxsiy", (d) => !d.archived && d.is_user && !d.is_bot],
    ["groups", "Guruhlar", (d) => !d.archived && d.is_group],
    ["channels", "Kanallar", (d) => !d.archived && d.is_channel && !d.is_group],
    ["bots", "Botlar", (d) => !d.archived && d.is_bot],
    ["unread", "O'qilmagan", (d) => !d.archived && (Number(d.unread) > 0 || Number(d.mentions) > 0)],
    ["archive", "Arxiv", (d) => !!d.archived],
  ];

  const el = (id) => document.getElementById(id);
  const esc = (value) => escapeHtml(String(value ?? ""));
  const hasIO = typeof IntersectionObserver === "function";
  const docOk = typeof document !== "undefined" && typeof document.addEventListener === "function";
  const setText = (id, value) => { const node = el(id); if (node) node.textContent = value; };
  const setHidden = (id, hidden) => { const node = el(id); if (node) node.hidden = !!hidden; };
  const messageId = (m) => String(m?.msg_id ?? m?.id ?? "");
  const toMs = (value) => { const n = Number(value || 0); return n ? (n < 1e12 ? n * 1000 : n) : 0; };
  const pad2 = (n) => String(n).padStart(2, "0");
  const hhmm = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const fullDate = (ms) => { const d = new Date(ms); return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${hhmm(ms)}`; };
  const fmtTime = (value) => { const ms = toMs(value); return ms ? fullDate(ms) : ""; };
  const kindInfo = (kind) => KINDS[String(kind || "").toLowerCase()] || ["📎", String(kind || "Media")];
  const formatSize = (bytes) => {
    const n = Number(bytes || 0);
    if (!n) return "";
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  };
  const safeImage = (value) => (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(value || "")) ? String(value) : "");
  const isProtected = (m) => !!m && (m.protected === true || m.view_once === true || Number(m.ttl || 0) > 0 || Number(m.ttl_period || 0) > 0 || Number(m.media_ttl || 0) > 0 || m.noforwards === true);
  const currentDialog = () => S.dialogs.find((d) => String(d.id) === String(S.currentPeer)) || null;

  function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dialogTime(value) {
    const ms = toMs(value);
    if (!ms) return "";
    const today = startOfDay(Date.now());
    const d = new Date(ms);
    if (ms >= today) return hhmm(ms);
    if (ms >= today - 6 * 86400000) return WEEKDAYS[d.getDay()];
    if (d.getFullYear() === new Date().getFullYear()) return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}`;
    return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
  }
  function dayLabel(ms) {
    const today = startOfDay(Date.now());
    if (ms >= today) return "Bugun";
    if (ms >= today - 86400000) return "Kecha";
    const d = new Date(ms);
    const base = `${d.getDate()}-${MONTHS[d.getMonth()]}`;
    return d.getFullYear() === new Date().getFullYear() ? base : `${base}, ${d.getFullYear()}`;
  }
  function hashIndex(value, size = 7) {
    let h = 0;
    for (const ch of String(value || "")) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return h % size;
  }
  function initials(name) {
    const words = String(name || "").replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return Array.from(String(name || "?").trim())[0] || "?";
    return words.slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase();
  }
  function dialogType(d) {
    if (!d) return "Telegram suhbati";
    if (d.is_bot) return "Bot";
    if (d.is_user) return "Shaxsiy chat";
    if (d.is_group) return "Guruh";
    if (d.is_channel) return "Kanal";
    return "Suhbat";
  }

  // ---------- Avatarlar (profil rasmi faqat ko'rinadigan qatorlar uchun, 2 tadan) ----------
  const avatarCache = new Map();
  const avatarQueue = [];
  const avatarPending = new Set();
  let avatarActive = 0;
  let avatarObserver = null;

  function avatarHtml(peer, name, { photo = false, size = "" } = {}) {
    const id = String(peer ?? "");
    const cached = avatarCache.get(id) || "";
    const lazy = photo && !cached && !S.avatarOff && hasIO && /^-?\d+$/.test(id) && !avatarCache.has(id) ? ' data-photo="1"' : "";
    return `<span class="tg-avatar tg-c${hashIndex(id || name)}${size ? ` ${size}` : ""}" data-avatar-peer="${esc(id)}"${lazy} aria-hidden="true"><span class="tg-avatar-ini">${esc(initials(name))}</span>${cached ? `<img src="${cached}" alt="">` : ""}</span>`;
  }

  function paintAvatar(peer, url) {
    if (!/^-?\d+$/.test(peer) || !docOk) return;
    document.querySelectorAll(`[data-avatar-peer="${peer}"]`).forEach((node) => {
      if (node.querySelector("img")) return;
      const img = document.createElement("img"); img.src = url; img.alt = ""; node.appendChild(img);
      node.removeAttribute("data-photo");
    });
  }

  function wantAvatar(peer) {
    const id = String(peer || "");
    if (S.avatarOff || !hasIO || !/^-?\d+$/.test(id) || avatarCache.has(id) || avatarPending.has(id)) return;
    avatarPending.add(id); avatarQueue.push(id); pumpAvatars();
  }

  function pumpAvatars() {
    while (avatarActive < 2 && avatarQueue.length) {
      const peer = avatarQueue.shift();
      avatarActive += 1;
      apiCall("/api/account", "POST", { action: "avatar", peer }).then((r) => {
        if (!r?.ok) {
          avatarCache.set(peer, "");
          if (/qo'llanmaydi|404|not found|not_implemented/i.test(String(r?.error || ""))) { S.avatarOff = true; avatarQueue.length = 0; }
          return;
        }
        const url = safeImage(r.dataUrl);
        avatarCache.set(peer, url);
        if (avatarCache.size > 400) avatarCache.delete(avatarCache.keys().next().value);
        if (url) paintAvatar(peer, url);
      }).catch(() => avatarCache.set(peer, "")).finally(() => {
        avatarActive -= 1; avatarPending.delete(peer); pumpAvatars();
      });
    }
  }

  function observeAvatars(root) {
    if (!hasIO || !root?.querySelectorAll || S.avatarOff) return;
    if (!avatarObserver) {
      avatarObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          avatarObserver.unobserve(entry.target);
          wantAvatar(entry.target.dataset.avatarPeer);
        });
      }, { rootMargin: "120px" });
    }
    avatarObserver.disconnect(); // ro'yxat qayta chizildi: eski tugunlar kuzatilmaydi
    root.querySelectorAll('[data-photo="1"]').forEach((node) => avatarObserver.observe(node));
  }

  // ---------- Chat ichidagi kichik rasmlar (thumbnail) ----------
  const thumbCache = new Map();
  const thumbQueue = [];
  const thumbPending = new Set();
  let thumbActive = 0;
  let thumbObserver = null;

  function thumbAllowed(m) {
    const kind = String(m?.media_kind || "").toLowerCase();
    if (!m?.has_media || isProtected(m) || S.thumbOff) return false;
    // Video/GIF uchun faqat sidecar «thumb-» javobini tasdiqlagandan keyin (eski sidecar to'liq faylni yubormasin).
    return kind === "rasm" || (S.thumbConfirmed && VISUAL_KINDS.has(kind));
  }

  function paintThumb(key, url) {
    const [peer, id] = key.split(":");
    if (String(S.currentPeer) !== peer || !docOk) return;
    const box = el("accountMessages");
    box?.querySelectorAll?.(`[data-thumb-id="${id}"]`).forEach((node) => {
      if (node.querySelector("img")) return;
      const img = document.createElement("img"); img.src = url; img.alt = ""; img.className = "tg-thumb";
      node.prepend(img); node.classList.add("has-thumb");
    });
  }

  function wantThumb(id) {
    const peer = String(S.currentPeer || "");
    const key = `${peer}:${id}`;
    if (!peer || !/^\d+$/.test(String(id)) || thumbCache.has(key) || thumbPending.has(key) || S.thumbOff) return;
    thumbPending.add(key); thumbQueue.push(key); pumpThumbs();
  }

  function pumpThumbs() {
    while (thumbActive < 2 && thumbQueue.length) {
      const key = thumbQueue.shift();
      const [peer, msgId] = key.split(":");
      if (peer !== String(S.currentPeer)) { thumbPending.delete(key); continue; }
      thumbActive += 1;
      apiCall("/api/account", "POST", { action: "media", peer, msgId, thumb: true }).then((r) => {
        const url = r?.ok ? safeImage(r.dataUrl) : "";
        if (r?.ok && !String(r.name || "").startsWith("thumb-")) { S.thumbOff = true; thumbCache.set(key, ""); return; } // eski sidecar
        if (r?.ok && !S.thumbConfirmed) {
          S.thumbConfirmed = true;
          const box = el("accountMessages");
          if (box && thumbObserver) observeThumbs(box); // endi video/GIF kichik rasmlari ham
        }
        thumbCache.set(key, url);
        if (thumbCache.size > 240) thumbCache.delete(thumbCache.keys().next().value);
        if (url) paintThumb(key, url);
      }).catch(() => thumbCache.set(key, "")).finally(() => {
        thumbActive -= 1; thumbPending.delete(key); pumpThumbs();
      });
    }
  }

  function observeThumbs(root) {
    if (!hasIO || !root?.querySelectorAll) return;
    if (!thumbObserver) {
      thumbObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          thumbObserver.unobserve(entry.target);
          const id = entry.target.dataset.thumbId;
          const m = S.messages.find((row) => messageId(row) === id);
          if (m && thumbAllowed(m)) wantThumb(id);
        });
      }, { root, rootMargin: "300px" });
    }
    thumbObserver.disconnect(); // eski (o'chirilgan) tugunlarni ushlab qolmasin
    root.querySelectorAll("[data-thumb-id]").forEach((node) => {
      if (!node.querySelector("img")) thumbObserver.observe(node);
    });
  }

  // ---------- Ulanish holati ----------
  function unreadTotal() {
    return S.dialogs.reduce((sum, d) => sum + (!d.muted && !d.archived && Number(d.unread) > 0 ? 1 : 0), 0);
  }

  function connection(ok, reason = "") {
    S.connected = !!ok;
    const live = S.connected && S.active && S.mode === "telegram";
    const chip = el("accountConnectionChip");
    if (chip) {
      chip.textContent = S.connected ? (live ? "Onlayn · Live" : "Onlayn") : "Ulanmagan";
      chip.title = reason || (live ? "Har 5 soniyada avtomatik yangilanadi (ghost rejim)" : "");
      chip.classList.toggle("live", live);
      chip.classList.toggle("off", !S.connected);
    }
    const badge = el("navAccountBadge");
    if (badge) {
      const unread = unreadTotal();
      badge.style.display = S.connected ? "inline-flex" : "none";
      badge.textContent = unread ? (unread > 99 ? "99+" : String(unread)) : "Live";
      badge.title = unread ? `${unread} ta suhbatda o'qilmagan xabar` : "Telegram hisob ulangan";
    }
  }

  // ---------- Rejim (Telegram / AI Agent) ----------
  function setMode(mode) {
    S.mode = mode === "agent" ? "agent" : "telegram";
    const agent = S.mode === "agent";
    el("accountChatLayout")?.classList.toggle("agent-mode", agent);
    el("btnAccountTelegramMode")?.classList.toggle("active", !agent);
    el("btnAccountAgentMode")?.classList.toggle("active", agent);
    const input = el("accountMessageInput");
    if (input) input.placeholder = agent ? "AI agentga savol yoki topshiriq yozing..." : "Xabar yozing...";
    const send = el("btnAccountSend");
    if (send) send.title = agent ? "Agentga yuborish (Enter)" : "Yuborish (Enter) · ✅ tasdiq so'raladi";
    closePopovers();
    if (agent) {
      stopLivePolling();
      if (S.voice.recording) cancelVoiceRecording();
      closeMediaPreview();
      hideConfirm(); closeModal();
      setHidden("accountReplyBar", true);
      setHidden("accountAttachmentBar", true);
      setHidden("accountPinnedBar", true);
      setHidden("btnAccountScrollDown", true);
      setHidden("accountAiCard", true);
    } else {
      updateContextBars();
      if (S.active) startLivePolling();
    }
    renderHeader();
    connection(S.connected);
    S.messagesSig = "";
    renderMessages();
  }

  // ---------- Suhbatlar ro'yxati ----------
  function folderRows(key) {
    const folder = FOLDERS.find(([k]) => k === key) || FOLDERS[0];
    return S.dialogs.filter(folder[2]);
  }

  function renderFolders() {
    const box = el("accountFolders");
    if (!box) return;
    const html = FOLDERS.map(([key, label, test]) => {
      const rows = S.dialogs.filter(test);
      if (key !== "all" && key !== S.folder && !rows.length) return "";
      const count = rows.reduce((sum, d) => sum + (!d.muted && (Number(d.unread) > 0 || Number(d.mentions) > 0) ? 1 : 0), 0);
      return `<button type="button" class="tg-folder${S.folder === key ? " active" : ""}" data-folder="${key}" role="tab" aria-selected="${S.folder === key}">${esc(label)}${count ? `<span class="tg-folder-count">${count > 99 ? "99+" : count}</span>` : ""}</button>`;
    }).join("");
    if (S.foldersHtml !== html) { box.innerHTML = html; S.foldersHtml = html; }
  }

  function dialogPreview(d) {
    const draft = String(S.currentPeer) !== String(d.id) ? S.drafts.get(String(d.id)) : "";
    if (draft) return `<span class="tg-draft">Qoralama:</span> ${esc(draft.replace(/\s+/g, " ").slice(0, 80))}`;
    const [icon, label] = d.last_kind ? kindInfo(d.last_kind) : ["", ""];
    const text = String(d.last || "").replace(/\s+/g, " ").trim();
    const you = d.last_out ? '<span class="tg-you">Siz:</span> ' : "";
    if (!text && !d.last_kind) return you || '<span class="tg-muted-text">Xabar yo\'q</span>';
    return `${you}${icon ? `<span class="tg-kind">${icon}${text ? "" : ` ${esc(label)}`}</span> ` : ""}${esc(text.slice(0, 120))}`;
  }

  function dialogsSignature(rows, query) {
    return [S.folder, query, S.currentPeer, rows.map((d) => [d.id, d.name, d.username, d.unread, d.mentions, d.muted, d.pinned, d.date, d.last, d.last_out, d.last_kind, d.verified, S.drafts.get(String(d.id)) || ""].join("\u0001")).join("\u0002")].join("\u0003");
  }

  function renderDialogList({ force = false } = {}) {
    const box = el("accountDialogList");
    if (!box) return;
    if (S.folder !== "all" && !folderRows(S.folder).length) S.folder = "all";
    renderFolders();
    const query = (el("accountDialogSearch")?.value || "").trim().toLowerCase();
    const rows = folderRows(S.folder).filter((d) => !query || `${d.name || ""} ${d.username || ""}`.toLowerCase().includes(query));
    setText("accountDialogCount", String(S.dialogs.length));
    const sig = dialogsSignature(rows, query);
    if (!force && sig === S.dialogsSig) return;
    S.dialogsSig = sig;
    if (!rows.length) {
      box.innerHTML = `<div class="account-empty tg-empty">${query ? `«${esc(query)}» bo'yicha suhbat topilmadi.` : (S.dialogs.length ? "Bu jildda suhbat yo'q." : "Suhbatlar yuklanmoqda...")}</div>`;
      return;
    }
    box.innerHTML = rows.map((d) => {
      const name = d.name || d.username || String(d.id);
      const active = String(d.id) === String(S.currentPeer);
      const unread = Number(d.unread) || 0;
      const badges = [
        Number(d.mentions) > 0 ? '<span class="tg-badge tg-badge-mention" title="Sizni eslatishgan">@</span>' : "",
        unread ? `<span class="tg-badge${d.muted ? " muted" : ""}" title="${unread} ta o'qilmagan">${unread > 999 ? "999+" : unread}</span>` : "",
        !unread && !Number(d.mentions) && d.pinned ? '<span class="tg-pin" title="Qadalgan">📌</span>' : "",
      ].join("");
      return `<button type="button" class="tg-dialog account-dialog-item${active ? " active" : ""}" data-peer="${esc(d.id)}" data-name="${esc(name)}" role="option" aria-selected="${active}">
        ${avatarHtml(d.id, name, { photo: !!d.has_photo })}
        <span class="tg-dialog-body">
          <span class="tg-dialog-top"><span class="tg-dialog-name">${d.is_channel && !d.is_group ? '<span class="tg-type">📢</span>' : d.is_group ? '<span class="tg-type">👥</span>' : d.is_bot ? '<span class="tg-type">🤖</span>' : ""}<span class="tg-name-text">${esc(name)}</span>${d.verified ? '<span class="tg-verified" title="Tasdiqlangan">✔</span>' : ""}${d.muted ? '<span class="tg-mute" title="Ovozsiz">🔇</span>' : ""}</span><span class="tg-dialog-time">${esc(dialogTime(d.date))}</span></span>
          <span class="tg-dialog-bottom"><span class="tg-dialog-last">${dialogPreview(d)}</span>${badges}</span>
        </span>
      </button>`;
    }).join("");
    observeAvatars(box);
  }

  // ---------- Sarlavha va ma'lumot paneli ----------
  function renderHeader() {
    const agent = S.mode === "agent";
    const d = currentDialog();
    const avatar = el("accountChatAvatar");
    if (agent) {
      if (avatar) avatar.innerHTML = '<span class="tg-avatar tg-agent" aria-hidden="true">🤖</span>';
      setText("accountChatTitle", "AI Agent");
      setText("accountChatSubtitle", S.agentBusy ? "yozmoqda..." : "Makhsudov agents jamoasi bilan suhbat");
      setText("accountPeerChip", "🤖 AI");
      return;
    }
    if (!S.currentPeer) {
      if (avatar) { avatar.innerHTML = ""; avatar.dataset.sig = ""; }
      setText("accountChatTitle", "Suhbatni tanlang");
      setText("accountChatSubtitle", "Chapdagi ro'yxatdan suhbat oching");
      setText("accountPeerChip", "👻 Ghost");
      return;
    }
    const avatarSig = `${S.currentPeer}|${S.currentName}|${avatarCache.get(String(S.currentPeer)) ? 1 : 0}`;
    if (avatar && avatar.dataset.sig !== avatarSig) {
      avatar.innerHTML = avatarHtml(S.currentPeer, S.currentName, { photo: !!d?.has_photo });
      avatar.dataset.sig = avatarSig;
    }
    if (d?.has_photo) wantAvatar(S.currentPeer);
    setText("accountChatTitle", S.currentName);
    const parts = [dialogType(d)];
    if (d?.username) parts.push(`@${d.username}`);
    if (d?.muted) parts.push("🔇 ovozsiz");
    setText("accountChatSubtitle", S.messageQuery ? `«${S.messageQuery}» bo'yicha natijalar` : parts.join(" · "));
    setText("accountPeerChip", "👻 Ghost");
    if (S.infoOpen) renderInfo();
  }

  function renderInfo() {
    const box = el("accountInfoBody");
    if (!box) return;
    const d = currentDialog();
    if (!S.currentPeer || S.mode === "agent") { box.innerHTML = '<div class="account-empty tg-empty">Suhbat tanlanmagan.</div>'; box.dataset.sig = ""; return; }
    const sig = [S.currentPeer, S.currentName, d?.username, d?.unread, d?.pinned, d?.muted, d?.archived, S.messages.length, avatarCache.get(String(S.currentPeer)) ? 1 : 0].join("|");
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    if (d?.has_photo) wantAvatar(S.currentPeer);
    const flags = [
      d?.pinned ? "📌 Qadalgan" : "", d?.muted ? "🔇 Ovozsiz" : "", d?.archived ? "🗄 Arxivda" : "",
      d?.verified ? "✔ Tasdiqlangan" : "", d?.is_bot ? "🤖 Bot" : "",
    ].filter(Boolean);
    const rows = [
      ["Turi", dialogType(d)],
      d?.username ? ["Username", `@${d.username}`] : null,
      ["ID", String(S.currentPeer)],
      ["O'qilmagan", String(Number(d?.unread) || 0)],
      ["Yuklangan xabarlar", String(S.messages.length)],
    ].filter(Boolean);
    box.innerHTML = `
      <div class="tg-info-hero">${avatarHtml(S.currentPeer, S.currentName, { photo: !!d?.has_photo, size: "xl" })}
        <h4>${esc(S.currentName)}</h4><p>${esc(d?.username ? `@${d.username}` : dialogType(d))}</p></div>
      ${flags.length ? `<div class="tg-info-flags">${flags.map((f) => `<span>${esc(f)}</span>`).join("")}</div>` : ""}
      <dl class="tg-info-rows">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      <div class="tg-info-actions">
        <button type="button" data-info-action="search">🔍 Chatdan qidirish</button>
        <button type="button" data-info-action="summary">📝 AI xulosa</button>
        <button type="button" data-info-action="reply">💡 AI javob taklifi</button>
        ${d?.username ? '<button type="button" data-info-action="copy-username">📋 Username nusxalash</button><button type="button" data-info-action="open-web">🌐 t.me da ochish</button>' : ""}
      </div>
      <p class="tg-info-note">👻 Ghost rejim: bu yerda o'qilgan xabarlar Telegramda «o'qilgan» deb belgilanmaydi. Har bir yuborish va amal faqat ✅ tasdiqdan keyin bajariladi.</p>`;
  }

  function toggleInfo(force) {
    S.infoOpen = typeof force === "boolean" ? force : !S.infoOpen;
    setHidden("accountInfoPanel", !S.infoOpen);
    el("accountChatLayout")?.classList.toggle("info-open", S.infoOpen);
    el("btnAccountInfoToggle")?.classList.toggle("active", S.infoOpen);
    if (S.infoOpen) renderInfo();
  }

  // ---------- Xabarlar ----------
  function richText(text, mark = true) {
    const raw = String(text || "");
    const query = mark ? S.messageQuery : "";
    const needle = query ? new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi") : null;
    const highlight = (part) => {
      if (!needle) return esc(part);
      let html = "";
      let at = 0;
      part.replace(needle, (match, offset) => {
        html += `${esc(part.slice(at, offset))}<mark>${esc(match)}</mark>`;
        at = offset + match.length;
        return match;
      });
      return html + esc(part.slice(at));
    };
    const plain = (part) => highlight(part).replace(/(^|[\s(])@([A-Za-z0-9_]{4,32})\b/g, '$1<span class="tg-mention">@$2</span>');
    let out = "";
    let last = 0;
    raw.replace(/https?:\/\/[^\s<>"'`]+/g, (match, offset) => {
      let url = match;
      let tail = "";
      const trail = url.match(/[),.!?;:»]+$/);
      if (trail) { url = url.slice(0, -trail[0].length); tail = trail[0]; }
      out += plain(raw.slice(last, offset));
      const shown = url.length > 70 ? `${url.slice(0, 67)}…` : url;
      out += `<a class="tg-link" href="${esc(url)}" data-external="${esc(url)}" title="${esc(url)}">${esc(shown)}</a>${esc(tail)}`;
      last = offset + match.length;
      return match;
    });
    return out + plain(raw.slice(last));
  }

  function emojiOnly(text) {
    const t = String(text || "").trim();
    if (!t || t.length > 24 || /[0-9#*]/.test(t)) return false;
    if (!/^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s)+$/u.test(t)) return false;
    const count = (t.match(/\p{Extended_Pictographic}/gu) || []).length;
    return count > 0 && count <= 3;
  }

  function replyQuote(m) {
    if (!m.reply_to) return "";
    const target = S.messages.find((row) => messageId(row) === String(m.reply_to));
    const hidden = m.reply_protected || isProtected(target);
    const who = target ? (target.out ? "Siz" : (target.from_name || S.currentName)) : "Javob";
    let snippet = hidden ? "🔒 Maxfiy xabar" : (target?.text || m.reply_text || "");
    if (!snippet && target?.has_media) snippet = `${kindInfo(target.media_kind)[0]} ${kindInfo(target.media_kind)[1]}`;
    if (!snippet) snippet = `Xabar #${m.reply_to}`;
    return `<button type="button" class="account-reply-quote tg-quote" data-jump-to="${esc(m.reply_to)}" title="Asl xabarga o'tish"><b>${esc(who)}</b><span>${esc(String(snippet).replace(/\s+/g, " ").slice(0, 140))}</span></button>`;
  }

  function mediaBlock(m) {
    if (!m.has_media && !m.media_kind) return "";
    const kind = String(m.media_kind || m.kind || "").toLowerCase();
    const id = messageId(m);
    const [icon, label] = kindInfo(kind);
    const size = formatSize(m.media_size);
    if (isProtected(m)) {
      return `<div class="tg-media tg-protected account-media-badge protected"><span class="tg-lock">🔒</span><span><b>Maxfiy media</b><small>${esc(label)} · ko'rish, yuklab olish va forward taqiqlangan</small></span></div>`;
    }
    if (kind === "matn" || !kind) return ""; // havola ko'rinishi (web preview): matnning o'zi yetarli
    if (VISUAL_KINDS.has(kind)) {
      const key = `${S.currentPeer}:${id}`;
      const cached = thumbCache.get(key) || "";
      const play = ["video", "gif", "dumaloq video"].includes(kind) ? '<span class="tg-play-badge">▶</span>' : "";
      return `<button type="button" class="tg-media tg-visual${kind === "dumaloq video" ? " round" : ""}${kind === "stiker" ? " sticker" : ""}${cached ? " has-thumb" : ""}" data-open-media="${esc(id)}" data-thumb-id="${esc(id)}" title="Kattaroq ko'rish">
        ${cached ? `<img class="tg-thumb" src="${cached}" alt="">` : ""}<span class="tg-media-ph"><span class="tg-media-icon">${icon}</span><small>${esc(label)}${size ? ` · ${esc(size)}` : ""}</small></span>${play}</button>`;
    }
    if (kind === "ovozli xabar" || kind === "audio") {
      return `<div class="tg-audio" data-audio-id="${esc(id)}"><button type="button" class="tg-play" data-play-media="${esc(id)}" title="Tinglash">▶</button><span><b>${esc(kind === "audio" && m.file_name ? m.file_name : label)}</b><small>${esc(size || "audio")}</small></span></div>`;
    }
    if (DOWNLOADABLE.has(kind)) {
      return `<button type="button" class="tg-file" data-open-media="${esc(id)}" title="Ochish"><span class="tg-file-icon">${icon}</span><span><b>${esc(m.file_name || label)}</b><small>${esc([size, m.mime].filter(Boolean).join(" · "))}</small></span></button>`;
    }
    return `<div class="tg-media-chip">${icon} ${esc(label)}</div>`;
  }

  function toolsHtml(m, out) {
    const id = messageId(m);
    if (!id) return "";
    const prot = isProtected(m);
    const kind = String(m.media_kind || "").toLowerCase();
    const media = !!(m.has_media || m.media_kind) && (DOWNLOADABLE.has(kind) || !kind);
    const tools = [["reply", "↩", "Javob berish"], ["quick-react", "😊", "Reaksiya"]];
    if (media && !prot && kind !== "matn") tools.push(["preview", "👁", "Ko'rish"], ["download", "⬇", "Yuklab olish"]);
    if (!prot) tools.push(["forward", "↗", "Forward"]);
    if (out) tools.push(["edit", "✏", "Tahrirlash"]);
    tools.push(["more", "⋯", "Boshqa amallar"]);
    return `<span class="tg-tools account-message-actions">${tools.map(([action, icon, label]) => `<button type="button" class="tg-tool account-message-action" data-live-action="${action}" data-msg-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${icon}</button>`).join("")}</span>`;
  }

  function messageHtml(m, agent = false, ctx = {}) {
    if (agent) {
      const out = m.role === "user";
      const ms = toMs(m.date);
      return `<div class="tg-row ${out ? "out" : "in"} first last account-message"><div class="tg-bubble" style="--mw:44px">${out ? "" : `<span class="tg-sender tg-n5">${esc(m.name || "AI Agent")}</span>`}<div class="tg-text account-message-text">${richText(m.text || "", false)}</div><span class="tg-meta">${ms ? esc(hhmm(ms)) : ""}</span></div></div>`;
    }
    const out = !!m.out;
    const id = messageId(m);
    const ms = toMs(m.date);
    const prot = isProtected(m);
    const text = String(m.text || "");
    const big = text && !m.has_media && !m.reply_to && emojiOnly(text);
    const sender = ctx.showSender ? `<span class="tg-sender tg-n${hashIndex(m.from_id || m.from_name)}">${esc(m.from_name || "Noma'lum")}</span>` : "";
    const fwd = m.forwarded ? `<span class="tg-fwd">↪ Forward: <b>${esc(m.fwd_name || "yashirin")}</b></span>` : "";
    const media = mediaBlock(m);
    const body = text ? `<div class="tg-text account-message-text">${richText(text)}</div>` : (!media && m.kind && m.kind !== "matn" ? `<div class="tg-text tg-muted-text">[${esc(m.kind)}]</div>` : "");
    const reactions = Array.isArray(m.reactions) && m.reactions.length
      ? `<div class="tg-reactions">${m.reactions.slice(0, 8).map((r) => `<button type="button" class="tg-reaction${r.mine ? " mine" : ""}" data-react="${esc(r.e)}" data-msg-id="${esc(id)}" title="${r.mine ? "Reaksiyani olib tashlash" : "Shu reaksiyani qo'yish"}">${esc(r.e)}<span>${esc(r.n || 1)}</span></button>`).join("")}</div>` : "";
    const views = Number(m.views) > 0 ? (m.views > 9999 ? `${(m.views / 1000).toFixed(1)}K` : String(m.views)) : "";
    const meta = [
      m.scheduled ? '<span title="Rejalashtirilgan">⏰</span>' : "",
      m.pinned ? '<span title="Qadalgan">📌</span>' : "",
      m.edited ? '<span class="tg-edited">tahrirlangan</span>' : "",
      views ? `<span title="Ko'rishlar">👁 ${esc(views)}</span>` : "",
      ms ? `<span title="${esc(fullDate(ms))}">${esc(hhmm(ms))}</span>` : "",
      out ? '<span class="tg-check" title="Yuborilgan">✓</span>' : "",
    ].join("");
    // Vaqt matn oxiriga Telegram kabi «oqib» joylashishi uchun taxminiy kenglik.
    const metaWidth = 44 + (out ? 14 : 0) + (m.edited ? 80 : 0) + (m.pinned ? 18 : 0) + (m.scheduled ? 18 : 0) + (views ? 26 + views.length * 7 : 0);
    const visual = VISUAL_KINDS.has(String(m.media_kind || "").toLowerCase()) && !prot;
    const bubbleCls = ["tg-bubble", body ? "" : "no-text", visual && !body && !reactions ? "media-only" : ""].filter(Boolean).join(" ");
    const cls = ["tg-row", out ? "out" : "in", ctx.first ? "first" : "", ctx.last ? "last" : "", prot ? "protected" : "", m.has_media || m.media_kind ? "has-media" : "", big ? "big-emoji" : "", "account-message"].filter(Boolean).join(" ");
    return `<div class="${cls}" data-message-id="${esc(id)}"><div class="${bubbleCls}" style="--mw:${metaWidth}px">${sender}${fwd}${replyQuote(m)}${media}${body}${reactions}<span class="tg-meta">${meta}</span>${toolsHtml(m, out)}</div></div>`;
  }

  function messagesSignature() {
    return [S.currentPeer, S.messageQuery, S.unreadFromId, S.loadingOlder ? 1 : 0, S.messages.map((m) => [messageId(m), String(m.text || "").length, m.edited ? 1 : 0, m.pinned ? 1 : 0, m.views || 0, (m.reactions || []).map((r) => `${r.e}${r.n}${r.mine ? "!" : ""}`).join(",")].join(":")).join("|")].join("#");
  }

  function messagesListHtml() {
    const d = currentDialog();
    const groupChat = !!(d?.is_group);
    const parts = [];
    if (S.loadingOlder) parts.push('<div class="tg-older">⏳ Eski xabarlar yuklanmoqda...</div>');
    else if (!S.hasMore && S.messages.length >= READ_LIMIT) parts.push('<div class="tg-older">Suhbat boshi</div>');
    let prev = null;
    S.messages.forEach((m, index) => {
      const ms = toMs(m.date);
      const next = S.messages[index + 1];
      if (ms && (!prev || dayKey(toMs(prev.date)) !== dayKey(ms))) parts.push(`<div class="tg-day"><span>${esc(dayLabel(ms))}</span></div>`);
      if (S.unreadFromId && messageId(m) === S.unreadFromId) parts.push('<div class="tg-unread-divider" id="accountUnreadDivider"><span>O\'qilmagan xabarlar</span></div>');
      const same = (a, b) => !!a && !!b && !!a.out === !!b.out && String(a.from_id || a.from_name) === String(b.from_id || b.from_name)
        && Math.abs(toMs(b.date) - toMs(a.date)) < 10 * 60000 && dayKey(toMs(a.date)) === dayKey(toMs(b.date));
      const first = !same(prev, m) || (S.unreadFromId && messageId(m) === S.unreadFromId);
      const last = !same(m, next) || (S.unreadFromId && messageId(next) === S.unreadFromId);
      parts.push(messageHtml(m, false, { first, last, showSender: groupChat && !m.out && first }));
      prev = m;
    });
    return parts.join("");
  }

  function renderPinned() {
    const bar = el("accountPinnedBar");
    if (!bar) return;
    const pinned = S.mode === "telegram" && !S.messageQuery ? S.messages.filter((m) => m.pinned) : [];
    if (!pinned.length) { bar.hidden = true; return; }
    const index = Math.min(S.pinnedIndex, pinned.length - 1);
    const m = pinned[pinned.length - 1 - index];
    const text = isProtected(m) ? "🔒 Maxfiy xabar" : (m.text || (m.has_media ? `${kindInfo(m.media_kind)[0]} ${kindInfo(m.media_kind)[1]}` : `Xabar #${messageId(m)}`));
    bar.hidden = false;
    bar.dataset.jumpTo = messageId(m);
    bar.innerHTML = `<span class="tg-pinned-line"></span><span class="tg-pinned-body"><b>Qadalgan xabar${pinned.length > 1 ? ` ${index + 1}/${pinned.length}` : ""}</b><span>${esc(String(text).replace(/\s+/g, " ").slice(0, 160))}</span></span><span class="tg-pinned-icon">📌</span>`;
  }

  function updateFab() {
    const fab = el("btnAccountScrollDown");
    const box = el("accountMessages");
    if (!fab || !box) return;
    const distance = (Number(box.scrollHeight) || 0) - (Number(box.scrollTop) || 0) - (Number(box.clientHeight) || 0);
    const show = S.mode === "telegram" && !!S.currentPeer && distance > 320;
    if (!show) S.newCount = distance <= 80 ? 0 : S.newCount;
    fab.hidden = !show && !S.newCount;
    setText("accountNewCount", S.newCount ? String(S.newCount > 99 ? "99+" : S.newCount) : "");
    const count = el("accountNewCount"); if (count) count.hidden = !S.newCount;
  }

  function renderMessages({ preserveScroll = false, force = false, keepOffset = false } = {}) {
    const box = el("accountMessages");
    if (!box) return false;
    const oldHeight = Number(box.scrollHeight) || 0;
    const oldTop = Number(box.scrollTop) || 0;
    const viewport = Number(box.clientHeight) || 0;
    const stickToBottom = !preserveScroll || !oldHeight || oldTop + viewport >= oldHeight - 80;
    if (S.mode === "agent") {
      const typing = S.agentBusy ? '<div class="tg-row in first last"><div class="tg-bubble tg-typing"><span></span><span></span><span></span></div></div>' : "";
      box.innerHTML = S.agentHistory.length ? `<div class="tg-day"><span>AI Agent</span></div>${S.agentHistory.map((m) => messageHtml(m, true)).join("")}${typing}` : '<div class="account-empty tg-empty">Agent bilan chatni boshlang.</div>';
      box.scrollTop = box.scrollHeight;
      S.messagesSig = "";
      return true;
    }
    renderPinned();
    if (!S.currentPeer) {
      box.innerHTML = '<div class="account-empty tg-empty"><span class="tg-empty-icon">💬</span>Suhbatni tanlang va yozishni boshlang.<small>Xabarlar ghost rejimda o\'qiladi.</small></div>';
      S.messagesSig = "";
      return true;
    }
    const sig = messagesSignature();
    if (!force && preserveScroll && sig === S.messagesSig) return false;
    S.messagesSig = sig;
    box.innerHTML = S.messages.length ? messagesListHtml() : `<div class="account-empty tg-empty">${S.messageQuery ? `«${esc(S.messageQuery)}» bo'yicha natija topilmadi.` : "Bu chatda hali xabar yo'q."}</div>`;
    if (keepOffset) box.scrollTop = (Number(box.scrollHeight) || 0) - oldHeight + oldTop;
    else if (!preserveScroll && !S.messageQuery && S.unreadFromId) {
      const divider = box.querySelector?.("#accountUnreadDivider");
      if (divider?.scrollIntoView) divider.scrollIntoView({ block: "center" });
      else box.scrollTop = box.scrollHeight;
    } else box.scrollTop = stickToBottom ? box.scrollHeight : oldTop;
    if (stickToBottom && !keepOffset) S.newCount = 0;
    observeThumbs(box);
    updateFab();
    return true;
  }

  // ---------- Kontekst panellari (javob, fayl) ----------
  function clearReply() {
    S.replyTo = 0; S.replyName = ""; S.replyText = ""; S.replyProtected = false;
    setHidden("accountReplyBar", true);
    setText("accountReplyText", "");
  }

  function clearAttachment(release = true) {
    const old = S.attachment;
    S.attachment = null;
    setHidden("accountAttachmentBar", true);
    setText("accountAttachmentText", "");
    const preview = el("accountAttachmentPreview");
    if (preview) {
      preview.querySelectorAll("audio").forEach((audio) => audio.pause());
      preview.textContent = "";
    }
    if (old?.previewUrl?.startsWith("blob:")) {
      try { URL.revokeObjectURL(old.previewUrl); } catch { /* allaqachon tozalangan */ }
    }
    if (release && old?.file && window.desktopAPI?.accountRelease) {
      try { Promise.resolve(window.desktopAPI.accountRelease(old.file)).catch(() => {}); } catch { /* eskisi tozalanadi */ }
    }
  }

  function updateContextBars() {
    const replyBar = el("accountReplyBar");
    if (replyBar) replyBar.hidden = !S.replyTo;
    if (S.replyTo) {
      setText("accountReplyName", `Javob: ${S.replyName || S.currentName}`);
      setText("accountReplyText", S.replyProtected ? "🔒 Maxfiy xabar" : (S.replyText ? S.replyText.replace(/\s+/g, " ").slice(0, 120) : `Xabar #${S.replyTo}`));
    }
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
      } else if (S.attachment) {
        preview.textContent = S.attachment.kind === "video" ? "🎬" : "📄";
      }
    }
    if (S.attachment) setText("accountAttachmentText", `${S.attachment.name} · ${formatSize(S.attachment.size) || "0 KB"}`);
    updateScheduleChip();
  }

  function updateScheduleChip() {
    const raw = el("accountScheduleInput")?.value || "";
    const chip = el("accountScheduleChip");
    if (!chip) return;
    const ms = raw ? new Date(raw).getTime() : 0;
    chip.hidden = !ms || !Number.isFinite(ms);
    if (!chip.hidden) chip.innerHTML = `⏰ ${esc(fullDate(ms))} da yuboriladi <button type="button" id="btnAccountScheduleClear" title="Rejani bekor qilish">✕</button>`;
    el("btnAccountSend")?.classList.toggle("scheduled", !chip.hidden);
  }

  function autoGrow() {
    const input = el("accountMessageInput");
    if (!input?.style) return;
    input.style.height = "auto";
    const h = Math.min(Number(input.scrollHeight) || 0, 180);
    if (h) input.style.height = `${h}px`;
  }

  // ---------- Suhbatni ochish va yangilash ----------
  function computeUnreadAnchor(d) {
    const unread = Number(d?.unread) || 0;
    if (!unread || S.messageQuery) return "";
    const incoming = S.messages.filter((m) => !m.out);
    if (!incoming.length || unread > incoming.length) return unread > incoming.length && incoming.length ? messageId(incoming[0]) : "";
    return messageId(incoming[incoming.length - unread]);
  }

  async function openDialog(peer, name, query = "") {
    if (peer === null || peer === undefined || String(peer).trim() === "") return showToast("Avval suhbatni tanlang.", "warn");
    const id = String(peer);
    const request = ++S.dialogRequest;
    const revision = ++S.messageRevision;
    const input = el("accountMessageInput");
    if (String(S.currentPeer || "") !== id) {
      if (S.currentPeer !== null && S.currentPeer !== undefined && input) {
        const draft = String(input.value || "");
        if (draft.trim()) S.drafts.set(String(S.currentPeer), draft); else S.drafts.delete(String(S.currentPeer));
      }
      if (input) { input.value = S.drafts.get(id) || ""; autoGrow(); }
      clearReply();
      clearAttachment(true);
      hideConfirm();
      closeContextMenu();
      S.messages = [];
      S.hasMore = true; S.newCount = 0; S.pinnedIndex = 0;
      if (S.ai.peer !== id) closeAiCard();
    }
    S.currentPeer = id;
    S.currentName = name || S.dialogs.find((d) => String(d.id) === id)?.name || id;
    S.messageQuery = String(query || "").trim().slice(0, 100);
    S.unreadFromId = "";
    const search = el("accountMessageSearch"); if (search) search.value = S.messageQuery;
    if (S.messageQuery) setSearchOpen(true, false);
    if (S.mode !== "telegram") setMode("telegram");
    renderHeader();
    renderDialogList();
    const box = el("accountMessages");
    if (box) box.innerHTML = '<div class="account-empty tg-empty"><span class="tg-spinner"></span>Xabarlar yuklanmoqda...</div>';
    S.messagesSig = "";
    const r = await apiCall("/api/account", "POST", { action: "read", peer: id, limit: READ_LIMIT, query: S.messageQuery });
    if (String(S.currentPeer) !== id || request !== S.dialogRequest || revision !== S.messageRevision) return;
    if (!r?.ok) { if (box) box.innerHTML = `<div class="account-empty tg-empty">⚠️ ${esc(r?.error || "Xabarlar olinmadi")}</div>`; return; }
    connection(true);
    S.messages = Array.isArray(r.messages) ? r.messages.slice().reverse() : [];
    S.hasMore = !S.messageQuery && S.messages.length >= READ_LIMIT;
    S.unreadFromId = computeUnreadAnchor(currentDialog());
    renderMessages();
    if (S.infoOpen) renderInfo();
  }

  async function loadDialogs() {
    if (S.loading) return;
    S.loading = true;
    try {
      const r = await apiCall("/api/account", "POST", { action: "dialogs", limit: 100 });
      if (!r?.ok) {
        connection(false, r?.error || "sidecar javob bermayapti");
        const box = el("accountDialogList");
        if (box) box.innerHTML = `<div class="account-empty tg-empty">⚠️ ${esc(r?.error || "Suhbatlar yuklanmadi")}<small>Telegram hisob ulanganini Sozlamalar → Telegram hisob bo'limida tekshiring.</small></div>`;
        S.dialogsSig = "";
        return;
      }
      S.dialogs = Array.isArray(r.dialogs) ? r.dialogs : [];
      connection(true);
      renderDialogList();
      if (S.mode === "telegram" && !S.currentPeer && S.dialogs.length) {
        const first = S.dialogs.find((d) => !d.archived) || S.dialogs[0];
        await openDialog(first.id, first.name);
      } else if (S.mode === "telegram" && S.currentPeer) renderHeader();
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
    S.liveTimer = setInterval(() => {
      // Oyna yashirin bo'lsa har 30 soniyada bir marta (sidecar va CPU tejaladi).
      if (typeof document.hidden === "boolean" && document.hidden && (S.tick++ % 6) !== 0) return undefined;
      return pollLive(generation);
    }, 5000);
  }

  function mergeLatest(latest, query) {
    if (query || latest.length < READ_LIMIT || !S.messages.length) return latest;
    const minId = Number(messageId(latest[0])) || 0;
    const older = S.messages.filter((m) => (Number(messageId(m)) || 0) < minId);
    return older.concat(latest);
  }

  /** Faqat ko'rinadigan Telegram chat yangilanadi; input/reply/attachment holati saqlanadi. */
  async function pollLive(expectedGeneration = S.liveGeneration) {
    if (!S.active || S.mode !== "telegram" || expectedGeneration !== S.liveGeneration || S.loading || S.liveRequest || S.loadingOlder) return;
    const generation = expectedGeneration;
    const request = ++S.liveRequestSeq;
    S.liveRequest = request;
    const peer = S.currentPeer === null || S.currentPeer === undefined ? "" : String(S.currentPeer);
    const query = S.messageQuery;
    const revision = S.messageRevision;
    const withDialogs = S.tick++ % 2 === 0 || !peer;
    try {
      const [dialogsResult, messagesResult] = await Promise.all([
        withDialogs ? apiCall("/api/account", "POST", { action: "dialogs", limit: 100 }) : Promise.resolve(null),
        peer ? apiCall("/api/account", "POST", { action: "read", peer, limit: READ_LIMIT, query }) : Promise.resolve(null),
      ]);
      if (!S.active || generation !== S.liveGeneration) return;
      if (dialogsResult?.ok) {
        S.dialogs = Array.isArray(dialogsResult.dialogs) ? dialogsResult.dialogs : [];
        connection(true);
        renderDialogList();
        const current = S.dialogs.find((d) => String(d.id) === peer);
        if (current?.name && String(S.currentPeer) === peer) {
          S.currentName = current.name;
          renderHeader();
        }
      } else if (messagesResult?.ok) {
        connection(true);
      } else if (dialogsResult || messagesResult) {
        connection(false, dialogsResult?.error || messagesResult?.error || "Live yangilanish xatosi");
      }
      if (peer && messagesResult?.ok && String(S.currentPeer) === peer && S.messageQuery === query && revision === S.messageRevision) {
        const latest = Array.isArray(messagesResult.messages) ? messagesResult.messages.slice().reverse() : [];
        const known = new Set(S.messages.map(messageId));
        const fresh = latest.filter((m) => !known.has(messageId(m)) && !m.out).length;
        S.messages = mergeLatest(latest, query);
        const box = el("accountMessages");
        const nearBottom = !box || !(Number(box.scrollHeight) || 0) || (Number(box.scrollTop) || 0) + (Number(box.clientHeight) || 0) >= (Number(box.scrollHeight) || 0) - 80;
        if (fresh && !nearBottom) S.newCount += fresh;
        renderMessages({ preserveScroll: true });
        updateFab();
      }
    } catch (e) {
      if (S.active && generation === S.liveGeneration) connection(false, e.message || "Live ulanish xatosi");
    } finally {
      if (S.liveRequest === request) S.liveRequest = 0;
    }
  }

  async function loadOlder() {
    if (S.loadingOlder || !S.hasMore || S.messageQuery || !S.currentPeer || !S.messages.length || S.mode !== "telegram") return false;
    const peer = String(S.currentPeer);
    const revision = S.messageRevision;
    const oldest = messageId(S.messages[0]);
    S.loadingOlder = true;
    renderMessages({ preserveScroll: true, keepOffset: true });
    let added = 0;
    try {
      const r = await apiCall("/api/account", "POST", { action: "read", peer, limit: OLDER_LIMIT, beforeId: Number(oldest) || 0 });
      if (String(S.currentPeer) !== peer || revision !== S.messageRevision) return false;
      if (!r?.ok) { S.hasMore = false; return false; }
      const known = new Set(S.messages.map(messageId));
      const rows = (Array.isArray(r.messages) ? r.messages.slice().reverse() : []).filter((m) => !known.has(messageId(m)) && (Number(messageId(m)) || 0) < (Number(oldest) || Infinity));
      added = rows.length;
      if (!rows.length) S.hasMore = false; // eski sidecar beforeId'ni bilmaydi: takror yuklamaymiz
      else { S.messages = rows.concat(S.messages); S.hasMore = rows.length >= OLDER_LIMIT; }
    } finally {
      if (String(S.currentPeer) === peer && revision === S.messageRevision) {
        S.loadingOlder = false;
        renderMessages({ preserveScroll: true, keepOffset: true, force: true });
      } else S.loadingOlder = false;
    }
    return added > 0;
  }

  async function refreshAccount() {
    S.dialogsSig = ""; S.messagesSig = "";
    await loadDialogs();
    await pollLive();
  }

  // ---------- Yuborish (✅ tasdiq bilan) ----------
  function hideConfirm() { setHidden("accountSendConfirm", true); S.pending = null; }

  function setPending(pending, label) {
    S.pending = pending;
    setText("accountConfirmText", label);
    setHidden("accountSendConfirm", false);
    const button = el("btnAccountConfirmSend");
    if (button?.focus) setTimeout(() => button.focus(), 0);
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
    const short = (value) => String(value || "").replace(/\s+/g, " ").slice(0, 220);
    if (advanced) {
      setPending({ live: true, peer: S.currentPeer, name: S.currentName, payload }, `${S.currentName}: ${short(text || S.attachment.name)}${scheduleAt ? ` (⏰ ${fullDate(scheduleAt)})` : ""}`);
      return;
    }
    setPending({ live: false, peer: S.currentPeer, name: S.currentName, text, replyTo: S.replyTo || 0 }, `${S.currentName}: ${short(text)}`);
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
        try { await window.desktopAPI.accountRelease(attachment); } catch { /* sidecar faylini keyinchalik tozalaydi */ }
      }
      if (p.story) clearStoryAttachment(false);
      showToast(`✅ ${p.name}: bajarildi.`, "success");
      const isMessage = !p.live || ["send", "reply"].includes(p.payload?.action);
      if (isMessage) {
        const input = el("accountMessageInput"); if (input) { input.value = ""; autoGrow(); }
        const schedule = el("accountScheduleInput"); if (schedule) schedule.value = "";
        if (S.currentPeer) S.drafts.delete(String(S.currentPeer));
        clearReply(); clearAttachment(false); resetVoice(false);
      }
      hideConfirm();
      updateScheduleChip();
      setText("accountLiveStatus", "Har bir amal ✅ tasdiqdan keyin bajariladi");
      if (S.currentPeer) await openDialog(S.currentPeer, S.currentName, S.messageQuery);
    } finally { if (button) button.disabled = false; }
  }

  async function sendAgent() {
    const input = el("accountMessageInput");
    const text = input?.value.trim();
    if (!text) return showToast("Agentga xabar yozing.", "warn");
    if (S.agentBusy) return showToast("Agent hali javob yozmoqda...", "info");
    S.agentHistory.push({ role: "user", text, date: Math.floor(Date.now() / 1000) });
    if (input) { input.value = ""; autoGrow(); }
    S.agentBusy = true;
    renderHeader(); renderMessages();
    const history = S.agentHistory.slice(0, -1).slice(-20).map((m) => ({ role: m.role, text: m.text }));
    let r;
    try { r = await apiCall("/api/chat-message", "POST", { message: text, target: "kibriddin", history }); }
    finally { S.agentBusy = false; }
    if (!r?.ok) {
      S.agentHistory.push({ role: "model", text: `Xato: ${r?.error || "agent javob bermayapti"}`, date: Math.floor(Date.now() / 1000) });
      renderHeader(); renderMessages();
      return showToast(`Agent javob bermadi: ${r?.error || "noma'lum xato"}`, "error");
    }
    S.agentHistory.push({ role: "model", text: r.reply || "Javob olindi.", name: r.agentName || "AI Agent", date: Math.floor(Date.now() / 1000) });
    renderHeader(); renderMessages();
  }

  function openNewChat() {
    const input = el("accountNewPeer");
    const peer = input?.value.trim();
    if (!peer) return showToast("@username yoki Telegram ID kiriting.", "warn");
    if (!/^@[A-Za-z0-9_]{3,32}$|^-?\d{5,15}$/.test(peer)) return showToast("To'g'ri format: @username yoki raqamli ID.", "warn");
    if (input) input.value = "";
    setHidden("accountNewChatRow", true);
    openDialog(peer, peer);
  }

  // ---------- Modal va Live amallar ----------
  function closeModal() {
    setHidden("accountLiveModal", true);
    S.modalApply = null;
  }

  function openModal(title, fields, apply) {
    setText("accountLiveModalTitle", title);
    const box = el("accountLiveFields"); if (box) box.innerHTML = fields;
    S.modalApply = apply;
    setHidden("accountLiveModal", false);
    const first = box?.querySelector?.("input, textarea");
    if (first?.focus) setTimeout(() => first.focus(), 0);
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

  async function copyText(text, done = "Nusxalandi") {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) { await navigator.clipboard.writeText(String(text || "")); showToast(`📋 ${done}`, "success"); return; }
    } catch { /* pastga */ }
    showToast("Nusxalab bo'lmadi.", "warn");
  }

  function openMessageAction(action, id) {
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    const m = S.messages.find((row) => messageId(row) === String(id));
    if (!m) return showToast("Xabar topilmadi; chatni yangilang.", "warn");
    const msgId = messageId(m);
    closeContextMenu();
    if (action === "reply") {
      S.replyTo = Number(msgId) || msgId; S.replyName = m.out ? "Siz" : (m.from_name || S.currentName);
      S.replyText = m.text || (m.has_media ? kindInfo(m.media_kind).join(" ") : ""); S.replyProtected = isProtected(m);
      updateContextBars(); el("accountMessageInput")?.focus?.(); return;
    }
    if (action === "quick-react" || action === "more") return openContextMenu(msgId, null);
    if (action === "preview") return openMediaPreview(m);
    if (action === "download") return downloadMedia(m);
    if (action === "copytext") {
      if (isProtected(m)) return showToast("Maxfiy xabar matni nusxalanmaydi.", "warn");
      return copyText(m.text || "", "Matn nusxalandi");
    }
    if (action === "forward" || action === "copy") {
      if (isProtected(m)) return showToast("Bu maxfiy kontent forward/copy qilinmaydi.", "warn");
      openModal(action === "forward" ? "Xabarni forward qilish" : "Nusxa yuborish (forward sarlavhasisiz)", `
        <label>Kimga? <input id="accountLivePeer" placeholder="@username yoki Telegram ID" autocomplete="off" list="accountPeerSuggestions"></label>
        <datalist id="accountPeerSuggestions">${S.dialogs.filter((d) => d.username).slice(0, 40).map((d) => `<option value="@${esc(d.username)}">${esc(d.name)}</option>`).join("")}</datalist>
        <p class="account-modal-note">${action === "copy" ? "Forward sarlavhasi bo'lmagan nusxa yuboriladi; maxfiylik cheklovi saqlanadi." : "Telegram forward sarlavhasi saqlanadi."}</p>`,
      () => {
        const peer = requirePeer(modalValue("accountLivePeer"));
        queueLive(action, { peer, fromPeer: S.currentPeer, msgId }, `${action === "forward" ? "Forward" : "Nusxa"}: ${peer}`);
      });
      return;
    }
    if (action === "edit") {
      if (!m.out) return showToast("Faqat o'z xabaringizni tahrirlash mumkin.", "warn");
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
        <p class="account-modal-note">Shaxsiy chat va oddiy guruhda standart holatda faqat sizda o'chadi. Kanal/megaguruhda «Hamma uchun» ni aniq tanlash kerak; revoke faqat o'z xabaringizda ishlaydi.</p>`,
      () => {
        const revoke = !!el("accountLiveRevoke")?.checked;
        queueLive("delete", { peer: S.currentPeer, msgId, revoke }, `O'chirish: #${msgId} · ${revoke ? "hamma uchun" : "faqat sizda"}`);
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
      queueLive(action, { peer: S.currentPeer, msgId, notify: false }, `${action === "pin" ? "Qadash" : "Qadashni olib tashlash"}: #${msgId}`);
    }
  }

  function quickReact(msgId, emoji) {
    const m = S.messages.find((row) => messageId(row) === String(msgId));
    if (!m || !S.currentPeer) return;
    closeContextMenu();
    const mine = (m.reactions || []).find((r) => r.mine);
    const remove = !!mine && mine.e === emoji;
    queueLive("reaction", { peer: S.currentPeer, msgId: messageId(m), reaction: remove ? "" : emoji }, remove ? `Reaksiyani olib tashlash: #${messageId(m)}` : `Reaksiya ${emoji}: #${messageId(m)}`);
  }

  // ---------- Kontekst menyu (o'ng tugma / ⋯) ----------
  function closeContextMenu() {
    const menu = el("accountContextMenu");
    if (menu) menu.hidden = true;
    S.ctxMsgId = "";
  }

  function openContextMenu(msgId, event) {
    const menu = el("accountContextMenu");
    const m = S.messages.find((row) => messageId(row) === String(msgId));
    if (!menu || !m) return;
    const prot = isProtected(m);
    const kind = String(m.media_kind || "").toLowerCase();
    const media = !!(m.has_media || m.media_kind) && !prot && DOWNLOADABLE.has(kind);
    const items = [
      ["reply", "↩", "Javob berish"],
      m.text && !prot ? ["copytext", "📋", "Matnni nusxalash"] : null,
      media ? ["preview", "👁", "Ko'rish"] : null,
      media ? ["download", "⬇", "Yuklab olish"] : null,
      !prot ? ["forward", "↗", "Forward qilish"] : null,
      !prot ? ["copy", "⧉", "Nusxa yuborish"] : null,
      m.out ? ["edit", "✏", "Tahrirlash"] : null,
      [m.pinned ? "unpin" : "pin", "📌", m.pinned ? "Qadashni olib tashlash" : "Qadash"],
      ["reaction", "😊", "Boshqa reaksiya"],
      ["delete", "🗑", "O'chirish", "danger"],
    ].filter(Boolean);
    menu.innerHTML = `<div class="tg-ctx-reacts">${QUICK_REACTIONS.map((e) => `<button type="button" data-quick-react="${esc(e)}" data-msg-id="${esc(msgId)}" title="${esc(e)}">${esc(e)}</button>`).join("")}</div>
      ${items.map(([action, icon, label, cls]) => `<button type="button" class="tg-ctx-item${cls ? ` ${cls}` : ""}" data-live-action="${action}" data-msg-id="${esc(msgId)}"><span>${icon}</span>${esc(label)}</button>`).join("")}
      <div class="tg-ctx-foot">${esc(fullDate(toMs(m.date)))} · #${esc(msgId)}</div>`;
    menu.hidden = false;
    S.ctxMsgId = String(msgId);
    const w = menu.offsetWidth || 240;
    const h = menu.offsetHeight || 360;
    const vw = typeof window.innerWidth === "number" ? window.innerWidth : 1200;
    const vh = typeof window.innerHeight === "number" ? window.innerHeight : 800;
    let x = event?.clientX;
    let y = event?.clientY;
    if (x === undefined || y === undefined) {
      const anchor = [...(el("accountMessages")?.querySelectorAll?.("[data-message-id]") || [])].find((n) => n.dataset.messageId === String(msgId));
      const rect = anchor?.querySelector?.(".tg-bubble")?.getBoundingClientRect?.();
      x = rect ? (m.out ? rect.left - w - 8 : rect.right + 8) : 200;
      y = rect ? rect.top : 200;
    }
    menu.style.left = `${Math.max(8, Math.min(x, vw - w - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, vh - h - 8))}px`;
  }

  // ---------- Popover'lar: biriktirish, emoji, AI ----------
  const POPOVERS = [["accountLiveToolbar", "btnAccountAttachMenu"], ["accountEmojiPanel", "btnAccountEmoji"], ["accountAiMenu", "btnAccountAiMenu"]];

  function closePopovers(except = "") {
    POPOVERS.forEach(([id, btn]) => {
      if (id === except) return;
      setHidden(id, true);
      el(btn)?.classList.toggle("active", false);
    });
  }

  function togglePopover(id) {
    const node = el(id);
    if (!node) return;
    const open = node.hidden;
    closePopovers(id);
    closeContextMenu();
    node.hidden = !open;
    const btn = POPOVERS.find(([pid]) => pid === id)?.[1];
    el(btn)?.classList.toggle("active", open);
    if (open && id === "accountEmojiPanel" && !node.dataset.ready) {
      node.innerHTML = EMOJIS.map((e) => `<button type="button" data-emoji="${esc(e)}">${esc(e)}</button>`).join("");
      node.dataset.ready = "1";
    }
  }

  function insertAtCursor(text) {
    const input = el("accountMessageInput");
    if (!input) return;
    const start = Number.isInteger(input.selectionStart) ? input.selectionStart : input.value.length;
    const end = Number.isInteger(input.selectionEnd) ? input.selectionEnd : input.value.length;
    input.value = `${input.value.slice(0, start)}${text}${input.value.slice(end)}`;
    const pos = start + text.length;
    try { input.setSelectionRange(pos, pos); } catch { /* test muhiti */ }
    input.focus?.();
    autoGrow();
  }

  // ---------- AI yordamchi: xulosa va javob taklifi (hech narsa yubormaydi) ----------
  function closeAiCard() {
    S.ai = { busy: false, mode: "", text: "", error: "", peer: "" };
    setHidden("accountAiCard", true);
  }

  function renderAiCard() {
    const card = el("accountAiCard");
    if (!card) return;
    if (!S.ai.mode) { card.hidden = true; return; }
    card.hidden = false;
    const reply = S.ai.mode === "reply";
    const title = reply ? "💡 AI javob taklifi" : "📝 AI chat xulosasi";
    const body = S.ai.busy
      ? '<div class="tg-ai-loading"><span class="tg-spinner"></span>AI so\'nggi 40 ta xabarni tahlil qilmoqda...</div>'
      : S.ai.error ? `<div class="tg-ai-error">⚠️ ${esc(S.ai.error)}</div>` : `<div class="tg-ai-text">${esc(S.ai.text)}</div>`;
    const actions = S.ai.busy ? "" : [
      reply && S.ai.text ? '<button type="button" class="tg-btn primary" data-ai-action="use">✍ Qoralamaga qo\'yish</button>' : "",
      S.ai.text ? '<button type="button" class="tg-btn" data-ai-action="copy">📋 Nusxalash</button>' : "",
      `<button type="button" class="tg-btn" data-ai-action="retry">↻ Qayta</button>`,
    ].join("");
    card.innerHTML = `<div class="tg-ai-head"><b>${title}</b><span>${esc(S.currentName)}</span><button type="button" class="tg-icon-btn" data-ai-action="close" title="Yopish">✕</button></div>${body}<div class="tg-ai-actions">${actions}<small>AI faqat matn taklif qiladi. Yuborish baribir ✅ tasdiq bilan.</small></div>`;
  }

  async function runAssist(mode) {
    closePopovers();
    if (S.mode !== "telegram" || !S.currentPeer) return showToast("Avval Telegram suhbatini tanlang.", "warn");
    if (S.ai.busy) return;
    const peer = String(S.currentPeer);
    S.ai = { busy: true, mode: mode === "reply" ? "reply" : "summary", text: "", error: "", peer };
    renderAiCard();
    const r = await apiCall("/api/account", "POST", { action: "assist", peer, mode: S.ai.mode });
    if (S.ai.peer !== peer) return;
    S.ai.busy = false;
    if (!r?.ok || !r.text) S.ai.error = r?.error || "AI javob bermadi. Dvigatel ulanganini tekshiring.";
    else S.ai.text = String(r.text);
    renderAiCard();
  }

  function aiAction(action) {
    if (action === "close") return closeAiCard();
    if (action === "retry") return runAssist(S.ai.mode);
    if (action === "copy") return copyText(S.ai.text, "AI matni nusxalandi");
    if (action === "use") {
      const input = el("accountMessageInput");
      if (input) { input.value = S.ai.text; autoGrow(); input.focus?.(); }
      closeAiCard();
      showToast("Taklif qoralamaga qo'yildi. Tahrirlab, Enter bosing.", "info");
    }
  }

  // ---------- Qidiruv ----------
  function setSearchOpen(open, focus = true) {
    S.searchOpen = !!open;
    setHidden("accountMessageSearchBar", !S.searchOpen);
    el("btnAccountSearchToggle")?.classList.toggle("active", S.searchOpen);
    if (S.searchOpen && focus) { const input = el("accountMessageSearch"); input?.focus?.(); input?.select?.(); }
  }

  function closeSearch() {
    const had = !!S.messageQuery;
    setSearchOpen(false);
    if (had && S.currentPeer) openDialog(S.currentPeer, S.currentName, "");
  }

  // ---------- Fayllar, media studio, stories, so'rovnoma, kontakt, joylashuv ----------
  async function attachFile() {
    closePopovers();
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
      } catch { /* ko'rinish ixtiyoriy; fayl relay papkada */ }
    }
    clearAttachment(true);
    S.attachment = { file: r.file, name: r.name, size: Number(r.size) || 0, kind, mime: r.mime || "", previewUrl };
    updateContextBars();
    setText("accountLiveStatus", "Fayl tayyor: yuborishda ✅ tasdiq so'raladi");
    return S.attachment;
  }

  async function openMediaStudio() {
    closePopovers();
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
        setText("accountLiveStatus", "Media Studio natijasi tayyor: yuborishda ✅ tasdiq so'raladi");
      },
    });
  }

  function clearStoryAttachment(release = true) {
    const old = S.storyAttachment; S.storyAttachment = null;
    setText("accountStoryAttachmentText", "");
    if (release && old?.file && window.desktopAPI?.accountRelease) {
      try { Promise.resolve(window.desktopAPI.accountRelease(old.file)).catch(() => {}); } catch { /* tozalash */ }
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
    if (!rows.length) return '<div class="account-empty">Hozircha istoriya yo\'q.</div>';
    return rows.map((story) => {
      const id = String(story.id || "");
      const actions = [["views", "👁 Ko'rishlar"], ["edit", "✏ Tahrirlash"], ["delete", "🗑 O'chirish"], ["repost", "↗ Repost"], ["reaction", "😊 Reaksiya"]];
      return `<div class="account-context-bar tg-story-row"><span><b>#${esc(id)}</b> ${esc(story.caption || story.media_kind || "Istoriya")} · ${esc(fmtTime(story.date))} · ${esc(story.views_count || 0)} ko'rish</span><span class="tg-story-actions">${actions.map(([action, label]) => `<button type="button" class="account-message-action" data-story-action="${action}" data-story-id="${esc(id)}">${esc(label)}</button>`).join("")}</span></div>`;
    }).join("");
  }

  async function openStories() {
    closePopovers();
    const r = await apiCall("/api/live", "POST", { action: "stories", peer: "me", source: "desktop", confirm: false });
    if (!r?.ok) return showToast(r?.error || "Istoriyalar yuklanmadi", "error");
    S.storyRows = Array.isArray(r.stories) ? r.stories : [];
    const attachment = S.storyAttachment ? `📎 ${esc(S.storyAttachment.name)}` : "Fayl tanlanmagan";
    openModal("Mening istoriyalarim", `
      <div id="accountStoryList">${storyRowsHtml(S.storyRows)}</div>
      <label>Istoriya izohi <input id="accountStoryCaption" maxlength="2048" placeholder="Istoriya izohi"></label>
      <label>Kimlarga ko'rinsin? <input id="accountStoryPrivacy" value="contacts" placeholder="contacts / all / close_friends"></label>
      <button type="button" class="btn small" id="btnAccountStoryAttach">📎 Istoriya uchun fayl tanlash</button>
      <span id="accountStoryAttachmentText" class="account-modal-note">${attachment}</span>
      <p class="account-modal-note">Yaratish uchun fayl tanlang va «Davom etish» → ✅ tasdiqni bosing. Standart: faqat kontaktlar.</p>`,
    () => {
      if (!S.storyAttachment) throw new Error("Avval istoriya uchun rasm/video fayl tanlang.");
      const caption = modalValue("accountStoryCaption").trim();
      const privacy = modalValue("accountStoryPrivacy").trim() || "contacts";
      queueLive("story_send", { peer: "me", file: S.storyAttachment.file, caption, privacy }, `Istoriya: ${caption || S.storyAttachment.name}`);
    });
    el("btnAccountStoryAttach")?.addEventListener("click", attachStoryFile);
  }

  async function openStoryAction(action, id) {
    const story = S.storyRows.find((row) => String(row.id) === String(id));
    if (action === "views") {
      const r = await apiCall("/api/live", "POST", { action: "story_views", storyId: id, source: "desktop", confirm: false });
      if (!r?.ok) return showToast(r?.error || "Ko'rishlar yuklanmadi", "error");
      const box = el("accountStoryList");
      if (box) box.innerHTML = `<div class="account-context-bar"><b>#${esc(id)} ko'rishlari: ${esc(r.count || 0)}</b></div>` + (r.views || []).map((v) => `<div class="account-context-bar"><span>Foydalanuvchi #${esc(v.user_id)} · ${esc(fmtTime(v.date))} ${esc(v.reaction || "")}</span></div>`).join("");
      return;
    }
    if (action === "edit") {
      openModal(`Istoriya #${id} tahrirlash`, `
        <label>Yangilangan izoh <input id="accountStoryEditCaption" maxlength="2048" value="${esc(story?.caption || "")}"></label>
        <label>Kimlarga ko'rinsin <input id="accountStoryEditPrivacy" value="${esc(story?.privacy || "contacts")}"></label>`,
      () => queueLive("story_edit", { peer: "me", storyId: id, caption: modalValue("accountStoryEditCaption").trim(), privacy: modalValue("accountStoryEditPrivacy").trim() || "contacts" }, `Istoriya tahriri: #${id}`));
      return;
    }
    if (action === "delete") return queueLive("story_delete", { peer: "me", storyId: id }, `Istoriyani o'chirish: #${id}`);
    if (action === "repost") {
      openModal(`Istoriya #${id} repost`, `
        <label>Manba akkaunt @username yoki ID <input id="accountStoryRepostPeer" placeholder="@username yoki ID"></label>
        <label>Izoh <input id="accountStoryRepostCaption" maxlength="2048"></label>
        <label>Kimlarga ko'rinsin <input id="accountStoryRepostPrivacy" value="contacts"></label>`,
      () => {
        const fromPeer = requirePeer(modalValue("accountStoryRepostPeer"));
        queueLive("story_repost", { peer: "me", fromPeer, storyId: id, caption: modalValue("accountStoryRepostCaption").trim(), privacy: modalValue("accountStoryRepostPrivacy").trim() || "contacts" }, `Repost: #${id}`);
      });
      return;
    }
    if (action === "reaction") {
      openModal(`Istoriya #${id} reaksiyasi`, `<label>Emoji <input id="accountStoryReaction" value="👍" maxlength="64"></label>`,
      () => queueLive("story_reaction", { peer: "me", storyId: id, reaction: modalValue("accountStoryReaction") }, `Istoriya reaksiyasi: #${id}`));
    }
  }

  function openPoll() {
    closePopovers();
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    openModal("So'rovnoma yaratish", `
      <label>Savol <input id="accountLiveQuestion" maxlength="300" placeholder="Savolni yozing"></label>
      <label>Variantlar (har biri yangi qatorda) <textarea id="accountLiveOptions" placeholder="Ha\nYo'q"></textarea></label>
      <label class="account-check"><input type="checkbox" id="accountLiveMultiple"> Bir nechta variantni tanlash mumkin</label>`,
    () => {
      const question = modalValue("accountLiveQuestion").trim();
      const options = modalValue("accountLiveOptions").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      if (!question || options.length < 2) throw new Error("Savol va kamida 2 ta variant kiriting.");
      queueLive("poll", { peer: S.currentPeer, question, options, multiple_choice: !!el("accountLiveMultiple")?.checked }, `So'rovnoma: ${question}`);
    });
  }

  function openContact() {
    closePopovers();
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
    closePopovers();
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

  // ---------- Ovozli xabar ----------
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
      try { voice.recorder.stop(); } catch { /* allaqachon to'xtagan */ }
    }
    voice.stream?.getTracks().forEach((track) => track.stop());
    if (release && voice.url) { try { URL.revokeObjectURL(voice.url); } catch { /* allaqachon */ } }
    S.voice = { recorder: null, stream: null, chunks: [], blob: null, url: "", recording: false, timer: null, startedAt: 0, cancelled: false };
    setHidden("accountVoiceBar", true);
    setText("accountVoiceStatus", "");
    el("btnAccountVoice")?.classList.toggle("recording", false);
  }

  function stopVoiceRecording() {
    if (!S.voice.recording) return;
    S.voice.recording = false;
    if (S.voice.timer) clearInterval(S.voice.timer);
    el("btnAccountVoice")?.classList.toggle("recording", false);
    setText("accountVoiceStatus", "Ovoz tayyorlanmoqda...");
    try { S.voice.recorder?.stop(); } catch (e) { showToast(e.message || "Ovoz to'xtatilmadi", "error"); }
  }

  function cancelVoiceRecording() {
    S.voice.cancelled = true;
    resetVoice(true);
    showToast("Ovoz yozish bekor qilindi.", "info");
  }

  async function stageRecordedVoice(voice, blob) {
    if (!window.desktopAPI?.accountStageAudio) throw new Error("Audio saqlash API mavjud emas");
    const dataUrl = await blobDataUrl(blob);
    if (S.voice !== voice) return;
    const staged = await window.desktopAPI.accountStageAudio(dataUrl);
    if (!staged?.ok) throw new Error(staged?.error || "Ovoz saqlanmadi");
    if (S.voice !== voice) { await window.desktopAPI.accountRelease?.(staged.file); return; }
    clearAttachment(true);
    S.attachment = {
      file: staged.file, name: staged.name || `voice-${Date.now()}.webm`, size: Number(staged.size) || blob.size,
      kind: "voice", mime: staged.mime || blob.type || "audio/webm", previewUrl: voice.url,
    };
    updateContextBars();
    setText("accountLiveStatus", "Ovoz tayyor: yuborishda ✅ tasdiq so'raladi");
    setText("accountVoiceStatus", "Ovoz tayyor. Matnga o'girilmoqda...");
    try {
      const stt = await apiCall("/api/stt", "POST", { audioBase64: dataUrl.split(",")[1] || "", mime: blob.type || "audio/webm" });
      if (S.voice !== voice) return;
      if (stt?.ok && stt.text) {
        const input = el("accountMessageInput");
        if (input && !input.value.trim()) { input.value = stt.text; autoGrow(); }
        setText("accountLiveStatus", "Ovoz va matni tayyor: ✅ tasdiqdan keyin yuboriladi");
      } else {
        setText("accountLiveStatus", "Ovoz tayyor (matnga o'girish mavjud emas): ✅ bilan yuborishingiz mumkin");
      }
    } catch {
      setText("accountLiveStatus", "Ovoz tayyor (matnga o'girish mavjud emas): ✅ bilan yuborishingiz mumkin");
    }
  }

  async function toggleVoiceRecording() {
    if (S.voice.recording) return stopVoiceRecording();
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return showToast("Bu qurilmada mikrofon yozish qo'llab-quvvatlanmaydi.", "error");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const supported = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((type) => MediaRecorder.isTypeSupported?.(type));
      const recorder = supported ? new MediaRecorder(stream, { mimeType: supported }) : new MediaRecorder(stream);
      const voice = { recorder, stream, chunks: [], blob: null, url: "", recording: true, timer: null, startedAt: Date.now(), cancelled: false };
      S.voice = voice;
      recorder.ondataavailable = (event) => { if (event.data?.size) voice.chunks.push(event.data); };
      recorder.onerror = () => { showToast("Mikrofon yozish xatosi.", "error"); resetVoice(true); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (voice.timer) clearInterval(voice.timer);
        if (voice.cancelled) return;
        const blob = new Blob(voice.chunks, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) return showToast("Ovoz bo'sh yozildi.", "warn");
        voice.blob = blob; voice.url = URL.createObjectURL(blob); voice.recording = false;
        setHidden("accountVoiceBar", true);
        try { await stageRecordedVoice(voice, blob); }
        catch (e) { showToast(e.message || "Ovozni saqlashda xato", "error"); setText("accountLiveStatus", "Ovoz saqlanmadi. Qayta yozib ko'ring."); }
      };
      clearAttachment(true);
      recorder.start(1000);
      setHidden("accountVoiceBar", false);
      el("btnAccountVoice")?.classList.toggle("recording", true);
      setText("accountVoiceStatus", "Ovoz yozilmoqda... 00:00 (maks 5 daqiqa)");
      voice.timer = setInterval(() => {
        const seconds = Math.floor((Date.now() - voice.startedAt) / 1000);
        setText("accountVoiceStatus", `Ovoz yozilmoqda... ${pad2(Math.floor(seconds / 60))}:${pad2(seconds % 60)}`);
        if (seconds >= 300) stopVoiceRecording();
      }, 1000);
    } catch (e) {
      stream?.getTracks().forEach((track) => track.stop());
      showToast(`Mikrofon xatosi: ${e.message}`, "error");
    }
  }

  // ---------- Media ko'rish / yuklab olish / tinglash ----------
  async function fetchAccountMedia(message) {
    const r = await apiCall("/api/account", "POST", { action: "media", peer: S.currentPeer, msgId: messageId(message) });
    if (!r?.ok || !r.dataUrl) throw new Error(r?.error || "Media yuklanmadi");
    return r;
  }

  function closeMediaPreview() {
    S.mediaRequest += 1;
    setHidden("accountMediaModal", true);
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
      const file = document.createElement("div"); file.className = "account-media-file"; file.textContent = `📄 Fayl tayyor: ${result.name || "telegram-media"}`; box.appendChild(file);
    }
    setText("accountMediaMeta", `${result.name || "telegram-media"} · ${mime} · ${formatSize(result.size) || "—"}`);
  }

  async function openMediaPreview(message) {
    if (isProtected(message)) return showToast("Maxfiy media ko'rsatilmaydi.", "warn");
    const request = ++S.mediaRequest;
    S.mediaPreview = null;
    setHidden("accountMediaModal", false);
    setText("accountMediaTitle", "Telegram media yuklanmoqda...");
    const box = el("accountMediaPreview"); if (box) box.innerHTML = '<span class="tg-spinner"></span>';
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
    if (!window.desktopAPI?.accountSaveMedia) return showToast("Saqlash API mavjud emas.", "error");
    try {
      const result = await window.desktopAPI.accountSaveMedia(S.mediaPreview.dataUrl, S.mediaPreview.name);
      if (result?.canceled) return showToast("Saqlash bekor qilindi.", "info");
      if (!result?.ok) throw new Error(result?.error || "Media saqlanmadi");
      showToast(`✅ Media saqlandi: ${result.name || result.path}`, "success");
    } catch (e) { showToast(e.message || "Media saqlanmadi", "error"); }
  }

  async function downloadMedia(message) {
    if (isProtected(message)) return showToast("Maxfiy media yuklab olinmaydi.", "warn");
    if (!window.desktopAPI?.accountSaveMedia) return showToast("Saqlash API mavjud emas.", "error");
    try {
      const result = await fetchAccountMedia(message);
      const saved = await window.desktopAPI.accountSaveMedia(result.dataUrl, result.name);
      if (saved?.canceled) return showToast("Yuklab olish bekor qilindi.", "info");
      if (!saved?.ok) throw new Error(saved?.error || "Media saqlanmadi");
      showToast(`✅ Yuklab olindi: ${saved.name || saved.path}`, "success");
    } catch (e) { showToast(e.message || "Yuklab bo'lmadi", "error"); }
  }

  async function playInline(id, button) {
    const m = S.messages.find((row) => messageId(row) === String(id));
    if (!m || isProtected(m)) return;
    const holder = button?.closest?.(".tg-audio");
    if (!holder) return;
    button.disabled = true; button.textContent = "⏳";
    try {
      const result = await fetchAccountMedia(m);
      if (!/^data:(audio|video)\//.test(String(result.dataUrl || "")) && !/^audio\/|^video\//.test(String(result.mime || ""))) throw new Error("Audio formati qo'llanmaydi");
      const audio = document.createElement("audio");
      audio.controls = true; audio.src = result.dataUrl; audio.className = "tg-audio-player";
      holder.replaceChildren(audio);
      audio.play?.().catch(() => {});
    } catch (e) {
      button.disabled = false; button.textContent = "▶";
      showToast(e.message || "Audio yuklanmadi", "error");
    }
  }

  async function jumpToMessage(id) {
    const find = () => [...(el("accountMessages")?.querySelectorAll("[data-message-id]") || [])].find((node) => node.dataset.messageId === String(id));
    let row = find();
    for (let i = 0; !row && i < 5 && S.hasMore && !S.messageQuery; i += 1) {
      if (!(await loadOlder())) break;
      row = find();
    }
    if (!row) return showToast("Bu xabar yuklangan oraliqda emas.", "info");
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.classList.add("tg-flash");
    setTimeout(() => row.classList.remove("tg-flash"), 1600);
  }

  // ---------- Klaviatura ----------
  function switchDialog(step) {
    const ids = [...(el("accountDialogList")?.querySelectorAll?.("[data-peer]") || [])];
    if (!ids.length) return;
    const index = ids.findIndex((node) => node.dataset.peer === String(S.currentPeer));
    const next = ids[Math.max(0, Math.min(ids.length - 1, index + step))];
    if (next && next.dataset.peer !== String(S.currentPeer)) { openDialog(next.dataset.peer, next.dataset.name); next.scrollIntoView?.({ block: "nearest" }); }
  }

  function onKeydown(event) {
    if (!S.active) return;
    const modalOpen = el("accountLiveModal")?.hidden === false || el("accountMediaModal")?.hidden === false || el("mediaStudioModal")?.hidden === false;
    if (event.key === "Escape") {
      if (modalOpen) return;
      const menu = el("accountContextMenu");
      if (menu && !menu.hidden) return closeContextMenu();
      if (POPOVERS.some(([id]) => el(id)?.hidden === false)) return closePopovers();
      if (S.pending) return hideConfirm();
      if (S.replyTo) return clearReply();
      if (S.searchOpen) return closeSearch();
      if (S.ai.mode) return closeAiCard();
      if (S.infoOpen) return toggleInfo(false);
      return;
    }
    if (modalOpen) return;
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && String(event.key).toLowerCase() === "f" && S.mode === "telegram" && S.currentPeer) {
      event.preventDefault();
      return setSearchOpen(true);
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      return switchDialog(event.key === "ArrowUp" ? -1 : 1);
    }
  }

  // ---------- Hodisalar ----------
  function bind() {
    if (S.ready) return;
    S.ready = true;
    el("btnAccountRefresh")?.addEventListener("click", refreshAccount);
    el("btnAccountNewChat")?.addEventListener("click", openNewChat);
    el("btnAccountNewChatToggle")?.addEventListener("click", () => {
      const row = el("accountNewChatRow"); if (!row) return;
      row.hidden = !row.hidden;
      if (!row.hidden) el("accountNewPeer")?.focus?.();
    });
    el("accountNewPeer")?.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); openNewChat(); } });
    el("accountDialogSearch")?.addEventListener("input", () => renderDialogList());
    el("accountDialogSearch")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        const first = el("accountDialogList")?.querySelector?.("[data-peer]");
        if (first) openDialog(first.dataset.peer, first.dataset.name);
      } else if (event.key === "Escape" && event.target.value) { event.stopPropagation(); event.target.value = ""; renderDialogList(); }
    });
    el("accountFolders")?.addEventListener("click", (event) => {
      const tab = event.target.closest("[data-folder]");
      if (!tab) return;
      S.folder = tab.dataset.folder;
      renderDialogList({ force: true });
      el("accountDialogList")?.scrollTo?.({ top: 0 });
    });
    el("accountDialogList")?.addEventListener("click", (event) => {
      const item = event.target.closest(".account-dialog-item");
      if (item) openDialog(item.dataset.peer, item.dataset.name);
    });
    const messages = el("accountMessages");
    messages?.addEventListener("click", (event) => {
      const link = event.target.closest("[data-external]");
      if (link) {
        event.preventDefault();
        const url = link.dataset.external;
        if (/^https?:\/\//i.test(url)) (window.desktopAPI?.openExternal ? window.desktopAPI.openExternal(url) : window.open?.(url, "_blank", "noopener"));
        return;
      }
      const jump = event.target.closest("[data-jump-to]");
      if (jump) return jumpToMessage(jump.dataset.jumpTo);
      const react = event.target.closest("[data-react]");
      if (react) return quickReact(react.dataset.msgId, react.dataset.react);
      const play = event.target.closest("[data-play-media]");
      if (play) return playInline(play.dataset.playMedia, play);
      const media = event.target.closest("[data-open-media]");
      if (media) {
        const m = S.messages.find((row) => messageId(row) === media.dataset.openMedia);
        if (m) return openMediaPreview(m);
      }
      const button = event.target.closest("[data-live-action]");
      if (button) {
        if (button.dataset.liveAction === "quick-react" || button.dataset.liveAction === "more") {
          event.stopPropagation();
          return openContextMenu(button.dataset.msgId, { clientX: event.clientX, clientY: event.clientY });
        }
        return openMessageAction(button.dataset.liveAction, button.dataset.msgId);
      }
    });
    messages?.addEventListener("dblclick", (event) => {
      if (S.mode !== "telegram" || event.target.closest("button, a, .tg-text")) return;
      const row = event.target.closest("[data-message-id]");
      if (row) openMessageAction("reply", row.dataset.messageId);
    });
    messages?.addEventListener("contextmenu", (event) => {
      if (S.mode !== "telegram") return;
      const row = event.target.closest("[data-message-id]");
      if (!row) return;
      const selected = typeof window.getSelection === "function" ? String(window.getSelection() || "") : "";
      if (selected && event.target.closest(".tg-text")) return; // tanlangan matn uchun tizim menyusi
      event.preventDefault();
      openContextMenu(row.dataset.messageId, event);
    });
    let scrollQueued = false;
    messages?.addEventListener("scroll", () => {
      if (scrollQueued) return;
      scrollQueued = true;
      const run = () => {
        scrollQueued = false;
        closeContextMenu();
        updateFab();
        if (messages.scrollTop < 140 && S.hasMore && !S.loadingOlder) loadOlder();
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(run); else run();
    }, { passive: true });
    el("btnAccountScrollDown")?.addEventListener("click", () => {
      const box = el("accountMessages"); if (!box) return;
      box.scrollTo ? box.scrollTo({ top: box.scrollHeight, behavior: "smooth" }) : (box.scrollTop = box.scrollHeight);
      S.newCount = 0; updateFab();
    });
    el("accountPinnedBar")?.addEventListener("click", () => {
      const bar = el("accountPinnedBar");
      if (!bar?.dataset.jumpTo) return;
      jumpToMessage(bar.dataset.jumpTo);
      S.pinnedIndex += 1;
      if (S.pinnedIndex >= S.messages.filter((m) => m.pinned).length) S.pinnedIndex = 0;
      renderPinned();
    });
    el("accountContextMenu")?.addEventListener("click", (event) => {
      const quick = event.target.closest("[data-quick-react]");
      if (quick) return quickReact(quick.dataset.msgId, quick.dataset.quickReact);
      const item = event.target.closest("[data-live-action]");
      if (item) openMessageAction(item.dataset.liveAction, item.dataset.msgId);
    });
    el("btnAccountSearchToggle")?.addEventListener("click", () => (S.searchOpen ? closeSearch() : setSearchOpen(true)));
    el("btnAccountMessageSearch")?.addEventListener("click", () => openDialog(S.currentPeer, S.currentName, el("accountMessageSearch")?.value || ""));
    el("accountMessageSearch")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); openDialog(S.currentPeer, S.currentName, event.target.value || ""); }
    });
    el("btnAccountMessageSearchClear")?.addEventListener("click", closeSearch);
    el("btnAccountInfoToggle")?.addEventListener("click", () => toggleInfo());
    el("accountChatHeadInfo")?.addEventListener("click", () => { if (S.mode === "telegram" && S.currentPeer) toggleInfo(); });
    el("btnAccountInfoClose")?.addEventListener("click", () => toggleInfo(false));
    el("accountInfoBody")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-info-action]");
      if (!button) return;
      const action = button.dataset.infoAction;
      const d = currentDialog();
      if (action === "search") setSearchOpen(true);
      else if (action === "summary" || action === "reply") runAssist(action);
      else if (action === "copy-username" && d?.username) copyText(`@${d.username}`, "Username nusxalandi");
      else if (action === "open-web" && d?.username && /^[A-Za-z0-9_]{3,40}$/.test(d.username)) window.desktopAPI?.openExternal?.(`https://t.me/${d.username}`);
    });
    el("btnAccountAiMenu")?.addEventListener("click", (event) => { event.stopPropagation(); togglePopover("accountAiMenu"); });
    el("accountAiMenu")?.addEventListener("click", (event) => {
      const item = event.target.closest("[data-ai-mode]");
      if (item) runAssist(item.dataset.aiMode);
    });
    el("accountAiCard")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-ai-action]");
      if (button) aiAction(button.dataset.aiAction);
    });
    el("btnAccountAttachMenu")?.addEventListener("click", (event) => { event.stopPropagation(); togglePopover("accountLiveToolbar"); });
    el("btnAccountEmoji")?.addEventListener("click", (event) => { event.stopPropagation(); togglePopover("accountEmojiPanel"); });
    el("accountEmojiPanel")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-emoji]");
      if (button) insertAtCursor(button.dataset.emoji);
    });
    el("accountScheduleInput")?.addEventListener("change", updateScheduleChip);
    el("accountScheduleChip")?.addEventListener("click", (event) => {
      if (!event.target.closest("#btnAccountScheduleClear")) return;
      const input = el("accountScheduleInput"); if (input) input.value = "";
      updateScheduleChip();
    });
    el("btnAccountVoice")?.addEventListener("click", toggleVoiceRecording);
    el("btnAccountVoiceStop")?.addEventListener("click", stopVoiceRecording);
    el("btnAccountVoiceCancel")?.addEventListener("click", cancelVoiceRecording);
    el("btnAccountTelegramMode")?.addEventListener("click", () => setMode("telegram"));
    el("btnAccountAgentMode")?.addEventListener("click", () => setMode("agent"));
    el("btnAccountSend")?.addEventListener("click", requestSend);
    el("btnAccountConfirmSend")?.addEventListener("click", confirmSend);
    el("btnAccountCancelSend")?.addEventListener("click", hideConfirm);
    const input = el("accountMessageInput");
    input?.addEventListener("input", () => {
      autoGrow();
      if (S.pending && !S.pending.live) hideConfirm(); // matn o'zgarsa eski tasdiq bekor
    });
    input?.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); requestSend(); return; }
      if (event.key === "ArrowUp" && !input.value && S.mode === "telegram") {
        const own = [...S.messages].reverse().find((m) => m.out && m.text && !isProtected(m));
        if (own) { event.preventDefault(); openMessageAction("edit", messageId(own)); }
      }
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
      if (button) openStoryAction(button.dataset.storyAction, button.dataset.storyId).catch((e) => showToast(e.message || "Istoriya amali xatosi", "error"));
    });
    el("accountLiveFields")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.tagName === "INPUT") { event.preventDefault(); el("btnAccountLiveApply")?.click(); }
    });
    el("accountLiveModal")?.addEventListener("click", (event) => { if (event.target === el("accountLiveModal")) closeModal(); });
    el("btnAccountMediaClose")?.addEventListener("click", closeMediaPreview);
    el("btnAccountMediaCancel")?.addEventListener("click", closeMediaPreview);
    el("btnAccountMediaDownload")?.addEventListener("click", saveCurrentMedia);
    el("accountMediaModal")?.addEventListener("click", (event) => { if (event.target === el("accountMediaModal")) closeMediaPreview(); });
    if (docOk) {
      document.addEventListener("keydown", onKeydown);
      document.addEventListener("click", (event) => {
        if (!S.active) return;
        if (!event.target.closest?.(".tg-pop-wrap")) closePopovers();
        if (!event.target.closest?.("#accountContextMenu")) closeContextMenu();
      });
      document.addEventListener("visibilitychange", () => { if (!document.hidden && S.active && S.mode === "telegram") pollLive(); });
    }
  }

  async function activate() {
    bind();
    S.active = true;
    if (!S.agentHistory.length) S.agentHistory.push({ role: "model", text: "Assalomu alaykum! Men Makhsudov agents AI agentiman. Savol yoki topshiriq yozing.", name: "AI Agent", date: Math.floor(Date.now() / 1000) });
    setMode(S.mode);
    await loadDialogs();
    startLivePolling();
  }
  function deactivate() {
    S.active = false;
    stopLivePolling();
    connection(S.connected);
    if (S.voice.recording) cancelVoiceRecording(); else resetVoice(false);
    closeMediaPreview(); hideConfirm(); closeModal(); closePopovers(); closeContextMenu();
  }

  window.AccountChat = { activate, deactivate, loadDialogs, openDialog, setMode, refreshLive: pollLive };
})();

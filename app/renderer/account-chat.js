/* Telegram Akkaunt 2.0: Telegram uslubidagi desktop chat.
   Ghost rejim: o'qish xabarni «o'qilgan» qilmaydi. Yuborish faqat egasi Enter/tugmani bosganda (xohlasa qo'shimcha tasdiq bilan, AccountOutbox).
   Maxfiy (TTL / view-once / noforwards) media hech qachon ko'rsatilmaydi, yuklanmaydi va forward qilinmaydi. */
(() => {
  const S = {
    ready: false, active: false, mode: "telegram", accountId: window.AccountManager?.selectedId?.() || "primary", dialogs: [], currentPeer: null,
    currentName: "", messages: [], agentHistory: [], agentDraft: "", agentJobsTimer: null, agentJobsPolling: false, pending: null, loading: false,
    replyTo: 0, replyName: "", replyText: "", replyProtected: false,
    attachment: null, storyAttachment: null, storyRows: [], modalApply: null,
    messageQuery: "", mediaPreview: null, mediaRequest: 0, dialogRequest: 0, messageRevision: 0, messagesRequest: 0, composerRevision: 0,
    liveTimer: null, liveGeneration: 0, liveRequest: 0, liveRequestSeq: 0, connected: false,
    voice: { recorder: null, stream: null, chunks: [], blob: null, url: "", recording: false, timer: null, startedAt: 0, cancelled: false },
    // 2.0
    tick: 0, folder: "all", dialogFilter: "all", dialogOrder: "recent", foldersHtml: "", dialogsSig: "", messagesSig: "", hasMore: true, loadingOlder: false,
    unreadFromId: "", newCount: 0, infoOpen: false, searchOpen: false, agentBusy: false,
    avatarOff: false, thumbOff: false, thumbConfirmed: false, pinnedIndex: 0, ctxMsgId: "",
    selected: new Set(), selectMode: false,
    ai: { busy: false, mode: "", text: "", error: "", peer: "" }, drafts: new Map(), lastKeyAt: 0,
    account: null, accountStatusLoaded: false, accountStatusError: "", statusRequest: 0, aiRequest: 0, lastSync: 0, dialogsLoaded: false,
    links: { account: null, dialogs: null, messages: null }, linkReasons: { account: "", dialogs: "", messages: "" }, connectionReason: "",
    dialogsLoadRequest: 0, dialogsPollRequest: 0, polledAt: 0,
    chatCache: new Map(), shown: { peer: "", ids: new Set(), max: 0 }, edit: null,
  };
  const READ_LIMIT = 60;
  const OLDER_LIMIT = 40;
  const COMPOSER_LIMIT = 4096;
  const QUICK_REACTIONS = ["👍", "❤", "🔥", "🤣", "😱", "😢", "🙏", "👏"];
  const EMOJIS = "😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😜 🤪 🤗 🤔 🤨 😐 😏 😒 🙄 😬 😌 😔 😴 😷 🤒 🤯 🥳 😎 🤓 😕 😟 😮 😲 😳 🥺 😢 😭 😱 😤 😡 🤬 👍 👎 👌 ✌️ 🤝 🙏 👏 💪 👀 🙌 🤞 👋 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 💯 🔥 ✨ ⭐ 🎉 🎁 ✅ ❌ ⚠️ 📌 📎 📷 🎤 ☕ 🍀 🌙 ☀️ 🚀 💡 📅 ⏰ 💰".split(" ");
  const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
  const WEEKDAYS = ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"];
  const KINDS = {
    "rasm": ["image", "Rasm"], "video": ["video", "Video"], "ovozli xabar": ["mic", "Ovozli xabar"], "dumaloq video": ["camera", "Dumaloq video"],
    "gif": ["gif", "GIF"], "stiker": ["sticker", "Stiker"], "audio": ["music", "Audio"], "fayl": ["doc", "Fayl"],
    "joylashuv": ["pin", "Joylashuv"], "kontakt": ["user", "Kontakt"], "so'rovnoma": ["chart", "So'rovnoma"], "vazifalar": ["tasks", "Vazifalar"],
    "qo'ng'iroq": ["phone", "Qo'ng'iroq"], "video qo'ng'iroq": ["video", "Video qo'ng'iroq"], "xizmat xabari": ["info", "Xizmat xabari"],
  };
  const VISUAL_KINDS = new Set(["rasm", "video", "gif", "dumaloq video", "stiker"]);
  const DOWNLOADABLE = new Set(["rasm", "video", "gif", "dumaloq video", "stiker", "ovozli xabar", "audio", "fayl"]);
  const FOLDERS = [
    ["all", "Hammasi", (d) => !d.archived],
    ["private", "Shaxsiy", (d) => !d.archived && d.is_user && !d.is_bot],
    ["groups", "Guruhlar", (d) => !d.archived && d.is_group],
    ["channels", "Kanallar", (d) => !d.archived && d.is_channel && !d.is_group],
    ["bots", "Botlar", (d) => !d.archived && d.is_bot],
    ["unread", "O'qilmagan", (d) => !d.archived && (Number(d.unread) > 0 || Number(d.mentions) > 0 || d.unread_mark === true)],
    ["archive", "Arxiv", (d) => !!d.archived],
  ];
  const FOLDER_ICONS = { all: "chat", private: "user", groups: "users", channels: "volume", bots: "bot", unread: "bell", archive: "archive" };

  const el = (id) => document.getElementById(id);
  const esc = (value) => escapeHtml(String(value ?? ""));
  const ico = (name) => window.AccountKit?.ico?.(name, "sm") || "";
  const MD = () => window.AccountMedia;
  const hasIO = typeof IntersectionObserver === "function";
  const docOk = typeof document !== "undefined" && typeof document.addEventListener === "function";
  const setText = (id, value) => { const node = el(id); const text = String(value ?? ""); if (node && node.textContent !== text) node.textContent = text; };
  const setHidden = (id, hidden) => { const node = el(id); if (node) node.hidden = !!hidden; };
  const messageId = (m) => String(m?.msg_id ?? m?.id ?? "");
  const toMs = (value) => { const n = Number(value || 0); return n ? (n < 1e12 ? n * 1000 : n) : 0; };
  const pad2 = (n) => String(n).padStart(2, "0");
  const hhmm = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const fullDate = (ms) => { const d = new Date(ms); return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${hhmm(ms)}`; };
  const fmtTime = (value) => { const ms = toMs(value); return ms ? fullDate(ms) : ""; };
  const kindInfo = (kind) => KINDS[String(kind || "").toLowerCase()] || ["paperclip", String(kind || "Media")];
  const formatSize = (bytes) => {
    const n = Number(bytes || 0);
    if (!n) return "";
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  };
  const safeImage = (value) => (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(value || "")) ? String(value) : "");
  const isProtected = (m) => !!m && (m.protected === true || m.view_once === true || Number(m.ttl || 0) > 0 || Number(m.ttl_period || 0) > 0 || Number(m.media_ttl || 0) > 0 || m.noforwards === true);
  // 4.5 qo'shimchalari (account-plus.js) ixtiyoriy: fayl yuklanmasa chat eskicha ishlaydi.
  const plus = (name, ...args) => window.AccountPlus?.[name]?.(...args);
  // Darhol yuborish navbati (account-outbox.js). Yuklanmasa har bir yuborish eskicha tasdiq so'raydi.
  const outbox = () => window.AccountOutbox;
  const direct = () => outbox()?.confirmOn?.() === false;
  const currentDialog = () => S.dialogs.find((d) => String(d.id) === String(S.currentPeer)) || plus("dialogFor", S.currentPeer) || null;
  const draftKey = (peer) => `${S.accountId}:${String(peer ?? "")}`;
  const serverDraft = (peer) => String(S.dialogs.find((d) => String(d.id) === String(peer))?.draft || "");
  /** Shu oynadagi qoralama ustun; bo'lmasa boshqa qurilmada yozilgani (Telegramdan) ko'rinadi. */
  const draftText = (peer) => S.drafts.get(draftKey(peer)) ?? serverDraft(peer);
  function keepDraft(peer, text) {
    const value = String(text || "");
    if (value.trim()) S.drafts.set(draftKey(peer), value);
    else if (serverDraft(peer)) S.drafts.set(draftKey(peer), "");
    else S.drafts.delete(draftKey(peer));
  }
  function updateDialogDraft(text) {
    if (S.mode !== "telegram" || !S.currentPeer) return;
    keepDraft(S.currentPeer, text);
    if (S.dialogFilter === "drafts") renderDialogList();
    else renderAccountOverview();
  }
  const allFolders = () => { const own = plus("folderDefs") || []; return own.length ? [FOLDERS[0], ...own, ...FOLDERS.slice(1)] : FOLDERS; };

  function accountApi(endpoint, method, body = {}) {
    return apiCall(endpoint, method, { ...body, accountId: body.accountId || S.accountId });
  }

  function selectedIds() {
    return [...S.selected].filter((id) => S.messages.some((message) => messageId(message) === String(id)));
  }
  function updateSelectionBar() {
    const bar = el("accountSelectionBar");
    if (!bar) return;
    const ids = selectedIds();
    bar.hidden = !S.selectMode && !ids.length;
    setText("accountSelectionCount", String(ids.length));
    bar.querySelectorAll?.("[data-selection-action]")?.forEach?.((button) => {
      button.disabled = !ids.length && button.dataset.selectionAction !== "clear";
    });
  }
  function clearSelection() {
    S.selected.clear();
    S.selectMode = false;
    renderMessages({ force: true });
    updateSelectionBar();
  }
  function toggleSelection(id) {
    const key = String(id || "");
    if (!key) return;
    const ids = albumOf(key), on = ids.some((x) => S.selected.has(x));
    ids.forEach((x) => (on ? S.selected.delete(x) : S.selected.add(x)));
    S.selectMode = true;
    renderMessages({ force: true });
    updateSelectionBar();
  }
  function beginSelection(id) {
    const key = String(id || "");
    if (!key) return;
    S.selectMode = true;
    albumOf(key).forEach((x) => S.selected.add(x));
    renderMessages({ force: true });
    updateSelectionBar();
  }
  function messageLink(message) {
    const dialog = currentDialog();
    const id = messageId(message);
    if (!dialog || !id || !(dialog.is_channel || dialog.is_group)) return "";
    if (dialog.username && /^[A-Za-z0-9_]{3,32}$/.test(dialog.username)) return `https://t.me/${dialog.username}/${id}`;
    const raw = String(dialog.id || "");
    if (/^-100\d+$/.test(raw)) return `https://t.me/c/${raw.slice(4)}/${id}`;
    return "";
  }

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
  let avatarGeneration = 0;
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

  /** O'z rasmi almashganda: hamma joyda darhol yangisi (bo'sh url = olib tashlandi). */
  function setAvatar(peer, url) {
    const id = String(peer || ""); if (!/^-?\d+$/.test(id)) return;
    avatarCache.set(id, url || "");
    document.querySelectorAll(`[data-avatar-peer="${id}"] img`).forEach((img) => img.remove());
    if (url) paintAvatar(id, url);
  }

  function wantAvatar(peer) {
    const id = String(peer || "");
    if (S.avatarOff || !hasIO || !/^-?\d+$/.test(id) || avatarCache.has(id) || avatarPending.has(id)) return;
    avatarPending.add(id); avatarQueue.push(id); pumpAvatars();
  }

  function pumpAvatars() {
    while (avatarActive < 2 && avatarQueue.length) {
      const peer = avatarQueue.shift();
      const generation = avatarGeneration;
      avatarActive += 1;
      accountApi("/api/account", "POST", { action: "avatar", peer }).then((r) => {
        if (generation !== avatarGeneration) return;
        if (!r?.ok) {
          avatarCache.set(peer, "");
          if (/qo'llanmaydi|404|not found|not_implemented/i.test(String(r?.error || ""))) { S.avatarOff = true; avatarQueue.length = 0; }
          return;
        }
        const url = safeImage(r.dataUrl);
        avatarCache.set(peer, url);
        if (avatarCache.size > 400) avatarCache.delete(avatarCache.keys().next().value);
        if (url) paintAvatar(peer, url);
      }).catch(() => { if (generation === avatarGeneration) avatarCache.set(peer, ""); }).finally(() => {
        if (generation !== avatarGeneration) return;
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

  /** Guruhdagi yozuvchilar rasmi: alohida kuzatuvchi, ro'yxatdagi avatarlarni to'xtatmaydi. */
  let faceObserver = null;
  function observeFaces(root) {
    if (!hasIO || !root?.querySelectorAll || S.avatarOff) return;
    if (!faceObserver) faceObserver = new IntersectionObserver((entries) => entries.forEach((entry) => { if (entry.isIntersecting) { faceObserver.unobserve(entry.target); wantAvatar(entry.target.dataset.avatarPeer); } }), { rootMargin: "80px" });
    faceObserver.disconnect();
    root.querySelectorAll('.tg-face [data-photo="1"]').forEach((node) => faceObserver.observe(node));
  }

  /** Yuklanayotgan joyning «soyasi»: aylanadigan belgi o'rniga tayyor shakl. */
  function skeleton(kind) {
    if (kind === "list") return `<div class="tg-skel" aria-hidden="true">${[62, 78, 46, 70, 54, 82, 60, 48, 74].map((w) => `<div class="tg-skel-row"><i></i><span><b style="width:${w - 18}%"></b><b style="width:${w}%"></b></span></div>`).join("")}</div>`;
    return `<div class="tg-skel tg-skel-chat" aria-hidden="true">${[["in", 230, 44], ["in", 310, 62], ["out", 260, 44], ["in", 190, 44], ["out", 340, 80], ["out", 180, 44], ["in", 280, 62]].map(([side, w, hgt]) => `<i class="${side}" style="width:${w}px;height:${hgt}px"></i>`).join("")}</div>`;
  }

  // ---------- Chat ichidagi kichik rasmlar (thumbnail) ----------
  const thumbCache = new Map();
  const thumbQueue = [];
  const thumbPending = new Set();
  let thumbActive = 0;
  let thumbGeneration = 0;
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
    while (thumbActive < 8 && thumbQueue.length) {
      const key = thumbQueue.shift();
      const [peer, msgId] = key.split(":");
      if (peer !== String(S.currentPeer)) { thumbPending.delete(key); continue; }
      const generation = thumbGeneration;
      thumbActive += 1;
      accountApi("/api/account", "POST", { action: "media", peer, msgId, thumb: true }).then((r) => {
        if (generation !== thumbGeneration) return;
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
      }).catch(() => { if (generation === thumbGeneration) thumbCache.set(key, ""); }).finally(() => {
        if (generation !== thumbGeneration) return;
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

  // ---------- Ulanish holati va hisob overview'i ----------
  function unreadMessages(d) {
    // mentions unread_count ichidagi subset bo'lishi mumkin; qo'shmay, maksimalini olamiz.
    return Math.max(Number(d?.unread) || 0, Number(d?.mentions) || 0);
  }

  function unreadTotal() {
    return S.dialogs.reduce((sum, d) => sum + (!d.muted && !d.archived ? unreadMessages(d) : 0), 0);
  }

  const dialogFilters = {
    all: () => true,
    favorites: (d) => !!window.AccountShelf?.favorite(d.id),
    replies: (d) => d.is_user && !d.is_bot && !d.is_self && !d.last_out && d.date > 0 && String(d.id) !== "777000",
    muted: (d) => !!d.muted,
    reactions: (d) => Number(d.reactions_unread) > 0,
    unread: (d) => unreadMessages(d) > 0 || d.unread_mark === true,
    mentions: (d) => Number(d.mentions) > 0,
    pinned: (d) => !!d.pinned,
    drafts: (d) => !!draftText(d.id).trim(),
  };

  function setDialogFilter(filter, resetFolder = false) {
    if (!Object.hasOwn(dialogFilters, filter)) return;
    S.dialogFilter = filter;
    if (resetFolder) {
      S.folder = "all";
      const search = el("accountDialogSearch");
      if (search) search.value = "";
      if (S.mode === "agent") setMode("telegram");
    }
    renderDialogList();
    el("accountDialogList")?.scrollTo?.({ top: 0 });
  }

  function renderAccountOverview() {
    const status = S.account;
    const offline = !S.connected && Object.values(S.links).some((value) => value === false);
    const identity = status?.profile || status?.account || {};
    const registeredName = status?.account?.name || window.AccountManager?.accounts?.().find((a) => a.id === S.accountId)?.name || "";
    const name = String(identity.name || registeredName || "").trim();
    const username = String(identity.username || "").replace(/^@/, "").trim();
    setText("accountIdentityName", name || "Telegram hisobi");
    let meta = "Hisob holati tekshirilmoqda...";
    if (S.accountStatusLoaded && status?.hasSession === false && !S.connected) meta = "Hisob hali ulanmagan · Sozlamalar → Agent hisobi";
    else if (name || username) meta = `${name || "Telegram"}${username ? ` · @${username}` : ""}`;
    else if (S.connected) meta = "Telegram ulangan · Ghost rejim";
    else if (S.accountStatusError) meta = S.accountStatusError;
    else if (S.connectionReason) meta = S.connectionReason;
    else if (S.accountStatusLoaded) meta = status?.sidecar ? "Sidecar online · hisob tekshirilmoqda" : "Sidecar offline · qayta ulang";
    setText("accountIdentityMeta", meta);
    window.AccountLook?.me?.(identity.id || identity.user_id, name);
    const activeDialogs = S.dialogs.filter((d) => !d.archived).length;
    setText("accountMetricDialogs", S.dialogsLoaded ? String(activeDialogs) : "—");
    const unread = S.dialogs.reduce((sum, d) => sum + (!d.archived ? unreadMessages(d) : 0), 0);
    setText("accountMetricUnread", S.dialogsLoaded ? String(unread) : "—");
    const drafts = S.dialogs.filter((d) => !d.archived && dialogFilters.drafts(d)).length;
    setText("accountMetricDrafts", S.dialogsLoaded ? String(drafts) : "—");
    for (const button of el("accountOverview")?.querySelectorAll?.("[data-account-filter]") || []) {
      button.setAttribute("aria-pressed", String(S.mode === "telegram" && S.folder === "all" && button.dataset.accountFilter === S.dialogFilter));
    }
    const sync = el("accountSyncStatus");
    if (sync) {
      let syncText = "Hisob holati tekshirilmoqda";
      if (S.connected && S.lastSync) syncText = `Yangilandi · ${hhmm(S.lastSync)}`;
      else if (S.connected) syncText = "Ulanish faol";
      else if (S.accountStatusError) syncText = `Holat xatosi: ${String(S.accountStatusError).slice(0, 90)}`;
      else if (S.connectionReason) syncText = `Holat xatosi: ${String(S.connectionReason).slice(0, 90)}`;
      else if (S.accountStatusLoaded) syncText = "Sidecar offline · avtomatik qayta urinilyapti";
      setText("accountSyncStatus", syncText);
      sync.title = S.connected ? "Telegram sidecar va desktop sinxronlashi ishlamoqda" : (S.connectionReason || S.accountStatusError || "Telegram sidecar javob bermayapti");
      sync.classList.toggle("offline", offline);
      sync.parentElement?.classList.toggle("offline", offline);
    }
  }

  function errorText(value) {
    if (!value) return "";
    if (typeof value === "string") return value;
    return [value.error, value.message, value.code, value.kind, value.name].filter(Boolean).join(" ");
  }

  function isTransportError(value) {
    const kind = String(value?.kind || "").toLowerCase();
    if (["offline", "server", "timeout", "network", "disconnected"].includes(kind)) return true;
    return /econn|etimedout|enotfound|enetunreach|ehostunreach|getaddrinfo|fetch failed|network|offline|disconnected|reconnect|timed ?out|timeout|socket|http 50[23]|sidecar.*(?:offline|jawab bermayapti)|desktop api mavjud emas|ulanish uzildi|connection refused/i.test(errorText(value));
  }

  function renderConnection() {
    const live = S.connected && S.active && S.mode === "telegram";
    const chip = el("accountConnectionChip");
    if (chip) {
      setText("accountConnectionChip", S.connected ? (live ? "Onlayn · Live" : "Onlayn") : "Ulanmagan");
      chip.title = S.connected ? (live ? "Har 5 soniyada avtomatik yangilanadi (ghost rejim)" : "") : (S.connectionReason || "Telegram sidecar javob bermayapti");
      chip.classList.toggle("live", live);
      chip.classList.toggle("off", !S.connected);
    }
    const badge = el("navAccountBadge");
    if (badge) {
      const unread = unreadTotal();
      badge.style.display = S.connected ? "inline-flex" : "none";
      setText("navAccountBadge", unread ? (unread > 99 ? "99+" : String(unread)) : "Live");
      badge.title = unread ? `${unread} ta o'qilmagan xabar` : "Telegram hisob ulangan";
    }
    if (S.mode === "telegram" && S.currentPeer) setText("accountPeerChip", S.connected ? "Ghost" : "Oflayn");
    renderAccountOverview();
  }

  function connection(ok, reason = "", source = "messages") {
    if (!Object.prototype.hasOwnProperty.call(S.links, source)) source = "messages";
    const state = ok === null ? null : !!ok;
    S.links[source] = state;
    S.linkReasons[source] = state === true ? "" : String(reason || "Telegram sidecar javob bermayapti");
    const failed = Object.keys(S.links).find((key) => S.links[key] === false);
    S.connected = Object.values(S.links).some((value) => value === true) && !failed;
    S.connectionReason = failed ? S.linkReasons[failed] : "";
    if (S.connected) S.lastSync = Date.now();
    renderConnection();
  }

  function apiConnection(source, result) {
    if (!result) return;
    if (result.ok) return connection(true, "", source);
    if (isTransportError(result)) return connection(false, errorText(result), source);
    // Validation/privacy/blocked/flood javobi sidecar'ning ishlaganini isbotlaydi;
    // uni global ulanish uzilishi deb belgilamaymiz.
    connection(true, "", source);
  }

  function apiException(source, error) {
    if (isTransportError(error)) connection(false, errorText(error), source);
  }

  // ---------- Rejim (Telegram / AI Agent) ----------
  function setMode(mode) {
    let nextMode = mode === "agent" ? "agent" : "telegram";
    if (nextMode === "agent" && S.accountId !== "primary") {
      if (S.mode === "agent") nextMode = "telegram";
      else { showToast("AI agent faqat asosiy hisobda ishlaydi.", "warn"); return; }
    }
    const input = el("accountMessageInput");
    const changed = S.mode !== nextMode;
    if (changed && input) {
      if (S.mode === "agent") S.agentDraft = input.value;
      else if (S.currentPeer) keepDraft(S.currentPeer, input.value);
      input.value = nextMode === "agent" ? S.agentDraft : S.currentPeer ? draftText(S.currentPeer) : "";
    }
    S.mode = nextMode;
    if (changed) {
      S.messageRevision += 1;
      S.messagesRequest += 1;
      S.composerRevision += 1;
      hideConfirm();
    }
    const agent = S.mode === "agent";
    el("accountChatLayout")?.classList.toggle("agent-mode", agent);
    el("btnAccountTelegramMode")?.classList.toggle("active", !agent);
    el("btnAccountAgentMode")?.classList.toggle("active", agent);
    el("btnAccountTelegramMode")?.setAttribute?.("aria-selected", String(!agent));
    el("btnAccountAgentMode")?.setAttribute?.("aria-selected", String(agent));
    if (input) input.placeholder = agent ? "AI agentga savol yoki topshiriq yozing..." : "Xabar yozing...";
    autoGrow();
    const send = el("btnAccountSend");
    if (send) send.title = agent ? "Agentga yuborish (Enter)" : (outbox()?.confirmOn?.() ?? true) ? "Yuborish (Enter), avval tasdiq so'raladi" : "Yuborish (Enter)";
    closePopovers();
    if (agent) {
      stopLivePolling();
      if (recorder()?.active()) recorder().cancel();
      closeMediaPreview();
      hideConfirm(); closeModal();
      setHidden("accountReplyBar", true);
      setHidden("accountAttachmentBar", true);
      setHidden("accountPinnedBar", true);
      setHidden("btnAccountScrollDown", true);
      closeAiCard();
    } else {
      updateContextBars();
      if (S.active) startLivePolling();
    }
    scheduleAgentJobs();
    renderHeader();
    renderConnection();
    S.messagesSig = "";
    renderMessages();
  }

  // ---------- Suhbatlar ro'yxati ----------
  const readMessages = (body) => plus("readApi", body) || accountApi("/api/account", "POST", { action: "read", ...body });
  function folderRows(key, order = "recent") {
    const folder = allFolders().find(([k]) => k === key) || FOLDERS[0];
    return S.dialogs.filter(folder[2]).slice().sort((a, b) => {
      const byName = () => String(a.name || a.username || a.id).localeCompare(String(b.name || b.username || b.id), "uz");
      if (order === "name") return byName();
      if (order === "unread") {
        const unread = Math.max(unreadMessages(b), Number(!!b.unread_mark)) - Math.max(unreadMessages(a), Number(!!a.unread_mark));
        if (unread) return unread;
      }
      const pin = Number(!!b.pinned) - Number(!!a.pinned);
      if (pin) return pin;
      const date = (Number(b.date) || 0) - (Number(a.date) || 0);
      if (date) return date;
      return byName();
    });
  }

  function renderFolders() {
    const box = el("accountFolders");
    if (!box) return;
    const html = allFolders().map(([key, label, test]) => {
      const rows = S.dialogs.filter(test);
      if (key !== "all" && key !== S.folder && !rows.length) return "";
      const count = rows.reduce((sum, d) => sum + (!d.muted && (Number(d.unread) > 0 || Number(d.mentions) > 0) ? 1 : 0), 0);
      return `<button type="button" class="tg-folder${S.folder === key ? " active" : ""}" data-folder="${key}"${key.startsWith("f:") ? " data-raw-emoji" : ""} role="tab" aria-selected="${S.folder === key}" title="${esc(label)}"><span class="tg-folder-ico">${ico(FOLDER_ICONS[key] || "folder")}</span><span class="tg-folder-name">${esc(label)}</span>${count ? `<span class="tg-folder-count">${count > 99 ? "99+" : count}</span>` : ""}</button>`;
    }).join("");
    if (S.foldersHtml !== html) { box.innerHTML = html; S.foldersHtml = html; }
  }

  function highlightDialogName(value, query) {
    const raw = String(value || "");
    const needleText = String(query || "").trim();
    if (!needleText) return esc(raw);
    const needle = new RegExp(needleText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    let html = "";
    let last = 0;
    raw.replace(needle, (match, offset) => {
      html += `${esc(raw.slice(last, offset))}<mark>${esc(match)}</mark>`;
      last = offset + match.length;
      return match;
    });
    return html + esc(raw.slice(last));
  }

  function dialogPreview(d) {
    if (window.AccountShelf?.privateList()) return "Matn yashirilgan";
    const typing = plus("typing", d.id);
    if (typing) return `<span class="px-typing">${esc(typing)}</span>`;
    const draft = String(S.currentPeer) !== String(d.id) ? draftText(d.id) : "";
    if (draft) return `<span class="tg-draft">Qoralama:</span> ${esc(draft.replace(/\s+/g, " ").slice(0, 80))}`;
    const [icon, label] = d.last_kind ? kindInfo(d.last_kind) : ["", ""];
    const text = String(d.last || "").replace(/\s+/g, " ").trim();
    const you = d.last_out ? '<span class="tg-you">Siz:</span> ' : "";
    if (!text && !d.last_kind) return you || '<span class="tg-muted-text">Xabar yo\'q</span>';
    return `${you}${icon ? `<span class="tg-kind">${ico(icon)}${text ? "" : ` ${esc(label)}`}</span> ` : ""}${esc(text.slice(0, 120))}`;
  }

  function dialogsSignature(rows, query) {
    return [S.folder, query, S.currentPeer, rows.map((d) => [d.id, d.name, d.username, d.unread, d.mentions, d.muted, d.pinned, d.archived, d.date, d.last, d.last_out, d.last_kind, d.verified, d.has_photo ? 1 : 0, d.is_user ? 1 : 0, d.is_group ? 1 : 0, d.is_channel ? 1 : 0, d.is_bot ? 1 : 0, draftText(d.id), d.unread_mark ? 1 : 0, d.reactions_unread || 0, plus("typing", d.id) || "", plus("isOnline", d) ? 1 : 0].join("\u0001")).join("\u0002")].join("\u0003");
  }

  function renderDialogList({ force = false } = {}) {
    const box = el("accountDialogList");
    if (!box) return;
    if (S.folder !== "all" && !allFolders().some(([k]) => k === S.folder)) S.folder = "all";
    renderFolders();
    const filter = el("accountDialogFilter");
    if (filter) filter.value = S.dialogFilter;
    const query = (el("accountDialogSearch")?.value || "").trim().toLowerCase().replace(/^@/, "");
    const rows = folderRows(S.folder, S.dialogOrder).filter(dialogFilters[S.dialogFilter])
      .filter((d) => !query || [d.name, d.username, d.id].some((value) => String(value ?? "").toLowerCase().includes(query)));
    setText("accountDialogCount", S.dialogsLoaded ? String(rows.length) : "—");
    renderAccountOverview();
    const sig = JSON.stringify([S.dialogsLoaded, S.dialogFilter, S.dialogOrder, dialogsSignature(rows, query)]);
    if (!force && sig === S.dialogsSig) return;
    S.dialogsSig = sig;
    if (!rows.length) {
      const message = !S.dialogsLoaded ? (S.linkReasons.dialogs || "Suhbatlar yuklanmoqda…")
        : query ? `«${query}» bo‘yicha suhbat topilmadi.`
          : S.dialogFilter !== "all" ? "Filtrga mos suhbat yo‘q." : "Bu jildda suhbat yo‘q.";
      box.innerHTML = `<div class="account-empty tg-empty">${esc(message)}</div>`;
      return;
    }
    box.innerHTML = rows.map((d) => {
      const name = d.name || d.username || String(d.id);
      const active = String(d.id) === String(S.currentPeer);
      const unread = Number(d.unread) || 0;
      const badges = [
        window.AccountShelf?.favorite(d.id) ? '<span class="shelf-star" title="Sevimli suhbat">★</span>' : "",
        Number(d.mentions) > 0 ? '<span class="tg-badge tg-badge-mention" title="Sizni eslatishgan">@</span>' : "",
        unread ? `<span class="tg-badge${d.muted ? " muted" : ""}" title="${unread} ta o'qilmagan">${unread > 999 ? "999+" : unread}</span>` : "",
        Number(d.reactions_unread) > 0 ? `<span class="tg-badge tg-badge-mention" title="Xabaringizga yangi reaksiya">${ico("smile")}</span>` : "",
        !unread && d.unread_mark ? '<span class="tg-badge px-dot" title="O\'qilmagan deb belgilangan"></span>' : "",
        !unread && !Number(d.mentions) && d.pinned ? `<span class="tg-pin" title="Qadalgan">${ico("tack")}</span>` : "",
      ].join("");
      return `<button type="button" class="tg-dialog account-dialog-item${active ? " active" : ""}" data-peer="${esc(d.id)}" data-name="${esc(name)}" role="option" aria-selected="${active}">
        ${plus("isOnline", d) ? `<span class="px-ava">${avatarHtml(d.id, name, { photo: !!d.has_photo })}<i class="px-online" title="Onlayn"></i></span>` : avatarHtml(d.id, name, { photo: !!d.has_photo })}
        <span class="tg-dialog-body">
          <span class="tg-dialog-top"><span class="tg-dialog-name">${d.is_channel && !d.is_group ? `<span class="tg-type">${ico("volume")}</span>` : d.is_group ? `<span class="tg-type">${ico("users")}</span>` : d.is_bot ? `<span class="tg-type">${ico("bot")}</span>` : ""}<span class="tg-name-text">${highlightDialogName(name, query)}</span>${d.verified ? `<span class="tg-verified" title="Tasdiqlangan">${ico("check")}</span>` : ""}${d.muted ? `<span class="tg-mute" title="Ovozsiz">${ico("bellOff")}</span>` : ""}</span><span class="tg-dialog-time">${esc(dialogTime(d.date))}</span></span>
          <span class="tg-dialog-bottom"><span class="tg-dialog-last">${dialogPreview(d)}</span>${badges}</span>
        </span>
      </button>`;
    }).join("");
    observeAvatars(box);
  }

  // ---------- Sarlavha va ma'lumot paneli ----------
  function renderHeader() {
    window.AccountShelf?.sync();
    const agent = S.mode === "agent";
    const d = currentDialog();
    window.AccountCalls?.header?.({ peer: S.currentPeer, dialog: d, agent });
    const avatar = el("accountChatAvatar");
    if (agent) {
      if (avatar) { avatar.innerHTML = '<span class="tg-avatar tg-agent" aria-hidden="true">' + ico("bot") + "</span>"; avatar.dataset.sig = ""; }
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
    const parts = [plus("status", S.currentPeer) || window.AccountProfile?.status?.(S.currentPeer) || dialogType(d)];
    if (d?.username) parts.push(`@${d.username}`);
    if (d?.muted) parts.push("ovozsiz");
    setText("accountChatSubtitle", S.messageQuery ? `«${S.messageQuery}» bo'yicha natijalar` : parts.join(" · "));
    setText("accountPeerChip", S.connected ? "Ghost" : "Oflayn");
    if (S.infoOpen) renderInfo();
    plus("rendered");
  }

  function renderInfo() {
    const box = el("accountInfoBody");
    if (!box) return;
    const d = currentDialog();
    window.AccountProfile?.show?.(S.mode === "agent" ? {} : { peer: S.currentPeer, name: S.currentName, dialog: d });
    if (!S.currentPeer || S.mode === "agent") { box.innerHTML = '<div class="account-empty tg-empty">Suhbat tanlanmagan.</div>'; box.dataset.sig = ""; return; }
    const sig = [S.currentPeer, S.currentName, d?.username, d?.unread, d?.pinned, d?.muted, d?.archived, S.messages.length, avatarCache.get(String(S.currentPeer)) ? 1 : 0].join("|");
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    if (d?.has_photo) wantAvatar(S.currentPeer);
    const flags = [
      d?.pinned ? ["tack", "Qadalgan"] : 0, d?.muted ? ["bellOff", "Ovozsiz"] : 0, d?.archived ? ["archive", "Arxivda"] : 0,
      d?.verified ? ["check", "Tasdiqlangan"] : 0, d?.is_bot ? ["bot", "Bot"] : 0,
    ].filter(Boolean);
    const rich = !!window.AccountProfile; // to'liq profil accountProfileBody ichida chiziladi
    const rows = [
      ["Turi", dialogType(d)],
      d?.username ? ["Username", `@${d.username}`] : null,
      ["ID", String(S.currentPeer)],
      ["O'qilmagan", String(Number(d?.unread) || 0)],
      ["Yuklangan xabarlar", String(S.messages.length)],
    ].filter(Boolean);
    box.innerHTML = `
      <div class="tg-info-hero" data-raw-emoji>${avatarHtml(S.currentPeer, S.currentName, { photo: !!d?.has_photo, size: "xl" })}
        <h4>${esc(S.currentName)}</h4><p>${esc(d?.username ? `@${d.username}` : dialogType(d))}</p></div>
      ${flags.length ? `<div class="tg-info-flags" data-raw-emoji>${flags.map(([icon, label]) => `<span>${ico(icon)}${esc(label)}</span>`).join("")}</div>` : ""}
      ${rich ? "" : `<dl class="tg-info-rows">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      <div class="tg-info-actions">
        <button type="button" data-info-action="search">🔍 Chatdan qidirish</button>
        <button type="button" data-info-action="summary">📝 AI xulosa</button>
        <button type="button" data-info-action="reply">💡 AI javob taklifi</button>
        ${d?.username ? '<button type="button" data-info-action="copy-username">📋 Username nusxalash</button><button type="button" data-info-action="open-web">🌐 t.me da ochish</button>' : ""}
      </div>
      <p class="tg-info-note">👻 Ghost rejim: bu yerda o'qilgan xabarlar Telegramda «o'qilgan» deb belgilanmaydi. Har bir yuborish va amal faqat ✅ tasdiqdan keyin bajariladi.</p>`}`;
  }

  function toggleInfo(force) {
    S.infoOpen = typeof force === "boolean" ? force : !S.infoOpen;
    setHidden("accountInfoPanel", !S.infoOpen);
    el("accountChatLayout")?.classList.toggle("info-open", S.infoOpen);
    el("btnAccountInfoToggle")?.classList.toggle("active", S.infoOpen);
    el("btnAccountInfoToggle")?.setAttribute?.("aria-expanded", String(S.infoOpen));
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
    let snippet = hidden ? "Maxfiy xabar" : (m.quote || target?.text || m.reply_text || "");
    if (!snippet && target?.has_media) snippet = kindInfo(target.media_kind)[1];
    if (!snippet) snippet = `Xabar #${m.reply_to}`;
    return `<button type="button" class="account-reply-quote tg-quote" data-raw-emoji data-jump-to="${esc(m.reply_to)}" title="Asl xabarga o'tish"><b>${esc(who)}</b><span>${esc(String(snippet).replace(/\s+/g, " ").slice(0, 140))}</span></button>`;
  }

  function mediaBlock(m) {
    if (m.poll) return window.AccountRich?.poll(m) || "";
    if (m.todo) return window.AccountRich?.todo(m) || "";
    if (!m.has_media && !m.media_kind) return "";
    const kind = String(m.media_kind || m.kind || "").toLowerCase();
    const id = messageId(m);
    const [icon, label] = kindInfo(kind);
    const size = formatSize(m.media_size);
    if (isProtected(m)) {
      return `<div class="tg-media tg-protected account-media-badge protected"><span class="tg-lock">${ico("lock")}</span><span><b>Maxfiy media</b><small>${esc(label)} · ko'rish, yuklab olish va forward taqiqlangan</small></span></div>`;
    }
    if (kind === "matn" || !kind) return ""; // havola ko'rinishi (web preview): matnning o'zi yetarli
    const html = MD()?.block(m);
    if (html) return html;
    return `<div class="tg-media-chip">${ico(icon)} ${esc(label)}</div>`;
  }

  const CALL_RESULT = { missed: "Javobsiz", declined: "Rad etildi", busy: "Band edi", unanswered: "Javob bermadi", cancelled: "Bekor qilindi", lost: "Aloqa uzildi" };
  /** Chatdagi qo'ng'iroq yozuvi: bosilsa shu turda qayta qo'ng'iroq oynasi ochiladi. */
  function callHtml(m) {
    if (!m.call) return "";
    const video = !!m.call.video;
    const seconds = Number(m.call.seconds) || 0;
    const ok = m.call.outcome === "done";
    const result = ok ? `${Math.floor(seconds / 60)}:${pad2(seconds % 60)}` : CALL_RESULT[m.call.outcome] || "Ulanmadi";
    return `<button type="button" class="tg-call${ok ? "" : " bad"}" data-call-back="${video ? "video" : "voice"}" title="Qayta qo'ng'iroq qilish"><span class="tg-call-icon">${ico(video ? "video" : ok ? "phone" : "phoneMissed")}</span><span><b>${video ? "Video qo'ng'iroq" : "Ovozli qo'ng'iroq"}</b><small>${m.out ? "Chiquvchi" : "Kiruvchi"} · ${esc(result)}</small></span></button>`;
  }

  function toolsHtml(m, out) {
    const id = messageId(m);
    if (!id) return "";
    const prot = isProtected(m);
    const kind = String(m.media_kind || "").toLowerCase();
    const media = !!(m.has_media || m.media_kind) && (DOWNLOADABLE.has(kind) || !kind);
    const tools = [["reply", "reply", "Javob berish"]];
    if (m.text && !prot) tools.push(["copytext", "copy", "Matnni nusxalash"]);
    tools.push(["quick-react", "smile", "Reaksiya"]);
    if (media && !prot && kind !== "matn") tools.push(["preview", "eye", "Ko'rish"], ["download", "download", "Yuklab olish"]);
    if (!prot) tools.push(["forward", "forward", "Ulashish"]);
    if (out && !m.call && !m.poll && !m.todo) tools.push(["edit", "edit", "Tahrirlash"]);
    if (m.poll && out && !m.poll.closed) tools.push(["poll_stop", "stop", "So'rovnomani to'xtatish"]);
    tools.push(["more", "more", "Boshqa amallar"]);
    return `<span class="tg-tools account-message-actions">${tools.map(([action, icon, label]) => `<button type="button" class="tg-tool account-message-action" data-live-action="${action}" data-msg-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${ico(icon)}</button>`).join("")}</span>`;
  }

  function messageHtml(m, agent = false, ctx = {}) {
    if (agent) {
      const out = m.role === "user";
      const ms = toMs(m.date);
      const jobMeta = m.jobId ? `<div class="tg-agent-job"><span>Vazifa #${esc(m.jobId)}</span><strong>${esc(m.jobStatus || "Qabul qilindi")}</strong></div>` : "";
      return `<div class="tg-row ${out ? "out" : "in"} first last account-message"><div class="tg-bubble" style="--mw:44px">${out ? "" : `<span class="tg-sender tg-n5">${esc(m.name || "AI Agent")}</span>`}${jobMeta}<div class="tg-text account-message-text" data-raw-emoji>${richText(m.text || "", false)}</div><span class="tg-meta">${ms ? esc(hhmm(ms)) : ""}</span></div></div>`;
    }
    m = MD()?.plain?.(m) || m; // bo'laklangan katta fayl: texnik qatorsiz
    const out = !!m.out;
    const id = messageId(m);
    const selected = S.selected.has(id) || !!ctx.album?.some((row) => S.selected.has(messageId(row)));
    const ms = toMs(m.date);
    const prot = isProtected(m);
    const text = m.poll ? "" : String(m.text || "");
    const big = text && !m.has_media && !m.reply_to && emojiOnly(text);
    const sender = ctx.showSender ? `<span class="tg-sender tg-n${hashIndex(m.from_id || m.from_name)}">${esc(m.from_name || "Noma'lum")}</span>` : "";
    const fwd = m.forwarded ? `<span class="tg-fwd">${ico("forward")}Ulashilgan: <b>${esc(m.fwd_name || "yashirin")}</b></span>` : m.via_bot ? `<span class="tg-fwd">@${esc(String(m.via_bot).replace(/^@/, ""))} orqali</span>` : "";
    const album = ctx.album?.length > 1 ? ctx.album : null;
    const media = (album ? (MD()?.album(album) || mediaBlock(m)) : mediaBlock(m) || callHtml(m)) + (plus("above", m) || "");
    const under = plus("below", m) || "";
    const outside = plus("outside", m) || "";
    const author = String(m.author || "").slice(0, 24);
    const body = text ? `<div class="tg-text account-message-text" data-raw-emoji>${plus("textHtml", m, (part) => highlightDialogName(part, S.messageQuery)) || richText(text)}</div>` : (!media && m.kind && m.kind !== "matn" ? `<div class="tg-text tg-muted-text">${esc(kindInfo(m.kind)[1])}</div>` : "");
    const reactions = Array.isArray(m.reactions) && m.reactions.length
      ? `<div class="tg-reactions" data-raw-emoji>${m.reactions.slice(0, 8).map((r) => `<button type="button" class="tg-reaction${r.mine ? " mine" : ""}" ${r.d ? `data-react-doc="${esc(r.d)}"` : `data-react="${esc(r.e)}"`} data-msg-id="${esc(id)}" title="${r.mine ? "Reaksiyani olib tashlash" : "Shu reaksiyani qo'yish"}">${window.AccountRich?.reactionFace(r) ?? esc(r.e)}<span>${esc(r.n || 1)}</span></button>`).join("")}</div>` : "";
    const views = Number(m.views) > 0 ? (m.views > 9999 ? `${(m.views / 1000).toFixed(1)}K` : String(m.views)) : "";
    const meta = [
      !prot && !ctx.local && window.AccountShelf?.has(id) ? ico("bookmark") : "",
      m.scheduled ? `<span title="Rejalashtirilgan">${ico("clock")}</span>` : "",
      m.pinned ? `<span title="Qadalgan">${ico("tack")}</span>` : "",
      m.edited ? '<span class="tg-edited">tahrirlangan</span>' : "",
      views ? `<span title="Ko'rishlar">${ico("eye")}${esc(views)}</span>` : "",
      author ? `<span class="px-author">${esc(author)}</span>` : "",
      ms ? `<span title="${esc(fullDate(ms))}">${esc(hhmm(ms))}</span>` : "",
      out ? (ctx.tick || plus("tickHtml", m) || '<span class="tg-check" title="Yuborilgan"><svg viewBox="0 0 16 12" aria-hidden="true"><path d="m2 6.500 3.500 3.500L13.500 1.500"/></svg></span>') : "",
    ].join("");
    // Vaqt matn oxiriga Telegram kabi «oqib» joylashishi uchun taxminiy kenglik.
    const metaWidth = 44 + (out ? 22 : 0) + (author ? 8 + author.length * 7 : 0) + (m.edited ? 80 : 0) + (m.pinned ? 18 : 0) + (m.scheduled ? 18 : 0) + (views ? 26 + views.length * 7 : 0);
    const visual = VISUAL_KINDS.has(String(m.media_kind || "").toLowerCase()) && !prot;
    const wide = visual ? MD()?.width(m, album) || 0 : 0;
    const kind = String(m.media_kind || "").toLowerCase();
    const bare = visual && (kind === "stiker" || kind === "dumaloq video"); // Telegramdagidek pufaksiz
    const bubbleCls = ["tg-bubble", body ? "" : "no-text", !body && !reactions && !under && !visual && !prot && (kind === "ovozli xabar" || kind === "audio" || kind === "fayl") ? "tight" : "", bare ? "bare" : visual && !body && !reactions && !under ? "media-only" : "", wide ? "with-media" : ""].filter(Boolean).join(" ");
    const cls = ["tg-row", out ? "out" : "in", ctx.first ? "first" : "", ctx.last ? "last" : "", ctx.fresh ? "new" : "", ctx.cls || "", prot ? "protected" : "", m.has_media || m.media_kind ? "has-media" : "", big ? "big-emoji" : "", selected ? "selected" : "", "account-message"].filter(Boolean).join(" ");
    const selectButton = S.selectMode || selected ? `<button type="button" class="tg-select-message" data-select-message="${esc(id)}" aria-pressed="${selected}" title="${selected ? "Tanlanganni olib tashlash" : "Xabarni tanlash"}" aria-label="${selected ? "Tanlanganni olib tashlash" : "Xabarni tanlash"}">${selected ? ico("check") : ""}</button>` : "";
    const face = ctx.face === undefined ? "" : ctx.face ? `<span class="tg-face">${avatarHtml(m.from_id || m.from_name, m.from_name || "?", { photo: /^\d+$/.test(String(m.from_id || "")) })}</span>` : '<span class="tg-face"></span>';
    return `<div class="${cls}" data-message-id="${esc(id)}">${selectButton}${face}${outside ? '<div class="px-wrap">' : ""}<div class="${bubbleCls}${under ? " px-under" : ""}" style="--mw:${metaWidth}px${wide ? `;--media-w:${wide}px` : ""}">${sender}${fwd}${replyQuote(m)}${media}${ctx.above || ""}${body}${ctx.below || ""}${under}${reactions}<span class="tg-meta">${meta}</span>${ctx.local ? "" : toolsHtml(m, out)}</div>${outside ? `${outside}</div>` : ""}</div>`;
  }

  function messagesSignature() {
    const visible = S.messages.map((m) => [
      messageId(m), m.out ? 1 : 0, m.from_id || "", m.from_name || "", m.username || "", m.date || "",
      String(m.text || ""), m.edited ? 1 : 0, m.pinned ? 1 : 0, m.scheduled ? 1 : 0, m.views || 0,
      m.has_media ? 1 : 0, m.grouped || "", m.av ? `${m.av.w || 0}x${m.av.h || 0}:${m.av.dur || 0}` : "", m.kind || "", m.media_kind || "", m.file_name || "", m.media_size || 0, m.mime || "", m.call ? `${m.call.outcome}:${m.call.seconds}` : "",
      m.protected ? 1 : 0, m.view_once ? 1 : 0, m.ttl || 0, m.ttl_period || 0, m.noforwards ? 1 : 0,
      m.reply_to || "", m.reply_text || "", m.reply_protected ? 1 : 0,
      m.forwarded ? 1 : 0, m.fwd_name || "",
      JSON.stringify(m.poll || null),
      (m.reactions || []).map((r) => `${r.e}:${r.n}:${r.mine ? 1 : 0}`).join(","), m.via_bot || "", plus("signature", m) || "",
    ].join("\u0001"));
    return [S.currentPeer, plus("thread")?.id || 0, S.messageQuery, S.unreadFromId, S.loadingOlder ? 1 : 0, S.selectMode ? 1 : 0, [...S.selected].sort().join(","), visible.join("\u0002"), outbox()?.signature?.(S.currentPeer) || ""].join("#");
  }

  const albums = new Map(); // xabar id -> albomdagi hamma id
  /** Ketma-ket kelgan bitta albom rasmlari bitta guruhga yig'iladi. */
  function albumRows(list) {
    const rows = [];
    list.forEach((m) => {
      const last = rows[rows.length - 1];
      const visual = !!m.grouped && !isProtected(m) && !!MD() && ["rasm", "video"].includes(String(m.media_kind || "").toLowerCase());
      if (visual && last?.visual && last[0].grouped === m.grouped && last.length < 10) return last.push(m);
      const row = [m];
      row.visual = visual;
      return rows.push(row);
    });
    return rows;
  }
  const albumOf = (id) => albums.get(String(id)) || [String(id)];

  function messagesListHtml() {
    const d = currentDialog();
    const groupChat = !!(d?.is_group);
    const parts = [];
    if (S.loadingOlder) parts.push('<div class="tg-older"><span class="tg-spinner"></span></div>');
    else if (!S.hasMore && S.messages.length >= READ_LIMIT) parts.push('<div class="tg-older">Suhbat boshi</div>');
    let prev = null, open = false;
    const seen = S.shown.peer === String(S.currentPeer) ? S.shown : null; // shu chatda endi kelganlar jonlanib chiqadi
    albums.clear();
    albumRows(S.messages).forEach((rows, index, all) => {
      const m = rows.find((row) => row.text) || rows[0]; // albom: izohli rasm asosiy
      if (rows.length > 1) rows.forEach((row) => albums.set(messageId(row), rows.map(messageId)));
      const ms = toMs(m.date);
      const next = all[index + 1]?.[0];
      if (ms && (!prev || dayKey(toMs(prev.date)) !== dayKey(ms))) { parts.push(`${open ? "</section>" : ""}<section class="tg-day-group"><div class="tg-day"><span>${esc(dayLabel(ms))}</span></div>`); open = true; }
      const unreadHere = !!S.unreadFromId && rows.some((row) => messageId(row) === S.unreadFromId);
      if (unreadHere) parts.push('<div class="tg-unread-divider" id="accountUnreadDivider"><span>O\'qilmagan xabarlar</span></div>');
      const same = (a, b) => !!a && !!b && !!a.out === !!b.out && String(a.from_id || a.from_name) === String(b.from_id || b.from_name)
        && Math.abs(toMs(b.date) - toMs(a.date)) < 10 * 60000 && dayKey(toMs(a.date)) === dayKey(toMs(b.date));
      const first = !same(prev, m) || unreadHere;
      const last = !same(m, next) || (S.unreadFromId && messageId(next) === S.unreadFromId);
      parts.push(messageHtml(m, false, { first, last, showSender: groupChat && !m.out && first, album: rows, ...(groupChat && !m.out ? { face: !!last } : {}), fresh: !!seen && !!seen.ids.size && !seen.ids.has(messageId(m)) && (Number(messageId(m)) || 0) > seen.max && !outbox()?.claimed?.(messageId(m)) }));
      prev = m;
    });
    const waiting = outbox()?.html?.(S.currentPeer) || "";
    if (waiting) {
      if (!prev || dayKey(toMs(prev.date)) !== dayKey(Date.now())) { parts.push(`${open ? "</section>" : ""}<section class="tg-day-group"><div class="tg-day"><span>Bugun</span></div>`); open = true; }
      parts.push(waiting);
    }
    if (open) parts.push("</section>");
    return parts.join("");
  }

  function renderPinned() {
    const bar = el("accountPinnedBar");
    if (!bar) return;
    const pinned = S.mode === "telegram" && !S.messageQuery ? S.messages.filter((m) => m.pinned) : [];
    if (!pinned.length) { bar.hidden = true; return; }
    const index = Math.min(S.pinnedIndex, pinned.length - 1);
    const m = pinned[pinned.length - 1 - index];
    const text = isProtected(m) ? "Maxfiy xabar" : (m.text || (m.has_media ? kindInfo(m.media_kind)[1] : `Xabar #${messageId(m)}`));
    bar.hidden = false;
    bar.dataset.jumpTo = messageId(m);
    bar.innerHTML = `<span class="tg-pinned-line"></span><span class="tg-pinned-body"><b>Qadalgan xabar${pinned.length > 1 ? ` ${index + 1}/${pinned.length}` : ""}</b><span>${esc(String(text).replace(/\s+/g, " ").slice(0, 160))}</span></span><span class="tg-pinned-icon">${ico("tack")}</span>`;
  }

  function updateFab() {
    const fab = el("btnAccountScrollDown");
    const box = el("accountMessages");
    if (!fab || !box) return;
    const distance = (Number(box.scrollHeight) || 0) - (Number(box.scrollTop) || 0) - (Number(box.clientHeight) || 0);
    const show = S.mode === "telegram" && !!S.currentPeer && (distance > 320 || plus("frozen") === true);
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
      plus("rendered");
      return true;
    }
    renderPinned();
    if (!S.currentPeer) {
      box.innerHTML = '<div class="account-empty tg-empty">Suhbatni tanlang</div>';
      S.messagesSig = "";
      plus("rendered");
      return true;
    }
    const sig = messagesSignature();
    if (!force && preserveScroll && sig === S.messagesSig) return false;
    S.messagesSig = sig;
    box.innerHTML = S.messages.length || outbox()?.html?.(S.currentPeer) ? messagesListHtml() : `<div class="account-empty tg-empty">${S.messageQuery ? `«${esc(S.messageQuery)}» bo'yicha natija topilmadi.` : "Bu chatda hali xabar yo'q."}</div>`;
    if (keepOffset) box.scrollTop = (Number(box.scrollHeight) || 0) - oldHeight + oldTop;
    else if (!preserveScroll && !S.messageQuery && S.unreadFromId) {
      const divider = box.querySelector?.("#accountUnreadDivider");
      if (divider?.scrollIntoView) divider.scrollIntoView({ block: "center" });
      else box.scrollTop = box.scrollHeight;
    } else box.scrollTop = stickToBottom ? box.scrollHeight : oldTop;
    if (stickToBottom && !keepOffset) S.newCount = 0;
    S.shown = { peer: String(S.currentPeer), ids: new Set(S.messages.map(messageId)), max: S.messages.reduce((max, m) => Math.max(max, Number(messageId(m)) || 0), 0) };
    observeThumbs(box);
    if (currentDialog()?.is_group) observeFaces(box);
    MD()?.rendered(box);
    updateFab();
    updateSelectionBar();
    plus("rendered");
    return true;
  }

  // ---------- Kontekst panellari (javob, fayl) ----------
  function clearReply() {
    S.composerRevision += 1;
    if (S.pending) hideConfirm();
    S.replyTo = 0; S.replyName = ""; S.replyText = ""; S.replyProtected = false;
    setHidden("accountReplyBar", true);
    setText("accountReplyText", "");
  }

  function clearAttachment(release = true) {
    S.composerRevision += 1;
    if (S.pending) hideConfirm();
    const old = S.attachment;
    S.attachment = null;
    setHidden("accountAttachmentBar", true);
    setText("accountAttachmentText", "");
    const preview = el("accountAttachmentPreview");
    if (preview) {
      preview.querySelectorAll("audio, video").forEach((audio) => audio.pause());
      preview.textContent = "";
    }
    if (old?.previewUrl?.startsWith("blob:")) {
      try { URL.revokeObjectURL(old.previewUrl); } catch { /* allaqachon tozalangan */ }
    }
    if (release && old?.file && window.desktopAPI?.accountRelease) {
      try { Promise.resolve(window.desktopAPI.accountRelease(old.file)).catch(() => {}); } catch { /* eskisi tozalanadi */ }
    }
    recorder()?.attachmentCleared?.();
  }

  function updateContextBars() {
    const replyBar = el("accountReplyBar");
    if (replyBar) { replyBar.hidden = !S.replyTo && !S.edit; replyBar.classList?.toggle("editing", !!S.edit); }
    if (S.edit) { setText("accountReplyName", "Tahrirlash"); setText("accountReplyText", S.edit.was.replace(/\s+/g, " ").slice(0, 120)); }
    if (S.replyTo) {
      setText("accountReplyName", `Javob: ${S.replyName || S.currentName}`);
      setText("accountReplyText", S.replyProtected ? "Maxfiy xabar" : (S.replyText ? S.replyText.replace(/\s+/g, " ").slice(0, 120) : `Xabar #${S.replyTo}`));
    }
    const attachmentBar = el("accountAttachmentBar");
    if (attachmentBar) attachmentBar.hidden = !S.attachment;
    const preview = el("accountAttachmentPreview");
    if (preview) {
      preview.querySelectorAll("audio, video").forEach((audio) => audio.pause());
      preview.textContent = "";
      if (S.attachment?.previewUrl && S.attachment.kind === "photo") {
        const image = document.createElement("img"); image.src = S.attachment.previewUrl; image.alt = "Tanlangan rasm"; preview.appendChild(image);
      } else if (S.attachment?.previewUrl && ["voice", "video_note"].includes(S.attachment.kind) && recorder()) {
        preview.appendChild(recorder().player(S.attachment));
      } else if (S.attachment?.previewUrl && S.attachment.kind === "audio") {
        const audio = document.createElement("audio"); audio.controls = true; audio.src = S.attachment.previewUrl; preview.appendChild(audio);
      } else if (S.attachment) {
        preview.innerHTML = ico(S.attachment.kind === "video" ? "video" : "doc");
      }
    }
    if (S.attachment) setText("accountAttachmentText", `${S.attachment.name} · ${formatSize(S.attachment.size) || "0 KB"}`);
    updateScheduleChip();
  }

  function scheduleChanged() {
    S.composerRevision += 1;
    if (S.pending) hideConfirm();
    updateScheduleChip();
  }

  function updateScheduleChip() {
    const raw = el("accountScheduleInput")?.value || "";
    const chip = el("accountScheduleChip");
    if (!chip) return;
    const ms = raw ? new Date(raw).getTime() : 0;
    chip.hidden = !ms || !Number.isFinite(ms);
    if (!chip.hidden) chip.innerHTML = `${ico("clock")}${esc(fullDate(ms))} da yuboriladi <button type="button" id="btnAccountScheduleClear" title="Rejani bekor qilish" aria-label="Rejani bekor qilish">${ico("x") || "×"}</button>`;
    el("btnAccountSend")?.classList.toggle("scheduled", !chip.hidden);
  }

  function updateComposerCount() {
    const input = el("accountMessageInput");
    const count = el("accountComposerCount");
    if (!count) return;
    const length = String(input?.value || "").length;
    count.textContent = `${length} / ${COMPOSER_LIMIT}`;
    count.classList.toggle("near-limit", length >= COMPOSER_LIMIT * 0.9);
    count.classList.toggle("over-limit", length > COMPOSER_LIMIT);
  }

  function autoGrow() {
    updateComposerCount();
    const input = el("accountMessageInput");
    if (!input?.style) return;
    input.style.height = "auto";
    const h = Math.min(Number(input.scrollHeight) || 0, 180);
    if (h) input.style.height = `${h}px`;
  }

  // ---------- Suhbatni ochish va yangilash ----------
  function computeUnreadAnchor(d) {
    const unread = Number(d?.unread) || 0;
    if (!unread || S.messageQuery || plus("thread") || plus("frozen")) return ""; // mavzu yoki tarix: sanoq butun chatniki
    const incoming = S.messages.filter((m) => !m.out);
    if (!incoming.length || unread > incoming.length) return unread > incoming.length && incoming.length ? messageId(incoming[0]) : "";
    return messageId(incoming[incoming.length - unread]);
  }

  const CACHED_CHATS = 20;
  /** Chiqib ketilayotgan chat xotirada qoladi (faqat dastur ochiq turganda, diskka yozilmaydi). */
  function rememberChat() {
    if (!S.currentPeer || !S.messages.length || S.messageQuery || plus("thread") || plus("frozen") === true) return;
    const key = draftKey(S.currentPeer);
    S.chatCache.delete(key);
    S.chatCache.set(key, { messages: S.messages.slice(-200), hasMore: S.hasMore || S.messages.length > 200 });
    if (S.chatCache.size > CACHED_CHATS) S.chatCache.delete(S.chatCache.keys().next().value);
  }
  function enter(box) {
    if (!box?.classList?.add || !box.animate) return;
    box.classList.remove("tg-enter"); void box.offsetWidth; box.classList.add("tg-enter");
  }

  async function openDialog(peer, name, query = "") {
    if (peer === null || peer === undefined || String(peer).trim() === "") return showToast("Avval suhbatni tanlang.", "warn");
    const id = String(peer);
    if (S.mode !== "telegram") setMode("telegram");
    const peerChanged = String(S.currentPeer ?? "") !== id;
    const nextQuery = String(query || "").trim().slice(0, 100);
    const queryChanged = S.messageQuery !== nextQuery;
    const request = ++S.dialogRequest;
    const revision = peerChanged || queryChanged ? ++S.messageRevision : S.messageRevision;
    const messagesRequest = ++S.messagesRequest;
    if (peerChanged || queryChanged) { S.selected.clear(); S.selectMode = false; }
    if (peerChanged) S.composerRevision += 1;
    const input = el("accountMessageInput");
    hideConfirm();
    if (peerChanged) {
      cancelEdit();
      rememberChat();
      if (S.currentPeer !== null && S.currentPeer !== undefined && input) {
        keepDraft(S.currentPeer, input.value);
        plus("leaving", S.currentPeer, input.value);
      }
      if (input) { input.value = draftText(id); autoGrow(); }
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
    S.messageQuery = nextQuery;
    S.unreadFromId = "";
    plus("opening", id, peerChanged || queryChanged, nextQuery);
    const search = el("accountMessageSearch"); if (search) search.value = S.messageQuery;
    if (S.messageQuery) setSearchOpen(true, false);
    const generation = S.liveGeneration;
    renderHeader();
    renderDialogList();
    const box = el("accountMessages");
    // Oxirgi ko'rinish darhol chiqadi, yangilari orqasidan qo'shiladi (Telegramdagidek kutishsiz).
    const special = !!nextQuery || !!plus("thread") || plus("frozen") === true;
    const saved = !special && peerChanged ? S.chatCache.get(draftKey(id)) : null;
    if (saved) { S.messages = saved.messages; S.hasMore = saved.hasMore; }
    const instant = !special && !queryChanged && S.messages.length > 0;
    S.messagesSig = "";
    if (saved) { S.shown = { peer: "", ids: new Set(), max: 0 }; renderMessages(); enter(box); }
    else if (!instant && box) box.innerHTML = skeleton("chat");
    const r = await readMessages({ peer: id, limit: READ_LIMIT, query: S.messageQuery });
    if (String(S.currentPeer) !== id || request !== S.dialogRequest || revision !== S.messageRevision || generation !== S.liveGeneration || messagesRequest !== S.messagesRequest) return;
    if (!r?.ok) {
      apiConnection("messages", r);
      if (!instant && box) box.innerHTML = `<div class="account-empty tg-empty">${ico("alert")}${esc(r?.error || "Xabarlar olinmadi")}</div>`;
      return;
    }
    apiConnection("messages", r);
    const latest = Array.isArray(r.messages) ? r.messages.slice().reverse() : [];
    if (instant) {
      const known = new Set(S.messages.map(messageId));
      const joined = latest.some((m) => known.has(messageId(m))); // orada bo'shliq qolsa eskisi tashlanadi
      S.messages = joined ? mergeLatest(latest, "") : latest;
      S.hasMore = latest.length >= READ_LIMIT;
    } else {
      S.messages = latest;
      S.hasMore = !S.messageQuery && (S.messages.length >= READ_LIMIT || plus("frozen") === true);
    }
    if (peerChanged || !instant) S.unreadFromId = computeUnreadAnchor(currentDialog());
    renderMessages({ preserveScroll: instant && !S.unreadFromId });
    if (!instant && peerChanged) enter(box);
    if (S.infoOpen) renderInfo();
  }

  async function loadDialogs() {
    if (S.loading) return;
    const loadRequest = ++S.dialogsLoadRequest;
    S.dialogsPollRequest += 1; // eski poll'ning dialogs javobi endi qo'llanmaydi
    S.messagesRequest += 1; // yangi dialogs refresh eski messages so'rovini ham invalidatsiya qiladi
    S.loading = true;
    try {
      const r = await accountApi("/api/account", "POST", { action: "dialogs", limit: 100 });
      if (loadRequest !== S.dialogsLoadRequest) return;
      if (!r?.ok) {
        apiConnection("dialogs", r);
        const box = el("accountDialogList");
        if (box) box.innerHTML = `<div class="account-empty tg-empty">${ico("alert")}${esc(r?.error || "Suhbatlar yuklanmadi")}<small>Telegram hisob ulanganini Sozlamalar → Telegram hisob bo'limida tekshiring.</small></div>`;
        S.dialogsSig = "";
        return;
      }
      S.dialogs = Array.isArray(r.dialogs) ? r.dialogs : [];
      S.dialogsLoaded = true;
      apiConnection("dialogs", r);
      renderDialogList();
      if (S.mode === "telegram" && !S.currentPeer && S.dialogs.length) {
        const first = folderRows("all")[0] || S.dialogs[0];
        if (first) await openDialog(first.id, first.name);
      } else if (S.mode === "telegram" && S.currentPeer) renderHeader();
    } catch (e) {
      if (loadRequest === S.dialogsLoadRequest) apiException("dialogs", e);
      throw e;
    } finally { if (loadRequest === S.dialogsLoadRequest) S.loading = false; }
  }

  function stopLivePolling() {
    S.liveGeneration += 1;
    S.messagesRequest += 1;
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
      // Jonli xabarchi (AccountPlus.pulse) ishlab turganda o'zgarish darhol aytiladi: to'liq so'rov kamroq kerak.
      if (plus("healthy") && Date.now() - S.polledAt < 20000) return undefined;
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
    S.polledAt = Date.now();
    // Holat faqat ochilishda so'ralsa, xizmat kechroq yongan paytda "offline" yozuvi qolib ketadi.
    if (S.links.account !== true) loadAccountStatus();
    const peer = S.currentPeer === null || S.currentPeer === undefined ? "" : String(S.currentPeer);
    const frozen = plus("frozen") === true; // tarix o'qilyapti: xabarlar joyida qoladi
    const query = S.messageQuery;
    const revision = S.messageRevision;
    const withDialogs = S.tick++ % 2 === 0 || !peer;
    const dialogsRequest = withDialogs ? ++S.dialogsPollRequest : 0;
    const messagesRequest = peer && !frozen ? ++S.messagesRequest : 0;
    try {
      const [dialogsResult, messagesResult] = await Promise.all([
        withDialogs ? accountApi("/api/account", "POST", { action: "dialogs", limit: 100 }) : Promise.resolve(null),
        peer && !frozen ? readMessages({ peer, limit: READ_LIMIT, query }) : Promise.resolve(null),
      ]);
      if (!S.active || generation !== S.liveGeneration) return;
      const currentMessages = String(S.currentPeer) === peer && S.messageQuery === query && revision === S.messageRevision && messagesRequest === S.messagesRequest;
      const currentDialogs = dialogsRequest === S.dialogsPollRequest;
      if (dialogsResult && currentDialogs) apiConnection("dialogs", dialogsResult);
      if (messagesResult && currentMessages) apiConnection("messages", messagesResult);
      if (dialogsResult?.ok && currentDialogs) {
        S.dialogs = Array.isArray(dialogsResult.dialogs) ? dialogsResult.dialogs : [];
        S.dialogsLoaded = true;
        renderDialogList();
        const current = S.dialogs.find((d) => String(d.id) === peer);
        if (current?.name && String(S.currentPeer) === peer) {
          S.currentName = current.name;
          renderHeader();
        }
      }
      if (peer && !frozen && messagesResult?.ok && currentMessages) {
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
      if (S.active && generation === S.liveGeneration) {
        if (dialogsRequest === S.dialogsPollRequest) apiException("dialogs", e);
        if (String(S.currentPeer) === peer && S.messageQuery === query && revision === S.messageRevision && messagesRequest === S.messagesRequest) apiException("messages", e);
      }
    } finally {
      if (S.liveRequest === request) S.liveRequest = 0;
    }
  }

  async function loadOlder() {
    if (S.loadingOlder || !S.hasMore || S.messageQuery || !S.currentPeer || !S.messages.length || S.mode !== "telegram") return false;
    const peer = String(S.currentPeer);
    const revision = S.messageRevision;
    const generation = S.liveGeneration;
    const messagesRequest = ++S.messagesRequest;
    const oldest = messageId(S.messages[0]);
    S.loadingOlder = true;
    renderMessages({ preserveScroll: true, keepOffset: true });
    let added = 0;
    try {
      const r = await readMessages({ peer, limit: OLDER_LIMIT, beforeId: Number(oldest) || 0 });
      if (String(S.currentPeer) !== peer || revision !== S.messageRevision || generation !== S.liveGeneration || messagesRequest !== S.messagesRequest) return false;
      if (!r?.ok) {
        apiConnection("messages", r);
        showToast(`Eski xabarlar yuklanmadi: ${r?.error || "qayta urinib ko'ring"}`, "warn");
        return false;
      }
      apiConnection("messages", r);
      const known = new Set(S.messages.map(messageId));
      const rows = (Array.isArray(r.messages) ? r.messages.slice().reverse() : []).filter((m) => !known.has(messageId(m)) && (Number(messageId(m)) || 0) < (Number(oldest) || Infinity));
      added = rows.length;
      if (!rows.length) S.hasMore = false; // eski sidecar beforeId'ni bilmaydi: takror yuklamaymiz
      else { S.messages = rows.concat(S.messages); S.hasMore = rows.length >= OLDER_LIMIT; }
    } finally {
      if (String(S.currentPeer) === peer && revision === S.messageRevision && generation === S.liveGeneration && messagesRequest === S.messagesRequest) {
        S.loadingOlder = false;
        renderMessages({ preserveScroll: true, keepOffset: true, force: true });
      } else S.loadingOlder = false;
    }
    return added > 0;
  }

  async function loadAccountStatus() {
    const api = window.desktopAPI;
    if (!api?.accountStatus) {
      S.accountStatusLoaded = true;
      S.accountStatusError = "Hisob holati API mavjud emas";
      connection(null, S.accountStatusError, "account");
      return;
    }
    const request = ++S.statusRequest;
    try {
      const r = S.accountId === "primary"
        ? await api.accountStatus(S.accountId)
        : await apiCall("/api/accounts", "POST", { action: "ping", accountId: S.accountId, source: "desktop" });
      if (request !== S.statusRequest) return;
      S.accountStatusLoaded = true;
      if (!r?.ok) {
        S.account = null;
        S.accountStatusError = r?.error || "Hisob holati olinmadi";
        connection(false, S.accountStatusError, "account");
        return;
      }
      S.account = r;
      S.accountStatusError = "";
      const ready = r.hasSession === true && !!r.sidecar;
      if (ready) connection(true, "", "account");
      else connection(false, r.hasSession === false ? "Hisob hali ulanmagan" : "Sidecar offline", "account");
    } catch (e) {
      if (request !== S.statusRequest) return;
      S.accountStatusLoaded = true;
      S.account = null;
      S.accountStatusError = e.message || "Hisob holati tekshirilmadi";
      connection(false, S.accountStatusError, "account");
    }
  }

  async function refreshAccount() {
    S.dialogsSig = ""; S.messagesSig = "";
    try {
      await Promise.all([loadAccountStatus(), loadDialogs()]);
      await pollLive();
    } catch (e) {
      showToast(`Hisobni yangilashda xato: ${e.message || "qayta urinib ko'ring"}`, "error");
    }
  }

  /** Account almashganda eski account'ning so'rovlari va UI holati saqlanmaydi. */
  async function switchAccount(accountId) {
    const next = String(accountId || "primary");
    if (next === S.accountId) {
      if (S.active) await refreshAccount();
      return;
    }
    const input = el("accountMessageInput");
    if (S.mode === "agent" && input) S.agentDraft = input.value;
    if (S.mode === "telegram" && S.currentPeer && input) {
      keepDraft(S.currentPeer, input.value);
    }
    stopLivePolling();
    window.AccountKit?.closeAll?.();
    avatarGeneration += 1; avatarCache.clear(); avatarQueue.length = 0; avatarPending.clear(); avatarActive = 0; S.avatarOff = false;
    thumbGeneration += 1; thumbCache.clear(); thumbQueue.length = 0; thumbPending.clear(); thumbActive = 0; S.thumbOff = false; S.thumbConfirmed = false;
    S.accountId = next;
    window.AccountShelf?.load();
    S.dialogRequest += 1; S.messagesRequest += 1; S.messageRevision += 1; S.composerRevision += 1;
    S.statusRequest += 1; S.dialogsLoadRequest += 1; S.dialogsPollRequest += 1; S.aiRequest += 1;
    S.loading = false; S.loadingOlder = false; S.liveRequest = 0;
    S.dialogs = []; S.dialogsLoaded = false; S.currentPeer = null; S.currentName = "";
    S.folder = "all"; S.dialogFilter = "all"; S.dialogOrder = "recent";
    if (el("accountDialogSearch")) el("accountDialogSearch").value = "";
    if (el("accountDialogOrder")) el("accountDialogOrder").value = S.dialogOrder;
    S.chatCache.clear(); S.edit = null; S.shown = { peer: "", ids: new Set(), max: 0 };
    S.dialogsSig = ""; S.messagesSig = ""; S.foldersHtml = "";
    S.messages = []; S.messageQuery = ""; S.hasMore = true; S.newCount = 0; S.pinnedIndex = 0;
    S.account = null; S.accountStatusLoaded = false; S.accountStatusError = ""; S.lastSync = 0;
    S.links = { account: null, dialogs: null, messages: null }; S.linkReasons = { account: "", dialogs: "", messages: "" };
    S.connected = false; S.connectionReason = "";
    S.selected.clear(); S.selectMode = false; S.ai.busy = false; S.ai.peer = "";
    window.AccountPlayer?.stop?.();
    MD()?.stopRound?.();
    MD()?.forget?.();
    recorder()?.cancel();
    clearReply(); clearAttachment(true); hideConfirm(); closeMediaPreview(); closeModal(); closeContextMenu();
    if (el("accountMessageSearch")) el("accountMessageSearch").value = "";
    if (input) { input.value = S.mode === "agent" ? S.agentDraft : ""; autoGrow(); }
    renderConnection(); renderHeader(); renderDialogList(); renderMessages({ force: true }); updateSelectionBar();
    if (S.active) {
      setMode(S.mode);
      plus("activate");
      try { await Promise.all([loadAccountStatus(), loadDialogs()]); }
      catch { /* loader'lar o'z xatosini connection'ga yozadi */ }
      startLivePolling();
      window.AccountAttach?.resume();
    }
  }

  // ---------- Yuborish (✅ tasdiq bilan) ----------
  function hideConfirm() { setHidden("accountSendConfirm", true); S.pending = null; }

  function setPending(pending, label) {
    S.pending = { ...pending, revision: S.messageRevision, composerRevision: S.composerRevision };
    setText("accountConfirmText", label);
    setHidden("accountSendConfirm", false);
    const button = el("btnAccountConfirmSend");
    if (button) button.disabled = false;
    if (button?.focus) setTimeout(() => button.focus(), 0);
  }

  const DIRECT_TOOLS = new Set(["send_rich", "sticker_send", "dice", "inline_send"]);
  /** Egasi Enter/tugmani bosdi: tasdiq yoqilmagan bo'lsa xabar shu zahoti navbatga tushadi. */
  function sendOrAsk(pending, label) {
    const args = pending.args || {};
    const plain = !pending.story && !args.schedule && !args.whenOnline && !pending.payload?.scheduleAt;
    const message = pending.tool ? DIRECT_TOOLS.has(pending.tool) : !pending.live || ["send", "reply"].includes(pending.payload?.action);
    if (!direct() || !plain || !message) return setPending(pending, label);
    hideConfirm();
    const typed = !pending.tool || pending.tool === "send_rich";
    if (typed) {
      const input = el("accountMessageInput");
      if (input) { input.value = ""; S.composerRevision += 1; autoGrow(); }
      keepDraft(pending.peer, "");
      clearAttachment(false);
    }
    outbox().push(pending, { reply: S.replyTo ? { id: S.replyTo, name: S.replyName, text: S.replyProtected ? "Maxfiy xabar" : S.replyText } : null });
    if (S.replyTo && (typed || args.replyTo)) clearReply();
    updateContextBars();
    const past = plus("frozen") === true;
    plus("sent", pending);
    S.unreadFromId = ""; S.newCount = 0;
    if (past) return plus("toLatest");
    return renderMessages({ force: true });
  }

  /** Reaksiya, tahrir kabi bitta bosishlik amallar: tasdiq yoqilgan bo'lsa eski yo'l. */
  async function runLive(action, payload, label, done = "") {
    if (!direct()) return queueLive(action, payload, label);
    const accountId = S.accountId;
    let r;
    try { r = await accountApi("/api/live", "POST", { action, ...payload, accountId, source: "desktop", confirm: true }); }
    catch (e) { r = { ok: false, error: e.message || "ulanish xatosi" }; }
    if (accountId !== S.accountId) return r;
    if (!r?.ok) showToast(`Bajarilmadi: ${r?.error || "noma'lum xato"}`, "error");
    else if (done) showToast(done, "success");
    pollLive();
    return r;
  }

  function startEdit(m) {
    const input = el("accountMessageInput"); if (!input) return;
    if (S.edit) cancelEdit();
    clearReply();
    S.edit = { id: messageId(m), peer: String(S.currentPeer), was: String(m.text || ""), draft: input.value };
    input.value = S.edit.was; S.composerRevision += 1; autoGrow(); updateContextBars();
    input.focus?.(); try { input.setSelectionRange(input.value.length, input.value.length); } catch { /* test muhiti */ }
  }
  function cancelEdit() {
    if (!S.edit) return;
    const input = el("accountMessageInput"), draft = S.edit.draft;
    S.edit = null;
    if (input) { input.value = draft; S.composerRevision += 1; autoGrow(); }
    updateContextBars();
  }
  async function saveEdit(text) {
    const edit = S.edit;
    if (!text) return showToast("Matn bo'sh qoldirilmasin.", "warn");
    cancelEdit();
    if (text === edit.was) return undefined;
    const m = S.messages.find((row) => messageId(row) === edit.id);
    if (m) { m.text = text; m.edited = true; renderMessages({ preserveScroll: true, force: true }); }
    const r = await runLive("edit", { peer: edit.peer, msgId: edit.id, text }, `Tahrirlash: #${edit.id}`);
    if (r?.ok !== true && m && m.text === text) { m.text = edit.was; renderMessages({ preserveScroll: true, force: true }); }
    return r;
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
    const input = el("accountMessageInput");
    const raw = String(input?.value || "");
    if (raw.length > COMPOSER_LIMIT) return showToast(`Xabar ${COMPOSER_LIMIT} belgidan oshmasin.`, "warn");
    if (S.mode === "agent") return sendAgent();
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    const text = raw.trim();
    if (S.edit) return saveEdit(text);
    if (!text && !S.attachment) return showToast("Xabar matnini kiriting yoki fayl tanlang.", "warn");
    let scheduleAt = 0;
    try { scheduleAt = scheduleValue(); } catch (e) { return showToast(e.message, "warn"); }
    const advanced = !!S.attachment || !!scheduleAt;
    const special = plus("compose", { text, replyTo: S.replyTo || 0, scheduleAt, attachment: !!S.attachment });
    const replyTo = S.replyTo || special?.replyTo || 0;
    const payload = {
      action: replyTo ? "reply" : "send", peer: S.currentPeer, text,
      replyTo, scheduleAt, accountId: S.accountId,
    };
    if (special?.silent) payload.silent = true;
    if (S.attachment) {
      payload.file = S.attachment.file; payload.kind = fileKind(S.attachment);
      const extra = recorder()?.extra?.(S.attachment);
      if (extra?.viewOnce && scheduleAt) return showToast("Bir martalik xabarni keyinga qoldirib bo'lmaydi: vaqtni yoki «1» belgisini olib tashlang.", "warn");
      Object.assign(payload, extra);
    }
    const short = (value) => String(value || "").replace(/\s+/g, " ").slice(0, 220);
    if (special?.tool) {
      sendOrAsk({ tool: special.tool, args: special.args, peer: S.currentPeer, name: S.currentName, accountId: S.accountId }, `${S.currentName}: ${short(text)}${special.note || ""}${scheduleAt ? ` (${fullDate(scheduleAt)} da)` : ""}`);
      return;
    }
    if (advanced) {
      sendOrAsk({ live: true, peer: S.currentPeer, name: S.currentName, payload, accountId: S.accountId, media: S.attachment ? { name: S.attachment.name, kind: payload.kind, size: S.attachment.size } : null }, `${S.currentName}: ${short(text || S.attachment.name)}${payload.viewOnce ? " (bir martalik)" : ""}${payload.trim ? " (kesilgan)" : ""}${payload.silent ? " (ovozsiz)" : ""}${scheduleAt ? ` (${fullDate(scheduleAt)} da)` : ""}`);
      return;
    }
    // Oddiy yo'l 3500 belgida kesadi: uzun matn to'liq ketishi uchun boy yuborish ishlatiladi.
    if (text.length > 3500 && direct()) return sendOrAsk({ tool: "send_rich", args: { text, ...(S.replyTo ? { replyTo: S.replyTo } : {}) }, peer: S.currentPeer, name: S.currentName, accountId: S.accountId }, "");
    sendOrAsk({ live: false, peer: S.currentPeer, name: S.currentName, text, replyTo: S.replyTo || 0, accountId: S.accountId }, `${S.currentName}: ${short(text)}`);
  }

  async function confirmSend() {
    const p = S.pending;
    if (!p) return;
    const messagesRequest = ++S.messagesRequest;
    p.messagesRequest = messagesRequest;
    const ownsRequest = () => p.messagesRequest === messagesRequest && messagesRequest === S.messagesRequest && (S.pending === p || S.pending === null);
    const button = el("btnAccountConfirmSend");
    if (button) button.disabled = true;
    try {
      const r = p.tool
        ? await accountApi("/api/account", "POST", { action: "tools", tool: p.tool, peer: p.peer, args: p.args || {}, accountId: p.accountId || S.accountId, source: "desktop", confirm: true })
        : p.live
        ? await accountApi("/api/live", "POST", { ...p.payload, accountId: p.accountId || S.accountId, source: "desktop", confirm: true })
        : await accountApi("/api/account", "POST", { action: "send", peer: p.peer, text: p.text, replyTo: p.replyTo || 0, accountId: p.accountId || S.accountId, source: "desktop", confirm: true });
      if (!r?.ok) {
        if (ownsRequest() && p.revision === S.messageRevision) apiConnection("messages", r);
        return showToast(`Bajarilmadi: ${r?.error || "noma'lum xato"}`, "error");
      }
      const attachment = p.payload?.file;
      if (attachment && window.desktopAPI?.accountRelease) {
        try { await window.desktopAPI.accountRelease(attachment); } catch { /* sidecar faylini keyinchalik tozalaydi */ }
      }
      const isMessage = p.tool ? p.tool === "send_rich" : !p.live || ["send", "reply"].includes(p.payload?.action);
      const ownsConfirmation = (S.pending === p || S.pending === null) && p.messagesRequest === messagesRequest;
      const currentChatContext = S.active && S.mode === "telegram" && ownsConfirmation && !p.story && String(S.currentPeer) === String(p.peer) && p.revision === S.messageRevision;
      const currentMessage = isMessage && currentChatContext && p.composerRevision === S.composerRevision;
      const ownsUi = S.pending === p || currentChatContext;
      if (p.story && S.pending === p) clearStoryAttachment(false);
      if (ownsRequest()) apiConnection("messages", r);
      showToast(`${p.name}: bajarildi.`, "success");
      if (p.live && ["forward", "copy", "delete"].includes(p.payload?.action) && (S.selectMode || S.selected.size)) clearSelection();
      if (currentMessage) {
        const input = el("accountMessageInput"); if (input) { input.value = ""; S.composerRevision += 1; autoGrow(); }
        const schedule = el("accountScheduleInput"); if (schedule) schedule.value = "";
        keepDraft(p.peer, "");
        clearReply(); clearAttachment(false);
      } else if (isMessage) {
        // Eski chat'ning faqat eski yuborilgan draft'i tozalanadi; yangi qoralama saqlanadi.
        const sentText = String(p.tool ? p.args?.text || "" : p.live ? p.payload?.text || "" : p.text || "");
        const savedDraft = S.drafts.get(draftKey(p.peer));
        if (savedDraft === undefined || savedDraft === "" || savedDraft === sentText) keepDraft(p.peer, "");
      } else if (p.tool && currentChatContext && p.args?.replyTo) clearReply(); // stiker javob sifatida ketdi
      if (currentChatContext) plus("sent", p);
      if (ownsUi) {
        hideConfirm();
        updateScheduleChip();
        setText("accountLiveStatus", "");
      }
      if (currentChatContext && S.currentPeer) await openDialog(S.currentPeer, S.currentName, S.messageQuery);
    } catch (e) {
      if (ownsRequest() && p.revision === S.messageRevision) apiException("messages", e);
      showToast(`Bajarilmadi: ${e.message || "ulanish xatosi"}`, "error");
    } finally { if (button && (!S.pending || (S.pending === p && p.messagesRequest === messagesRequest))) button.disabled = false; }
  }

  function scheduleAgentJobs(delay = 2500) {
    clearTimeout(S.agentJobsTimer);
    S.agentJobsTimer = null;
    if (S.active && S.mode === "agent" && !S.agentJobsPolling && S.agentHistory.some((item) => item.jobId && !item.jobDone)) {
      S.agentJobsTimer = setTimeout(refreshAgentJobs, delay);
    }
  }

  async function refreshAgentJobs() {
    S.agentJobsTimer = null;
    if (!S.active || S.mode !== "agent" || S.agentJobsPolling) return;
    const pending = S.agentHistory.filter((item) => item.jobId && !item.jobDone).slice(0, 6);
    if (!pending.length) return;
    S.agentJobsPolling = true;
    let changed = false;
    const labels = { done: "Tayyor", running: "Ishlayapti", queued: "Navbatda", timeout: "Vaqt tugadi", cancelled: "Bekor qilindi", error: "Xato", failed: "Bajarilmadi" };
    try {
      const results = await Promise.allSettled(pending.map((item) => apiCall("/api/job-result", "POST", { id: item.jobId })));
      results.forEach((entry, index) => {
        const result = entry.status === "fulfilled" ? entry.value : null;
        if (!result || result.ok === false) return;
        const item = pending[index];
        if (result.found === false && Date.now() - toMs(item.date) > 60000) {
          item.jobStatus = "Natija topilmadi";
          item.jobDone = true;
          changed = true;
        } else if (result.found) {
          const status = labels[result.status] || "Holat yangilanmoqda";
          const label = result.status === "queued" && result.position > 0 ? `${status} · ${result.position}-o‘rin` : status;
          if (item.jobStatus !== label || result.done) changed = true;
          item.jobStatus = label;
          if (result.done) {
            item.jobDone = true;
            const files = Array.isArray(result.files) ? result.files : [];
            item.text = [result.text || "Natija matni saqlanmagan.", ...files].join("\n");
          }
        }
      });
    } finally {
      S.agentJobsPolling = false;
      if (changed && S.active && S.mode === "agent") renderMessages();
      scheduleAgentJobs();
    }
  }

  async function sendAgent() {
    const input = el("accountMessageInput");
    const text = input?.value.trim();
    if (!text) return showToast("Agentga xabar yozing.", "warn");
    if (S.agentBusy) return showToast("Agent hali javob yozmoqda...", "info");
    S.agentHistory.push({ role: "user", text, date: Math.floor(Date.now() / 1000) });
    S.agentDraft = "";
    if (input) { input.value = ""; S.composerRevision += 1; autoGrow(); }
    const revision = S.composerRevision;
    S.agentBusy = true;
    renderHeader(); renderMessages();
    const history = S.agentHistory.slice(0, -1).filter((m) => !m.jobId || m.jobDone).slice(-20).map((m) => ({ role: m.role, text: m.text }));
    let r;
    try { r = await apiCall("/api/chat-message", "POST", { message: text, target: "kibriddin", history }); }
    catch (e) { r = { ok: false, error: e.message || "Agent so'rovida xato" }; }
    finally { S.agentBusy = false; }
    if (!r?.ok) {
      if (input && S.mode === "agent" && S.composerRevision === revision && !input.value) {
        input.value = text;
        S.agentDraft = text;
        autoGrow();
      }
      S.agentHistory.push({ role: "model", text: `Xato: ${r?.error || "agent javob bermayapti"}`, date: Math.floor(Date.now() / 1000) });
      renderHeader(); renderMessages();
      return showToast(`Agent javob bermadi: ${r?.error || "noma'lum xato"}`, "error");
    }
    const job = r.kind === "task" && Number.isSafeInteger(r.job?.id) ? { jobId: r.job.id, jobStatus: "Qabul qilindi" } : {};
    S.agentHistory.push({ role: "model", text: r.reply || "Javob olindi.", name: r.agentName || "AI Agent", date: Math.floor(Date.now() / 1000), ...job });
    renderHeader(); renderMessages();
    scheduleAgentJobs(0);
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
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) { await navigator.clipboard.writeText(String(text || "")); showToast(done, "success"); return; }
    } catch { /* pastga */ }
    showToast("Nusxalab bo'lmadi.", "warn");
  }

  function openForwardModal(action, ids) {
    const list = [...new Set(ids.map((id) => String(id)).filter(Boolean))];
    if (!list.length) return showToast("Avval xabarlarni tanlang.", "warn");
    window.AccountForward?.open({ peer: S.currentPeer, ids: list, copy: action === "copy" });
  }

  function openDeleteModal(ids) {
    const list = [...new Set(ids.map((id) => String(id)).filter(Boolean))];
    if (!list.length) return showToast("Avval xabarlarni tanlang.", "warn");
    openModal(list.length > 1 ? `${list.length} ta xabarni o‘chirish` : "Xabarni o‘chirish", `
      <label class="account-check"><input type="checkbox" id="accountLiveRevoke"> Hamma uchun o‘chirish (revoke)</label>
      <p class="account-modal-note">Shaxsiy chat va oddiy guruhda standart holatda faqat sizda o‘chadi. Kanal/megaguruhda «Hamma uchun» ni aniq tanlash kerak; revoke faqat o‘z xabaringizda ishlaydi.</p>`,
    () => {
      const revoke = !!el("accountLiveRevoke")?.checked;
      const payload = { peer: S.currentPeer, revoke };
      if (list.length > 1) payload.msgIds = list; else payload.msgId = list[0];
      queueLive("delete", payload, `O‘chirish: ${list.length} xabar · ${revoke ? "hamma uchun" : "faqat sizda"}`);
    });
  }

  function openMessageAction(action, id) {
    if (!S.currentPeer) return showToast("Avval suhbatni tanlang.", "warn");
    const m = S.messages.find((row) => messageId(row) === String(id));
    if (!m) return showToast("Xabar topilmadi; chatni yangilang.", "warn");
    const msgId = messageId(m);
    closeContextMenu();
    if (action === "bookmark") return window.AccountShelf?.toggle(m);
    if (plus("messageAction", action, m)) return;
    if (action === "select") return beginSelection(msgId);
    if (action === "poll_stop") {
      if (!m.poll || m.poll.protected || m.poll.closed) return showToast("Bu so'rovnomani to'xtatib bo'lmaydi.", "warn");
      if (!m.out) return showToast("Faqat o'zingiz yaratgan so'rovnomani to'xtatishingiz mumkin.", "warn");
      return queueLive("poll_stop", { peer: S.currentPeer, msgId }, `So'rovnomani to'xtatish: #${msgId}`);
    }
    if (action === "link") {
      const link = messageLink(m);
      if (!link) return showToast("Bu chat uchun shaxsga yo‘naltirilgan xabar havolasi mavjud emas.", "info");
      return copyText(link, "Xabar havolasi nusxalandi");
    }
    if (action === "saved") {
      if (isProtected(m)) return showToast("Maxfiy xabarni Saved Messages’ga yuborish mumkin emas.", "warn");
      return runLive("forward", { peer: "me", fromPeer: S.currentPeer, ...(albumOf(msgId).length > 1 ? { msgIds: albumOf(msgId) } : { msgId }) }, `Saqlangan xabarlar: #${msgId}`, "Saqlangan xabarlarga qo'shildi");
    }
    if (action === "reply") {
      S.composerRevision += 1;
      if (S.pending) hideConfirm();
      S.replyTo = Number(msgId) || msgId; S.replyName = m.out ? "Siz" : (m.from_name || S.currentName);
      S.replyText = m.text || (m.has_media ? kindInfo(m.media_kind)[1] : ""); S.replyProtected = isProtected(m);
      updateContextBars(); el("accountMessageInput")?.focus?.(); return;
    }
    if (action === "reply" && S.edit) cancelEdit();
    if (action === "quick-react" || action === "more") return openContextMenu(msgId, null);
    if (action === "preview") return openMediaPreview(m);
    if (action === "download" || action === "downloadas") return downloadMedia(m, action === "downloadas");
    if (action === "copytext") {
      if (isProtected(m)) return showToast("Maxfiy xabar matni nusxalanmaydi.", "warn");
      return copyText(m.text || "", "Matn nusxalandi");
    }
    if (action === "translate") {
      if (isProtected(m)) return showToast("Maxfiy xabar AI ga yuborilmaydi.", "warn");
      return runAssist("translate", { text: m.text || "", lang: "uz" });
    }
    if (action === "forward" || action === "copy") {
      if (isProtected(m)) return showToast("Bu maxfiy kontent forward/copy qilinmaydi.", "warn");
      return openForwardModal(action, albumOf(msgId));
    }
    if (action === "edit") {
      if (!m.out) return showToast("Faqat o'z xabaringizni tahrirlash mumkin.", "warn");
      if (plus("edit", m)) return; // bezakli matn: bezagi yo'qolmasin
      if (direct() && m.text) return startEdit(m);
      openModal("Xabarni tahrirlash", `<label>Yangilangan matn <textarea id="accountLiveText">${esc(m.text || "")}</textarea></label>`, () => {
        const text = modalValue("accountLiveText").trim();
        if (!text) throw new Error("Matn bo'sh qoldirilmasligi kerak.");
        return runLive("edit", { peer: S.currentPeer, msgId, text }, `Tahrirlash: #${msgId}`).then(() => { if (direct()) closeModal(); });
      });
      return;
    }
    if (action === "remind") return window.AccountFocus?.remind({ peer: S.currentPeer, name: window.AccountChat.current().name, msgId, text: isProtected(m) ? "" : m.text || "" });
    if (action === "delete") return openDeleteModal(albumOf(msgId));
    if (action === "reaction") {
      openModal("Reaksiya qo'shish", `<label>Emoji <input id="accountLiveReaction" value="👍" maxlength="64"></label><p class="account-modal-note">Bo'sh qoldirsangiz reaksiyani olib tashlaysiz.</p>`, () => {
        const reaction = modalValue("accountLiveReaction");
        if (direct()) closeModal();
        runLive("reaction", { peer: S.currentPeer, msgId, reaction }, `Reaksiya: #${msgId}`);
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
    if (direct()) {
      // Bosilgan zahoti ko'rinadi; xato bo'lsa keyingi yangilanish asl holatni qaytaradi.
      const rows = (m.reactions || []).map((r) => (r.mine ? { ...r, mine: false, n: (Number(r.n) || 1) - 1 } : { ...r })).filter((r) => Number(r.n) > 0);
      if (!remove) { const same = rows.find((r) => r.e === emoji && !r.d); if (same) { same.n = (Number(same.n) || 0) + 1; same.mine = true; } else rows.push({ e: emoji, n: 1, mine: true }); }
      m.reactions = rows;
      renderMessages({ preserveScroll: true, force: true });
    }
    runLive("reaction", { peer: S.currentPeer, msgId: messageId(m), reaction: remove ? "" : emoji }, remove ? `Reaksiyani olib tashlash: #${messageId(m)}` : `Reaksiya ${emoji}: #${messageId(m)}`);
  }

  // ---------- Kontekst menyu (o'ng tugma / ⋯) ----------
  function closeContextMenu() {
    const menu = el("accountContextMenu");
    if (menu) menu.hidden = true;
    S.ctxMsgId = "";
  }

  function openContextMenu(msgId, event, reactsOnly = false) {
    const menu = el("accountContextMenu");
    const m = S.messages.find((row) => messageId(row) === String(msgId));
    if (!menu || !m) return;
    const prot = isProtected(m);
    const kind = String(m.media_kind || "").toLowerCase();
    const media = !!(m.has_media || m.media_kind) && !prot && DOWNLOADABLE.has(kind);
    const items = [
      ["reply", "reply", "Javob berish"],
      !prot && window.AccountShelf ? ["bookmark", "bookmark", window.AccountShelf.has(id) ? "Belgini olib tashlash" : "Shu qurilmada belgilash"] : null,
      m.text && !prot ? ["copytext", "copy", "Matnni nusxalash"] : null,
      m.text && !prot ? ["translate", "translate", "Tarjima qilish"] : null,
      media ? ["preview", "eye", "Ko'rish"] : null,
      media ? ["download", "download", "Yuklab olish"] : null,
      media ? ["downloadas", "folder", "Joyini tanlab saqlash..."] : null,
      !prot ? ["forward", "forward", "Ulashish"] : null,
      !prot ? ["copy", "send", "Nusxa yuborish"] : null,
      !prot ? ["saved", "send", "Saqlanganlarga yuborish"] : null,
      messageLink(m) ? ["link", "link", "Xabar havolasini nusxalash"] : null,
      ["select", "check", "Xabarlarni tanlash"],
      m.out && !m.poll && !m.todo && !MD()?.partOf?.(m) ? ["edit", "edit", "Tahrirlash"] : null,
      [m.pinned ? "unpin" : "pin", "tack", m.pinned ? "Qadashni olib tashlash" : "Qadash"],
      m.poll && m.out && !m.poll.closed ? ["poll_stop", "stop", "So'rovnomani to'xtatish"] : null,
      ["reaction", "smile", "Boshqa reaksiya"],
      window.AccountFocus ? ["remind", "clock", "Eslatma qo'yish"] : null,
      ...(plus("contextItems", m) || []),
      ["delete", "trash", "O'chirish", "danger"],
    ].filter(Boolean);
    menu.innerHTML = `<div class="tg-ctx-reacts">${QUICK_REACTIONS.map((e) => `<button type="button" data-quick-react="${esc(e)}" data-msg-id="${esc(msgId)}" title="${esc(e)}">${esc(e)}</button>`).join("")}</div>
      ${items.map(([action, icon, label, cls]) => `<button type="button" class="tg-ctx-item${cls ? ` ${cls}` : ""}" data-live-action="${action}" data-msg-id="${esc(msgId)}"><span>${ico(icon)}</span>${esc(label)}</button>`).join("")}
      <div class="tg-ctx-foot">${esc(fullDate(toMs(m.date)))} · #${esc(msgId)}</div>`;
    menu.classList?.toggle("reacts-only", reactsOnly);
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
    if (reactsOnly && event?.clientX !== undefined) { x -= w / 2; y -= h + 14; }
    menu.style.left = `${Math.max(8, Math.min(x, vw - w - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, vh - h - 8))}px`;
  }

  // ---------- Popover'lar: biriktirish, emoji, AI ----------
  const POPOVERS = [["accountLiveToolbar", "btnAccountAttachMenu"], ["accountStickerPanel", "btnAccountStickers"], ["accountEmojiPanel", "btnAccountEmoji"], ["accountAiMenu", "btnAccountAiMenu"], ["accountMeMenu", "btnAccountMe"]];

  function closePopovers(except = "") {
    POPOVERS.forEach(([id, btn]) => {
      if (id === except) return;
      setHidden(id, true);
      el(btn)?.classList.toggle("active", false);
      el(btn)?.setAttribute?.("aria-expanded", "false");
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
    el(btn)?.setAttribute?.("aria-expanded", String(open));
    if (open && id === "accountStickerPanel") window.AccountPlusMedia?.openPanel?.();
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
    S.composerRevision += 1;
    if (S.pending) hideConfirm();
    const pos = start + text.length;
    try { input.setSelectionRange(pos, pos); } catch { /* test muhiti */ }
    input.focus?.();
    autoGrow();
    updateDialogDraft(input.value);
  }

  // ---------- AI yordamchi: xulosa va javob taklifi (hech narsa yubormaydi) ----------
  function closeAiCard() {
    S.aiRequest += 1;
    S.ai = { busy: false, mode: "", text: "", error: "", peer: "", args: null };
    setHidden("accountAiCard", true);
  }

  function renderAiCard() {
    const card = el("accountAiCard");
    if (!card) return;
    if (!S.ai.mode) { card.hidden = true; return; }
    card.hidden = false;
    const [icon, title, wait] = AI_MODES[S.ai.mode] || AI_MODES.summary;
    const reply = S.ai.mode === "reply" || !!S.ai.args?.draft; // natija yozish maydoniga qo'yilishi mumkin
    const body = S.ai.busy
      ? '<div class="tg-ai-loading"><span class="tg-spinner"></span>' + esc(wait) + "</div>"
      : S.ai.error ? `<div class="tg-ai-error">${esc(S.ai.error)}</div>` : `<div class="tg-ai-text">${esc(S.ai.text)}</div>`;
    const actions = S.ai.busy ? "" : [
      reply && S.ai.text ? '<button type="button" class="tg-btn primary" data-ai-action="use">Qoralamaga qo\'yish</button>' : "",
      S.ai.text ? '<button type="button" class="tg-btn" data-ai-action="copy">Nusxalash</button>' : "",
      `<button type="button" class="tg-btn" data-ai-action="retry">Qayta</button>`,
    ].join("");
    card.innerHTML = `<div class="tg-ai-head"><b>${ico(icon)}${title}</b><span>${esc(S.currentName)}</span><button type="button" class="tg-icon-btn" data-ai-action="close" title="Yopish">${ico("x") || "✕"}</button></div>${body}<div class="tg-ai-actions">${actions}<small>AI faqat matn taklif qiladi. Yuborish baribir tasdiq bilan.</small></div>`;
  }

  const AI_MODES = {
    summary: ["doc", "AI chat xulosasi", "AI so'nggi 40 ta xabarni tahlil qilmoqda..."],
    reply: ["bulb", "AI javob taklifi", "AI so'nggi 40 ta xabarni tahlil qilmoqda..."],
    actions: ["tasks", "Kelishuv va vazifalar", "AI kelishuvlarni ajratmoqda..."],
    polish: ["edit", "Tuzatilgan qoralama", "AI matnni tuzatmoqda..."],
    translate: ["translate", "Tarjima", "AI tarjima qilmoqda..."],
  };

  /** extra: polish/translate uchun { text, lang, draft }. draft = natija yozish maydoniga tegishli. */
  async function runAssist(mode, extra = null) {
    closePopovers();
    if (S.mode !== "telegram" || !S.currentPeer) return showToast("Avval Telegram suhbatini tanlang.", "warn");
    if (S.ai.busy) return;
    const peer = String(S.currentPeer);
    const selectedMode = AI_MODES[mode] ? mode : "summary";
    const onText = selectedMode === "polish" || selectedMode === "translate";
    const args = onText ? extra || { text: String(el("accountMessageInput")?.value || "").trim(), lang: el("accountAiLang")?.value || "ru", draft: true } : null;
    if (onText && !args.text) return showToast("Avval xabar matnini yozing.", "warn");
    const request = ++S.aiRequest;
    S.ai = { busy: true, mode: selectedMode, text: "", error: "", peer, args };
    renderAiCard();
    let r;
    try {
      r = await accountApi("/api/account", "POST", { action: "assist", peer, mode: selectedMode, ...(args ? { text: args.text, lang: args.lang } : {}) });
    } catch (e) {
      r = { ok: false, error: e.message || "AI so'rovida xato" };
    }
    if (request !== S.aiRequest || S.ai.peer !== peer || S.ai.mode !== selectedMode) return;
    S.ai.busy = false;
    if (!r?.ok || !r.text) S.ai.error = r?.error || "AI javob bermadi. Dvigatel ulanganini tekshiring.";
    else S.ai.text = String(r.text);
    renderAiCard();
  }

  function aiAction(action) {
    if (action === "close") return closeAiCard();
    if (action === "retry") return runAssist(S.ai.mode, S.ai.args);
    if (action === "copy") return copyText(S.ai.text, "AI matni nusxalandi");
    if (action === "use") {
      const input = el("accountMessageInput");
      if (input) { input.value = S.ai.text; S.composerRevision += 1; if (S.pending) hideConfirm(); autoGrow(); updateDialogDraft(input.value); input.focus?.(); }
      closeAiCard();
      showToast("Taklif qoralamaga qo'yildi. Tahrirlab, Enter bosing.", "info");
    }
  }

  // ---------- Qidiruv ----------
  function setSearchOpen(open, focus = true) {
    S.searchOpen = !!open;
    setHidden("accountMessageSearchBar", !S.searchOpen);
    el("btnAccountSearchToggle")?.classList.toggle("active", S.searchOpen);
    el("btnAccountSearchToggle")?.setAttribute?.("aria-expanded", String(S.searchOpen));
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
        const sheet = window.AccountAttach;
        if (sheet) { clearAttachment(true); window.desktopAPI.accountRead?.(staged.file).then((p) => sheet.open([{ ...sheet.item(staged), preview: p?.ok ? p.dataUrl : "" }])).catch(() => sheet.open([sheet.item(staged)])); return; }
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
    const r = await accountApi("/api/live", "POST", { action: "stories", peer: "me", source: "desktop", confirm: false });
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
      const r = await accountApi("/api/live", "POST", { action: "story_views", storyId: id, source: "desktop", confirm: false });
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

  // ---------- Ovozli va dumaloq xabar (yozish oynasi account-recorder.js da) ----------
  const recorder = () => window.AccountRecorder;
  /** Yozilgan media biriktiriladi; yuborish odatdagi ✅ tasdiqdan o'tadi. */
  function stageMedia(attachment) {
    clearAttachment(true);
    S.attachment = attachment;
    updateContextBars();
    setText("accountLiveStatus", "Tayyor: yuborishda ✅ tasdiq so'raladi");
  }

  // ---------- Media ko'rish / yuklab olish (account-media.js, account-viewer.js) ----------
  /** list berilsa (masalan, umumiy media oynasidan) shu ro'yxat ichida varaqlanadi. */
  function openMediaPreview(message, { peer = S.currentPeer, list = null, from = null } = {}) {
    if (isProtected(message)) return showToast("Maxfiy media ko'rsatilmaydi.", "warn");
    const media = MD();
    if (!media) return undefined;
    const kind = media.kindOf(message);
    if (["ovozli xabar", "audio"].includes(kind) && !list) return media.playAudio(messageId(message));
    if (media.documentViewable?.(message)) {
      media.pauseAll();
      return window.AccountDocuments?.open(message, { peer });
    }
    if (!media.viewable(message) && kind !== "dumaloq video" && kind !== "stiker") return media.save(message, peer);
    media.pauseAll();
    return window.AccountViewer?.open(message, { peer, list, from });
  }
  const closeMediaPreview = () => window.AccountViewer?.close();
  const downloadMedia = (message, choose = false) => MD()?.save(message, S.currentPeer, choose);

  async function jumpToMessage(id) {
    const find = () => [...(el("accountMessages")?.querySelectorAll("[data-message-id]") || [])].find((node) => node.dataset.messageId === String(id));
    let row = find();
    const direct = typeof window.AccountPlus?.openAround === "function"; // uzoq xabarga birdan o'tish
    for (let i = 0; !row && i < (direct ? 1 : 5) && S.hasMore && !S.messageQuery; i += 1) {
      if (!(await loadOlder())) break;
      row = find();
    }
    if (!row && direct && S.currentPeer) {
      await window.AccountPlus.openAround(S.currentPeer, S.currentName, id);
      return find() ? undefined : showToast("Bu xabar topilmadi: o'chirilgan bo'lishi mumkin.", "info");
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
    const liveModalOpen = el("accountLiveModal")?.hidden === false;
    const mediaModalOpen = el("accountMediaModal")?.hidden === false;
    const studioModalOpen = el("mediaStudioModal")?.hidden === false;
    const authModalOpen = el("account2faModal")?.hidden === false;
    const modalOpen = liveModalOpen || mediaModalOpen || studioModalOpen || authModalOpen;
    if (event.key === "Escape") {
      if (authModalOpen) return; // 2FA oynasi o'z Escape handler'iga ega
      if (studioModalOpen) { event.preventDefault(); window.MediaStudio?.close?.(); return; }
      if (mediaModalOpen) { event.preventDefault(); return closeMediaPreview(); }
      if (liveModalOpen) { event.preventDefault(); return closeModal(); }
      const menu = el("accountContextMenu");
      if (menu && !menu.hidden) return closeContextMenu();
      if (POPOVERS.some(([id]) => el(id)?.hidden === false)) return closePopovers();
      if (S.pending) return hideConfirm();
      if (S.replyTo) return clearReply();
      if (S.selectMode || S.selected.size) return clearSelection();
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
    el("btnAccountStatusRefresh")?.addEventListener("click", refreshAccount);
    el("btnAccountNewChat")?.addEventListener("click", openNewChat);
    el("btnAccountNewChatToggle")?.addEventListener("click", () => {
      const row = el("accountNewChatRow"); if (!row) return;
      row.hidden = !row.hidden;
      if (!row.hidden) el("accountNewPeer")?.focus?.();
    });
    el("accountNewPeer")?.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); openNewChat(); } });
    el("accountDialogSearch")?.addEventListener("input", () => renderDialogList());
    el("accountDialogFilter")?.addEventListener("change", (event) => setDialogFilter(event.target.value));
    el("accountDialogOrder")?.addEventListener("change", (event) => {
      S.dialogOrder = event.target.value;
      renderDialogList();
      el("accountDialogList")?.scrollTo?.({ top: 0 });
    });
    el("accountOverview")?.addEventListener("click", (event) => {
      const filter = event.target.closest("[data-account-filter]");
      if (filter) setDialogFilter(filter.dataset.accountFilter, true);
    });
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
    el("accountDialogList")?.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return; // document-level Alt+Arrow handler'ga qoldiramiz
      const items = [...(el("accountDialogList")?.querySelectorAll?.("[data-peer]") || [])];
      if (!items.length) return;
      const index = items.indexOf(document.activeElement);
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation?.();
        let next = index;
        if (event.key === "Home") next = 0;
        else if (event.key === "End") next = items.length - 1;
        else if (event.key === "ArrowDown") next = index < 0 ? 0 : Math.min(items.length - 1, index + 1);
        else next = index < 0 ? items.length - 1 : Math.max(0, index - 1);
        items[next]?.focus?.();
        return;
      }
      if (event.key === "Enter") {
        const item = event.target.closest?.("[data-peer]") || items[index];
        if (item) { event.preventDefault(); event.stopPropagation?.(); openDialog(item.dataset.peer, item.dataset.name); }
      }
    });
    const messages = el("accountMessages");
    messages?.addEventListener("click", (event) => {
      const select = event.target.closest("[data-select-message]");
      if (select) {
        event.preventDefault();
        event.stopPropagation();
        toggleSelection(select.dataset.selectMessage);
        return;
      }
      if (outbox()?.click?.(event)) return;
      if (plus("messageClick", event)) return;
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
      if (S.selectMode && event.target.closest(".tg-bubble") && !event.target.closest(".tg-tools")) {
        const row = event.target.closest("[data-message-id]");
        if (row) return toggleSelection(row.dataset.messageId);
      }
      if (MD()?.click(event)) return;
      const play = event.target.closest("[data-play-media]");
      if (play) {
        if (!MD()) return showToast("Media moduli yuklanmadi. Sahifani qayta yuklang.", "error");
        MD().playAudio(play.dataset.playMedia);
        return;
      }
      const again = event.target.closest("[data-call-back]");
      if (again) {
        window.AccountCalls?.dial?.({ peer: S.currentPeer, name: S.currentName, video: again.dataset.callBack === "video" });
        return;
      }
      const button = event.target.closest("[data-live-action]");
      if (button) {
        if (button.dataset.liveAction === "quick-react" || button.dataset.liveAction === "more") {
          event.stopPropagation();
          // Klaviaturadan bosilganda (detail 0) sichqoncha nuqtasi yo'q: menyu xabar yonida ochiladi
          return openContextMenu(button.dataset.msgId, event.detail === 0 ? null : { clientX: event.clientX, clientY: event.clientY }, button.dataset.liveAction === "quick-react");
        }
        return openMessageAction(button.dataset.liveAction, button.dataset.msgId);
      }
    });
    messages?.addEventListener("dblclick", (event) => {
      if (S.mode !== "telegram" || event.target.closest("button, a, .tg-text")) return;
      const row = event.target.closest("[data-message-id]");
      const action = window.AccountShelf?.gesture() || "reply";
      if (row && action !== "off") openMessageAction(action, row.dataset.messageId);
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
        if (messages.scrollHeight - messages.scrollTop - messages.clientHeight < 200) plus("loadNewer");
      };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(run); else run();
    }, { passive: true });
    el("btnAccountScrollDown")?.addEventListener("click", async () => {
      const box = el("accountMessages"); if (!box) return;
      if (plus("frozen") && await plus("toLatest")) return;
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
    el("accountSelectionBar")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-selection-action]");
      if (!button) return;
      const action = button.dataset.selectionAction;
      if (action === "clear") return clearSelection();
      const ids = selectedIds();
      if (!ids.length) return showToast("Avval xabarlarni tanlang.", "warn");
      if (action === "forward" || action === "copy") return openForwardModal(action, ids);
      if (action === "delete") return openDeleteModal(ids);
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
    el("btnAccountMe")?.addEventListener("click", (event) => { event.stopPropagation(); togglePopover("accountMeMenu"); });
    el("btnAccountAttachMenu")?.addEventListener("click", (event) => { event.stopPropagation(); togglePopover("accountLiveToolbar"); });
    el("btnAccountStickers")?.addEventListener("click", (event) => { event.stopPropagation(); togglePopover("accountStickerPanel"); });
    el("btnAccountEmoji")?.addEventListener("click", (event) => { event.stopPropagation(); togglePopover("accountEmojiPanel"); });
    el("accountEmojiPanel")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-emoji]");
      if (button) insertAtCursor(button.dataset.emoji);
    });
    el("accountScheduleInput")?.addEventListener("input", scheduleChanged);
    el("accountScheduleInput")?.addEventListener("change", scheduleChanged);
    el("accountScheduleChip")?.addEventListener("click", (event) => {
      if (!event.target.closest("#btnAccountScheduleClear")) return;
      const input = el("accountScheduleInput"); if (input) input.value = "";
      scheduleChanged();
    });
    // Voice/round pointer va keyboard controls account-recorder.js da bir joyda bind qilinadi.
    el("btnAccountTelegramMode")?.addEventListener("click", () => setMode("telegram"));
    el("btnAccountAgentMode")?.addEventListener("click", () => setMode("agent"));
    el("btnAccountSend")?.addEventListener("click", requestSend);
    el("btnAccountConfirmSend")?.addEventListener("click", confirmSend);
    el("btnAccountCancelSend")?.addEventListener("click", hideConfirm);
    const input = el("accountMessageInput");
    input?.addEventListener("input", () => {
      S.composerRevision += 1;
      autoGrow();
      updateDialogDraft(input.value);
      if (S.pending) hideConfirm(); // matn o'zgarsa eski tasdiq bekor
    });
    input?.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); requestSend(); return; }
      if (event.key === "Escape" && S.edit) { event.preventDefault(); event.stopPropagation?.(); cancelEdit(); return; }
      if (event.key === "ArrowUp" && !input.value && S.mode === "telegram") {
        const own = [...S.messages].reverse().find((m) => m.out && m.text && !isProtected(m));
        if (own) { event.preventDefault(); openMessageAction("edit", messageId(own)); }
      }
    });
    el("btnAccountAttach")?.addEventListener("click", () => (window.AccountAttach ? window.AccountAttach.pick() : attachFile()));
    el("btnAccountMediaStudio")?.addEventListener("click", openMediaStudio);
    el("btnAccountStories")?.addEventListener("click", () => openStories().catch((e) => showToast(e.message || "Istoriyalarni yuklashda xato", "error")));
    el("btnAccountPoll")?.addEventListener("click", () => window.AccountRich?.openPoll());
    el("btnAccountTodo")?.addEventListener("click", () => window.AccountRich?.openTodo());
    el("btnAccountContact")?.addEventListener("click", openContact);
    el("btnAccountLocation")?.addEventListener("click", openLocation);
    el("btnAccountReplyCancel")?.addEventListener("click", () => (S.edit ? cancelEdit() : clearReply()));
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




    if (docOk) {
      document.addEventListener("keydown", onKeydown);
      document.addEventListener("click", (event) => {
        if (!S.active) return;
        // composedPath: bosilgan tugma panel qayta chizilganda yo'qolgan bo'lsa ham panel ichida deb biladi
        const inside = event.composedPath?.().some((n) => n.classList?.contains("tg-pop-wrap")) || event.target.closest?.(".tg-pop-wrap");
        if (!inside) closePopovers();
        if (!event.target.closest?.("#accountContextMenu")) closeContextMenu();
      });
      document.addEventListener("visibilitychange", () => { if (!document.hidden && S.active && S.mode === "telegram") pollLive(); });
    }
  }

  async function activate() {
    bind();
    S.accountId = String(window.AccountManager?.selectedId?.() || S.accountId || "primary");
    S.active = true;
    window.AccountShelf?.load();
    if (!S.agentHistory.length) S.agentHistory.push({ role: "model", text: "Assalomu alaykum! Men Makhsudov agents AI agentiman. Savol yoki topshiriq yozing.", name: "AI Agent", date: Math.floor(Date.now() / 1000) });
    setMode(S.mode);
    plus("activate");
    try { await Promise.all([loadAccountStatus(), loadDialogs()]); }
    catch { /* alohida loader'lar o'z xatosini connection'ga yozadi */ }
    startLivePolling();
    window.AccountAttach?.resume();
  }
  function deactivate() {
    S.active = false;
    scheduleAgentJobs();
    plus("deactivate");
    S.statusRequest += 1;
    S.dialogsLoadRequest += 1;
    S.dialogsPollRequest += 1;
    S.loading = false;
    S.selected.clear();
    S.selectMode = false;
    updateSelectionBar();
    stopLivePolling();
    renderConnection();
    if (recorder()?.active()) recorder().cancel();
    MD()?.stopRound(); closeMediaPreview(); hideConfirm(); closeModal(); closePopovers(); closeContextMenu();
  }

  window.AccountChat = {
    activate, deactivate, loadDialogs, openDialog, loadOlder, setMode, refreshLive: pollLive, switchAccount,
    accountId: () => S.accountId,
    // account-calls.js va account-profile.js uchun
    current: () => ({ peer: S.mode === "telegram" ? S.currentPeer : null, name: S.currentName, dialog: currentDialog() }),
    avatar: avatarHtml, wantAvatar, setAvatar, thumb: (id, peer = S.currentPeer) => thumbCache.get(`${peer}:${id}`) || "", insert: insertAtCursor, jumpToMessage, openMediaPreview, runAssist, copyText, closePopovers,
    refreshHeader: renderHeader, searchHere: () => setSearchOpen(true),
    messageLink, selectedIds, toggleSelection, clearSelection,
    // account-plus*.js uchun ichki ko'prik
    bridge: {
      S, dialog: currentDialog, render: renderMessages, dialogs: renderDialogList, pending: sendOrAsk, live: queueLive, api: accountApi, link: apiConnection, linkError: apiException, idOf: messageId, html: messageHtml, kindInfo,
      action: openMessageAction, send: requestSend, isProtected, stage: stageMedia, clearAttachment, unconfirm: hideConfirm, insert: insertAtCursor, status: (text) => setText("accountLiveStatus", text),
      /** Yozilgan matn fayllar bilan ketdi: yozish maydoni, javob va vaqt tozalanadi. */
      taken: (text) => {
        const input = el("accountMessageInput"), schedule = el("accountScheduleInput");
        if (input && input.value === text) { input.value = ""; keepDraft(S.currentPeer, ""); autoGrow(); }
        if (schedule) schedule.value = "";
        clearReply(); plus("sent", { tool: "files_send" }); updateContextBars();
      },
      poll: ({ dialogs = false } = {}) => { if (dialogs) S.tick = 0; return pollLive(); },
    },
  };
})();

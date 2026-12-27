/* Suhbat profili va hisob asboblari: umumiy fayllar, o'chirilgan/tahrirlangan xabarlar, eksport,
   tahlil, global qidiruv, tayyor javoblar. Ma'lumot bot/call/account_tools.py dan keladi.
   Boshqalar ko'radigan yoki qaytarib bo'lmaydigan amal oldidan har doim K.confirm so'raladi. */
window.AccountProfile = (() => {
  const K = window.AccountKit;
  const { esc, ico, clock, when, size, store } = K;
  const FRESH_MS = 60000;
  const cache = new Map();
  const P = { peer: "", name: "", dialog: null, req: 0, loading: "", error: "", painted: "" };
  const SHARED = [["photo", "Rasm", "image", "rasm"], ["video", "Video", "video", "video"], ["file", "Fayl", "doc", "fayl"], ["link", "Havola", "link", ""], ["voice", "Ovozli", "mic", "ovozli xabar"], ["music", "Musiqa", "music", "audio"]];
  const TEMPLATES = ["Assalomu alaykum, {ism}! Xabaringizni oldim, tez orada javob beraman.", "Rahmat, {ism}. Kelishdik!", "Hozir bandman, bo'shagach o'zim yozaman.", "{ism}, qulay vaqtingizni yozib yuboring, qo'ng'iroq qilaman."];
  const node = () => document.getElementById("accountProfileBody");
  const toast = (text, type = "info") => showToast(text, type);
  const chat = () => window.AccountChat || {};
  const num = (n) => String(Number(n) || 0).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

  // ---------- Profil paneli ----------
  function status(peer) {
    const p = cache.get(String(peer ?? ""))?.profile;
    if (!p) return "";
    if (p.type === "group" || p.type === "channel") return p.members ? `${num(p.members)} ${p.type === "channel" ? "obunachi" : "a'zo"}${p.online ? `, ${num(p.online)} onlayn` : ""}` : "";
    if (p.type === "bot") return "bot";
    if (p.deleted) return "o'chirilgan hisob";
    return { online: "onlayn", offline: p.last_seen ? `${when(p.last_seen)} da kirgan` : "oflayn", recently: "yaqinda kirgan", week: "shu hafta kirgan", month: "shu oy kirgan" }[p.status] || "";
  }

  /** account-chat.js ma'lumot paneli ochiq bo'lganda chaqiradi. */
  function show({ peer = null, name = "", dialog = null } = {}) {
    const box = node(); if (!box) return;
    if (!peer) { P.peer = ""; box.innerHTML = ""; P.painted = ""; return; }
    const id = String(peer);
    if (id !== P.peer) P.error = "";
    P.peer = id; P.name = name; P.dialog = dialog;
    paint();
    const hit = cache.get(id);
    if (!P.error && P.loading !== id && (!hit || Date.now() - hit.at > FRESH_MS)) load(id);
  }
  async function load(id = P.peer) {
    const req = ++P.req;
    P.loading = id; P.error = ""; paint();
    const r = await K.tool("profile", id);
    if (r?.ok && r.profile) cache.set(id, { at: Date.now(), profile: r.profile });
    if (req !== P.req) return;
    P.loading = "";
    if (id !== P.peer) return;
    if (!r?.ok) P.error = r?.error || "Ma'lumot yuklanmadi";
    paint();
    chat().refreshHeader?.();
  }
  const row = (icon, label, value, copy = "") => (value ? `<${copy ? `button type="button" data-copy="${esc(copy)}" title="Nusxalash"` : "div"} class="ap-row">${ico(icon)}<span><b>${esc(value)}</b><small>${esc(label)}</small></span></${copy ? "button" : "div"}>` : "");
  const link = (act, icon, label, hint = "", cls = "") => `<button type="button" class="ap-link ${cls}" data-ap="${act}">${ico(icon)}<span>${esc(label)}</span>${hint !== "" ? `<em>${esc(hint)}</em>` : ""}</button>`;
  const ttlText = (s) => (s % 86400 ? `${Math.round(s / 3600)} soat` : `${s / 86400} kun`);

  function paint() {
    const box = node(); if (!box || !P.peer) return;
    const p = cache.get(P.peer)?.profile || null;
    const d = P.dialog || {};
    let html;
    if (!p) html = P.error ? K.empty("alert", P.error, true) : K.loading("Profil yuklanmoqda...");
    else {
      const person = p.type === "user" || p.type === "bot";
      const flags = [p.scam ? "Firibgar deb belgilangan" : "", p.blocked ? "Bloklangan" : "", p.protected ? "Nusxalash taqiqlangan" : "", p.premium ? "Premium" : "", p.mutual ? "Sizni ham saqlagan" : ""].filter(Boolean);
      const counters = SHARED.filter(([k]) => Number(p.counters?.[k]));
      const quick = [
        p.can_call ? ["call", "phone", "Qo'ng'iroq"] : null, p.can_call && p.can_video !== false ? ["video", "camera", "Video"] : null,
        ["search", "search", "Qidirish"], [d.muted ? "unmute" : "mute", d.muted ? "bell" : "bellOff", d.muted ? "Ovozli" : "Ovozsiz"],
      ].filter(Boolean);
      const a = p.archive || {};
      html = `<div class="ap-quick">${quick.map(([act, icon, label]) => `<button type="button" data-ap="${act}">${ico(icon)}<span>${label}</span></button>`).join("")}</div>
        ${flags.length ? `<div class="ap-flags">${flags.map((f) => `<span class="${/Firibgar|Bloklangan/.test(f) ? "bad" : ""}">${esc(f)}</span>`).join("")}</div>` : ""}
        ${p.type === "user" && !p.can_call && !p.deleted ? `<p class="ak-note">${p.blocked ? "Bloklangan odamga qo'ng'iroq qilib bo'lmaydi." : "Bu odam maxfiylik sozlamasida qo'ng'iroqni cheklagan."}</p>` : ""}
        <section class="ap-card">${row("activity", "Holati", status(P.peer))}${row("user", "Username", p.username ? `@${p.username}` : "", p.username ? `@${p.username}` : "")}${row("phone", "Telefon", p.phone ? `+${String(p.phone).replace(/^\+/, "")}` : "", p.phone ? `+${String(p.phone).replace(/^\+/, "")}` : "")}${row("info", person ? "O'zi haqida" : "Tavsif", p.about, p.about)}${row("calendar", "Tug'ilgan kun", p.birthday)}${row("clock", "Xabarlar o'zi o'chadi", p.ttl ? `${ttlText(p.ttl)}dan keyin` : "")}${row("hash", "Telegram ID", String(p.id), String(p.id))}${p.username ? link("web", "globe", "Telegramda ochish") : ""}</section>
        ${counters.length ? `<h5>Umumiy fayllar</h5><section class="ap-card">${counters.map(([k, label, icon]) => `<button type="button" class="ap-link" data-shared="${k}">${ico(icon)}<span>${label}</span><em>${num(p.counters[k])}</em></button>`).join("")}</section>` : ""}
        <h5>Arxiv va nusxa</h5><section class="ap-card">${link("deleted", "trash", "O'chirilgan xabarlar", num(a.deleted))}${link("edited", "edit", "Tahrirlanganlar tarixi", num(a.edited))}${link("scheduled", "clock", "Rejalashtirilgan xabarlar", p.scheduled ? "bor" : "")}${link("export", "download", "Suhbatni faylga saqlash")}${link("stats", "chart", "Suhbat tahlili")}${p.type === "user" ? link("calls", "phone", "Qo'ng'iroqlar tarixi") : ""}</section>
        <h5>AI yordamchi</h5><section class="ap-card">${link("ai-summary", "doc", "Suhbat xulosasi")}${link("ai-actions", "tasks", "Kelishuv va vazifalarni ajratish")}${link("ai-reply", "bulb", "Javob taklifi")}</section>
        ${p.common?.length ? `<h5>Umumiy guruhlar (${num(p.common_count || p.common.length)})</h5><section class="ap-card">${p.common.map((g) => `<button type="button" class="ap-link" data-chat="${esc(g.id)}" data-name="${esc(g.name)}">${ico("users")}<span>${esc(g.name)}</span></button>`).join("")}</section>` : ""}
        <h5>Boshqarish</h5><section class="ap-card">${link(d.pinned ? "unpin" : "pin", "tack", d.pinned ? "Yuqoridan olish" : "Yuqoriga qadash")}${link(d.archived ? "unarchive_chat" : "archive_chat", "archive", d.archived ? "Arxivdan chiqarish" : "Arxivga olish")}${link(Number(d.unread) ? "mark_read" : "mark_unread", Number(d.unread) ? "check" : "inbox", Number(d.unread) ? "O'qilgan deb belgilash" : "O'qilmagan deb belgilash")}${!person ? link("invite", "link", "Invite-link yaratish") : ""}${!person ? link("chat_admin", "users", "A'zo/admin boshqarish") : ""}${person ? link(p.blocked ? "unblock" : "block", p.blocked ? "check" : "block", p.blocked ? "Blokdan chiqarish" : "Bloklash", "", p.blocked ? "" : "bad") : ""}</section>
        <p class="tg-info-note">Ghost rejim yoqilgan: siz o'qigan xabarlar Telegramda «o'qilgan» deb belgilanmaydi. O'chirilgan xabarlar faqat shu kompyuterda, agent ularni ko'rib ulgurgan bo'lsa saqlanadi.</p>`;
    }
    if (P.painted === html && box.childElementCount) return;
    P.painted = html; box.innerHTML = html;
  }

  // ---------- Boshqarish amallari ----------
  const ASK = {
    mark_read: ["O'qilgan deb belgilansinmi?", "Suhbatdosh xabarini o'qiganingizni ko'radi: ghost rejim shu chat uchun bir marta ochiladi.", "Belgilash", false],
    block: ["Bloklansinmi?", "Bu odam agent hisobiga yoza olmaydi va qo'ng'iroq qila olmaydi. Keyin blokdan chiqarish mumkin.", "Bloklash", true],
  };
  const DONE = { pin: "Suhbat yuqoriga qadaldi", unpin: "Suhbat yuqoridan olindi", mute: "Bildirishnoma o'chirildi", unmute: "Bildirishnoma yoqildi", archive_chat: "Arxivga olindi", unarchive_chat: "Arxivdan chiqarildi", mark_read: "O'qilgan deb belgilandi", mark_unread: "O'qilmagan deb belgilandi", block: "Bloklandi", unblock: "Blokdan chiqarildi" };
  async function change(tool, args = {}) {
    const peer = P.peer;
    if (ASK[tool]) { const [title, text, ok, danger] = ASK[tool]; if (!await K.confirm({ title: `${P.name}: ${title}`, text, ok, danger })) return; }
    const r = await K.tool(tool, peer, args, true);
    if (!r?.ok) { toast(r?.error || "Amal bajarilmadi", "error"); return; }
    toast(DONE[tool] || "Bajarildi", "success");
    cache.delete(peer);
    await chat().loadDialogs?.();
    if (P.peer === peer) { P.dialog = chat().current?.().dialog || P.dialog; load(peer); }
  }
  function mute() {
    const box = K.sheet({ title: "Bildirishnomani o'chirish", sub: P.name, icon: "bellOff", cls: "ak-confirm", body: `<div class="ak-list">${[[1, "1 soatga"], [8, "8 soatga"], [48, "2 kunga"], [168, "1 haftaga"], [0, "Doimiy"]].map(([h, t]) => `<button type="button" class="ap-link" data-hours="${h}">${ico("clock")}<span>${t}</span></button>`).join("")}</div>` });
    box.on("click", "[data-hours]", (b) => { box.close(); change("mute", { hours: Number(b.dataset.hours) }); });
  }
  function inviteLink() {
    const peer = P.peer;
    const box = K.sheet({
      title: "Guruh invite-linklari",
      sub: P.name,
      icon: "link",
      cls: "ak-confirm",
      body: `<div class="ak-form"><label>Muddat (kun, 0 = cheksiz)<input data-invite-days type="number" min="0" max="365" value="0"></label><label>Foydalanish limiti (0 = cheksiz)<input data-invite-usage type="number" min="0" max="1000000" value="0"></label><label>Nom<input data-invite-title maxlength="255" placeholder="Ixtiyoriy"></label><label class="account-check"><input type="checkbox" data-invite-request> Yangi a'zolar admin tasdig'ini kutsin</label><button type="button" class="tg-btn primary" data-invite-create>${ico("plus", "sm")}Yangi link yaratish</button><hr><label>Revoke uchun link<input data-invite-link placeholder="https://t.me/+..."></label><button type="button" class="tg-btn danger" data-invite-revoke>${ico("trash", "sm")}Linkni revoke qilish</button><p class="ak-text" data-invite-result></p></div>`,
    });
    const result = box.$("[data-invite-result]");
    const number = (selector) => Math.max(0, Number(box.$(selector)?.value) || 0);
    box.on("click", "[data-invite-create]", async () => {
      const payload = {
        action: "invite_link", peer, source: "desktop", confirm: true,
        expireDays: number("[data-invite-days]") || undefined,
        usageLimit: number("[data-invite-usage]") || undefined,
        title: String(box.$("[data-invite-title]")?.value || "").trim() || undefined,
        requestNeeded: !!box.$("[data-invite-request]")?.checked,
      };
      if (!await K.confirm({ title: "Invite-link yaratilsinmi?", text: "Bu guruhga kirishni osonlashtiradi. Linkni faqat ishonchan odamlarga bering.", ok: "Yaratish" })) return;
      const response = await K.request("/api/live", payload);
      if (!response?.ok || !response.link) return void (result.textContent = response?.error || "Link yaratilmadi");
      result.textContent = response.link;
      chat().copyText?.(response.link, "Invite-link nusxalandi");
    });
    box.on("click", "[data-invite-revoke]", async () => {
      const link = String(box.$("[data-invite-link]")?.value || "").trim();
      if (!link) return void (result.textContent = "Revoke uchun link kiriting.");
      if (!await K.confirm({ title: "Invite-link revoke qilinadimi?", text: link, ok: "Revoke qilish", danger: true })) return;
      const response = await K.request("/api/live", { action: "invite_revoke", peer, link, source: "desktop", confirm: true });
      result.textContent = response?.ok ? "Link revoke qilindi." : (response?.error || "Link revoke qilinmadi");
    });
  }

  function chatAdmin() {
    const peer = P.peer;
    const box = K.sheet({
      title: "A'zo va admin boshqaruvi",
      sub: P.name,
      icon: "users",
      cls: "ak-confirm",
      body: `<div class="ak-form"><label>Foydalanuvchi <input data-chat-user placeholder="@username yoki Telegram ID"></label><label>Amal <select data-chat-action><option value="chat_invite">A'zo qo'shish</option><option value="chat_ban">Ban (megagroup/channel)</option><option value="chat_unban">Banni olib tashlash</option><option value="chat_admin">Admin huquqlari</option></select></label><label>Ban muddati (kun, 0 = abadiy) <input data-chat-days type="number" min="0" max="365" value="0"></label><label>Admin huquqlari <input data-chat-rights placeholder="all yoki change_info,ban_users"></label><label>Admin unvoni <input data-chat-rank maxlength="32"></label><label class="account-check"><input type="checkbox" data-chat-revoke> Admin huquqlarini olib tashlash</label><button type="button" class="tg-btn primary" data-chat-apply>Tasdiq va bajarish</button><p class="ak-text" data-chat-result></p><p class="ak-text">Ban/unban faqat kanal/megagroup’da. Har bir amal oldidan alohida tasdiq so'raladi.</p></div>`,
    });
    const result = box.$("[data-chat-result]");
    box.on("click", "[data-chat-apply]", async () => {
      const action = box.$("[data-chat-action]")?.value || "chat_invite";
      const user = String(box.$("[data-chat-user]")?.value || "").trim();
      if (!user) return void (result.textContent = "Foydalanuvchi kiriting.");
      const payload = { action, peer, user, source: "desktop", confirm: true };
      if (action === "chat_ban") payload.banDays = Math.max(0, Number(box.$("[data-chat-days]")?.value) || 0) || undefined;
      if (action === "chat_admin") {
        const revoke = !!box.$("[data-chat-revoke]")?.checked;
        payload.adminRights = revoke ? "none" : String(box.$("[data-chat-rights]")?.value || "").trim();
        payload.rank = String(box.$("[data-chat-rank]")?.value || "").trim() || undefined;
        if (!revoke && !payload.adminRights) return void (result.textContent = "Admin huquqlarini kiriting: all yoki ro'yxat.");
      }
      const danger = action === "chat_ban" || (action === "chat_admin" && payload.adminRights === "none");
      if (!await K.confirm({ title: "Chat amali bajarilsinmi?", text: `${action} → ${user}`, ok: danger ? "Bajarish" : "Tasdiqlash", danger })) return;
      const response = await K.request("/api/live", payload);
      result.textContent = response?.ok ? "Amal bajarildi." : (response?.error || "Amal bajarilmadi");
    });
  }

  function act(name) {
    const target = { peer: P.peer, name: P.name };
    if (DONE[name] && name !== "mute") return change(name);
    return ({
      call: () => window.AccountCalls?.dial(target), video: () => window.AccountCalls?.dial({ ...target, video: true }), calls: () => window.AccountCalls?.history(target),
      search: () => chat().searchHere?.(), mute, invite: inviteLink, chat_admin: chatAdmin, web: () => { const u = cache.get(P.peer)?.profile?.username; if (/^[A-Za-z0-9_]{3,40}$/.test(u || "")) window.desktopAPI?.openExternal?.(`https://t.me/${u}`); },
      deleted: () => archive(target, "deleted"), edited: () => archive(target, "edited"), scheduled: () => scheduled(target), export: () => exportChat(target), stats: () => stats(target),
      "ai-summary": () => chat().runAssist?.("summary"), "ai-actions": () => chat().runAssist?.("actions"), "ai-reply": () => chat().runAssist?.("reply"),
    })[name]?.();
  }

  // ---------- Sahifalanadigan ro'yxat (umumiy) ----------
  function pager(box, list, fetcher, rowHtml, emptyHtml, wrap = "ak-list") {
    const L = { rows: [], next: 0, req: 0 };
    const draw = () => { list.innerHTML = L.rows.length ? `<div class="${typeof wrap === "function" ? wrap() : wrap}">${L.rows.map(rowHtml).join("")}</div>${L.next ? '<button type="button" class="tg-btn wide" data-more>Yana ko\'rsatish</button>' : ""}` : emptyHtml(); L.after?.(); };
    L.draw = draw;
    L.load = async (more = false) => {
      const req = ++L.req;
      if (!more) { L.rows = []; L.next = 0; list.innerHTML = K.loading(); }
      const r = await fetcher(more ? L.next : 0);
      if (!box.open || req !== L.req) return;
      if (!r?.ok) { if (more) { toast(r?.error || "Yuklanmadi", "error"); draw(); } else list.innerHTML = K.empty("alert", r?.error || "Yuklanmadi", true); return; }
      L.rows.push(...(r.items || [])); L.next = r.next || 0; L.last = r; draw();
    };
    box.on("click", "[data-more]", (b) => { b.disabled = true; L.load(true); }).on("click", "[data-retry]", () => L.load());
    return L;
  }

  // ---------- Umumiy fayllar ----------
  function shared({ peer, name }, first = "photo") {
    let kind = first;
    const thumbs = new Map(); let active = 0; let queue = [];
    const meta = () => SHARED.find(([k]) => k === kind);
    const counters = cache.get(String(peer))?.profile?.counters || {};
    const box = K.sheet({ title: "Umumiy fayllar", sub: name, icon: "folder", cls: "ak-wide", onClose: () => { queue = []; }, body: `<div class="ak-tabs">${SHARED.map(([k, label]) => `<button type="button" data-kind="${k}" class="${k === kind ? "on" : ""}">${label}${counters[k] ? ` <em>${num(counters[k])}</em>` : ""}</button>`).join("")}</div><div data-list></div>` });
    const visual = () => kind === "photo" || kind === "video";
    const html = (m, i) => {
      if (visual()) return `<button type="button" class="ap-thumb" data-item="${i}" title="${esc(m.protected ? "Himoyalangan media" : when(m.date))}">${thumbs.get(m.msg_id) ? `<img src="${thumbs.get(m.msg_id)}" alt="">` : ico(m.protected ? "lock" : meta()[2])}${m.seconds ? `<i>${clock(m.seconds)}</i>` : ""}</button>`;
      const title = kind === "link" ? (m.links?.[0] || m.text) : m.name || (kind === "voice" ? "Ovozli xabar" : m.text || "Fayl");
      return `<div class="ap-item"><button type="button" class="ap-link" data-item="${i}">${ico(m.protected ? "lock" : meta()[2])}<span><b>${esc(title)}</b><small>${esc([m.out ? "Siz" : "", m.seconds ? clock(m.seconds) : "", size(m.size), when(m.date)].filter(Boolean).join(" · "))}</small></span></button><button type="button" class="tg-icon-btn" data-jump="${i}" title="Chatda ko'rsatish">${ico("chat")}</button></div>`;
    };
    const L = pager(box, box.$("[data-list]"), (next) => K.tool("shared", peer, { kind, limit: 40, offset_id: next }), html, () => K.empty(meta()[2], "Bu turdagi fayl yo'q"), () => (visual() ? "ap-grid" : "ak-list"));
    // Kichik rasmlar: bir vaqtda 2 tadan
    L.after = () => { if (visual()) { queue = L.rows.filter((m) => !m.protected && !thumbs.has(m.msg_id)); pump(); } };
    async function pump() {
      while (active < 2 && queue.length && box.open) {
        const m = queue.shift(); active += 1; thumbs.set(m.msg_id, "");
        K.request("/api/account", { action: "media", peer: String(peer), msgId: m.msg_id, thumb: true }).then((r) => {
          const url = r?.dataUrl || "";
          if (!/^data:image\/(jpeg|png|webp);base64,/.test(url) || !box.open) return;
          thumbs.set(m.msg_id, url);
          const at = L.rows.indexOf(m); const cell = visual() && at >= 0 && box.$(`[data-item="${at}"]`);
          if (cell) { cell.querySelector("svg")?.remove(); if (!cell.querySelector("img")) { const img = document.createElement("img"); img.src = url; img.alt = ""; cell.prepend(img); } }
        }).finally(() => { active -= 1; pump(); });
      }
    }
    box.on("click", "[data-kind]", (b) => { kind = b.dataset.kind; box.root.querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("on", x === b)); L.load(); });
    box.on("click", "[data-item]", (b) => {
      const m = L.rows[b.dataset.item]; if (!m) return;
      if (kind === "link") { const url = m.links?.[0]; if (/^https?:\/\//i.test(url || "")) window.desktopAPI?.openExternal?.(url); return; }
      if (m.protected) return void toast("Bu media himoyalangan: ochib bo'lmaydi", "warn");
      chat().openMediaPreview?.({ msg_id: m.msg_id, has_media: true, media_kind: meta()[3] });
    });
    box.on("click", "[data-jump]", (b) => { const m = L.rows[b.dataset.jump]; box.close(); chat().jumpToMessage?.(m.msg_id); });
    L.load();
  }

  // ---------- O'chirilgan va tahrirlangan xabarlar ----------
  function archive({ peer, name }, first = "deleted") {
    let kind = first;
    const box = K.sheet({ title: "Xabarlar arxivi", sub: name, icon: "archive", cls: "ak-wide", body: `<div class="ak-tabs"><button type="button" data-kind="deleted">O'chirilgan</button><button type="button" data-kind="edited">Tahrirlangan</button></div><div data-list></div>` });
    const mark = () => box.root.querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("on", x.dataset.kind === kind));
    const html = (m, i) => `<div class="ap-msg"><header><b>${esc(m.from_name || name)}</b><time>${esc(when(m.date))}</time></header><p>${esc(m.text || (m.has_media ? `[${m.kind || "media"}]` : "[matnsiz xabar]"))}</p><footer>${kind === "deleted" ? `${ico("trash", "sm")}O'chirilgan: ${esc(when(m.deleted_at))}` : `<button type="button" class="tg-btn" data-edits="${i}">${ico("clock", "sm")}Oldingi matnlar (${num(m.edits)})</button>`}${m.text ? `<button type="button" class="tg-btn" data-copy-row="${i}">${ico("copy", "sm")}Nusxalash</button>` : ""}</footer><div data-history="${i}"></div></div>`;
    const L = pager(box, box.$("[data-list]"), (offset) => K.tool("archive", peer, { kind, limit: 40, offset }), html, () => K.empty(kind === "deleted" ? "trash" : "edit", kind === "deleted" ? "O'chirilgan xabar ushlanmagan. Agent faqat ishlab turgan paytida ko'rgan xabarlarni saqlay oladi." : "Tahrirlangan xabar yo'q"));
    box.on("click", "[data-kind]", (b) => { kind = b.dataset.kind; mark(); L.load(); });
    box.on("click", "[data-copy-row]", (b) => chat().copyText?.(L.rows[b.dataset.copyRow].text, "Xabar nusxalandi"));
    box.on("click", "[data-edits]", async (b) => {
      const m = L.rows[b.dataset.edits]; b.disabled = true;
      const r = await K.tool("edits", peer, { msgId: m.msg_id });
      const slot = box.open && box.$(`[data-history="${b.dataset.edits}"]`); if (!slot) return;
      if (!r?.ok) { b.disabled = false; toast(r?.error || "Tarix olinmadi", "error"); return; }
      slot.innerHTML = (r.items || []).map((e) => `<div class="ap-diff"><small>${esc(when(e.at))}</small><del>${esc(e.old || "(bo'sh)")}</del><ins>${esc(e.new || "(bo'sh)")}</ins></div>`).join("") || '<p class="ak-note">Oldingi matn saqlanmagan.</p>';
    });
    mark(); L.load();
  }

  // ---------- Rejalashtirilgan xabarlar ----------
  function scheduled({ peer, name }) {
    const box = K.sheet({ title: "Rejalashtirilgan xabarlar", sub: name, icon: "clock", body: "<div data-list></div>" });
    const html = (m, i) => `<div class="ap-msg"><header><b>${esc(when(m.date))}</b></header><p>${esc(m.text || (m.has_media ? "[media]" : ""))}</p><footer><button type="button" class="tg-btn" data-now="${i}">${ico("send", "sm")}Hozir yuborish</button><button type="button" class="tg-btn" data-cancel="${i}">${ico("trash", "sm")}Bekor qilish</button></footer></div>`;
    const L = pager(box, box.$("[data-list]"), () => K.tool("scheduled", peer), html, () => K.empty("clock", "Rejalashtirilgan xabar yo'q. Yozish maydonidagi biriktirish menyusidan vaqt tanlab qo'shiladi."));
    const change1 = async (i, tool, ask) => {
      const m = L.rows[i];
      if (!await K.confirm({ ...ask, text: `${name}: «${(m.text || "media").slice(0, 200)}»` })) return;
      const r = await K.tool(tool, peer, { msgId: m.msg_id }, true);
      toast(r?.ok ? ask.done : r?.error || "Amal bajarilmadi", r?.ok ? "success" : "error");
      if (r?.ok) { cache.delete(String(peer)); L.load(); chat().refreshLive?.(); }
    };
    box.on("click", "[data-now]", (b) => change1(b.dataset.now, "schedule_now", { title: "Hozir yuborilsinmi?", ok: "Yuborish", icon: "send", done: "Xabar yuborildi" }));
    box.on("click", "[data-cancel]", (b) => change1(b.dataset.cancel, "schedule_cancel", { title: "Reja bekor qilinsinmi?", ok: "Bekor qilish", danger: true, done: "Reja bekor qilindi" }));
    L.load();
  }

  // ---------- Eksport ----------
  const stamp = (sec) => new Date(sec * 1000).toLocaleString("uz-UZ", { dateStyle: "short", timeStyle: "short" });
  const kindText = (m) => [m.kind ? `[${m.kind}${m.file ? `: ${m.file}` : ""}]` : "", m.text].filter(Boolean).join(" ");
  function exportText(format, title, items) {
    if (format === "json") return JSON.stringify({ suhbat: title, soni: items.length, xabarlar: items }, null, 2);
    if (format === "txt") return [`Suhbat: ${title}`, `Xabarlar: ${items.length}`, "", ...items.map((m) => `[${stamp(m.date)}] ${m.out ? "Siz" : m.from || title}: ${kindText(m)}`)].join("\r\n");
    return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{max-width:760px;margin:32px auto;padding:0 16px;font:15px/1.5 "Segoe UI",sans-serif;background:#eef2f6;color:#17212b}h1{font-size:22px}.m{width:fit-content;max-width:78%;margin:8px 0;padding:8px 12px;border-radius:14px;background:#fff;white-space:pre-wrap;overflow-wrap:anywhere}.o{margin-left:auto;background:#e1f3d3}small{display:block;color:#6b7a88;font-size:12px}</style></head><body><h1>${esc(title)}</h1><p>${items.length} ta xabar</p>${items.map((m) => `<div class="m${m.out ? " o" : ""}"><small>${esc(m.out ? "Siz" : m.from || title)} · ${esc(stamp(m.date))}</small>${esc(kindText(m))}</div>`).join("")}</body></html>`;
  }
  function exportChat({ peer, name }) {
    const F = { format: "html", days: "0", limit: "1000" };
    const seg = (key, rows) => `<div class="ak-seg" data-seg="${key}">${rows.map(([v, t]) => `<button type="button" data-v="${v}" class="${F[key] === v ? "on" : ""}">${t}</button>`).join("")}</div>`;
    const box = K.sheet({
      title: "Suhbatni faylga saqlash", sub: name, icon: "download",
      body: `<div class="ak-form"><div class="ak-field"><span>Fayl turi</span>${seg("format", [["html", "Chiroyli sahifa"], ["txt", "Oddiy matn"], ["json", "JSON"]])}</div><div class="ak-field"><span>Davr</span>${seg("days", [["7", "7 kun"], ["30", "30 kun"], ["365", "1 yil"], ["0", "Hammasi"]])}</div><div class="ak-field"><span>Eng ko'pi bilan</span>${seg("limit", [["300", "300"], ["1000", "1 000"], ["3000", "3 000"]])}</div><p class="ak-note">Faqat matn va fayl nomlari saqlanadi. Himoyalangan xabarlar matni faylga tushmaydi. Fayl faqat kompyuteringizda qoladi.</p></div>`,
      foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-go>Saqlash</button>',
    });
    box.on("click", "[data-seg] button", (b) => { F[b.parentElement.dataset.seg] = b.dataset.v; b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); });
    box.on("click", "[data-go]", async (b) => {
      if (!window.desktopAPI?.accountSaveText) return void toast("Saqlash oynasi mavjud emas", "error");
      b.disabled = true; b.textContent = "Yig'ilmoqda...";
      const r = await K.tool("export", peer, { limit: Number(F.limit), days: Number(F.days) });
      if (!box.open) return;
      b.disabled = false; b.textContent = "Saqlash";
      if (!r?.ok) return void toast(r?.error || "Suhbat yig'ilmadi", "error");
      if (!r.items?.length) return void toast("Bu davrda xabar yo'q", "warn");
      const saved = await window.desktopAPI.accountSaveText(exportText(F.format, name || r.name, r.items), name || r.name || "suhbat", F.format).catch((e) => ({ ok: false, error: e.message }));
      if (saved?.canceled) return;
      if (!saved?.ok) return void toast(saved?.error || "Fayl saqlanmadi", "error");
      box.close(); toast(`${num(r.items.length)} ta xabar saqlandi${r.truncated ? " (chegaraga yetdi, eskilari kirmadi)" : ""}`, "success");
    });
  }

  // ---------- Suhbat tahlili ----------
  /** Faqat sanoq: matn hech qayerga yuborilmaydi. items eskidan yangiga. */
  function measure(items) {
    const s = { total: items.length, mine: 0, theirs: 0, media: 0, days: 0, hours: Array(24).fill(0), week: Array(7).fill(0), myReply: 0, theirReply: 0, first: items[0]?.date || 0, last: items[items.length - 1]?.date || 0, myStarts: 0, theirStarts: 0 };
    const days = new Set(); const mine = []; const theirs = []; let prev = null;
    for (const m of items) {
      const d = new Date(m.date * 1000);
      s[m.out ? "mine" : "theirs"] += 1; if (m.kind) s.media += 1;
      s.hours[d.getHours()] += 1; s.week[(d.getDay() + 6) % 7] += 1; days.add(d.toDateString());
      const gap = prev ? m.date - prev.date : Infinity;
      if (gap > 6 * 3600) s[m.out ? "myStarts" : "theirStarts"] += 1;
      else if (!!prev.out !== !!m.out) (m.out ? mine : theirs).push(gap);
      prev = m;
    }
    const mid = (a) => (a.length ? a.sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
    s.days = days.size; s.myReply = mid(mine); s.theirReply = mid(theirs);
    return s;
  }
  const span = (sec) => (!sec ? "ma'lumot yo'q" : sec < 60 ? "1 daqiqadan kam" : sec < 3600 ? `${Math.round(sec / 60)} daqiqa` : `${(sec / 3600).toFixed(1)} soat`);
  async function stats({ peer, name }) {
    const box = K.sheet({ title: "Suhbat tahlili", sub: name, icon: "chart", cls: "ak-wide", body: K.loading("So'nggi 1 000 ta xabar sanalmoqda...") });
    const run = async () => {
      box.body.innerHTML = K.loading("So'nggi 1 000 ta xabar sanalmoqda...");
      const r = await K.tool("export", peer, { limit: 1000, days: 0 });
      if (!box.open) return;
      if (!r?.ok || !r.items?.length) { box.body.innerHTML = K.empty("chart", r?.ok ? "Tahlil uchun xabar yo'q" : r?.error || "Xabarlar olinmadi", !r?.ok); return; }
      const s = measure(r.items); const bars = (rows, label) => { const top = Math.max(1, ...rows); return `<div class="ap-bars">${rows.map((v, i) => `<span title="${label(i)}: ${v} ta"><i style="height:${Math.round((v / top) * 100)}%"></i><small>${label(i, true)}</small></span>`).join("")}</div>`; };
      const DAY = ["Dush", "Sesh", "Chor", "Pay", "Jum", "Shan", "Yak"];
      const share = Math.round((s.mine / s.total) * 100);
      box.body.innerHTML = `<div class="ap-stats"><div><b>${num(s.total)}</b><small>xabar, ${num(s.days)} kunda</small></div><div><b>${num(s.media)}</b><small>rasm va fayl</small></div><div><b>${span(s.myReply)}</b><small>sizning odatiy javobingiz</small></div><div><b>${span(s.theirReply)}</b><small>suhbatdosh javobi</small></div></div>
        <div class="ap-share"><i style="width:${share}%"></i></div><div class="ak-row"><small>Siz: ${num(s.mine)} (${share}%)</small><small>Suhbatdosh: ${num(s.theirs)} (${100 - share}%)</small></div>
        <h5>Kun davomida</h5>${bars(s.hours, (i, short) => (short ? (i % 3 ? "" : i) : `${i}:00`))}<h5>Hafta kunlari</h5>${bars(s.week, (i) => DAY[i])}
        <p class="ak-note">Suhbatni ${s.myStarts === s.theirStarts ? "ikkovingiz teng boshlaysiz" : s.myStarts > s.theirStarts ? "ko'proq siz boshlaysiz" : "ko'proq suhbatdosh boshlaydi"} (siz ${num(s.myStarts)}, suhbatdosh ${num(s.theirStarts)} marta). Davr: ${esc(when(s.first))} dan ${esc(when(s.last))} gacha.</p>`;
    };
    box.on("click", "[data-retry]", run); run();
  }

  // ---------- Barcha suhbatlardan qidirish ----------
  function globalSearch() {
    let timer = 0; let query = "";
    const F = { kind: "", days: "0", from: "", chat: "" };
    const box = K.sheet({ title: "Barcha suhbatlardan qidirish", icon: "search", cls: "ak-wide", onClose: () => clearTimeout(timer), body: `<div class="ak-form">
      <label class="ak-search">${ico("search")}<input type="search" maxlength="100" placeholder="So'z yoki ibora" data-q data-autofocus></label>
      <div class="ak-form">
        <label class="ak-field"><span>Media turi</span><select data-kind><option value="">Hammasi</option>${SHARED.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join("")}</select></label>
        <label class="ak-field"><span>Davr</span><select data-days><option value="0">Hammasi</option><option value="7">7 kun</option><option value="30">30 kun</option><option value="365">1 yil</option></select></label>
        <label class="ak-field"><span>Kimdan (ixtiyoriy)</span><input data-from placeholder="@username yoki Telegram ID" autocomplete="off"></label>
        <label class="ak-field"><span>Qaysi chat (ixtiyoriy)</span><input data-chat placeholder="@username yoki Telegram ID" autocomplete="off"></label>
      </div></div><div data-list>${K.empty("search", "Kamida 2 ta harf yozing; filtrlar qo‘shilishi mumkin")}</div>` });
    const mark = (text) => { const safe = esc(text); const q = esc(query).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return q ? safe.replace(new RegExp(q, "gi"), (x) => `<mark>${x}</mark>`) : safe; };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { if (query.length >= 2) L.load(); }, 350); };
    const L = pager(box, box.$("[data-list]"), (next) => K.tool("search", "", { query, limit: 50, offset_id: next, kind: F.kind, days: Number(F.days), from: F.from, chat: F.chat }), (m, i) => `<button type="button" class="ap-hit" data-hit="${i}">${K.avatar(m.chat_id, m.chat)}<span><b>${esc(m.chat)}</b><small>${m.out ? "Siz: " : ""}${m.protected ? "[maxfiy xabar]" : mark(m.text)}</small></span><time>${esc(when(m.date))}</time></button>`, () => K.empty("search", "Hech narsa topilmadi"));
    box.on("input", "[data-q]", (n) => { query = n.value.trim(); schedule(); });
    box.on("change", "[data-kind], [data-days]", (n) => { F[n.dataset.kind !== undefined ? "kind" : "days"] = n.value; schedule(); });
    box.on("input", "[data-from], [data-chat]", (n) => { F[n.dataset.from !== undefined ? "from" : "chat"] = n.value.trim(); schedule(); });
    box.on("click", "[data-hit]", (b) => { const m = L.rows[b.dataset.hit]; box.close(); chat().openDialog?.(String(m.chat_id), m.chat, query); });
  }

  // ---------- Tayyor javoblar ----------
  function templates() {
    let rows = store.get("templates", TEMPLATES).filter((t) => typeof t === "string"); let edit = -1;
    const box = K.sheet({ title: "Tayyor javoblar", sub: "Bosilsa, yozish maydoniga qo'yiladi. {ism} o'rniga suhbatdosh ismi tushadi.", icon: "bolt", body: "<div data-list></div>", foot: `<button type="button" class="tg-btn primary" data-add>${ico("edit", "sm")}Yangi javob</button>` });
    const save = () => { if (!store.set("templates", rows)) toast("Saqlanmadi: xotira to'lgan", "error"); };
    const paintRows = () => {
      const editor = (text) => `<div class="ap-msg"><label class="ak-field"><span>Javob matni</span><textarea rows="3" maxlength="1000" data-text>${esc(text)}</textarea></label><footer><button type="button" class="tg-btn primary" data-save>Saqlash</button><button type="button" class="tg-btn" data-cancel>Bekor</button></footer></div>`;
      box.$("[data-list]").innerHTML = `<div class="ak-list">${edit === rows.length ? editor("") : ""}${rows.map((t, i) => (i === edit ? editor(t) : `<div class="ap-item"><button type="button" class="ap-link" data-use="${i}">${ico("chat")}<span>${esc(t)}</span></button><button type="button" class="tg-icon-btn" data-edit="${i}" title="Tahrirlash">${ico("edit")}</button><button type="button" class="tg-icon-btn" data-del="${i}" title="O'chirish">${ico("trash")}</button></div>`)).join("")}</div>${rows.length || edit >= 0 ? "" : K.empty("bolt", "Tayyor javob yo'q")}`;
      box.$("[data-text]")?.focus();
    };
    box.on("click", "[data-add]", () => { edit = rows.length; paintRows(); }).on("click", "[data-cancel]", () => { edit = -1; paintRows(); });
    box.on("click", "[data-edit]", (b) => { edit = Number(b.dataset.edit); paintRows(); }).on("click", "[data-del]", (b) => { rows.splice(Number(b.dataset.del), 1); edit = -1; save(); paintRows(); });
    box.on("click", "[data-save]", () => { const text = box.$("[data-text]").value.trim(); if (!text) return void toast("Matn bo'sh", "warn"); if (edit === rows.length) rows.unshift(text); else rows[edit] = text; edit = -1; save(); paintRows(); });
    box.on("click", "[data-use]", (b) => {
      const now = chat().current?.() || {};
      if (!now.peer) return void toast("Avval suhbatni tanlang", "warn");
      const first = now.dialog?.is_user ? String(now.name || "").trim().split(/\s+/)[0] : "";
      const text = rows[b.dataset.use].replace(/\{ism\}/g, first || "do'stim");
      box.close(); chat().insert?.(text);
    });
    paintRows();
  }

  function init() {
    node()?.addEventListener("click", (event) => {
      const b = event.target.closest("button"); if (!b) return;
      if (b.dataset.ap) act(b.dataset.ap);
      else if (b.dataset.shared) shared({ peer: P.peer, name: P.name }, b.dataset.shared);
      else if (b.dataset.chat) chat().openDialog?.(b.dataset.chat, b.dataset.name);
      else if (b.dataset.copy) chat().copyText?.(b.dataset.copy);
      else if (b.dataset.retry !== undefined) load();
    });
    document.getElementById("btnAccountGlobalSearch")?.addEventListener("click", () => (window.AccountSettings?.search || globalSearch)());
    document.getElementById("btnAccountTemplates")?.addEventListener("click", () => { chat().closePopovers?.(); templates(); });
  }
  init();
  return { show, status, shared, archive, scheduled, exportChat, exportText, stats, measure, globalSearch, templates };
})();

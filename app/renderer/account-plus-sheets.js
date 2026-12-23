/* Agent hisobi 4.5 (2-qism): havola ochish, qidiruv, guruh/kanal yaratish, jildlar, mavzular, xabar ma'lumoti
   va chat menyulari. Yozadigan har bir amal shu oynadagi aniq tugma yoki tasdiqdan keyin confirm bilan ketadi. */
window.AccountPlusSheets = (() => {
  const K = window.AccountKit, P = window.AccountPlus;
  const { esc, ico } = K;
  const chat = () => window.AccountChat || {};
  const bridge = () => chat().bridge || null;
  const state = () => bridge()?.S || {};
  const toast = (text, type = "info") => showToast(text, type);
  const num = P.num;
  const idOf = (m) => String(m?.msg_id ?? m?.id ?? "");
  const line = (text, max = 160) => String(text || "").replace(/\s+/g, " ").trim().slice(0, max);
  const now = () => ({ peer: String(state().currentPeer ?? ""), name: state().currentName || "", d: bridge()?.dialog?.() || {} });

  /** Tasdiqlangan amal: natijasi doim aytiladi, muvaffaqiyatda ro'yxat yangilanadi. */
  async function write(tool, peer, args, done = "Bajarildi", dialogs = false) {
    const r = await K.tool(tool, peer, args, true);
    if (!r?.ok) { toast(r?.error || "Amal bajarilmadi", "error"); return null; }
    if (done) toast(done, "success");
    bridge()?.poll?.(dialogs ? { dialogs: true } : {});
    return r;
  }
  const row = (attrs, icon, title, text = "", tail = "", cls = "") => `<button type="button" class="ap-link${cls ? ` ${cls}` : ""}" ${attrs}>${ico(icon)}<span><b>${esc(title)}</b>${text ? `<small>${esc(text)}</small>` : ""}</span>${tail}</button>`;
  const check = (attrs, title, text = "", on = false, disabled = false) => `<label class="ak-switch"><input type="checkbox" ${attrs}${on ? " checked" : ""}${disabled ? " disabled" : ""}><span>${esc(title)}${text ? `<small>${esc(text)}</small>` : ""}</span></label>`;
  const TYPE = { user: "foydalanuvchi", bot: "bot", group: "guruh", channel: "kanal" };
  const about = (c) => [c.username ? `@${c.username}` : TYPE[c.type] || "", c.members ? `${num(c.members)} ${c.type === "channel" ? "obunachi" : "a'zo"}` : "", c.mine ? "ro'yxatingizda" : "", c.scam ? "FIRIBGAR deb belgilangan" : ""].filter(Boolean).join(" · ");
  const cardRow = (c) => { P.remember(c); return `<button type="button" class="ap-hit" data-chat="${esc(c.id)}">${K.avatar(c.id, c.name, { photo: c.has_photo })}<span><b>${esc(c.name)}${c.verified ? ` ${ico("check", "sm px-verified")}` : ""}</b><small>${esc(about(c))}</small></span></button>`; };
  const chatName = (id) => (state().dialogs || []).find((d) => String(d.id) === String(id))?.name || "";

  // ---------- Suhbat va havola ochish ----------
  async function openChat(card, msgId = 0, thread = 0) {
    P.remember({ ...(P.dialogFor(card.id) ? {} : card), ...card });
    if (thread) return P.openThread(card.id, card.name, { id: thread, kind: "topic", title: `#${thread}`, around: msgId });
    if (msgId) return P.openAround(card.id, card.name, msgId);
    return chat().openDialog?.(String(card.id), card.name);
  }
  function bindChats(box, onOpen) {
    return box.on("click", "[data-chat]", (b) => { const c = P.dialogFor(b.dataset.chat) || { id: b.dataset.chat, name: b.querySelector("b")?.textContent || "" }; box.close(); (onOpen || openChat)({ ...c, type: P.cardType(c) }); });
  }
  let linkBusy = false;
  async function openLink(link) {
    const url = String(link || "").trim();
    if (!url || linkBusy) return;
    linkBusy = true;
    toast("Havola ochilmoqda...", "info");
    const r = await K.tool("resolve_link", "", { link: url });
    linkBusy = false;
    if (!r?.ok) {
      // Ilova tushunmaydigan t.me havolasi (masalan, mavzu yoki sozlama) brauzerda ochilishi mumkin
      if (/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.\w+)\//i.test(url) && await K.confirm({ title: "Ilova ichida ochilmadi", text: `${r?.error || "Havola topilmadi."} Brauzerda ochilsinmi?`, ok: "Brauzerda ochish", icon: "link" })) window.desktopAPI?.openExternal?.(/^https?:/i.test(url) ? url : `https://${url}`);
      else if (!/\//.test(url)) toast(r?.error || "Topilmadi", "error");
      return;
    }
    if (r.type === "stickers") window.AccountPlusMedia?.pack(r.set);
    else if (r.type === "invite") inviteCard(r);
    else await openChat(r.chat, r.msg_id, r.thread);
  }
  function inviteCard(r) {
    const box = K.sheet({ title: r.title, sub: `${r.channel ? "Kanal" : "Guruh"} · ${num(r.members)} ${r.channel ? "obunachi" : "a'zo"}`, icon: "users", cls: "ak-confirm",
      body: `${r.scam ? '<p class="px-warn">Telegram bu suhbatni firibgar deb belgilagan.</p>' : ""}<p class="ak-text">${esc(r.about || "Tavsif yozilmagan.")}</p>${r.people?.length ? `<p class="ak-note">Tanishlar: ${esc(r.people.map((p) => p.name || p).join(", "))}</p>` : ""}${r.request ? '<p class="ak-note">Qo\'shilish so\'rovini admin tasdiqlaydi.</p>' : ""}${r.paid ? '<p class="ak-note">Bu pullik obuna: faqat Telegram ilovasida rasmiylashtiriladi.</p>' : ""}`,
      foot: `<button type="button" class="tg-btn" data-sheet-close>Bekor</button>${r.paid ? "" : `<button type="button" class="tg-btn primary" data-join>${r.request ? "So'rov yuborish" : "Qo'shilish"}</button>`}` });
    box.on("click", "[data-join]", async (b) => {
      b.disabled = true;
      const done = await write("join_invite", "", { invite: r.invite }, r.request ? "So'rov yuborildi" : "Qo'shildingiz", true);
      b.disabled = false;
      if (!done) return;
      box.close();
      if (done.chat) openChat(done.chat);
    });
  }
  async function join(peer, name) {
    if (!await K.confirm({ title: "Qo'shilasizmi?", text: `Agent hisobi «${name}» suhbatiga qo'shiladi va boshqa a'zolarga ko'rinadi.`, ok: "Qo'shilish", icon: "users" })) return;
    const r = await write("join", peer, {}, "Qo'shildingiz", true);
    if (!r) return;
    const c = P.dialogFor(peer); if (c) P.remember({ ...c, type: P.cardType(c), joined: true });
    P.rendered();
  }

  // ---------- Ommaviy qidiruv va o'xshash kanallar ----------
  function search() {
    const box = K.sheet({ title: "Telegramdan topish", sub: "Ochiq kanal, guruh, bot va odamlar yoki t.me havolasi", icon: "globe", cls: "ak-wide",
      body: `<label class="ak-search">${ico("search")}<input type="search" placeholder="Nom, @username yoki t.me/..." maxlength="200" autocomplete="off" data-autofocus></label><div class="ak-list" data-list>${K.empty("globe", "Kamida 3 ta belgi yozing.")}</div>` });
    const list = box.$("[data-list]"), field = box.$("input");
    let timer = null, turn = 0;
    const run = async () => {
      const q = field.value.trim(), mine = ++turn;
      if (/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/|^tg:\/\//i.test(q)) { list.innerHTML = row("data-go", "link", "Havolani ochish", q); return; }
      if (q.replace("@", "").length < 3) { list.innerHTML = K.empty("globe", "Kamida 3 ta belgi yozing."); return; }
      list.innerHTML = K.loading("Qidirilmoqda...");
      const r = await K.tool("find_public", "", { query: q });
      if (mine !== turn || !box.open) return;
      list.innerHTML = !r?.ok ? K.empty("alert", r?.error || "Qidirib bo'lmadi", true) : r.items.length ? r.items.map(cardRow).join("") : K.empty("search", "Hech narsa topilmadi.");
    };
    box.on("input", "input", () => { clearTimeout(timer); timer = setTimeout(run, 450); }).on("click", "[data-retry]", run).on("click", "[data-go]", () => { const q = field.value.trim(); box.close(); openLink(q); });
    bindChats(box);
  }
  async function listSheet({ title, sub, icon, tool, peer = "", args = {}, none }) {
    const box = K.sheet({ title, sub, icon, body: `<div class="ak-list" data-list>${K.loading()}</div>` });
    bindChats(box);
    const run = async () => { const r = await K.tool(tool, peer, args); box.$("[data-list]").innerHTML = !r?.ok ? K.empty("alert", r?.error || "Yuklanmadi", true) : r.items.length ? r.items.map(cardRow).join("") : K.empty(icon, none); };
    box.on("click", "[data-retry]", run);
    return run();
  }

  // ---------- Odam/suhbat tanlash ----------
  function pick({ title, sub = "", ok = "Tanlash", filter = () => true, selected = [], contacts = false, icon = "users", max = 100 }) {
    return new Promise((resolve) => {
      const chosen = new Map(selected.map((id) => [String(id), chatName(id) || String(id)]));
      const pool = new Map((state().dialogs || []).filter(filter).map((d) => [String(d.id), { id: String(d.id), name: d.name, text: d.username ? `@${d.username}` : "", photo: d.has_photo }]));
      const box = K.sheet({ title, sub, icon, cls: "ak-wide", body: `<label class="ak-search">${ico("search")}<input type="search" placeholder="Ism bo'yicha qidirish" autocomplete="off" data-autofocus></label><div class="ak-list" data-list></div>`,
        foot: `<small class="ak-grow" data-count></small><button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-ok>${esc(ok)}</button>`, onClose: (r) => resolve(Array.isArray(r) ? r : null) });
      const paint = () => {
        const q = box.$("input[type=search]").value.trim().toLowerCase();
        const rows = [...pool.values()].filter((x) => !q || `${x.name} ${x.text}`.toLowerCase().includes(q)).sort((a, b) => chosen.has(b.id) - chosen.has(a.id)).slice(0, 200);
        box.$("[data-list]").innerHTML = rows.length ? rows.map((x) => `<button type="button" class="ap-hit px-pick${chosen.has(x.id) ? " on" : ""}" data-id="${esc(x.id)}" aria-pressed="${chosen.has(x.id)}">${K.avatar(x.id, x.name, { photo: x.photo })}<span><b>${esc(x.name)}</b><small>${esc(x.text)}</small></span><i>${ico("check", "sm")}</i></button>`).join("") : K.empty("search", "Topilmadi.");
        box.$("[data-count]").textContent = `${chosen.size} ta tanlandi`;
      };
      box.on("input", "input[type=search]", paint).on("click", "[data-id]", (b) => {
        const id = b.dataset.id;
        if (chosen.has(id)) chosen.delete(id); else if (chosen.size >= max) return toast(`Ko'pi bilan ${max} ta.`, "warn"); else chosen.set(id, pool.get(id)?.name || id);
        b.classList.toggle("on", chosen.has(id)); b.setAttribute("aria-pressed", String(chosen.has(id)));
        box.$("[data-count]").textContent = `${chosen.size} ta tanlandi`;
        return undefined;
      }).on("click", "[data-ok]", () => box.close([...chosen].map(([id, name]) => ({ id, name }))));
      paint();
      if (contacts) K.tool("contacts").then((r) => { (r?.items || []).forEach((c) => { const id = String(c.id); if (!pool.has(id)) pool.set(id, { id, name: c.name || c.first_name || id, text: c.username ? `@${c.username}` : "" }); }); if (box.open) paint(); });
    });
  }
  const pickPeople = (title, ok) => pick({ title, ok, contacts: true, filter: (d) => d.is_user && !d.self });

  // ---------- Guruh va kanal yaratish ----------
  function create(kind) {
    const group = kind === "group";
    let people = [];
    const box = K.sheet({ title: group ? "Yangi guruh" : "Yangi kanal", sub: group ? "Superguruh sifatida yaratiladi" : "Yopiq kanal: ochiq manzilni Telegramda qo'yasiz", icon: group ? "users" : "send",
      body: `<div class="ak-form"><label class="ak-field"><span>Nomi</span><input data-title maxlength="128" data-autofocus></label><label class="ak-field"><span>Tavsif (ixtiyoriy)</span><textarea data-about rows="3" maxlength="255"></textarea></label>${group ? `${check("data-forum", "Mavzularga bo'lish", "Guruh ichida alohida mavzular bo'ladi")}<div class="ak-row"><small data-people>A'zo tanlanmagan</small><button type="button" class="tg-btn" data-pick>A'zo tanlash</button></div>` : ""}</div>`,
      foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-create>Yaratish</button>' });
    box.on("click", "[data-pick]", async () => { const got = await pickPeople("Guruh a'zolari", "Tanlash"); if (got) { people = got; box.$("[data-people]").textContent = got.length ? got.map((p) => p.name).join(", ").slice(0, 160) : "A'zo tanlanmagan"; } });
    box.on("click", "[data-create]", async (b) => {
      const title = box.$("[data-title]").value.trim();
      if (!title) return toast("Nomini yozing.", "warn");
      if (people.length && !await K.confirm({ title: "Guruh yaratilsinmi?", text: `«${title}» yaratiladi va ${people.length} kishi darhol qo'shiladi: ${people.map((p) => p.name).join(", ").slice(0, 300)}`, ok: "Yaratish" })) return undefined;
      b.disabled = true;
      const r = await write(group ? "create_group" : "create_channel", "", { title, about: box.$("[data-about]").value.trim(), ...(group ? { peers: people.map((p) => p.id), forum: box.$("[data-forum]").checked } : {}) }, group ? "Guruh yaratildi" : "Kanal yaratildi", true);
      b.disabled = false;
      if (!r) return undefined;
      box.close();
      if (r.missing?.length || r.missing > 0) toast("Ba'zi odamlar maxfiylik sozlamasi sababli qo'shilmadi. Ularga taklif havolasini yuboring.", "warn");
      return openChat({ ...r.chat, joined: true });
    });
  }

  // ---------- Jildlar ----------
  const FLAGS = [["contacts", "Kontaktlar"], ["non_contacts", "Kontakt bo'lmaganlar"], ["groups", "Guruhlar"], ["broadcasts", "Kanallar"], ["bots", "Botlar"]];
  const EXCEPT = [["exclude_muted", "Ovozsizlar"], ["exclude_read", "O'qilganlar"], ["exclude_archived", "Arxivdagilar"]];
  function folders() {
    const box = K.sheet({ title: "Jildlar", sub: "Telegramdagi bilan bir xil: telefoningizda ham o'zgaradi", icon: "folder", body: `<div data-list>${K.loading()}</div>`, foot: '<button type="button" class="tg-btn primary" data-new>Yangi jild</button>' });
    const paint = () => {
      const rows = P.folders();
      box.$("[data-list]").innerHTML = rows.length ? `<div class="ak-list">${rows.map((f, i) => `<div class="ap-item"><button type="button" class="ap-link" data-edit="${f.id}">${ico("folder")}<span><b>${esc(f.title)}</b><small>${esc(summary(f))}</small></span></button>${i ? `<button type="button" class="tg-icon-btn px-up" data-up="${i}" title="Yuqoriga" aria-label="Yuqoriga">${ico("back")}</button>` : ""}<button type="button" class="tg-icon-btn" data-del="${f.id}" title="O'chirish" aria-label="O'chirish">${ico("trash")}</button></div>`).join("")}</div>` : K.empty("folder", "Hali jild yo'q. Suhbatlarni ish, oila yoki kanallar bo'yicha ajrating.");
    };
    const reload = async () => { const r = await P.loadFolders(); if (!box.open) return; if (r && !r.ok) box.$("[data-list]").innerHTML = K.empty("alert", r.error || "Yuklanmadi", true); else paint(); };
    const byId = (id) => P.folders().find((f) => String(f.id) === String(id));
    box.on("click", "[data-new]", () => folderEdit(null, reload)).on("click", "[data-edit]", (b) => folderEdit(byId(b.dataset.edit), reload)).on("click", "[data-retry]", reload)
      .on("click", "[data-up]", async (b) => { const order = P.folders().map((f) => f.id), i = Number(b.dataset.up); [order[i - 1], order[i]] = [order[i], order[i - 1]]; if (await write("folder_order", "", { order }, "Tartib saqlandi")) reload(); })
      .on("click", "[data-del]", async (b) => { const f = byId(b.dataset.del); if (await K.confirm({ title: "Jild o'chirilsinmi?", text: `«${f.title}» jildi o'chadi. Ichidagi suhbatlar joyida qoladi.`, ok: "O'chirish", danger: true }) && await write("folder_delete", "", { folder: f.id }, "Jild o'chirildi")) reload(); });
    reload();
  }
  const summary = (f) => [...[...FLAGS].filter(([k]) => f[k]).map(([, t]) => t), (f.pinned?.length || 0) + (f.include?.length || 0) ? `${(f.pinned?.length || 0) + (f.include?.length || 0)} ta suhbat` : "", f.shared ? "ulashilgan" : ""].filter(Boolean).join(", ");
  function folderEdit(f, after) {
    let peers = null; // null: tanlangan suhbatlar o'zgarmagan
    const have = () => peers?.map((p) => p.id) || [...(f?.pinned || []), ...(f?.include || [])];
    const box = K.sheet({ title: f ? "Jildni tahrirlash" : "Yangi jild", icon: "folder", body: `<div class="ak-form"><label class="ak-field"><span>Nomi (12 belgigacha)</span><input data-title maxlength="12" value="${esc(f?.title || "")}" data-autofocus></label>
      <div class="ak-row"><small data-peers></small><button type="button" class="tg-btn" data-pick>Suhbat tanlash</button></div>${f?.shared ? '<p class="ak-note">Ulashilgan jild: turlar bo\'yicha saralab bo\'lmaydi.</p>' : `<div><h5>Turlar bo'yicha qo'shilsin</h5><div class="px-checks">${FLAGS.map(([k, t]) => check(`data-flag="${k}"`, t, "", !!f?.[k])).join("")}</div><h5>Chiqarib tashlansin</h5><div class="px-checks">${EXCEPT.map(([k, t]) => check(`data-flag="${k}"`, t, "", f ? !!f[k] : k === "exclude_archived")).join("")}</div></div>`}</div>`,
      foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-save>Saqlash</button>' });
    const label = () => { const ids = have(); box.$("[data-peers]").textContent = ids.length ? `${ids.length} ta: ${ids.map(chatName).filter(Boolean).join(", ").slice(0, 120)}` : "Alohida suhbat tanlanmagan"; };
    label();
    box.on("click", "[data-pick]", async () => { const got = await pick({ title: "Jilddagi suhbatlar", ok: "Tayyor", selected: have(), icon: "folder" }); if (got) { peers = got; label(); } });
    box.on("click", "[data-save]", async (b) => {
      const title = box.$("[data-title]").value.trim(); if (!title) return toast("Jild nomini yozing.", "warn");
      const flags = Object.fromEntries([...box.root.querySelectorAll("[data-flag]")].map((x) => [x.dataset.flag, x.checked]));
      b.disabled = true;
      const r = await write("folder_save", "", { title, flags, ...(f ? { folder: f.id } : {}), ...(peers ? { peers: peers.map((p) => p.id) } : {}) }, "Jild saqlandi");
      b.disabled = false;
      if (r) { box.close(); after?.(); }
      return undefined;
    });
  }
  function addToFolder(peer, name) {
    const inside = (f) => [...(f.pinned || []), ...(f.include || [])].map(String).includes(String(peer));
    const rows = P.folders();
    if (!rows.length) return folders();
    const box = K.sheet({ title: "Jildga qo'shish", sub: name, icon: "folder", cls: "ak-confirm", body: `<div class="ak-list">${rows.map((f) => row(`data-folder="${f.id}"`, inside(f) ? "check" : "folder", f.title, inside(f) ? "Olib tashlash" : "Qo'shish")).join("")}</div>`, foot: '<button type="button" class="tg-btn" data-manage>Jildlarni sozlash</button>' });
    box.on("click", "[data-manage]", () => { box.close(); folders(); }).on("click", "[data-folder]", async (b) => { const f = rows.find((x) => String(x.id) === b.dataset.folder), was = inside(f); box.close(); if (await write(was ? "folder_remove" : "folder_add", String(peer), { folder: f.id }, was ? "Jilddan olindi" : "Jildga qo'shildi")) P.loadFolders(); });
    return undefined;
  }

  // ---------- Mavzular, eslatmalar, qadalganlar ----------
  function topics() {
    const { peer, name, d } = now();
    const box = K.sheet({ title: "Mavzular", sub: name, icon: "hash", cls: "ak-wide", body: `<label class="ak-search">${ico("search")}<input type="search" placeholder="Mavzu qidirish" autocomplete="off"></label><div class="ak-list" data-list>${K.loading()}</div>`, foot: '<button type="button" class="tg-btn primary" data-new>Yangi mavzu</button>' });
    let rows = [], timer = null;
    const run = async () => {
      const r = await K.tool("topics", peer, { query: box.$("input").value.trim(), limit: 100 });
      if (!box.open) return;
      rows = r?.items || [];
      box.$("[data-list]").innerHTML = !r?.ok ? K.empty("alert", r?.error || "Yuklanmadi", true) : rows.length ? rows.map((t) => `<div class="ap-item"><button type="button" class="ap-link" data-topic="${t.id}"><i class="px-topic" style="--topic:#${(Number(t.color) || 0x6fb9f0).toString(16).padStart(6, "0").slice(-6)}">${esc(Array.from(t.title || "?")[0])}</i><span><b>${esc(t.title)}</b><small>${esc([t.closed ? "yopiq" : "", t.pinned ? "qadalgan" : "", t.last ? line(t.last, 80) : ""].filter(Boolean).join(" · "))}</small></span>${t.unread ? `<em class="px-badge">${num(t.unread)}</em>` : ""}</button>${t.mine || d.admin || d.creator ? `<button type="button" class="tg-icon-btn" data-edit="${t.id}" title="Tahrirlash" aria-label="Tahrirlash">${ico("edit")}</button>` : ""}</div>`).join("") : K.empty("hash", "Mavzu topilmadi.");
    };
    box.on("input", "input", () => { clearTimeout(timer); timer = setTimeout(run, 350); }).on("click", "[data-retry]", run)
      .on("click", "[data-topic]", (b) => { const t = rows.find((x) => String(x.id) === b.dataset.topic); box.close(); P.openThread(peer, name, { id: t.id, kind: "topic", title: t.title }); })
      .on("click", "[data-new]", async () => { const title = await P.ask({ title: "Yangi mavzu", label: "Mavzu nomi", icon: "hash", ok: "Yaratish", max: 128 }); if (title && await write("topic_create", peer, { title }, "Mavzu yaratildi")) run(); })
      .on("click", "[data-edit]", (b) => {
        const t = rows.find((x) => String(x.id) === b.dataset.edit);
        const e = K.sheet({ title: "Mavzuni tahrirlash", icon: "hash", cls: "ak-confirm", body: `<div class="ak-form"><label class="ak-field"><span>Nomi</span><input data-title maxlength="128" value="${esc(t.title)}" data-autofocus></label>${check("data-closed", "Yopiq", "Faqat adminlar yoza oladi", t.closed)}</div>`, foot: '<button type="button" class="tg-btn primary" data-save>Saqlash</button>' });
        e.on("click", "[data-save]", async () => { const title = e.$("[data-title]").value.trim(); if (title && await write("topic_edit", peer, { thread: t.id, ...(title !== t.title ? { title } : {}), closed: e.$("[data-closed]").checked }, "Mavzu saqlandi")) { e.close(); run(); } });
      });
    run();
  }
  /** Xabarlar ro'yxati: bosilsa tarixdagi joyi ochiladi. */
  function messageList({ title, icon, tool, none, foot = "" }) {
    const { peer, name } = now();
    const box = K.sheet({ title, sub: name, icon, body: `<div class="ak-list" data-list>${K.loading()}</div>`, foot });
    const run = async () => {
      const r = await K.tool(tool, peer, { limit: 100 }); if (!box.open) return;
      const rows = r?.messages || [];
      box.$("[data-list]").innerHTML = !r?.ok ? K.empty("alert", r?.error || "Yuklanmadi", true) : rows.length ? rows.map((m) => `<button type="button" class="ap-hit" data-at="${esc(idOf(m))}"><span><b>${esc(m.from_name || (m.out ? "Siz" : name))}</b><small>${esc(line(m.text) || m.media_kind || "Xabar")}</small></span><time>${esc(K.when(m.date))}</time></button>`).join("") : K.empty(icon, none);
    };
    box.on("click", "[data-retry]", run).on("click", "[data-at]", (b) => { box.close(); P.openAround(peer, name, b.dataset.at); });
    run();
    return box;
  }
  function pinned() {
    const { peer } = now();
    messageList({ title: "Qadalgan xabarlar", icon: "tack", tool: "pinned", none: "Qadalgan xabar yo'q.", foot: '<button type="button" class="tg-btn danger" data-unpin>Hammasini olib tashlash</button>' })
      .on("click", "[data-unpin]", async (_b) => { if (await K.confirm({ title: "Barcha qadalgan xabarlar olinsinmi?", text: "Xabarlar o'chmaydi, faqat yuqoridan olinadi. Bu suhbatdagi barcha a'zolarga ko'rinadi.", ok: "Olib tashlash", danger: true })) write("unpin_all", peer, {}, "Qadalganlar olindi"); });
  }
  function dateJump() {
    const { peer, name } = now(), today = new Date();
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const box = K.sheet({ title: "Sanaga o'tish", sub: name, icon: "calendar", cls: "ak-confirm", body: `<label class="ak-field"><span>Sana</span><input type="date" max="${iso(today)}" value="${iso(today)}" data-autofocus></label><div class="ak-chips">${[["7", "1 hafta oldin"], ["30", "1 oy oldin"], ["365", "1 yil oldin"]].map(([n, t]) => `<button type="button" data-ago="${n}">${t}</button>`).join("")}<button type="button" data-first>Eng boshiga</button></div>`, foot: '<button type="button" class="tg-btn primary" data-go>O\'tish</button>' });
    const go = async (value) => {
      const [y, m, d] = value.split("-").map(Number); if (!y) return toast("Sanani tanlang.", "warn");
      const r = await K.tool("at_date", peer, { date: Math.floor(new Date(y, m - 1, d).getTime() / 1000) });
      if (!r?.ok || !r.msg_id) return toast(r?.error || "Bu sanadan keyin xabar yo'q.", "warn");
      box.close();
      return P.openAround(peer, name, r.msg_id, K.when(r.date).split(",")[0].replace(/ \d\d:\d\d$/, ""));
    };
    box.on("click", "[data-go]", () => go(box.$("input").value)).on("click", "[data-ago]", (b) => { const d = new Date(today); d.setDate(d.getDate() - Number(b.dataset.ago)); go(iso(d)); }).on("click", "[data-first]", () => go("2013-08-01"));
  }

  // ---------- Xabar ma'lumoti va ovozni matnga ----------
  async function messageInfo(peer, m) {
    const box = K.sheet({ title: "Xabar ma'lumoti", sub: line(m.text, 60) || m.media_kind || "", icon: "info", body: K.loading() });
    const r = await K.tool("msg_info", peer, { msgId: Number(idOf(m)) });
    if (!box.open) return;
    if (!r?.ok) { box.body.innerHTML = K.empty("alert", r?.error || "Ma'lumot olinmadi"); return; }
    const facts = [["Yuborilgan", K.when(r.date)], ["Tahrirlangan", K.when(r.edited)], ["O'qilgan", K.when(r.read_at)], ["Ko'rishlar", r.views ? num(r.views) : ""], ["Ulashilgan", r.forwards ? num(r.forwards) : ""], ["Xabar raqami", `#${idOf(m)}`]].filter(([, v]) => v);
    const people = (title, rows, tail) => (rows.length ? `<h5>${title} (${rows.length})</h5><div class="ak-list">${rows.map((x) => `<div class="ap-row">${K.avatar(x.id, x.name)}<span class="ak-grow">${esc(x.name)}</span><em>${tail(x)}</em></div>`).join("")}</div>` : "");
    box.body.innerHTML = `<dl class="px-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>${people("O'qiganlar", r.readers, (x) => esc(K.when(x.date)))}${people("Reaksiyalar", r.reactions, (x) => `${esc(x.e)} ${esc(K.when(x.date))}`)}${r.notes.map((n) => `<p class="ak-note">${esc(n)}</p>`).join("")}`;
  }
  async function transcribe(peer, m) {
    const box = K.sheet({ title: "Ovozdan matn", sub: "Telegramning o'z xizmati", icon: "translate", body: K.loading("Telegram ovozni matnga aylantirmoqda...") });
    const r = await K.tool("transcribe", peer, { msgId: Number(idOf(m)) });
    if (!box.open) return;
    box.body.innerHTML = !r?.ok ? K.empty("alert", r?.error || "Matnga aylantirib bo'lmadi") : `<p class="ak-text px-select">${esc(r.text || "Matn topilmadi")}</p>${r.left !== undefined && r.left !== null ? `<p class="ak-note">Bepul urinishlardan ${esc(r.left)} ta qoldi.</p>` : ""}`;
    if (r?.ok && r.text) { box.foot.hidden = false; box.foot.innerHTML = '<button type="button" class="tg-btn primary" data-copy>Nusxalash</button>'; box.on("click", "[data-copy]", () => chat().copyText?.(r.text)); }
  }
  async function inlineResults(bot, query) {
    const { peer } = now();
    const box = K.sheet({ title: `@${bot}`, sub: query || "Inline natijalar", icon: "search", cls: "ak-wide", body: K.loading() });
    const r = await K.tool("inline_query", peer, { bot, query });
    if (!box.open) return;
    box.body.innerHTML = !r?.ok ? K.empty("alert", r?.error || "Bot javob bermadi") : r.items.length ? `<div class="ak-list">${r.items.map((x, i) => row(`data-i="${i}"`, x.type === "gif" ? "gif" : x.type === "sticker" ? "sticker" : "send", x.title || x.type, line(x.text))).join("")}</div>` : K.empty("search", "Natija yo'q.");
    box.on("click", "[data-i]", (b) => { const x = r.items[Number(b.dataset.i)]; box.close(); P.queue("inline_send", { queryId: r.query_id, resultId: String(x.id) }, `@${bot}: ${x.title || x.type}`); });
  }
  async function commands() {
    const { peer, name } = now();
    const box = K.sheet({ title: "Bot buyruqlari", sub: name, icon: "terminal", body: K.loading() });
    const r = await K.tool("bot_info", peer); if (!box.open) return;
    box.body.innerHTML = !r?.ok ? K.empty("alert", r?.error || "Yuklanmadi") : `${r.about ? `<p class="ak-text">${esc(r.about)}</p>` : ""}${r.commands.length ? `<div class="ak-list">${r.commands.map((c) => row(`data-c="${esc(c.command)}"`, "terminal", `/${c.command}`, c.text)).join("")}</div>` : K.empty("terminal", "Bu yerda bot buyruqlari yo'q.")}`;
    box.on("click", "[data-c]", (b) => { box.close(); P.setInput(`/${b.dataset.c}`); });
  }

  // ---------- Suhbat amallari ----------
  function autodelete() {
    const { peer, name } = now();
    const box = K.sheet({ title: "Avto-o'chirish", sub: name, icon: "clock", cls: "ak-confirm", body: `<div class="ak-list">${[[0, "O'chirilgan"], [86400, "1 kundan keyin"], [604800, "1 haftadan keyin"], [2678400, "1 oydan keyin"]].map(([s, t]) => row(`data-s="${s}"`, s ? "clock" : "x", t)).join("")}</div><p class="ak-note">Yangi xabarlar shu muddatdan keyin suhbatdagi hamma uchun o'chadi. O'zgarish haqida suhbatda xabar chiqadi.</p>` });
    box.on("click", "[data-s]", (b) => { box.close(); write("autodelete", peer, { period: Number(b.dataset.s) }, "Avto-o'chirish saqlandi"); });
  }
  function clearHistory() {
    const { peer, name, d } = now();
    const both = d.is_user && !d.self;
    const box = K.sheet({ title: "Tarixni tozalash", sub: name, icon: "trash", cls: "ak-confirm", body: `<div class="ak-form"><p class="ak-text">Bu suhbatdagi barcha xabarlar shu hisobdan o'chadi. Qaytarib bo'lmaydi.</p>${both ? check("data-revoke", "Suhbatdoshda ham o'chirilsin") : ""}${both ? check("data-remove", "Suhbatni ro'yxatdan ham olib tashlash") : ""}</div>`, foot: '<button type="button" class="tg-btn" data-sheet-close data-autofocus>Bekor</button><button type="button" class="tg-btn danger" data-go>Tozalash</button>' });
    box.on("click", "[data-go]", async (b) => { b.disabled = true; const r = await write("clear_history", peer, { revoke: !!box.$("[data-revoke]")?.checked, remove: !!box.$("[data-remove]")?.checked }, "Tarix tozalandi", true); b.disabled = false; if (r) { box.close(); chat().openDialog?.(peer, name); } });
  }
  async function leave(peer = now().peer, name = now().name, channel = false) {
    if (await K.confirm({ title: channel ? "Obuna bekor qilinsinmi?" : "Guruhdan chiqasizmi?", text: `Agent hisobi «${name}» suhbatidan chiqadi. Yopiq suhbatga qaytish uchun yangi taklif kerak bo'ladi.`, ok: "Chiqish", danger: true })) write("leave_chat", peer, {}, "Suhbatdan chiqildi", true);
  }

  // ---------- Menyular ----------
  let menuNode = null;
  function closeMenu() { menuNode?.remove(); menuNode = null; }
  /** items: [icon, label, fn, cls] yoki "-" */
  function menu(anchor, items) {
    closeMenu(); chat().closePopovers?.();
    const list = items.filter(Boolean);
    const box = document.createElement("div");
    box.className = "tg-ctx px-menu"; box.setAttribute("role", "menu"); box.setAttribute("data-raw-emoji", "");
    box.innerHTML = list.map((x, i) => (x === "-" ? "<hr>" : `<button type="button" role="menuitem" class="tg-ctx-item${x[3] ? ` ${x[3]}` : ""}" data-i="${i}"><span>${ico(x[0])}</span>${esc(x[1])}</button>`)).join("");
    (document.getElementById("accountChatLayout")?.parentNode || document.body).appendChild(box);
    menuNode = box;
    const r = anchor.getBoundingClientRect?.(), w = box.offsetWidth || 240, h = box.offsetHeight || 300;
    const x = r ? r.right - w : anchor.clientX, y = r ? r.bottom + 6 : anchor.clientY;
    box.style.left = `${Math.max(8, Math.min(x, window.innerWidth - w - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(y, window.innerHeight - h - 8))}px`;
    box.addEventListener("click", (event) => { const b = event.target.closest("[data-i]"); if (!b) return; const fn = list[Number(b.dataset.i)][2]; closeMenu(); fn(); });
    box.querySelector("button")?.focus?.({ preventScroll: true });
  }
  function plusMenu(anchor) {
    const sync = P.draftSync();
    menu(anchor, [
      ["users", "Yangi guruh", () => create("group")], ["send", "Yangi kanal", () => create("channel")], ["globe", "Telegramdan topish", search], "-",
      ["story", "Hikoyalar", () => window.AccountPlusMedia?.stories()], ["folder", "Jildlar", folders], "-",
      [sync ? "check" : "edit", sync ? "Qoralama sinxroni yoqilgan" : "Qoralamani Telegramga saqlash", async () => {
        if (!sync && !await K.confirm({ title: "Qoralama sinxroni yoqilsinmi?", text: "Yozib tugatilmagan matn suhbatdan chiqqaningizda Telegram qoralamasiga saqlanadi va shu hisobning telefonida ham ko'rinadi. Suhbatdosh ko'rmaydi.", ok: "Yoqish" })) return;
        K.store.set("draftSync", !sync); toast(sync ? "Qoralama endi faqat shu kompyuterda qoladi" : "Qoralama sinxroni yoqildi", "success");
      }],
    ]);
  }
  function chatMenu(anchor) {
    const { peer, name, d } = now(); if (!peer) return;
    const room = d.is_group || d.is_channel, inside = !d.foreign || d.joined;
    menu(anchor, [
      d.forum ? ["hash", "Mavzular", topics] : null,
      room && inside ? ["users", d.is_channel && !d.is_group ? "Kanalni boshqarish" : "Guruh va a'zolar", () => window.AccountPlusGroup?.open({ peer, name })] : null,
      room && (d.admin || d.creator) && d.is_channel ? ["trend", "Statistika", () => window.AccountStats?.open({ peer, name })] : null,
      d.is_bot || d.is_group ? ["terminal", "Bot buyruqlari", commands] : null, "-",
      ["calendar", "Sanaga o'tish", dateJump], ["tack", "Qadalgan xabarlar", pinned],
      d.is_group ? ["bell", "Meni eslatganlar", () => messageList({ title: "Meni eslatganlar", icon: "bell", tool: "mentions", none: "O'qilmagan eslatma yo'q." })] : null,
      d.is_channel && !d.is_group ? ["compass", "O'xshash kanallar", () => listSheet({ title: "O'xshash kanallar", sub: name, icon: "compass", tool: "similar", peer, none: "O'xshash kanal topilmadi." })] : null,
      ["story", "Hikoyalari", () => window.AccountPlusMedia?.story({ id: peer, name })], "-",
      inside ? ["folder", "Jildga qo'shish", () => addToFolder(peer, name)] : null,
      inside && !(d.is_channel && !d.is_group && !d.admin && !d.creator) ? ["clock", "Avto-o'chirish", autodelete] : null,
      !(d.is_channel && !d.is_group) ? ["trash", "Tarixni tozalash", clearHistory, "danger"] : null,
      room && inside ? ["logout", d.is_channel && !d.is_group ? "Obunani bekor qilish" : "Guruhdan chiqish", () => leave(peer, name, d.is_channel && !d.is_group), "danger"] : null,
    ].filter((x, i, all) => x !== "-" || (i && all[i - 1] !== "-")));
  }
  function dialogMenu(id, event) {
    const d = (state().dialogs || []).find((x) => String(x.id) === String(id)); if (!d) return false;
    const peer = String(d.id), go = (tool, args, done) => () => write(tool, peer, args, done, true), channel = d.is_channel && !d.is_group;
    menu(event, [
      ["tack", d.pinned ? "Yuqoridan olish" : "Yuqoriga qadash", go(d.pinned ? "unpin" : "pin", {}, d.pinned ? "Yuqoridan olindi" : "Qadaldi")],
      [d.muted ? "bell" : "bellOff", d.muted ? "Ovozini yoqish" : "Ovozsiz qilish", go(d.muted ? "unmute" : "mute", d.muted ? {} : { hours: 0 }, d.muted ? "Ovozi yoqildi" : "Ovozsiz qilindi")],
      Number(d.unread) || d.unread_mark ? ["check", "O'qilgan deb belgilash", go("mark_read", {}, "O'qilgan deb belgilandi")] : ["chat", "O'qilmagan deb belgilash", go("mark_unread", {}, "O'qilmagan deb belgilandi")],
      ["archive", d.archived ? "Arxivdan chiqarish" : "Arxivlash", go(d.archived ? "unarchive_chat" : "archive_chat", {}, d.archived ? "Arxivdan chiqarildi" : "Arxivlandi")],
      ["folder", "Jildga qo'shish", () => addToFolder(peer, d.name)],
      d.username ? ["link", "Havolasini nusxalash", () => chat().copyText?.(`https://t.me/${d.username}`)] : null,
      d.is_group || channel ? ["logout", channel ? "Obunani bekor qilish" : "Guruhdan chiqish", () => leave(peer, d.name, channel), "danger"] : null,
    ]);
    return true;
  }
  function init() {
    document.getElementById("btnAccountPlus")?.addEventListener("click", (e) => { e.stopPropagation(); plusMenu(e.currentTarget); });
    document.getElementById("btnAccountChatMenu")?.addEventListener("click", (e) => { e.stopPropagation(); chatMenu(e.currentTarget); });
    document.getElementById("accountDialogList")?.addEventListener("contextmenu", (event) => { const b = event.target.closest?.("[data-peer]"); if (b && dialogMenu(b.dataset.peer, event)) event.preventDefault(); });
    document.addEventListener?.("mousedown", (event) => { if (menuNode && !menuNode.contains(event.target)) closeMenu(); });
    window.addEventListener?.("keydown", (event) => { if (event.key === "Escape" && menuNode) { event.stopImmediatePropagation(); closeMenu(); } }, true);
    window.addEventListener?.("blur", closeMenu);
  }
  init();

  return { write, openChat, openLink, join, search, create, folders, addToFolder, topics, pinned, dateJump, messageInfo, transcribe, inlineResults, commands, pick, pickPeople, menu, closeMenu, plusMenu, chatMenu, dialogMenu, row, check, cardRow, bindChats };
})();

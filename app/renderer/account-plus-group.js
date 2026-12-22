/* Agent hisobi 4.5 (3-qism): guruh va kanalni boshqarish: a'zolar, adminlar, ruxsatlar, taklif havolalari,
   qo'shilish so'rovlari va oxirgi amallar. Har bir o'zgarish aniq tugma + tasdiqdan keyin ketadi. */
window.AccountPlusGroup = (() => {
  const K = window.AccountKit, P = window.AccountPlus, Sheets = window.AccountPlusSheets;
  const { esc, ico } = K;
  const { check } = Sheets;
  const toast = (text, type = "info") => showToast(text, type);
  const num = P.num;
  const CAN = [["text", "Matn yozish"], ["photos", "Rasm"], ["videos", "Video"], ["voices", "Ovozli xabar"], ["files", "Fayl"], ["stickers", "Stiker va GIF"], ["links", "Havola ko'rinishi"], ["polls", "So'rovnoma"], ["invite", "A'zo qo'shish"], ["pin", "Xabar qadash"], ["info", "Guruh ma'lumotini o'zgartirish"], ["topics", "Mavzu ochish"]];
  const RIGHTS = [["change_info", "Ma'lumotni o'zgartirish"], ["post_messages", "Post yozish", "channel"], ["edit_messages", "Postlarni tahrirlash", "channel"], ["delete_messages", "Xabarlarni o'chirish"], ["ban_users", "A'zolarni bloklash", "group"], ["invite_users", "A'zo taklif qilish"], ["pin_messages", "Xabar qadash", "group"], ["manage_call", "Ovozli chatni boshqarish"], ["manage_topics", "Mavzularni boshqarish", "group"], ["add_admins", "Yangi admin qo'shish"], ["anonymous", "Anonim yozish", "group"]];
  const TOGGLES = [["join_request", "Qo'shilish so'rov bilan", "Yangi a'zoni admin tasdiqlaydi"], ["history_hidden", "Eski xabarlar yashirin", "Yangi a'zo avvalgi yozishmani ko'rmaydi", "group"], ["forum", "Mavzular", "Guruh mavzularga bo'linadi", "group"], ["signatures", "Post muallifi", "Post ostida admin ismi chiqadi", "channel"], ["noforwards", "Kontent himoyasi", "Nusxalash va ulashish taqiqlanadi"]];
  const SLOW = [[0, "O'chirilgan"], [10, "10 soniya"], [30, "30 soniya"], [60, "1 daqiqa"], [300, "5 daqiqa"], [900, "15 daqiqa"], [3600, "1 soat"]];
  const ROLE = { owner: "egasi", admin: "admin", muted: "yoza olmaydi", banned: "bloklangan" };
  const day = (sec) => K.when(sec);

  function open({ peer, name }, first = "members") {
    let info = null, tab = first, kind = "all", rows = [], turn = 0, timer = null;
    const box = K.sheet({ title: name, icon: "users", cls: "ak-wide px-group", body: K.loading() });
    const pane = () => box.$("[data-pane]");
    const alive = (mine) => box.open && mine === turn;
    /** Amal, so'ng shu bo'lim qayta yuklanadi. */
    const act = async (tool, args, done) => { const r = await Sheets.write(tool, peer, args, done); if (r && box.open) await start(); return r; };

    function tabs() {
      const a = info.admin, r = info.rights;
      return [["members", info.channel ? "Obunachilar" : "A'zolar"], a && (r.change_info || (!info.channel && r.ban_users)) ? ["settings", "Sozlamalar"] : null, a && r.invite_users ? ["invites", "Havolalar"] : null,
        a && r.invite_users ? ["requests", `So'rovlar${info.requests ? ` (${num(info.requests)})` : ""}`] : null, a && info.big ? ["log", "Amallar tarixi"] : null].filter(Boolean);
    }
    async function start() {
      const r = await K.tool("group_info", peer);
      if (!box.open) return;
      if (!r?.ok) { box.body.innerHTML = K.empty("alert", r?.error || "Ma'lumot olinmadi", true); return; }
      info = r;
      box.sub([`${num(info.members)} ${info.channel ? "obunachi" : "a'zo"}`, info.username ? `@${info.username}` : "yopiq", info.creator ? "siz egasisiz" : info.admin ? "siz adminsiz" : ""].filter(Boolean).join(" · "));
      if (!tabs().some(([k]) => k === tab)) tab = "members";
      box.body.innerHTML = `<div class="ak-tabs">${tabs().map(([k, t]) => `<button type="button" data-tab="${k}" class="${k === tab ? "on" : ""}">${esc(t)}</button>`).join("")}</div><div data-pane></div>`;
      show();
    }
    function show() {
      turn += 1; box.foot.hidden = true; box.foot.innerHTML = "";
      ({ members, settings, invites, requests, log })[tab]();
    }

    // ---------- A'zolar ----------
    function members() {
      const kinds = [["all", "Hammasi"], ["admins", "Adminlar"], ["bots", "Botlar"], ...(info.big && info.rights.ban_users ? [["banned", "Bloklanganlar"]] : [])];
      if (info.channel && !info.admin) { pane().innerHTML = K.empty("lock", "Kanal obunachilarini faqat adminlar ko'ra oladi."); return; }
      pane().innerHTML = `<label class="ak-search">${ico("search")}<input type="search" data-q placeholder="Ism yoki @username" autocomplete="off"></label><div class="ak-chips px-kinds">${kinds.map(([k, t]) => `<button type="button" data-kind="${k}" class="${k === kind ? "on" : ""}">${t}</button>`).join("")}</div><div class="ak-list" data-list>${K.loading()}</div>`;
      if (info.rights.invite_users || (!info.channel && info.can.invite)) { box.foot.hidden = false; box.foot.innerHTML = '<button type="button" class="tg-btn primary" data-add>A\'zo qo\'shish</button>'; }
      loadMembers();
    }
    async function loadMembers() {
      const mine = ++turn, r = await K.tool("members", peer, { kind, query: box.$("[data-q]")?.value.trim() || "", limit: 200 });
      if (!alive(mine)) return;
      rows = r?.items || [];
      const list = box.$("[data-list]"); if (!list) return;
      list.innerHTML = !r?.ok ? K.empty("alert", r?.error || "Ro'yxat ochilmadi", true) : rows.length ? rows.map((u) => `<button type="button" class="ap-hit" data-user="${esc(u.id)}">${K.avatar(u.id, u.name, { photo: true })}<span><b>${esc(u.name)}${u.me ? " (siz)" : ""}</b><small>${esc([u.username ? `@${u.username}` : "", { online: "onlayn", recently: "yaqinda kirgan" }[u.status] || "", u.until ? `${day(u.until)} gacha` : ""].filter(Boolean).join(" · "))}</small></span>${u.rank || ROLE[u.role] ? `<em class="px-role ${esc(u.role)}">${esc(u.rank || ROLE[u.role])}</em>` : ""}</button>`).join("") + (r.more ? '<p class="ak-note">Ro\'yxat uzun: kerakli odamni qidiruvdan toping.</p>' : "") : K.empty("users", "Hech kim topilmadi.");
    }
    function memberCard(u) {
      const mod = info.rights.ban_users && !u.me && u.role !== "owner", boss = info.rights.add_admins && !u.me && u.role !== "owner";
      const free = u.role === "banned" || u.role === "muted";
      const items = [["open", "chat", "Suhbatni ochish"], boss && u.role !== "banned" ? ["promote", "crown", u.role === "admin" ? "Admin huquqlarini o'zgartirish" : "Admin qilish"] : null, boss && u.role === "admin" ? ["demote", "x", "Adminlikdan olish"] : null,
        mod && free ? ["free", "check", u.role === "banned" ? "Blokdan chiqarish" : "Yozishga ruxsat berish"] : null, mod && info.big && !info.channel && !free && u.role !== "admin" ? ["mute", "volumeOff", "Yozishni cheklash"] : null,
        mod && u.role !== "banned" ? ["kick", "logout", "Chiqarib yuborish", "bad"] : null, mod && info.big && u.role !== "banned" ? ["ban", "block", "Bloklash", "bad"] : null].filter(Boolean);
      const card = K.sheet({ title: u.name, sub: [u.username ? `@${u.username}` : "", ROLE[u.role] || "a'zo", u.joined ? `${day(u.joined)} da qo'shilgan` : ""].filter(Boolean).join(" · "), icon: "user", cls: "ak-confirm", body: `<div class="ak-list">${items.map(([k, i, t, c]) => Sheets.row(`data-do="${k}"`, i, t, "", "", c || "")).join("")}</div>` });
      card.on("click", "[data-do]", async (b) => {
        const what = b.dataset.do; card.close();
        const sure = (title, text, ok) => K.confirm({ title, text, ok, danger: true });
        if (what === "open") { box.close(); Sheets.openChat({ id: u.id, name: u.name, username: u.username, type: u.bot ? "bot" : "user", has_photo: true }); }
        else if (what === "promote") promote(u);
        else if (what === "demote") { if (await sure("Adminlikdan olinsinmi?", `${u.name} oddiy a'zo bo'lib qoladi.`, "Olish")) act("member_demote", { user: u.id }, "Adminlikdan olindi"); }
        else if (what === "free") act("member_free", { user: u.id }, "Cheklov olindi");
        else if (what === "mute") muteFor(u);
        else if (what === "kick") { if (await sure("Chiqarib yuborilsinmi?", `${u.name} «${info.title}» dan chiqariladi, lekin keyin qayta qo'shila oladi.`, "Chiqarish")) act("member_kick", { user: u.id }, "Chiqarildi"); }
        else if (what === "ban" && await sure("Bloklansinmi?", `${u.name} «${info.title}» dan chiqariladi va qayta qo'shila olmaydi.`, "Bloklash")) act("member_ban", { user: u.id }, "Bloklandi");
      });
    }
    function muteFor(u) {
      const s = K.sheet({ title: "Yozishni cheklash", sub: u.name, icon: "volumeOff", cls: "ak-confirm", body: `<div class="ak-list">${[[1, "1 soatga"], [24, "1 kunga"], [168, "1 haftaga"], [0, "Muddatsiz"]].map(([h, t]) => Sheets.row(`data-h="${h}"`, "clock", t)).join("")}</div>` });
      s.on("click", "[data-h]", (b) => { s.close(); act("member_mute", { user: u.id, hours: Number(b.dataset.h) }, "Yozish cheklandi"); });
    }
    function promote(u) {
      const mine = RIGHTS.filter(([k, , only]) => (!only || only === (info.channel ? "channel" : "group")) && info.rights[k]);
      const start = ["delete_messages", "invite_users", "pin_messages", "ban_users", "post_messages", "edit_messages", "manage_call"];
      const s = K.sheet({ title: u.role === "admin" ? "Admin huquqlari" : "Admin qilish", sub: u.name, icon: "crown", body: info.big ? `<div class="ak-form"><label class="ak-field"><span>Unvon (ixtiyoriy, 16 belgigacha)</span><input data-rank maxlength="16" value="${esc(u.rank)}"></label><div class="px-checks">${mine.map(([k, t]) => check(`data-right="${k}"`, t, "", (u.rights || start).includes(k))).join("")}</div></div>` : '<p class="ak-text">Oddiy guruhda admin barcha asosiy huquqlarni oladi.</p>', foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-save>Saqlash</button>' });
      s.on("click", "[data-save]", async (b) => {
        const rights = Object.fromEntries([...s.root.querySelectorAll("[data-right]")].map((x) => [x.dataset.right, x.checked]));
        if (info.big && !Object.values(rights).some(Boolean)) return toast("Kamida bitta huquqni belgilang.", "warn");
        b.disabled = true;
        const r = await act("member_promote", { user: u.id, rights, rank: s.$("[data-rank]")?.value.trim() || "" }, "Admin huquqlari saqlandi");
        b.disabled = false; if (r) s.close();
        return undefined;
      });
    }
    async function addMembers() {
      const people = await Sheets.pickPeople(info.channel ? "Obunachi qo'shish" : "A'zo qo'shish", "Davom etish");
      if (!people?.length || !await K.confirm({ title: `${people.length} kishi qo'shilsinmi?`, text: `«${info.title}» ga: ${people.map((p) => p.name).join(", ").slice(0, 400)}. Ularga bildirishnoma boradi.`, ok: "Qo'shish", icon: "users" })) return;
      const r = await act("members_add", { users: people.map((p) => p.id) }, "");
      if (r) toast(r.missing?.length || r.missing > 0 ? "Ba'zilar maxfiylik sozlamasi sababli qo'shilmadi. Ularga taklif havolasini yuboring." : "A'zolar qo'shildi", r.missing?.length || r.missing > 0 ? "warn" : "success");
    }

    // ---------- Sozlamalar ----------
    function settings() {
      const only = info.channel ? "channel" : "group", edit = info.rights.change_info, ban = info.rights.ban_users && !info.channel;
      pane().innerHTML = `${edit ? `<div class="ak-form"><label class="ak-field"><span>Nomi</span><input data-title maxlength="128" value="${esc(info.title)}"></label><label class="ak-field"><span>Tavsif</span><textarea data-about rows="3" maxlength="255">${esc(info.about)}</textarea></label><div class="ak-row"><small>Rasm va ochiq manzil Telegram ilovasida o'zgartiriladi.</small><button type="button" class="tg-btn primary" data-save-info>Saqlash</button></div></div>` : ""}
        ${ban ? `<h5>A'zolarga ruxsat</h5><div class="px-checks">${CAN.filter(([k]) => k !== "topics" || info.toggles.forum).map(([k, t]) => check(`data-can="${k}"`, t, "", info.can[k])).join("")}</div><div class="ak-row"><small>Adminlarga ta'sir qilmaydi.</small><button type="button" class="tg-btn primary" data-save-can>Ruxsatlarni saqlash</button></div>` : ""}
        ${ban && info.big ? `<h5>Sekin rejim</h5><label class="ak-field"><span>A'zo ikki xabar orasida kutadi</span><select data-slow>${SLOW.map(([s, t]) => `<option value="${s}"${s === info.slowmode ? " selected" : ""}>${t}</option>`).join("")}</select></label>` : ""}
        ${edit && info.big ? `<h5>Qo'shimcha</h5><div class="ak-form">${TOGGLES.filter(([, , , o]) => !o || o === only).map(([k, t, s]) => check(`data-toggle="${k}"`, t, s, info.toggles[k])).join("")}</div>` : ""}
        ${info.creator ? `<h5>Xavfli amal</h5><button type="button" class="ap-link bad" data-destroy>${ico("trash")}<span><b>${info.channel ? "Kanalni" : "Guruhni"} butunlay o'chirish</b><small>Hamma uchun, qaytarib bo'lmaydi</small></span></button>` : ""}`;
    }
    async function destroy() {
      const typed = await P.ask({ title: `${info.channel ? "Kanal" : "Guruh"} butunlay o'chiriladi`, sub: "Barcha xabar va a'zolar hamma uchun yo'qoladi", label: `Tasdiqlash uchun nomini yozing: ${info.title}`, icon: "alert", ok: "O'chirish", max: 128 });
      if (typed === null) return;
      if (typed !== info.title.trim()) { toast("Nomi mos kelmadi, hech narsa o'chirilmadi.", "warn"); return; }
      if (await Sheets.write("delete_chat", peer, { title: info.title }, "O'chirildi", true)) box.close();
    }

    // ---------- Havolalar, so'rovlar, amallar ----------
    async function invites() {
      const mine = turn; pane().innerHTML = K.loading();
      const r = await K.tool("invites", peer); if (!alive(mine)) return;
      pane().innerHTML = !r?.ok ? K.empty("alert", r?.error || "Yuklanmadi", true) : r.items.length ? `<div class="ak-list">${r.items.map((x) => `<div class="ap-item"><button type="button" class="ap-link" data-copy="${esc(x.link)}">${ico("link")}<span><b>${esc(x.title || (x.main ? "Asosiy havola" : x.link.replace(/^https?:\/\//, "")))}</b><small>${esc([`${num(x.uses)}${x.limit ? `/${num(x.limit)}` : ""} marta ishlatilgan`, x.expires ? `${day(x.expires)} gacha` : "muddatsiz", x.request ? "so'rov bilan" : ""].filter(Boolean).join(" · "))}</small></span>${ico("copy", "sm")}</button><button type="button" class="tg-icon-btn" data-revoke="${esc(x.link)}" title="Bekor qilish" aria-label="Bekor qilish">${ico("trash")}</button></div>`).join("")}</div>` : K.empty("link", "Taklif havolasi yo'q.");
      box.foot.hidden = false; box.foot.innerHTML = '<button type="button" class="tg-btn primary" data-invite>Yangi havola</button>';
    }
    function newInvite() {
      const s = K.sheet({ title: "Yangi taklif havolasi", sub: info.title, icon: "link", cls: "ak-confirm", body: `<div class="ak-form"><label class="ak-field"><span>Nomi (ixtiyoriy)</span><input data-title maxlength="32"></label><label class="ak-field"><span>Amal qilish muddati</span><select data-hours><option value="0">Muddatsiz</option><option value="1">1 soat</option><option value="24">1 kun</option><option value="168">1 hafta</option><option value="720">30 kun</option></select></label><label class="ak-field"><span>Necha kishi qo'shila oladi (0: cheksiz)</span><input data-uses type="number" min="0" max="99999" value="0"></label>${check("data-req", "Admin tasdig'i bilan", "Yoqilsa odam soni cheklanmaydi")}</div>`, foot: '<button type="button" class="tg-btn primary" data-save>Yaratish</button>' });
      s.on("click", "[data-save]", async (b) => {
        b.disabled = true;
        const r = await Sheets.write("invite_create", peer, { title: s.$("[data-title]").value.trim(), hours: Number(s.$("[data-hours]").value), uses: Number(s.$("[data-uses]").value) || 0, on: s.$("[data-req]").checked }, "");
        b.disabled = false; if (!r) return;
        s.close(); window.AccountChat?.copyText?.(r.invite.link, "Havola yaratildi va nusxalandi"); if (box.open && tab === "invites") show();
      });
    }
    async function requests() {
      const mine = turn; pane().innerHTML = K.loading();
      const r = await K.tool("join_requests", peer); if (!alive(mine)) return;
      pane().innerHTML = !r?.ok ? K.empty("alert", r?.error || "Yuklanmadi", true) : r.items.length ? `<div class="ak-list">${r.items.map((u) => `<div class="ap-row">${K.avatar(u.id, u.name, { photo: true })}<span class="ak-grow"><b>${esc(u.name)}</b><small>${esc([u.username ? `@${u.username}` : "", u.about || "", u.date ? day(u.date) : ""].filter(Boolean).join(" · "))}</small></span><button type="button" class="tg-btn primary" data-answer="1" data-id="${esc(u.id)}">Qabul</button><button type="button" class="tg-btn" data-answer="0" data-id="${esc(u.id)}">Rad</button></div>`).join("")}</div>` : K.empty("users", "Kutayotgan so'rov yo'q.");
    }
    async function log() {
      const mine = turn; pane().innerHTML = K.loading();
      const r = await K.tool("admin_log", peer, {}); if (!alive(mine)) return;
      pane().innerHTML = !r?.ok ? K.empty("alert", r?.error || "Yuklanmadi", true) : r.items.length ? `<div class="ak-list">${r.items.map((x) => `<div class="ap-msg"><header><b>${esc(x.who)}</b><time>${esc(day(x.date))}</time></header><p>${esc(x.text)}</p>${x.detail ? `<small>${esc(x.detail)}</small>` : ""}</div>`).join("")}</div>` : K.empty("activity", "Oxirgi 48 soatda amal yo'q.");
    }

    box.on("click", "[data-tab]", (b) => { tab = b.dataset.tab; box.root.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b)); show(); })
      .on("click", "[data-retry]", () => (info ? show() : start()))
      .on("click", "[data-kind]", (b) => { kind = b.dataset.kind; box.root.querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("on", x === b)); loadMembers(); })
      .on("input", "[data-q]", () => { clearTimeout(timer); timer = setTimeout(loadMembers, 350); })
      .on("click", "[data-user]", (b) => { const u = rows.find((x) => x.id === b.dataset.user); if (u) memberCard(u); })
      .on("click", "[data-add]", addMembers).on("click", "[data-invite]", newInvite).on("click", "[data-destroy]", destroy)
      .on("click", "[data-copy]", (b) => window.AccountChat?.copyText?.(b.dataset.copy, "Havola nusxalandi"))
      .on("click", "[data-revoke]", async (b) => { if (await K.confirm({ title: "Havola bekor qilinsinmi?", text: `${b.dataset.revoke} orqali endi hech kim qo'shila olmaydi. Avval qo'shilganlar qoladi.`, ok: "Bekor qilish", danger: true })) act("invite_revoke", { link: b.dataset.revoke }, "Havola bekor qilindi"); })
      .on("click", "[data-answer]", async (b) => { b.disabled = true; const yes = b.dataset.answer === "1"; if (!await act("request_answer", { user: b.dataset.id, on: yes }, yes ? "Qabul qilindi" : "Rad etildi")) b.disabled = false; })
      .on("click", "[data-save-info]", () => { const title = box.$("[data-title]").value.trim(), about = box.$("[data-about]").value.trim(); if (!title) return toast("Nomini yozing.", "warn"); if (title === info.title && about === info.about) return toast("O'zgarish yo'q.", "info"); return act("edit_chat", { title, about, aboutChanged: about !== info.about }, "Saqlandi"); })
      .on("click", "[data-save-can]", () => act("chat_rights", { can: Object.fromEntries([...box.root.querySelectorAll("[data-can]")].map((x) => [x.dataset.can, x.checked])) }, "Ruxsatlar saqlandi"))
      .on("change", "[data-slow]", (s) => act("slowmode", { seconds: Number(s.value) }, "Sekin rejim saqlandi"))
      .on("change", "[data-toggle]", async (t) => { const label = TOGGLES.find(([k]) => k === t.dataset.toggle)[1]; if (!await K.confirm({ title: `${label}: ${t.checked ? "yoqilsinmi" : "o'chirilsinmi"}?`, text: `«${info.title}» dagi barcha a'zolarga ta'sir qiladi.`, ok: t.checked ? "Yoqish" : "O'chirish" }) || !await act("group_toggle", { key: t.dataset.toggle, on: t.checked }, "Saqlandi")) t.checked = !t.checked; });
    start();
    return box;
  }
  return { open };
})();

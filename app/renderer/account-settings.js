/* Telegram sozlamalari (profil, maxfiylik, qurilmalar, bildirishnoma, xotira, ko'rinish, bloklanganlar) va umumiy qidiruv.
   O'qish: account_settings.py / account_viewer.py. Har bir o'zgarish faqat foydalanuvchi bosganida yuboriladi. */
window.AccountSettings = (() => {
  const K = window.AccountKit;
  const { esc, ico } = K;
  const toast = (text, kind) => window.toast?.(text, kind);
  const media = () => window.AccountMedia;

  const SECTIONS = [["profile", "user", "Profil"], ["privacy", "lock", "Maxfiylik"], ["devices", "devices", "Qurilmalar"], ["notify", "bell", "Bildirishnomalar"], ["data", "folder", "Yuklash va xotira"], ["look", "palette", "Chat ko'rinishi"], ["blocked", "block", "Bloklanganlar"]];
  const PRIVACY = [
    ["last_seen", "Oxirgi faollik", "Qachon onlayn bo'lganingizni kim ko'radi"], ["photo", "Profil rasmi", "Rasmingizni kim ko'radi"],
    ["phone", "Telefon raqami", "Raqamingizni kim ko'radi"], ["phone_find", "Raqam orqali topish", "Raqamingizni bilgan kim sizni topa oladi"],
    ["about", "Tarjimayi hol", "«Haqida» matnini kim ko'radi"], ["birthday", "Tug'ilgan kun", "Tug'ilgan kuningizni kim ko'radi"],
    ["forwards", "Ulashilgan xabarlar", "Ulashilganda profilingizga havola kimga ko'rinadi"], ["calls", "Qo'ng'iroqlar", "Sizga kim qo'ng'iroq qila oladi"],
    ["calls_p2p", "To'g'ridan-to'g'ri ulanish", "Qo'ng'iroqda IP manzilingiz suhbatdoshga ko'rinadigan aloqa"], ["invites", "Guruh va kanallar", "Sizni guruhga kim qo'sha oladi"],
    ["voice", "Ovozli xabarlar", "Ovozli va dumaloq video kim yubora oladi (Premium)"]];
  const WHO = [["everybody", "Hamma"], ["contacts", "Kontaktlar"], ["nobody", "Hech kim"]];
  const NOTIFY = [["users", "user", "Shaxsiy chatlar"], ["groups", "users", "Guruhlar"], ["channels", "send", "Kanallar"]];
  const DAYS = (n) => ({ 7: "1 hafta", 30: "1 oy", 90: "3 oy", 180: "6 oy", 365: "1 yil", 548: "1,5 yil", 730: "2 yil" }[n] || `${n} kun`);
  const TTL = [[0, "O'chirilmaydi"], [86400, "1 kundan keyin"], [604800, "1 haftadan keyin"], [2678400, "1 oydan keyin"]];
  const MONTHS = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
  const options = (rows, now) => rows.map(([v, label]) => `<option value="${esc(v)}"${String(v) === String(now) ? " selected" : ""}>${esc(label)}</option>`).join("");
  const days = (list, now) => options([...new Set([...list, Number(now) || list[0]])].sort((a, b) => a - b).map((n) => [n, DAYS(n)]), now);
  const toggle = (attr, on, title, sub = "") => `<label class="ts-row"><span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><input type="checkbox" class="ts-toggle" ${attr}${on ? " checked" : ""}></label>`;
  const choice = (attr, rows, title, sub = "") => `<label class="ts-row"><span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><select ${attr}>${rows}</select></label>`;

  // ---------- Chat ko'rinishi (faqat shu kompyuterda) ----------
  const LOOK = "account.look", BASE = { size: 14, tone: "blue", wall: "dots", round: 16, motion: true };
  const TONES = [["blue", "Ko'k"], ["violet", "Binafsha"], ["green", "Yashil"], ["rose", "Pushti"], ["graphite", "Grafit"]];
  const WALLS = [["dots", "Naqsh"], ["plain", "Tekis"], ["sky", "Osmon"], ["dusk", "Shom"], ["mint", "Yalpiz"]];
  const fill = (value, min) => `${((value - min) / (20 - min)) * 100}%`; // surgich rangi shu joygacha
  function look() {
    try { return { ...BASE, ...JSON.parse(localStorage.getItem(LOOK) || "{}") }; } catch { return { ...BASE }; }
  }
  function applyLook(value = look()) {
    const root = document.documentElement;
    if (!root?.style?.setProperty || !root.setAttribute) return;
    const n = (v, min, max, back) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Number(v))) : back);
    root.style.setProperty("--tg-font", `${n(value.size, 12, 20, 14)}px`);
    root.style.setProperty("--tg-round", `${n(value.round, 6, 20, 16)}px`);
    root.setAttribute("data-tg-tone", TONES.some(([k]) => k === value.tone) ? value.tone : "blue");
    root.setAttribute("data-tg-wall", WALLS.some(([k]) => k === value.wall) ? value.wall : "dots");
    root.setAttribute("data-tg-motion", value.motion === false ? "off" : "on");
  }
  function saveLook(patch) {
    const next = { ...look(), ...patch };
    try { localStorage.setItem(LOOK, JSON.stringify(next)); } catch { toast("Saqlanmadi: xotira to'lgan", "error"); }
    applyLook(next);
  }

  /** Rasm tanlash: o'rtasidan kvadrat qirqib, 800 px JPEG qaytaradi. Bekor qilinsa null. */
  function pickPhoto() {
    return new Promise((resolve) => {
      const input = document.createElement("input"); input.type = "file"; input.accept = "image/png,image/jpeg,image/webp";
      input.addEventListener("cancel", () => resolve(null));
      input.addEventListener("change", () => {
        const file = input.files?.[0]; if (!file) return resolve(null);
        const url = URL.createObjectURL(file), img = new Image();
        const fail = (text) => { URL.revokeObjectURL(url); toast(text, "error"); resolve(null); };
        img.onerror = () => fail("Rasm ochilmadi");
        img.onload = () => {
          const side = Math.min(img.naturalWidth, img.naturalHeight), size = Math.min(800, side);
          if (side < 160) return fail("Rasm juda kichik: tomoni kamida 160 px bo'lsin");
          const c = document.createElement("canvas"); c.width = c.height = size;
          const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, size, size); g.imageSmoothingQuality = "high";
          g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
          URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.92));
        };
        img.src = url;
      });
      input.click();
    });
  }

  // ---------- Oyna ----------
  function open(section = "profile") {
    const account = window.AccountChat?.accountId?.() || "primary";
    const S = { now: "", data: null, privacy: null, turn: 0, check: 0, free: true };
    const box = K.sheet({
      title: "Telegram sozlamalari", icon: "settings", cls: "ts-sheet", onClose: () => clearTimeout(S.check),
      body: `<nav class="ts-nav" aria-label="Sozlama bo'limlari"><div class="ts-me" data-me></div>${SECTIONS.map(([id, icon, label]) => `<button type="button" data-section="${id}"><i class="${id}">${ico(icon)}</i><span>${esc(label)}</span></button>`).join("")}</nav><section class="ts-pane" data-pane tabindex="-1"></section>`,
    });
    const pane = box.$("[data-pane]");
    // Oyna ochiq turganda boshqa hisobga o'tilsa ham amal ochilgan hisobga boradi
    const call = (tool, args = {}, write = false, peer = "") => K.request("/api/account", { accountId: account, action: "tools", tool, peer, args, ...(write ? { confirm: true } : {}) });
    async function write(node, tool, args, done, peer = "") {
      if (node) node.disabled = true;
      const r = await call(tool, args, true, peer);
      if (node?.isConnected) node.disabled = false;
      toast(r?.ok ? done : r?.error || "Telegram o'zgarishni qabul qilmadi", r?.ok ? "success" : "error");
      return r?.ok ? r : null;
    }
    const need = async (turn) => {
      if (S.data) return true;
      const r = await call("settings_get");
      if (turn !== S.turn || !box.open) return false;
      if (!r?.ok) { pane.innerHTML = K.empty("alert", r?.error || "Sozlamalar yuklanmadi", true); return false; }
      S.data = r; paintMe();
      return true;
    };
    function paintMe() {
      const p = S.data?.profile; if (!p) return;
      const name = [p.first, p.last].filter(Boolean).join(" ");
      box.$("[data-me]").innerHTML = `${K.avatar(p.id, name, { photo: true })}<span><b>${esc(name)}</b><small>${esc(p.username ? `@${p.username}` : p.phone)}</small></span>`;
    }
    const head = (title, sub) => `<header class="ts-title"><h4>${esc(title)}</h4>${sub ? `<p>${esc(sub)}</p>` : ""}</header>`;

    const paint = {
      profile() {
        const p = S.data.profile, b = p.birthday || {};
        pane.innerHTML = `${head("Profil", "Bu ma'lumot Telegramda boshqalarga ham ko'rinadi.")}
          <div class="ts-hero">${K.avatar(p.id, `${p.first} ${p.last}`, { photo: true })}<div><b>${esc([p.first, p.last].filter(Boolean).join(" "))}${p.premium ? ico("spark", "sm") : ""}</b><small>${esc(p.phone)}</small></div>
            <div class="ts-photo"><button type="button" class="tg-btn" data-photo>${ico("image", "sm")} ${p.photo ? "Rasmni almashtirish" : "Rasm qo'yish"}</button>${p.photo ? `<button type="button" class="tg-btn danger" data-photo-off aria-label="Rasmni olib tashlash" title="Rasmni olib tashlash">${ico("trash", "sm")}</button>` : ""}</div></div>
          <form class="ts-form" data-profile><div class="ts-two"><label class="ak-field"><span>Ism</span><input name="first" maxlength="64" required value="${esc(p.first)}"></label><label class="ak-field"><span>Familiya</span><input name="last" maxlength="64" value="${esc(p.last)}"></label></div>
            <label class="ak-field"><span>Haqida <em data-left>${p.about_max - p.about.length}</em></span><textarea name="about" rows="2" maxlength="${p.about_max}">${esc(p.about)}</textarea></label>
            <div class="ak-field"><span>Tug'ilgan kun</span><div class="ts-born"><select name="day" aria-label="Kun"><option value="0">Kun</option>${options(Array.from({ length: 31 }, (_, i) => [i + 1, i + 1]), b.d)}</select><select name="month" aria-label="Oy"><option value="0">Oy</option>${options(MONTHS.map((m, i) => [i + 1, m]), b.m)}</select><input name="year" inputmode="numeric" maxlength="4" placeholder="Yil (ixtiyoriy)" aria-label="Yil" value="${esc(b.y || "")}"></div></div>
            <button type="submit" class="tg-btn primary">Saqlash</button></form>
          <form class="ts-form ts-card" data-username><label class="ak-field"><span>Username</span><div class="ts-at"><i>@</i><input name="username" maxlength="32" autocomplete="off" spellcheck="false" value="${esc(p.username)}"></div></label><div class="ts-line"><small data-state>Lotin harfi, raqam va _; kamida 5 ta belgi.</small><button type="submit" class="tg-btn" disabled>O'zgartirish</button></div></form>`;
      },
      async privacy(turn) {
        if (!S.privacy) { const r = await call("privacy_get"); if (turn !== S.turn || !box.open) return; if (!r?.ok) { pane.innerHTML = K.empty("alert", r?.error || "Maxfiylik sozlamalari yuklanmadi", true); return; } S.privacy = r.rules; }
        const d = S.data;
        pane.innerHTML = `${head("Maxfiylik", "O'zgarish shu zahoti Telegramga yoziladi. Istisno qilingan odamlar saqlanib qoladi.")}
          <div class="ts-card">${PRIVACY.filter(([k]) => S.privacy[k]).map(([k, title, sub]) => { const r = S.privacy[k], more = [r.allow ? `+${r.allow}` : "", r.deny ? `−${r.deny}` : ""].filter(Boolean).join(" ");
    return `<div class="ts-exc">${choice(`data-privacy="${k}"`, options(k === "phone_find" ? WHO.slice(0, 2) : WHO, r.value), title, sub)}${k === "phone_find" ? "" : `<button type="button" class="rx-exc" data-except="${k}">${more ? `Istisnolar: ${more}` : "Istisno qo'shish"}</button>`}</div>`; }).join("")}</div>
          <h5>Xavfsizlik</h5><div class="ts-card">
            <div class="ts-row"><span><b>Ikki bosqichli parol</b><small>${!d.password ? "Holatini bilib bo'lmadi" : d.password.on ? `Yoqilgan${d.password.recovery ? ", tiklash emaili bor" : ", tiklash emaili yo'q"}` : "O'chiq. Uni telefondagi Telegram sozlamalaridan yoqing."}</small></span><em class="ts-tag ${d.password?.on ? "good" : "warn"}">${d.password?.on ? "Yoqilgan" : d.password ? "O'chiq" : "Noma'lum"}</em></div>
            ${choice("data-default-ttl", options(TTL.some(([v]) => v === d.default_ttl) ? TTL : [...TTL, [d.default_ttl, `${Math.round(d.default_ttl / 86400)} kundan keyin`]], d.default_ttl), "Yangi chatlarda avto-o'chirish", "Faqat keyin ochiladigan chatlarga ta'sir qiladi")}
            ${choice("data-account-ttl", days([30, 90, 180, 365, 548, 730], d.account_days), "Hisobni o'chirish muddati", "Shu vaqt kirilmasa, Telegram hisobni o'chiradi")}</div>`;
      },
      async devices(turn) {
        const r = await call("sessions"); if (turn !== S.turn || !box.open) return;
        if (!r?.ok) { pane.innerHTML = K.empty("alert", r?.error || "Qurilmalar yuklanmadi", true); return; }
        S.sessions = r.items;
        const row = (x) => `<div class="ts-row ts-dev"><i>${ico(/android|ios|iphone|ipad/i.test(`${x.platform} ${x.device}`) ? "phone" : "devices")}</i><span><b>${esc(x.device || x.app)}</b><small>${esc([x.app, x.platform].filter(Boolean).join(" · "))}</small><small>${esc([x.place, x.current ? "hozir faol" : K.when(x.active)].filter(Boolean).join(" · "))}${x.official ? "" : " · norasmiy ilova"}${x.waiting ? " · parol kutilmoqda" : ""}</small></span>${x.current ? '<em class="ts-tag good">Shu dastur</em>' : `<button type="button" class="tg-btn danger" data-end="${esc(x.id)}">Chiqarish</button>`}</div>`;
        const other = r.items.filter((x) => !x.current);
        pane.innerHTML = `${head("Qurilmalar", "Hisobingiz ochiq turgan barcha joylar. Notanishini darhol chiqaring.")}<div class="ts-card">${r.items.filter((x) => x.current).map(row).join("")}</div>
          <h5>Boshqa seanslar (${other.length})</h5>${other.length ? `<div class="ts-card">${other.map(row).join("")}</div>` : '<p class="ak-note">Boshqa qurilmada ochilmagan.</p>'}
          <div class="ts-card">${choice("data-sessions-ttl", days([7, 30, 90, 180, 365], r.days), "Ishlatilmagan seansni yopish", "Shu muddat kirilmagan qurilma o'zi chiqariladi")}</div>`;
      },
      notify() {
        const n = S.data.notify || {};
        pane.innerHTML = `${head("Bildirishnomalar", "Telegram hisobingizning umumiy sozlamasi: telefoningizga ham ta'sir qiladi.")}${NOTIFY.filter(([k]) => n[k]).map(([k, icon, title]) => `<div class="ts-card"><div class="ts-cap">${ico(icon, "sm")}<b>${esc(title)}</b></div>${toggle(`data-notify="${k}" data-field="on"`, n[k].on, "Bildirishnoma", "Alohida sozlangan chatlar o'zgarmaydi")}${toggle(`data-notify="${k}" data-field="preview"`, n[k].preview, "Xabar matnini ko'rsatish")}</div>`).join("") || K.empty("bell", "Telegram bu sozlamani bermadi.", true)}`;
      },
      async data(turn) {
        const a = media()?.auto?.() || {}, r = await call("cache_info"); if (turn !== S.turn || !box.open) return;
        const k = r?.kinds || {}, rows = [["photo", "Rasmlar"], ["video", "Videolar"], ["audio", "Ovoz va qo'shiqlar"], ["file", "Fayllar"]].map(([id, label]) => [id, label, Number(k[id]) || 0]), all = Number(r?.total) || 0;
        pane.innerHTML = `${head("Yuklash va xotira", "Ochilgan media shu kompyuterda saqlanadi, qayta yuklanmaydi.")}<h5>Avtomatik yuklash</h5><div class="ts-card">
          ${toggle('data-auto="photo"', a.photo, "Rasmlar", "Chat ochilganda tiniq holatda ko'rinadi")}${toggle('data-auto="gif"', a.gif, "GIF va stikerlar", "Chatning o'zida o'ynaydi")}${toggle('data-auto="voice"', a.voice, "Ovozli xabarlar ketma-ketligi", "Bittasi tugagach, keyingisi o'zi boshlanadi")}</div>
          <h5>Saqlangan media</h5>${r?.ok ? `<div class="ts-card ts-cache"><div class="ts-total"><b>${esc(all ? K.size(all) : "Bo'sh")}</b><small>${Number(r.count) || 0} ta fayl · chegara ${esc(r.max ? `${Math.round(r.max / 1073741824)} GB` : "")}</small></div><div class="ts-bar" aria-hidden="true">${rows.map(([id, , n]) => (all && n ? `<i class="${id}" style="width:${Math.max(1, (n / all) * 100).toFixed(1)}%"></i>` : "")).join("")}</div><ul>${rows.map(([id, label, n]) => `<li><i class="${id}"></i><span>${esc(label)}</span><b>${esc(K.size(n) || "0")}</b></li>`).join("")}</ul>${r.choices?.length ? `<div class="ts-limit"><span>Kesh chegarasi<small>Diskda bo'sh: ${esc(K.size(r.free) || "0")}</small></span><div class="ak-seg" role="group" aria-label="Kesh chegarasi">${r.choices.map((n) => { const gb = Math.round(n / 1073741824); return `<button type="button" data-limit="${gb}" class="${n === r.max ? "on" : ""}" aria-pressed="${n === r.max}">${gb} GB</button>`; }).join("")}</div></div>` : ""}<button type="button" class="tg-btn" data-cache${all ? "" : " disabled"}>${ico("trash", "sm")} Xotirani tozalash</button></div>` : K.empty("alert", r?.error || "Xotira hajmi o'qilmadi", true)}`;
      },
      look() {
        const v = look();
        const swatch = (attr, rows, now) => `<div class="ts-swatch" role="group">${rows.map(([id, label]) => `<button type="button" data-${attr}="${id}" class="${attr} ${id}${id === now ? " on" : ""}" aria-pressed="${id === now}" title="${esc(label)}"><i></i><span>${esc(label)}</span></button>`).join("")}</div>`;
        pane.innerHTML = `${head("Chat ko'rinishi", "Faqat shu kompyuterda ko'rinadi, darhol qo'llanadi.")}
          <div class="ts-demo tg-messages" aria-hidden="true"><div class="tg-row in first last"><div class="tg-bubble"><div class="tg-text">Yangi ko'rinish yoqdimi?</div><span class="tg-meta">10:24</span></div></div><div class="tg-row out first last"><div class="tg-bubble"><div class="tg-text">Juda chiroyli bo'libdi!</div><span class="tg-meta">10:25</span></div></div></div>
          <div class="ts-card"><label class="ts-range"><span>Matn o'lchami <b data-size>${v.size}</b></span><input type="range" min="12" max="20" step="1" value="${v.size}" data-look="size" style="--v:${fill(v.size, 12)}"></label><label class="ts-range"><span>Burchaklar <b data-round>${v.round}</b></span><input type="range" min="6" max="20" step="1" value="${v.round}" data-look="round" style="--v:${fill(v.round, 6)}"></label></div>
          <h5>Rang</h5>${swatch("tone", TONES, v.tone)}<h5>Fon</h5>${swatch("wall", WALLS, v.wall)}
          <div class="ts-card">${toggle('data-motion', v.motion !== false, "Animatsiyalar", "Kuchsiz kompyuterda o'chirib qo'yish mumkin")}</div>
          <h5>Xabar yuborish</h5><div class="ts-card">${toggle("data-confirm-send", !!window.AccountOutbox?.confirmOn?.(), "Yuborishdan oldin tasdiq so'rash", "O'chiq bo'lsa Enter bosilgan zahoti ketadi. O'chirish, qadash va birovga ulashish har doim tasdiq so'raydi")}</div>`;
      },
      async blocked(turn) {
        const r = await call("blocked"); if (turn !== S.turn || !box.open) return;
        if (!r?.ok) { pane.innerHTML = K.empty("alert", r?.error || "Ro'yxat yuklanmadi", true); return; }
        pane.innerHTML = `${head("Bloklanganlar", "Ular sizga yoza olmaydi, qo'ng'iroq qila olmaydi va onlayn holatingizni ko'rmaydi.")}${r.items.length ? `<div class="ts-card">${r.items.map((x) => `<div class="ts-row ts-dev">${K.avatar(x.id, x.name, { photo: x.has_photo })}<span><b>${esc(x.name)}</b><small>${esc([x.username ? `@${x.username}` : "", K.when(x.date)].filter(Boolean).join(" · "))}</small></span><button type="button" class="tg-btn" data-unblock="${esc(x.id)}" data-name="${esc(x.name)}">Chiqarish</button></div>`).join("")}</div>${r.count > r.items.length ? `<p class="ak-note">Jami ${r.count} ta, oxirgi ${r.items.length} tasi ko'rsatildi.</p>` : ""}` : K.empty("block", "Hech kim bloklanmagan.")}`;
      },
    };
    async function show(id) {
      S.now = paint[id] ? id : "profile";
      const turn = ++S.turn;
      box.root.querySelectorAll("[data-section]").forEach((b) => { const on = b.dataset.section === S.now; b.classList.toggle("on", on); on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); });
      if (S.now !== "look") { pane.innerHTML = K.loading(); if (!await need(turn)) return; } else need(turn).catch(() => {});
      if (turn !== S.turn) return;
      await paint[S.now](turn);
      if (turn === S.turn) pane.scrollTop = 0;
    }

    box.on("click", "[data-section]", (b) => show(b.dataset.section)).on("click", "[data-retry]", () => show(S.now));
    // Profil
    box.on("input", "[name=about]", (n) => { box.$("[data-left]").textContent = n.maxLength - n.value.length; });
    box.on("submit", "[data-profile]", async (form, event) => {
      event.preventDefault();
      const get = (n) => String(form.elements[n].value || "").trim(), old = S.data.profile, b = old.birthday || {};
      const day = Number(get("day")), month = Number(get("month")), year = Number(get("year")) || 0;
      if (!!day !== !!month) return void toast("Tug'ilgan kun uchun kun va oyni birga tanlang", "warn");
      const birthdayChanged = day !== (b.d || 0) || month !== (b.m || 0) || year !== (b.y || 0);
      const next = { first: get("first"), last: get("last"), about: get("about") };
      if (!next.first) return void toast("Ism bo'sh bo'lmaydi", "warn");
      if (!await write(form.querySelector("[type=submit]"), "profile_save", { ...next, ...(birthdayChanged ? { birthdayChanged, day, month, year } : {}) }, "Profil saqlandi")) return;
      Object.assign(old, next, birthdayChanged ? { birthday: day ? { d: day, m: month, y: year } : null } : {}); paintMe();
      if (S.now === "profile") paint.profile();
    });
    // Profil rasmi: kvadrat qirqilgan nusxa ko'rsatiladi, tasdiqdan keyingina Telegramga ketadi
    box.on("click", "[data-photo]", async (b) => {
      const image = await pickPhoto(); if (!image || !box.open) return;
      const yes = await K.confirm({ title: "Yangi profil rasmi", text: "Shu rasm Telegramda boshqalarga ham ko'rinadi.", ok: "Qo'yish", icon: "image", image });
      if (!yes || !b.isConnected) return;
      b.disabled = true;
      const staged = await window.desktopAPI?.accountStageData?.(image).catch(() => null);
      if (!staged?.file) { b.disabled = false; return void toast(staged?.error || "Rasm tayyorlanmadi", "error"); }
      const r = await write(b, "profile_photo", { file: staged.file }, "Profil rasmi yangilandi");
      window.desktopAPI.accountRelease?.(staged.file);
      if (r) { S.data.profile.photo = true; window.AccountChat?.setAvatar?.(S.data.profile.id, image); paintMe(); if (S.now === "profile") paint.profile(); }
    });
    box.on("click", "[data-photo-off]", async (b) => {
      if (!await K.confirm({ title: "Profil rasmi olib tashlansinmi?", text: "Hozirgi rasm profilingizdan o'chadi.", ok: "Olib tashlash", danger: true })) return;
      if (await write(b, "profile_photo_delete", {}, "Rasm olib tashlandi")) { S.data.profile.photo = false; window.AccountChat?.setAvatar?.(S.data.profile.id, ""); paintMe(); if (S.now === "profile") paint.profile(); }
    });
    box.on("input", "[name=username]", (n) => {
      clearTimeout(S.check); const note = box.$("[data-state]"), ok = n.form.querySelector("[type=submit]"), name = n.value.trim().replace(/^@/, ""), now = S.data.profile.username;
      ok.disabled = true; note.className = "";
      if (name.toLowerCase() === now.toLowerCase()) { note.textContent = "Hozirgi username."; ok.disabled = name === now; return; }
      if (!name) { note.textContent = "Username olib tashlanadi."; ok.disabled = false; return; }
      if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(name)) { note.textContent = "Lotin harfi, raqam va _; kamida 5 ta belgi."; return; }
      note.textContent = "Tekshirilmoqda...";
      S.check = setTimeout(async () => {
        const r = await call("username_check", { username: name });
        if (!n.isConnected || n.value.trim().replace(/^@/, "") !== name) return;
        ok.disabled = !(r?.ok && r.free); note.className = r?.ok && r.free ? "good" : "bad";
        note.textContent = !r?.ok ? r?.error || "Tekshirib bo'lmadi" : r.free ? `@${name} bo'sh` : `@${name} band`;
      }, 450);
    });
    box.on("submit", "[data-username]", async (form, event) => {
      event.preventDefault();
      const name = form.elements.username.value.trim().replace(/^@/, ""), old = S.data.profile.username;
      if (!await K.confirm({ title: name ? `@${name} qo'yilsinmi?` : "Username olib tashlansinmi?", text: old ? `Eski @${old} havolasi ishlamay qoladi va uni boshqa odam olishi mumkin.` : "Odamlar sizni shu nom bilan topa oladi.", ok: "O'zgartirish", danger: !!old })) return;
      if (await write(form.querySelector("[type=submit]"), "username_save", { username: name }, "Username o'zgardi")) { S.data.profile.username = name; paintMe(); if (S.now === "profile") paint.profile(); }
    });
    // Tanlovlar: xato bo'lsa eski qiymat qaytadi
    const pickers = { defaultTtl: ["default_ttl", "default_ttl"], accountTtl: ["account_ttl", "account_days"], sessionsTtl: ["sessions_ttl", "session_days"] };
    /** Istisnolar: kim har doim ko'radi, kim hech qachon. Faqat "Saqlash" bosilganda yoziladi. */
    async function exceptions(key) {
      const title = PRIVACY.find(([k]) => k === key)?.[1] || key, lists = { allow: [], deny: [] };
      const sheet = K.sheet({ title: "Istisnolar", sub: title, icon: "users", cls: "rx-exc-sheet", body: K.loading("Ro'yxat olinmoqda..."), foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-save disabled>Saqlash</button>' });
      const list = (side, label, none) => `<section><h5>${label}<button type="button" class="rx-exc" data-add="${side}">Qo'shish</button></h5>${lists[side].length ? lists[side].map((p) => `<div class="rx-person">${K.avatar(p.id, p.name, { photo: p.has_photo })}<b>${esc(p.name)}</b><button type="button" class="tg-icon-btn" data-drop="${side}" data-id="${esc(p.id)}" aria-label="${esc(p.name)}: istisnodan olish" title="Istisnodan olish">${ico("close", "sm")}</button></div>`).join("") : `<p class="ak-note">${none}</p>`}</section>`;
      const draw = () => { sheet.body.innerHTML = `<div class="rx-people">${list("allow", "Har doim ruxsat", "Hech kim qo'shilmagan.")}${list("deny", "Hech qachon", "Hech kim qo'shilmagan.")}${sheet.chats ? `<p class="ak-note">Telefonda qo'shilgan ${sheet.chats} ta guruh istisnosi o'zgarmaydi.</p>` : ""}</div>`; };
      const load = async () => {
        const r = await call("privacy_people", { key }); if (!sheet.open) return;
        if (!r?.ok) { sheet.body.innerHTML = K.empty("alert", r?.error || "Istisnolar yuklanmadi", true); return; }
        lists.allow = r.allow; lists.deny = r.deny; sheet.chats = r.chats; draw();
      };
      sheet.on("click", "[data-retry]", load)
        .on("click", "[data-add]", async (b) => {
          const side = b.dataset.add, other = side === "allow" ? "deny" : "allow";
          const got = await window.AccountPlusSheets?.pickPeople(side === "allow" ? "Har doim ruxsat" : "Hech qachon", "Qo'shish"); if (!got || !sheet.open) return;
          got.forEach((p) => { lists[other] = lists[other].filter((x) => String(x.id) !== p.id); if (!lists[side].some((x) => String(x.id) === p.id)) lists[side].push({ id: p.id, name: p.name, has_photo: true }); });
          sheet.$("[data-save]").disabled = false; draw();
        })
        .on("click", "[data-drop]", (b) => { lists[b.dataset.drop] = lists[b.dataset.drop].filter((x) => String(x.id) !== b.dataset.id); sheet.$("[data-save]").disabled = false; draw(); })
        .on("click", "[data-save]", async (b) => {
          const r = await write(b, "privacy_people_set", { key, allow: lists.allow.map((x) => String(x.id)), deny: lists.deny.map((x) => String(x.id)) }, "Istisnolar saqlandi");
          if (!r) return;
          sheet.close(); S.privacy[key] = r.rule; if (box.open && S.now === "privacy") paint.privacy(S.turn);
        });
      return load();
    }
    box.on("click", "[data-except]", (b) => exceptions(b.dataset.except));
    box.on("change", "[data-privacy]", async (n) => {
      const key = n.dataset.privacy, r = await write(n, "privacy_set", { key, value: n.value }, "Maxfiylik saqlandi");
      if (r) S.privacy[key] = r.rule || { ...S.privacy[key], value: n.value };
      if (n.isConnected) n.value = S.privacy[key].value;
    });
    Object.entries(pickers).forEach(([attr, [tool, field]]) => box.on("change", `[data-${attr.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}]`, async (n) => {
      const value = Number(n.value);
      if (await write(n, tool, { value }, "Saqlandi")) S.data[field] = value; else if (n.isConnected && S.data[field] !== undefined) n.value = String(S.data[field]);
    }));
    box.on("change", "[data-notify]", async (n) => {
      const { notify: key, field } = n.dataset, on = n.checked;
      if (await write(n, "notify_set", { key, [field]: on }, "Saqlandi")) S.data.notify[key][field] = on; else n.checked = !on;
    });
    box.on("click", "[data-end]", async (b) => {
      const x = S.sessions.find((s) => s.id === b.dataset.end); if (!x) return;
      if (!await K.confirm({ title: "Qurilma chiqarilsinmi?", text: `${x.device || x.app} qurilmasida hisob yopiladi. Qayta kirish uchun kod kerak bo'ladi.`, ok: "Chiqarish", danger: true })) return;
      if (await write(b, "session_end", { session: x.id }, "Qurilma chiqarildi") && S.now === "devices") show("devices");
    });
    box.on("click", "[data-unblock]", async (b) => {
      if (!await K.confirm({ title: "Blokdan chiqarilsinmi?", text: `${b.dataset.name} sizga yana yozishi va qo'ng'iroq qilishi mumkin bo'ladi.`, ok: "Blokdan chiqarish" })) return;
      if (await write(b, "unblock", {}, "Blokdan chiqarildi", b.dataset.unblock) && S.now === "blocked") show("blocked");
    });
    // Yuklash va xotira
    box.on("change", "[data-auto]", (n) => { media()?.saveAuto?.({ [n.dataset.auto]: n.checked }); });
    box.on("click", "[data-limit]", async (b) => { const r = await write(b, "cache_limit", { value: Number(b.dataset.limit) }, `Kesh chegarasi: ${b.dataset.limit} GB`); if (r && S.now === "data") show("data"); });
    box.on("click", "[data-cache]", async (b) => {
      if (!await K.confirm({ title: "Saqlangan media tozalansinmi?", text: "Faqat shu kompyuterdagi nusxalar o'chadi. Telegramdagi xabarlar joyida qoladi va kerak bo'lsa qayta yuklanadi.", ok: "Tozalash", danger: true })) return;
      const r = await write(b, "cache_clear", {}, "Xotira tozalandi");
      if (r) { media()?.forget?.(); if (S.now === "data") show("data"); }
    });
    // Ko'rinish
    box.on("input", "[data-look]", (n) => { saveLook({ [n.dataset.look]: Number(n.value) }); box.$(`[data-${n.dataset.look}]`).textContent = n.value; n.style.setProperty("--v", fill(n.value, n.min)); });
    const swatches = (key) => (b) => { saveLook({ [key]: b.dataset[key] }); b.parentElement.querySelectorAll("button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }); };
    box.on("click", "[data-tone]", swatches("tone")).on("click", "[data-wall]", swatches("wall")).on("change", "[data-motion]", (n) => saveLook({ motion: n.checked }));
    box.on("change", "[data-confirm-send]", (n) => { window.AccountOutbox?.setConfirm?.(n.checked); toast(n.checked ? "Endi har bir xabar tasdiq so'raydi" : "Endi xabar Enter bosilgan zahoti ketadi", "success"); });
    show(section);
    return box;
  }

  // ---------- Umumiy qidiruv ----------
  const TABS = [["chats", "Chatlar"], ["all", "Xabarlar"], ["media", "Media"], ["file", "Fayllar"], ["link", "Havolalar"], ["music", "Musiqa"], ["voice", "Ovozli"]];
  const kindName = (kind) => { const k = String(kind || "xabar"); return k[0].toUpperCase() + k.slice(1); };
  function search() {
    let tab = "chats", timer = 0, turn = 0, rows = [];
    const box = K.sheet({ title: "Qidiruv", sub: "Barcha chatlar, xabarlar va media", icon: "search", cls: "ak-wide ts-search", onClose: () => clearTimeout(timer),
      body: `<label class="ak-search">${ico("search")}<input type="search" maxlength="100" placeholder="Ism, @username yoki xabar matni" autocomplete="off" data-autofocus></label><div class="ak-tabs" role="tablist">${TABS.map(([id, label]) => `<button type="button" role="tab" data-tab="${id}" class="${id === tab ? "on" : ""}" aria-selected="${id === tab}">${esc(label)}</button>`).join("")}</div><div class="ak-list" data-list></div>`,
      foot: `<small class="ak-grow">Enter bosilsa birinchi natija ochiladi</small><button type="button" class="tg-btn" data-more>${ico("settings", "sm")} Batafsil filtr</button>` });
    const list = box.$("[data-list]"), field = box.$("input"), q = () => field.value.trim();
    const mark = (text) => { const s = String(text), at = q() ? s.toLowerCase().indexOf(q().toLowerCase()) : -1; if (at < 0) return esc(s.slice(0, 160)); const from = Math.max(0, at - 40); return `${from ? "…" : ""}${esc(s.slice(from, at))}<mark>${esc(s.slice(at, at + q().length))}</mark>${esc(s.slice(at + q().length, at + 140))}`; };
    const paint = () => {
      list.innerHTML = rows.map((x, i) => `${x.title ? `<h5>${esc(x.title)}</h5>` : ""}<button type="button" class="ap-hit" data-hit="${i}">${K.avatar(x.peer, x.name, { photo: x.photo })}<span><b>${esc(x.name)}</b><small>${x.html}</small></span>${x.date ? `<time>${esc(K.when(x.date))}</time>` : ""}</button>`).join("");
    };
    const chatRows = (items, title) => items.map((d, i) => ({ peer: String(d.id), name: d.name || d.username || String(d.id), photo: d.has_photo, html: esc(d.username ? `@${d.username}` : d.is_bot ? "Bot" : d.is_user ? "Shaxsiy chat" : d.is_group || d.type === "group" ? "Guruh" : d.type === "user" ? "Foydalanuvchi" : "Kanal"), title: i ? "" : title }));
    async function run() {
      const mine = ++turn, text = q();
      if (tab === "chats") {
        const own = (window.AccountChat?.state?.dialogs || []).filter((d) => !text || `${d.name} @${d.username || ""}`.toLowerCase().includes(text.toLowerCase())).slice(0, text ? 30 : 15);
        rows = chatRows(own, text ? "Sizning chatlaringiz" : "So'nggi chatlar"); paint();
        if (text.replace("@", "").length >= 3) {
          const r = await K.tool("find_public", "", { query: text });
          if (mine !== turn || !box.open) return;
          const seen = new Set(rows.map((x) => x.peer)); rows = [...rows, ...chatRows((r?.items || []).filter((x) => !seen.has(String(x.id))), "Telegramdan topilgan")]; paint();
        }
        if (!rows.length) list.innerHTML = K.empty("search", "Chat topilmadi. Xabarlar bo'limidan ham qidirib ko'ring.");
        return;
      }
      if (tab === "all" && text.length < 2) { rows = []; list.innerHTML = K.empty("search", "Kamida 2 ta belgi yozing."); return; }
      list.innerHTML = K.loading("Qidirilmoqda...");
      const r = await K.tool("search_all", "", { kind: tab, query: text, limit: 40 });
      if (mine !== turn || !box.open) return;
      if (!r?.ok) { rows = []; list.innerHTML = K.empty("alert", r?.error || "Qidirib bo'lmadi", true); return; }
      rows = r.items.map((m) => ({ peer: String(m.peer), msg: m.msg_id, name: m.chat?.name || "Suhbat", photo: m.chat?.has_photo, date: m.date, html: `${m.out ? "Siz: " : m.from && m.from !== m.chat?.name ? `${esc(m.from)}: ` : ""}${m.text ? mark(m.text) : esc(kindName(m.kind))}` }));
      if (rows.length) paint(); else list.innerHTML = K.empty("search", "Hech narsa topilmadi.");
    }
    const go = (i) => { const x = rows[i]; if (!x) return; box.close(); if (x.msg) window.AccountPlus?.openAround?.(x.peer, x.name, x.msg); else window.AccountChat?.openDialog?.(x.peer, x.name); };
    box.on("input", "input", () => { clearTimeout(timer); timer = setTimeout(run, tab === "chats" ? 220 : 400); })
      .on("keydown", "input", (_n, e) => { if (e.key === "Enter") { e.preventDefault(); go(0); } })
      .on("click", "[data-tab]", (b) => { tab = b.dataset.tab; box.root.querySelectorAll("[data-tab]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", String(x === b)); }); clearTimeout(timer); run(); })
      .on("click", "[data-hit]", (b) => go(Number(b.dataset.hit))).on("click", "[data-retry]", run)
      .on("click", "[data-more]", () => { box.close(); window.AccountProfile?.globalSearch?.(); });
    run();
  }

  applyLook();
  document.getElementById("btnAccountSettings")?.addEventListener("click", () => open());
  return { open, search, look, applyLook };
})();

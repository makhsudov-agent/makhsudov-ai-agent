/* Fayl yuborish: tanlash, sudrab tashlash, buferdan qo'yish, ko'rib chiqish oynasi va yuborish jarayoni.
   Oynadagi «Yuborish» tugmasi tasdiq hisoblanadi; usiz hech narsa ketmaydi. */
window.AccountAttach = (() => {
  const K = window.AccountKit;
  const { esc, ico } = K;
  const MAX = 50, CAPTION = 1024, CAPTION_MAX = 2048, PIECE = 2000 * 1048576;
  const TYPES = [["photo", /\.(jpe?g|png|webp|bmp|heic)$/i], ["gif", /\.gif$/i], ["video", /\.(mp4|mov|m4v|mkv|webm|avi)$/i], ["audio", /\.(mp3|m4a|aac|flac|wav|ogg|opus|wma)$/i]];
  const kindOf = (name) => (TYPES.find(([, re]) => re.test(String(name || ""))) || ["file"])[0];
  const visual = (x) => ["photo", "video", "gif"].includes(x.kind);
  const chat = () => window.AccountChat;
  const bridge = () => chat()?.bridge;
  const toast = (text, type = "warn") => showToast(text, type);
  const node = (id) => document.getElementById(id);
  let sheet = null; // ochiq oyna: { add }

  const release = (files) => files.forEach((x) => { if (x.file) Promise.resolve(window.desktopAPI?.accountRelease?.(x.file)).catch(() => {}); });
  const plural = (list) => {
    const n = (k) => list.filter((x) => k.includes(x.kind)).length, photo = n(["photo"]), video = n(["video", "gif"]), audio = n(["audio"]), file = n(["file"]);
    return [[photo, "rasm"], [video, "video"], [audio, "audio"], [file, "fayl"]].filter(([c]) => c).map(([c, t]) => `${c} ta ${t}`).join(", ");
  };

  /** Hozir shu suhbatga fayl yuborsa bo'ladimi? */
  function target(quiet = false) {
    const S = bridge()?.S, d = bridge()?.dialog?.();
    if (!S || S.mode !== "telegram" || !S.currentPeer) { if (!quiet) toast("Avval suhbatni tanlang."); return null; }
    if (d?.can_post === false) { if (!quiet) toast("Bu suhbatga yozish mumkin emas."); return null; }
    return { S, peer: String(S.currentPeer), name: S.currentName, account: S.accountId };
  }

  // ---------- Fayllarni tayyorlash ----------
  const item = (r) => ({ file: r.file, name: r.name, size: Number(r.size) || 0, preview: r.preview || "", kind: kindOf(r.name) });
  async function imageData(blob) { // clipboard rasmi: PNG/JPEG bo'lmasa o'giriladi
    const url = URL.createObjectURL(blob);
    try {
      if (/^image\/(png|jpeg)$/.test(blob.type)) return await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error("Rasm o'qilmadi")); r.readAsDataURL(blob); });
      const img = new Image(); img.src = url; await img.decode();
      const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0);
      return c.toDataURL("image/png");
    } finally { URL.revokeObjectURL(url); }
  }
  async function stage(file) {
    const api = window.desktopAPI;
    const r = await api.accountStageDropped(file);
    if (r?.ok) return item(r);
    if (r?.error !== "no-path" || !/^image\//.test(file.type)) throw new Error(r?.error === "no-path" ? "Bu faylni qo'yib bo'lmadi. Uni kompyuterdan tanlang." : r?.error || "Fayl o'qilmadi");
    const preview = await imageData(file), saved = await api.accountStageData(preview);
    if (!saved?.ok) throw new Error(saved?.error || "Rasm saqlanmadi");
    const d = new Date(), pad = (n) => String(n).padStart(2, "0");
    const ext = preview.startsWith("data:image/jpeg") ? "jpg" : "png";
    return { ...item({ ...saved, name: `rasm_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}.${ext}` }), preview };
  }

  async function pick(place = null) {
    chat().closePopovers?.();
    const to = place?.cloud ? place : target(); if (!to) return;
    if (!window.desktopAPI?.accountAttachMany) return toast("Fayl tanlash uchun dasturni yangilang.", "error");
    bridge().status("Fayllar tayyorlanmoqda...");
    const r = await window.desktopAPI.accountAttachMany().catch((e) => ({ ok: false, error: e.message }));
    bridge().status("");
    if (r?.canceled) return;
    if (!r?.ok) return toast(r?.error || "Fayl tanlanmadi", "error");
    const good = r.files.filter((x) => x.ok).map(item), bad = r.files.filter((x) => !x.ok);
    if (bad.length) toast(`${bad[0].name}: ${bad[0].error}${bad.length > 1 ? ` (yana ${bad.length - 1} ta)` : ""}`, "error");
    if (r.extra) toast(`Bir martada ${MAX} tagacha fayl yuboriladi: ${r.extra} tasi olinmadi.`);
    if (sheet) sheet.add(good); else if (good.length) open(good, { to, asFile: !!to.cloud });
  }
  /** Sudrab tashlangan yoki buferdan qo'yilgan fayllar: oyna darhol ochiladi, fayllar birma-bir tushadi. */
  function take(files, { asFile = false, to: place = null } = {}) {
    const to = sheet ? null : place || target(); if (!sheet && !to) return;
    if (!window.desktopAPI?.accountStageDropped) return toast("Bu imkoniyat faqat dasturda ishlaydi.", "error");
    const list = [...files].slice(0, MAX);
    if (files.length > MAX) toast(`Bir martada ${MAX} tagacha fayl yuboriladi.`);
    const box = sheet || open([], { to, asFile });
    box.wait(list.length);
    list.reduce((p, f) => p.then(async () => {
      try { box.add([await stage(f)], 1); } catch (e) { box.add([], 1); toast(`${f.name || "Fayl"}: ${e.message}`, "error"); }
    }), Promise.resolve());
  }

  // ---------- Ko'rib chiqish oynasi ----------
  function open(files, { to, asFile = false }) {
    const S = to.S, input = to.cloud ? null : node("accountMessageInput"), typed = to.cloud ? to.text || "" : String(input?.value || "");
    let schedule = 0;
    try { const raw = to.cloud ? "" : node("accountScheduleInput")?.value; schedule = raw ? new Date(raw).getTime() || 0 : 0; } catch { /* vaqt yo'q */ }
    if (schedule && schedule < Date.now() + 30000) { schedule = 0; toast("Rejalashtirilgan vaqt o'tib ketgan: darhol yuboriladi."); }
    const base = to.cloud ? {} : window.AccountPlus?.compose?.({ text: typed.trim(), replyTo: S.replyTo || 0, scheduleAt: schedule, files: true })?.args || {};
    let items = files.slice(0, MAX), waiting = 0, busy = false, sent = false, dragged = -1;
    const reply = !to.cloud && S.replyTo ? node("accountReplyName")?.textContent || "" : "";
    const notes = [base.schedule ? ["clock", `Yuboriladi: ${K.when(base.schedule)}`] : base.whenOnline ? ["clock", "Onlayn bo'lganda yuboriladi"] : null, reply ? ["reply", `Javob: ${reply}`] : null].filter(Boolean);
    const box = K.sheet({
      title: to.cloud ? "Bulutga yuklash" : "Yuborish", icon: to.cloud ? "cloud" : "paperclip", cls: "ta-sheet",
      body: `<div class="ta-list"></div>`,
      foot: `${notes.length ? `<div class="ta-notes">${notes.map(([i, t]) => `<span>${ico(i, "sm")}${esc(t)}</span>`).join("")}</div>` : ""}
        <div class="tf-opts"><button type="button" class="ta-more" data-more>${ico("plus", "sm")}Yana qo'shish</button><label title="Siqilmasdan, asl sifatida ketadi"><input type="checkbox" data-o="asFile"${asFile ? " checked" : ""}>Fayl sifatida</label><label data-for="spoiler" title="Bosilmaguncha xira ko'rinadi"><input type="checkbox" data-o="spoiler">Spoyler</label><label><input type="checkbox" data-o="silent"${base.silent ? " checked" : ""}>Ovozsiz</label></div>
        <div class="tf-send"><span class="ta-cap"><textarea rows="1" data-autofocus placeholder="Izoh qo'shish..." aria-label="Izoh"></textarea><i hidden></i></span><button type="button" class="tg-send" data-go title="Yuborish (Enter)" aria-label="Yuborish">${ico("send")}</button></div>`,
      onClose: () => {
        sheet = null;
        if (sent) return;
        release(items); items = [];
        const now = caption.value; // yozilgan izoh yo'qolmasin
        if (input && now !== typed && String(S.currentPeer) === to.peer && S.accountId === to.account) { input.value = now; input.dispatchEvent(new Event("input", { bubbles: true })); }
      },
    });
    const caption = box.$("textarea"), flag = (k) => !!box.$(`[data-o="${k}"]`)?.checked;
    caption.value = typed;

    const icon = (x) => ({ audio: "music", video: "video", gif: "video", photo: "image" })[x.kind] || "doc";
    const tools = (x, i) => `<span class="ta-tools">${x.kind === "photo" && !/\.heic$/i.test(x.name) && x.size < 5e7 && window.MediaStudio ? `<button type="button" data-edit="${i}" title="Tahrirlash" aria-label="Tahrirlash: ${esc(x.name)}">${ico("edit", "sm")}</button>` : ""}<button type="button" data-drop="${i}" title="Olib tashlash" aria-label="Olib tashlash: ${esc(x.name)}">${ico("trash", "sm")}</button></span>`;
    const tile = (x, i) => `<figure class="ta-tile${flag("spoiler") ? " spoiler" : ""}" draggable="true" data-i="${i}" style="flex:${Math.min(2.2, Math.max(.6, x.ratio || 1)).toFixed(3)}">${x.preview ? `<img src="${esc(x.preview)}" alt="${esc(x.name)}" draggable="false">` : `<span class="ta-blank">${ico(icon(x))}<b>${esc(x.name)}</b></span>`}${x.kind === "photo" ? "" : `<span class="ta-badge">${x.kind === "gif" ? "GIF" : ico("play", "sm")}</span>`}${tools(x, i)}</figure>`;
    const row = (x, i) => `<div class="ta-row" draggable="true" data-i="${i}"><span class="ta-ico ${x.kind}">${x.preview && visual(x) ? `<img src="${esc(x.preview)}" alt="" draggable="false">` : ico(icon(x))}</span><span><b>${esc(x.name)}</b><small>${K.size(x.size)}</small></span>${tools(x, i)}</div>`;
    const heights = { 1: 320, 2: 210, 3: 160, 4: 130 };
    /** Telegram kabi: rasm va videolar albomlarga (10 tadan), qolganlari ro'yxatga. */
    function paint() {
      const plain = flag("asFile"), out = [];
      let i = 0;
      while (i < items.length) {
        if (plain || !visual(items[i])) { out.push(row(items[i], i)); i += 1; continue; }
        const from = i;
        while (i < items.length && visual(items[i]) && i - from < 10) i += 1;
        const part = items.slice(from, i), rows = window.AccountMedia?.mosaic?.(part.map((x) => x.ratio || 1)) || [part.map((_, k) => k)];
        out.push(`<div class="ta-album">${rows.map((r) => `<div style="height:${heights[r.length] || 120}px">${r.map((k) => tile(part[k], from + k)).join("")}</div>`).join("")}</div>`);
      }
      if (waiting) out.push(`<div class="ta-row wait"><span class="tg-spinner"></span><span><b>Tayyorlanmoqda</b><small>${waiting} ta fayl</small></span></div>`);
      const list = box.$(".ta-list"), html = out.join("") || K.empty("paperclip", "Fayl qolmadi. «Yana qo'shish» orqali tanlang.");
      const heavy = items.filter((x) => x.size > PIECE);
      list.innerHTML = `${heavy.length ? `<p class="ta-big">${ico("layers", "sm")}<span>${heavy.length > 1 ? `${heavy.length} ta fayl` : "Fayl"} 2 GB dan katta: bo'laklarga bo'lib yuboriladi, dasturda bitta fayl bo'lib ko'rinadi va yuklab olganda o'zi birlashadi.</span></p>` : ""}${html}`;
      list.querySelectorAll("img").forEach((img) => { img.onload = () => {
        const x = items[Number(img.closest("[data-i]")?.dataset.i)], ratio = img.naturalWidth / img.naturalHeight || 1;
        if (x && !x.ratio) { x.ratio = ratio; if (items.every((y) => y.ratio || !y.preview)) paint(); }
      }; });
      const pics = !plain && items.some(visual);
      box.$('[data-for="spoiler"]').hidden = !pics;
      box.sub(items.length ? `${to.name} · ${plural(items)} · ${K.size(items.reduce((n, x) => n + x.size, 0))}` : to.name);
      state();
    }
    function state() {
      const n = caption.value.trim().length, left = box.$(".ta-cap i");
      left.hidden = n < CAPTION - 100; left.textContent = CAPTION - n; left.classList.toggle("bad", n > CAPTION);
      left.title = n > CAPTION ? `Izoh chegarasi ${CAPTION} belgi, Premium hisobda ${CAPTION_MAX}` : "";
      caption.style.height = "auto"; caption.style.height = `${Math.min(110, Math.max(40, caption.scrollHeight + 2))}px`;
      box.$("[data-go]").disabled = busy || waiting > 0 || !items.length || n > CAPTION_MAX;
    }
    const api = {
      wait: (n) => { waiting += n; paint(); },
      add: (list, done = 0) => {
        waiting = Math.max(0, waiting - done);
        if (!box.open) return release(list);
        const room = MAX - items.length;
        if (list.length > room) { release(list.slice(room)); toast(`Bir martada ${MAX} tagacha fayl yuboriladi.`); }
        items.push(...list.slice(0, room)); paint();
      },
    };

    async function send() {
      if (box.$("[data-go]").disabled) return;
      busy = true; state(); box.$("[data-go]").classList.add("busy");
      const text = caption.value.trim(), args = { ...base, files: items.map((x) => x.file), names: items.map((x) => x.name), text, asFile: flag("asFile"), spoiler: flag("spoiler") && !flag("asFile"), silent: flag("silent") };
      if (text && window.AccountPlus?.hasMarkup?.(text)) args.markup = true; else delete args.markup;
      const r = await K.request("/api/account", { action: "tools", tool: "files_send", peer: to.peer, accountId: to.account, confirm: true, args });
      busy = false; box.$("[data-go]")?.classList.remove("busy");
      if (!r?.ok) { if (box.open) state(); return toast(`Yuborilmadi: ${r?.error || "noma'lum xato"}`, "error"); }
      sent = true; box.close();
      if (!to.cloud && String(S.currentPeer) === to.peer && S.accountId === to.account) bridge().taken?.(typed);
      track(to.account, { ...r, title: to.name, files: items, ...(to.after ? { after: to.after } : {}) });
    }

    box.on("click", "[data-go]", send).on("click", "[data-more]", pick)
      .on("click", "[data-drop]", (n) => { release(items.splice(Number(n.dataset.drop), 1)); paint(); })
      .on("click", "[data-edit]", (n) => {
        const x = items[Number(n.dataset.edit)];
        window.MediaStudio.open({ attachment: x, onSave: (r) => {
          const at = items.indexOf(x); if (at < 0 || !box.open) return release([r]);
          release([x]); items[at] = { ...x, ...r, name: x.name.replace(/\.[^.]+$/, ".png"), preview: "", ratio: 0 }; paint();
          Promise.resolve(window.desktopAPI.accountRead?.(r.file)).then((p) => { if (p?.ok && /^data:image\//.test(p.dataUrl || "")) { items[at] = { ...items[at], preview: p.dataUrl }; paint(); } }).catch(() => {});
        } });
      })
      .on("change", "[data-o]", paint).on("input", "textarea", state)
      .on("keydown", "textarea", (_n, e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } })
      // Tartibni sichqoncha bilan almashtirish
      .on("dragstart", "[data-i]", (n, e) => { dragged = Number(n.dataset.i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", ""); })
      .on("dragover", "[data-i]", (n, e) => { if (dragged < 0) return; e.preventDefault(); box.root.querySelectorAll(".over").forEach((x) => x !== n && x.classList.remove("over")); n.classList.add("over"); })
      .on("drop", "[data-i]", (n, e) => { if (dragged < 0) return; e.preventDefault(); e.stopPropagation(); const [x] = items.splice(dragged, 1); items.splice(Number(n.dataset.i), 0, x); dragged = -1; paint(); });
    box.root.addEventListener("dragend", () => { dragged = -1; box.root.querySelectorAll(".over").forEach((x) => x.classList.remove("over")); });
    box.root.addEventListener("dragover", (e) => { if (hasFiles(e)) { e.preventDefault(); box.root.classList.add("drop"); } });
    box.root.addEventListener("dragleave", (e) => { if (!box.root.contains(e.relatedTarget)) box.root.classList.remove("drop"); });
    box.root.addEventListener("drop", (e) => { box.root.classList.remove("drop"); if (hasFiles(e)) { e.preventDefault(); take(e.dataTransfer.files); } });
    sheet = api; paint();
    return api;
  }

  // ---------- Yuborish va yuklab olish jarayoni (bitta ro'yxat) ----------
  const jobs = new Map(); // id -> { ...ko'rinish, account, title, files, speed, at, down }
  const BUSY = ["queued", "upload", "sending", "load"];
  const live = (j) => BUSY.includes(j.state);
  const moving = (j) => j.state === "upload" || j.state === "load";
  const ask = (account, tool, args, peer = "", write = false) => K.request("/api/account", { action: "tools", tool, peer, args, accountId: account, ...(write ? { confirm: true } : {}) });
  let timer = 0;
  function track(account, view) {
    const old = jobs.get(view.job) || {}, now = Date.now();
    const j = { ...old, ...view, account, at: now };
    if (old.at && moving(j) && now > old.at) { const s = Math.max(0, (j.have - old.have) / ((now - old.at) / 1000)); j.speed = old.speed ? old.speed * .7 + s * .3 : s; }
    jobs.set(j.job, j);
    if (old.state !== j.state || !old.at) settle(j);
    if (j.down) window.AccountMedia?.saving?.(j);
    draw(); again();
  }
  function settle(j) {
    const here = () => String(bridge()?.S.currentPeer) === j.chat && bridge().S.accountId === j.account;
    if (j.down) {
      if (j.state === "done") {
        jobs.delete(j.job);
        window.AccountMedia?.snack(`Saqlandi: ${j.name}`, "Papkada ko'rsatish", () => window.desktopAPI?.accountShowSaved?.(j.job));
      } else if (j.state === "cancelled") jobs.delete(j.job);
      return;
    }
    if (j.state === "done") {
      jobs.delete(j.job); release(j.files || []);
      if (here()) bridge().poll();
      j.after?.();
      if (!j.after) window.AccountMedia?.snack(`${j.scheduled ? "Rejalashtirildi" : "Yuborildi"}: ${j.count > 1 ? `${j.count} ta fayl` : j.name}`, here() || j.scheduled ? "" : "Ochish", () => chat().openDialog(j.chat, j.title || j.chat));
    } else if (j.state === "cancelled") { jobs.delete(j.job); release(j.files || []); if (j.sent && here()) bridge().poll(); }
  }
  const again = () => { clearTimeout(timer); if ([...jobs.values()].some(live)) timer = setTimeout(poll, 600); };
  const views = (r) => [...(Array.isArray(r?.jobs) ? r.jobs : []), ...(Array.isArray(r?.saves) ? r.saves.map((x) => ({ ...x, down: true })) : [])];
  async function poll() {
    for (const account of new Set([...jobs.values()].filter(live).map((j) => j.account))) {
      const known = [...jobs.values()].filter((j) => j.account === account && live(j)).map((j) => j.job);
      const r = await ask(account, "files_state", {});
      if (!r?.ok) continue; // aloqa uzilsa keyingi safar
      const seen = new Map(views(r).map((x) => [x.job, x]));
      for (const id of known) {
        const j = jobs.get(id); if (!j) continue;
        if (seen.has(id)) track(account, seen.get(id));
        else { jobs.delete(id); if (j.down) window.AccountMedia?.saving?.({ ...j, state: "cancelled" }); toast(j.down ? `${j.name}: yuklab olish uzildi. Qaytadan bosing.` : `${j.name}: yuborish uzildi (hisob xizmati qayta ishga tushdi). Nima ketganini suhbatdan tekshiring.`, "error"); }
      }
    }
    draw(); again();
  }
  /** Bo'lim qayta ochilganda davom etayotgan ishlar yana ko'rinadi. */
  async function resume() {
    const S = bridge()?.S; if (!S?.accountId) return;
    const account = S.accountId, r = await ask(account, "files_state", {});
    for (const x of r?.ok ? views(r) : []) if (live(x) || x.state === "error") track(account, x);
    draw();
  }

  // Ro'yxat ikki joyda chiqadi: yozish maydoni ustida va Bulut oynasida
  const percent = (j) => j.state === "sending" ? 100 : j.total ? Math.min(100, Math.floor((j.have / j.total) * 100)) : 0;
  function note(j) {
    if (j.state === "error") return `${j.sent ? `${j.sent} tasi ketdi. ` : ""}${j.error}`;
    if (j.state === "queued") return j.have ? `Navbatda · ${K.size(j.have)} tayyor` : "Navbatda";
    if (j.state === "sending") return "Telegram qabul qilmoqda...";
    const left = j.speed > 1024 ? (j.total - j.have) / j.speed : 0;
    return `${K.size(j.have) || "0 KB"} / ${K.size(j.total)}${j.speed > 1024 ? ` · ${K.size(j.speed)}/s` : ""}${left > 3 ? ` · ${K.clock(left)} qoldi` : ""}${j.part?.of > 1 ? ` · ${j.part.n}/${j.part.of} qism` : j.down && j.of > 1 ? ` · ${j.of} qismdan yig'iladi` : ""}`;
  }
  function rowHtml(j) {
    const S = bridge().S, bad = j.state === "error", what = j.count > 1 ? `${j.count} ta fayl` : j.name;
    const where = j.chat === String(S.currentPeer) ? "" : ` · ${j.title || (j.chat === "me" ? "Bulut" : S.dialogs.find((d) => String(d.id) === j.chat)?.name) || "boshqa suhbat"}`;
    const stop = bad ? "Olib tashlash" : "To'xtatish";
    return `<div class="ta-job ${j.state}${j.down ? " down" : ""}" data-job="${esc(j.job)}"><span class="ta-ring" style="--p:${percent(j)}">${ico(bad ? "alert" : j.down ? "download" : "upload", "sm")}</span><span class="tg-bar-body"><b title="${esc(what)}">${esc(what)}<em>${esc(where)}</em></b><span data-note${bad ? ' role="alert"' : ""}>${esc(note(j))}</span></span>${bad ? `<button type="button" class="tg-btn primary" data-job-retry="${esc(j.job)}">Qayta</button>` : j.state !== "sending" ? `<b class="ta-pct">${percent(j)}%</b>` : ""}<button type="button" class="tg-icon-btn" data-job-cancel="${esc(j.job)}" title="${stop}" aria-label="${stop}: ${esc(what)}">${ico("x")}</button></div>`;
  }
  const total = (list) => { const up = list.filter((j) => !j.down && live(j)), down = list.filter((j) => j.down && live(j)), sum = (l) => l.reduce((n, j) => n + (moving(j) ? j.speed || 0 : 0), 0); return [down.length ? `${down.length} ta yuklanmoqda · ${K.size(sum(down)) || "0 KB"}/s` : "", up.length ? `${up.length} ta yuborilmoqda · ${K.size(sum(up)) || "0 KB"}/s` : ""].filter(Boolean).join("   "); };
  const drawn = new WeakMap(); // qayta chizmaslik uchun: tugma bosilayotganda element almashib ketmasin
  function draw() {
    const S = bridge()?.S; if (!S) return;
    const list = [...jobs.values()].filter((j) => j.account === S.accountId);
    for (const id of ["accountUploads", "cloudTransfers"]) {
      const box = node(id); if (!box) continue;
      const sig = `${S.currentPeer}|${list.map((j) => `${j.job}:${j.state}:${j.error || ""}`).join("|")}`;
      box.hidden = !list.length;
      if (drawn.get(box) === sig && box.querySelector) {
        for (const j of list) {
          const row = box.querySelector(`[data-job="${CSS.escape(j.job)}"]`); if (!row) continue;
          row.querySelector(".ta-ring").style.setProperty("--p", percent(j));
          row.querySelector("[data-note]").textContent = note(j);
          const p = row.querySelector(".ta-pct"); if (p) p.textContent = `${percent(j)}%`;
        }
        const sum = box.querySelector("[data-sum]"); if (sum) sum.textContent = total(list);
        continue;
      }
      drawn.set(box, sig);
      box.innerHTML = `${list.length > 2 ? `<div class="ta-sum" data-sum>${esc(total(list))}</div>` : ""}${list.map(rowHtml).join("")}`;
    }
  }
  async function act(id, what) {
    const j = jobs.get(id); if (!j) return;
    const r = await (j.down ? ask(j.account, what === "stop" ? "save_stop" : "save_retry", { key: id }) : ask(j.account, what === "stop" ? "files_cancel" : "files_retry", { job: id }, "", true));
    if (r?.ok) return track(j.account, j.down ? { ...r, down: true } : r);
    if (what === "stop" && j.state === "error") { jobs.delete(id); release(j.files || []); return draw(); }
    toast(r?.error || "Bajarilmadi", "error");
  }
  /** Faylni to'g'ridan-to'g'ri diskka yuklaydi. ask=true bo'lsa joyini so'raydi, aks holda Downloads/Makhsudov Telegram. */
  async function saveFile({ peer, id, name, choose = false, title = "" }) {
    const api = window.desktopAPI, account = bridge()?.S?.accountId;
    if (!api?.accountSaveTarget || !account) return toast("Saqlash faqat dastur oynasida ishlaydi.", "error");
    const place = await api.accountSaveTarget(name, choose);
    if (place?.canceled) return null;
    if (!place?.ok) return toast(place?.error || "Saqlash joyi tanlanmadi", "error");
    const r = await ask(account, "file_save", { msgId: Number(id), key: place.token }, String(peer));
    if (!r?.ok) return toast(r?.error || "Yuklab bo'lmadi", "error");
    track(account, { ...r, down: true, title });
    return r;
  }

  // ---------- Sudrash va buferdan qo'yish ----------
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  function bind() {
    const area = document.querySelector(".tg-chat"), zone = node("accountDrop"); if (!area || !zone) return;
    const hide = () => { zone.hidden = true; zone.querySelectorAll(".on").forEach((n) => n.classList.remove("on")); };
    area.addEventListener("dragenter", (e) => {
      if (!hasFiles(e) || !target(true)) return;
      e.preventDefault();
      const types = [...(e.dataTransfer.items || [])].map((x) => x.type);
      zone.classList.toggle("one", !types.length || !types.every((t) => /^(image|video)\//.test(t)));
      zone.hidden = false;
    });
    area.addEventListener("dragover", (e) => {
      if (!hasFiles(e) || bridge()?.S.mode !== "telegram") return;
      e.preventDefault(); e.dataTransfer.dropEffect = zone.hidden ? "none" : "copy";
      const on = e.target.closest?.("[data-zone]"); zone.querySelectorAll("[data-zone]").forEach((n) => n.classList.toggle("on", n === on));
    });
    area.addEventListener("dragleave", (e) => { if (!area.contains(e.relatedTarget)) hide(); });
    area.addEventListener("drop", (e) => {
      if (!hasFiles(e) || bridge()?.S.mode !== "telegram") return;
      e.preventDefault(); hide();
      if (e.dataTransfer.files.length) take(e.dataTransfer.files, { asFile: e.target.closest?.("[data-zone]")?.dataset.zone === "file" });
    });
    document.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.files || [])], S = bridge()?.S;
      if (!files.length || !S?.active || S.mode !== "telegram") return;
      if (e.clipboardData.getData("text/plain")) return; // jadval yoki matn nusxasi rasm bo'lib ketmasin
      if (!sheet && (K.sheetOpen() || (e.target !== node("accountMessageInput") && /^(INPUT|TEXTAREA)$/.test(e.target?.tagName)))) return;
      e.preventDefault(); take(files);
    });
    const press = (e) => {
      const cancel = e.target.closest("[data-job-cancel]"), retry = e.target.closest("[data-job-retry]");
      if (cancel) act(cancel.dataset.jobCancel, "stop"); else if (retry) act(retry.dataset.jobRetry, "retry");
    };
    node("accountUploads")?.addEventListener("click", press);
    api.press = press;
  }
  const api = { pick, take, open: (files, to = target()) => (to ? open(files, { to }) : release(files)), item, kindOf, plural, resume, track, jobs, draw, saveFile, stop: (id) => act(id, "stop"), press() {} };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
  return api;
})();

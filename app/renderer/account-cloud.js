/* Bulut: Telegram shaxsiy fayl ombori sifatida. Ombor "Saqlangan xabarlar" yoki foydalanuvchi o'zi ochgan yopiq kanal.
   Papka = izohdagi #teg, shuning uchun rasmiy Telegramda ham ko'rinadi. Katta fayl bo'laklari bitta fayl bo'lib chiqadi. */
window.AccountCloud = (() => {
  const K = window.AccountKit;
  const { esc, ico, size } = K;
  const M = () => window.AccountMedia, chat = () => window.AccountChat, S = () => chat().bridge.S;
  const toast = (text, type = "info") => showToast(text, type);
  const KINDS = [["all", "Hammasi", "layers"], ["photo", "Rasmlar", "image"], ["video", "Videolar", "video"], ["file", "Fayllar", "doc"], ["music", "Musiqa", "music"], ["voice", "Ovozli", "mic"], ["gif", "GIF", "gif"]];
  const TONE = { photo: "#3390ec", video: "#8a63d2", file: "#dd8a21", music: "#2f9e5b" };
  const SORTS = [["date", "Yangi avval"], ["old", "Eski avval"], ["size", "Katta avval"], ["name", "Nomi bo'yicha"]];
  const VISUAL = ["rasm", "video", "gif", "dumaloq video"];
  const thumbs = new Map(); // hisob:ombor:id -> manzil
  const places = () => [{ peer: "me", name: "Saqlangan xabarlar" }, ...K.store.get("cloud.places", []).filter((x) => x?.peer)];
  const midOf = (f) => String(f.rows[0].msg_id);

  /** Bo'laklar bitta faylga yig'iladi; tartib saqlanadi. */
  function group(rows) {
    const out = [], byMark = new Map();
    for (const r of rows) {
      const mark = r.part?.mark, old = mark && byMark.get(mark);
      if (old) { old.rows.push(r); old.size += r.size; continue; }
      const f = { rows: [r], name: r.name, size: r.size, date: r.date, kind: r.part ? "fayl" : String(r.kind || "fayl"), tags: r.tags || [], text: r.text || "", part: r.part || null, mime: r.mime, dur: r.dur };
      out.push(f); if (mark) byMark.set(mark, f);
    }
    return out;
  }
  const label = (f) => f.name || `${({ rasm: "Rasm", video: "Video", gif: "GIF", "ovozli xabar": "Ovozli xabar", audio: "Audio", "dumaloq video": "Dumaloq video" })[f.kind] || "Fayl"} ${new Date(f.date * 1000).toLocaleDateString("ru-RU")}`;
  const weight = (f) => f.part ? f.part.total || size(f.size) : size(f.size);
  /** Ko'ruvchi va yuklab olish uchun odatdagi xabar ko'rinishi. */
  const asMessage = (r) => ({ msg_id: r.msg_id, date: r.date, has_media: true, media_kind: r.kind, kind: r.kind, media_size: r.size, file_name: r.name, mime: r.mime, text: r.text || "", av: { dur: r.dur || 0 } });

  function open() {
    const account = String(chat().accountId?.() || "primary");
    const V = { peer: K.store.get("cloud.place", "me"), kind: "all", tag: "", query: "", sort: "date", grid: K.store.get("cloud.grid", true), rows: [], next: 0, info: null, loading: false, turn: 0, picked: new Set(), last: "" };
    if (!places().some((x) => x.peer === V.peer)) V.peer = "me";
    const box = K.sheet({
      title: "Bulut", sub: "Telegramdagi shaxsiy fayl omboringiz", icon: "cloud", cls: "cd-sheet",
      body: `<aside class="cd-side"><div class="cd-sum" data-sum></div><nav class="cd-nav" data-kinds aria-label="Fayl turlari"></nav><h5>Papkalar</h5><nav class="cd-nav" data-tags aria-label="Papkalar"></nav><h5>Ombor</h5><nav class="cd-nav" data-places aria-label="Ombor"></nav></aside>
        <section class="cd-main"><div class="cd-bar"><label class="ak-search">${ico("search")}<input type="search" maxlength="80" placeholder="Fayl nomi yoki izoh" aria-label="Bulutdan qidirish"></label><select data-sort aria-label="Saralash">${SORTS.map(([id, t]) => `<option value="${id}">${t}</option>`).join("")}</select><span class="cd-view" role="group" aria-label="Ko'rinish"><button type="button" data-grid="1" title="Katak">${ico("grid", "sm")}</button><button type="button" data-grid="0" title="Ro'yxat">${ico("list", "sm")}</button></span><button type="button" class="tg-btn primary" data-up>${ico("upload", "sm")}Yuklash</button></div>
        <div class="cd-pick" data-pick hidden></div><div class="cd-list" data-list tabindex="0"></div><div class="ta-jobs cd-jobs" id="cloudTransfers" hidden></div></section><div class="cd-drop" hidden>${ico("upload")}<b>Bulutga tashlang</b><span>Hajm cheklanmagan: 2 GB dan kattasi bo'laklab yuboriladi</span></div>`,
      onClose: () => { watch?.disconnect(); clearTimeout(timer); },
    });
    const call = (tool, args = {}, write = false) => K.request("/api/account", { action: "tools", tool, peer: V.peer, args, accountId: account, ...(write ? { confirm: true } : {}) });
    const list = box.$("[data-list]");
    let timer = 0, watch = null, queue = [], active = 0;

    // ---------- Chap ustun ----------
    function side() {
      const i = V.info, c = i?.counts || {}, all = Object.values(c).reduce((a, b) => a + b, 0), z = i?.sizes || {}, sum = i?.total || 0;
      let at = 0;
      const arcs = Object.entries(TONE).filter(([k]) => z[k] > 0).map(([k, color]) => { const from = at; at += (z[k] / (sum || 1)) * 100; return `${color} ${from.toFixed(2)}% ${at.toFixed(2)}%`; });
      box.$("[data-sum]").innerHTML = `<div class="cd-ring" style="background:conic-gradient(${arcs.join(",") || "var(--border) 0 100%"})"><span><b>${i ? esc(size(sum) || "0") : "..."}</b><small>${i ? `${all} ta fayl` : "hisoblanmoqda"}</small></span></div>
        <p>${ico("cloud", "sm")}<span><b>Umumiy chegara yo'q</b><small>${i?.more ? "Hajm oxirgi fayllar bo'yicha, aslida ko'proq" : "Bitta fayl ham istalgan hajmda"}</small></span></p>`;
      box.$("[data-kinds]").innerHTML = KINDS.map(([id, t, icon]) => { const n = id === "all" ? all : c[id]; return i && id !== "all" && !n ? "" : `<button type="button" data-kind="${id}" class="${V.kind === id && !V.tag ? "on" : ""}">${ico(icon, "sm")}<span>${t}</span><em>${n ?? ""}</em></button>`; }).join("");
      const tags = i?.tags || [];
      box.$("[data-tags]").innerHTML = `${tags.map((t) => `<button type="button" data-tag="${esc(t.name)}" class="${V.tag === t.name ? "on" : ""}">${ico("folder", "sm")}<span>${esc(t.name.replace(/_/g, " "))}</span><em>${t.count}</em></button>`).join("")}${tags.length ? "" : `<p class="cd-hint">Fayllarni belgilab «Papkaga» bosing: papka shu yerda chiqadi.</p>`}`;
      box.$("[data-places]").innerHTML = `${places().map((p) => `<button type="button" data-place="${esc(p.peer)}" class="${V.peer === p.peer ? "on" : ""}">${ico(p.peer === "me" ? "bookmark" : "lock", "sm")}<span>${esc(p.name)}</span></button>`).join("")}<button type="button" data-new>${ico("plus", "sm")}<span>Alohida ombor ochish</span></button>`;
    }
    async function info() {
      const peer = V.peer, r = await call("cloud_info");
      if (!box.open || peer !== V.peer) return;
      if (r?.ok) V.info = r;
      side();
    }

    // ---------- Ro'yxat ----------
    async function load(more = false) {
      if (more && (V.loading || !V.next)) return;
      const turn = more ? V.turn : ++V.turn;
      V.loading = true;
      if (!more) { V.rows = []; V.next = 0; V.picked.clear(); list.innerHTML = K.loading("Fayllar o'qilmoqda..."); bar(); }
      const query = [V.tag ? `#${V.tag}` : "", V.query].filter(Boolean).join(" ");
      let error = "";
      do { // hajm va nom bo'yicha saralash uchun ko'proq yig'iladi
        const r = await call("cloud_list", { kind: V.kind, limit: V.sort === "date" ? 60 : 100, ...(V.next ? { beforeId: V.next } : {}), ...(query ? { query } : {}) });
        if (turn !== V.turn || !box.open) return;
        if (!r?.ok) { error = r?.error || "Fayllar o'qilmadi"; break; }
        const known = new Set(V.rows.map((x) => x.msg_id));
        V.rows.push(...(r.items || []).filter((x) => !known.has(x.msg_id))); V.next = r.next || 0;
      } while (V.sort !== "date" && V.next && V.rows.length < 1000);
      V.loading = false;
      if (error && !V.rows.length) { list.innerHTML = K.empty("alert", error, true); return; }
      if (error) toast(error, "error");
      paint();
    }
    function sorted() {
      const f = group(V.rows);
      if (V.sort === "old") f.sort((a, b) => a.date - b.date); else if (V.sort === "size") f.sort((a, b) => b.size - a.size); else if (V.sort === "name") f.sort((a, b) => label(a).localeCompare(label(b), undefined, { numeric: true }));
      return f;
    }
    let files = [];
    const key = (f) => `${account}:${V.peer}:${midOf(f)}`;
    const icon = (f) => ({ audio: "music", "ovozli xabar": "mic", video: "video", gif: "gif", rasm: "image", "dumaloq video": "video" })[f.kind] || "doc";
    const ext = (f) => (/\.([a-z0-9]{1,5})$/i.exec(f.name)?.[1] || "").toLowerCase();
    const hue = (f) => ({ pdf: "red", zip: "amber", rar: "amber", "7z": "amber", iso: "amber", xls: "green", xlsx: "green", csv: "green", ppt: "orange", pptx: "orange", exe: "violet", apk: "violet", msi: "violet" })[ext(f)] || (f.kind === "audio" ? "green" : "blue");
    const face = (f) => { const t = thumbs.get(key(f)); return t ? `<img src="${esc(t)}" alt="" loading="lazy" decoding="async">` : `<span class="cd-ext ${hue(f)}">${ico(icon(f))}${f.name && ext(f) ? `<em>${esc(ext(f))}</em>` : ""}</span>`; };
    const cell = (f) => {
      const id = midOf(f), name = label(f), on = V.picked.has(id);
      return `<article class="cd-item${on ? " on" : ""}" data-id="${id}" ${VISUAL.includes(f.kind) && !thumbs.has(key(f)) ? 'data-want=""' : ""}><button type="button" class="cd-face" data-open title="${esc(name)}">${face(f)}${f.dur ? `<i>${esc(K.clock(f.dur))}</i>` : ""}${f.part ? `<i class="join" title="Bo'laklangan katta fayl">${f.part.of} qism</i>` : ""}</button>
        <button type="button" class="cd-check" data-check aria-pressed="${on}" aria-label="Belgilash: ${esc(name)}">${ico("check", "sm")}</button><span class="cd-text"><b title="${esc(name)}">${esc(name)}</b><small>${esc(weight(f))}${f.part && !V.grid ? ` · ${f.part.of} qism` : ""} · ${esc(K.when(f.date))}</small></span>
        <button type="button" class="cd-get" data-get title="Yuklab olish" aria-label="Yuklab olish: ${esc(name)}">${ico("download", "sm")}</button></article>`;
    };
    const MONTH = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
    function paint() {
      files = sorted();
      const top = list.scrollTop;
      if (!files.length) { list.innerHTML = K.empty("cloud", V.query || V.tag || V.kind !== "all" ? "Bu bo'limda fayl topilmadi." : "Bulut bo'sh. «Yuklash» tugmasini bosing yoki faylni shu yerga tashlang."); bar(); return; }
      const months = [];
      for (const f of files) {
        const d = new Date(f.date * 1000), name = V.sort === "date" || V.sort === "old" ? `${MONTH[d.getMonth()]} ${d.getFullYear()}` : "";
        if (!months.length || months[months.length - 1].name !== name) months.push({ name, rows: [] });
        months[months.length - 1].rows.push(f);
      }
      list.innerHTML = `${months.map((m) => `<section>${m.name ? `<h6>${m.name}</h6>` : ""}<div class="${V.grid ? "cd-grid" : "cd-rows"}">${m.rows.map(cell).join("")}</div></section>`).join("")}${V.next ? '<div class="cd-more" data-more><span class="tg-spinner"></span></div>' : ""}`;
      list.scrollTop = top;
      watch?.disconnect(); queue = [];
      watch = new IntersectionObserver((entries) => entries.forEach((e) => {
        if (!e.isIntersecting) return;
        if (e.target.dataset.more !== undefined) return void load(true);
        watch.unobserve(e.target); queue.push(e.target.dataset.id); pump();
      }), { root: list, rootMargin: "400px" });
      list.querySelectorAll("[data-want], [data-more]").forEach((n) => watch.observe(n));
      bar();
    }
    function pump() {
      while (active < 6 && queue.length) {
        const id = queue.shift(), f = files.find((x) => midOf(x) === id); if (!f) continue;
        const at = key(f); if (thumbs.has(at)) continue;
        active += 1;
        K.request("/api/account", { action: "media", peer: V.peer, msgId: id, thumb: true, accountId: account }).then((r) => {
          thumbs.set(at, r?.ok && /^data:image\//.test(r.dataUrl || "") ? r.dataUrl : "");
          if (thumbs.size > 1200) thumbs.delete(thumbs.keys().next().value);
          const n = box.open && at === key(f) && list.querySelector(`[data-id="${id}"]`);
          if (n) { n.removeAttribute("data-want"); if (thumbs.get(at)) n.querySelector(".cd-ext")?.replaceWith(Object.assign(new Image(), { src: thumbs.get(at), alt: "" })); }
        }).finally(() => { active -= 1; pump(); });
      }
    }

    // ---------- Tanlash va amallar ----------
    const chosen = () => files.filter((f) => V.picked.has(midOf(f)));
    function bar() {
      const n = V.picked.size, pick = box.$("[data-pick]"), rows = chosen();
      pick.hidden = !n;
      pick.innerHTML = n ? `<button type="button" class="tg-icon-btn" data-none title="Bekor qilish" aria-label="Belgilashni bekor qilish">${ico("x")}</button><b>${n} ta</b><small>${esc(size(rows.reduce((a, f) => a + f.size, 0)))}</small><span class="ak-grow"></span><button type="button" class="tg-btn" data-do="get">${ico("download", "sm")}Yuklab olish</button><button type="button" class="tg-btn" data-do="share">${ico("forward", "sm")}Ulashish</button><button type="button" class="tg-btn" data-do="folder">${ico("folderPlus", "sm")}Papkaga</button><button type="button" class="tg-btn danger" data-do="drop">${ico("trash", "sm")}O'chirish</button>` : "";
      box.root.querySelectorAll("[data-grid]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.grid === "1") === V.grid)));
      box.root.classList.toggle("picking", n > 0);
    }
    function mark(id, on = !V.picked.has(id)) {
      if (on) V.picked.add(id); else V.picked.delete(id);
      const n = list.querySelector(`[data-id="${id}"]`); n?.classList.toggle("on", on); n?.querySelector("[data-check]")?.setAttribute("aria-pressed", String(on));
    }
    function pickTo(id, range) {
      const a = files.findIndex((f) => midOf(f) === V.last), b = files.findIndex((f) => midOf(f) === id);
      if (range && a >= 0) files.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((f) => mark(midOf(f), true)); else mark(id);
      V.last = id; bar();
    }
    const get = (f, choose = false) => window.AccountAttach.saveFile({ peer: V.peer, id: midOf(f), name: f.part ? f.name : M().nameOf(asMessage(f.rows[0])), choose, title: "Bulut" });
    function show(f) {
      if (VISUAL.includes(f.kind) && !f.part) {
        const rows = files.filter((x) => VISUAL.includes(x.kind) && !x.part).map((x) => asMessage(x.rows[0]));
        return window.AccountViewer?.open(rows.find((m) => String(m.msg_id) === midOf(f)), { peer: V.peer, list: rows, from: list.querySelector(`[data-id="${midOf(f)}"] .cd-face`) });
      }
      return get(f);
    }
    async function doFolder(rows) {
      const names = (V.info?.tags || []).map((t) => t.name), ask = K.sheet({ title: "Papkaga qo'yish", sub: `${rows.length} ta fayl`, icon: "folder", cls: "ak-confirm",
        body: `<label class="ak-field"><span>Papka nomi</span><input type="text" maxlength="40" list="cdNames" data-autofocus placeholder="masalan, hujjatlar"></label><datalist id="cdNames">${names.map((n) => `<option value="${esc(n.replace(/_/g, " "))}">`).join("")}</datalist><p class="ak-note">Papka izohdagi #teg bo'lib yoziladi. Bo'sh qoldirsangiz, fayl papkadan chiqadi.</p>`,
        foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-ok>Saqlash</button>' });
      const save = async () => {
        const value = ask.$("input").value.trim(), button = ask.$("[data-ok]"); button.disabled = true;
        const ids = rows.flatMap((f) => f.rows.map((r) => r.msg_id)); let error = "";
        for (let i = 0; i < ids.length && !error; i += 50) { const r = await call("cloud_move", { msgIds: ids.slice(i, i + 50), value }, true); if (!r?.ok) error = r?.error || "Papkaga qo'yilmadi"; }
        button.disabled = false;
        if (error) return toast(error, "error");
        ask.close(); toast(value ? `«${value}» papkasiga qo'yildi` : "Papkadan chiqarildi", "success"); V.picked.clear(); load(); info();
      };
      ask.on("click", "[data-ok]", save).on("keydown", "input", (_n, e) => { if (e.key === "Enter") { e.preventDefault(); save(); } });
    }
    async function doDrop(rows) {
      const parts = rows.some((f) => f.part);
      if (!await K.confirm({ title: `${rows.length} ta fayl o'chirilsinmi?`, text: `Telegramdagi ombordan butunlay o'chadi va qaytarib bo'lmaydi.${parts ? " Bo'laklangan faylning hamma qismlari birga o'chadi." : ""}`, ok: "O'chirish", danger: true })) return;
      const ids = rows.map((f) => f.rows[0].msg_id);
      for (let i = 0; i < ids.length; i += 50) { const r = await call("cloud_delete", { msgIds: ids.slice(i, i + 50) }, true); if (!r?.ok) { toast(r?.error || "O'chirilmadi", "error"); break; } }
      V.picked.clear(); load(); info();
    }
    async function run(what) {
      const rows = chosen(); if (!rows.length) return;
      if (what === "get") { for (const f of rows) await get(f); V.picked.clear(); paint(); }
      else if (what === "share") window.AccountForward?.open({ peer: V.peer, ids: rows.flatMap((f) => f.rows.map((r) => r.msg_id)).reverse(), note: rows.length > 1 ? `${rows.length} ta fayl` : label(rows[0]) });
      else if (what === "folder") doFolder(rows); else if (what === "drop") doDrop(rows);
    }
    const target = () => ({ S: S(), cloud: true, peer: V.peer, name: "Bulut", account, text: V.tag ? `#${V.tag}` : "", after: () => { if (!box.open) return; M()?.snack("Bulutga yuklandi"); load(); info(); } });
    async function place() {
      if (!await K.confirm({ title: "Alohida ombor ochilsinmi?", text: "Hisobingizda faqat sizga ko'rinadigan yopiq «Bulut ombori» kanali ochiladi. Fayllar «Saqlangan xabarlar»ga aralashmaydi. Uni istalgan payt o'chirishingiz mumkin.", ok: "Ochish", icon: "lock" })) return;
      const r = await call("create_channel", { title: "Bulut ombori", about: "Shaxsiy fayllar" }, true);
      if (!r?.ok || !r.chat?.id) return toast(r?.error || "Ombor ochilmadi", "error");
      K.store.set("cloud.places", [...K.store.get("cloud.places", []), { peer: String(r.chat.id), name: r.chat.name || "Bulut ombori" }]);
      go(String(r.chat.id)); toast("Yopiq ombor tayyor", "success");
    }
    function go(peer) { V.peer = peer; K.store.set("cloud.place", peer); Object.assign(V, { kind: "all", tag: "", info: null }); side(); load(); info(); }

    // ---------- Hodisalar ----------
    const fileOf = (n) => files.find((f) => midOf(f) === n.closest("[data-id]")?.dataset.id);
    box.on("click", "[data-kind]", (n) => { V.kind = n.dataset.kind; V.tag = ""; side(); load(); })
      .on("click", "[data-tag]", (n) => { V.tag = V.tag === n.dataset.tag ? "" : n.dataset.tag; V.kind = "all"; side(); load(); })
      .on("click", "[data-place]", (n) => go(n.dataset.place)).on("click", "[data-new]", place)
      .on("click", "[data-grid]", (n) => { V.grid = n.dataset.grid === "1"; K.store.set("cloud.grid", V.grid); paint(); })
      .on("change", "[data-sort]", (n) => { V.sort = n.value; load(); })
      .on("click", "[data-up]", () => window.AccountAttach.pick(target()))
      .on("click", "[data-open]", (n, e) => { const f = fileOf(n); if (!f) return; if (V.picked.size || e.ctrlKey || e.shiftKey) pickTo(midOf(f), e.shiftKey); else show(f); })
      .on("click", "[data-check]", (n, e) => { const f = fileOf(n); if (f) pickTo(midOf(f), e.shiftKey); })
      .on("click", "[data-get]", (n, e) => { const f = fileOf(n); if (f) get(f, e.shiftKey); })
      .on("contextmenu", "[data-id]", (n, e) => { e.preventDefault(); if (!V.picked.has(n.dataset.id)) pickTo(n.dataset.id); })
      .on("click", "[data-none]", () => { V.picked.clear(); paint(); }).on("click", "[data-do]", (n) => run(n.dataset.do)).on("click", "[data-retry]", () => load())
      .on("input", ".ak-search input", (n) => { clearTimeout(timer); timer = setTimeout(() => { V.query = n.value.trim(); load(); }, 350); })
      .on("keydown", ".cd-list", (_n, e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); files.forEach((f) => mark(midOf(f), true)); bar(); } else if (e.key === "Delete" && V.picked.size) run("drop");
      });
    box.$("#cloudTransfers").addEventListener("click", (e) => window.AccountAttach.press(e));
    const drop = box.$(".cd-drop"), has = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
    box.root.addEventListener("dragover", (e) => { if (has(e)) { e.preventDefault(); drop.hidden = false; } });
    box.root.addEventListener("dragleave", (e) => { if (!box.root.contains(e.relatedTarget)) drop.hidden = true; });
    box.root.addEventListener("drop", (e) => { drop.hidden = true; if (has(e)) { e.preventDefault(); window.AccountAttach.take(e.dataTransfer.files, { asFile: true, to: target() }); } });
    side(); load(); info(); window.AccountAttach?.draw();
    return box;
  }
  document.getElementById("btnAccountCloud")?.addEventListener("click", () => { if (!S()?.active) return toast("Avval Telegram hisobini ulang.", "warn"); open(); });
  return { open, group };
})();

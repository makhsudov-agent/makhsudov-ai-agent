/* Agent hisobi 4.5 (4-qism): stikerlar, GIF, zar o'yinlari va hikoyalarni ko'rish.
   Stiker/GIF bosilganda darhol ketmaydi: yozuv maydoni ustidagi odatdagi tasdiq chiqadi. Hikoya ko'rilgani egasiga bildirilmaydi. */
window.AccountPlusMedia = (() => {
  const K = window.AccountKit, P = window.AccountPlus, Sheets = window.AccountPlusSheets;
  const { esc, ico } = K;
  const node = (id) => document.getElementById(id);
  const toast = (text, type = "info") => showToast(text, type);
  const DICE = [["🎲", "Zar"], ["🎯", "Nishon"], ["🏀", "Basketbol"], ["⚽", "Futbol"], ["🎳", "Bouling"], ["🎰", "Slot"]];
  const thumbs = new Map(); // doc -> dataURL | "" (rasmi yo'q)
  const S = { tab: "stickers", data: null, set: "recent", gifs: null, turn: 0 };
  const reset = () => { thumbs.clear(); S.data = S.gifs = null; S.set = "recent"; S.turn += 1; };

  // ---------- Kichik rasmlar: ko'rinayotganlari 24 tadan ----------
  let queue = [], pumping = false, observer = null;
  function paintThumb(el) {
    const url = thumbs.get(el.dataset.doc);
    if (url === undefined) return false;
    el.classList.remove("wait");
    if (/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(url)) el.innerHTML = `<img src="${esc(url)}" alt="${esc(el.dataset.e || "")}" draggable="false">`;
    return true;
  }
  async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length) {
      const nodes = queue.splice(0, 24).filter((n) => n.isConnected && !paintThumb(n));
      const docs = [...new Set(nodes.map((n) => n.dataset.doc))];
      if (!docs.length) continue;
      const r = await K.tool("sticker_thumbs", "", { docs });
      docs.forEach((d) => { if (r?.ok) thumbs.set(d, r.items?.[d] || ""); });
      if (thumbs.size > 1500) [...thumbs.keys()].slice(0, 400).forEach((k) => thumbs.delete(k));
      nodes.forEach(paintThumb);
      if (!r?.ok) { queue = []; break; }
    }
    pumping = false;
  }
  function watch(root) {
    const list = [...root.querySelectorAll("[data-doc].wait")];
    if (typeof IntersectionObserver !== "function") { queue.push(...list); pump(); return; }
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => { entries.forEach((e) => { if (e.isIntersecting) { observer.unobserve(e.target); queue.push(e.target); } }); pump(); }, { root, rootMargin: "80px" });
    list.forEach((n) => observer.observe(n));
  }
  const cell = (s) => `<button type="button" class="px-stk wait" data-doc="${esc(s.doc)}" data-e="${esc(s.e || "")}" data-mime="${esc(s.mime || "")}" title="${esc(s.e || "Yuborish")}"><span>${esc(s.e || "")}</span></button>`;
  const grid = (rows, none) => (rows?.length ? `<div class="px-grid">${rows.map(cell).join("")}</div>` : `<p class="px-none">${esc(none)}</p>`);

  // ---------- Panel ----------
  async function openPanel() {
    const box = node("accountStickerPanel"); if (!box) return;
    paint();
    if (S.tab === "stickers" && !S.data) await loadStickers();
    if (S.tab === "gifs" && !S.gifs) await loadGifs();
  }
  async function loadStickers() {
    const turn = ++S.turn, r = await K.tool("stickers");
    if (turn !== S.turn) return;
    S.data = r?.ok ? r : { error: r?.error || "Stikerlar yuklanmadi", sets: [], recent: [], faved: [] };
    if (S.set === "recent" && !S.data.recent.length) S.set = S.data.faved.length ? "faved" : S.data.sets[0]?.set || "recent";
    paint();
  }
  async function loadGifs() {
    const turn = ++S.turn, r = await K.tool("gifs");
    if (turn !== S.turn) return;
    S.gifs = r?.ok ? r.items || [] : []; paint();
  }
  function paint() {
    const box = node("accountStickerPanel"); if (!box) return;
    const tabs = [["stickers", "sticker", "Stikerlar"], ["gifs", "gif", "GIF"], ["dice", "dice", "O'yinlar"]];
    let body = "";
    if (S.tab === "dice") body = `<div class="px-dices">${DICE.map(([e, t]) => `<button type="button" data-dice="${e}"><span>${e}</span><small>${t}</small></button>`).join("")}</div><p class="px-none">Natijani Telegram tasodifiy tanlaydi.</p>`;
    else if (S.tab === "gifs") body = S.gifs ? grid(S.gifs, "Saqlangan GIF yo'q. Suhbatdagi GIF ustida o'ng tugma bilan saqlang.") : K.loading();
    else if (!S.data) body = K.loading();
    else if (S.data.error) body = `<p class="px-none">${esc(S.data.error)}</p><button type="button" class="tg-btn" data-reload>Qayta urinish</button>`;
    else {
      body = `<label class="px-find">${ico("search", "sm")}<input type="search" placeholder="Stiker to'plami qidirish" maxlength="60" autocomplete="off"></label><div class="px-sets">${[["recent", "clock", "Oxirgilar"], ["faved", "spark", "Sevimlilar"]].map(([k, i, t]) => `<button type="button" data-set="${k}" class="${S.set === k ? "on" : ""}" title="${t}">${ico(i, "sm")}</button>`).join("")}${S.data.sets.map((x) => `<button type="button" data-set="${esc(x.set)}" class="${S.set === x.set ? "on" : ""}" title="${esc(x.title)}">${esc(x.title.slice(0, 14))}</button>`).join("")}</div><div data-grid>${S.set === "recent" ? grid(S.data.recent, "Oxirgi ishlatilgan stiker yo'q.") : S.set === "faved" ? grid(S.data.faved, "Sevimli stiker yo'q.") : K.loading()}</div>`;
    }
    box.innerHTML = `<div class="px-panel-tabs">${tabs.map(([k, i, t]) => `<button type="button" data-tab="${k}" class="${S.tab === k ? "on" : ""}">${ico(i, "sm")}${t}</button>`).join("")}</div><div class="px-panel-body">${body}</div>`;
    watch(box.querySelector(".px-panel-body"));
    if (S.tab === "stickers" && S.data && !["recent", "faved"].includes(S.set)) showSet(S.set);
  }
  async function showSet(set) {
    const turn = ++S.turn, r = await K.tool("sticker_set", "", { set });
    const box = node("accountStickerPanel"), target = box?.querySelector("[data-grid]");
    if (turn !== S.turn || !target) return;
    target.innerHTML = r?.ok ? grid(r.items, "To'plam bo'sh.") : `<p class="px-none">${esc(r?.error || "To'plam ochilmadi")}</p>`;
    watch(box.querySelector(".px-panel-body"));
  }
  async function find(query) {
    const target = node("accountStickerPanel")?.querySelector("[data-grid]"), turn = ++S.turn; if (!target) return;
    if (query.length < 2) return void paint();
    target.innerHTML = K.loading("Qidirilmoqda...");
    const r = await K.tool("sticker_search", "", { query });
    if (turn !== S.turn) return;
    const sets = r?.sets || r?.items || [];
    target.innerHTML = sets.length ? `<div class="ak-list">${sets.map((x) => Sheets.row(`data-pack="${esc(x.set)}"`, "sticker", x.title, `${x.count} ta stiker${x.installed ? " · qo'shilgan" : ""}`)).join("")}</div>` : `<p class="px-none">${esc(r?.ok ? "To'plam topilmadi." : r?.error || "Qidirib bo'lmadi")}</p>`;
  }
  const send = (b, kind) => P.queue("sticker_send", { doc: b.dataset.doc }, kind === "gif" ? "GIF" : `stiker ${b.dataset.e || ""}`.trim());

  // ---------- To'plam oynasi ----------
  async function pack(set, picked = null) {
    const box = K.sheet({ title: "Stiker to'plami", icon: "sticker", cls: "ak-wide", body: K.loading() });
    const r = await K.tool("sticker_set", "", { set }); if (!box.open) return;
    if (!r?.ok) { box.body.innerHTML = K.empty("alert", r?.error || "To'plam ochilmadi"); return; }
    let installed = r.installed, fav = !!picked?.faved;
    const head = box.$("h3"); head.textContent = r.title || set; box.sub(`${r.items.length} ta stiker · @${r.set || set}`);
    box.body.innerHTML = grid(r.items, "To'plam bo'sh.") + '<p class="ak-note">Stikerni bossangiz joriy suhbatga yuborish so\'raladi.</p>'; watch(box.body);
    const foot = () => { box.foot.hidden = false; box.foot.innerHTML = `${picked?.doc ? `<button type="button" class="tg-btn" data-fav>${fav ? "Sevimlilardan olish" : "Stikerni sevimlilarga"}</button>` : ""}<span class="ak-grow"></span><button type="button" class="tg-btn${installed ? "" : " primary"}" data-install>${installed ? "To'plamni olib tashlash" : "To'plamni qo'shish"}</button>`; };
    foot();
    box.on("click", "[data-doc]", (b) => { box.close(); send(b); })
      .on("click", "[data-install]", async (b) => { b.disabled = true; if (await Sheets.write(installed ? "sticker_remove" : "sticker_add", "", { set: r.set || set }, installed ? "To'plam olib tashlandi" : "To'plam qo'shildi")) { installed = !installed; S.data = null; } foot(); })
      .on("click", "[data-fav]", async (b) => { b.disabled = true; if (await Sheets.write("sticker_fave", "", { doc: picked.doc, on: !fav }, fav ? "Sevimlilardan olindi" : "Sevimlilarga qo'shildi")) { fav = !fav; S.data = null; } foot(); });
  }
  async function fromMessage(peer, msgId) {
    const r = await K.tool("sticker_from", peer, { msgId: Number(msgId) });
    if (!r?.ok) return toast(r?.error || "To'plam topilmadi", "error");
    if (!r.set) return toast("Bu stikerning to'plami yo'q.", "info");
    return pack(r.set, r);
  }

  // ---------- Hikoyalar ----------
  async function stories() {
    const box = K.sheet({ title: "Hikoyalar", sub: "Ko'rganingiz egasiga bildirilmaydi", icon: "story", body: K.loading() });
    const run = async () => {
      const r = await K.tool("stories"); if (!box.open) return;
      box.body.innerHTML = !r?.ok ? K.empty("alert", r?.error || "Yuklanmadi", true) : r.items.length ? `<div class="ak-list">${r.items.map((c) => { P.remember(c); return `<button type="button" class="ap-hit" data-story="${esc(c.id)}"><span class="px-ring${c.unseen ? " new" : ""}">${K.avatar(c.id, c.name, { photo: c.has_photo })}</span><span><b>${esc(c.name)}</b><small>${esc(`${c.count} ta hikoya · ${K.when(c.date)}`)}</small></span></button>`; }).join("")}</div>` : K.empty("story", "Hozir faol hikoya yo'q.");
    };
    box.on("click", "[data-retry]", run).on("click", "[data-story]", (b) => story({ id: b.dataset.story, name: b.querySelector("b").textContent }));
    run();
  }
  async function story({ id, name }) {
    const box = K.sheet({ title: name, icon: "story", cls: "px-story", body: K.loading() });
    const r = await K.tool("story_list", String(id)); if (!box.open) return;
    const rows = r?.items || [];
    if (!rows.length) { box.body.innerHTML = K.empty("story", r?.ok ? "Faol hikoya yo'q." : r?.error || "Yuklanmadi"); return; }
    let at = 0, turn = 0;
    const show = async () => {
      const x = rows[at], mine = ++turn;
      box.sub(`${at + 1}/${rows.length} · ${K.when(x.date)}${x.views ? ` · ${P.num(x.views)} ko'rish` : ""}`);
      box.body.innerHTML = `<div class="px-stage">${K.loading()}</div>${x.text ? `<p class="ak-text">${esc(x.text)}</p>` : ""}`;
      const m = await K.tool("story_media", String(id), { story: x.id });
      if (!box.open || mine !== turn) return;
      const ok = m?.ok && /^data:(?:image|video)\//i.test(m.data || "");
      box.$(".px-stage").innerHTML = !ok ? K.empty("lock", m?.error || "Hikoya ochilmadi") : m.video ? `<video src="${esc(m.data)}" controls autoplay playsinline></video>` : `<img src="${esc(m.data)}" alt="Hikoya">`;
    };
    if (rows.length > 1) { box.foot.hidden = false; box.foot.innerHTML = '<button type="button" class="tg-btn" data-step="-1">Oldingi</button><button type="button" class="tg-btn primary" data-step="1">Keyingi</button>'; }
    box.on("click", "[data-step]", (b) => { at = (at + Number(b.dataset.step) + rows.length) % rows.length; show(); });
    show();
  }

  function init() {
    let timer = null;
    node("accountStickerPanel")?.addEventListener("click", (event) => {
      const b = event.target.closest("button"); if (!b) return;
      if (b.dataset.tab) { S.tab = b.dataset.tab; openPanel(); }
      else if (b.dataset.set) { S.set = b.dataset.set; paint(); }
      else if (b.dataset.pack) { window.AccountChat?.closePopovers?.(); pack(b.dataset.pack); }
      else if (b.dataset.dice) P.queue("dice", { emoji: b.dataset.dice }, `${DICE.find((d) => d[0] === b.dataset.dice)[1]} tashlash`);
      else if (b.dataset.doc) send(b, S.tab === "gifs" ? "gif" : "");
      else if (b.hasAttribute("data-reload")) { S.data = null; openPanel(); }
    });
    node("accountStickerPanel")?.addEventListener("input", (event) => { clearTimeout(timer); const q = event.target.value.trim(); timer = setTimeout(() => find(q), 450); });
  }
  init();
  return { openPanel, pack, fromMessage, stories, story, reset };
})();

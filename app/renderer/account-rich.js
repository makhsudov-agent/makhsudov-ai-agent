"use strict";
/* Boy xabarlar (4.7): harakatli Premium emoji, to'liq so'rovnoma, vazifalar ro'yxati va rasmdagi matn. */
window.AccountRich = (() => {
  const K = window.AccountKit;
  const { esc, ico } = K;
  const chat = () => window.AccountChat || {};
  const bridge = () => chat().bridge || null;
  const state = () => bridge()?.S || {};
  const plus = () => window.AccountPlus || {};
  const sheets = () => window.AccountPlusSheets || {};
  const node = (id) => document.getElementById(id);
  const toast = (text, type = "info") => showToast(text, type);
  const num = (n) => String(Number(n) || 0).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const idOf = (m) => String(m?.msg_id ?? m?.id ?? "");
  const find = (id) => (state().messages || []).find((m) => idOf(m) === String(id));
  const mark = (m) => `${state().currentPeer}:${idOf(m)}`;
  const still = () => document.documentElement.dataset.tgMotion === "off" || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const errorText = (r, text) => toast(r?.error || text, "error");

  // ---------- Premium emoji ----------
  const LIVE = 160; // bir vaqtda saqlanadigan jonli emoji: ortiqchasi yo'q qilinadi
  const files = new Map(), pool = new Map(), wanted = new Set();
  let live = 0, fetchTimer = null, watcher = null;
  const emoji = (id, alt) => `<span class="rx-ce" data-ce="${esc(id)}">${esc(alt || "")}</span>`;

  async function fetchEmoji() {
    fetchTimer = null;
    const ids = [...wanted].slice(0, 60);
    ids.forEach((id) => { wanted.delete(id); files.set(id, null); });
    if (wanted.size) fetchTimer = setTimeout(fetchEmoji, 30);
    const r = await K.tool("emoji_files", "", { docs: ids });
    if (!r?.ok) { ids.forEach((id) => files.delete(id)); return; } // keyingi chizishda yana so'raladi
    ids.forEach((id) => { if (r.items?.[id]) files.set(id, r.items[id]); });
    document.querySelectorAll(".rx-ce.seen:not(.on)").forEach(fill);
  }
  async function build(info) {
    if (info.mime === "application/x-tgsticker") return window.AccountSticker?.element?.(info.key) || null;
    const src = `tgmedia://m/${info.key}`;
    if (info.mime === "video/webm") {
      const el = document.createElement("video");
      el.muted = true; el.loop = true; el.playsInline = true; el.dataset.loop = "1"; el.src = src;
      await new Promise((resolve, reject) => { el.onloadeddata = resolve; el.onerror = reject; });
      return el;
    }
    const el = new Image(); el.alt = ""; el.src = src;
    await el.decode();
    return el;
  }
  function drop(el) { el.destroy?.(); if (el.tagName === "VIDEO") el.removeAttribute("src"); live -= 1; }
  /** Yo'qolgan elementlar qayta ishlatiladi: chat har yangilanganda animatsiya boshidan yuklanmaydi. */
  async function take(id, info) {
    const list = pool.get(id) || pool.set(id, []).get(id);
    const free = list.find((el) => !el.isConnected && !el.busy);
    if (free) { free.busy = true; return free; }
    if (live >= LIVE) {
      for (const [key, all] of pool) {
        const keep = all.filter((el) => el.isConnected || el.busy);
        all.filter((el) => !keep.includes(el)).forEach(drop);
        if (keep.length) pool.set(key, keep); else pool.delete(key);
      }
      if (live >= LIVE) return null; // juda ko'p: qolgani oddiy emoji ko'rinishida
    }
    live += 1;
    try {
      const el = await build(info);
      if (!el) { live -= 1; return null; }
      el.busy = true;
      (pool.get(id) || pool.set(id, []).get(id)).push(el);
      return el;
    } catch { live -= 1; files.set(id, null); return null; }
  }
  async function fill(span) {
    const id = span.dataset.ce;
    if (!files.has(id)) { wanted.add(id); fetchTimer = fetchTimer || setTimeout(fetchEmoji, 30); return; }
    const info = files.get(id);
    if (!info || span.classList.contains("on")) return;
    span.classList.add("on");
    const el = await take(id, info);
    if (!el) return;
    el.busy = false;
    if (!span.isConnected) return;
    span.title = span.title || span.textContent;
    span.setAttribute("role", "img"); span.setAttribute("aria-label", span.textContent);
    span.classList.toggle("tint", !!info.tint);
    span.replaceChildren(el);
    if (el.play && !still()) el.play().catch(() => {});
  }
  function watchEmoji(root) {
    const list = root?.querySelectorAll?.(".rx-ce") || [];
    if (typeof IntersectionObserver !== "function") return;
    if (!watcher) {
      watcher = new IntersectionObserver((entries) => entries.forEach((e) => {
        const el = e.target.firstElementChild;
        if (!e.isIntersecting) return el?.pause?.();
        e.target.classList.add("seen");
        if (!el) return fill(e.target);
        return el.play && !still() ? el.play().catch(() => {}) : undefined;
      }), { rootMargin: "120px" });
    }
    list.forEach((x) => watcher.observe(x));
  }

  // ---------- Reaksiya ----------
  const reactionFace = (r) => (r.d ? emoji(r.d, r.e) : esc(r.e));
  async function reactCustom(msgId, doc) {
    const m = find(msgId), S = state(); if (!m) return;
    const own = (m.reactions || []).find((r) => String(r.d || "") === String(doc)), on = !own?.mine;
    bridge()?.pending?.({ tool: "react_custom", args: { msgId: Number(msgId), doc: String(doc), on }, peer: S.currentPeer, name: S.currentName, accountId: S.accountId }, `${S.currentName}: ${on ? `reaksiya ${own?.e || ""}` : "reaksiyani olib tashlash"}`);
  }

  // ---------- So'rovnoma ----------
  const chosen = new Map(), openNotes = new Set(), wasVoted = new Map();
  const share = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);
  const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const left = (at) => {
    const s = Math.round(at - Date.now() / 1000);
    if (s <= 0) return "yakunlanmoqda";
    return s < 3600 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} qoldi` : s < 86400 ? `${Math.floor(s / 3600)} soat ${Math.floor(s / 60) % 60} daqiqa qoldi` : `${K.when(at)} gacha`;
  };
  function pollView(p) {
    const voted = (p.answers || []).some((a) => a.chosen);
    const results = !!p.closed || (!p.hidden && (voted || !!p.can_view_stats));
    return { voted, results, canVote: !p.closed && !voted, retract: voted && !p.closed && !p.quiz && !p.revoting_disabled };
  }
  function poll(m) {
    const p = m.poll;
    if (!p) return "";
    if (p.protected) return `<div class="tg-poll tg-poll-protected">${ico("lock", "sm")} Maxfiy so'rovnoma: variantlar ko'rsatilmaydi</div>`;
    const id = idOf(m), key = mark(m), v = pollView(p), total = Number(p.total_voters) || 0, multi = !!p.multiple_choice;
    const fresh = v.voted && wasVoted.get(key) === false;
    wasVoted.set(key, v.voted);
    if (wasVoted.size > 600) wasVoted.delete(wasVoted.keys().next().value);
    const pick = v.canVote ? chosen.get(key) || new Set() : new Set();
    let rows = (p.answers || []).map((a, index) => ({ ...a, index }));
    if (p.shuffle && !m.out && !p.closed) rows = rows.sort((a, b) => hash(`${p.id}:${a.index}`) - hash(`${p.id}:${b.index}`));
    const top = Math.max(0, ...rows.map((a) => Number(a.voters) || 0));
    const html = rows.map((a) => {
      const n = Number(a.voters) || 0, pct = share(n, total), text = esc(a.text || `Variant ${a.index + 1}`);
      const state_ = p.quiz && v.results ? (a.correct ? " good" : a.chosen ? " bad" : "") : "";
      const face = v.results || v.voted
        ? `<i class="rx-mark">${a.chosen ? ico(p.quiz && !a.correct && v.results ? "x" : "check", "sm") : p.quiz && a.correct ? ico("check", "sm") : ""}</i>`
        : `<i class="rx-mark empty${multi ? " box" : ""}">${ico("check", "sm")}</i>`;
      return `<button type="button" class="rx-option${a.chosen ? " chosen" : ""}${pick.has(a.index) ? " sel" : ""}${state_}${v.results && n === top && n ? " top" : ""}" data-poll-vote="${a.index}" data-msg-id="${esc(id)}" aria-pressed="${!!(a.chosen || pick.has(a.index))}"${v.canVote ? "" : " disabled"}>
        ${face}<span class="rx-option-text">${text}</span>${v.results ? `<b class="rx-pct" title="${num(n)} ovoz">${pct}%</b><span class="rx-bar"><s style="--p:${total ? Math.max(pct, n ? 2 : 0) : 0}%"></s></span>` : ""}</button>`;
    }).join("");
    const type = p.closed ? "Yakunlangan" : p.quiz ? "Viktorina" : p.public ? "Ochiq so'rovnoma" : "Anonim so'rovnoma";
    const meta = [p.quiz && p.closed ? "Viktorina" : "", p.public && (p.quiz || p.closed) ? "ovozlar ochiq" : "", multi ? "bir nechta tanlov" : "", p.hidden && !p.closed ? "natija yopilganda ko'rinadi" : ""].filter(Boolean).join(" · ");
    const note = p.solution ? `<button type="button" class="rx-chip" data-rx="note" data-msg="${esc(id)}">${ico("bulb", "sm")}Izoh</button>` : "";
    const foot = [
      v.canVote && multi ? `<button type="button" class="rx-vote" data-rx="vote" data-msg="${esc(id)}"${pick.size ? "" : " disabled"}>Ovoz berish${pick.size ? ` (${pick.size})` : ""}</button>` : "",
      p.public && total && v.results ? `<button type="button" class="rx-chip" data-rx="voters" data-msg="${esc(id)}">${ico("users", "sm")}Ovoz berganlar</button>` : "",
      p.open && !p.closed && (p.answers || []).length < 32 ? `<button type="button" class="rx-chip" data-rx="add" data-msg="${esc(id)}">${ico("plus", "sm")}Variant qo'shish</button>` : "",
      v.retract ? `<button type="button" class="rx-chip" data-rx="retract" data-msg="${esc(id)}">${ico("back", "sm")}Ovozni qaytarish</button>` : "",
      m.out && !p.closed ? `<button type="button" class="rx-chip" data-live-action="poll_stop" data-msg-id="${esc(id)}">${ico("stop", "sm")}To'xtatish</button>` : "",
    ].join("");
    return `<div class="tg-poll rx-poll${v.results ? " results" : ""}${fresh ? " fresh" : ""}" data-poll-id="${esc(p.id || id)}" data-raw-emoji>
      <div class="rx-poll-head"><b>${esc(p.question || "So'rovnoma")}</b>${note}</div><small class="rx-poll-type">${type}${meta ? ` · ${meta}` : ""}</small>
      <div class="rx-options">${html || '<span class="tg-poll-meta">Variantlar mavjud emas</span>'}</div>
      ${p.solution ? `<p class="rx-note"${openNotes.has(key) ? "" : " hidden"}>${esc(p.solution)}</p>` : ""}
      <div class="rx-poll-foot"><span>${total ? `${num(total)} kishi ovoz berdi` : p.closed ? "Hech kim ovoz bermagan" : "Hali ovoz yo'q"}${p.close_at && !p.closed ? ` · <em data-rx-close="${esc(p.close_at)}">${left(p.close_at)}</em>` : ""}</span></div>
      ${foot ? `<div class="rx-actions">${foot}</div>` : ""}</div>`;
  }
  function vote(m, options) {
    const S = state(), names = options.map((i) => m.poll.answers[i]?.text || `Variant ${i + 1}`).join(", ").slice(0, 80);
    bridge()?.live?.("poll_vote", { peer: S.currentPeer, msgId: idOf(m), options }, options.length ? `Ovoz: ${names}` : "Ovozni qaytarib olish");
  }
  function choose(m, index, button) {
    const v = pollView(m.poll);
    if (!v.canVote) return undefined;
    if (!m.poll.multiple_choice) return vote(m, [index]);
    const key = mark(m), set = chosen.get(key) || chosen.set(key, new Set()).get(key);
    if (set.has(index)) set.delete(index); else set.add(index);
    button.classList.toggle("sel", set.has(index)); button.setAttribute("aria-pressed", String(set.has(index)));
    const go = button.closest(".rx-poll").querySelector("[data-rx=vote]");
    if (go) { go.disabled = !set.size; go.textContent = `Ovoz berish${set.size ? ` (${set.size})` : ""}`; }
    return undefined;
  }
  function voters(m) {
    const S = state(), peer = String(S.currentPeer), p = m.poll, tabs = [["", "Hammasi", p.total_voters], ...p.answers.map((a, i) => [String(i), a.text, a.voters])].filter(([k, , n]) => k === "" || n > 0);
    const box = K.sheet({ title: "Ovoz berganlar", sub: p.question, icon: "users", cls: "ak-wide", body: `<div class="ak-tabs">${tabs.map(([k, t, n], i) => `<button type="button" class="${i ? "" : "on"}" data-tab="${k}">${esc(String(t).slice(0, 40))} <em>${num(n)}</em></button>`).join("")}</div><div class="ak-list" data-list></div>` });
    let option = "", after = "", turn = 0;
    const load = async (more = false) => {
      const own = ++turn, list = box.$("[data-list]");
      if (!more) { after = ""; list.innerHTML = K.loading(); } else list.querySelector("[data-more]")?.remove();
      const r = await K.tool("poll_votes", peer, { msgId: Number(idOf(m)), limit: 50, ...(option !== "" ? { option: Number(option) } : {}), ...(after ? { after } : {}) });
      if (!box.open || own !== turn) return;
      if (!r?.ok) { list.innerHTML = K.empty("alert", r?.error || "Ro'yxat olinmadi", true); return; }
      after = r.after || "";
      const html = r.items.map((x) => `<button type="button" class="ap-hit" data-chat="${esc(x.id)}">${K.avatar(x.id, x.name, { photo: x.has_photo })}<span><b>${esc(x.name)}</b><small>${esc([option === "" ? (x.options || []).map((i) => p.answers[i]?.text).filter(Boolean).join(", ") : "", K.when(x.date)].filter(Boolean).join(" · "))}</small></span></button>`).join("");
      if (more) list.insertAdjacentHTML("beforeend", html); else list.innerHTML = html || K.empty("users", "Hali hech kim ovoz bermagan.");
      if (after) list.insertAdjacentHTML("beforeend", '<button type="button" class="tg-btn wide" data-more>Yana ko\'rsatish</button>');
    };
    sheets().bindChats?.(box);
    box.on("click", "[data-tab]", (b) => { option = b.dataset.tab; box.root.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b)); load(); })
      .on("click", "[data-more]", () => load(true)).on("click", "[data-retry]", () => load());
    return load();
  }
  /** Bir qatorli savol: matn yoki null. */
  function ask({ title, sub = "", icon = "edit", label, max, ok, many = false }) {
    return new Promise((resolve) => {
      const box = K.sheet({ title, sub, icon, body: `<label class="ak-field"><span>${esc(label)}</span>${many ? `<textarea rows="5" data-autofocus></textarea>` : `<input type="text" maxlength="${max}" autocomplete="off" data-autofocus>`}</label>`,
        foot: `<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-ok>${esc(ok)}</button>`, onClose: (r) => resolve(r || null) });
      const go = () => { const v = box.$("input,textarea").value.trim(); if (!v) return toast("Matn yozing.", "warn"); return box.close(v); };
      box.on("click", "[data-ok]", go).on("keydown", "input", (_n, e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
    });
  }
  /** Shu suhbatga darhol yozadi (tugma bosilishi tasdiq hisoblanadi) va chatni yangilaydi. */
  async function write(tool, args, done) {
    const r = await K.tool(tool, String(state().currentPeer), args, true);
    if (!r?.ok) { errorText(r, "Amal bajarilmadi"); return null; }
    if (done) toast(done, "success");
    bridge()?.poll?.();
    return r;
  }

  // ---------- Vazifalar ro'yxati ----------
  const ticks = new Map(); // "peer:id" -> Map(vazifa -> true/false): hali yuborilmagan belgilar
  function todoFace(m, t, key) {
    const pending = ticks.get(key) || new Map(), items = t.items || [];
    const done = items.filter((x) => (pending.has(x.id) ? pending.get(x.id) : x.done)).length;
    const rows = items.map((x) => {
      const on = pending.has(x.id) ? pending.get(x.id) : !!x.done;
      const by = x.done && !pending.has(x.id) ? [x.by, x.at ? K.when(x.at) : ""].filter(Boolean).join(" · ") : pending.has(x.id) ? "saqlanmagan" : "";
      return `<button type="button" class="rx-task${on ? " done" : ""}${pending.has(x.id) ? " wait" : ""}" data-rx="tick" data-msg="${esc(idOf(m))}" data-item="${esc(x.id)}" role="checkbox" aria-checked="${on}"${t.complete ? "" : " disabled"}><i>${ico("check", "sm")}</i><span><b>${esc(x.text)}</b>${by ? `<small>${esc(by)}</small>` : ""}</span></button>`;
    }).join("");
    return `<div class="rx-todo-head"><span class="rx-todo-icon">${ico("tasks")}</span><span><b>${esc(t.title || "Vazifalar")}</b><small>${done} / ${items.length} bajarildi</small></span></div>
      <div class="rx-progress" role="progressbar" aria-valuenow="${done}" aria-valuemax="${items.length}"><s style="--p:${share(done, items.length)}%"></s></div><div class="rx-tasks">${rows}</div>
      ${pending.size || t.append ? `<div class="rx-actions">${pending.size ? `<button type="button" class="rx-vote" data-rx="save" data-msg="${esc(idOf(m))}">Saqlash (${pending.size})</button><button type="button" class="rx-chip" data-rx="undo" data-msg="${esc(idOf(m))}">Bekor</button>` : ""}${t.append && items.length < 30 ? `<button type="button" class="rx-chip" data-rx="task" data-msg="${esc(idOf(m))}">${ico("plus", "sm")}Vazifa qo'shish</button>` : ""}</div>` : ""}`;
  }
  function todo(m) {
    if (!m.todo) return "";
    if (m.todo.protected) return `<div class="tg-poll tg-poll-protected">${ico("lock", "sm")} Maxfiy vazifalar ro'yxati</div>`;
    return `<div class="rx-todo" data-todo="${esc(idOf(m))}" data-raw-emoji>${todoFace(m, m.todo, mark(m))}</div>`;
  }
  const paintTodo = (m) => { const box = node("accountMessages")?.querySelector(`[data-todo="${CSS.escape(idOf(m))}"]`); if (box) box.innerHTML = todoFace(m, m.todo, mark(m)); };
  function tick(m, id) {
    const item = m.todo.items.find((x) => x.id === id), key = mark(m); if (!item) return;
    const map = ticks.get(key) || ticks.set(key, new Map()).get(key);
    if (map.has(id)) map.delete(id); else map.set(id, !item.done);
    if (!map.size) ticks.delete(key);
    paintTodo(m);
  }
  async function saveTicks(m, button) {
    const key = mark(m), map = ticks.get(key); if (!map) return;
    button.disabled = true;
    for (const on of [true, false]) {
      const items = [...map].filter(([, v]) => v === on).map(([id]) => id);
      if (!items.length) continue;
      const r = await write("todo_mark", { msgId: Number(idOf(m)), items, on });
      if (!r) { button.disabled = false; return; }
      items.forEach((id) => { map.delete(id); const x = m.todo.items.find((i) => i.id === id); if (x) { x.done = on; if (on) { x.by = ""; x.at = Math.floor(Date.now() / 1000); } } });
    }
    ticks.delete(key); toast("Vazifalar saqlandi", "success"); paintTodo(m);
  }

  // ---------- Yaratish oynalari ----------
  const CLOSE = [[0, "Muddatsiz"], [60, "1 daqiqa"], [300, "5 daqiqa"], [600, "10 daqiqa"], [3600, "1 soat"], [86400, "1 kun"], [604800, "1 hafta"], [2592000, "30 kun"]];
  function target() {
    const S = state();
    if (S.mode !== "telegram" || !S.currentPeer) { toast("Avval suhbatni tanlang.", "warn"); return null; }
    chat().closePopovers?.();
    let at = 0;
    try { at = new Date(node("accountScheduleInput")?.value || 0).getTime() || 0; } catch { /* vaqt yo'q */ }
    if (at && at < Date.now() + 30000) { at = 0; toast("Rejalashtirilgan vaqt o'tib ketgan: darhol yuboriladi."); }
    const args = { ...(plus().compose?.({ text: "", replyTo: Number(S.replyTo) || 0, scheduleAt: at, files: true })?.args || (S.replyTo ? { replyTo: Number(S.replyTo) } : {})) };
    delete args.text;
    return { peer: String(S.currentPeer), name: S.currentName, args, when: args.schedule ? `Yuboriladi: ${K.when(args.schedule)}` : args.whenOnline ? "Onlayn bo'lganda yuboriladi" : "", d: bridge()?.dialog?.() || {} };
  }
  /** O'zi ko'payadigan qatorlar: oxirgisi to'lsa yangisi ochiladi, Enter keyingisiga o'tadi. */
  function rowsEditor(box, { max, length, placeholder, lead = () => "" }) {
    const list = box.$("[data-rows]");
    const html = () => `<div class="rx-row">${lead()}<input type="text" maxlength="${length}" placeholder="${esc(placeholder)}" autocomplete="off"><button type="button" class="tg-icon-btn" data-drop title="Olib tashlash" aria-label="Olib tashlash">${ico("x", "sm")}</button></div>`;
    const all = () => [...list.children];
    const grow = () => { const rows = all(); if (rows.length < max && (!rows.length || rows[rows.length - 1].querySelector("input[type=text]").value.trim())) list.insertAdjacentHTML("beforeend", html()); box.$("[data-left]").textContent = `${all().filter((r) => r.querySelector("input[type=text]").value.trim()).length} / ${max}`; };
    list.addEventListener("input", grow);
    list.addEventListener("paste", (e) => { // bir nechta qator qo'yilsa har biri alohida bo'ladi
      const parts = (e.clipboardData?.getData("text") || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      if (parts.length < 2) return;
      e.preventDefault();
      let row = e.target.closest(".rx-row");
      parts.forEach((x) => { if (!row) return; row.querySelector("input[type=text]").value = x.slice(0, length); grow(); row = row.nextElementSibling; });
    });
    list.addEventListener("keydown", (e) => {
      const row = e.target.closest(".rx-row"); if (!row || e.target.type !== "text") return;
      if (e.key === "Enter") { e.preventDefault(); grow(); row.nextElementSibling?.querySelector("input[type=text]").focus(); }
      if (e.key === "Backspace" && !e.target.value && all().length > 2) { e.preventDefault(); const to = row.previousElementSibling || row.nextElementSibling; row.remove(); grow(); to?.querySelector("input[type=text]").focus(); }
    });
    list.addEventListener("click", (e) => { const b = e.target.closest("[data-drop]"); if (!b) return; const row = b.closest(".rx-row"); if (all().length > 2) row.remove(); else row.querySelector("input[type=text]").value = ""; grow(); });
    list.innerHTML = html() + html(); grow();
    return { rows: () => all().map((r) => ({ text: r.querySelector("input[type=text]").value.trim(), row: r })).filter((x) => x.text) };
  }
  async function deliver(box, tool, to, args, done) {
    const button = box.$("[data-go]");
    button.disabled = true;
    const r = await K.tool(tool, to.peer, { ...args, ...to.args }, true);
    if (!r?.ok) { button.disabled = false; return errorText(r, "Yuborilmadi"); }
    box.close();
    if (String(state().currentPeer) === to.peer) bridge()?.taken?.("");
    toast(r.scheduled ? "Rejalashtirildi" : done, "success");
    return bridge()?.poll?.();
  }
  const foot = (to) => `<small class="ak-grow">${esc(to.when || `Kimga: ${to.name}`)}</small><button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-go>${ico("send", "sm")} ${to.when ? "Rejalashtirish" : "Yuborish"}</button>`;

  function openPoll() {
    const to = target(); if (!to) return;
    const channel = to.d.is_channel && !to.d.is_group, sw = sheets().check;
    const box = K.sheet({ title: "Yangi so'rovnoma", sub: to.name, icon: "chart", cls: "ak-wide rx-compose", foot: foot(to), body: `
      <div class="ak-seg rx-kind"><button type="button" class="on" data-kind="poll">${ico("chart", "sm")}So'rovnoma</button><button type="button" data-kind="quiz">${ico("target", "sm")}Viktorina</button></div>
      <label class="ak-field"><span>Savol</span><textarea rows="2" maxlength="255" data-question data-autofocus placeholder="Nimani so'raysiz?"></textarea></label>
      <div class="ak-field"><span>Variantlar <em data-left></em></span><div class="rx-rows" data-rows></div></div>
      <label class="ak-field" data-quiz hidden><span>To'g'ri javob izohi (ixtiyoriy)</span><input type="text" maxlength="200" data-why placeholder="Ovoz bergandan keyin ko'rinadi"></label>
      <div class="rx-set">${channel ? "" : sw("data-s=\"publicVoters\"", "Kim ovoz bergani ko'rinsin", "O'chiq bo'lsa so'rovnoma anonim")}${sw("data-s=\"multiple\"", "Bir nechta variant tanlash")}
        <div data-poll>${sw("data-s=\"openAnswers\"", "Boshqalar variant qo'sha olsin")}</div>${sw("data-s=\"noRevote\"", "Ovozni qaytarib bo'lmasin")}${sw("data-s=\"shuffle\"", "Variantlar tartibi aralash", "Har kimga boshqacha tartibda ko'rinadi")}
        <label class="rx-line"><span>Qachon yopilsin</span><select data-close>${CLOSE.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
        <div data-hide hidden>${sw("data-s=\"hideResults\"", "Natija yopilguncha yashirin")}</div></div>` });
    const rows = rowsEditor(box, { max: 12, length: 100, placeholder: "Variant", lead: () => '<label class="rx-right" title="To\'g\'ri javob"><input type="checkbox" data-right aria-label="To\'g\'ri javob"><i></i></label>' });
    let quiz = false;
    const s = (name) => !!box.$(`[data-s="${name}"]`)?.checked;
    box.on("click", "[data-kind]", (b) => {
      quiz = b.dataset.kind === "quiz";
      box.root.querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("on", x === b));
      box.root.classList.toggle("quiz", quiz); box.$("[data-quiz]").hidden = !quiz; box.$("[data-poll]").hidden = quiz;
    }).on("change", "[data-right]", (n) => { if (n.checked && !s("multiple")) box.root.querySelectorAll("[data-right]").forEach((x) => { if (x !== n) x.checked = false; }); })
      .on("change", "[data-close]", (n) => { box.$("[data-hide]").hidden = n.value === "0"; })
      .on("click", "[data-go]", () => {
        const question = box.$("[data-question]").value.trim(), list = rows.rows(), closeIn = Number(box.$("[data-close]").value);
        const correct = list.flatMap((x, i) => (x.row.querySelector("[data-right]").checked ? [i] : []));
        if (!question) return toast("Savolni yozing.", "warn");
        if (list.length < 2) return toast("Kamida 2 ta variant yozing.", "warn");
        if (quiz && !correct.length) return toast("To'g'ri javobni belgilang.", "warn");
        return deliver(box, "poll_send", to, {
          question, options: list.map((x) => x.text), quiz, multiple: s("multiple"), publicVoters: s("publicVoters"), openAnswers: !quiz && s("openAnswers"), noRevote: s("noRevote"), shuffle: s("shuffle"),
          closeIn, hideResults: closeIn > 0 && s("hideResults"), ...(quiz ? { correct, explanation: box.$("[data-why]").value.trim() } : {}),
        }, quiz ? "Viktorina yuborildi" : "So'rovnoma yuborildi");
      });
  }
  function openTodo() {
    const to = target(); if (!to) return;
    if (to.d.is_channel && !to.d.is_group) return toast("Kanalga vazifalar ro'yxati yuborib bo'lmaydi.", "warn");
    const sw = sheets().check;
    const box = K.sheet({ title: "Vazifalar ro'yxati", sub: to.name, icon: "tasks", cls: "ak-wide rx-compose", foot: foot(to), body: `
      <label class="ak-field"><span>Nomi</span><input type="text" maxlength="255" data-title data-autofocus autocomplete="off" placeholder="Masalan: Bugungi ishlar"></label>
      <div class="ak-field"><span>Vazifalar <em data-left></em></span><div class="rx-rows" data-rows></div></div>
      <div class="rx-set">${sw("data-s=\"complete\"", "Boshqalar ham belgilay olsin", "", true)}${sw("data-s=\"append\"", "Boshqalar vazifa qo'sha olsin")}</div>
      <p class="ak-note">Telegram bu turdagi xabarni yuborishni faqat Premium hisobga ruxsat beradi. Ko'rish hammaga ochiq.</p>` });
    const rows = rowsEditor(box, { max: 30, length: 200, placeholder: "Vazifa" });
    box.on("click", "[data-go]", () => {
      const title = box.$("[data-title]").value.trim(), items = rows.rows().map((x) => x.text);
      if (!title) return toast("Ro'yxat nomini yozing.", "warn");
      if (!items.length) return toast("Kamida bitta vazifa yozing.", "warn");
      return deliver(box, "todo_send", to, { title, items, append: !!box.$("[data-s=append]").checked, complete: !!box.$("[data-s=complete]").checked }, "Vazifalar yuborildi");
    });
    return undefined;
  }

  // ---------- Rasmdagi matn (shu kompyuterda o'qiladi) ----------
  async function readPhoto(peer, m) {
    const box = K.sheet({ title: "Rasmdagi matn", sub: "Shu kompyuterda o'qiladi, rasm hech qayerga yuborilmaydi", icon: "doc", cls: "ak-wide rx-over", body: K.loading("Matn o'qilmoqda...") });
    const run = async () => {
      box.body.innerHTML = K.loading("Matn o'qilmoqda..."); box.foot.hidden = true;
      const r = await K.tool("photo_text", String(peer), { msgId: Number(idOf(m)) });
      if (!box.open) return;
      const items = (r?.items || []).filter((x) => x.text);
      if (!r?.ok || !items.length) { box.body.innerHTML = K.empty(r?.ok ? "image" : "alert", r?.ok ? "Rasmda o'qiladigan matn topilmadi." : r?.error || "Matn o'qilmadi", !r?.ok); return; }
      const NAMES = { latn: "Lotin", cyrl: "Kirill" };
      box.body.innerHTML = `${items.length > 1 ? `<div class="ak-tabs">${items.map((x, i) => `<button type="button" class="${i ? "" : "on"}" data-v="${i}">${NAMES[x.script] || esc(x.lang)}</button>`).join("")}</div>` : ""}<textarea class="px-edit rx-ocr" rows="14" spellcheck="false" aria-label="O'qilgan matn">${esc(items[0].text)}</textarea><p class="ak-note">Avtomatik o'qilgan: muhim raqam va ismlarni rasm bilan solishtiring.</p>`;
      box.foot.hidden = false;
      box.foot.innerHTML = '<button type="button" class="tg-btn" data-put>Xabarga qo\'yish</button><button type="button" class="tg-btn primary" data-copy>Nusxalash</button>';
      box.items = items;
    };
    box.on("click", "[data-v]", (b) => { box.root.querySelectorAll("[data-v]").forEach((x) => x.classList.toggle("on", x === b)); box.$("textarea").value = box.items[Number(b.dataset.v)].text; })
      .on("click", "[data-copy]", () => chat().copyText?.(box.$("textarea").value))
      .on("click", "[data-put]", () => { const text = box.$("textarea").value.trim(); box.close(); window.AccountViewer?.close?.(); bridge()?.insert?.(text); })
      .on("click", "[data-retry]", run);
    return run();
  }

  // ---------- Bosish, menyu va yangilanish ----------
  function click(event) {
    const react = event.target.closest?.("[data-react-doc]");
    if (react) { reactCustom(react.dataset.msgId, react.dataset.reactDoc); return true; }
    const option = event.target.closest?.("[data-poll-vote]");
    if (option) { const m = find(option.dataset.msgId); if (m?.poll) choose(m, Number(option.dataset.pollVote), option); return true; }
    const b = event.target.closest?.("[data-rx]"); if (!b) return false;
    const m = find(b.dataset.msg), act = b.dataset.rx; if (!m) return true;
    if (act === "vote") vote(m, [...(chosen.get(mark(m)) || [])].sort((x, y) => x - y));
    else if (act === "retract") vote(m, []);
    else if (act === "voters") voters(m);
    else if (act === "add") ask({ title: "Variant qo'shish", sub: m.poll.question, icon: "plus", label: "Yangi variant", max: 100, ok: "Qo'shish" }).then((text) => text && write("poll_add", { msgId: Number(idOf(m)), text }, "Variant qo'shildi"));
    else if (act === "note") { const key = mark(m), p = b.closest(".rx-poll").querySelector(".rx-note"); p.hidden = !p.hidden; if (p.hidden) openNotes.delete(key); else openNotes.add(key); }
    else if (act === "tick") tick(m, Number(b.dataset.item));
    else if (act === "save") saveTicks(m, b);
    else if (act === "undo") { ticks.delete(mark(m)); paintTodo(m); }
    else if (act === "task") ask({ title: "Vazifa qo'shish", sub: m.todo.title, icon: "plus", label: "Har bir vazifa yangi qatorda", ok: "Qo'shish", many: true }).then((text) => text && write("todo_add", { msgId: Number(idOf(m)), items: text.split(/\r?\n/).map((x) => x.trim().slice(0, 200)).filter(Boolean).slice(0, 30 - m.todo.items.length) }, "Vazifa qo'shildi"));
    return true;
  }
  function contextItems(m) {
    const d = bridge()?.dialog?.() || {}, prot = bridge()?.isProtected?.(m), kind = String(m.media_kind || "").toLowerCase();
    return [
      kind === "rasm" && !prot ? ["rx-photo", "doc", "Rasmdagi matnni o'qish"] : null,
      d.is_channel && !d.is_group && (d.admin || d.creator) && !m.scheduled && window.AccountStats ? ["rx-stats", "trend", "Post statistikasi"] : null,
    ].filter(Boolean);
  }
  function messageAction(action, m) {
    const S = state();
    if (action === "rx-photo") readPhoto(S.currentPeer, m);
    else if (action === "rx-stats") window.AccountStats?.post(String(S.currentPeer), m, S.currentName);
    else return false;
    return true;
  }
  /** Imzoga qo'shiladi: bular o'zgarsa xabar qayta chiziladi. */
  const signature = (m) => [m.todo ? JSON.stringify(m.todo) : "", (m.reactions || []).map((r) => r.d || "").join(",")].join("\u0003");
  let clockTimer = null;
  function countdown() {
    const list = document.querySelectorAll("[data-rx-close]");
    if (!list.length) { clearInterval(clockTimer); clockTimer = null; return; }
    list.forEach((x) => {
      const at = Number(x.dataset.rxClose); x.textContent = left(at);
      if (at <= Date.now() / 1000 && !x.dataset.asked) { x.dataset.asked = "1"; setTimeout(() => bridge()?.poll?.(), 2500); }
    });
  }
  function rendered() {
    const box = node("accountMessages"); if (!box) return;
    watcher?.disconnect(); watchEmoji(box);
    if (!clockTimer && box.querySelector?.("[data-rx-close]")) clockTimer = setInterval(countdown, 1000);
  }
  function reset() { chosen.clear(); ticks.clear(); openNotes.clear(); wasVoted.clear(); }

  return { emoji, watchEmoji, reactionFace, poll, todo, openPoll, openTodo, readPhoto, click, contextItems, messageAction, signature, rendered, reset, ask, num, pollView };
})();

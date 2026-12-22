/* E'tibor markazi: javob kutayotgan suhbatlar, qaytarilmagan qo'ng'iroqlar, eslatmalar.
   AI oynalari: suhbatdan savol so'rash va javob variantlari. Hech narsa o'zi yuborilmaydi. */
window.AccountFocus = (() => {
  const K = window.AccountKit;
  const { esc, ico, when, store } = K;
  const DAY = 86400;
  const LIMIT_DAYS = 30;          // bundan eski suhbat «javob kutmoqda» ro'yxatiga kirmaydi
  const CALL_DAYS = 14;
  const SILENT_HOURS = 24;        // men yozganimdan keyin shuncha jim tursa «javob kelmadi»
  const REFRESH_MS = 180000;
  const TICK_MS = 20000;
  const TELEGRAM_SERVICE = "777000";
  const LEVEL = { high: ["Shoshilinch", "high"], mid: ["O'rtacha", "mid"], low: ["Shart emas", "low"] };
  const rank = { high: 0, mid: 1, low: 3 };

  const F = { dialogs: [], calls: [], loadedAt: 0, error: "", callError: "", ai: new Map(), aiBusy: false, tab: "waiting", box: null, busy: null, firing: false };
  const chat = () => window.AccountChat || {};
  const toast = (text, type = "info") => showToast(text, type);
  const nowSec = () => Math.floor(Date.now() / 1000);

  // ---------- Hisob-kitob (DOMsiz, sinovdan o'tadi) ----------
  const person = (d) => !!d.is_user && !d.is_bot && !d.is_self && !d.archived && String(d.id) !== TELEGRAM_SERVICE && Number(d.date) > 0;
  const isCall = (d) => /qo'ng'iroq/i.test(String(d.last_kind || "")) && !d.last;
  /** Oxirgi so'z suhbatdoshda qolgan shaxsiy chatlar. done = {peer: ko'rib chiqilgan xabar vaqti}. */
  function waiting(dialogs, done = {}, now = nowSec()) {
    return dialogs.filter((d) => person(d) && !d.last_out && !isCall(d) && now - d.date <= LIMIT_DAYS * DAY && Number(done[d.id]) !== Number(d.date))
      .sort((a, b) => a.date - b.date);
  }
  /** Men yozganman, lekin bir kundan beri javob yo'q. */
  function silent(dialogs, done = {}, now = nowSec()) {
    return dialogs.filter((d) => person(d) && d.last_out && !isCall(d) && now - d.date >= SILENT_HOURS * 3600 && now - d.date <= LIMIT_DAYS * DAY && Number(done[d.id]) !== Number(d.date))
      .sort((a, b) => b.date - a.date);
  }
  /** Har bir odamdan qaytarilmagan qo'ng'iroq: undan keyin gaplashilgan yoki men qo'ng'iroq qilgan bo'lsa chiqmaydi. */
  function missedCalls(calls, done = {}, now = nowSec()) {
    const closed = new Set(); const found = new Map();
    for (const c of [...calls].sort((a, b) => b.date - a.date)) {
      const id = String(c.peer);
      if (c.out || c.outcome === "done") { closed.add(id); continue; }
      if (c.outcome !== "missed" || closed.has(id) || now - c.date > CALL_DAYS * DAY) continue;
      const row = found.get(id);
      if (row) row.count += 1; else found.set(id, { ...c, count: 1 });
    }
    return [...found.values()].filter((c) => Number(done[`call:${c.peer}`]) !== Number(c.date));
  }
  const due = (rows, now = Date.now()) => rows.filter((r) => r.at <= now);
  /** Eslatma «javob kelmasa» turida va suhbatdosh allaqachon yozgan bo'lsa keraksiz. */
  function answered(reminder, dialogs) {
    if (!reminder.unlessReply) return false;
    const d = dialogs.find((x) => String(x.id) === String(reminder.peer));
    return !!d && !d.last_out && d.date * 1000 > reminder.created;
  }
  function presets(now = new Date()) {
    const at = (days, hour) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.getTime(); };
    const rows = [["1 soatdan keyin", now.getTime() + 3600000], ["3 soatdan keyin", now.getTime() + 3 * 3600000]];
    if (at(0, 18) - now.getTime() > 1800000) rows.push(["Bugun 18:00", at(0, 18)]);
    rows.push(["Ertaga 09:00", at(1, 9)]);
    const monday = (8 - now.getDay()) % 7 || 7;
    if (monday > 1) rows.push(["Dushanba 09:00", at(monday, 9)]);
    return rows;
  }
  function ago(sec, now = nowSec()) {
    const s = Math.max(0, now - Number(sec));
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} daqiqa`;
    if (s < DAY) return `${Math.round(s / 3600)} soat`;
    return `${Math.round(s / DAY)} kun`;
  }

  // ---------- Saqlash ----------
  const doneMap = () => { const v = store.get("focus.done", {}); return v && typeof v === "object" ? v : {}; };
  function markDone(key, date) {
    const map = doneMap(); map[key] = date;
    const keys = Object.keys(map);
    if (keys.length > 400) keys.sort((a, b) => map[a] - map[b]).slice(0, keys.length - 400).forEach((k) => delete map[k]);
    if (!store.set("focus.done", map)) toast("Saqlanmadi: xotira to'lgan", "error");
    badge();
  }
  const reminders = () => { const v = store.get("focus.reminders", []); return (Array.isArray(v) ? v : []).filter((r) => r && r.id && r.peer && Number(r.at) > 0).sort((a, b) => a.at - b.at); };
  const saveReminders = (rows) => { const ok = store.set("focus.reminders", rows.slice(0, 200)); if (!ok) toast("Eslatma saqlanmadi: xotira to'lgan", "error"); badge(); return ok; };
  const patchReminder = (id, patch) => saveReminders(reminders().map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const dropReminder = (id) => saveReminders(reminders().filter((r) => r.id !== id));

  // ---------- Ma'lumot ----------
  async function loadDialogs() {
    const r = await K.request("/api/account", { action: "dialogs", limit: 100 });
    if (r?.ok) { F.dialogs = r.dialogs || []; F.error = ""; } else F.error = r?.error || "Suhbatlar olinmadi";
    return !!r?.ok;
  }
  function refresh() {
    if (F.busy) return F.busy;
    const accountId = chat().accountId?.() || "primary";
    if (F.accountId !== accountId) {
      F.accountId = accountId; F.dialogs = []; F.calls = []; F.ai = new Map(); F.loadedAt = 0; F.callError = "";
    }
    F.busy = (async () => {
      const [, calls] = await Promise.all([loadDialogs(), K.calls("history", { limit: 50 })]);
      if (calls?.ok) { F.calls = calls.calls || []; F.callError = ""; }
      else { F.calls = []; F.callError = calls?.error || "Qo'ng'iroqlar olinmadi"; }
      F.loadedAt = Date.now();
    })().finally(() => { F.busy = null; badge(); if (F.box?.open) paint(); });
    return F.busy;
  }
  function lists() {
    const done = doneMap();
    const wait = waiting(F.dialogs, done).map((d) => { const a = F.ai.get(String(d.id)); return { ...d, ai: a && a.date === d.date ? a : null }; });
    wait.sort((a, b) => (rank[a.ai?.level] ?? 2) - (rank[b.ai?.level] ?? 2) || a.date - b.date);
    return { waiting: wait, calls: missedCalls(F.calls, done), silent: silent(F.dialogs, done), reminders: reminders() };
  }
  function badge() {
    const node = document.getElementById("accountFocusBadge");
    if (!node) return;
    const L = lists();
    const n = L.waiting.length + L.calls.length + due(L.reminders).length;
    node.textContent = n > 99 ? "99+" : String(n);
    node.hidden = !n;
  }

  // ---------- Markaz oynasi ----------
  const act = (name, i, icon, label, cls = "") => `<button type="button" class="tg-icon-btn ${cls}" data-do="${name}" data-i="${i}" title="${esc(label)}" aria-label="${esc(label)}">${ico(icon)}</button>`;
  function row({ i, peer, name, side, text, extra = "", actions, tone = "" }) {
    return `<div class="fc-item ${tone}"><button type="button" class="fc-main" data-do="open" data-i="${i}" title="Chatni ochish">${K.avatar(peer, name)}<span><b>${esc(name)}</b><small>${text}</small>${extra}</span></button><div class="fc-side"><time>${esc(side)}</time><div>${actions}</div></div></div>`;
  }
  const preview = (d) => esc((d.last || (d.last_kind ? `[${d.last_kind}]` : "")).replace(/\s+/g, " ").slice(0, 160));
  function aiLine(a) {
    if (!a) return "";
    const [label, cls] = LEVEL[a.level];
    return `<em class="fc-ai"><i class="fc-level ${cls}">${label}</i>${esc(a.topic)}${a.next ? ` <span>Keyingi qadam: ${esc(a.next)}</span>` : ""}</em>`;
  }
  const VIEWS = {
    waiting: {
      empty: ["check", "Hammaga javob berilgan"],
      head: (rows) => `<div class="fc-tools"><p>Oxirgi xabar suhbatdoshdan, siz hali javob yozmagansiz.</p><button type="button" class="tg-btn" data-triage ${F.aiBusy || !rows.length ? "disabled" : ""}>${F.aiBusy ? '<span class="tg-spinner"></span>Saralanmoqda...' : `${ico("spark", "sm")}AI bilan saralash`}</button></div>`,
      row: (d, i) => row({ i, peer: d.id, name: d.name, side: ago(d.date), text: preview(d), extra: aiLine(d.ai), tone: d.ai?.level || "", actions: act("reply", i, "spark", "AI javob variantlari") + act("remind", i, "clock", "Keyinroq eslatish") + act("done", i, "check", "Javob shart emas") }),
    },
    calls: {
      empty: ["phone", "Qaytarilmagan qo'ng'iroq yo'q"],
      row: (c, i) => row({ i, peer: c.peer, name: c.name, side: when(c.date), text: `${c.video ? "Video qo'ng'iroq" : "Qo'ng'iroq"}ga javob berilmagan${c.count > 1 ? ` (${c.count} marta)` : ""}`, actions: act("dial", i, "phone", "Qayta qo'ng'iroq qilish") + act("remind", i, "clock", "Keyinroq eslatish") + act("done", i, "check", "Ro'yxatdan olish") }),
    },
    silent: {
      empty: ["inbox", "Javobsiz qolgan xabaringiz yo'q"],
      head: () => '<div class="fc-tools"><p>Siz yozgansiz, bir kundan beri javob kelmagan.</p></div>',
      row: (d, i) => row({ i, peer: d.id, name: d.name, side: ago(d.date), text: `Siz: ${preview(d)}`, actions: act("remind", i, "clock", "Javob kelmasa eslatish") + act("done", i, "check", "Ro'yxatdan olish") }),
    },
    reminders: {
      empty: ["clock", "Eslatma yo'q. Xabar ustida o'ng tugmani bosib, «Eslatma qo'yish»ni tanlang."],
      row: (r, i) => row({ i, peer: r.peer, name: r.name, side: when(r.at / 1000), tone: r.at <= Date.now() ? "high" : "", text: esc(r.note || r.text || (r.kind === "call" ? "Qayta qo'ng'iroq qilish" : "Suhbatga qaytish")), extra: r.at <= Date.now() ? '<em class="fc-ai"><i class="fc-level high">Vaqti keldi</i></em>' : r.unlessReply ? '<em class="fc-ai">Faqat javob kelmasa eslatadi</em>' : "", actions: (r.kind === "call" ? act("dial", i, "phone", "Qo'ng'iroq qilish") : "") + act("remind", i, "clock", "Vaqtini o'zgartirish") + act("done", i, "check", "Bajarildi") }),
    },
  };
  const TABS = [["waiting", "Javob kutmoqda"], ["calls", "Qo'ng'iroqlar"], ["silent", "Javob kelmagan"], ["reminders", "Eslatmalar"]];

  function paint() {
    const box = F.box;
    if (!box?.open) return;
    const L = lists(); const V = VIEWS[F.tab]; const rows = L[F.tab];
    F.rows = rows;
    const error = F.tab === "calls" ? F.callError : F.tab === "reminders" ? "" : F.error;
    const tabs = TABS.map(([id, label]) => `<button type="button" data-tab="${id}" class="${id === F.tab ? "on" : ""}">${label}${L[id].length ? ` <em>${L[id].length}</em>` : ""}</button>`).join("");
    const body = rows.length ? `<div class="fc-list">${rows.map(V.row).join("")}</div>`
      : error ? K.empty("alert", error, true) : !F.loadedAt && F.tab !== "reminders" ? K.loading() : K.empty(V.empty[0], V.empty[1]);
    const html = `<div class="ak-tabs">${tabs}</div>${V.head?.(rows) || ""}${body}`;
    if (F.painted === html && box.body.childElementCount) return;
    F.painted = html;
    box.body.innerHTML = html;
  }
  function openChat(peer, name) {
    if (typeof switchView === "function") switchView("account");
    chat().setMode?.("telegram");
    return chat().openDialog?.(String(peer), name);
  }

  function open(tab = "") {
    if (F.box?.open) { if (tab) { F.tab = tab; paint(); } return F.box; }
    if (tab) F.tab = tab;
    F.painted = "";
    const box = F.box = K.sheet({ title: "E'tibor markazi", sub: "Javob, qo'ng'iroq va eslatmalar bir joyda", icon: "target", cls: "ak-wide fc-sheet", body: K.loading() });
    box.on("click", "[data-tab]", (b) => { F.tab = b.dataset.tab; paint(); });
    box.on("click", "[data-retry]", () => { box.body.innerHTML = K.loading(); F.painted = ""; refresh(); });
    box.on("click", "[data-triage]", triage);
    box.on("click", "[data-do]", (b) => perform(b.dataset.do, F.rows?.[b.dataset.i]));
    paint();
    if (Date.now() - F.loadedAt > 15000) refresh();
    return box;
  }
  async function perform(name, item) {
    if (!item) return undefined;
    const peer = String(item.peer ?? item.id); const tab = F.tab;
    if (tab === "reminders") {
      if (name === "done") { dropReminder(item.id); return paint(); }
      if (name === "remind") return remind({ ...item }, item.id);
    }
    if (name === "done") { markDone(tab === "calls" ? `call:${peer}` : peer, item.date); return paint(); }
    if (name === "remind") return remind({ peer, name: item.name, kind: tab === "calls" ? "call" : "chat", text: item.last || "", unlessReply: tab === "silent" });
    F.box?.close();
    if (name === "dial") return window.AccountCalls?.dial({ peer, name: item.name, video: !!item.video });
    await openChat(peer, item.name);
    if (name === "reply") return variants();
    if (tab === "reminders" && item.msgId) return chat().jumpToMessage?.(item.msgId);
    return undefined;
  }
  async function triage() {
    if (F.aiBusy) return;
    const rows = waiting(F.dialogs, doneMap()).slice(-12);
    if (!rows.length) return;
    F.aiBusy = true; paint();
    const r = await K.request("/api/account", { action: "assist", mode: "triage", args: { peers: rows.map((d) => String(d.id)) } });
    F.aiBusy = false;
    if (r?.ok) (r.items || []).forEach((x) => { const d = rows.find((v) => String(v.id) === x.id); if (d && LEVEL[x.level]) F.ai.set(x.id, { ...x, date: d.date }); });
    else toast(r?.error || "AI saralay olmadi", "error");
    if (r?.failed) toast(`${r.failed} ta suhbat o'qilmadi`, "warn");
    paint();
  }

  // ---------- Eslatmalar ----------
  const local = (ms) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  function remind({ peer, name = "", kind = "chat", msgId = "", text = "", note = "", unlessReply = false }, editId = "") {
    if (!peer) return toast("Avval suhbatni tanlang.", "warn");
    const box = K.sheet({
      title: editId ? "Eslatma vaqtini o'zgartirish" : "Eslatma qo'yish", sub: name, icon: "clock", cls: "ak-confirm",
      body: `<div class="ak-form"><div class="ak-chips">${presets().map(([label, at]) => `<button type="button" data-at="${at}">${esc(label)}</button>`).join("")}</div>
        <label class="ak-field"><span>Aniq vaqt</span><input type="datetime-local" data-when min="${local(Date.now())}" value="${local(Date.now() + 3600000)}"></label>
        <label class="ak-field"><span>Izoh (ixtiyoriy, faqat shu kompyuterda)</span><input maxlength="200" data-note value="${esc(note)}" placeholder="${esc(kind === "call" ? "Qayta qo'ng'iroq qilish" : "Masalan: narxni aniqlashtirish")}"></label>
        ${kind === "call" ? "" : `<label class="ak-switch"><input type="checkbox" data-unless${unlessReply ? " checked" : ""}><span><b>Faqat javob kelmasa eslat</b><small>Suhbatdosh oldinroq yozsa, eslatma o'zi o'chadi</small></span></label>`}
        <p class="ak-note">Eslatma ilova ishlab turganda (oyna yopiq, lekin tray'da bo'lsa ham) chiqadi. Ilova yopiq bo'lsa, keyingi ochilishda ko'rinadi.</p></div>`,
      foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-save>Saqlash</button>',
    });
    const save = (at) => {
      if (!Number.isFinite(at) || at < Date.now() - 60000) return toast("Kelajakdagi vaqtni tanlang.", "warn");
      const item = { id: editId || `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, peer: String(peer), name: String(name).slice(0, 80), kind, msgId: String(msgId || ""), text: String(text || "").replace(/\s+/g, " ").slice(0, 160), note: String(box.$("[data-note]")?.value || "").trim().slice(0, 200), unlessReply: !!box.$("[data-unless]")?.checked, at, created: Date.now(), fired: false };
      if (!saveReminders([...reminders().filter((r) => r.id !== item.id), item])) return undefined;
      box.close(); toast(`Eslatma: ${when(at / 1000)}`, "success"); paint();
      return undefined;
    };
    box.on("click", "[data-at]", (b) => save(Number(b.dataset.at)));
    box.on("click", "[data-save]", () => save(new Date(box.$("[data-when]")?.value || "").getTime()));
    return box;
  }
  /** Vaqti kelgan eslatmalarni bir martadan bildiradi; «javob kelmasa» turida avval suhbat holati tekshiriladi. */
  async function tick() {
    if (F.firing) return;
    const rows = due(reminders()).filter((r) => !r.fired);
    if (!rows.length) return;
    F.firing = true;
    try {
      if (rows.some((r) => r.unlessReply)) await loadDialogs();
      for (const r of rows) {
        if (answered(r, F.dialogs)) { dropReminder(r.id); continue; }
        patchReminder(r.id, { fired: true });
        const body = r.note || r.text || (r.kind === "call" ? "Qayta qo'ng'iroq qilish vaqti keldi" : "Suhbatga qaytish vaqti keldi");
        toast(`Eslatma: ${r.name}. ${body}`, "info");
        window.desktopAPI?.accountNotify?.({ id: r.id, title: `Eslatma: ${r.name}`, body });
      }
    } finally { F.firing = false; paint(); }
  }
  async function openReminder(id) {
    const r = reminders().find((x) => x.id === id);
    if (!r) return open("reminders");
    await openChat(r.peer, r.name);
    if (r.msgId) chat().jumpToMessage?.(r.msgId);
    return undefined;
  }

  // ---------- Suhbatdan so'rash ----------
  const ASKS = ["Oxirgi kelishuv nima edi?", "Narx yoki pul haqida nima deyilgan?", "Qaysi savol javobsiz qolgan?", "Uchrashuv yoki muddat bormi?"];
  const threads = new Map();
  /** AI matni: HTML qochirilgan, qalin yozuv va [#id] manba tugmalari. */
  function answerHtml(text, sources = []) {
    const dates = new Map(sources.map((s) => [String(s.id), s.date]));
    return esc(text).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
      .replace(/\[#(\d+)\]/g, (_all, id) => (dates.has(id) ? `<button type="button" class="fc-src" data-src="${id}" title="Xabarga o'tish">${esc(when(dates.get(id)))}</button>` : ""))
      .replace(/^\s*[-*•]\s+/gm, "• ").replace(/\n/g, "<br>");
  }
  function ask() {
    const { peer, name } = chat().current?.() || {};
    if (!peer) return toast("Avval suhbatni tanlang.", "warn");
    const T = threads.get(peer) || []; threads.set(peer, T);
    let busy = false;
    const box = K.sheet({
      title: "Suhbatdan so'rash", sub: name, icon: "search", cls: "ak-wide fc-ask", body: '<div data-thread></div>',
      foot: `<label class="fc-deep" title="Ko'proq xabar o'qiydi, sekinroq va ko'proq token"><input type="checkbox" data-deep> 300 ta xabar</label><input type="text" maxlength="500" data-q data-autofocus placeholder="Savolingizni yozing"><button type="button" class="tg-btn primary" data-send>${ico("send", "sm")}So'rash</button>`,
    });
    const view = box.$("[data-thread]");
    const draw = () => {
      view.innerHTML = T.length ? T.map((t) => `<div class="fc-q">${esc(t.q)}</div><div class="fc-a${t.error ? " bad" : ""}">${t.a ? `${answerHtml(t.a, t.sources)}<small>${t.read} ta xabar o'qildi: ${esc(when(t.from))} dan ${esc(when(t.to))} gacha</small>` : t.error ? esc(t.error) : '<span class="tg-spinner"></span> Suhbat o\'qilmoqda...'}</div>`).join("")
        : `<div class="fc-intro"><p>Savol bering, AI shu suhbatdagi xabarlardan javob topadi va qaysi xabarga tayanganini ko'rsatadi.</p><div class="ak-chips">${ASKS.map((q) => `<button type="button" data-ask="${esc(q)}">${esc(q)}</button>`).join("")}</div><p class="ak-note">So'nggi 120 ta xabar sizning AI provayderingizga yuboriladi. Maxfiy xabarlar matni yuborilmaydi.</p></div>`;
      box.body.scrollTop = box.body.scrollHeight;
    };
    const send = async (value) => {
      const q = String(value ?? box.$("[data-q]")?.value ?? "").trim();
      if (busy || q.length < 3) return;
      busy = true;
      const history = T.filter((t) => t.a).slice(-3).map((t) => ({ q: t.q, a: t.a }));
      const item = { q }; T.push(item); if (T.length > 20) T.shift();
      const input = box.$("[data-q]"); if (input) input.value = "";
      draw();
      const r = await K.request("/api/account", { action: "assist", mode: "ask", peer, args: { question: q, history, deep: !!box.$("[data-deep]")?.checked } });
      busy = false;
      if (r?.ok) Object.assign(item, { a: r.text, sources: r.sources || [], read: r.read, from: r.from, to: r.to }); else item.error = r?.error || "AI javob bermadi";
      if (box.open) draw();
    };
    box.on("click", "[data-send]", () => send()).on("click", "[data-ask]", (b) => send(b.dataset.ask));
    box.on("keydown", "[data-q]", (_n, e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); send(); } });
    box.on("click", "[data-src]", (b) => { const id = b.dataset.src; box.close(); chat().jumpToMessage?.(id); });
    draw();
    return box;
  }

  // ---------- Javob variantlari ----------
  function variants() {
    const { peer, name } = chat().current?.() || {};
    if (!peer) return toast("Avval suhbatni tanlang.", "warn");
    let rows = []; let req = 0;
    const box = K.sheet({
      title: "Javob variantlari", sub: name, icon: "spark", cls: "fc-variants", body: '<div data-list></div>',
      foot: `<input type="text" maxlength="300" data-hint placeholder="Istagingiz: masalan, ertaga uchrashishga rozi bo'l"><button type="button" class="tg-btn" data-again>${ico("refresh", "sm")}Yangilash</button>`,
    });
    const view = box.$("[data-list]");
    const load = async () => {
      const mine = ++req;
      view.innerHTML = K.loading("Uch xil javob yozilmoqda...");
      const r = await K.request("/api/account", { action: "assist", mode: "variants", peer, args: { hint: box.$("[data-hint]")?.value || "" } });
      if (!box.open || mine !== req) return;
      rows = r?.ok ? r.variants || [] : [];
      view.innerHTML = rows.length ? `${rows.map((v, i) => `<article class="fc-variant"><header>${esc(v.tone || `${i + 1}-variant`)}</header><p>${esc(v.text)}</p><footer><button type="button" class="tg-btn primary" data-use="${i}">Yozish maydoniga qo'yish</button><button type="button" class="tg-btn" data-copy="${i}">Nusxa</button></footer></article>`).join("")}<p class="ak-note">Yuborilmaydi: matn yozish maydoniga tushadi, o'qib o'zingiz yuborasiz.</p>` : K.empty("alert", r?.error || "Variantlar tayyorlanmadi", true);
    };
    box.on("click", "[data-again]", load).on("click", "[data-retry]", load);
    box.on("keydown", "[data-hint]", (_n, e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); load(); } });
    box.on("click", "[data-use]", (b) => {
      const text = rows[b.dataset.use]?.text; if (!text) return;
      if (String(chat().current?.()?.peer) !== String(peer)) return void toast("Boshqa suhbat ochilgan: matn qo'yilmadi.", "warn");
      box.close(); chat().insert?.(text);
    });
    box.on("click", "[data-copy]", (b) => chat().copyText?.(rows[b.dataset.copy]?.text || "", "Nusxalandi"));
    load();
    return box;
  }

  function init() {
    document.getElementById("btnAccountFocus")?.addEventListener("click", () => open());
    document.querySelectorAll("[data-focus-act]").forEach((b) => b.addEventListener("click", () => { chat().closePopovers?.(); ({ ask, variants })[b.dataset.focusAct]?.(); }));
    window.desktopAPI?.onAccountNotify?.((id) => openReminder(String(id || "")));
    const view = document.getElementById("view-account");
    const visible = () => !!view?.classList.contains("active") && !document.hidden;
    setInterval(() => { tick().catch(() => {}); if (visible() && Date.now() - F.loadedAt > REFRESH_MS) refresh(); }, TICK_MS);
    setTimeout(() => { badge(); tick().catch(() => {}); refresh(); }, 6000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  return { open, ask, variants, remind, refresh, tick, waiting, silent, missedCalls, due, answered, presets, answerHtml, ago };
})();

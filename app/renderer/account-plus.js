/* Agent hisobi 4.5 (1-qism): xabar bezagi va bot tugmalari, mavzu/izoh/tarix ko'rinishi, matn formati,
   yuborish sozlamalari, jildlar va jonli holat. Oynalar account-plus-sheets.js da.
   account-chat.js shu yerdagi funksiyalarni ixtiyoriy chaqiradi: fayl bo'lmasa chat eskicha ishlaydi.
   O'qish hech narsani «o'qilgan» qilmaydi, «yozmoqda» holati yuborilmaydi, har bir o'zgarish foydalanuvchi tasdig'i bilan. */
window.AccountPlus = (() => {
  const K = window.AccountKit;
  const { esc, ico, store } = K;
  const chat = () => window.AccountChat || {};
  const bridge = () => chat().bridge || null;
  const state = () => bridge()?.S || {};
  const node = (id) => document.getElementById(id);
  const toast = (text, type = "info") => showToast(text, type);
  const num = (n) => String(Number(n) || 0).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const idOf = (m) => String(m?.msg_id ?? m?.id ?? "");
  const HEALTH_MS = 12000;
  const X = {
    account: "", folders: [], cards: new Map(), thread: null, next: null, around: 0, newer: false,
    seq: -1, pulseAt: 0, pulseBusy: false, refreshAt: 0, typing: new Map(), online: new Map(), timer: null,
    opts: { silent: false, noPreview: false, whenOnline: false }, quote: null, pressed: new Set(), commands: new Map(), suggest: [], suggestFor: "", formatOpen: false,
  };

  // ---------- Hisob almashganda eski hisobning hech narsasi qolmaydi ----------
  function sameAccount() {
    const id = String(chat().accountId?.() || "primary");
    if (X.account === id) return true;
    const first = !X.account;
    X.account = id;
    if (first) return true;
    X.folders = []; X.thread = X.next = X.quote = null; X.around = 0; X.seq = -1; X.pulseAt = 0; X.commands.clear();
    [X.cards, X.typing, X.online, X.pressed].forEach((x) => x.clear());
    window.AccountPlusMedia?.reset?.(); window.AccountRich?.reset?.();
    return false;
  }

  // ---------- Matn bezagi ----------
  const WRAP = { bold: ["<b>", "</b>"], italic: ["<i>", "</i>"], underline: ["<u>", "</u>"], strike: ["<s>", "</s>"] };
  const httpUrl = (u) => { const s = String(u || "").trim(); return /^https?:\/\//i.test(s) ? s : /^[a-z][a-z0-9+.-]*:/i.test(s) ? "" : `https://${s}`; };
  const telegramUrl = (u) => /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/\S/i.test(u) || /^tg:\/\/resolve/i.test(u);

  function wrapPiece(html, piece, e) {
    if (WRAP[e.t]) return WRAP[e.t][0] + html + WRAP[e.t][1];
    if (e.t === "emoji") return window.AccountRich?.emoji(e.d, piece) || html;
    if (e.t === "spoiler") return `<span class="px-spoiler" data-px="spoiler" title="Ko'rsatish">${html}</span>`;
    if (e.t === "code") return `<code class="px-code" data-px="copy" title="Nusxalash">${html}</code>`;
    if (e.t === "mention") return `<a class="tg-link" data-px="open" data-value="${esc(e.full)}">${html}</a>`;
    if (e.t === "user") return `<a class="tg-link" data-px="user" data-value="${esc(e.id)}">${html}</a>`;
    if (e.t === "hashtag") return `<a class="tg-link" data-px="tag" data-value="${esc(e.full)}">${html}</a>`;
    if (e.t === "command") return `<a class="tg-link" data-px="command" data-value="${esc(e.full)}">${html}</a>`;
    if (e.t === "email" || e.t === "phone") return `<a class="tg-link" data-px="copy" data-value="${esc(e.full)}" title="Nusxalash">${html}</a>`;
    if (e.t === "url" || e.t === "link") {
      const raw = e.t === "url" ? e.full : e.u;
      if (telegramUrl(raw)) return `<a class="tg-link" data-px="open" data-value="${esc(raw)}" title="${esc(raw)}">${html}</a>`;
      const url = httpUrl(raw);
      // Matni boshqa, manzili boshqa havola: ochishdan oldin haqiqiy manzil ko'rsatiladi
      return url ? `<a class="tg-link" href="${esc(url)}" ${e.t === "link" ? `data-px="hidden" data-value` : "data-external"}="${esc(url)}" title="${esc(url)}">${html}</a>` : html;
    }
    return html;
  }
  /** Qatlamlar kesishsa ham to'g'ri HTML: matn chegaralarda bo'laklanadi, har bo'lakka uning barcha bezagi qo'yiladi. */
  function inline(raw, list, from, to, mark) {
    const own = list.filter((e) => e.o < to && e.o + e.l > from);
    const cuts = [...new Set([from, to, ...own.flatMap((e) => [e.o, e.o + e.l])])].filter((n) => n >= from && n <= to).sort((a, b) => a - b);
    let html = "";
    for (let i = 0; i + 1 < cuts.length; i += 1) {
      const piece = raw.slice(cuts[i], cuts[i + 1]);
      const over = own.filter((e) => e.o <= cuts[i] && e.o + e.l >= cuts[i + 1]).sort((a, b) => a.l - b.l || b.o - a.o);
      html += over.reduce((h, e) => wrapPiece(h, piece, e), mark(piece));
    }
    return html;
  }
  function textHtml(m, mark = esc) {
    const raw = String(m?.text || "");
    const list = (Array.isArray(m?.entities) ? m.entities : []).filter((e) => e && e.l > 0 && e.o >= 0 && e.o + e.l <= raw.length).map((e) => ({ ...e, full: raw.slice(e.o, e.o + e.l) }));
    if (!list.length) return "";
    const blocks = list.filter((e) => e.t === "pre" || e.t === "quote").sort((a, b) => a.o - b.o || b.l - a.l);
    const rest = list.filter((e) => e.t !== "pre" && e.t !== "quote");
    let html = "", at = 0;
    for (const b of blocks) {
      if (b.o < at) continue; // ichma-ich blok: tashqisi yetarli
      html += inline(raw, rest, at, b.o, mark);
      html += b.t === "pre"
        ? `<span class="px-pre"><span class="px-pre-head"><em>${esc(b.lang || "kod")}</em><button type="button" data-px="copy" data-value="${esc(b.full)}">${ico("copy", "sm")}Nusxalash</button></span><code>${mark(b.full)}</code></span>`
        : `<span class="px-quote${b.c ? " cut" : ""}"${b.c ? ' data-px="unfold" title="Hammasini ko\'rsatish"' : ""}>${inline(raw, rest, b.o, b.o + b.l, mark)}</span>`;
      at = b.o + b.l;
      if (raw[at] === "\n") at += 1; // blokdan keyingi qator chegarasi blokning o'zida
    }
    return html + inline(raw, rest, at, raw.length, mark);
  }

  /** Bezakli matnni tahrirlash uchun belgilarga aylantiradi (parse_markup bilan bir xil yozuv). */
  const TOKENS = { bold: "**", italic: "__", underline: "^^", strike: "~~", spoiler: "||", code: "`" };
  function toMarkup(m) {
    const raw = String(m?.text || "");
    const put = [];
    (m?.entities || []).forEach((e, i) => {
      const end = e.o + e.l;
      const pair = TOKENS[e.t] ? [TOKENS[e.t], TOKENS[e.t]] : e.t === "pre" ? [`\`\`\`${e.lang || ""}\n`, "\n```"] : e.t === "link" ? ["[", `](${e.u})`] : e.t === "user" ? ["[", `](tg://user?id=${e.id})`] : e.t === "emoji" ? ["[", `](tg://emoji?id=${e.d})`] : null;
      if (pair) put.push({ at: e.o, open: 1, len: e.l, i, s: pair[0] }, { at: end, open: 0, len: e.l, i, s: pair[1] });
      if (e.t === "quote") {
        put.push({ at: e.o, open: 2, len: e.l, i, s: "> " });
        for (let p = raw.indexOf("\n", e.o); p >= 0 && p + 1 < end; p = raw.indexOf("\n", p + 1)) put.push({ at: p + 1, open: 2, len: e.l, i, s: "> " });
      }
    });
    // Bir nuqtada: avval yopiladi (ichkisi oldin), keyin iqtibos belgisi, keyin ochiladi (tashqisi oldin)
    const rank = (x) => (x.open === 0 ? 0 : x.open === 2 ? 1 : 2);
    put.sort((a, b) => a.at - b.at || rank(a) - rank(b) || (a.open === 0 ? a.len - b.len || b.i - a.i : b.len - a.len || a.i - b.i));
    let out = "", at = 0;
    for (const x of put) { out += raw.slice(at, x.at) + x.s; at = x.at; }
    return out + raw.slice(at);
  }
  const styled = (m) => (m?.entities || []).some((e) => TOKENS[e.t] || ["pre", "link", "quote", "user", "emoji"].includes(e.t));

  // ---------- Xabar ostidagi qismlar ----------
  const BUTTON_ICON = { url: "link", copy: "copy", inline: "send", user: "user", app: "info" };
  function above(m) {
    if (m?.dice) return `<div class="px-dice" data-raw-emoji title="${esc(`Natija: ${m.dice.v}`)}"><span>${esc(m.dice.e)}</span><b>${esc(m.dice.v || "?")}</b></div>`;
    return "";
  }
  function below(m) {
    let html = "";
    if (m?.web && (m.web.title || m.web.text)) {
      const open = telegramUrl(m.web.url) ? "data-px=\"open\" data-value" : "data-external";
      html += `<a class="px-web" data-raw-emoji ${open}="${esc(m.web.url)}" title="${esc(m.web.url)}">${m.web.site ? `<small>${esc(m.web.site)}</small>` : ""}${m.web.title ? `<b>${esc(m.web.title)}</b>` : ""}${m.web.text ? `<span>${esc(m.web.text)}</span>` : ""}</a>`;
    }
    return html;
  }
  function outside(m) {
    let html = "";
    if (m?.replies?.comments) html += `<button type="button" class="px-comments" data-px="comments" data-msg="${esc(idOf(m))}">${ico("chat", "sm")}<span>${m.replies.n ? `${num(m.replies.n)} ta izoh` : "Izoh yozish"}</span>${ico("next", "sm")}</button>`;
    if (Array.isArray(m?.buttons) && m.buttons.length) {
      html += `<div class="px-buttons" data-raw-emoji>${m.buttons.map((row, r) => `<div>${row.map((b, c) => `<button type="button" data-px="button" data-msg="${esc(idOf(m))}" data-row="${r}" data-col="${c}" title="${esc(b.k === "url" ? b.u : b.text)}">${esc(b.text)}${BUTTON_ICON[b.k] ? ico(BUTTON_ICON[b.k], "sm") : ""}</button>`).join("")}</div>`).join("")}</div>`;
    }
    return html;
  }
  /** Imzoga qo'shiladi: shu maydonlar o'zgarsa xabar qayta chiziladi. */
  const signature = (m) => [m.entities?.length ? JSON.stringify(m.entities) : "", m.buttons ? JSON.stringify(m.buttons) : "", m.web ? `${m.web.title}|${m.web.text}` : "", m.dice?.v ?? "", m.replies?.n ?? "", m.quote || "", m.author || "", tick(m), window.AccountRich?.signature(m) || ""].join("\u0002");
  const read = (m) => { const max = Number(bridge()?.dialog?.()?.read_out) || 0; return max > 0 && Number(idOf(m)) <= max; };
  const tick = (m) => (!m?.out || m.scheduled ? "" : read(m) ? "2" : "1");
  const tickHtml = (m) => (tick(m) === "2" ? '<span class="tg-check px-read" title="O\'qilgan"><svg viewBox="0 0 22 12" aria-hidden="true"><path d="m1.500 6.500 3.500 3.500L13 1.500M9.500 9l1 1L19 1.500"/></svg></span>' : "");

  // ---------- Mavzu, izohlar va tarix ko'rinishi ----------
  const here = (peer) => String(state().currentPeer ?? "") === String(peer);
  const thread = () => (X.thread && here(X.thread.peer) ? X.thread : null);
  const threadId = () => Number(thread()?.id) || 0;
  /** Yuborishda: «General» mavzusi (1) uchun Telegram raqam talab qilmaydi. */
  const sendThread = () => (threadId() > 1 ? threadId() : 0);
  const frozen = () => X.around > 0;

  /** account-chat.js o'qish so'rovi: maxsus ko'rinish bo'lmasa null (oddiy yo'l). */
  function readApi(body) {
    if (body.query || !here(body.peer)) return null;
    const args = { limit: body.limit, ...(threadId() ? { thread: threadId() } : {}) };
    if (body.beforeId) return threadId() ? K.tool("thread_read", body.peer, { ...args, beforeId: body.beforeId }) : null;
    if (X.around) return K.tool("thread_read", body.peer, { ...args, around: X.around });
    return threadId() ? K.tool("thread_read", body.peer, args) : null;
  }
  /** openDialog boshida: boshqa suhbat yoki qidiruv bo'lsa maxsus ko'rinish yopiladi. */
  function opening(peer, changed, query) {
    sameAccount();
    const next = X.next; X.next = null;
    if (next && String(next.peer) === String(peer)) { X.thread = next.thread || null; X.around = next.around || 0; }
    else if (changed || query) { X.around = 0; if (changed) X.thread = null; }
    if (changed) { X.quote = null; closeSuggest(); }
    bars();
  }
  async function openThread(peer, name, info) {
    X.next = { peer: String(peer), thread: { ...info, peer: String(peer) }, around: info.around || 0 };
    await openFresh(peer, name);
  }
  async function openAround(peer, name, msgId, at = "") {
    const keep = here(peer) ? thread() : null;
    X.next = { peer: String(peer), thread: keep, around: Number(msgId) || 0 };
    X.aroundLabel = at;
    await openFresh(peer, name);
    const row = [...(node("accountMessages")?.querySelectorAll("[data-message-id]") || [])].find((n) => n.dataset.messageId === String(msgId));
    if (row) { row.scrollIntoView({ block: "center" }); row.classList.add("tg-flash"); setTimeout(() => row.classList.remove("tg-flash"), 1600); }
  }
  async function openFresh(peer, name) {
    const S = state();
    if (here(peer)) { S.messages = []; S.messagesSig = ""; S.hasMore = true; S.newCount = 0; S.messageRevision += 1; }
    await chat().openDialog?.(String(peer), name || X.cards.get(String(peer))?.name || String(peer));
  }
  async function toLatest() {
    if (!X.around) return false;
    X.around = 0;
    const S = state();
    await openFresh(S.currentPeer, S.currentName);
    return true;
  }
  async function leaveThread() {
    const t = thread();
    X.thread = null; X.around = 0;
    if (t?.back) return chat().openDialog?.(t.back.peer, t.back.name);
    const S = state();
    await openFresh(S.currentPeer, S.currentName);
  }
  /** Tarix ko'rinishida pastga yetganda keyingi xabarlar. */
  async function loadNewer() {
    const S = state();
    if (!X.around || X.newer || !S.messages?.length) return;
    X.newer = true;
    const peer = String(S.currentPeer), at = X.around, last = idOf(S.messages[S.messages.length - 1]);
    const r = await K.tool("thread_read", peer, { around: Number(last), limit: 60, ...(threadId() ? { thread: threadId() } : {}) });
    X.newer = false;
    if (!r?.ok || !here(peer) || X.around !== at) return;
    const known = new Set(S.messages.map(idOf));
    const fresh = (r.messages || []).slice().reverse().filter((m) => !known.has(idOf(m)) && Number(idOf(m)) > Number(last));
    if (!fresh.length) { X.around = 0; bars(); bridge()?.poll?.(); return; } // oxiriga yetdik: jonli ko'rinishga qaytamiz
    S.messages = S.messages.concat(fresh);
    bridge()?.render?.({ preserveScroll: true });
  }

  // ---------- Pastdagi va yuqoridagi panellar ----------
  const cardType = (d) => (d?.is_channel && !d?.is_group ? "channel" : d?.is_group ? "group" : d?.is_bot ? "bot" : "user");
  function remember(card) {
    if (!card?.id) return card;
    X.cards.set(String(card.id), card);
    if (X.cards.size > 400) X.cards.delete(X.cards.keys().next().value);
    return card;
  }
  /** Ro'yxatda yo'q (qidiruvdan ochilgan) suhbat uchun ko'rinish ma'lumoti. */
  function dialogFor(peer) {
    const c = X.cards.get(String(peer ?? ""));
    return c ? { id: c.id, name: c.name, username: c.username, verified: c.verified, has_photo: c.has_photo, forum: c.forum, is_user: c.type === "user" || c.type === "bot", is_bot: c.type === "bot", is_group: c.type === "group", is_channel: c.type === "channel", joined: c.joined, foreign: true } : null;
  }
  function bars() {
    const top = node("accountPlusTop"), join = node("accountPlusJoin"), S = state();
    const telegram = S.mode === "telegram" && !!S.currentPeer;
    if (top) {
      const t = telegram ? thread() : null;
      top.hidden = !t && !(telegram && X.around);
      if (!top.hidden) top.innerHTML = `${t ? `<button type="button" class="tg-icon-btn" data-plus="leave-thread" title="Orqaga" aria-label="Orqaga">${ico("back")}</button><span class="px-top-icon">${ico(t.kind === "comments" ? "chat" : "hash")}</span><span class="px-top-text"><b data-raw-emoji>${esc(t.title)}</b><small>${t.kind === "comments" ? "Kanal posti izohlari" : "Guruh mavzusi"}</small></span>`
        : `<span class="px-top-icon">${ico("calendar")}</span><span class="px-top-text"><b>Tarix${X.aroundLabel ? `: ${esc(X.aroundLabel)}` : ""}</b><small>Pastga aylantirsangiz keyingi xabarlar yuklanadi</small></span>`}${X.around ? '<button type="button" class="tg-btn" data-plus="latest">Oxirgi xabarlar</button>' : ""}`;
    }
    if (!join) return;
    const d = telegram ? bridge()?.dialog?.() : null;
    const foreign = !!d?.foreign && d.joined === false && (d.is_group || d.is_channel);
    const reader = !!d && d.is_channel && !d.is_group && (d.foreign || d.can_post === false);
    node("accountChatLayout")?.classList.toggle("px-readonly", reader || (foreign && !thread()));
    join.hidden = !foreign && !reader;
    if (!join.hidden) {
      join.innerHTML = foreign
        ? `<span>${d.is_group ? "Guruhga a'zo emassiz: xabarlar faqat ko'rish uchun." : "Kanalga obuna bo'lmagansiz."}</span><button type="button" class="tg-btn primary" data-plus="join">${d.is_group ? "Guruhga qo'shilish" : "Obuna bo'lish"}</button>`
        : `<span>Bu kanalda faqat adminlar yozadi.</span><button type="button" class="tg-btn" data-plus="${d.muted ? "unmute" : "mute"}">${ico(d.muted ? "bell" : "bellOff", "sm")}${d.muted ? "Ovozini yoqish" : "Ovozsiz qilish"}</button>`;
    }
  }
  /** Oddiy bot klaviaturasi: bosilgan matn yozuv maydoniga tushadi va odatdagidek tasdiq so'raladi. */
  function keyboard() {
    const box = node("accountPlusKeyboard"), S = state();
    if (!box) return;
    const m = S.mode === "telegram" && !X.around ? [...(S.messages || [])].reverse().find((x) => !x.out && Array.isArray(x.keyboard)) : null;
    const key = m ? `${S.currentPeer}:${idOf(m)}` : "";
    if (box.dataset.key === key) return;
    box.dataset.key = key; box.hidden = !m;
    box.innerHTML = m ? m.keyboard.map((row) => `<div>${row.map((b) => `<button type="button" data-plus="key" data-kind="${esc(b.k)}" data-value="${esc(b.text)}">${esc(b.text)}</button>`).join("")}</div>`).join("") : "";
  }
  /** Har bir xabarlar chizilishidan keyin. */
  function rendered() { bars(); keyboard(); updateFormat(); window.AccountRich?.rendered(); }

  // ---------- Bosishlar ----------
  const find = (id) => (state().messages || []).find((m) => idOf(m) === String(id));
  function messageClick(event) {
    if (window.AccountRich?.click(event)) return true;
    const link = event.target.closest?.("[data-external]");
    if (link && telegramUrl(link.dataset.external)) { event.preventDefault(); window.AccountPlusSheets?.openLink(link.dataset.external); return true; }
    const plain = event.target.closest?.(".tg-mention");
    if (plain) { window.AccountPlusSheets?.openLink(plain.textContent); return true; }
    const b = event.target.closest?.("[data-px]");
    if (!b) return false;
    event.preventDefault();
    const value = b.dataset.value || "";
    const act = b.dataset.px;
    if (act === "spoiler") (b.closest(".tg-text") || b.parentNode).querySelectorAll(".px-spoiler").forEach((x) => x.classList.add("open"));
    else if (act === "unfold") b.classList.toggle("cut");
    else if (act === "copy") chat().copyText?.(value || b.textContent);
    else if (act === "open") window.AccountPlusSheets?.openLink(value);
    else if (act === "user") chat().openDialog?.(value, b.textContent);
    else if (act === "tag") chat().openDialog?.(state().currentPeer, state().currentName, value);
    else if (act === "command") setInput(value);
    else if (act === "hidden") openExternal(value, true);
    else if (act === "comments") openComments(find(b.dataset.msg));
    else if (act === "button") press(find(b.dataset.msg), Number(b.dataset.row), Number(b.dataset.col), b);
    return true;
  }
  async function openExternal(url, ask = false) {
    if (telegramUrl(url)) return window.AccountPlusSheets?.openLink(url);
    if (!/^https?:\/\//i.test(url)) return toast("Bu havola turi ochilmaydi.", "warn");
    if (ask && !await K.confirm({ title: "Havola brauzerda ochilsinmi?", text: url, ok: "Ochish", icon: "link" })) return undefined;
    return window.desktopAPI?.openExternal?.(url);
  }
  async function openComments(m) {
    const S = state();
    if (!m) return;
    const back = { peer: String(S.currentPeer), name: S.currentName };
    const r = await K.tool("comments", back.peer, { msgId: Number(idOf(m)) });
    if (!r?.ok) return toast(r?.error || "Izohlar ochilmadi", "error");
    remember(r.chat);
    await openThread(r.chat.id, r.chat.name, { id: r.thread, kind: "comments", title: String(m.text || "Izohlar").replace(/\s+/g, " ").slice(0, 80), back });
  }
  async function press(m, row, col, el) {
    const b = m?.buttons?.[row]?.[col]; if (!b) return;
    const peer = String(state().currentPeer);
    if (b.k === "url") return openExternal(b.u, true);
    if (b.k === "copy") return chat().copyText?.(b.u);
    if (b.k === "inline") return setInput(`@${bridge()?.dialog?.()?.username || ""} ${b.u}`.trim());
    if (b.k === "user") return chat().openDialog?.(String(b.id), b.text);
    if (b.k !== "callback") return toast("Bu tugma turi (web ilova, to'lov, o'yin) faqat Telegramning o'zida ishlaydi.", "info");
    const key = `${X.account}:${peer}`;
    if (!X.pressed.has(key)) {
      if (!await K.confirm({ title: "Bot tugmasi bosilsinmi?", text: `«${b.text}» tugmasi botga agent hisobi nomidan yuboriladi. Shu chatda keyingi bosishlar uchun qayta so'ralmaydi.`, ok: "Bosish" })) return;
      X.pressed.add(key);
    }
    el.disabled = true; el.classList.add("busy");
    const r = await K.tool("button_press", peer, { msgId: Number(idOf(m)), row, col, label: b.text }, true);
    el.disabled = false; el.classList.remove("busy");
    if (!r?.ok) return toast(r?.error || "Tugma ishlamadi", "error");
    if (r.alert && r.message) K.sheet({ title: b.text, icon: "bot", cls: "ak-confirm", body: `<p class="ak-text">${esc(r.message)}</p>`, foot: '<button type="button" class="tg-btn primary" data-sheet-close>Yaxshi</button>' });
    else if (r.message) toast(r.message, "info");
    if (r.url) openExternal(r.url, true);
    bridge()?.poll?.();
  }

  // ---------- Matn formati va yuborish sozlamalari ----------
  const FORMAT = [["bold", "B", "**", "Qalin (Ctrl+B)"], ["italic", "I", "__", "Kursiv (Ctrl+I)"], ["underline", "U", "^^", "Tagi chizilgan (Ctrl+U)"], ["strike", "S", "~~", "O'chirilgan (Ctrl+Shift+X)"], ["code", "", "`", "Kod (Ctrl+Shift+M)", "code"], ["spoiler", "", "||", "Yashirin matn (Ctrl+Shift+P)", "eye"], ["quote", "", "> ", "Iqtibos", "reply"], ["link", "", "", "Havola (Ctrl+K)", "link"]];
  const OPTIONS = [["silent", "bellOff", "Ovozsiz", "Qabul qiluvchida ovoz chiqmaydi"], ["noPreview", "link", "Havola ko'rinishisiz", "Havola kartasi qo'shilmaydi"], ["whenOnline", "clock", "Onlayn bo'lganda", "Suhbatdosh tarmoqqa kirganda yuboriladi"]];
  const input = () => node("accountMessageInput");
  const touched = () => input()?.dispatchEvent?.(new Event("input", { bubbles: true }));
  function setInput(text) { const box = input(); if (!box) return; box.value = text; touched(); box.focus?.(); }
  const optionsOn = () => Object.values(X.opts).some(Boolean);

  async function format(kind) {
    const box = input(); if (!box) return;
    const a = box.selectionStart, b = box.selectionEnd, picked = box.value.slice(a, b);
    const put = (text, from, to) => { box.setRangeText(text, a, b, "end"); box.setSelectionRange(from, to); touched(); box.focus(); };
    if (kind === "link") {
      const url = await ask({ title: "Havola qo'shish", label: "Manzil", value: "https://", icon: "link", ok: "Qo'shish" });
      if (!url || !/^https?:\/\/\S+$|^tg:\/\/\S+$/i.test(url)) return url ? toast("To'liq havola kiriting (https://...)", "warn") : undefined;
      return put(`[${picked || "havola"}](${url})`, a + 1, a + 1 + (picked || "havola").length);
    }
    if (kind === "quote") { const text = (picked || "").split("\n").map((l) => `> ${l}`).join("\n"); return put((a && box.value[a - 1] !== "\n" ? "\n" : "") + text, a + text.length + (a && box.value[a - 1] !== "\n" ? 1 : 0), a + text.length + (a && box.value[a - 1] !== "\n" ? 1 : 0)); }
    const token = kind === "code" && picked.includes("\n") ? ["```\n", "\n```"] : [FORMAT.find((f) => f[0] === kind)[2]].flatMap((t) => [t, t]);
    return put(token[0] + picked + token[1], a + token[0].length, a + token[0].length + picked.length);
  }
  function updateFormat() {
    const bar = node("accountFormatBar"); if (!bar) return;
    const telegram = state().mode === "telegram";
    bar.hidden = !telegram || !(X.formatOpen || optionsOn() || X.quote);
    node("btnAccountFormat")?.classList.toggle("active", X.formatOpen);
    const d = bridge()?.dialog?.();
    const html = `${X.quote ? `<span class="px-quote-chip">${ico("reply", "sm")}Iqtibos: «${esc(X.quote.text.slice(0, 60))}»<button type="button" data-plus="unquote" title="Olib tashlash">${ico("x", "sm")}</button></span>` : ""}
      ${X.formatOpen ? `<span class="px-format">${FORMAT.map(([k, letter, , title, icon]) => `<button type="button" class="f-${k}" data-format="${k}" title="${esc(title)}" aria-label="${esc(title)}">${icon ? ico(icon, "sm") : letter}</button>`).join("")}</span>` : ""}
      <span class="px-options">${OPTIONS.filter(([k]) => X.formatOpen || X.opts[k]).filter(([k]) => k !== "whenOnline" || (d?.is_user && !d?.is_bot)).map(([k, icon, label, title]) => `<button type="button" class="${X.opts[k] ? "on" : ""}" data-option="${k}" aria-pressed="${X.opts[k]}" title="${esc(title)}">${ico(icon, "sm")}${label}</button>`).join("")}</span>`;
    if (bar.dataset.sig !== html) { bar.dataset.sig = html; bar.innerHTML = html; }
  }
  const MARKUP = /\*\*[^\s*][^]*?\*\*|__[^\s_][^]*?__|~~\S[^]*?~~|\^\^\S[^]*?\^\^|\|\|\S[^]*?\|\||`[^`\n]+`|```[^]*?```|\[[^\]\n]+\]\((?:https?|tg):\/\/[^)\s]+\)|^> /m;
  const hasMarkup = (text) => MARKUP.test(text);

  /** requestSend: maxsus yuborish kerak bo'lsa { tool, args, note }, aks holda null (oddiy yo'l o'zgarmaydi). */
  function compose({ text, replyTo = 0, scheduleAt = 0, attachment = false, files = false }) {
    const markup = hasMarkup(text), t = sendThread();
    if (attachment) {
      if (X.opts.whenOnline || markup) toast("Yozuv bilan matn bezagi va «onlayn bo'lganda» sozlamasi qo'llanmaydi.", "info");
      const extra = { ...(t && !replyTo ? { replyTo: t } : {}), ...(X.opts.silent ? { silent: true } : {}) }; // yozuv ham shu mavzu/izohga tushsin
      return Object.keys(extra).length ? extra : null; // fayl ham shu mavzu/izohga tushsin
    }
    if (!files && !markup && !t && !optionsOn() && !X.quote) return null;
    const args = { text, ...(markup ? { markup: true } : {}), ...(replyTo ? { replyTo } : {}), ...(t ? { thread: t } : {}) };
    const notes = [];
    if (markup) notes.push("bezakli");
    if (X.quote && Number(X.quote.id) === Number(replyTo)) { args.quote = X.quote.text; args.quoteOffset = X.quote.offset; notes.push("iqtibos bilan"); }
    if (X.opts.silent) { args.silent = true; notes.push("ovozsiz"); }
    if (X.opts.noPreview && !files) { args.noPreview = true; notes.push("havola ko'rinishisiz"); }
    if (scheduleAt) args.schedule = Math.floor(scheduleAt / 1000);
    else if (X.opts.whenOnline) { args.whenOnline = true; notes.push("onlayn bo'lganda"); }
    if (t) notes.push(thread().kind === "comments" ? "izoh" : `mavzu: ${thread().title}`);
    return { tool: files ? "files_send" : "send_rich", args, note: notes.length ? ` (${notes.join(", ")})` : "" };
  }
  /** Yuborish muvaffaqiyatli tugadi. */
  function sent(pending) {
    if (["send_rich", "files_send"].includes(pending?.tool) || pending?.payload?.action === "send" || pending?.payload?.action === "reply" || !pending?.tool) { X.quote = null; X.opts.whenOnline = false; }
    if (["send_rich", "files_send", "sticker_send", "dice", "inline_send"].includes(pending?.tool)) X.around = 0;
    closeSuggest(); bars(); updateFormat();
  }
  /** Yozish maydonidan tashqaridagi narsa (stiker, zar, inline natija): odatdagi tasdiq paneli orqali. */
  function queue(tool, args, label) {
    const S = state();
    if (S.mode !== "telegram" || !S.currentPeer) return toast("Avval suhbatni tanlang.", "warn");
    const extra = { ...(S.replyTo ? { replyTo: Number(S.replyTo) || 0 } : {}), ...(sendThread() ? { thread: sendThread() } : {}), ...(X.opts.silent ? { silent: true } : {}) };
    chat().closePopovers?.();
    return bridge()?.pending?.({ tool, args: { ...extra, ...args }, peer: S.currentPeer, name: S.currentName, accountId: S.accountId }, `${S.currentName}: ${label}`);
  }

  // ---------- Kontekst menyu ----------
  function contextItems(m) {
    const d = bridge()?.dialog?.(), prot = bridge()?.isProtected?.(m), kind = String(m.media_kind || "").toLowerCase();
    return [
      m.text && !prot && !d?.foreign ? ["px-quote", "reply", "Qismini iqtibos qilib javob"] : null,
      m.replies?.n && !m.replies.comments && d?.is_group && !thread() ? ["px-thread", "chat", `Javoblar (${num(m.replies.n)})`] : null,
      m.origin ? ["px-origin", "forward", "Asl postni ochish"] : null,
      ["ovozli xabar", "dumaloq video"].includes(kind) && !prot ? ["px-text", "translate", "Ovozni matnga aylantirish"] : null,
      kind === "stiker" && !prot ? ["px-pack", "sticker", "Stiker to'plami"] : null,
      kind === "gif" && !prot ? ["px-gif", "gif", "GIF larga saqlash"] : null,
      (d?.is_channel || d?.is_group) && !chat().messageLink?.(m) ? ["px-link", "link", "Xabar havolasi"] : null,
      ...(window.AccountRich?.contextItems(m) || []),
      ["px-info", "info", "Xabar ma'lumoti"],
    ].filter(Boolean);
  }
  function messageAction(action, m) {
    if (String(action).startsWith("rx-")) return !!window.AccountRich?.messageAction(action, m);
    if (!String(action).startsWith("px-")) return false;
    const S = state(), peer = String(S.currentPeer), name = S.currentName, sheets = window.AccountPlusSheets;
    if (action === "px-quote") quoteSheet(m);
    else if (action === "px-thread") openThread(peer, name, { id: Number(idOf(m)), kind: "replies", title: `Javoblar: ${String(m.text || "xabar").replace(/\s+/g, " ").slice(0, 60)}` });
    else if (action === "px-origin") sheets?.openChat({ id: m.origin.peer, name: m.fwd_name || m.origin.peer }, m.origin.msg);
    else if (action === "px-pack") window.AccountPlusMedia?.fromMessage(peer, idOf(m));
    else if (action === "px-gif") sheets?.write("gif_save", peer, { msgId: Number(idOf(m)) }, "GIF saqlandi");
    else if (action === "px-text") sheets?.transcribe(peer, m);
    else if (action === "px-info") sheets?.messageInfo(peer, m);
    else if (action === "px-link") K.tool("msg_link", peer, { msgId: Number(idOf(m)) }).then((r) => (r?.ok && r.link ? chat().copyText?.(r.link, "Xabar havolasi nusxalandi") : toast(r?.error || "Havola olinmadi", "error")));
    return true;
  }
  function quoteSheet(m) {
    const text = String(m.text || "");
    const box = K.sheet({ title: "Iqtibos bilan javob", sub: "Kerakli qismini belgilang", icon: "reply", body: `<textarea class="px-quote-pick" readonly rows="8">${esc(text)}</textarea><p class="ak-note">Hech narsa belgilanmasa butun matn olinadi (1024 belgigacha).</p>`, foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-pick>Iqtibos qilish</button>' });
    const area = box.$("textarea");
    box.on("click", "[data-pick]", () => {
      // textarea \r\n ni \n qiladi: Telegram matnida faqat \n bo'ladi, shuning uchun joylashuv mos
      const a = area.selectionStart, b = area.selectionEnd > a ? area.selectionEnd : text.length, from = area.selectionEnd > a ? a : 0;
      const part = text.slice(from, b).slice(0, 1024);
      if (!part.trim()) return toast("Matn qismini belgilang.", "warn");
      box.close();
      bridge()?.action?.("reply", idOf(m));
      X.quote = { id: idOf(m), text: part, offset: from };
      updateFormat();
      return undefined;
    });
  }
  /** Bezakli o'z xabarini tahrirlash: true = shu yerda hal qilindi. */
  function edit(m) {
    if (!styled(m) || bridge()?.isProtected?.(m)) return false;
    const peer = String(state().currentPeer), before = toMarkup(m);
    const box = K.sheet({ title: "Xabarni tahrirlash", sub: "Bezak belgilar bilan ko'rsatilgan", icon: "edit", body: `<textarea class="px-edit" rows="9" maxlength="4096" data-autofocus>${esc(before)}</textarea><p class="ak-note">**qalin**, __kursiv__, ^^tagi chizilgan^^, ~~o'chirilgan~~, ||yashirin||, \`kod\`, [matn](havola)</p>`, foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-save>Saqlash</button>' });
    box.on("click", "[data-save]", async (b) => {
      const text = box.$("textarea").value.trim();
      if (!text) return toast("Matn bo'sh qoldirilmasin.", "warn");
      if (text === before) return box.close();
      b.disabled = true;
      const r = await K.tool("edit_rich", peer, { msgId: Number(idOf(m)), text, markup: true }, true);
      b.disabled = false;
      if (!r?.ok) return toast(r?.error || "Tahrirlanmadi", "error");
      box.close(); toast("Xabar tahrirlandi", "success"); return bridge()?.poll?.();
    });
    return true;
  }

  // ---------- Takliflar: /buyruq, @a'zo, @inlinebot ----------
  function closeSuggest() { X.suggest = []; X.suggestFor = ""; const box = node("accountSuggest"); if (box) { box.hidden = true; box.innerHTML = ""; } }
  async function commandsOf(peer) {
    if (!X.commands.has(peer)) X.commands.set(peer, K.tool("bot_info", peer).then((r) => (r?.ok ? r : { commands: [] })));
    return X.commands.get(peer);
  }
  let suggestTimer = null;
  function suggest() {
    clearTimeout(suggestTimer);
    const box = input(), S = state(), d = bridge()?.dialog?.();
    if (!box || S.mode !== "telegram" || !S.currentPeer) return closeSuggest();
    const text = box.value, before = text.slice(0, box.selectionStart ?? text.length), peer = String(S.currentPeer);
    const command = /^\/(\w*)$/.exec(text), mention = /(?:^|\s)@(\w{0,32})$/.exec(before), bot = /^@(\w{2,30}bot|gif|pic|vid|bing|wiki|imdb|youtube|sticker|foursquare)\s+(.*)$/is.exec(text);
    if (bot) { paintSuggest([{ kind: "inline", bot: bot[1], query: bot[2], icon: "search", title: `@${bot[1]} natijalarini ko'rish`, text: bot[2] ? `So'rov: ${bot[2]}` : "So'rovsiz" }]); return undefined; }
    if (command && (d?.is_bot || d?.is_group)) {
      suggestTimer = setTimeout(async () => {
        const info = await commandsOf(peer);
        if (!here(peer) || input()?.value !== text) return;
        paintSuggest((info.commands || []).filter((c) => c.command.toLowerCase().startsWith(command[1].toLowerCase())).slice(0, 8).map((c) => ({ kind: "command", value: `/${c.command}`, icon: "terminal", title: `/${c.command}`, text: c.text })));
      }, 150);
      return undefined;
    }
    if (mention && d?.is_group) {
      suggestTimer = setTimeout(async () => {
        const r = await K.tool("members", peer, { kind: "all", query: mention[1], limit: 8 });
        if (!here(peer) || input()?.value !== text) return;
        paintSuggest((r?.items || []).filter((u) => u.username && !u.me).map((u) => ({ kind: "mention", value: u.username, cut: mention[1].length, icon: "user", title: u.name, text: `@${u.username}` })));
      }, 300);
      return undefined;
    }
    return closeSuggest();
  }
  function paintSuggest(rows) {
    const box = node("accountSuggest"); if (!box) return;
    X.suggest = rows; box.hidden = !rows.length;
    box.innerHTML = rows.map((r, i) => `<button type="button" data-suggest="${i}">${ico(r.icon)}<span><b>${esc(r.title)}</b>${r.text ? `<small>${esc(r.text)}</small>` : ""}</span></button>`).join("");
  }
  function pick(i) {
    const row = X.suggest[i], box = input(); if (!row || !box) return;
    if (row.kind === "inline") return window.AccountPlusSheets?.inlineResults(row.bot, row.query);
    if (row.kind === "command") { closeSuggest(); return setInput(row.value); }
    const at = box.selectionStart;
    box.setRangeText(`${row.value} `, at - row.cut, at, "end");
    closeSuggest(); touched(); box.focus();
  }

  // ---------- Jildlar ----------
  function folderTest(f) {
    const inc = new Set([...(f.pinned || []), ...(f.include || [])].map(String)), exc = new Set((f.exclude || []).map(String));
    return (d) => {
      const id = String(d.id);
      if (inc.has(id)) return true;
      if (exc.has(id) || (f.exclude_archived && d.archived) || (f.exclude_muted && d.muted && !Number(d.mentions)) || (f.exclude_read && !Number(d.unread) && !d.unread_mark && !Number(d.mentions))) return false;
      const person = d.is_user && !d.is_bot;
      return !!((f.contacts && person && d.contact) || (f.non_contacts && person && !d.contact) || (f.groups && d.is_group) || (f.broadcasts && d.is_channel && !d.is_group) || (f.bots && d.is_bot));
    };
  }
  const folderDefs = () => X.folders.map((f) => [`f:${f.id}`, f.title, folderTest(f)]);
  async function loadFolders() {
    sameAccount();
    const account = X.account, r = await K.tool("folders");
    if (!r?.ok || account !== X.account) return r;
    X.folders = r.items || [];
    bridge()?.dialogs?.({ force: true });
    return r;
  }

  // ---------- Jonli holat: yozmoqda, onlayn, o'zgargan suhbatlar ----------
  const healthy = () => Date.now() - X.pulseAt < HEALTH_MS;
  const typing = (peer) => { const t = healthy() ? X.typing.get(String(peer)) : null; return t ? `${t.name ? `${t.name} ` : ""}${t.label}${t.n > 1 ? ` (+${t.n - 1})` : ""}...` : ""; };
  function isOnline(d) {
    if (!d?.is_user || d.is_bot) return false;
    const p = X.online.get(String(d.id));
    return p ? !!p.on : d.status === "online";
  }
  function status(peer) {
    const t = typing(peer); if (t) return t;
    const p = X.online.get(String(peer));
    return !p ? "" : p.on ? "onlayn" : p.at ? `${K.when(p.at)} da kirgan` : "";
  }
  async function pulse() {
    const S = state();
    if (!S.active || S.mode !== "telegram" || document.hidden || X.pulseBusy) return;
    sameAccount();
    X.pulseBusy = true;
    const account = X.account;
    const peers = [S.currentPeer, ...(S.dialogs || []).filter((d) => d.is_user && !d.is_bot && !d.self).slice(0, 60).map((d) => d.id)].filter((x) => /^\d+$/.test(String(x ?? ""))).map(String);
    const r = await K.tool("pulse", "", { since: X.seq, peers: [...new Set(peers)] });
    X.pulseBusy = false;
    if (!r?.ok || account !== String(chat().accountId?.() || "primary")) return;
    const first = X.seq < 0, before = JSON.stringify([[...X.typing], [...X.online]]);
    X.seq = r.seq; X.pulseAt = Date.now();
    X.typing = new Map((r.typing || []).map((t) => [String(t.peer), t]));
    Object.entries(r.online || {}).forEach(([id, p]) => X.online.set(id, p));
    if (before !== JSON.stringify([[...X.typing], [...X.online]])) { bridge()?.dialogs?.(); chat().refreshHeader?.(); }
    if (!first && ((r.changed || []).length || r.restart) && Date.now() - X.refreshAt > 2000) { X.refreshAt = Date.now(); bridge()?.poll?.({ dialogs: true }); }
  }

  // ---------- Qoralamalar ----------
  const draftSync = () => store.get("draftSync", false) === true;
  const draftFor = (d) => String(d?.draft || "");
  /** Suhbatdan chiqilganda: faqat foydalanuvchi sozlamada yoqqan bo'lsa Telegramga yoziladi. */
  function leaving(peer, text) {
    if (!draftSync() || !peer || threadId()) return;
    const S = state(), d = (S.dialogs || []).find((x) => String(x.id) === String(peer));
    if (!d || draftFor(d).trim() === String(text || "").trim()) return;
    d.draft = String(text || "").trim();
    K.tool("draft_save", peer, { text: d.draft }, true);
  }

  // ---------- Kichik so'rov oynasi ----------
  function ask({ title, label, value = "", icon = "edit", ok = "Saqlash", max = 200, sub = "", area = false }) {
    return new Promise((resolve) => {
      const box = K.sheet({ title, sub, icon, cls: "ak-confirm", body: `<label class="ak-field"><span>${esc(label)}</span>${area ? `<textarea rows="4" maxlength="${max}" data-autofocus>${esc(value)}</textarea>` : `<input value="${esc(value)}" maxlength="${max}" data-autofocus>`}</label>`, foot: `<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-ok>${esc(ok)}</button>`, onClose: (r) => resolve(typeof r === "string" ? r : null) });
      const done = () => box.close(String(box.$("input, textarea").value || "").trim());
      box.on("click", "[data-ok]", done).on("keydown", "input", (_n, e) => { if (e.key === "Enter") { e.preventDefault(); done(); } });
    });
  }

  // ---------- Ulash ----------
  function activate() {
    sameAccount(); updateFormat();
    if (!X.folders.length) loadFolders();
    if (!X.timer && typeof setInterval === "function") X.timer = setInterval(() => pulse().catch(() => { X.pulseBusy = false; }), 3000);
  }
  function deactivate() { clearInterval(X.timer); X.timer = null; closeSuggest(); }
  function plusAction(name, b) {
    const S = state(), sheets = window.AccountPlusSheets;
    if (name === "leave-thread") return leaveThread();
    if (name === "latest") return toLatest();
    if (name === "unquote") { X.quote = null; return updateFormat(); }
    if (name === "key") { if (b.dataset.kind !== "text") return toast("Bu tugma faqat Telegramning o'zida ishlaydi.", "info"); setInput(b.dataset.value); return bridge()?.send?.(); }
    if (name === "join") return sheets?.join(String(S.currentPeer), S.currentName);
    if (name === "mute") return sheets?.write("mute", String(S.currentPeer), { hours: 0 }, "Ovozsiz qilindi", true);
    if (name === "unmute") return sheets?.write("unmute", String(S.currentPeer), {}, "Ovozi yoqildi", true);
    return undefined;
  }
  function init() {
    ["accountPlusTop", "accountPlusJoin", "accountPlusKeyboard", "accountFormatBar"].forEach((id) => node(id)?.addEventListener("click", (event) => {
      const b = event.target.closest("button"); if (!b) return;
      if (b.dataset.format) format(b.dataset.format);
      else if (b.dataset.option) { X.opts[b.dataset.option] = !X.opts[b.dataset.option]; touched(); updateFormat(); }
      else if (b.dataset.plus) plusAction(b.dataset.plus, b);
    }));
    node("accountFormatBar")?.addEventListener("mousedown", (event) => { if (event.target.closest("[data-format]")) event.preventDefault(); }); // belgilangan matn yo'qolmasin
    node("btnAccountFormat")?.addEventListener("click", () => { X.formatOpen = !X.formatOpen; updateFormat(); input()?.focus?.(); });
    node("accountSuggest")?.addEventListener("click", (event) => { const b = event.target.closest("[data-suggest]"); if (b) pick(Number(b.dataset.suggest)); });
    const box = input();
    box?.addEventListener("input", suggest);
    box?.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && X.suggest.length) { event.stopPropagation(); return closeSuggest(); }
      if (event.key === "Tab" && X.suggest.length) { event.preventDefault(); return pick(0); }
      if (!(event.ctrlKey || event.metaKey) || event.altKey || state().mode !== "telegram") return undefined;
      const key = String(event.key).toLowerCase();
      const kind = event.shiftKey ? { x: "strike", m: "code", p: "spoiler" }[key] : { b: "bold", i: "italic", u: "underline", k: "link" }[key];
      if (!kind) return undefined;
      event.preventDefault(); event.stopPropagation();
      return format(kind);
    });
  }
  init();

  return {
    textHtml, toMarkup, above, below, outside, signature, tickHtml, messageClick, rendered,
    readApi, opening, thread, frozen, toLatest, loadNewer, openThread, openAround, openExternal,
    compose, sent, queue, hasMarkup, contextItems, messageAction, edit, suggest,
    folderDefs, folderTest, loadFolders, folders: () => X.folders, dialogFor, remember, cardType,
    healthy, typing, isOnline, status, pulse, draftSync, draftFor, leaving, ask, setInput, activate, deactivate, num,
  };
})();

/* Yuborish navbati: Enter bosilgan zahoti xabar chatda ko'rinadi, tarmoq ishi orqada ketadi.
   Tartib saqlanadi (har suhbatda bittadan). Ketmagan xabar yo'qolmaydi: «Qayta» yoki «O'chirish».
   Bu fayl faqat egasi yuborgan narsani uzatadi; o'zicha hech narsa yubormaydi. */
window.AccountOutbox = (() => {
  const CONFIRM_KEY = "account.confirmSend", LOOKS = 5, PAUSE = 500, KEEP = 60000;
  const KINDS = { photo: "rasm", video: "video", voice: "ovozli xabar", round: "dumaloq video", video_note: "dumaloq video", audio: "audio", document: "fayl", gif: "gif" };
  const TOOLS = { sticker_send: "stiker", dice: "O'yin", inline_send: "Bot natijasi" };
  let rows = [], seq = 0;
  const chains = new Map(); // suhbat -> oxirgi va'da
  const done = new Map();   // Telegramdagi id -> vaqti: haqiqiy nusxa ikkinchi marta jonlanmasin

  const chat = () => window.AccountChat;
  const bridge = () => chat()?.bridge;
  const state = () => bridge()?.S || {};
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const ico = (name, cls) => window.AccountKit?.ico?.(name, cls) || "";
  const esc = (value) => window.AccountKit?.esc?.(value) ?? "";

  function confirmOn() { try { return localStorage.getItem(CONFIRM_KEY) === "1"; } catch { return false; } }
  function setConfirm(on) { try { localStorage.setItem(CONFIRM_KEY, on ? "1" : "0"); } catch { window.toast?.("Saqlanmadi: xotira to'lgan", "error"); } }

  const idOf = (m) => String(bridge()?.idOf?.(m) ?? m?.id ?? "");
  const here = (row) => row.accountId === (chat()?.accountId?.() || "primary") && row.peer === String(state().currentPeer ?? "");
  const claimed = (id) => done.has(String(id));
  function claim(row, id) {
    done.set(String(id), Date.now()); row.realId = String(id);
    if (done.size > 200) done.delete(done.keys().next().value);
  }

  /** Telegram qaytargan ro'yxatda shu xabarning o'zi bormi? */
  function arrived(row) {
    if (row.realId) return true;
    if (!here(row)) return false;
    const list = state().messages || [];
    const found = row.sentId
      ? list.find((m) => idOf(m) === row.sentId)
      : row.text && list.find((m) => m.out && Number(idOf(m)) > row.known && !claimed(idOf(m)) && !rows.some((x) => x !== row && x.sentId === idOf(m)) && String(m.text || "").trim() === row.text);
    if (found) claim(row, idOf(found));
    return !!found;
  }

  const mine = (peer) => rows.filter((row) => row.peer === String(peer) && row.accountId === (chat()?.accountId?.() || "primary") && !arrived(row));
  const signature = (peer) => mine(peer).map((row) => `${row.id}:${row.state}:${row.error}`).join(",");

  function html(peer) {
    const list = mine(peer);
    if (!list.length || !bridge()?.html) return "";
    const before = (state().messages || []).at(-1);
    return list.map((row, i) => {
      const fresh = !row.drawn; row.drawn = true;
      const failed = row.state === "failed";
      const sent = row.state === "sent";
      const tick = sent ? "" : failed ? `<span class="tg-check ob-bad" title="Yuborilmadi">!</span>` : `<span class="tg-check ob-wait" title="Yuborilmoqda">${ico("clock")}</span>`;
      const above = row.media ? `<div class="tg-media-chip ob-media">${ico(row.icon)}<span>${esc(row.media)}</span>${failed || sent ? "" : '<span class="tg-spinner"></span>'}</div>` : "";
      const below = failed ? `<div class="ob-fail" role="alert"><span>${esc(row.error)}</span><button type="button" data-outbox-retry="${row.id}">${ico("refresh", "sm")}Qayta yuborish</button><button type="button" data-outbox-remove="${row.id}">O'chirish</button></div>` : "";
      return bridge().html({ id: row.id, out: true, text: row.text, date: row.date, reply_to: row.reply?.id || 0, reply_text: row.reply?.text || "" }, false,
        { local: true, first: i === 0 && !before?.out, last: i === list.length - 1, fresh, tick, above, below, cls: `outbox${failed ? " failed" : ""}` });
    }).join("");
  }

  const paint = (row, options = { preserveScroll: true }) => { if (here(row) && state().mode === "telegram") bridge()?.render?.(options); };
  const drop = (row) => { rows = rows.filter((x) => x !== row); };

  function push(pending, { reply = null } = {}) {
    const S = state(), file = pending.payload?.file, args = pending.args || {};
    const kind = KINDS[pending.payload?.kind] || (file ? "fayl" : "");
    const tool = TOOLS[pending.tool];
    const [icon, label] = kind ? bridge().kindInfo(kind) : tool === "stiker" ? bridge().kindInfo(tool) : tool ? ["dice", tool] : ["", ""];
    const row = {
      id: `o${++seq}`, p: pending, state: "sending", error: "", sentId: "", realId: "", drawn: false,
      accountId: String(pending.accountId || chat()?.accountId?.() || "primary"), peer: String(pending.peer),
      text: String(pending.tool ? args.text || "" : pending.live ? pending.payload?.text || "" : pending.text || "").trim(),
      reply, icon, media: kind === "fayl" ? pending.media?.name || label : label, date: Math.floor(Date.now() / 1000),
      known: (S.messages || []).reduce((max, m) => Math.max(max, Number(idOf(m)) || 0), 0),
    };
    rows.push(row);
    // Ro'yxatda ham darhol ko'rinsin
    const dialog = (S.dialogs || []).find((d) => String(d.id) === row.peer);
    if (dialog) { Object.assign(dialog, { last: row.text, last_out: true, last_kind: kind || (tool === "stiker" ? tool : ""), date: row.date }); bridge()?.dialogs?.(); }
    enqueue(row);
    return row.id;
  }

  function enqueue(row) {
    const key = `${row.accountId}:${row.peer}`;
    const next = (chains.get(key) || Promise.resolve()).then(() => deliver(row)).catch((e) => fail(row, e?.message));
    chains.set(key, next);
    next.finally(() => { if (chains.get(key) === next) chains.delete(key); });
  }

  function request(row) {
    const p = row.p, common = { accountId: row.accountId, source: "desktop", confirm: true };
    if (p.tool) return bridge().api("/api/account", "POST", { action: "tools", tool: p.tool, peer: p.peer, args: p.args || {}, ...common });
    if (p.live) return bridge().api("/api/live", "POST", { ...p.payload, ...common });
    return bridge().api("/api/account", "POST", { action: "send", peer: p.peer, text: p.text, replyTo: p.replyTo || 0, ...common });
  }

  /** Haqiqiy nusxa ro'yxatga tushguncha yangilab turadi (boshqa so'rov ketayotgan bo'lsa u o'tkazib yuboriladi). */
  async function settle(row) {
    for (let i = 0; i < LOOKS && here(row) && !arrived(row); i++) {
      if (i) await wait(PAUSE);
      await chat()?.refreshLive?.();
    }
    return arrived(row);
  }

  async function deliver(row) {
    if (!rows.includes(row)) return;
    let r;
    try { r = await request(row); }
    catch (e) { r = { ok: false, error: e?.message || "Aloqa xatosi", lost: true }; }
    if (here(row)) bridge()?.link?.("messages", r);
    if (r?.ok) {
      row.sentId = String(r.id || r.msg_id || ""); row.state = "sent";
      release(row); paint(row);
      // Navbat kutib qolmaydi: keyingi xabar darhol ketadi, haqiqiy nusxa esa fonda almashadi
      settle(row).then((ok) => { if (ok) { drop(row); paint(row); } else setTimeout(() => { drop(row); paint(row); }, KEEP); });
      return;
    }
    // Javob yo'lda yo'qolgan bo'lishi mumkin: qayta yuborishdan oldin xabar bor-yo'qligi tekshiriladi
    if (row.text && await settleOnce(row)) { release(row); drop(row); return paint(row); }
    fail(row, r?.error);
  }
  async function settleOnce(row) { await chat()?.refreshLive?.(); return arrived(row); }
  function fail(row, error) {
    row.state = "failed"; row.error = String(error || "Yuborilmadi").slice(0, 160);
    if (!here(row)) window.toast?.(`${row.p.name || "Suhbat"}: xabar ketmadi`, "error");
    paint(row);
  }
  function release(row) {
    const file = row.p.payload?.file;
    if (file && window.desktopAPI?.accountRelease) { try { Promise.resolve(window.desktopAPI.accountRelease(file)).catch(() => {}); } catch { /* keyin tozalanadi */ } }
  }

  /** Ketmagan xabar tugmalari. true: bosish shu yerda tugadi. */
  function click(event) {
    const button = event?.target?.closest?.("[data-outbox-retry], [data-outbox-remove]");
    if (!button) return false;
    const id = button.dataset.outboxRetry || button.dataset.outboxRemove;
    const row = rows.find((x) => x.id === id && x.state === "failed");
    if (!row) return true;
    if (button.dataset.outboxRetry) { row.state = "sending"; row.error = ""; paint(row); enqueue(row); }
    else { release(row); drop(row); paint(row); }
    return true;
  }

  return { confirmOn, setConfirm, push, html, signature, claimed, click, size: () => rows.length };
})();

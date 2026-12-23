/* Telegram media: oqim manbasi, chatdagi rasm/video/GIF/dumaloq video/fayl bloklari, albom mozaikasi,
   ovozli xabar va qo'shiq pleyeri. Fayl lokal keshga bo'laklab tushadi va yuklanayotganda ham ochiladi (tgmedia://). */
window.AccountMedia = (() => {
  const K = window.AccountKit;
  const { esc, ico, clock, size } = K;
  const VISUAL = new Set(["rasm", "video", "gif", "dumaloq video", "stiker"]);
  const MB = 1048576;
  const node = (id) => document.getElementById(id);
  const chat = () => window.AccountChat;
  const S = () => chat()?.bridge?.S || { messages: [], currentPeer: null };
  const midOf = (m) => String(m?.msg_id ?? m?.id ?? "");
  const kindOf = (m) => String(m?.media_kind || m?.kind || "").toLowerCase();
  const accountId = () => String(chat()?.accountId?.() || "primary");
  const rowOf = (id) => S().messages.find((m) => midOf(m) === String(id));
  const isProtected = (m) => chat()?.bridge?.isProtected?.(m) === true;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const toast = (text, kind = "info") => showToast(text, kind);
  const auto = () => ({ photo: true, gif: true, voice: true, ...K.store.get("media.auto", {}) });
  const saveAuto = (patch) => K.store.set("media.auto", { ...auto(), ...patch });

  // ---------- Manba: bitta xabar mediasi (yuklanish holati bilan) ----------
  const sources = new Map();

  class Source {
    constructor(account, peer, id) { this.account = account; this.peer = String(peer); this.id = String(id); this.state = null; this.error = ""; this.users = new Map(); this.busy = false; }
    get url() { return this.state ? `tgmedia://m/${this.state.key}` : ""; }
    get done() { return !!this.state?.done; }
    get percent() { return this.state?.size ? Math.min(100, Math.round((this.state.have / this.state.size) * 100)) : 0; }
    ask(tool, args) { return K.request("/api/account", { action: "tools", tool, peer: this.peer, args, accountId: this.account }); }
    use(token, fn = () => {}) {
      this.users.set(token, fn);
      if (this.done) queueMicrotask(() => { if (this.users.get(token) === fn) fn(this); });
      else { this.error = ""; this.pull(); }
      return this;
    }
    drop(token) {
      if (!this.users.delete(token) || this.users.size || this.done) return;
      // Hech kim kutmayapti: katta video fonda bekorga yuklanmasin
      setTimeout(() => { if (!this.users.size && this.state && !this.done) this.ask("media_stop", { key: this.state.key }); }, 1500);
    }
    tell() { [...this.users.values()].forEach((fn) => { try { fn(this); } catch (e) { console.error(e); } }); }
    async pull() {
      if (this.busy) return;
      this.busy = true;
      let failed = 0;
      for (let turn = 0; this.users.size && !this.done; turn += 1) {
        const r = await this.ask("media_open", { msgId: Number(this.id), ...(this.state && !this.error ? { key: this.state.key } : {}) });
        if (r?.ok && r.key) { failed = 0; this.state = { key: r.key, size: r.size, have: r.have, done: r.done, mime: r.mime || "", name: r.name || "" }; this.error = r.error || ""; }
        else if (this.state && (failed += 1) < 3) { await sleep(1200); continue; } // qisqa uzilish
        else this.error = r?.error || "Media yuklanmadi";
        this.tell();
        if (this.error) break;
        if (!this.done) await sleep(turn < 4 ? 300 : 900);
      }
      this.busy = false;
      if (this.users.size && !this.done && !this.error) this.pull();
    }
    /** To'liq yuklangach qaytadi; progress har qadamda chaqiriladi. */
    ready(token, progress) {
      return new Promise((resolve, reject) => {
        this.use(token, () => {
          progress?.(this);
          if (this.error) { this.drop(token); reject(new Error(this.error)); } else if (this.done) { this.drop(token); resolve(this); }
        });
      });
    }
  }
  function source(peer, id, account = accountId()) {
    const key = `${account}:${peer}:${id}`;
    if (!sources.has(key)) {
      sources.set(key, new Source(account, peer, id));
      if (sources.size > 400) for (const [k, s] of sources) { if (!s.users.size) { sources.delete(k); if (sources.size <= 300) break; } }
    }
    return sources.get(key);
  }
  /** Chatda allaqachon yuklangan rasm manzili (qayta so'ramasdan). */
  function still(peer, id) { const s = sources.get(`${accountId()}:${peer}:${id}`); return s?.done && /^image\//.test(s.state.mime) ? s.url : ""; }
  /** Kesh tozalanganda eski manzillar ishlamaydi: hammasi qayta so'raladi. */
  function forget() { sources.clear(); live.clear(); }

  // ---------- Kichik bildirishnoma (amal tugmasi bilan) ----------
  let snackTimer = 0;
  function snack(text, label = "", fn = null) {
    let box = node("tmSnack");
    if (!box) { box = document.createElement("div"); box.id = "tmSnack"; box.className = "ak-scope tm-snack"; box.setAttribute("data-raw-emoji", ""); document.body.appendChild(box); }
    box.innerHTML = `${ico("check", "sm")}<span>${esc(text)}</span>${label ? `<button type="button">${esc(label)}</button>` : ""}`;
    box.querySelector("button")?.addEventListener("click", () => { box.classList.remove("on"); fn?.(); });
    requestAnimationFrame(() => box.classList.add("on"));
    clearTimeout(snackTimer); snackTimer = setTimeout(() => box.classList.remove("on"), 5000);
  }

  // ---------- Bloklar ----------
  const ring = '<svg class="tm-ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21.5" pathLength="100"/></svg>';
  /** Haqiqiy nisbatni saqlab, chat pufagiga sig'diradi. */
  function fit(w, h, { maxW = 340, maxH = 380, minW = 130, minH = 90 } = {}) {
    if (!(w > 0 && h > 0)) return [300, 200];
    const k = Math.min(maxW / w, maxH / h, 1.6);
    return [Math.round(Math.max(minW, w * k)), Math.round(Math.max(minH, h * k))];
  }
  const isImageFile = (m) => kindOf(m) === "fayl" && /^image\/(png|jpe?g|webp|gif|bmp|avif)$/.test(String(m.mime || ""));
  const isVideoFile = (m) => kindOf(m) === "fayl" && /^video\//.test(String(m.mime || ""));
  const viewable = (m) => !!m && !isProtected(m) && (["rasm", "video", "gif"].includes(kindOf(m)) || isImageFile(m) || isVideoFile(m));

  function cell(m, style = "", cls = "") {
    const id = midOf(m), kind = kindOf(m), av = m.av || {}, thumb = chat()?.thumb?.(id) || "";
    const video = kind === "video", gif = kind === "gif";
    const autoKind = kind === "rasm" ? "photo" : gif ? "gif" : kind === "stiker" ? "sticker" : "";
    const pill = video ? `<span class="tm-pill" data-pill="${esc(id)}">${ico("video", "sm")}${av.dur ? clock(av.dur) : size(m.media_size) || "Video"}</span>` : gif ? '<span class="tm-pill">GIF</span>' : "";
    const label = { rasm: "Rasm", video: "Video", gif: "GIF", stiker: "Stiker" }[kind] || "Media";
    return `<button type="button" class="tg-media tg-visual tm-v${thumb ? " has-thumb" : ""}${kind === "stiker" ? " sticker" : ""}${cls}" style="${style}" data-open-media="${esc(id)}" data-thumb-id="${esc(id)}"${autoKind ? ` data-auto="${autoKind}"` : ""} aria-label="${label}">
      ${thumb ? `<img class="tg-thumb" src="${thumb}" alt="">` : ""}<span class="tg-media-ph">${ico(video ? "video" : kind === "stiker" ? "smile" : "image")}</span>${video ? `<span class="tm-badge">${ico("play")}</span>` : ""}${pill}</button>`;
  }

  function roundBlock(m) {
    const id = midOf(m), thumb = chat()?.thumb?.(id) || "";
    return `<div class="tm-round" data-round="${esc(id)}"><button type="button" class="tg-visual tm-v round${thumb ? " has-thumb" : ""}" data-round-play="${esc(id)}" data-thumb-id="${esc(id)}" aria-label="Dumaloq videoni ko'rish">
      ${thumb ? `<img class="tg-thumb" src="${thumb}" alt="">` : ""}<span class="tg-media-ph">${ico("video")}</span><span class="tm-badge">${ico("play")}</span></button>${ring}<span class="tm-pill" data-round-time>${clock(m.av?.dur || 0)}</span></div>`;
  }

  /** To'lqin: 100 ta qiymat (0–31) xabar uzunligiga mos ustunlarga siqiladi. */
  function bars(wave, seconds) {
    const src = Array.isArray(wave) && wave.length ? wave : [];
    const count = Math.round(Math.min(58, Math.max(28, 26 + (Number(seconds) || 0) * 0.7)));
    const peak = Math.max(1, ...src);
    let d = "";
    for (let i = 0; i < count; i += 1) {
      const part = src.slice(Math.floor((i * src.length) / count), Math.max(Math.floor((i * src.length) / count) + 1, Math.floor(((i + 1) * src.length) / count)));
      const h = part.length ? 2 + (Math.max(...part) / peak) * 18 : 3 + ((i * 7) % 5);
      d += `M${i * 4 + 2} ${(12 - h / 2).toFixed(1)}v${h.toFixed(1)}`;
    }
    return { d, width: count * 4 };
  }
  const playIcons = `<span class="tm-i play">${ico("play")}</span><span class="tm-i pause">${ico("pause")}</span>${ring}`;

  function audioBlock(m) {
    const id = midOf(m), av = m.av || {}, music = kindOf(m) === "audio";
    if (!music) {
      const w = bars(av.wave, av.dur);
      return `<div class="tm-audio voice" data-audio-id="${esc(id)}"><button type="button" class="tm-play" data-audio-play="${esc(id)}" aria-label="Ovozli xabarni tinglash">${playIcons}</button>
        <span class="tm-abody"><span class="tm-wave" data-audio-seek="${esc(id)}" style="width:${w.width}px"><svg viewBox="0 0 ${w.width} 24"><path d="${w.d}"/></svg><svg class="on" viewBox="0 0 ${w.width} 24"><path d="${w.d}"/></svg></span>
        <small data-audio-time="${esc(clock(av.dur || 0))}">${av.dur ? clock(av.dur) : esc(size(m.media_size) || "Ovozli xabar")}</small></span></div>`;
    }
    const title = av.title || m.file_name || "Audio";
    const foot = [av.performer, av.dur ? clock(av.dur) : "", size(m.media_size)].filter(Boolean).join(" · ");
    return `<div class="tm-audio music" data-audio-id="${esc(id)}"><button type="button" class="tm-play" data-audio-play="${esc(id)}" aria-label="Qo'shiqni tinglash">${playIcons}<span class="tm-i note">${ico("music")}</span></button>
      <span class="tm-abody"><b title="${esc(title)}">${esc(title)}</b><span class="tm-line" data-audio-seek="${esc(id)}"><i></i></span><small data-audio-time="${esc(foot)}">${esc(foot)}</small></span></div>`;
  }

  const FILE_COLORS = [[/^(pdf)$/, "red"], [/^(zip|rar|7z|tar|gz|iso)$/, "amber"], [/^(xls|xlsx|csv|ods)$/, "green"], [/^(ppt|pptx|key)$/, "orange"], [/^(apk|exe|msi|dmg)$/, "violet"]];
  const PART = /^Qism (\d{1,4})\/(\d{1,4}) · (.{1,200}) · ([\d.]+ [KMGT]?B) · #(q[0-9a-f]{10})$/;
  /** Bo'laklab yuborilgan katta faylning bir qismi: {n, of, name, total, mark, rest} (rest: foydalanuvchi izohi). */
  function partOf(m) {
    if (!m || m.part) return m?.part || null;
    const text = String(m.text || ""), cut = text.indexOf("\n"), hit = PART.exec(cut < 0 ? text : text.slice(0, cut));
    if (!hit || !String(m.file_name || "").endsWith(`.${hit[1].padStart(3, "0")}`)) return null;
    return { n: Number(hit[1]), of: Number(hit[2]), name: hit[3], total: hit[4], mark: hit[5], rest: cut < 0 ? "" : text.slice(cut + 1), cut: cut < 0 ? text.length : cut + 1 };
  }
  /** Texnik qator ko'rinmaydi, bezaklar o'z joyida qoladi. */
  function plain(m) {
    const part = partOf(m); if (!part || m.part) return m;
    return { ...m, part, text: part.rest, entities: (m.entities || []).map((e) => ({ ...e, o: e.o - part.cut })).filter((e) => e.o >= 0) };
  }
  function fileBlock(m) {
    const part = partOf(m), id = midOf(m), name = part?.name || m.file_name || "Fayl";
    const ext = (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] || "").toLowerCase();
    const color = FILE_COLORS.find(([re]) => re.test(ext))?.[1] || "blue";
    const picture = isImageFile(m);
    const thumb = picture ? chat()?.thumb?.(id) || "" : "";
    const sub = part ? `${part.total} · ${part.n}/${part.of} qism` : size(m.media_size) || "Fayl";
    return `<button type="button" class="tg-file tm-file${part ? " part" : ""}" data-file-id="${esc(id)}" title="${picture ? "Ochish" : part ? "Butun faylni bitta qilib yuklab olish" : "Yuklab olish"}"><span class="tm-ficon ${color}">${thumb ? `<img src="${thumb}" alt="">` : `<em>${esc(ext || "fayl")}</em>`}<span class="tm-fover">${ico(picture ? "eye" : "download")}</span>${ring}</span>
      <span><b title="${esc(name)}">${esc(name)}</b><small data-file-sub="${esc(sub)}">${esc(sub)}</small></span></button>`;
  }

  /** account-chat.js dan: himoyalanmagan media bloki ("" = boshqa tur). */
  function block(m) {
    const kind = kindOf(m), av = m.av || {};
    if (kind === "dumaloq video") return roundBlock(m);
    if (kind === "stiker") { const [w, h] = fit(av.w || 512, av.h || 512, { maxW: 180, maxH: 180, minW: 60, minH: 60 }); return cell(m, `width:${w}px;aspect-ratio:${w}/${h}`); }
    if (VISUAL.has(kind)) { const [w, h] = fit(av.w, av.h, m.text ? { minW: 240 } : {}); return cell(m, `width:${w}px;aspect-ratio:${w}/${h}`, av.spoiler && !shown.has(`${S().currentPeer}:${midOf(m)}`) ? " spoiler" : ""); }
    if (kind === "ovozli xabar" || kind === "audio") return audioBlock(m);
    if (kind === "fayl") return fileBlock(m);
    return "";
  }
  /** Pufak kengligi: matn media enidan oshib ketmasin. */
  function width(m, list) {
    if (list?.length > 1) return 360;
    const kind = kindOf(m);
    return ["rasm", "video", "gif"].includes(kind) ? fit(m.av?.w, m.av?.h, m.text ? { minW: 240 } : {})[0] : 0;
  }

  // ---------- Albom mozaikasi ----------
  /** Qatorlarga bo'lish: hamma bo'linishlardan balandligi eng tabiiysi tanlanadi. */
  function mosaic(ratios, W = 360) {
    const n = ratios.length, target = n < 3 ? 260 : n < 6 ? 340 : 430;
    let best = null;
    for (let mask = 0; mask < 1 << (n - 1); mask += 1) {
      const rows = [[]];
      for (let i = 0; i < n; i += 1) { rows[rows.length - 1].push(i); if (i < n - 1 && mask & (1 << i)) rows.push([]); }
      if (rows.some((r) => r.length > 4)) continue;
      const heights = rows.map((r) => W / r.reduce((s, i) => s + ratios[i], 0));
      let cost = Math.abs(heights.reduce((a, b) => a + b, 0) - target);
      heights.forEach((h, i) => { if (h < 80) cost += (80 - h) * 6; if (h > 260) cost += (h - 260) * 2; if (i && Math.abs(h - heights[i - 1]) > 90) cost += 25; });
      if (!best || cost < best.cost) best = { cost, rows };
    }
    return best.rows;
  }
  function album(list) {
    const ratios = list.map((m) => { const { w, h } = m.av || {}; return w > 0 && h > 0 ? Math.min(2.2, Math.max(0.55, w / h)) : 1.2; });
    return `<div class="tm-album">${mosaic(ratios).map((row) => {
      const sum = row.reduce((s, i) => s + ratios[i], 0);
      return `<div class="tm-arow" style="aspect-ratio:${Math.min(4.6, sum).toFixed(3)}">${row.map((i) => `<div class="tm-acell" style="flex:${ratios[i].toFixed(3)} 1 0" data-message-id="${esc(midOf(list[i]))}">${cell(list[i])}</div>`).join("")}</div>`;
    }).join("")}</div>`;
  }

  // ---------- Ko'rinib turgan media: tiniq rasm, GIF va stiker o'zi ishga tushadi ----------
  const live = new Map(); // `${peer}:${id}` -> img/video: chat qayta chizilganda ham davom etadi
  const shown = new Set();
  const wanted = [];
  let working = 0, watcher = null;
  const liveKey = (id) => `${S().currentPeer}:${id}`;

  function mount(target, el) {
    if (el.parentNode === target) return;
    target.prepend(el); target.classList.add("has-thumb", "has-live");
    if (el.dataset.loop) el.play().catch(() => {});
  }
  function targets(id) { return [...(node("accountMessages")?.querySelectorAll(`[data-auto][data-thumb-id="${CSS.escape(String(id))}"]`) || [])]; }

  function want(id) {
    const m = rowOf(id), key = liveKey(id);
    if (!m || live.has(key) || wanted.includes(key) || isProtected(m)) return;
    const kind = kindOf(m), allow = auto(), bytes = Number(m.media_size) || 0;
    if (kind === "rasm" ? !allow.photo || bytes > 6 * MB : kind === "gif" ? !allow.gif || bytes > 10 * MB : kind !== "stiker" || bytes > 2 * MB) return;
    if (kind === "stiker" && !/^(image\/webp|video\/webm|application\/x-tgsticker|)$/.test(String(m.mime || ""))) return;
    wanted.push(key); pump();
  }
  function pump() {
    while (working < 3 && wanted.length) {
      const key = wanted.pop(); // oxirgi ko'ringani birinchi
      const cut = key.lastIndexOf(":"), peer = key.slice(0, cut), id = key.slice(cut + 1);
      if (peer !== String(S().currentPeer)) continue;
      const m = rowOf(id);
      if (!m) continue;
      working += 1;
      source(peer, id).ready("auto").then((s) => paintLive(key, id, m, s)).catch(() => {}).finally(() => { working -= 1; pump(); });
    }
  }
  async function paintLive(key, id, m, s) {
    const mime = s.state.mime || String(m.mime || "");
    let el;
    if (mime === "application/x-tgsticker") {
      el = await window.AccountSticker?.element?.(s.state.key);
      if (!el) return;
    } else if (/^video\//.test(mime)) {
      el = document.createElement("video");
      el.muted = true; el.loop = true; el.playsInline = true; el.dataset.loop = "1"; el.src = s.url;
      await new Promise((resolve, reject) => { el.onloadeddata = resolve; el.onerror = reject; });
    } else {
      el = new Image(); el.alt = ""; el.src = s.url;
      await el.decode();
    }
    el.classList.add("tm-live");
    live.set(key, el);
    if (live.size > 120) { const [old, gone] = live.entries().next().value; if (!gone.isConnected) { live.delete(old); } }
    if (key === liveKey(id)) targets(id).forEach((t) => mount(t, el));
  }

  function rendered(box) {
    if (!box?.querySelectorAll) return;
    if (!watcher && typeof IntersectionObserver === "function") {
      watcher = new IntersectionObserver((entries) => entries.forEach((e) => {
        const id = e.target.dataset.thumbId, el = live.get(liveKey(id));
        if (el?.dataset?.loop) { if (e.isIntersecting) el.play().catch(() => {}); else el.pause(); }
        if (e.isIntersecting) want(id);
      }), { root: box, rootMargin: "200px" });
    }
    watcher?.disconnect();
    box.querySelectorAll("[data-auto]").forEach((t) => {
      const el = live.get(liveKey(t.dataset.thumbId));
      if (el) mount(t, el);
      watcher?.observe(t);
    });
    if (R.id && R.peer === String(S().currentPeer)) { const holder = box.querySelector(`[data-round="${CSS.escape(R.id)}"]`); if (holder) attachRound(holder); }
    saves.forEach((_, key) => paintSave(key));
    paintAudio();
  }

  // ---------- Yuklab olish (to'g'ridan-to'g'ri diskka, account-attach.js ro'yxati orqali) ----------
  const saves = new Map(); // `${peer}:${id}` -> yuklash holati
  function paintSave(key) {
    const j = saves.get(key), cut = key.lastIndexOf(":");
    if (key.slice(0, cut) !== String(S().currentPeer)) return;
    node("accountMessages")?.querySelectorAll(`[data-file-id="${CSS.escape(key.slice(cut + 1))}"]`).forEach((f) => {
      f.classList.toggle("loading", !!j);
      f.style.setProperty("--d", j?.total ? (j.have / j.total) * 100 : 0);
      const sub = f.querySelector("[data-file-sub]");
      if (sub) sub.textContent = j ? `${size(j.have) || "0 KB"} / ${size(j.total)}${j.speed > 1024 ? ` · ${size(j.speed)}/s` : ""}` : sub.dataset.fileSub;
    });
  }
  function saving(j) {
    const key = `${j.chat}:${j.msg_id}`;
    if (["queued", "load"].includes(j.state)) saves.set(key, j); else saves.delete(key);
    paintSave(key);
  }
  const EXT = { rasm: "jpg", video: "mp4", gif: "mp4", "dumaloq video": "mp4", "ovozli xabar": "ogg", audio: "mp3", stiker: "webp" };
  function nameOf(m) {
    const own = partOf(m)?.name || m.file_name; if (own) return own;
    const d = new Date((Number(m.date) || 0) * 1000 || Date.now()), p = (n) => String(n).padStart(2, "0");
    const ext = ({ "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/webm": "webm", "audio/mp4": "m4a", "application/x-tgsticker": "tgs" })[String(m.mime || "")] || EXT[kindOf(m)] || "bin";
    return `${kindOf(m).split(" ")[0] || "fayl"}_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.${ext}`;
  }
  /** Yuklab olish. Ikkinchi bosish to'xtatadi; choose=true bo'lsa joyini so'raydi. */
  async function save(m, peer = S().currentPeer, choose = false) {
    if (isProtected(m)) return toast("Maxfiy media yuklab olinmaydi.", "warn");
    const busy = saves.get(`${peer}:${midOf(m)}`);
    if (busy) return window.AccountAttach?.stop(busy.job);
    return window.AccountAttach?.saveFile({ peer, id: midOf(m), name: nameOf(m), choose });
  }

  // ---------- Dumaloq video (chatning o'zida) ----------
  const R = { id: "", peer: "", el: null, src: null };
  function stopRound() {
    if (!R.id) return;
    const holder = node("accountMessages")?.querySelector(`[data-round="${CSS.escape(R.id)}"]`);
    R.src?.drop("round"); R.el?.pause(); R.el?.remove();
    if (holder) { holder.classList.remove("on", "wait", "playing"); holder.style.removeProperty("--d"); const t = holder.querySelector("[data-round-time]"); if (t) t.textContent = clock(rowOf(R.id)?.av?.dur || 0); }
    Object.assign(R, { id: "", peer: "", el: null, src: null });
  }
  function attachRound(holder) {
    holder.classList.add("on");
    holder.classList.toggle("playing", !!R.el && !R.el.paused); holder.classList.toggle("wait", !R.el?.currentSrc);
    if (R.el && R.el.parentNode !== holder.querySelector(".tm-v")) { const go = !R.el.paused || R.go; holder.querySelector(".tm-v").prepend(R.el); if (go) R.el.play().catch(() => {}); }
  }
  function playRound(id) {
    if (R.id === String(id)) { if (R.el.paused) { pauseAudio(); R.el.play().catch(() => {}); } else R.el.pause(); return; }
    stopRound(); pauseAudio();
    const el = document.createElement("video");
    el.playsInline = true; el.className = "tm-live";
    Object.assign(R, { id: String(id), peer: String(S().currentPeer), el, src: source(S().currentPeer, id), go: true });
    const holder = () => node("accountMessages")?.querySelector(`[data-round="${CSS.escape(String(id))}"]`);
    const sync = () => { const h = holder(); if (!h || R.el !== el) return; h.classList.toggle("playing", !el.paused); h.classList.toggle("wait", el.readyState < 3 && !el.paused); };
    const tick = () => { const h = holder(), all = el.duration || rowOf(id)?.av?.dur || 1; if (!h || R.el !== el) return; h.style.setProperty("--d", Math.min(100, (el.currentTime / all) * 100)); h.querySelector("[data-round-time]").textContent = clock(Math.max(0, all - el.currentTime)); if (!el.paused) requestAnimationFrame(tick); };
    el.addEventListener("play", () => { R.go = true; sync(); tick(); });
    el.addEventListener("pause", () => { if (el.isConnected) R.go = false; sync(); });
    el.addEventListener("playing", sync); el.addEventListener("waiting", sync);
    el.addEventListener("ended", stopRound);
    el.addEventListener("error", () => { if (R.el === el) { stopRound(); toast("Dumaloq video ochilmadi.", "error"); } });
    attachRound(holder());
    R.src.use("round", (s) => {
      if (R.el !== el) return;
      if (s.error) { toast(s.error, "error"); stopRound(); } else if (!el.src && s.url) { el.src = s.url; el.play().catch(() => {}); }
    });
  }

  // ---------- Ovoz va qo'shiq pleyeri ----------
  const A = { el: null, item: null, src: null, queue: [], rate: 1, repeat: 0, shuffle: false, order: [], volume: 1, muted: false, wait: false, seek: null };
  const REPEAT = ["Takrorlash o'chiq", "Ro'yxatni takrorlash", "Shu qo'shiqni takrorlash"];
  const RATES = [1, 1.25, 1.5, 2, 0.75];
  function itemOf(m) {
    const music = kindOf(m) === "audio", av = m.av || {};
    return { id: midOf(m), peer: String(S().currentPeer), account: accountId(), music, dur: Number(av.dur) || 0, chat: S().currentName || "",
      title: music ? av.title || m.file_name || "Audio" : m.out ? "Siz" : m.from_name || S().currentName || "Ovozli xabar", sub: music ? av.performer || S().currentName || "" : "Ovozli xabar" };
  }
  function queueOf(item) {
    if (item.peer !== String(S().currentPeer) || item.account !== accountId()) return A.queue;
    return S().messages.filter((m) => kindOf(m) === (item.music ? "audio" : "ovozli xabar") && !isProtected(m)).map(itemOf);
  }
  const total = () => (Number.isFinite(A.el?.duration) && A.el.duration > 0 ? A.el.duration : A.item?.dur || 0);

  function ensure() {
    if (A.el) return;
    A.el = new Audio(); A.el.preload = "auto";
    A.rate = Number(K.store.get("media.rate", 1)) || 1;
    A.repeat = [0, 1, 2].includes(K.store.get("media.repeat", 0)) ? K.store.get("media.repeat", 0) : 0; A.shuffle = K.store.get("media.shuffle", false) === true;
    const loud = Number(K.store.get("media.volume", 1)); A.volume = loud > 0 && loud <= 1 ? loud : 1; A.el.volume = A.volume;
    let frame = 0;
    const loop = () => { paintAudio(); frame = A.el.paused ? 0 : requestAnimationFrame(loop); };
    A.el.addEventListener("play", () => { if (!frame) loop(); });
    ["pause", "waiting", "playing", "seeked", "durationchange"].forEach((type) => A.el.addEventListener(type, () => { A.wait = type === "waiting"; paintAudio(); }));
    A.el.addEventListener("ended", () => { if (A.item?.music && (A.repeat === 2 || (A.repeat === 1 && A.queue.length < 2))) { A.el.currentTime = 0; return A.el.play(); } if (!step(1, true)) stopAudio(); });
    A.el.addEventListener("error", () => { if (A.item && A.el.getAttribute("src")) { toast("Bu audio formatini ochib bo'lmadi. Uni saqlab, boshqa dasturda oching.", "error"); stopAudio(); } });
    const session = navigator.mediaSession;
    [["play", toggleAudio], ["pause", toggleAudio], ["previoustrack", () => step(-1)], ["nexttrack", () => step(1)], ["stop", stopAudio]].forEach(([name, fn]) => { try { session?.setActionHandler(name, fn); } catch { /* qo'llanmaydi */ } });
  }
  function start(item, at = 0) {
    ensure(); stopRound();
    A.src?.drop("audio"); A.el.pause(); A.el.removeAttribute("src");
    A.queue = queueOf(item); A.item = item; A.seek = at; A.wait = true;
    A.src = source(item.peer, item.id, item.account);
    paintAudio();
    A.src.use("audio", (s) => {
      if (A.item !== item) return;
      if (s.error) { toast(s.error, "error"); return stopAudio(); }
      if (A.el.getAttribute("src") || !s.url) return;
      A.el.src = s.url; A.el.playbackRate = A.rate; A.el.defaultPlaybackRate = A.rate;
      if (at > 0) A.el.addEventListener("loadedmetadata", () => { if (A.item === item) A.el.currentTime = at * total(); }, { once: true });
      A.el.play().catch(() => { A.wait = false; paintAudio(); });
    });
    try { if (navigator.mediaSession) navigator.mediaSession.metadata = new MediaMetadata({ title: item.title, artist: item.sub, album: item.chat }); } catch { /* ixtiyoriy */ }
  }
  function toggleAudio() { if (!A.item) return; if (A.el.paused) { stopRound(); A.el.play().catch(() => {}); } else A.el.pause(); }
  function pauseAudio() { if (A.item && !A.el.paused) A.el.pause(); }
  function stopAudio() {
    if (!A.item) return;
    const old = A.item;
    A.src?.drop("audio"); A.item = null; A.src = null; A.wait = false;
    A.el.pause(); A.el.removeAttribute("src"); A.el.load();
    paintRow(old, false); paintBar();
    try { if (navigator.mediaSession) navigator.mediaSession.metadata = null; } catch { /* ixtiyoriy */ }
  }
  /** Aralash tartib: hozirgisi birinchi, yangi kelgan qo'shiqlar oxiriga qo'shiladi, har biri bir martadan chiqadi. */
  function mix(ids, old, now) {
    const kept = old.filter((id) => ids.includes(id)), fresh = ids.filter((id) => !kept.includes(id));
    for (let i = fresh.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [fresh[i], fresh[j]] = [fresh[j], fresh[i]]; }
    return kept.length ? [...kept, ...fresh] : [...fresh.filter((id) => id === now), ...fresh.filter((id) => id !== now)];
  }
  function ordered(list) {
    if (!A.shuffle || !A.item?.music) return list;
    A.order = mix(list.map((x) => x.id), A.order, A.item.id);
    return A.order.map((id) => list.find((x) => x.id === id));
  }
  function neighbour(dir) {
    const list = ordered(queueOf(A.item)), i = list.findIndex((x) => x.id === A.item.id);
    if (i < 0 || list.length < 2) return null;
    return list[i + dir] || (A.item.music && A.repeat === 1 ? list[(i + dir + list.length) % list.length] : null);
  }
  function step(dir, ended = false) {
    if (!A.item || (ended && !A.item.music && !auto().voice)) return false;
    if (dir < 0 && A.el.currentTime > 4) { A.el.currentTime = 0; return true; }
    const next = neighbour(dir); if (!next) return false;
    const old = A.item; start(next); paintRow(old, false);
    return true;
  }
  function seekTo(ratio) {
    const all = total();
    if (A.item && all) { A.el.currentTime = Math.max(0, Math.min(all - 0.05, ratio * all)); paintAudio(); }
  }
  function playAudio(id, at = 0) {
    if (A.item?.id === String(id) && A.item.peer === String(S().currentPeer)) return at ? seekTo(at) : toggleAudio();
    const m = rowOf(id);
    if (!m || isProtected(m)) return;
    const old = A.item; start(itemOf(m), at); if (old) paintRow(old, false);
  }
  function setVolume(value) {
    A.volume = Math.min(1, Math.max(0, value)); A.muted = A.volume === 0; A.el.volume = A.volume; A.el.muted = A.muted;
    if (A.volume) K.store.set("media.volume", A.volume);
    paintVolume();
  }
  function mute() { A.muted = !A.muted; if (!A.muted && !A.volume) { A.volume = 0.6; A.el.volume = 0.6; } A.el.muted = A.muted; paintVolume(); }
  function paintVolume() {
    const box = node("accountPlayer")?.querySelector(".tm-vol"); if (!box) return;
    const now = A.muted ? 0 : Math.round(A.volume * 100), range = box.querySelector("input");
    range.value = String(now); range.style.setProperty("--v", `${now}%`); box.classList.toggle("off", !now);
    box.querySelector("button").setAttribute("aria-pressed", String(!now));
  }
  function rate() { A.rate = RATES[(RATES.indexOf(A.rate) + 1) % RATES.length]; if (A.el) { A.el.playbackRate = A.rate; A.el.defaultPlaybackRate = A.rate; } K.store.set("media.rate", A.rate); paintBar(true); }

  function paintRow(item, active = true) {
    if (item.peer !== String(S().currentPeer)) return;
    const box = node("accountMessages")?.querySelector(`[data-audio-id="${CSS.escape(item.id)}"]`);
    if (!box) return;
    const all = total(), now = active ? A.el.currentTime : 0;
    box.classList.toggle("active", active); box.classList.toggle("playing", active && !A.el.paused); box.classList.toggle("wait", active && A.wait && !A.el.paused || active && !A.el.getAttribute("src"));
    box.style.setProperty("--p", `${active && all ? (now / all) * 100 : 0}%`);
    const time = box.querySelector("[data-audio-time]"), text = active ? `${clock(now)} / ${clock(all)}` : time.dataset.audioTime;
    if (time.textContent !== text) time.textContent = text;
  }
  function paintAudio() { if (A.item) paintRow(A.item); paintBar(); }
  let barSig = "";
  function paintBar(force = false) {
    const bar = node("accountPlayer");
    if (!bar) return;
    if (!A.item) { if (barSig) { barSig = ""; bar.classList.remove("on"); setTimeout(() => { if (!A.item) { bar.hidden = true; bar.innerHTML = ""; } }, 180); } return; }
    const sig = `${A.item.peer}:${A.item.id}:${A.rate}:${A.repeat}:${A.shuffle}:${A.queue.length}`;
    if (sig !== barSig || force || !bar.firstChild) {
      bar.innerHTML = `<button type="button" class="tm-pb" data-p="prev" title="Oldingi" aria-label="Oldingi"${neighbour(-1) ? "" : " disabled"}>${ico("skipBack")}</button>
        <button type="button" class="tm-pb main" data-p="toggle" aria-label="Ijro / pauza"><span class="tm-i play">${ico("play")}</span><span class="tm-i pause">${ico("pause")}</span></button>
        <button type="button" class="tm-pb" data-p="next" title="Keyingi" aria-label="Keyingi"${neighbour(1) ? "" : " disabled"}>${ico("skipNext")}</button>
        <button type="button" class="tm-pt" data-p="jump" title="Xabarga o'tish"><b>${esc(A.item.title)}</b><small>${esc(A.item.sub)}</small></button>
        <span class="tm-ptime"></span>${A.item.music ? `<button type="button" class="tm-pb${A.shuffle ? " on" : ""}" data-p="shuffle" title="Aralash tartib" aria-label="Aralash tartib" aria-pressed="${A.shuffle}">${ico("shuffle")}</button><button type="button" class="tm-pb${A.repeat ? " on" : ""}${A.repeat === 2 ? " one" : ""}" data-p="repeat" title="${REPEAT[A.repeat]}" aria-label="${REPEAT[A.repeat]}">${ico("repeat")}</button>` : ""}
        <span class="tm-vol"><button type="button" class="tm-pb" data-p="mute" title="Ovoz" aria-label="Ovozni o'chirish">${ico("volume")}</button><input type="range" min="0" max="100" step="1" data-p-volume aria-label="Ovoz balandligi"></span>
        <button type="button" class="tm-rate" data-p="rate" title="Tezlik">${A.rate}x</button><button type="button" class="tm-pb" data-p="close" title="Pleyerni yopish" aria-label="Pleyerni yopish">${ico("x")}</button><span class="tm-pline" data-p-seek><i></i></span>`;
      if (bar.hidden) { bar.hidden = false; requestAnimationFrame(() => bar.classList.add("on")); }
      bar.querySelector("[data-p-volume]").addEventListener("input", (e) => setVolume(Number(e.target.value) / 100));
      paintVolume(); barSig = sig;
    }
    const all = total();
    bar.classList.toggle("playing", !A.el.paused); bar.style.setProperty("--p", `${all ? (A.el.currentTime / all) * 100 : 0}%`);
    const time = `${clock(A.el.currentTime)} / ${clock(all)}`, t = bar.querySelector(".tm-ptime");
    if (t.textContent !== time) t.textContent = time;
  }
  async function barClick(event) {
    const line = event.target.closest("[data-p-seek]");
    if (line) { const r = line.getBoundingClientRect(); return seekTo((event.clientX - r.left) / r.width); }
    const act = event.target.closest("[data-p]")?.dataset.p;
    if (act === "toggle") toggleAudio(); else if (act === "prev") { if (!step(-1)) seekTo(0); } else if (act === "next") step(1);
    else if (act === "rate") rate(); else if (act === "mute") mute();
    else if (act === "shuffle") { A.shuffle = !A.shuffle; A.order = []; K.store.set("media.shuffle", A.shuffle); paintBar(); }
    else if (act === "repeat") { A.repeat = (A.repeat + 1) % 3; K.store.set("media.repeat", A.repeat); paintBar(); } else if (act === "close") stopAudio();
    else if (act === "jump" && A.item) {
      const { peer, id, chat: name, account } = A.item;
      if (account !== accountId()) return toast("Bu audio boshqa hisobdan ijro etilyapti.", "info");
      if (peer !== String(S().currentPeer)) await chat().openDialog(peer, name);
      chat().jumpToMessage(id);
    }
  }

  // ---------- Bosishlar ----------
  /** Chatdagi bosish shu modulniki bo'lsa true. */
  function click(event) {
    const near = (sel) => event.target.closest(sel);
    const seek = near("[data-audio-seek]");
    if (seek) { const r = seek.getBoundingClientRect(); playAudio(seek.dataset.audioSeek, Math.max(0.001, (event.clientX - r.left) / r.width)); return true; }
    const play = near("[data-audio-play]");
    if (play) { playAudio(play.dataset.audioPlay); return true; }
    const round = near("[data-round-play]");
    if (round) { playRound(round.dataset.roundPlay); return true; }
    const file = near("[data-file-id]");
    if (file) { const m = rowOf(file.dataset.fileId); if (m) { if (viewable(m)) open(m, file.querySelector(".tm-ficon")); else save(m); } return true; }
    const visual = near("[data-open-media]");
    if (visual) {
      const m = rowOf(visual.dataset.openMedia);
      if (!m) return true;
      if (visual.classList.contains("spoiler")) { shown.add(liveKey(midOf(m))); visual.classList.remove("spoiler"); return true; }
      if (kindOf(m) === "stiker") { window.AccountPlusMedia?.fromMessage?.(S().currentPeer, midOf(m)); return true; }
      open(m, visual); return true;
    }
    return false;
  }
  function open(m, from = null) { stopRound(); pauseAudio(); window.AccountViewer?.open(m, { from }); }

  function init() {
    node("accountPlayer")?.addEventListener("click", barClick);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true }); else init();

  return { source, still, forget, snack, partOf, plain, nameOf, saving, block, album, width, rendered, click, open, save, viewable, kindOf, midOf, playAudio, pauseAudio, stopAudio, stopRound, auto, saveAuto, bars, mosaic, mix, fit,
    pauseAll() { pauseAudio(); if (R.el && !R.el.paused) R.el.pause(); }, playing: () => A.item };
})();

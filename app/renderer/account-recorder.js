/* Ovozli va dumaloq xabar yozish: jonli to'lqin, pauza, oldindan tinglash.
   Yozilgan media faqat biriktiriladi; yuborish odatdagi ✅ tasdiqdan o'tadi. */
window.AccountRecorder = (() => {
  const K = window.AccountKit, M = window.AccountMedia;
  const { esc, ico, clock } = K;
  const node = (id) => document.getElementById(id);
  const chat = () => window.AccountChat, B = () => window.AccountChat.bridge;
  const toast = (text, type = "info") => showToast(text, type);
  const VOICE_MAX = 300, ROUND_MAX = 60, SLOT = 55;
  let R = null; // bitta yozuv: { kind, rec, stream, chunks, peaks, ms, since, send }

  const pick = (types) => types.find((t) => MediaRecorder.isTypeSupported?.(t));
  const seconds = () => (R ? (R.ms + (R.since ? performance.now() - R.since : 0)) / 1000 : 0);
  function explain(e, what) {
    if (e?.name === "NotAllowedError") return `${what} ishlatishga ruxsat yo'q. Windows sozlamalari → Maxfiylik bo'limida yoqing.`;
    if (e?.name === "NotFoundError") return `${what} topilmadi. Qurilma ulanganini tekshiring.`;
    if (e?.name === "NotReadableError") return `${what} boshqa dasturda band. Uni yopib, qayta urinib ko'ring.`;
    return `${what} ochilmadi: ${e?.message || "noma'lum xato"}`;
  }
  const dataUrl = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || "")); reader.onerror = () => reject(new Error("Yozuvni o'qib bo'lmadi"));
    reader.readAsDataURL(blob);
  });
  /** Yozilgan balandliklar Telegram to'lqiniga (100 ta, 0–31) keltiriladi. */
  function wave(peaks, count = 100) {
    if (!peaks.length) return [];
    const out = Array.from({ length: count }, (_, i) => Math.max(...peaks.slice(Math.floor((i * peaks.length) / count), Math.max(Math.floor((i * peaks.length) / count) + 1, Math.floor(((i + 1) * peaks.length) / count)))));
    const top = Math.max(0.02, ...out);
    return out.map((x) => Math.round((x / top) * 31));
  }

  // ---------- Umumiy yozuv dvigateli ----------
  async function begin(kind, media, mimes, bits) {
    if (R) return false;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { toast("Bu qurilmada yozish qo'llab-quvvatlanmaydi.", "error"); return false; }
    const mine = { kind, starting: true, chunks: [], peaks: [], ms: 0, since: 0, peer: String(B().S.currentPeer) };
    R = mine;
    M.stopRound(); M.pauseAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia(media);
      if (R !== mine) { stream.getTracks().forEach((t) => t.stop()); return false; }
      const mimeType = pick(mimes);
      Object.assign(mine, { stream, starting: false, rec: new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), ...bits }) });
      mine.ctx = new AudioContext(); mine.meter = mine.ctx.createAnalyser(); mine.meter.fftSize = 1024;
      mine.ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(mine.meter);
      mine.rec.ondataavailable = (e) => { if (e.data?.size) mine.chunks.push(e.data); };
      mine.rec.onerror = () => { if (R === mine) { toast("Yozish to'xtab qoldi. Qurilmani tekshirib, qayta urinib ko'ring.", "error"); cancel(); } };
      stream.getTracks().forEach((t) => t.addEventListener("ended", () => { if (R === mine && !mine.done) { toast("Qurilma uzildi: yozilgan qismi saqlandi.", "warn"); finish(); } }));
      mine.rec.onstop = () => done(mine);
      mine.rec.start(500); mine.since = performance.now();
      return true;
    } catch (e) {
      if (R === mine) { free(mine); R = null; }
      toast(explain(e, kind === "voice" ? "Mikrofon" : "Kamera yoki mikrofon"), "error");
      return false;
    }
  }
  function free(r) {
    cancelAnimationFrame(r.frame); r.stream?.getTracks().forEach((t) => t.stop());
    r.ctx?.close().catch(() => {}); r.ctx = null;
  }
  function pause() {
    if (!R?.rec) return;
    if (R.rec.state === "recording") { R.rec.pause(); R.ms += performance.now() - R.since; R.since = 0; } else if (R.rec.state === "paused") { R.rec.resume(); R.since = performance.now(); }
    paintState();
  }
  /** send=true bo'lsa darhol ✅ tasdiq so'raladi, aks holda avval tinglab ko'riladi. */
  function finish(send = false) {
    if (!R?.rec || R.done) return;
    if (seconds() < 0.7) return cancel("Juda qisqa: biroz uzunroq yozing.");
    R.done = true; R.send = send; R.dur = seconds(); R.ms = R.dur * 1000; R.since = 0;
    R.rec.stop();
  }
  function cancel(text = "") {
    const r = R; if (!r) return;
    R = null; r.done = true; r.dead = true;
    if (r.rec && r.rec.state !== "inactive") { r.rec.onstop = null; r.rec.stop(); }
    free(r); hide();
    if (text) toast(text, "info");
  }
  async function done(r) {
    free(r);
    if (r.dead) return;
    const blob = new Blob(r.chunks, { type: r.rec.mimeType || (r.kind === "voice" ? "audio/webm" : "video/webm") });
    let staged = null;
    try {
      if (!blob.size) throw new Error("Yozuv bo'sh chiqdi. Mikrofonni tekshiring.");
      if (!window.desktopAPI?.accountStageAudio) throw new Error("Saqlash faqat dastur oynasida ishlaydi.");
      staged = await window.desktopAPI.accountStageAudio(await dataUrl(blob));
      if (!staged?.ok) throw new Error(staged?.error || "Yozuv saqlanmadi");
      if (R !== r || String(B().S.currentPeer) !== r.peer) { window.desktopAPI.accountRelease?.(staged.file); if (R === r) { R = null; hide(); } return; }
      R = null; hide();
      B().stage({ file: staged.file, name: r.kind === "voice" ? "Ovozli xabar" : "Dumaloq video", size: Number(staged.size) || blob.size, kind: r.kind === "voice" ? "voice" : "video_note", mime: staged.mime || blob.type, previewUrl: URL.createObjectURL(blob), dur: r.dur, wave: wave(r.peaks), blob });
      if (r.send) B().send();
    } catch (e) { if (R === r) { R = null; hide(); } toast(e.message || "Yozuvni saqlab bo'lmadi", "error"); }
  }

  // ---------- Ko'rinish ----------
  function hide() {
    const bar = node("accountVoiceBar"); if (bar) { bar.hidden = true; bar.innerHTML = ""; }
    document.querySelector(".tg-bottom")?.classList.remove("recording");
    const round = node("accountRoundRec"); if (round) { round.classList.remove("on"); setTimeout(() => round.remove(), 180); }
  }
  function paintState() {
    const paused = R?.rec?.state === "paused";
    [node("accountVoiceBar"), node("accountRoundRec")].forEach((box) => { if (!box) return; box.classList.toggle("paused", paused); const b = box.querySelector("[data-r=pause]"); if (b) { b.innerHTML = ico(paused ? "mic" : "pause"); b.title = paused ? "Davom ettirish" : "Pauza"; b.setAttribute("aria-label", b.title); } });
  }
  function level() {
    if (!R?.meter) return 0;
    const data = R.data || (R.data = new Uint8Array(R.meter.fftSize)); R.meter.getByteTimeDomainData(data);
    let sum = 0; for (const x of data) sum += ((x - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / data.length) * 3.2);
  }
  const act = (event) => {
    const name = event.target.closest("[data-r]")?.dataset.r;
    if (name === "cancel") cancel("Yozuv o'chirildi."); else if (name === "pause") pause(); else if (name === "stop") finish(); else if (name === "send") finish(true); else if (name === "camera") flip();
  };
  function loop() {
    if (!R || R.done) return;
    const now = seconds(), rec = R.rec.state === "recording";
    if (rec && performance.now() - (R.mark || 0) >= SLOT) { R.mark = performance.now(); R.peaks.push(level()); }
    const bar = node("accountVoiceBar"), round = node("accountRoundRec");
    if (R.kind === "voice") { bar.querySelector(".tr-time").textContent = `${clock(now)},${Math.floor((now % 1) * 10)}`; draw(bar.querySelector("canvas")); if (now >= VOICE_MAX) return finish(); }
    else if (round) { round.querySelector(".tr-time").textContent = clock(now); round.style.setProperty("--d", Math.min(100, (now / ROUND_MAX) * 100)); round.style.setProperty("--lv", (R.peaks[R.peaks.length - 1] || 0).toFixed(2)); if (now >= ROUND_MAX) return finish(); }
    R.frame = requestAnimationFrame(loop);
  }
  function draw(canvas) {
    const ratio = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
    const g = canvas.getContext("2d"); g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h);
    g.fillStyle = getComputedStyle(canvas).color;
    const step = 4, shift = R.rec.state === "recording" ? Math.min(1, (performance.now() - (R.mark || 0)) / SLOT) * step : 0, count = Math.ceil(w / step) + 1;
    for (let i = 0; i < count; i += 1) {
      const p = R.peaks[R.peaks.length - 1 - i], x = w - i * step - shift, bh = p === undefined ? 2 : 3 + p * (h - 6);
      g.globalAlpha = p === undefined ? 0.25 : 1; g.beginPath(); g.roundRect(x - 2.4, (h - bh) / 2, 2.4, bh, 1.2); g.fill();
    }
  }

  async function voice() {
    if (!(await begin("voice", { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }, ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"], { audioBitsPerSecond: 48000 }))) return;
    const bar = node("accountVoiceBar");
    bar.innerHTML = `<button type="button" class="tg-icon-btn tr-del" data-r="cancel" title="O'chirish (Esc)" aria-label="Yozuvni o'chirish">${ico("trash")}</button><span class="tr-dot"></span><span class="tr-time" role="timer">0:00,0</span><canvas aria-hidden="true"></canvas>
      <button type="button" class="tg-icon-btn" data-r="pause">${ico("pause")}</button><button type="button" class="tg-icon-btn" data-r="stop" title="To'xtatib, tinglab ko'rish" aria-label="To'xtatib tinglash">${ico("stop")}</button>
      <button type="button" class="tg-send tr-send" data-r="send" title="Yuborish (✅ tasdiq so'raladi)" aria-label="Yuborish">${ico("send")}</button>`;
    bar.hidden = false; document.querySelector(".tg-bottom")?.classList.add("recording");
    paintState(); loop(); bar.querySelector("[data-r=send]").focus();
  }

  // ---------- Dumaloq video ----------
  const roundMedia = (deviceId) => ({ audio: { echoCancellation: true, noiseSuppression: true }, video: { width: { ideal: 480 }, height: { ideal: 480 }, aspectRatio: { ideal: 1 }, frameRate: { ideal: 30 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } });
  async function round(deviceId = "") {
    if (R) return;
    const wrap = document.querySelector(".tg-messages-wrap"); node("accountRoundRec")?.remove();
    const box = document.createElement("div"); box.id = "accountRoundRec"; box.className = "tr-round wait";
    box.innerHTML = `<div class="tr-lens"><video muted playsinline></video><span class="tg-spinner"></span><svg class="tm-ring" viewBox="0 0 48 48" aria-hidden="true"><circle class="bg" cx="24" cy="24" r="23" pathLength="100"/><circle cx="24" cy="24" r="23" pathLength="100"/></svg></div>
      <div class="tr-tools"><button type="button" class="tg-icon-btn tr-del" data-r="cancel" title="O'chirish (Esc)" aria-label="Yozuvni o'chirish">${ico("trash")}</button><span class="tr-dot"></span><span class="tr-time" role="timer">0:00</span>
        <button type="button" class="tg-icon-btn" data-r="camera" title="Boshqa kamera (qayta boshlanadi)" aria-label="Boshqa kamera" hidden>${ico("camSwitch")}</button><button type="button" class="tg-icon-btn" data-r="pause">${ico("pause")}</button>
        <button type="button" class="tg-icon-btn" data-r="stop" title="To'xtatib, ko'rib chiqish" aria-label="To'xtatib ko'rish">${ico("stop")}</button><button type="button" class="tg-send tr-send" data-r="send" title="Yuborish (✅ tasdiq so'raladi)" aria-label="Yuborish">${ico("send")}</button></div>`;
    wrap.appendChild(box); box.addEventListener("click", act); requestAnimationFrame(() => box.classList.add("on"));
    if (!(await begin("round", roundMedia(deviceId), ["video/webm;codecs=vp8,opus", "video/webm"], { videoBitsPerSecond: 1200000, audioBitsPerSecond: 48000 }))) { box.remove(); return; }
    const video = box.querySelector("video"); video.srcObject = R.stream; video.play().catch(() => {});
    box.classList.remove("wait"); paintState(); loop(); box.querySelector("[data-r=send]").focus();
    const cams = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === "videoinput");
    if (R) R.cams = cams; box.querySelector("[data-r=camera]").hidden = cams.length < 2;
  }
  function flip() {
    const cams = R?.cams || [], now = R?.stream?.getVideoTracks()[0]?.getSettings().deviceId, next = cams[(cams.findIndex((c) => c.deviceId === now) + 1) % cams.length];
    if (next) { cancel(); round(next.deviceId); }
  }

  // ---------- Yuborishdan oldin tinglash, kesish, bir martalik ----------
  const MIN_CUT = 0.7;
  /** Bir martalik xabar faqat odam bilan shaxsiy chatda bo'ladi. */
  const personal = () => { const d = (B().S.dialogs || []).find((x) => String(x.id) === String(B().S.currentPeer)); return !!d && !!d.is_user && !d.is_bot && !d.is_self; };
  /** Yuborishga qo'shiladigan qo'shimchalar: kesilgan oraliq (soniya) va bir martalik belgisi. */
  function extra(att) {
    if (!["voice", "video_note"].includes(att?.kind)) return {};
    const c = att.cut, cut = c && (c[0] > 0.05 || c[1] < att.dur - 0.05);
    return { ...(cut ? { trim: c.map((x) => Math.round(x * 100) / 100) } : {}), ...(att.once && personal() ? { viewOnce: true } : {}) };
  }
  function player(att) {
    const box = document.createElement("span"), circle = att.kind === "video_note";
    box.className = `tm-audio voice staged${circle ? " circle" : ""}`;
    const w = M.bars(att.wave, att.dur), el = document.createElement(circle ? "video" : "audio");
    el.src = att.previewUrl; el.preload = "auto"; el.playsInline = true;
    box.innerHTML = `<button type="button" class="tm-play" aria-label="Tinglab ko'rish"><span class="tm-i play">${ico("play")}</span><span class="tm-i pause">${ico("pause")}</span></button>
      <span class="tm-abody"><span class="tm-wave" style="width:${w.width}px"><svg viewBox="0 0 ${w.width} 24"><path d="${w.d}"/></svg><svg class="on" viewBox="0 0 ${w.width} 24"><path d="${w.d}"/></svg>${["Boshi", "Oxiri"].map((t, i) => `<i class="tr-shade ${i ? "b" : "a"}"></i><i class="tr-cut ${i ? "b" : "a"}" data-cut="${i}" role="slider" tabindex="0" aria-label="${t}ni kesish" title="${t}ni kesish: suring yoki ←/→" aria-valuemin="0" aria-valuemax="${att.dur.toFixed(1)}"></i>`).join("")}</span><small>${esc(clock(att.dur))}</small></span>
      <button type="button" class="tg-btn tr-once" title="Bir marta ochiladi, keyin o'chadi" aria-label="Bir martalik xabar" aria-pressed="${!!att.once}"${personal() ? "" : " hidden"}><b>1</b></button>
      <button type="button" class="tg-btn tr-stt" title="Nutqni matnga o'girib, xabar maydoniga qo'shadi">${ico("translate")}<span>Matnga</span></button>`;
    if (circle) box.prepend(el);
    const cut = att.cut || (att.cut = [0, att.dur]), wave = box.querySelector(".tm-wave");
    const paint = () => { box.classList.toggle("active", el.currentTime > 0 && !el.ended); box.classList.toggle("playing", !el.paused); box.style.setProperty("--p", `${Math.min(100, (el.currentTime / att.dur) * 100)}%`); box.querySelector("small").textContent = el.paused && !el.currentTime ? clock(att.dur) : `${clock(el.currentTime)} / ${clock(att.dur)}`; if (!el.paused && box.isConnected) requestAnimationFrame(paint); };
    ["play", "pause", "seeked"].forEach((t) => el.addEventListener(t, () => { paint(); if (el.paused && Math.abs(el.currentTime - cut[0]) < 0.06) paintCut(); }));
    el.addEventListener("ended", () => { el.currentTime = cut[0]; paint(); });
    el.addEventListener("timeupdate", () => { if (!el.paused && el.currentTime >= cut[1]) { el.pause(); el.currentTime = cut[0]; } });
    const paintCut = () => {
      const on = !!extra(att).trim; box.classList.toggle("cut", on);
      cut.forEach((x, i) => { box.style.setProperty(i ? "--b" : "--a", `${(x / att.dur) * 100}%`); const h = box.querySelector(`[data-cut="${i}"]`); h.setAttribute("aria-valuenow", x.toFixed(1)); h.setAttribute("aria-valuetext", `${x.toFixed(1)} soniya`); });
      box.querySelector("small").textContent = on ? `${clock(cut[1] - cut[0])} / ${clock(att.dur)}` : clock(att.dur);
    };
    const setCut = (i, x) => { cut[i] = i ? Math.min(att.dur, Math.max(cut[0] + MIN_CUT, x)) : Math.max(0, Math.min(cut[1] - MIN_CUT, x)); el.pause(); el.currentTime = cut[0]; B().unconfirm?.(); paintCut(); };
    box.querySelectorAll(".tr-cut").forEach((h) => {
      const i = Number(h.dataset.cut), move = (e) => { const r = wave.getBoundingClientRect(); setCut(i, ((e.clientX - r.left) / r.width) * att.dur); };
      h.hidden = att.dur < MIN_CUT * 2;
      h.addEventListener("pointerdown", (e) => { e.preventDefault(); h.focus(); try { h.setPointerCapture(e.pointerId); } catch { } h.addEventListener("pointermove", move); });
      ["pointerup", "pointercancel"].forEach((t) => h.addEventListener(t, () => h.removeEventListener("pointermove", move)));
      h.addEventListener("click", (e) => e.stopPropagation());
      h.addEventListener("keydown", (e) => { const s = { ArrowLeft: -0.2, ArrowRight: 0.2 }[e.key]; if (s) { e.preventDefault(); setCut(i, cut[i] + s); } });
    });
    box.querySelector(".tr-once").addEventListener("click", (e) => { att.once = !att.once; e.currentTarget.setAttribute("aria-pressed", att.once); B().unconfirm?.(); if (att.once) toast("Bir martalik: qabul qiluvchi bir marta ochadi, keyin xabar o'chadi.", "info"); });
    paintCut();
    const toggle = () => { if (el.paused) { M.stopRound(); M.pauseAudio(); if (el.currentTime < cut[0] || el.currentTime >= cut[1] - 0.05) el.currentTime = cut[0]; el.play().catch(() => toast("Yozuvni ijro etib bo'lmadi.", "error")); } else el.pause(); };
    box.querySelector(".tm-play").addEventListener("click", toggle); if (circle) el.addEventListener("click", toggle);
    box.querySelector(".tm-wave").addEventListener("click", (e) => { const r = e.currentTarget.getBoundingClientRect(); el.currentTime = ((e.clientX - r.left) / r.width) * att.dur; });
    box.querySelector(".tr-stt").addEventListener("click", (e) => transcribe(att, e.currentTarget));
    return box;
  }
  async function transcribe(att, button) {
    button.disabled = true; button.querySelector("span").textContent = "O'girilmoqda...";
    try {
      const r = await apiCall("/api/stt", "POST", { audioBase64: (await dataUrl(att.blob)).split(",")[1] || "", mime: String(att.blob.type || "audio/webm").split(";")[0].replace("video/", "audio/") });
      if (!r?.ok || !r.text) throw new Error(r?.error || "Nutq topilmadi");
      if (B().S.attachment === att) B().insert(r.text);
    } catch (e) { toast(`Matnga o'girilmadi: ${e.message}`, "error"); }
    button.disabled = false; button.querySelector("span").textContent = "Matnga";
  }

  function init() {
    node("accountVoiceBar")?.addEventListener("click", act);
    window.addEventListener("keydown", (e) => { if (R && e.key === "Escape" && !K.sheetOpen()) { e.preventDefault(); e.stopImmediatePropagation(); cancel("Yozuv o'chirildi."); } }, true);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true }); else init();
  return { extra, voice: () => voice(), round: () => round(), finish, cancel, pause, player, wave, active: () => !!R };
})();

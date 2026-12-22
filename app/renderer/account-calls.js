/* Agent hisobi orqali ovozli va video qo'ng'iroq.
   Haqiqiy holat bot/call/desk.py da: bu fayl faqat uni ko'rsatadi va tugmalarni uzatadi.
   Video kadrlar data:image/jpeg bo'lib keladi (sahifa o'zi tarmoqqa chiqmaydi). */
window.AccountCalls = (() => {
  const K = window.AccountKit;
  const { esc, ico, clock, when, store } = K;
  const LIVE = new Set(["dialing", "connecting", "active"]);
  const PHASE = { dialing: "Chaqirilmoqda...", connecting: "Ulanmoqda...", incoming: "Kiruvchi qo'ng'iroq", active: "Suhbat" };
  const QUALITY = { sd: "Oddiy (360p, internet sust bo'lsa)", hd: "Yaxshi (540p)", fhd: "A'lo (720p, kuchli internet)" };
  const OUTCOME = {
    done: ["Suhbat", "phone", ""], missed: ["Javobsiz", "phoneMissed", "bad"], declined: ["Rad etdi", "phoneMissed", "bad"], rejected: ["Rad etilgan", "phoneMissed", "bad"],
    busy: ["Band edi", "phoneMissed", "bad"], unanswered: ["Javob bermadi", "phoneMissed", "bad"], cancelled: ["Bekor qilingan", "phoneMissed", ""], lost: ["Aloqa uzilgan", "alert", "bad"], failed: ["Ulanmadi", "alert", "bad"],
  };
  const PURPOSES = ["Uchrashuv vaqtini kelishib ol", "Hozir bandligimni, keyinroq o'zim telefon qilishimni ayt", "Yuborgan hujjatlarimni oldimi, so'ra", "Narx va muddatni aniqlashtir"];
  const C = { call: null, skew: 0, pollTimer: 0, clockTimer: 0, polling: false, framing: false, preview: false, seen: { remote: 0, local: 0 }, win: null, ring: null, min: false, drawer: "", dismissed: "", endTimer: 0, busy: "", devices: null, tone: null, audio: null, noteTimer: 0, noteFor: "", lastPhase: "" };
  const prefs = () => ({ mic: "", speaker: "", camera: "", quality: "sd", ...store.get("call", {}) });
  const savePrefs = (patch) => store.set("call", { ...prefs(), ...patch });
  const live = () => !!C.call && LIVE.has(C.call.phase);
  const isHuman = () => C.call?.mode === "human";
  const toast = (text, type = "info") => showToast(text, type);

  // ---------- Holatni kuzatish ----------
  function wake(delay = 0) {
    clearTimeout(C.pollTimer);
    C.pollTimer = setTimeout(poll, delay);
  }
  async function poll() {
    if (C.polling) return;
    C.polling = true;
    let r;
    try { r = await K.calls("state"); } finally { C.polling = false; }
    if (r?.ok) apply(r);
    // Bot javob bermay qolsa ham faol qo'ng'iroq oynasi yopilmaydi: keyingi urinishda holat tiklanadi
    if (C.call && C.call.phase !== "ended") wake(r?.ok ? (C.call.phase === "active" ? 900 : 500) : 2000);
  }
  function apply(snap) {
    if (!snap || snap.ok === false) return;
    const call = snap.call || null;
    if (snap.now) C.skew = Date.now() / 1000 - snap.now;
    const prev = C.call;
    if (!call) {
      if (prev && prev.phase !== "ended") C.call = { ...prev, phase: "ended", outcome: "lost", reason: "Qo'ng'iroq tugadi" };
      else if (!prev) return paintRing();
    } else C.call = call;
    const now = C.call;
    if (now.id !== prev?.id) { C.seen = { remote: 0, local: 0 }; C.drawer = ""; C.min = false; clearTimeout(C.endTimer); }
    if (now.phase === "ended" && prev && prev.phase !== "ended") ended(now, prev);
    if (now.phase === "ended" && !prev) C.dismissed = now.id; // ilova ochilganda eski natija chiqmaydi
    paintRing();
    paintWindow();
    if (now.phase === "active") frames();
    if (now.phase !== "ended") tickClock();
    C.lastPhase = now.phase;
  }
  function ended(call, prev) {
    if (prev.phase === "incoming") { // javob berilmagan: katta oyna shart emas
      C.dismissed = call.id;
      if (call.outcome === "missed") toast(`Javobsiz qo'ng'iroq: ${call.name || "Telegram"}`, "warn");
    } else {
      beep(320, 0.16);
      clearTimeout(C.endTimer);
      C.endTimer = setTimeout(() => { if (C.call?.id === call.id && C.drawer !== "note") dismiss(); }, 9000);
    }
    window.AccountChat?.refreshLive?.();
  }
  function dismiss() {
    clearTimeout(C.endTimer);
    if (C.call) C.dismissed = C.call.id;
    if (C.call?.phase === "ended") C.call = null;
    paintWindow();
  }
  function tickClock() {
    if (C.clockTimer) return;
    C.clockTimer = setInterval(() => {
      if (!live()) { clearInterval(C.clockTimer); C.clockTimer = 0; return; }
      const node = C.win?.querySelector("[data-cl-status]");
      if (node) node.textContent = statusText(C.call);
    }, 500);
  }
  function statusText(c) {
    if (c.phase === "active") return clock(c.connected ? Date.now() / 1000 - C.skew - c.connected : c.seconds);
    if (c.phase === "ended") return c.seconds ? `${c.reason || "Qo'ng'iroq tugadi"} · ${clock(c.seconds)}` : c.reason || OUTCOME[c.outcome]?.[0] || "Qo'ng'iroq tugadi";
    return PHASE[c.phase] || "";
  }

  // ---------- Video kadrlar ----------
  const wantsFrames = () => (C.preview || (C.call?.phase === "active" && isHuman() && !C.min)) && !document.hidden;
  async function frames() {
    if (C.framing || !wantsFrames()) return;
    C.framing = true;
    try {
      while (wantsFrames()) {
        const r = await K.calls("frame", { wait: 0.9, remote: C.seen.remote, local: C.seen.local });
        if (!r?.ok) { await new Promise((ok) => setTimeout(ok, 900)); continue; }
        paintFrame("remote", r.remote); paintFrame("local", r.local);
      }
    } finally { C.framing = false; }
  }
  function paintFrame(kind, row) {
    if (!row) return;
    C.seen[kind] = Number(row.seq) || 0;
    const show = !!row.live;
    document.querySelectorAll(`[data-cl-video="${kind}"]`).forEach((img) => {
      if (row.url && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(row.url)) img.src = row.url;
      const box = img.closest("[data-cl-video-box]") || img;
      const hidden = !show || !img.getAttribute("src");
      if (box.hidden !== hidden) box.hidden = hidden;
      if (!show) img.removeAttribute("src");
    });
    if (kind === "remote") C.win?.classList.toggle("has-remote", show);
  }

  // ---------- Ovozli signal (WebAudio, faylsiz) ----------
  function audio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    C.audio ||= new Ctx();
    if (C.audio.state === "suspended") C.audio.resume().catch(() => {});
    return C.audio;
  }
  function beep(freq, len, at = 0, gain = 0.08) {
    try {
      const a = audio(); if (!a) return;
      const o = a.createOscillator(); const g = a.createGain(); const t = a.currentTime + at;
      o.frequency.value = freq; o.type = "sine";
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.03); g.gain.setValueAtTime(gain, t + len - 0.05); g.gain.linearRampToValueAtTime(0, t + len);
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + len);
    } catch { /* ovoz ixtiyoriy */ }
  }
  function ringTone(on) {
    if (!on) { clearInterval(C.tone); C.tone = null; return; }
    if (C.tone || store.get("ringtone", true) === false) return;
    const play = () => { [523, 659, 784].forEach((f, i) => beep(f, 0.22, i * 0.2, 0.1)); [523, 659, 784].forEach((f, i) => beep(f, 0.22, 0.85 + i * 0.2, 0.1)); };
    play(); C.tone = setInterval(play, 2800);
  }

  // ---------- Kiruvchi qo'ng'iroq (istalgan bo'limda) ----------
  function paintRing() {
    const c = C.call?.phase === "incoming" ? C.call : null;
    if (!c) { ringTone(false); C.ring?.remove(); C.ring = null; return; }
    ringTone(true);
    const sig = `${c.id}|${c.name}|${c.video}`;
    if (C.ring?.dataset.sig === sig) return;
    C.ring?.remove();
    const box = C.ring = document.createElement("div");
    box.className = "ak-scope cl-ring"; box.setAttribute("data-raw-emoji", ""); box.dataset.sig = sig;
    box.setAttribute("role", "alertdialog"); box.setAttribute("aria-label", `Kiruvchi qo'ng'iroq: ${c.name || "Telegram"}`);
    box.innerHTML = `<div class="cl-ring-top"><span class="cl-pulse">${K.avatar(c.peer, c.name || "?", { photo: true, size: "lg" })}</span>
        <div><b>${esc(c.name || "Telegram foydalanuvchisi")}</b><small>${ico(c.video ? "camera" : "phone", "sm")}${c.video ? "Video qo'ng'iroq qilmoqda" : "Qo'ng'iroq qilmoqda"}</small></div></div>
      <div class="cl-ring-actions">
        <button type="button" class="cl-round bad" data-cl="reject" title="Rad etish">${ico("hangup")}<span>Rad etish</span></button>
        <button type="button" class="cl-round soft" data-cl="answer-ai" title="Agent siz uchun gaplashadi">${ico("bot")}<span>Agent</span></button>
        ${c.video ? `<button type="button" class="cl-round good" data-cl="answer-video" title="Kamera bilan javob berish">${ico("camera")}<span>Video</span></button>` : ""}
        <button type="button" class="cl-round good" data-cl="answer" title="Mikrofon bilan javob berish">${ico("phone")}<span>Javob</span></button>
      </div>`;
    box.addEventListener("click", (event) => { const b = event.target.closest("[data-cl]"); if (b) act(b.dataset.cl, b); });
    document.body.appendChild(box);
  }

  // ---------- Suhbat oynasi ----------
  function buildWindow() {
    const w = C.win = document.createElement("section");
    w.className = "ak-scope cl-win"; w.setAttribute("data-raw-emoji", "");
    w.setAttribute("aria-label", "Qo'ng'iroq oynasi");
    w.innerHTML = `<header class="cl-top" data-cl-drag>
        <span class="cl-top-name"><b data-cl-name></b><small data-cl-status role="timer"></small></span>
        <span class="cl-emojis" data-cl-emojis title="Suhbat shifrlangan. Suhbatdoshingizda ham shu to'rt belgi bo'lsa, uni hech kim tinglamayapti." hidden></span>
        <button type="button" class="tg-icon-btn" data-cl="min" title="Kichraytirish">${ico("minimize")}</button>
        <button type="button" class="tg-icon-btn" data-cl="full" title="Kattalashtirish">${ico("maximize")}</button>
        <button type="button" class="tg-icon-btn" data-cl="close" title="Yopish" hidden>${ico("x")}</button></header>
      <div class="cl-stage" data-cl-stage>
        <div class="cl-face"><span class="cl-pulse" data-cl-avatar></span><h3 data-cl-bigname></h3><p data-cl-hint></p></div>
        <div class="cl-remote" data-cl-video-box hidden><img data-cl-video="remote" alt="Suhbatdosh videosi"></div>
        <div class="cl-self" data-cl-video-box hidden><img data-cl-video="local" alt="Sizning videongiz"></div>
      </div>
      <p class="cl-warn" data-cl-warn role="status" hidden></p>
      <div class="cl-drawer" data-cl-drawer hidden></div>
      <footer class="cl-bar" data-cl-bar></footer>`;
    w.addEventListener("click", (event) => { const b = event.target.closest("[data-cl]"); if (b) act(b.dataset.cl, b); });
    w.addEventListener("change", (event) => { const s = event.target.closest("[data-cl-pick]"); if (s) pick(s.dataset.clPick, s.value); });
    w.addEventListener("input", (event) => { if (event.target.matches("[data-cl-note]")) noteChanged(event.target.value); });
    w.querySelector("[data-cl-stage]").addEventListener("dblclick", () => act("full"));
    drag(w);
    document.body.appendChild(w);
    return w;
  }
  function drag(w) {
    const head = w.querySelector("[data-cl-drag]");
    let from = null;
    head.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button") || w.classList.contains("full")) return;
      const r = w.getBoundingClientRect(); from = { x: event.clientX - r.left, y: event.clientY - r.top, w: r.width, h: r.height };
      head.setPointerCapture?.(event.pointerId);
    });
    head.addEventListener("pointermove", (event) => {
      if (!from) return;
      w.style.left = `${Math.max(8, Math.min(window.innerWidth - from.w - 8, event.clientX - from.x))}px`;
      w.style.top = `${Math.max(8, Math.min(window.innerHeight - from.h - 8, event.clientY - from.y))}px`;
      w.style.right = "auto"; w.style.bottom = "auto";
    });
    const stop = () => { from = null; };
    head.addEventListener("pointerup", stop); head.addEventListener("pointercancel", stop);
  }
  const put = (sel, text) => { const n = C.win.querySelector(sel); if (n.textContent !== text) n.textContent = text; };

  function paintWindow() {
    const c = C.call;
    const show = !!c && c.phase !== "incoming" && c.id !== C.dismissed;
    if (!show) { C.win?.remove(); C.win = null; C.drawer = ""; return; }
    const w = C.win || buildWindow();
    const human = c.mode === "human"; const on = c.phase === "active"; const over = c.phase === "ended";
    const name = c.name || "Telegram";
    put("[data-cl-name]", name); put("[data-cl-bigname]", name); put("[data-cl-status]", statusText(c));
    put("[data-cl-hint]", over ? "" : human ? (on ? (c.muted ? "Mikrofoningiz o'chiq" : "Siz gaplashmoqdasiz") : c.source ? "Video qo'ng'iroq" : "Ovozli qo'ng'iroq") : c.purpose ? `Agent gaplashadi: ${c.purpose}` : "Agent siz uchun gaplashadi");
    const av = w.querySelector("[data-cl-avatar]"); const avSig = `${c.peer}|${name}`;
    if (av.dataset.sig !== avSig) { av.innerHTML = K.avatar(c.peer, name, { photo: true, size: "xl" }); av.dataset.sig = avSig; window.AccountChat?.wantAvatar?.(c.peer); }
    const em = w.querySelector("[data-cl-emojis]");
    const emoji = Array.isArray(c.emojis) ? c.emojis.join(" ") : String(c.emojis || "");
    if (em.textContent !== emoji) em.textContent = emoji;
    em.hidden = !emoji;
    w.classList.toggle("ringing", c.phase === "dialing" || c.phase === "connecting");
    w.classList.toggle("over", over); w.classList.toggle("ai", !human); w.classList.toggle("min", C.min && !over);
    w.classList.toggle("wide", human && !over && !!(c.source || c.remote_video));
    if (over || !human) { w.classList.remove("has-remote"); w.querySelectorAll("[data-cl-video]").forEach((i) => { i.removeAttribute("src"); i.closest("[data-cl-video-box]").hidden = true; }); }
    const warn = w.querySelector("[data-cl-warn]"); warn.textContent = c.warning || ""; warn.hidden = !c.warning;
    w.querySelector('[data-cl="close"]').hidden = !over; w.querySelector('[data-cl="min"]').hidden = over; w.querySelector('[data-cl="full"]').hidden = over || C.min;
    w.querySelector('[data-cl="min"]').title = C.min ? "Oynani ochish" : "Kichraytirish";
    if (over) w.classList.remove("full");
    const btn = (id, icon, label, cls = "") => `<button type="button" class="cl-round ${cls}" data-cl="${id}" title="${esc(label)}"${C.busy === id ? " disabled" : ""}${/\bon\b/.test(cls) ? ' aria-pressed="true"' : ""}>${ico(icon)}<span>${esc(label)}</span></button>`;
    const noteBtn = btn("note", "doc", "Izoh", C.drawer === "note" ? "on" : "");
    const bar = over
      ? [noteBtn, btn("redial", "phone", "Qayta", "good"), btn("openchat", "chat", "Chat")]
      : !on ? [noteBtn, btn("hangup", "hangup", "Bekor", "bad")]
      : human ? [
        btn("mute", c.muted ? "micOff" : "mic", c.muted ? "Yoqish" : "Mikrofon", c.muted ? "off" : ""),
        btn("deafen", c.deaf ? "volumeOff" : "volume", c.deaf ? "Eshitish" : "Ovoz", c.deaf ? "off" : ""),
        btn("camera", "camera", c.source?.kind === "camera" ? "Kamerani o'chirish" : "Kamera", c.source?.kind === "camera" ? "on" : ""),
        btn("screen", "screen", c.source?.kind === "screen" ? "To'xtatish" : "Ekran", c.source?.kind === "screen" ? "on" : ""),
        btn("devices", "settings", "Sozlash", C.drawer === "devices" ? "on" : ""), noteBtn,
        btn("handover", "bot", "Agentga"), btn("hangup", "hangup", "Tugatish", "bad"),
      ] : [noteBtn, btn("takeover", "user", "O'zim gaplashaman", "good"), btn("hangup", "hangup", "Tugatish", "bad")];
    const html = bar.join(""); const box = w.querySelector("[data-cl-bar]");
    if (box.dataset.sig !== html) { const focus = document.activeElement?.closest?.("[data-cl-bar] [data-cl]")?.dataset.cl; box.innerHTML = html; box.dataset.sig = html; if (focus) box.querySelector(`[data-cl="${focus}"]`)?.focus(); }
    paintDrawer();
  }

  const options = (rows, value, first) => `<option value="">${esc(first)}</option>${(rows || []).map((d) => `<option value="${esc(d.id)}"${d.id === value ? " selected" : ""}>${esc(d.name)}</option>`).join("")}`;
  const qualityOptions = (value) => Object.entries(QUALITY).map(([k, v]) => `<option value="${k}"${k === value ? " selected" : ""}>${esc(v)}</option>`).join("");
  function paintDrawer() {
    const box = C.win?.querySelector("[data-cl-drawer]"); if (!box) return;
    const c = C.call;
    if (C.drawer === "devices" && !(c.phase === "active" && isHuman())) C.drawer = "";
    box.hidden = !C.drawer || C.min;
    const sig = C.drawer === "devices" ? `d|${c.mic}|${c.speaker}|${c.quality}|${c.source?.kind || ""}|${c.source?.name || ""}|${C.devices ? 1 : 0}` : `${C.drawer}|${c.id}|${c.mode}`;
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    if (C.drawer === "note") box.innerHTML = `<label class="ak-field"><span>Qo'ng'iroq izohi (faqat sizda saqlanadi)</span><textarea rows="3" maxlength="2000" data-cl-note placeholder="Kelishilgan ish, sana, narx...">${esc(c.note || "")}</textarea></label>`;
    else if (C.drawer === "handover") box.innerHTML = `<label class="ak-field"><span>Agent nima haqida gaplashsin?</span><textarea rows="2" maxlength="600" data-cl-purpose placeholder="Masalan: uchrashuv vaqtini kelishib ol"></textarea></label><div class="ak-row"><small>Suhbatdosh uzilmaydi: agent o'zini sun'iy intellekt deb tanishtirib davom etadi.</small><button type="button" class="tg-btn primary" data-cl="handover-go">Agentga topshirish</button></div>`;
    else if (C.drawer === "devices") {
      const d = C.devices;
      box.innerHTML = d ? `<div class="cl-grid">
        <label class="ak-field"><span>Mikrofon</span><select data-cl-pick="mic">${options(d.mics, c.mic, "Windows standarti")}</select></label>
        <label class="ak-field"><span>Karnay yoki quloqchin</span><select data-cl-pick="speaker">${options(d.speakers, c.speaker, "Windows standarti")}</select></label>
        <label class="ak-field"><span>Kamera</span><select data-cl-pick="camera"${d.cameras.length ? "" : " disabled"}>${d.cameras.length ? options(d.cameras, c.source?.kind === "camera" ? c.source.name : "", "Tanlanmagan") : "<option>Kamera topilmadi</option>"}</select></label>
        <label class="ak-field"><span>Video sifati</span><select data-cl-pick="quality">${qualityOptions(c.quality)}</select></label></div>
        <div class="ak-row"><button type="button" class="tg-btn" data-cl="file">${ico("image", "sm")}Kamera o'rniga rasm yoki video</button>${c.source ? `<button type="button" class="tg-btn" data-cl="novideo">${ico("camOff", "sm")}Videoni o'chirish</button>` : ""}<small>Aks-sado bo'lsa, quloqchin taqing.</small></div>` : K.loading("Qurilmalar qidirilmoqda...");
    }
  }
  async function loadDevices(force = false) {
    if (C.devices && !force) return C.devices;
    const r = await K.calls("devices");
    if (r?.ok) C.devices = { mics: r.mics || [], speakers: r.speakers || [], cameras: r.cameras || [], screen: r.screen !== false };
    else toast(r?.error || "Qurilmalar ro'yxati olinmadi", "error");
    return C.devices;
  }
  function noteChanged(text) {
    if (!C.call) return;
    const id = C.call.id; C.call.note = text;
    clearTimeout(C.noteTimer); clearTimeout(C.endTimer);
    C.noteTimer = setTimeout(async () => { const r = await K.calls("note", { id, text }); if (!r?.ok) toast(r?.error || "Izoh saqlanmadi", "error"); }, 600);
  }

  /** Tugma: bir vaqtda bitta amal, xato bo'lsa sababi ko'rsatiladi, so'ng haqiqiy holat o'qiladi. */
  async function run(id, action, body, done) {
    if (C.busy) return null;
    C.busy = id; paintWindow();
    const r = await K.calls(action, body);
    C.busy = "";
    if (!r?.ok) toast(r?.error || "Amal bajarilmadi", "error");
    else { done?.(r); apply(r); }
    paintWindow(); wake(150);
    return r;
  }
  async function pickFile() {
    if (!window.desktopAPI?.accountAttach) { toast("Fayl tanlash oynasi mavjud emas", "error"); return null; }
    const f = await window.desktopAPI.accountAttach().catch((e) => ({ ok: false, error: e.message }));
    if (f?.canceled) return null;
    if (!f?.ok) { toast(f?.error || "Fayl tanlanmadi", "error"); return null; }
    if (!/^(image|video)\//.test(f.mime || "") && !/\.(jpe?g|png|webp|bmp|gif|mp4|mov|mkv|webm|avi)$/i.test(f.name || "")) {
      window.desktopAPI.accountRelease?.(f.file); toast("Faqat rasm yoki video tanlang", "warn"); return null;
    }
    return { kind: "file", path: f.file, name: f.name };
  }
  const cameraSource = () => ({ kind: "camera", name: prefs().camera || C.devices?.cameras?.[0]?.name || "" });

  async function pick(kind, value) {
    const c = C.call; if (!c) return;
    savePrefs({ [kind]: value });
    if (kind === "mic" || kind === "speaker") return run("devices", "set_devices", { [kind]: value });
    if (kind === "quality") { if (c.source) return toast("Yangi sifat keyingi video yoqilganda ishlaydi", "info"); return undefined; }
    return run("camera", "video", { video: value ? { kind: "camera", name: value } : null, quality: prefs().quality });
  }

  async function act(id) {
    const c = C.call; if (!c) return undefined;
    const p = prefs();
    switch (id) {
      case "reject": case "hangup": return run(id, "hangup", {});
      case "answer": return run(id, "answer", { mode: "human", mic: p.mic, speaker: p.speaker, quality: p.quality });
      case "answer-ai": return run(id, "answer", { mode: "ai" });
      case "answer-video": await loadDevices(); if (!C.devices?.cameras.length) toast("Kamera topilmadi: ovozli javob berilmoqda", "warn");
        return run(id, "answer", { mode: "human", mic: p.mic, speaker: p.speaker, quality: p.quality, video: C.devices?.cameras.length ? cameraSource() : null });
      case "mute": return run(id, "mute", { on: !c.muted });
      case "deafen": return run(id, "deafen", { on: !c.deaf });
      case "camera":
        if (c.source?.kind === "camera") return run(id, "video", { video: null });
        await loadDevices(); if (!C.devices?.cameras.length) return toast("Kamera topilmadi. Uni ulab, qayta urinib ko'ring.", "warn");
        return run(id, "video", { video: cameraSource(), quality: p.quality });
      case "screen":
        if (c.source?.kind === "screen") return run(id, "video", { video: null });
        if (!await K.confirm({ title: "Ekranni ko'rsatish", icon: "screen", text: `${c.name || "Suhbatdosh"} ekraningizdagi hamma narsani ko'radi. Maxfiy oynalarni yopib qo'ying.`, ok: "Ko'rsatish" })) return undefined;
        return run(id, "video", { video: { kind: "screen" }, quality: p.quality });
      case "novideo": return run(id, "video", { video: null });
      case "file": { const f = await pickFile(); return f ? run(id, "video", { video: { kind: "file", path: f.path }, quality: p.quality }) : undefined; }
      case "takeover": return run(id, "switch", { mode: "human" });
      case "handover-go": { const purpose = C.win.querySelector("[data-cl-purpose]")?.value || ""; C.drawer = ""; return run(id, "switch", { mode: "ai", purpose }); }
      case "note": case "devices": case "handover":
        C.drawer = C.drawer === id ? "" : id; if (id === "note") clearTimeout(C.endTimer);
        paintWindow();
        if (C.drawer === "devices") { await loadDevices(true); paintWindow(); } else C.win?.querySelector("[data-cl-drawer] textarea")?.focus();
        return undefined;
      case "min": C.min = !C.min; C.win.classList.remove("full"); paintWindow(); return frames();
      case "full": C.win.classList.toggle("full"); return undefined;
      case "close": return dismiss();
      case "redial": dismiss(); return dial({ peer: c.peer, name: c.name, video: !!c.video, mode: c.mode });
      case "openchat": dismiss(); return openChat(c.peer, c.name);
      default: return undefined;
    }
  }
  function openChat(peer, name) {
    if (typeof switchView === "function") switchView("account");
    window.AccountChat?.setMode?.("telegram");
    window.AccountChat?.openDialog?.(peer, name);
  }

  // ---------- Qo'ng'iroqdan oldingi oyna ----------
  async function dial({ peer, name = "", video = false, mode = "human", purpose = "" } = {}) {
    if (window.AccountChat?.accountId && window.AccountChat.accountId() !== "primary") return toast("Multi-account qo'ng'iroqlari hozircha asosiy account’da mavjud", "warn");
    if (!peer) return toast("Avval suhbatni tanlang", "warn");
    if (C.call && C.call.phase !== "ended") { C.min = false; paintWindow(); return toast("Hozir boshqa qo'ng'iroq davom etmoqda", "warn"); }
    const F = { mode, video: video ? "camera" : "none", file: null, preview: false, starting: false };
    const box = K.sheet({
      title: name || String(peer), sub: "Agent hisobidan qo'ng'iroq", icon: "phone", cls: "cl-dial", onClose: () => { stopPreview(); if (F.file && !F.starting) window.desktopAPI?.accountRelease?.(F.file.path); },
      body: `<div class="ak-seg" data-seg="mode"><button type="button" data-v="human">${ico("mic", "sm")}Men gaplashaman</button><button type="button" data-v="ai">${ico("bot", "sm")}Agent gaplashadi</button></div>
        <div data-for="human">
          <div class="cl-preview"><div class="cl-preview-screen"><div data-cl-video-box hidden><img data-cl-video="local" alt="Kamera sinovi"></div><p data-preview-hint></p></div>
            <div class="cl-level" title="Mikrofon balandligi"><i data-level></i></div></div>
          <div class="ak-seg four" data-seg="video"><button type="button" data-v="none">${ico("phone", "sm")}Ovozli</button><button type="button" data-v="camera">${ico("camera", "sm")}Kamera</button><button type="button" data-v="screen">${ico("screen", "sm")}Ekran</button><button type="button" data-v="file">${ico("image", "sm")}Fayl</button></div>
          <div class="cl-grid" data-devices>${K.loading("Qurilmalar qidirilmoqda...")}</div>
        </div>
        <div data-for="ai"><label class="ak-field"><span>Agent nima haqida gaplashsin?</span><textarea rows="3" maxlength="600" data-purpose placeholder="Masalan: ertangi uchrashuv vaqtini kelishib ol">${esc(purpose)}</textarea></label>
          <div class="ak-chips">${PURPOSES.map((t) => `<button type="button" data-purpose-pick="${esc(t)}">${esc(t)}</button>`).join("")}</div>
          <p class="ak-note">Agent o'zini sun'iy intellekt yordamchisi deb tanishtiradi va sizning shaxsiy ma'lumotlaringizni aytmaydi. Suhbat matni sizga Telegram orqali keladi.</p></div>`,
      foot: `<button type="button" class="tg-btn" data-test>${ico("eye", "sm")}<span>Sinab ko'rish</span></button><span class="ak-grow"></span><button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn call" data-go>${ico("phone", "sm")}<span>Qo'ng'iroq qilish</span></button>`,
    });
    const source = () => (F.video === "camera" ? { kind: "camera", name: box.$('[data-dev="camera"]')?.value || cameraSource().name } : F.video === "screen" ? { kind: "screen" } : F.video === "file" && F.file ? { kind: "file", path: F.file.path } : null);
    function paint() {
      box.root.querySelectorAll("[data-seg]").forEach((s) => s.querySelectorAll("button").forEach((b) => { const on = b.dataset.v === F[s.dataset.seg]; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }));
      box.root.querySelectorAll("[data-for]").forEach((n) => { n.hidden = n.dataset.for !== F.mode; });
      box.$("[data-test]").hidden = F.mode !== "human";
      box.$("[data-test] span").textContent = F.preview ? "Sinovni to'xtatish" : "Sinab ko'rish";
      box.$("[data-preview-hint]").textContent = F.preview ? (F.video === "none" ? "Gapiring: chiziq qimirlasa, mikrofon ishlayapti" : "Tasvir tayyorlanmoqda...") : F.video === "file" ? (F.file ? F.file.name : "Fayl tanlanmagan") : F.video === "screen" ? "Suhbatdosh butun ekraningizni ko'radi" : F.video === "camera" ? "Kamera qo'ng'iroq ulanganda yoqiladi" : "Aks-sado bo'lmasligi uchun quloqchin tavsiya etiladi";
      box.$("[data-go] span").textContent = F.mode === "ai" ? "Agent qo'ng'iroq qilsin" : F.video === "none" ? "Qo'ng'iroq qilish" : "Video qo'ng'iroq";
      box.root.querySelectorAll('[data-dev-row="camera"]').forEach((n) => { n.hidden = F.video !== "camera"; });
      box.root.querySelectorAll('[data-dev-row="quality"]').forEach((n) => { n.hidden = F.video === "none"; });
    }
    async function startPreview() {
      const mic = box.$('[data-dev="mic"]')?.value || C.devices?.mics.find((d) => d.default)?.name || C.devices?.mics[0]?.name || "";
      const r = await K.calls("preview", { video: source(), mic, quality: prefs().quality });
      if (!box.open) { K.calls("preview_stop"); return; }
      if (!r?.ok) { toast(r?.error || "Sinov boshlanmadi", "error"); return; }
      F.preview = C.preview = true; C.seen.local = 0; paint(); frames(); level();
    }
    async function level() {
      while (F.preview && box.open) {
        const r = await K.calls("state");
        if (!box.open || !F.preview) break;
        if (r?.ok && !r.preview) { F.preview = C.preview = false; paint(); break; }
        const bar = box.$("[data-level]"); if (bar) bar.style.width = `${Math.max(0, Math.min(100, Number(r?.preview?.level) || 0))}%`;
        if (r?.preview?.error) { box.$("[data-preview-hint]").textContent = r.preview.error; }
        await new Promise((ok) => setTimeout(ok, 180));
      }
      const bar = box.$("[data-level]"); if (bar) bar.style.width = "0";
    }
    function stopPreview() {
      if (!F.preview) return;
      F.preview = C.preview = false;
      if (!F.starting) K.calls("preview_stop"); // qo'ng'iroq boshlansa bot o'zi to'xtatadi
      const v = box.$("[data-cl-video-box]"); if (v) { v.hidden = true; v.firstElementChild.removeAttribute("src"); }
    }
    const restart = async () => { if (F.preview) { stopPreview(); await startPreview(); } paint(); };
    box.on("click", "[data-seg] button", async (b) => {
      const key = b.parentElement.dataset.seg;
      if (key === "video" && b.dataset.v === "file") { const f = await pickFile(); if (!f || !box.open) return; if (F.file) window.desktopAPI?.accountRelease?.(F.file.path); F.file = f; }
      F[key] = b.dataset.v;
      if (key === "mode") stopPreview();
      paint(); if (key === "video") await restart();
    });
    box.on("change", "[data-dev]", (s) => { savePrefs({ [s.dataset.dev]: s.value }); restart(); });
    box.on("click", "[data-purpose-pick]", (b) => { const t = box.$("[data-purpose]"); t.value = b.dataset.purposePick; t.focus(); });
    box.on("click", "[data-test]", () => { if (F.preview) { stopPreview(); paint(); } else startPreview(); });
    box.on("click", "[data-go]", async (b) => {
      if (F.starting) return;
      F.starting = true; b.disabled = true; b.querySelector("span").textContent = "Boshlanmoqda...";
      const p = prefs();
      const body = { confirm: true, peer: String(peer), mode: F.mode, ...(F.mode === "ai" ? { purpose: box.$("[data-purpose]").value.trim() } : { video: source(), quality: p.quality, mic: box.$('[data-dev="mic"]')?.value ?? p.mic, speaker: box.$('[data-dev="speaker"]')?.value ?? p.speaker }) };
      const r = await K.calls("start", body);
      if (!r?.ok) { F.starting = false; if (box.open) { b.disabled = false; paint(); } return toast(r?.error || "Qo'ng'iroq boshlanmadi", "error"); }
      box.close(); C.dismissed = ""; apply(r); wake(200);
      return undefined;
    });
    paint();
    const d = await loadDevices(true);
    if (!box.open) return undefined;
    const p = prefs();
    if (!d) { box.$("[data-devices]").innerHTML = K.empty("alert", "Qurilmalar olinmadi. Windows standart mikrofoni ishlatiladi."); return undefined; }
    if (!d.cameras.length) { box.$('[data-v="camera"]').disabled = true; box.$('[data-v="camera"]').title = "Kamera topilmadi"; if (F.video === "camera") { F.video = "none"; toast("Kamera topilmadi: ovozli qo'ng'iroq qilishingiz yoki ekran, rasm ko'rsatishingiz mumkin", "warn"); } }
    if (!d.screen) box.$('[data-v="screen"]').disabled = true;
    const row = (key, label, inner) => `<label class="ak-field" data-dev-row="${key}"><span>${label}</span><select data-dev="${key}">${inner}</select></label>`;
    box.$("[data-devices]").innerHTML = row("mic", "Mikrofon", options(d.mics, p.mic, "Windows standarti")) + row("speaker", "Karnay yoki quloqchin", options(d.speakers, p.speaker, "Windows standarti")) + row("camera", "Kamera", options(d.cameras, p.camera, "Birinchi topilgan kamera")) + row("quality", "Video sifati", qualityOptions(p.quality));
    if (!d.mics.length) toast("Mikrofon topilmadi. Uni ulang yoki agent gaplashsin.", "warn");
    paint();
    return undefined;
  }

  // ---------- Qo'ng'iroqlar tarixi ----------
  /** Qo'ng'iroqlar hisobi: javob ulushi, vaqt, 14 kunlik ustunlar va eng ko'p gaplashilganlar. */
  function callStats(rows, now = new Date()) {
    const s = { total: rows.length, talked: 0, seconds: 0, incoming: 0, answered: 0, missed: 0, noReply: 0, video: 0, ai: 0, longest: 0, days: Array(14).fill(0), top: [] };
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const people = new Map();
    for (const r of rows) {
      const done = r.outcome === "done"; const sec = done ? Number(r.seconds) || 0 : 0;
      if (done) { s.talked += 1; s.seconds += sec; s.longest = Math.max(s.longest, sec); }
      if (!r.out) { s.incoming += 1; if (done) s.answered += 1; if (r.outcome === "missed") s.missed += 1; } else if (["unanswered", "declined", "busy"].includes(r.outcome)) s.noReply += 1;
      if (r.video) s.video += 1;
      if (r.mode === "ai" || r.used_ai) s.ai += 1;
      const day = new Date(r.date * 1000); day.setHours(0, 0, 0, 0);
      const back = Math.round((start - day) / 86400000);
      if (back >= 0 && back < 14) s.days[13 - back] += 1;
      const p = people.get(String(r.peer)) || { peer: String(r.peer), name: r.name, count: 0, seconds: 0 };
      p.count += 1; p.seconds += sec; people.set(p.peer, p);
    }
    s.average = s.talked ? Math.round(s.seconds / s.talked) : 0;
    s.top = [...people.values()].sort((a, b) => b.seconds - a.seconds || b.count - a.count).slice(0, 5);
    return s;
  }
  function history({ peer = "", name = "" } = {}) {
    if (window.AccountChat?.accountId && window.AccountChat.accountId() !== "primary") return toast("Multi-account qo'ng'iroq tarixi hozircha asosiy account’da mavjud", "warn");
    const H = { missed: false, peer: String(peer || ""), rows: [], next: 0, req: 0, tab: "list" };
    const box = K.sheet({
      title: "Qo'ng'iroqlar", sub: name ? `${name} bilan` : "Agent hisobidagi barcha qo'ng'iroqlar", icon: "phone", cls: "cl-history",
      body: `<div class="ak-tabs"><button type="button" data-tab="all" class="on">Hammasi</button><button type="button" data-tab="missed">Javobsiz</button><button type="button" data-tab="stats">Tahlil</button><button type="button" data-tab="settings">Sozlamalar</button></div><div data-list>${K.loading()}</div>`,
    });
    const list = box.$("[data-list]");
    function rowHtml(r, i) {
      const [label, icon, tone] = OUTCOME[r.outcome] || OUTCOME.done;
      const who = r.mode === "ai" ? "agent gaplashgan" : r.used_ai ? "siz va agent" : "";
      const bits = [r.out ? "Chiquvchi" : "Kiruvchi", r.outcome === "done" ? clock(r.seconds) : label.toLowerCase() + (r.seconds ? ` (${clock(r.seconds)})` : ""), who].filter(Boolean).join(" · ");
      return `<div class="cl-item ${tone}"><button type="button" class="cl-item-main" data-open="${i}" title="Chatni ochish">${K.avatar(r.peer, r.name)}<span><b>${esc(r.name)}</b><small>${ico(r.out ? "callOut" : tone ? icon : "callIn", "sm")}${r.video ? ico("camera", "sm") : ""}${esc(bits)}</small>${r.note ? `<em>${esc(r.note)}</em>` : ""}</span><time>${esc(when(r.date))}</time></button>
        ${r.log_id ? `<button type="button" class="tg-icon-btn" data-note="${i}" title="Izoh yozish">${ico("doc")}</button>` : '<span class="cl-gap"></span>'}
        <button type="button" class="tg-icon-btn" data-dial="${i}" title="Ovozli qo'ng'iroq">${ico("phone")}</button><button type="button" class="tg-icon-btn" data-dial="${i}" data-video="1" title="Video qo'ng'iroq">${ico("camera")}</button></div>`;
    }
    function paint(error = "") {
      if (error && !H.rows.length) { list.innerHTML = K.empty("alert", error, true); return; }
      if (!H.rows.length) { list.innerHTML = K.empty("phone", H.missed ? "Javobsiz qo'ng'iroq yo'q" : "Hali qo'ng'iroq bo'lmagan"); return; }
      list.innerHTML = H.rows.map(rowHtml).join("") + (H.next ? '<button type="button" class="tg-btn wide" data-more>Yana ko\'rsatish</button>' : "");
    }
    async function load(more = false) {
      const req = ++H.req;
      if (!more) { H.rows = []; H.next = 0; list.innerHTML = K.loading(); }
      const r = await K.calls("history", { peer: H.peer || undefined, missed: H.missed, limit: 40, offset_id: more ? H.next : 0 });
      if (!box.open || req !== H.req) return;
      if (r?.ok) { H.rows.push(...(r.calls || [])); H.next = r.next || 0; } else if (more) toast(r?.error || "Yuklanmadi", "error");
      paint(r?.ok ? "" : r?.error || "Tarix yuklanmadi");
    }
    async function stats() {
      const req = ++H.req; list.innerHTML = K.loading("Qo'ng'iroqlar hisoblanmoqda...");
      const rows = []; let next = 0; let error = "";
      for (let page = 0; page < 3; page += 1) {
        const r = await K.calls("history", { peer: H.peer || undefined, limit: 100, offset_id: next });
        if (!box.open || req !== H.req) return;
        if (!r?.ok) { error = r?.error || "Tarix yuklanmadi"; break; }
        rows.push(...(r.calls || [])); next = r.next || 0;
        if (!next) break;
      }
      if (!rows.length) { list.innerHTML = error ? K.empty("alert", error, true) : K.empty("phone", "Tahlil uchun qo'ng'iroq yo'q"); return; }
      H.rows = rows; const s = callStats(rows); const top = Math.max(1, ...s.days);
      const day = (i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return d; };
      const card = (value, label) => `<div><b>${esc(value)}</b><small>${esc(label)}</small></div>`;
      list.innerHTML = `<div class="ap-stats">${card(s.total, "qo'ng'iroq")}${card(clock(s.seconds), "jami suhbat vaqti")}${card(s.incoming ? `${Math.round((s.answered / s.incoming) * 100)}%` : "yo'q", `kiruvchiga javob (${s.answered}/${s.incoming})`)}${card(clock(s.average), "o'rtacha suhbat")}</div>
        <h5>Oxirgi 14 kun</h5><div class="ap-bars">${s.days.map((v, i) => `<span title="${day(i).toLocaleDateString("uz")}: ${v} ta"><i style="height:${Math.round((v / top) * 100)}%"></i><small>${day(i).getDate()}</small></span>`).join("")}</div>
        <h5>Eng ko'p gaplashilgan</h5><div class="ak-list">${s.top.map((p) => `<button type="button" class="cl-top" data-person="${esc(p.peer)}" data-name="${esc(p.name)}">${K.avatar(p.peer, p.name)}<b>${esc(p.name)}</b><small>${p.count} ta · ${clock(p.seconds)}</small></button>`).join("")}</div>
        <p class="ak-note">Javobsiz: ${s.missed}. Sizga javob berilmagan: ${s.noReply}. Video: ${s.video}. Agent qatnashgan: ${s.ai}. ${next || error ? `Faqat oxirgi ${rows.length} ta qo'ng'iroq hisoblandi.` : "Telegram tarixidagi barcha qo'ng'iroqlar hisoblandi."}</p>`;
    }
    async function settings() {
      const req = ++H.req; list.innerHTML = K.loading();
      const r = await K.calls("config");
      if (!box.open || req !== H.req) return;
      if (!r?.ok) { list.innerHTML = K.empty("alert", r?.error || "Sozlamalar olinmadi", true); return; }
      list.innerHTML = `<div class="ak-form"><label class="ak-switch"><input type="checkbox" data-ringtone${store.get("ringtone", true) === false ? "" : " checked"}><span><b>Jiringlash ovozi</b><small>Kiruvchi qo'ng'iroqda ilova ovoz chiqaradi</small></span></label>
        <label class="ak-field"><span>Agent javob berishidan oldin sizni kutadi: <b data-ring-text>${r.ring_s} soniya</b></span><input type="range" min="0" max="40" step="5" value="${r.ring_s}" data-ring></label>
        <p class="ak-note">Avtomatik javob ${r.auto_call ? "yoqilgan: ruxsat berilgan odamlarga agent o'zi javob beradi" : "faqat egasining o'zi uchun ishlaydi; boshqalar qo'ng'irog'iga siz javob berasiz"}. Kutish vaqtida ilovada «Javob» tugmasini bossangiz, o'zingiz gaplashasiz.</p></div>`;
    }
    const reload = () => (H.tab === "settings" ? settings() : H.tab === "stats" ? stats() : load());
    box.on("click", "[data-tab]", (b) => { H.tab = b.dataset.tab; H.missed = H.tab === "missed"; box.root.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b)); reload(); });
    box.on("click", "[data-retry]", reload).on("click", "[data-more]", (b) => { b.disabled = true; load(true); });
    box.on("click", "[data-open]", (b) => { const r = H.rows[b.dataset.open]; box.close(); openChat(r.peer, r.name); });
    box.on("click", "[data-dial]", (b) => { const r = H.rows[b.dataset.dial]; box.close(); dial({ peer: r.peer, name: r.name, video: b.dataset.video === "1" }); });
    box.on("click", "[data-person]", (b) => { box.close(); openChat(b.dataset.person, b.dataset.name); });
    box.on("click", "[data-note]", (b) => {
      const r = H.rows[b.dataset.note];
      const n = K.sheet({ title: "Qo'ng'iroq izohi", sub: `${r.name} · ${when(r.date)}`, icon: "doc", cls: "ak-confirm", body: `<label class="ak-field"><span>Izoh faqat shu kompyuterda saqlanadi</span><textarea rows="4" maxlength="2000">${esc(r.note || "")}</textarea></label>`, foot: '<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-save>Saqlash</button>' });
      n.on("click", "[data-save]", async () => { const text = n.$("textarea").value; const out = await K.calls("note", { id: r.log_id, text }); if (!out?.ok) return toast(out?.error || "Izoh saqlanmadi", "error"); r.note = text.trim(); n.close(); if (box.open) paint(); return undefined; });
    });
    box.on("change", "[data-ringtone]", (n) => { store.set("ringtone", n.checked); if (n.checked) beep(659, 0.25); });
    box.on("input", "[data-ring]", (n) => { box.$("[data-ring-text]").textContent = `${n.value} soniya`; });
    box.on("change", "[data-ring]", async (n) => { const r = await K.calls("config", { ring_s: Number(n.value) }); toast(r?.ok ? "Kutish vaqti saqlandi" : r?.error || "Saqlanmadi", r?.ok ? "success" : "error"); });
    load();
  }

  // ---------- Ulash ----------
  /** Suhbat sarlavhasidagi tugmalar: faqat odam bilan shaxsiy chatda ko'rinadi. */
  function header({ peer = null, dialog = null, agent = false } = {}) {
    const show = !agent && !!peer && (!window.AccountChat?.accountId || window.AccountChat.accountId() === "primary") && (dialog ? !!dialog.is_user && !dialog.is_bot : !String(peer).startsWith("-"));
    for (const id of ["btnAccountVoiceCall", "btnAccountVideoCall"]) { const b = document.getElementById(id); if (b && b.hidden === show) b.hidden = !show; }
  }
  function init() {
    const current = () => window.AccountChat?.current?.() || {};
    document.getElementById("btnAccountVoiceCall")?.addEventListener("click", () => dial(current()));
    document.getElementById("btnAccountVideoCall")?.addEventListener("click", () => dial({ ...current(), video: true }));
    document.getElementById("btnAccountCalls")?.addEventListener("click", () => history());
    window.desktopAPI?.onCallState?.((snap) => { if (snap?.ok === false) { if (C.call) wake(); return; } apply(snap); if (snap?.call && snap.call.phase !== "ended") wake(300); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && live()) { wake(); frames(); } });
    document.addEventListener("keydown", (event) => { if (event.ctrlKey && event.shiftKey && event.code === "KeyM" && C.call?.phase === "active" && isHuman()) { event.preventDefault(); act("mute"); } });
    setTimeout(poll, 2500); // ilova qayta ochilganda davom etayotgan qo'ng'iroq topiladi
  }
  init();
  return { dial, history, callStats, header, openChat, state: () => C.call, apply, act };
})();

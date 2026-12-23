/* Rasm va video ko'rish oynasi: kattalashtirish, burish, varaqlash, lentacha, o'z video boshqaruvi. */
window.AccountViewer = (() => {
  const K = window.AccountKit, M = window.AccountMedia;
  const { esc, ico, clock, when, size } = K;
  const modal = () => document.getElementById("accountMediaModal");
  const chat = () => window.AccountChat;
  const SPEEDS = [0.5, 1, 1.25, 1.5, 2];
  const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const V = { open: false, list: [], i: 0, peer: "", src: null, el: null, z: 1, x: 0, y: 0, rot: 0, w: 0, h: 0, turn: 0, volume: 1, muted: false, speed: 1, more: true, strip: "" };
  const $ = (sel) => modal().querySelector(sel);
  const row = () => V.list[V.i];
  const isVideo = (m = row()) => ["video", "gif", "dumaloq video"].includes(M.kindOf(m)) || /^video\//.test(String(m?.mime || ""));

  function build() {
    const root = modal();
    if (root.dataset.ready) return;
    root.dataset.ready = "1"; root.className = "tv ak-scope"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Media ko'rish"); root.setAttribute("data-raw-emoji", "");
    const b = (act, icon, title, cls = "") => `<button type="button" class="tv-btn ${cls}" data-v="${act}" title="${title}" aria-label="${title}">${ico(icon)}</button>`;
    root.innerHTML = `<div class="tv-back"></div><div class="tv-stage" data-v-stage><div class="tv-media"></div></div>
      <header class="tv-top"><button type="button" class="tv-who" data-v="jump" title="Xabarga o'tish"><span class="tv-ava"></span><span><b></b><small></small></span></button><span class="tv-count"></span>
        <div class="tv-acts">${b("out", "zoomOut", "Kichraytirish (-)", "ph")}${b("in", "zoomIn", "Kattalashtirish (+)", "ph")}${b("rotate", "rotate", "Burish (R)")}${b("text", "doc", "Rasmdagi matn (T)", "ph")}${b("forward", "forward", "Ulashish")}${b("save", "download", "Saqlash (Ctrl+S)")}${b("close", "x", "Yopish (Esc)")}</div></header>
      ${b("prev", "prev", "Oldingi (←)", "tv-nav prev")}${b("next", "next", "Keyingi (→)", "tv-nav next")}
      <footer class="tv-bottom"><p class="tv-text" hidden></p>
        <div class="tv-ctl" hidden><button type="button" class="tv-btn" data-v="play" aria-label="Ijro / pauza"><span class="tm-i play">${ico("play")}</span><span class="tm-i pause">${ico("pause")}</span></button>
          <span class="tv-time" data-now>0:00</span><div class="tv-seek" data-v-seek role="slider" aria-label="Video vaqti" tabindex="0"><i class="load"></i><i class="now"></i><em></em></div><span class="tv-time" data-all>0:00</span>
          <span class="tv-vol">${b("mute", "volume", "Ovoz (M)")}<input type="range" min="0" max="1" step="0.05" aria-label="Ovoz balandligi"></span>
          <button type="button" class="tv-btn text" data-v="speed" title="Tezlik">1x</button>${b("pip", "pip", "Ustki kichik oyna (P)")}${b("full", "expand", "To'liq ekran (F)")}</div>
        <div class="tv-strip" hidden></div></footer>`;
    root.addEventListener("click", onClick);
    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("dblclick", (e) => { if (!e.target.closest(".tv-media")) return; if (isVideo()) full(); else zoom(V.z > 1 ? 1 : 2.5, e.clientX, e.clientY); });
    root.addEventListener("pointerdown", onDown);
    root.addEventListener("pointermove", wake);
    $(".tv-vol input").addEventListener("input", (e) => setVolume(Number(e.target.value)));
    $("[data-v-seek]").addEventListener("pointerdown", onSeek);
    $("[data-v-seek]").addEventListener("pointermove", (e) => { const r = e.currentTarget.getBoundingClientRect(), at = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); const tip = e.currentTarget.querySelector("em"); tip.style.left = `${at * 100}%`; tip.textContent = clock(at * duration()); });
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", () => { if (V.open) layout(); });
    document.addEventListener("fullscreenchange", () => { root.classList.toggle("full", !!document.fullscreenElement); setTimeout(layout, 60); });
  }

  // ---------- Ochish / yopish ----------
  function open(m, { from = null, list = null, peer = chat().bridge.S.currentPeer } = {}) {
    if (!m) return;
    build();
    const S = chat().bridge.S;
    V.peer = String(peer); V.live = !list && V.peer === String(S.currentPeer);
    const rows = list || S.messages.filter(M.viewable);
    const at = rows.findIndex((x) => M.midOf(x) === M.midOf(m));
    V.list = at < 0 ? [m] : rows; V.i = Math.max(0, at); V.more = V.live && at >= 0; V.strip = "";
    V.open = true; V.back = document.activeElement;
    const root = modal(); root.hidden = false; root.classList.remove("out");
    requestAnimationFrame(() => root.classList.add("on"));
    show(0, from);
    wake();
  }

  function rectOf(id) { const n = document.querySelector(`#accountMessages [data-open-media="${CSS.escape(String(id))}"]`); const r = n?.getBoundingClientRect(); return r && r.bottom > 60 && r.top < innerHeight && r.width ? r : null; }
  function fly(rect, back) {
    const box = $(".tv-media"), to = box.getBoundingClientRect();
    if (!rect || !to.width || calm()) return null;
    const k = Math.max(rect.width / to.width, rect.height / to.height);
    const frame = { transform: `translate(${rect.left + rect.width / 2 - to.left - to.width / 2}px, ${rect.top + rect.height / 2 - to.top - to.height / 2}px) scale(${k})`, opacity: 0.55 };
    return box.animate(back ? [{ transform: box.style.transform || "none", opacity: 1 }, { ...frame, opacity: 0 }] : [frame, { transform: "none", opacity: 1 }], { duration: back ? 200 : 260, easing: "cubic-bezier(.2,.8,.2,1)" });
  }

  function close() {
    if (!V.open) return;
    V.open = false; V.turn += 1;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    const root = modal(), id = M.midOf(row());
    const flight = V.z === 1 && !V.rot ? fly(rectOf(id), true) : null;
    root.classList.remove("on"); root.classList.add("out");
    const floating = !!V.el && document.pictureInPictureElement === V.el; // kichik oynada davom etadi
    const end = () => { if (V.open) return; if (!floating) release(); root.hidden = true; root.classList.remove("out"); };
    if (floating) V.el.addEventListener("leavepictureinpicture", () => { if (!V.open) release(); }, { once: true });
    else if (V.el?.tagName === "VIDEO") V.el.pause();
    if (flight) flight.finished.then(end, end); else setTimeout(end, calm() ? 0 : 170);
    try { V.back?.focus?.({ preventScroll: true }); } catch { /* eski element yo'q */ }
  }
  function release() {
    V.src?.drop("viewer"); V.src = null;
    if (V.el?.tagName === "VIDEO") { V.el.pause(); if (document.pictureInPictureElement === V.el) document.exitPictureInPicture().catch(() => {}); V.el.removeAttribute("src"); V.el.load(); }
    V.el = null; $(".tv-media").textContent = "";
  }

  // ---------- Bitta media ----------
  function show(dir = 0, from = null) {
    release();
    const m = row(), id = M.midOf(m), turn = ++V.turn, box = $(".tv-media"), root = modal(), video = isVideo(m);
    Object.assign(V, { z: 1, x: 0, y: 0, rot: 0, w: Number(m.av?.w) || 0, h: Number(m.av?.h) || 0 });
    root.classList.toggle("video", video); root.classList.remove("bad", "ready", "playing");
    $(".tv-ctl").hidden = !video; $(".tv-seek .load").style.width = "0"; $(".tv-seek .now").style.width = "0";
    $("[data-now]").textContent = "0:00"; $("[data-all]").textContent = clock(m.av?.dur || 0);
    head(m);
    const thumb = chat().thumb?.(id, V.peer) || "";
    box.innerHTML = `${thumb ? `<img class="tv-thumb" src="${thumb}" alt="">` : `<span class="tv-ph">${ico(video ? "video" : "image")}</span>`}<span class="tv-load"><span class="tg-spinner"></span><small></small></span>`;
    if (!V.w && thumb) { const t = box.querySelector("img"); t.onload = () => { if (turn === V.turn && !V.w) { V.w = t.naturalWidth * 3; V.h = t.naturalHeight * 3; layout(); } }; }
    layout();
    if (!dir) fly(from?.getBoundingClientRect?.() || null, false);
    else if (!calm()) box.animate([{ transform: `translateX(${dir * 60}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 180, easing: "ease-out" });
    V.src = M.source(V.peer, id);
    V.src.use("viewer", (s) => {
      if (turn !== V.turn) return;
      if (s.error) return fail(s.error);
      if (video) { $(".tv-seek .load").style.width = `${s.percent}%`; if (!V.el) mountVideo(s, m, turn); } else if (s.done) mountImage(s, turn);
      const note = box.querySelector(".tv-load small"); if (note) note.textContent = s.done || !s.state ? "" : `${size(s.state.have) || "0 KB"} / ${size(s.state.size)}`;
    });
    strip(); more();
    [V.i + 1, V.i - 1].forEach((i) => { const n = V.list[i]; if (n && !isVideo(n) && Number(n.media_size) < 8e6) M.source(V.peer, M.midOf(n)).ready("near").catch(() => {}); }); // qo'shni rasm oldindan
  }

  function head(m) {
    const S = chat().bridge.S, name = m.from_name || (m.out ? "Siz" : V.peer === String(S.currentPeer) ? S.currentName : "") || "Media";
    $(".tv-ava").innerHTML = K.avatar(m.from_id || V.peer, name);
    $(".tv-who b").textContent = name; $(".tv-who small").textContent = [when(m.date), size(m.media_size)].filter(Boolean).join(" · ");
    $(".tv-count").textContent = V.list.length > 1 ? `${V.i + 1} / ${V.list.length}` : "";
    const album = m.grouped && !m.text ? V.list.find((x) => x.grouped === m.grouped && x.text) : null;
    const text = String(m.text || album?.text || "").trim(), p = $(".tv-text");
    p.hidden = !text; p.textContent = text;
    $('[data-v="prev"]').disabled = V.i <= 0; $('[data-v="next"]').disabled = V.i >= V.list.length - 1;
    $('[data-v="forward"]').hidden = $('[data-v="jump"]').disabled = !V.live;
  }

  async function mountImage(s, turn) {
    if (V.el) return;
    const img = new Image(); img.alt = ""; img.className = "tv-full"; img.draggable = false; img.src = s.url; V.el = img;
    try { await img.decode(); } catch { if (turn === V.turn) fail("Bu rasm formatini ochib bo'lmadi. Uni saqlab, boshqa dasturda oching."); return; }
    if (turn !== V.turn) return;
    V.w = img.naturalWidth; V.h = img.naturalHeight; layout();
    $(".tv-media").appendChild(img); modal().classList.add("ready");
  }

  function mountVideo(s, m, turn) {
    const v = document.createElement("video"), root = modal();
    v.className = "tv-full"; v.playsInline = true; v.preload = "auto"; v.src = s.url; v.volume = V.volume; v.muted = V.muted; v.loop = M.kindOf(m) === "gif"; v.defaultPlaybackRate = V.speed; v.playbackRate = V.speed;
    V.el = v;
    const mine = (fn) => () => { if (turn === V.turn && V.el === v) fn(); };
    v.addEventListener("loadedmetadata", mine(() => { if (v.videoWidth) { V.w = v.videoWidth; V.h = v.videoHeight; layout(); } $("[data-all]").textContent = clock(duration()); }));
    v.addEventListener("loadeddata", mine(() => root.classList.add("ready")));
    v.addEventListener("waiting", mine(() => root.classList.add("wait"))); v.addEventListener("playing", mine(() => root.classList.remove("wait")));
    ["play", "pause"].forEach((type) => v.addEventListener(type, mine(() => { root.classList.toggle("playing", !v.paused); wake(); if (!v.paused) tick(turn); })));
    v.addEventListener("seeked", mine(paint)); v.addEventListener("ended", mine(() => { paint(); wake(); }));
    v.addEventListener("error", mine(() => fail("Bu video formati bu yerda ochilmaydi (kodek qo'llanmaydi). Uni saqlab, boshqa pleyerda ko'ring.")));
    $(".tv-media").appendChild(v); paintVolume();
    v.play().catch(() => {});
  }
  function fail(text) {
    const root = modal(); root.classList.add("bad"); root.classList.remove("ready", "wait");
    $(".tv-media").innerHTML = `<div class="tv-bad">${ico("alert")}<p>${esc(text)}</p><div><button type="button" class="tg-btn" data-v="retry">Qayta urinish</button><button type="button" class="tg-btn primary" data-v="save">Saqlash</button></div></div>`;
    V.w = V.h = 0; $(".tv-media").removeAttribute("style"); $(".tv-ctl").hidden = true;
  }

  // ---------- O'lcham, kattalashtirish, surish ----------
  function layout() {
    if (!V.open || modal().classList.contains("bad")) return;
    const stage = $(".tv-stage"), box = $(".tv-media"), pad = document.fullscreenElement ? 0 : 1;
    const W = stage.clientWidth - pad * 140, H = stage.clientHeight - pad * (isVideo() ? 190 : 150);
    const side = V.rot % 180 !== 0, w = V.w || 960, h = V.h || 640;
    const k = Math.min(W / (side ? h : w), H / (side ? w : h), isVideo() ? 3 : 1);
    box.style.width = `${Math.round(w * k)}px`; box.style.height = `${Math.round(h * k)}px`;
    place();
  }
  function place() {
    $(".tv-media").style.transform = V.z === 1 && !V.rot && !V.x && !V.y ? "" : `translate(${V.x}px, ${V.y}px) scale(${V.z}) rotate(${V.rot}deg)`;
    modal().classList.toggle("zoomed", V.z > 1);
  }
  function zoom(z, cx = innerWidth / 2, cy = innerHeight / 2) {
    if (isVideo()) return;
    const next = Math.min(8, Math.max(1, z)), r = $(".tv-stage").getBoundingClientRect();
    const px = cx - r.left - r.width / 2 - V.x, py = cy - r.top - r.height / 2 - V.y;
    V.x -= px * (next / V.z - 1); V.y -= py * (next / V.z - 1); V.z = next;
    if (next === 1) V.x = V.y = 0;
    bound(); place();
  }
  function bound() { const b = $(".tv-media"), mx = (b.offsetWidth * V.z) / 2, my = (b.offsetHeight * V.z) / 2; V.x = Math.max(-mx, Math.min(mx, V.x)); V.y = Math.max(-my, Math.min(my, V.y)); }
  function onWheel(e) {
    if (e.target.closest(".tv-strip")) { e.preventDefault(); $(".tv-strip").scrollLeft += e.deltaY + e.deltaX; return; }
    e.preventDefault();
    if (isVideo()) return setVolume(V.volume - Math.sign(e.deltaY) * 0.05);
    zoom(V.z * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX, e.clientY);
  }
  function onDown(e) {
    if (e.button !== 0 || !e.target.closest(".tv-media") || V.z === 1) return;
    e.preventDefault();
    const sx = e.clientX - V.x, sy = e.clientY - V.y, root = modal();
    root.classList.add("drag");
    const move = (ev) => { V.x = ev.clientX - sx; V.y = ev.clientY - sy; bound(); place(); };
    const up = () => { root.classList.remove("drag"); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }

  // ---------- Varaqlash va lentacha ----------
  function go(dir) { const n = V.i + dir; if (n < 0 || n >= V.list.length) return; V.i = n; show(dir); }
  async function more() {
    if (!V.more || V.loading || V.i > 1) return;
    V.loading = true;
    const id = M.midOf(row());
    const ok = await chat().loadOlder?.().catch(() => false);
    V.loading = false;
    if (!ok || !V.open) { V.more = !!ok; return; }
    const rows = chat().bridge.S.messages.filter(M.viewable), at = rows.findIndex((x) => M.midOf(x) === M.midOf(row()));
    if (at < 0 || id !== M.midOf(row())) return;
    V.list = rows; V.i = at; head(row()); strip();
  }
  function strip() {
    const box = $(".tv-strip"); box.hidden = V.list.length < 2;
    if (box.hidden) return;
    const a = Math.max(0, V.i - 30), rows = V.list.slice(a, V.i + 31), pic = (m) => chat().thumb?.(M.midOf(m), V.peer) || M.still(V.peer, M.midOf(m)), sig = rows.map((m) => M.midOf(m) + (pic(m) ? "+" : "")).join();
    if (sig !== V.strip) {
      V.strip = sig;
      box.innerHTML = rows.map((m) => { const id = M.midOf(m), t = pic(m); return `<button type="button" data-v-go="${esc(id)}" aria-label="Media ${esc(id)}">${t ? `<img src="${t}" alt="">` : ico(isVideo(m) ? "video" : "image", "sm")}${t && isVideo(m) ? `<i>${ico("play", "sm")}</i>` : ""}</button>`; }).join("");
    }
    const id = M.midOf(row());
    box.querySelectorAll("button").forEach((b) => { const on = b.dataset.vGo === id; b.classList.toggle("on", on); if (on) box.scrollTo({ left: b.offsetLeft - box.clientWidth / 2 + b.offsetWidth / 2, behavior: calm() ? "auto" : "smooth" }); });
  }

  // ---------- Video boshqaruvi ----------
  const player = () => (V.el?.tagName === "VIDEO" ? V.el : null);
  const duration = () => { const d = player()?.duration; return Number.isFinite(d) && d > 0 ? d : Number(row()?.av?.dur) || 0; };
  function paint() { const v = player(), all = duration(); if (!v) return; $(".tv-seek .now").style.width = `${all ? (v.currentTime / all) * 100 : 0}%`; $("[data-now]").textContent = clock(v.currentTime); }
  function tick(turn) { if (turn !== V.turn || !player()) return; paint(); if (!player().paused) requestAnimationFrame(() => tick(turn)); }
  function toggle() { const v = player(); if (!v) return; if (v.paused) v.play().catch(() => {}); else v.pause(); }
  function seek(sec) { const v = player(); if (v) { v.currentTime = Math.max(0, Math.min(duration() - 0.05, sec)); paint(); wake(); } }
  function onSeek(e) {
    e.preventDefault(); e.stopPropagation();
    const bar = e.currentTarget, to = (ev) => { const r = bar.getBoundingClientRect(); seek(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * duration()); };
    to(e);
    const up = () => { window.removeEventListener("pointermove", to); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", to); window.addEventListener("pointerup", up);
  }
  function setVolume(x) { V.volume = Math.min(1, Math.max(0, Math.round(x * 100) / 100)); V.muted = V.volume === 0; const v = player(); if (v) { v.volume = V.volume; v.muted = V.muted; } paintVolume(); wake(); }
  function mute() { V.muted = !V.muted; if (!V.muted && !V.volume) V.volume = 0.6; const v = player(); if (v) { v.muted = V.muted; v.volume = V.volume; } paintVolume(); }
  function paintVolume() { $(".tv-vol input").value = V.muted ? 0 : V.volume; $(".tv-vol input").style.setProperty("--v", `${(V.muted ? 0 : V.volume) * 100}%`); $('[data-v="mute"]').innerHTML = ico(V.muted ? "volumeOff" : "volume"); }
  function speed() { V.speed = SPEEDS[(SPEEDS.indexOf(V.speed) + 1) % SPEEDS.length]; const v = player(); if (v) v.playbackRate = V.speed; $('[data-v="speed"]').textContent = `${V.speed}x`; }
  function full() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else modal().requestFullscreen?.().catch(() => showToast("To'liq ekran ochilmadi.", "warn")); }
  async function pip() {
    const v = player(); if (!v) return;
    try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await v.requestPictureInPicture(); } catch { showToast("Kichik oyna bu videoda ishlamadi.", "warn"); }
  }
  let idle = 0;
  function wake() { const root = modal(); root.classList.remove("idle"); clearTimeout(idle); idle = setTimeout(() => { if (V.open && player() && !player().paused && !root.querySelector(".tv-bottom:hover, .tv-top:hover")) root.classList.add("idle"); }, 2600); }

  // ---------- Hodisalar ----------
  function act(name) {
    const m = row();
    if (name === "close") close(); else if (name === "prev") go(-1); else if (name === "next") go(1);
    else if (name === "in") zoom(V.z * 1.5); else if (name === "out") zoom(V.z / 1.5);
    else if (name === "rotate") { V.rot = (V.rot + 90) % 360; V.x = V.y = 0; layout(); }
    else if (name === "save") M.save(m, V.peer); else if (name === "retry") show(0);
    else if (name === "text") { if (!player()) window.AccountRich?.readPhoto(V.peer, m); }
    else if (name === "forward") { close(); chat().bridge.action("forward", M.midOf(m)); }
    else if (name === "jump") { const id = M.midOf(m); close(); chat().jumpToMessage(id); }
    else if (name === "play") toggle(); else if (name === "mute") mute(); else if (name === "speed") speed(); else if (name === "pip") pip(); else if (name === "full") full();
  }
  function onClick(e) {
    const button = e.target.closest("[data-v]"); if (button) return act(button.dataset.v);
    const thumb = e.target.closest("[data-v-go]");
    if (thumb) { const i = V.list.findIndex((m) => M.midOf(m) === thumb.dataset.vGo), dir = Math.sign(i - V.i); if (dir) { V.i = i; show(dir); } return; }
    if (e.target.closest(".tv-media")) { if (player() && e.detail === 1) toggle(); return; }
    if (e.target.closest(".tv-stage, .tv-back") && !modal().classList.contains("drag")) close();
  }
  function onKey(e) {
    if (!V.open || modal().hidden || document.querySelector(".rx-over")) return; // ustidagi oyna klaviaturani o'zi oladi
    const key = e.key, low = key.toLowerCase(), v = player();
    let done = true;
    if ((e.ctrlKey || e.metaKey) && low === "s") act("save");
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (key === "Escape") { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else if (V.z > 1) zoom(1); else close(); }
    else if (key === "ArrowLeft") { if (e.shiftKey && v) seek(v.currentTime - 5); else go(-1); } else if (key === "ArrowRight") { if (e.shiftKey && v) seek(v.currentTime + 5); else go(1); }
    else if (key === " " || low === "k") toggle(); else if (low === "j" && v) seek(v.currentTime - 10); else if (low === "l" && v) seek(v.currentTime + 10);
    else if (key === "ArrowUp" && v) setVolume(V.volume + 0.05); else if (key === "ArrowDown" && v) setVolume(V.volume - 0.05);
    else if (key === "+" || key === "=") zoom(V.z * 1.3); else if (key === "-") zoom(V.z / 1.3); else if (key === "0") zoom(1);
    else if (low === "r") act("rotate"); else if (low === "t") act("text"); else if (low === "m" && v) mute(); else if (low === "f") full(); else if (low === "p" && v) pip();
    else if (key === "Tab") { const nodes = [...modal().querySelectorAll("button:not([disabled]), input")].filter((n) => n.offsetParent); const at = nodes.indexOf(document.activeElement); nodes[(at + (e.shiftKey ? -1 : 1) + nodes.length) % nodes.length]?.focus(); }
    else done = false;
    if (done) e.preventDefault();
    e.stopImmediatePropagation(); // orqadagi chat klaviaturasi ishlamasin
  }

  return { open, close, isOpen: () => V.open };
})();

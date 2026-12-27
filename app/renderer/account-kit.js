/* Hisob bo'limining umumiy asboblari: ikonka, oyna (sheet), tasdiq, API va vaqt formatlari.
   account-calls.js va account-profile.js shu yerdan foydalanadi. */
window.AccountKit = (() => {
  const esc = (value) => escapeHtml(String(value ?? ""));
  const has = (x) => x !== undefined && x !== null && x !== "";
  const ico = (name, cls = "") => `<svg class="tg-ico${cls ? ` ${cls}` : ""}" viewBox="0 0 24 24" aria-hidden="true"><path d="${window.StudioIcons?.paths?.[name] || ""}"/></svg>`;
  const pad = (n) => String(n).padStart(2, "0");
  const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];

  function clock(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    return `${h ? `${h}:${pad(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${pad(s % 60)}`;
  }
  function when(sec) {
    const n = Number(sec) || 0;
    if (!n) return "";
    const d = new Date(n * 1000);
    const day = new Date(); day.setHours(0, 0, 0, 0);
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (d >= day && d < new Date(day.getTime() + 86400000)) return `bugun ${time}`;
    if (d >= new Date(day.getTime() - 86400000) && d < day) return `kecha ${time}`;
    return `${d.getDate()}-${MONTHS[d.getMonth()]}${d.getFullYear() === day.getFullYear() ? "" : ` ${d.getFullYear()}`}, ${time}`;
  }
  const size = (bytes) => { const n = Number(bytes) || 0; return !n ? "" : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : n < 1099511627776 ? `${(n / 1073741824).toFixed(2)} GB` : `${(n / 1099511627776).toFixed(2)} TB`; };

  const storeScope = () => {
    const id = window.AccountChat?.accountId?.() || window.AccountManager?.selectedId?.() || "primary";
    return String(id || "primary");
  };
  const storeKey = (key) => `account.${storeScope() === "primary" ? "" : `${storeScope()}.`}${key}`;
  const store = {
    get(key, fallback) { try { const v = JSON.parse(localStorage.getItem(storeKey(key))); return v ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(storeKey(key), JSON.stringify(value)); return true; } catch { return false; } },
  };

  // ---------- API ----------
  async function request(endpoint, body) {
    const payload = { source: "desktop", ...body };
    if (["/api/account", "/api/live", "/api/calls"].includes(endpoint) && payload.accountId === undefined && payload.account === undefined) {
      payload.accountId = window.AccountChat?.accountId?.() || window.AccountManager?.selectedId?.() || "primary";
    }
    try { return (await apiCall(endpoint, "POST", payload)) || { ok: false, error: "Bo'sh javob" }; }
    catch (e) { return { ok: false, error: e?.message || "Aloqa xatosi" }; }
  }
  const calls = (action, body = {}) => request("/api/calls", { ...body, action });
  /** Hisob asboblari. write=true faqat foydalanuvchi oynada tasdiqlaganidan keyin beriladi. */
  const tool = (name, peer, args = {}, write = false) => request("/api/account", { action: "tools", tool: name, peer: has(peer) ? String(peer) : "", args, ...(write ? { confirm: true } : {}) });

  // ---------- Oynalar ----------
  const stack = [];
  let bound = false;
  function bindKeys() {
    if (bound || typeof window.addEventListener !== "function") return;
    bound = true;
    window.addEventListener("keydown", (event) => {
      const top = stack[stack.length - 1];
      // Oyna ustida ochilgan media ko'rish o'z tugmalarini o'zi boshqaradi
      if (!top || document.getElementById("accountMediaModal")?.hidden === false || document.getElementById("mediaStudioModal")?.hidden === false) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); top.close(); return; }
      if (event.key !== "Tab") return;
      const nodes = [...top.root.querySelectorAll("button, input, select, textarea, a[href]")].filter((n) => !n.disabled && n.offsetParent !== null);
      if (!nodes.length) return;
      const at = nodes.indexOf(document.activeElement);
      if (event.shiftKey ? at <= 0 : at === nodes.length - 1 || at < 0) { event.preventDefault(); nodes[event.shiftKey ? nodes.length - 1 : 0].focus(); }
    }, true);
  }

  function sheet({ title = "", sub = "", icon = "", body = "", foot = "", cls = "", onClose = null }) {
    bindKeys();
    const back = document.activeElement;
    const root = document.createElement("div");
    root.className = `ak-scope ak-layer ${cls}`;
    root.setAttribute("data-raw-emoji", ""); // foydalanuvchi matnidagi emojilar o'zgarmaydi
    root.innerHTML = `<div class="ak-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="ak-head">${icon ? `<span class="ak-head-icon">${ico(icon)}</span>` : ""}<div class="ak-head-text"><h3>${esc(title)}</h3><p${sub ? "" : " hidden"}>${esc(sub)}</p></div>
        <button type="button" class="tg-icon-btn" data-sheet-close title="Yopish (Esc)" aria-label="Yopish">${ico("x")}</button></header>
      <div class="ak-body">${body}</div><footer class="ak-foot"${foot ? "" : " hidden"}>${foot}</footer></div>`;
    document.body.appendChild(root);
    const api = {
      root, body: root.querySelector(".ak-body"), foot: root.querySelector(".ak-foot"), open: true,
      $: (sel) => root.querySelector(sel),
      sub(text) { const p = root.querySelector(".ak-head p"); p.textContent = text; p.hidden = !text; },
      on(type, sel, fn) { root.addEventListener(type, (event) => { const node = event.target.closest?.(sel); if (node && root.contains(node)) fn(node, event); }); return api; },
      close(result) {
        if (!api.open) return;
        api.open = false;
        const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
        root.remove();
        onClose?.(result);
        try { back?.focus?.(); } catch { /* eski element yo'q */ }
      },
    };
    root.addEventListener("mousedown", (event) => { if (event.target === root) api.close(); });
    api.on("click", "[data-sheet-close]", () => api.close());
    stack.push(api);
    setTimeout(() => { if (api.open && !root.contains(document.activeElement)) (root.querySelector("[data-autofocus]") || root.querySelector(".ak-body input, .ak-body textarea, .ak-foot .primary"))?.focus?.(); }, 0);
    return api;
  }

  /** Orqaga qaytarib bo'lmaydigan yoki boshqalar ko'radigan amal oldidan so'rov. */
  function confirm({ title, text, ok = "Tasdiqlash", danger = false, icon = "", image = "" }) {
    return new Promise((resolve) => {
      const box = sheet({
        title, icon: icon || (danger ? "alert" : "info"), cls: "ak-confirm", body: `${image ? `<img class="ak-shot" src="${esc(image)}" alt="">` : ""}<p class="ak-text">${esc(text)}</p>`,
        foot: `<button type="button" class="tg-btn" data-no>Bekor</button><button type="button" class="tg-btn ${danger ? "danger" : "primary"}" data-yes data-autofocus>${esc(ok)}</button>`,
        onClose: (result) => resolve(result === true),
      });
      box.on("click", "[data-yes]", () => box.close(true)).on("click", "[data-no]", () => box.close(false));
    });
  }

  const loading = (text = "Yuklanmoqda...") => `<div class="ak-state"><span class="tg-spinner"></span><p>${esc(text)}</p></div>`;
  const empty = (icon, text, retry = false) => `<div class="ak-state">${ico(icon)}<p>${esc(text)}</p>${retry ? '<button type="button" class="tg-btn" data-retry>Qayta urinish</button>' : ""}</div>`;
  const avatar = (peer, name, opts) => window.AccountChat?.avatar?.(peer, name, opts) || `<span class="tg-avatar"><span class="tg-avatar-ini">${esc(Array.from(String(name || "?"))[0])}</span></span>`;
  function closeAll() { while (stack.length) stack[stack.length - 1].close(); }

  return { esc, ico, clock, when, size, store, calls, tool, request, sheet, confirm, loading, empty, avatar, closeAll, sheetOpen: () => stack.length > 0 };
})();

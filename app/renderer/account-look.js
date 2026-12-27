/* Telegram bo'limining tashqi ko'rinishi: ro'yxat kengligi va yon paneldagi o'z rasmimiz. Tarmoqqa chiqmaydi. */
window.AccountLook = (() => {
  const KEY = "account.listWidth", MIN = 260, MAX = 520, BASE = 340;
  const el = (id) => document.getElementById(id);
  const clamp = (n) => Math.max(MIN, Math.min(MAX, Math.round(Number(n) || BASE)));

  function width(value, save = true) {
    const px = clamp(value), shell = el("accountChatLayout"), bar = el("accountListResizer");
    shell?.style?.setProperty?.("--tg-list", `${px}px`);
    bar?.setAttribute?.("aria-valuemin", String(MIN)); bar?.setAttribute?.("aria-valuemax", String(MAX)); bar?.setAttribute?.("aria-valuenow", String(px));
    if (save) { try { localStorage.setItem(KEY, String(px)); } catch { /* faqat shu oyna uchun */ } }
    return px;
  }
  const saved = () => { try { return Number(localStorage.getItem(KEY)) || BASE; } catch { return BASE; } };

  function bind() {
    const bar = el("accountListResizer"), panel = el("accountDialogsPanel");
    if (!bar?.addEventListener || !panel) return;
    let now = width(saved(), false), from = null;
    bar.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      event.preventDefault();
      from = { x: event.clientX, w: panel.getBoundingClientRect().width };
      bar.setPointerCapture?.(event.pointerId); bar.classList.add("on");
    });
    bar.addEventListener("pointermove", (event) => { if (from) now = width(from.w + event.clientX - from.x, false); });
    const end = () => { if (!from) return; from = null; bar.classList.remove("on"); width(now); };
    bar.addEventListener("pointerup", end); bar.addEventListener("pointercancel", end);
    bar.addEventListener("dblclick", () => { now = width(BASE); });
    bar.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key];
      if (step) { event.preventDefault(); now = width(now + step); }
    });
  }

  let shown = "";
  /** Yon paneldagi hisob egasi: rasm bo'lsa rasm, bo'lmasa bosh harflar. */
  function me(id, name) {
    const box = el("accountRailAvatar"), key = `${id || ""}|${name || ""}`;
    if (!box || !name || key === shown || !window.AccountChat?.avatar) return;
    shown = key;
    box.innerHTML = window.AccountChat.avatar(id || name, name);
    if (id) window.AccountChat.wantAvatar?.(id);
    const button = el("btnAccountMe"); if (button) button.title = `${name}: hisob va holat`;
  }

  if (document.readyState === "loading" && document.addEventListener) document.addEventListener("DOMContentLoaded", bind); else bind();
  return { width, me };
})();

"use strict";
/* Harakatli stiker (.tgs = gzip qilingan Lottie JSON): keshdan o'qiladi, ko'rinmaganda to'xtab turadi. */
window.AccountSticker = (() => {
  const MAX = 4 * 1024 * 1024; // ochilgan JSON chegarasi: "zip bomba" sahifani to'ldirib qo'ymasin
  const still = () => document.documentElement.dataset.tgMotion === "off" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  async function unpack(stream) {
    const reader = stream.pipeThrough(new DecompressionStream("gzip")).getReader();
    const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX) { reader.cancel().catch(() => {}); throw new Error("Stiker juda katta"); }
      parts.push(value);
    }
    return new Blob(parts).text();
  }

  /** Faqat vektor qatlamlar qoladi: tashqi rasm (ty 2) va matn (ty 5) Telegram stikerida bo'lmaydi. */
  function clean(data) {
    if (!data || !Array.isArray(data.layers) || !(data.w > 0) || !(data.h > 0) || !(data.op > 0)) throw new Error("Stiker buzilgan");
    const vector = (layers) => layers.filter((l) => l && l.ty !== 2 && l.ty !== 5);
    data.layers = vector(data.layers);
    data.assets = (Array.isArray(data.assets) ? data.assets : []).filter((a) => Array.isArray(a?.layers)).map((a) => ({ ...a, layers: vector(a.layers) }));
    delete data.fonts; delete data.chars;
    return data;
  }

  /** @returns {Promise<HTMLElement|null>} video kabi play()/pause() ga ega element */
  async function element(key) {
    if (!window.lottie) return null;
    const res = await fetch(`tgmedia://m/${key}`);
    if (!res.ok || !res.body) throw new Error("Stiker topilmadi");
    const data = clean(JSON.parse(await unpack(res.body)));
    const el = document.createElement("div");
    el.className = "tm-lottie"; el.dataset.loop = "1";
    const anim = window.lottie.loadAnimation({ container: el, renderer: "svg", loop: true, autoplay: false, animationData: data, rendererSettings: { progressiveLoad: true } });
    el.play = async () => { if (still()) anim.goToAndStop(0, true); else anim.play(); };
    el.pause = () => anim.pause();
    el.destroy = () => anim.destroy();
    return el;
  }
  return { element, clean, unpack };
})();

"use strict";
/* Kanal va guruh statistikasi (4.7): Telegramning o'z raqamlari, interaktiv grafiklar. */
window.AccountStats = (() => {
  const K = window.AccountKit;
  const { esc, ico } = K;
  const num = (n) => { const v = Number(n) || 0, s = String(Math.abs(Number.isInteger(v) ? v : Math.round(v * 10) / 10)).split("."); return `${v < 0 ? "−" : ""}${s[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ")}${s[1] ? `,${s[1]}` : ""}`; };
  const short = (n) => { const v = Math.abs(n); return v >= 1e6 ? `${num(Math.round(n / 1e5) / 10)} mln` : v >= 1e4 ? `${num(Math.round(n / 1e3))} ming` : num(n); };
  const MONTHS = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"];
  const DAYS = ["Du", "Se", "Cho", "Pa", "Ju", "Sha", "Ya"];
  const PALETTE = ["#4ea4f6", "#3fb67b", "#e8a33d", "#d9608a", "#8f7bea", "#35b3c1", "#d9703f", "#8a97a8"];
  const day = (sec) => { const d = new Date(sec * 1000); return `${d.getDate()}-${MONTHS[d.getMonth()]}`; };
  const CARD = {
    followers: "Obunachilar", views_per_post: "Bir postga ko'rish", shares_per_post: "Bir postga ulashish", reactions_per_post: "Bir postga reaksiya",
    views_per_story: "Bir hikoyaga ko'rish", shares_per_story: "Bir hikoyaga ulashish", reactions_per_story: "Bir hikoyaga reaksiya",
    members: "A'zolar", messages: "Xabarlar", viewers: "O'qiganlar", posters: "Yozganlar",
  };
  const GRAPH = {
    growth: "O'sish", followers: "Qo'shilgan va ketganlar", members: "Qo'shilgan va ketganlar", interactions: "Ko'rish va ulashish", views_by_source: "Ko'rishlar manbasi", new_followers_by_source: "Yangi obunachilar manbasi",
    new_members_by_source: "Yangi a'zolar manbasi", top_hours: "Faol soatlar", weekdays: "Hafta kunlari", mute: "Bildirishnomalar", languages: "Tillar", reactions_by_emotion: "Reaksiyalar", messages: "Xabarlar", actions: "Harakatlar",
    story_interactions: "Hikoyalar", story_reactions_by_emotion: "Hikoya reaksiyalari", iv_interactions: "Tezkor ko'rish", views: "Ko'rishlar",
  };
  const SERIES = {
    "total followers": "Jami obunachi", "total members": "Jami a'zo", joined: "Qo'shildi", left: "Ketdi", muted: "Ovozini o'chirdi", unmuted: "Ovozini yoqdi", views: "Ko'rishlar", shares: "Ulashishlar", "public shares": "Ochiq ulashish", reactions: "Reaksiyalar",
    followers: "Obunachilar", groups: "Guruhlar", channels: "Kanallar", "other channels": "Boshqa kanallar", "private chats": "Shaxsiy chatlar", search: "Qidiruv", url: "Havola", other: "Boshqa", positive: "Ijobiy", negative: "Salbiy", messages: "Xabarlar",
    "deleted messages": "O'chirilgan", "members added": "Qo'shilgan", "banned members": "Bloklangan", pms: "Shaxsiy xabarlar", invitelinks: "Taklif havolasi", "invite links": "Taklif havolasi", added: "Qo'shildi",
    uzbek: "O'zbek", russian: "Rus", english: "Ingliz", kazakh: "Qozoq", tajik: "Tojik", turkish: "Turk", kyrgyz: "Qirg'iz",
    monday: "Dushanba", tuesday: "Seshanba", wednesday: "Chorshanba", thursday: "Payshanba", friday: "Juma", saturday: "Shanba", sunday: "Yakshanba",
  };
  const label = (name) => SERIES[String(name).trim().toLowerCase()] || name;
  const dark = () => (document.documentElement.dataset.theme || document.body.dataset.theme) !== "light";

  // ---------- Grafik ----------
  const W = 600, H = 190, L = 6, B = 22, T = 14;
  function axis(x, id) {
    if (x[x.length - 1] > 1e11) return (i) => { const d = new Date(x[i]); return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}${x.length > 1 && x[1] - x[0] < 80000000 ? ` ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}` : ""}`; };
    if (id === "weekdays") return (i) => DAYS[(x[i] + 6) % 7] || String(x[i]);
    return (i) => `${String(x[i]).padStart(2, "0")}:00`;
  }
  function nice(max) { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((v) => v >= max) || max; }
  /** Bitta grafik: chiziq, ustun (ustma-ust) yoki foizli maydon. */
  function draw(host, graph, id) {
    const off = new Set(), long = graph.x.length > 45 && graph.x[graph.x.length - 1] > 1e11;
    let span = long ? 30 : 0;
    const colors = graph.series.map((s, i) => (/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : PALETTE[i % PALETTE.length]));
    host.innerHTML = `${long ? `<div class="st-span">${[[30, "30 kun"], [90, "90 kun"], [0, "Hammasi"]].filter(([n]) => !n || n < graph.x.length).map(([n, t]) => `<button type="button" data-span="${n}" class="${n === span ? "on" : ""}">${t}</button>`).join("")}</div>` : ""}
      <div class="st-plot" tabindex="0" role="img"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"></svg><div class="st-axis"></div><div class="st-y"></div><i class="st-cross" hidden></i><div class="st-tip" hidden></div></div>
      <div class="st-legend">${graph.series.map((s, i) => `<button type="button" data-series="${i}" aria-pressed="true"${graph.series.length > 1 ? "" : " disabled"}><i style="background:${colors[i]}"></i>${esc(label(s.name))}</button>`).join("")}</div>`;
    const svg = host.querySelector("svg"), plot = host.querySelector(".st-plot"), tip = host.querySelector(".st-tip"), cross = host.querySelector(".st-cross");
    let from = 0, on = [], at = null;
    const paint = () => {
      from = span ? Math.max(0, graph.x.length - span) : 0;
      const x = graph.x.slice(from), n = x.length, name = axis(graph.x, id), inner = W - L * 2, floor = H - B;
      on = graph.series.map((s, i) => ({ ...s, i, color: colors[i], v: s.values.slice(from) })).filter((s) => !off.has(s.i));
      const kind = on.every((s) => s.type === "bar") ? "bar" : graph.percentage || on.some((s) => s.type === "area") ? "area" : "line";
      const sums = x.map((_, k) => on.reduce((a, s) => a + Math.max(0, s.v[k]), 0));
      const flat = on.flatMap((s) => s.v), stack = kind !== "line";
      // O'sish chizig'i noldan boshlansa tekis ko'rinadi: chiziqli grafikda eng past qiymatdan boshlanadi
      const min = Math.min(...flat), max = Math.max(1, ...(kind === "bar" ? sums : flat));
      let low = 0, high = kind === "area" ? 100 : nice(max);
      if (kind === "line" && min > max * 0.5) { const unit = nice(Math.max(2, (max - min) * 1.3) / 2); low = Math.floor(min / unit) * unit; high = low + unit * 2; while (high < max) high += unit * 2; }
      const Y = (v) => floor - ((v - low) / Math.max(1, high - low)) * (floor - T);
      const step = inner / (kind === "bar" ? n : Math.max(1, n - 1)), X = (k) => L + step * (kind === "bar" ? k + 0.5 : k);
      let html = [0, 0.5, 1].map((q) => `<line class="st-grid" x1="0" x2="${W}" y1="${Y(low + (high - low) * q).toFixed(1)}" y2="${Y(low + (high - low) * q).toFixed(1)}"/>`).join("");
      const base = new Array(n).fill(0);
      on.forEach((s) => {
        if (kind === "bar") html += `<path fill="${s.color}" d="${s.v.map((v, k) => { if (v <= 0) return ""; const a = Y(base[k]), b = Y(base[k] += v), w = Math.max(1, step * (n > 60 ? 1 : 0.72)); return `M${(X(k) - w / 2).toFixed(1)} ${a.toFixed(1)}V${b.toFixed(1)}h${w.toFixed(1)}V${a.toFixed(1)}z`; }).join("")}"/>`;
        else if (kind === "area") {
          const lowLine = base.map((b, k) => [X(k), Y(b)]), topLine = s.v.map((v, k) => [X(k), Y(base[k] += sums[k] ? (Math.max(0, v) / sums[k]) * 100 : 0)]);
          html += `<path fill="${s.color}" fill-opacity=".85" d="M${topLine.map((p) => p.map((q) => q.toFixed(1)).join(" ")).join("L")}L${lowLine.reverse().map((p) => p.map((q) => q.toFixed(1)).join(" ")).join("L")}z"/>`;
        } else {
          const d = s.v.map((v, k) => `${X(k).toFixed(1)} ${Y(v).toFixed(1)}`).join("L");
          if (on.length === 1) html += `<path fill="${s.color}" fill-opacity=".12" d="M${L} ${floor}L${d}L${X(n - 1).toFixed(1)} ${floor}z"/>`;
          html += `<path class="st-line" stroke="${s.color}" d="M${d}"/>`;
        }
      });
      svg.innerHTML = html;
      plot.setAttribute("aria-label", `${GRAPH[id] || graph.title}: ${on.map((s) => `${label(s.name)} oxirgi qiymat ${num(s.v[n - 1])}`).join(", ")}`);
      const marks = [...new Set([0, 0.25, 0.5, 0.75, 1].map((q) => Math.round(q * (n - 1))))];
      host.querySelector(".st-axis").innerHTML = marks.map((k) => `<span style="left:${(X(k) / W) * 100}%" class="${k === 0 ? "first" : k === n - 1 ? "last" : ""}">${esc(name(from + k))}</span>`).join("");
      host.querySelector(".st-y").classList.toggle("on", kind === "area");
      host.querySelector(".st-y").innerHTML = [low + (high - low) / 2, high].map((v) => `<span style="top:${(Y(v) / H) * 100}%">${kind === "area" ? `${v}%` : high >= 1e6 && !low ? short(v) : num(v)}</span>`).join("");
      at = { n, X, step, name, sums, kind, stack, bar: kind === "bar" };
      tip.hidden = cross.hidden = true;
    };
    let index = -1;
    const show = (k) => {
      if (!at || !on.length) return;
      index = Math.max(0, Math.min(at.n - 1, k));
      const left = (at.X(index) / W) * 100;
      cross.hidden = tip.hidden = false; cross.style.left = `${left}%`;
      tip.innerHTML = `<b>${esc(at.name(from + index))}</b>${on.map((s) => `<span><i style="background:${s.color}"></i>${esc(label(s.name))}<em>${num(s.v[index])}${at.kind === "area" && at.sums[index] ? ` · ${Math.round((s.v[index] / at.sums[index]) * 100)}%` : ""}</em></span>`).join("")}${at.stack && on.length > 1 ? `<span class="all">Jami<em>${num(at.sums[index])}</em></span>` : ""}`;
      tip.classList.toggle("flip", left > 55); tip.style.left = `${left}%`;
    };
    const hide = () => { cross.hidden = tip.hidden = true; index = -1; };
    plot.addEventListener("pointermove", (e) => { const r = plot.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W; show(at.bar ? Math.floor((px - L) / at.step) : Math.round((px - L) / at.step)); });
    plot.addEventListener("pointerleave", hide); plot.addEventListener("blur", hide);
    plot.addEventListener("keydown", (e) => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault(); show(index < 0 ? at.n - 1 : index + (e.key === "ArrowLeft" ? -1 : 1)); });
    host.addEventListener("click", (e) => {
      const s = e.target.closest("[data-series]"), r = e.target.closest("[data-span]");
      if (s) { const i = Number(s.dataset.series); if (off.has(i)) off.delete(i); else if (off.size < graph.series.length - 1) off.add(i); else off.clear(); host.querySelectorAll("[data-series]").forEach((b) => b.setAttribute("aria-pressed", String(!off.has(Number(b.dataset.series))))); paint(); }
      if (r) { span = Number(r.dataset.span); host.querySelectorAll("[data-span]").forEach((b) => b.classList.toggle("on", b === r)); paint(); }
    });
    paint();
  }
  const graphCard = (g) => `<section class="st-card" data-graph="${esc(g.id)}"><h4>${esc(GRAPH[g.id] || g.title || g.id)}</h4><div data-host>${K.loading("Grafik yuklanmoqda...")}</div></section>`;
  /** Grafiklar ko'ringanda yuklanadi: Telegramga birdan 12 ta so'rov ketmaydi. */
  function graphs(box, peer, list) {
    const load = async (card) => {
      const g = list.find((x) => x.id === card.dataset.graph), host = card.querySelector("[data-host]");
      if (!g || card.dataset.ready) return;
      card.dataset.ready = "1";
      let data = g;
      if (g.token) {
        const r = await K.tool("stats_graph", peer, { token: g.token });
        if (!box.open) return;
        if (!r?.ok) { delete card.dataset.ready; host.innerHTML = K.empty("alert", r?.error || "Grafik olinmadi", true); return; }
        data = r.graph || {};
      }
      if (!data.series?.length) { card.remove(); return; } // Telegram hali yetarli ma'lumot yig'magan
      draw(host, data, g.id);
    };
    const eye = new IntersectionObserver((all) => all.forEach((e) => { if (e.isIntersecting) { eye.unobserve(e.target); load(e.target); } }), { root: box.body, rootMargin: "160px" });
    box.root.querySelectorAll("[data-graph]").forEach((c) => eye.observe(c));
    box.on("click", "[data-graph] [data-retry]", (b) => { const c = b.closest("[data-graph]"); c.querySelector("[data-host]").innerHTML = K.loading("Grafik yuklanmoqda..."); load(c); });
  }
  function delta(c) {
    if (!c.was || c.was === c.now) return "";
    const d = Math.round((c.now - c.was) * 10) / 10, pct = Math.round((d / c.was) * 1000) / 10;
    return `<em class="${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"} ${num(Math.abs(d))} (${num(Math.abs(pct))}%)</em>`;
  }
  const people = (title, rows, text) => (rows?.length ? `<section class="st-card"><h4>${title}</h4><div class="ak-list">${rows.map((x) => `<button type="button" class="ap-hit" data-chat="${esc(x.id)}">${K.avatar(x.id, x.name, { photo: x.has_photo })}<span><b>${esc(x.name)}</b><small>${esc(text(x))}</small></span></button>`).join("")}</div></section>` : "");

  // ---------- Umumiy sahifa ----------
  async function open({ peer, name }) {
    const box = K.sheet({ title: "Statistika", sub: name, icon: "trend", cls: "ak-wide st-sheet", body: K.loading("Telegram statistikasi olinmoqda...") });
    const run = async () => {
      box.body.innerHTML = K.loading("Telegram statistikasi olinmoqda...");
      const r = await K.tool("stats", String(peer), { dark: dark() });
      if (!box.open) return;
      if (!r?.ok) { box.body.innerHTML = K.empty(r?.code === "stats" ? "lock" : "alert", r?.error || "Statistika olinmadi", r?.code !== "stats"); return; }
      const cards = r.cards.filter((c) => c.now || c.was);
      box.sub(`${name} · ${day(r.from)} dan ${day(r.to)} gacha`);
      box.body.innerHTML = `<div class="st-cards">${cards.map((c) => `<div><small>${esc(CARD[c.id] || c.id)}</small><b>${num(c.now)}</b>${delta(c)}</div>`).join("")}${r.notify ? `<div><small>Bildirishnomasi yoqilgan</small><b>${num(r.notify)}%</b></div>` : ""}</div>
        ${r.graphs.map(graphCard).join("")}
        ${r.posts?.length ? `<section class="st-card"><h4>So'nggi postlar</h4><div class="st-sort"><button type="button" class="on" data-sort="date">Yangi</button><button type="button" data-sort="views">Ko'rish</button><button type="button" data-sort="forwards">Ulashish</button><button type="button" data-sort="reactions">Reaksiya</button></div><div data-posts></div></section>` : ""}
        ${people("Eng faol yozganlar", r.posters, (x) => `${num(x.messages)} xabar · o'rtacha ${num(x.chars)} belgi`)}
        ${people("Admin harakatlari", r.admins, (x) => [x.deleted ? `${num(x.deleted)} o'chirgan` : "", x.kicked ? `${num(x.kicked)} chiqargan` : "", x.banned ? `${num(x.banned)} bloklagan` : ""].filter(Boolean).join(" · ") || "Harakat yo'q")}
        ${people("Eng ko'p taklif qilganlar", r.inviters, (x) => `${num(x.invited)} kishi`)}`;
      if (r.posts?.length) {
        const top = Math.max(1, ...r.posts.map((p) => p.views));
        const paint = (by) => { box.$("[data-posts]").innerHTML = [...r.posts].sort((a, b) => b[by] - a[by]).map((p) => `<button type="button" class="st-post" data-post="${esc(p.msg_id)}"><span><b>${esc(p.text.replace(/\s+/g, " ").slice(0, 110) || (p.kind && p.kind !== "matn" ? p.kind : "Post"))}</b><small>${esc(K.when(p.date))}</small><s style="--p:${Math.round((p.views / top) * 100)}%"></s></span><em title="Ko'rish">${ico("eye", "sm")}${short(p.views)}</em><em title="Ulashish">${ico("forward", "sm")}${short(p.forwards)}</em><em title="Reaksiya">${ico("smile", "sm")}${short(p.reactions)}</em></button>`).join(""); };
        paint("date");
        box.on("click", "[data-sort]", (b) => { box.root.querySelectorAll("[data-sort]").forEach((x) => x.classList.toggle("on", x === b)); paint(b.dataset.sort); });
        box.on("click", "[data-post]", (b) => { const p = r.posts.find((x) => String(x.msg_id) === b.dataset.post); post(peer, p, name, box); });
      }
      graphs(box, String(peer), r.graphs);
    };
    window.AccountPlusSheets?.bindChats?.(box);
    box.on("click", ".ak-body > .ak-state [data-retry]", run);
    return run();
  }

  // ---------- Bitta post ----------
  async function post(peer, m, name, parent = null) {
    const id = Number(m.msg_id ?? m.id), text = String(m.text || "").replace(/\s+/g, " ").slice(0, 80);
    const box = K.sheet({ title: "Post statistikasi", sub: text || name, icon: "trend", cls: "ak-wide st-sheet", body: K.loading(), foot: `<button type="button" class="tg-btn" data-sheet-close>Yopish</button><button type="button" class="tg-btn primary" data-jump>Postga o'tish</button>` });
    box.on("click", "[data-jump]", () => { box.close(); parent?.close(); window.AccountPlusSheets?.openChat?.({ id: String(peer), name }, id); });
    const run = async () => {
      box.body.innerHTML = K.loading();
      const r = await K.tool("stats_message", String(peer), { msgId: id, dark: dark() });
      if (!box.open) return;
      if (!r?.ok) { box.body.innerHTML = K.empty("alert", r?.error || "Statistika olinmadi", true); return; }
      box.body.innerHTML = `<div class="st-cards">${[["Ko'rishlar", r.views], ["Ulashishlar", r.forwards], ["Reaksiyalar", r.reactions], ["Ochiq kanallarda", r.shared_count]].map(([t, n]) => `<div><small>${t}</small><b>${num(n)}</b></div>`).join("")}</div>${r.graphs.map(graphCard).join("")}
        ${r.shared.length ? `<section class="st-card"><h4>Kim ulashdi</h4><div class="ak-list">${r.shared.map((x, i) => `<button type="button" class="ap-hit" data-share="${i}">${K.avatar(x.chat.id, x.chat.name, { photo: x.chat.has_photo })}<span><b>${esc(x.chat.name)}</b><small>${esc([x.views ? `${num(x.views)} ko'rish` : "", K.when(x.date)].filter(Boolean).join(" · "))}</small></span></button>`).join("")}</div></section>` : ""}`;
      box.shared = r.shared;
      graphs(box, String(peer), r.graphs);
    };
    box.on("click", "[data-share]", (b) => { const x = box.shared[Number(b.dataset.share)]; box.close(); parent?.close(); window.AccountPlusSheets?.openChat?.(x.chat, x.msg_id || undefined); })
      .on("click", ".ak-body > .ak-state [data-retry]", run);
    return run();
  }
  return { open, post, draw, label, delta, short };
})();

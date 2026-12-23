'use strict';
/* Virtual ofis ostidagi grafiklar. Faqat haqiqiy tarixdan chiziladi: jobs.history, usage.days, joriy ish qadamlari. */
window.OfficePanels = (() => {
  const $id = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const icon = (name) => `<svg class="of-i" viewBox="0 0 24 24" aria-hidden="true"><path d="${window.StudioIcons.paths[name] || ''}"/></svg>`;
  const WEEK = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'], MON = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
  const ENDED = { done: ['Tayyor', 'ok'], failed: ['Xato', 'bad'], error: ['Xato', 'bad'], cancelled: ['Bekor qilingan', 'mute'], canceled: ['Bekor qilingan', 'mute'], interrupted: ['Uzilgan', 'mute'] };
  const ended = (s) => ENDED[s] || ['Tugagan', 'mute'];
  const dur = (ms) => { const m = ms / 60000; return m < 1 ? `${Math.round(ms / 1000)} s` : m < 60 ? `${m < 10 ? m.toFixed(1).replace('.0', '') : Math.round(m)} daq` : `${Math.floor(m / 60)} soat ${Math.round(m % 60)} daq`; };
  const usd = (n) => `$${Number(n || 0).toFixed(2)}`, short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} mln` : n >= 1e3 ? `${Math.round(n / 1e3)} ming` : String(Math.round(n || 0)));
  const when = (at) => { const d = new Date(at), now = new Date(), time = d.toTimeString().slice(0, 5); return d.toDateString() === now.toDateString() ? time : `${d.getDate()} ${MON[d.getMonth()]}, ${time}`; };
  const day = (iso) => { const d = new Date(`${iso}T12:00`); return `${d.getDate()} ${MON[d.getMonth()]}`; };
  let api = null, last = null, metric = 'jobs', filter = 'all';

  /** Tarixdan umumiy raqamlar (sinovda ham tekshiriladi). */
  function facts(s) {
    const jobs = (s?.history || []).filter((h) => h.kind !== 'chat'), today = new Date().toDateString();
    const finished = jobs.filter((h) => h.status === 'done'), bad = jobs.filter((h) => ended(h.status)[1] === 'bad').length, times = finished.map((h) => h.durationMs).filter((x) => x > 0).sort((a, b) => a - b);
    const total = {}; for (const h of jobs) for (const [k, ms] of Object.entries(h.agentsMs || {})) if (ms > 0) (total[k] ||= { ms: 0, jobs: 0, ok: 0 }, total[k].ms += ms, total[k].jobs++, total[k].ok += h.status === 'done' ? 1 : 0);
    const heat = Array.from({ length: 7 }, () => Array(24).fill(0)); for (const h of jobs) { const d = new Date(h.endedAt || h.createdAt); if (!Number.isNaN(+d)) heat[(d.getDay() + 6) % 7][d.getHours()]++; }
    return { jobs, done: finished.length, bad, other: jobs.length - finished.length - bad, today: finished.filter((h) => new Date(h.endedAt || h.createdAt).toDateString() === today).length, median: times.length ? times[times.length >> 1] : 0, agents: total, heat };
  }

  /* ---------- kichik chizmalar ---------- */
  function spark(list, w = 92, h = 26) {
    if (list.length < 2 || !list.some((x) => x > 0)) return '';
    const top = Math.max(...list), pts = list.map((v, i) => [i / (list.length - 1) * (w - 4) + 2, h - 3 - v / top * (h - 7)]), line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
    return `<svg class="of-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path class="a" d="${line}L${w - 2} ${h}L2 ${h}Z"/><path class="l" d="${line}"/><circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1].toFixed(1)}" r="2.4"/></svg>`;
  }
  const head = (name, title, note = '', tools = '') => `<header>${icon(name)}<h3>${title}</h3>${note ? `<small>${note}</small>` : ''}${tools}</header>`;
  const empty = (text) => `<p class="of-empty">${text}</p>`;
  const nice = (max) => { const e = 10 ** Math.floor(Math.log10(Math.max(max, 1e-9))), n = max / e; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * e; };

  function kpis({ snap: s, actors }, f) {
    const days = s?.usage?.days || [], rate = f.done + f.bad ? Math.round(f.done / (f.done + f.bad) * 100) : null, working = Object.values(actors).filter((a) => a.working).length;
    const cost = s?.daily?.length ? s.daily.at(-1).usd : s?.cost?.today;
    return [
      ['users', 'Hozir ishlayapti', `${working}<em>/ ${Object.keys(actors).length}</em>`, `<div class="of-dots">${Object.values(actors).map((a) => `<i style="--c:${a.color}" class="${a.working ? 'on' : ''}"></i>`).join('')}</div>`],
      ['inbox', 'Navbatda', String(s?.queue?.length || 0), s?.queue?.[0] ? `<small>${esc(clip(s.queue[0].text, 26))}</small>` : "<small>navbat bo'sh</small>"],
      ['check', 'Bugun tayyor', String(f.today), spark(days.map((d) => d.jobs || 0))],
      ['clock', "O'rtacha ish vaqti", f.median ? dur(f.median) : '–', `<small>${f.done} ta tugagan ish bo'yicha</small>`],
      ['target', 'Muvaffaqiyat', rate == null ? '–' : `${rate}<em>%</em>`, rate == null ? '' : `<div class="of-meter"><i style="width:${rate}%"></i></div>`],
      ['wallet', 'Bugungi xarajat', usd(cost), spark(days.map((d) => d.costUsd || 0))],
    ].map(([i, k, v, x]) => `<div class="of-kpi">${icon(i)}<span>${k}</span><b>${v}</b>${x}</div>`).join('');
  }

  /** Joriy ish qadamlari vaqt o'qida. Ish bo'lmasa oxirgi ishlarda kim qancha ishlagani. */
  function timeline({ actors, job }, f) {
    const name = (k) => actors[k]?.name || k, tone = (k) => actors[k]?.color || '#94a3b8';
    if (job) {
      const steps = job.steps || [], from = Math.min(job.startedAt || Date.now(), ...steps.map((s) => s.startedAt)), now = Date.now(), full = Math.max(now - from, 10000) * 1.04, order = [...new Set(steps.map((s) => s.agent))];
      const unit = [5e3, 15e3, 30e3, 6e4, 12e4, 3e5, 6e5, 9e5, 18e5, 36e5, 72e5].find((u) => full / u <= 7) || 144e5, marks = []; for (let x = 0; x < full; x += unit) marks.push(x);
      const body = order.length ? `<div class="of-gantt"><div class="of-axis">${marks.map((x) => `<span style="left:${x / full * 100}%">${x ? dur(x) : 'boshi'}</span>`).join('')}</div>${order.map((k) => `<div class="of-lane"><b><i style="background:${tone(k)}"></i>${esc(name(k))}</b><div>${marks.map((x) => `<u style="left:${x / full * 100}%"></u>`).join('')}${steps.filter((s) => s.agent === k).map((s) => { const a = (s.startedAt - from) / full * 100, w = Math.max(1.2, ((s.endedAt || now) - s.startedAt) / full * 100), text = s.progress || s.desc; return `<span class="${s.status === 'error' ? 'bad' : s.endedAt ? 'done' : 'run'}" style="--c:${tone(k)};left:${a}%;width:${Math.min(w, 100 - a)}%" title="${esc(`${name(k)}: ${text} (${dur((s.endedAt || now) - s.startedAt)})`)}"><em>${esc(w > 9 ? clip(text, Math.round(w * 0.9)) : '')}</em></span>`; }).join('')}</div></div>`).join('')}</div>` : empty(`${esc(actors.kibriddin.name)} vazifani bosqichlarga ajratyapti`);
      const over = steps.filter((s) => s.endedAt).length;
      return head('activity', 'Hozirgi ish', `${job.demo ? 'namoyish · ' : ''}${esc(clip(job.text, 70))}`, `<span class="of-tag">${over}/${steps.length} qadam</span>`) + body;
    }
    const rows = f.jobs.filter((h) => Object.values(h.agentsMs || {}).some((x) => x > 0)).slice(0, 7), top = Math.max(1, ...rows.map((h) => Object.values(h.agentsMs).reduce((a, b) => a + b, 0)));
    const used = [...new Set(rows.flatMap((h) => Object.keys(h.agentsMs).filter((k) => h.agentsMs[k] > 0)))];
    return head('activity', 'Oxirgi ishlar: kim qancha ishladi', 'hozir faol ish yo\'q') + (rows.length ? `<div class="of-stack">${rows.map((h) => { const all = Object.values(h.agentsMs).reduce((a, b) => a + b, 0); return `<div class="of-lane"><b title="${esc(h.text)}">${esc(clip(h.text, 26))}</b><div>${Object.entries(h.agentsMs).filter(([, x]) => x > 0).map(([k, x]) => `<span class="part" style="--c:${tone(k)};width:${x / top * 100}%" title="${esc(`${name(k)}: ${dur(x)}`)}"></span>`).join('')}<small>${dur(all)}</small></div></div>`; }).join('')}</div><footer class="of-legend">${used.map((k) => `<span><i style="background:${tone(k)}"></i>${esc(name(k))}</span>`).join('')}</footer>` : empty("Hali tugagan ish yo'q. Birinchi vazifani bering yoki «Namoyish» tugmasini bosing."));
  }

  function result(f) {
    const all = f.jobs.length, parts = [['Tayyor', f.done, 'ok'], ['Xato', f.bad, 'bad'], ["To'xtatilgan", f.other, 'mute']], R = 52, L = 2 * Math.PI * R; let off = 0;
    if (!all) return head('target', 'Natijalar') + empty("Tarix hali bo'sh");
    return `${head('target', 'Natijalar', `oxirgi ${all} ta ish`)}<div class="of-donut"><svg viewBox="0 0 140 140" role="img" aria-label="${parts.map(([k, n]) => `${k}: ${n}`).join(', ')}">${parts.filter(([, n]) => n).map(([k, n, c]) => { const len = n / all * L, gap = f.done === all ? 0 : 3, out = `<circle class="${c}" cx="70" cy="70" r="${R}" stroke-dasharray="${Math.max(0.5, len - gap).toFixed(1)} ${L.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"><title>${k}: ${n}</title></circle>`; off += len; return out; }).join('')}<text x="70" y="72">${Math.round(f.done / all * 100)}%</text><text class="s" x="70" y="90">tayyor</text></svg><ul>${parts.map(([k, n, c]) => `<li><i class="${c}"></i>${k}<b>${n}</b></li>`).join('')}</ul></div>`;
  }

  function workload({ actors }, f) {
    const rows = Object.entries(f.agents).filter(([k]) => actors[k]).sort((a, b) => b[1].ms - a[1].ms), top = rows[0]?.[1].ms || 1;
    return head('users', 'Agentlar yuklamasi', rows.length ? 'jami ishlagan vaqt' : '') + (rows.length ? `<div class="of-bars">${rows.map(([k, x]) => `<button type="button" data-agent="${k}" title="${esc(actors[k].name)}: ${x.jobs} ta ish, ${Math.round(x.ok / x.jobs * 100)}% tayyor"><span>${esc(actors[k].name)}</span><div><i style="--c:${actors[k].color};width:${Math.max(2, x.ms / top * 100)}%"></i></div><b>${dur(x.ms)}</b><small>${x.jobs} ta</small></button>`).join('')}</div>` : empty('Agentlar hali ishlamagan'));
  }

  const METRICS = { jobs: ['Ishlar', (d) => d.jobs || 0, (n) => `${n} ta`], cost: ['Xarajat', (d) => d.costUsd || 0, usd], tokens: ['Tokenlar', (d) => (d.tokensIn || 0) + (d.tokensOut || 0), short] };
  function trend({ snap: s }) {
    const days = s?.usage?.days || [], [label, get, show] = METRICS[metric], list = days.map(get), sum = list.reduce((a, b) => a + b, 0), W = 720, H = 190, L = 46, B = 24, top = nice(Math.max(...list, metric === 'jobs' ? 4 : 0));
    const tools = `<div class="of-tabs" role="group" aria-label="Ko'rsatkich">${Object.entries(METRICS).map(([k, m]) => `<button type="button" data-metric="${k}" aria-pressed="${k === metric}">${m[0]}</button>`).join('')}</div>`;
    if (!sum) return head('trend', `${label}: 14 kun`, '', tools) + empty("Bu davrda ma'lumot yo'q");
    const step = (W - L) / days.length, bw = Math.min(26, step * 0.62), y = (v) => H - B - v / top * (H - B - 14);
    return `${head('trend', `${label}: ${days.length} kun`, `jami ${show(sum)}`, tools)}<svg class="of-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}, kunlar bo'yicha">${[0, 0.5, 1].map((k) => `<line x1="${L}" x2="${W}" y1="${y(top * k)}" y2="${y(top * k)}"/><text x="${L - 8}" y="${y(top * k) + 4}" text-anchor="end">${metric === 'cost' ? usd(top * k) : short(top * k)}</text>`).join('')}${list.map((v, i) => { const x = L + step * i + (step - bw) / 2, h = Math.max(v ? 3 : 0, H - B - y(v)), r = Math.min(4, h); return `<g><rect class="hit" x="${L + step * i}" y="0" width="${step}" height="${H - B}"/>${v ? `<path class="bar${i === list.length - 1 ? ' now' : ''}" d="M${x} ${H - B}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : ''}<text class="v" x="${x + bw / 2}" y="${H - B - h - 5}" text-anchor="middle">${show(v)}</text>${(list.length - 1 - i) % 2 ? '' : `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${i === list.length - 1 ? 'bugun' : day(days[i].date)}</text>`}<title>${day(days[i].date)}: ${show(v)}</title></g>`; }).join('')}</svg>`;
  }

  function heatmap(f) {
    const top = Math.max(...f.heat.flat()); if (!top) return head('calendar', 'Faollik xaritasi') + empty("Tugagan ishlar paydo bo'lganda qaysi kun va soatda ko'p ishlanishi shu yerda ko'rinadi");
    let best = [0, 0]; f.heat.forEach((r, i) => r.forEach((n, h) => { if (n > f.heat[best[0]][best[1]]) best = [i, h]; }));
    return `${head('calendar', 'Faollik xaritasi', `eng faol payt: ${WEEK[(best[0] + 1) % 7].toLowerCase()}, soat ${String(best[1]).padStart(2, '0')}:00`)}<div class="of-heat">${f.heat.map((r, i) => `<b>${WEEK[(i + 1) % 7].slice(0, 2)}</b>${r.map((n, h) => `<i style="--v:${n ? 0.22 + n / top * 0.78 : 0}" title="${WEEK[(i + 1) % 7]}, ${String(h).padStart(2, '0')}:00: ${n} ta ish"></i>`).join('')}`).join('')}<b></b>${Array.from({ length: 24 }, (_, h) => `<span>${h % 3 ? '' : String(h).padStart(2, '0')}</span>`).join('')}</div>`;
  }

  const recent = (f) => head('list', 'Oxirgi natijalar') + (f.jobs.length ? `<ul class="of-list">${f.jobs.slice(0, 7).map((h) => { const [text, c] = ended(h.status); return `<li><i class="${c}" title="${text}"></i><div><b title="${esc(h.text)}">${esc(clip(h.text, 60))}</b><small>${[when(h.endedAt || h.createdAt), h.durationMs ? dur(h.durationMs) : '', h.costUsd ? usd(h.costUsd) : '', h.project ? esc(h.project) : ''].filter(Boolean).join(' · ')}</small></div></li>`; }).join('')}</ul>` : empty("Hali natija yo'q"));

  const KINDS = { all: 'Hammasi', job: 'Vazifalar', step: 'Qadamlar', error: 'Xatolar', chat: 'Suhbat' };
  function feedPanel({ feed }) {
    const rows = feed.filter((r) => filter === 'all' || r.kind === filter || (filter === 'step' && r.kind === 'ok'));
    return head('activity', 'Jonli harakatlar', '', `<div class="of-tabs" role="group" aria-label="Saralash">${Object.entries(KINDS).map(([k, x]) => `<button type="button" data-kind="${k}" aria-pressed="${k === filter}">${x}</button>`).join('')}</div>`) + (rows.length ? `<div class="of-feed" aria-live="polite">${rows.map((r) => `<div class="${r.kind}"><time>${new Date(r.at).toTimeString().slice(0, 8)}</time><b style="--c:${r.color}">${esc(r.name)}</b><span>${esc(r.text)}</span>${r.demo ? '<em>namoyish</em>' : ''}</div>`).join('')}</div>` : empty(filter === 'all' ? "Dastur ochilgandan beri harakat bo'lmadi. Vazifa bering yoki «Namoyish» tugmasini bosing." : "Bu turda yozuv yo'q"));
  }

  // matn o'zgarmasa DOM ga tegilmaydi: sahna kadrlari to'xtab qolmaydi
  function put(id, html) { const box = $id(id); if (!box || box._html === html) return; const list = box.querySelector('.of-feed'), top = list?.scrollTop || 0; box._html = html; box.innerHTML = html; if (top) { const n = box.querySelector('.of-feed'); if (n) n.scrollTop = top; } }
  let memo = null, memoKey = null;
  function render(state) {
    last = state; const key = state.snap?.history; if (memoKey !== key || !memo) { memo = facts(state.snap); memoKey = key; }
    const f = memo; put('officeStats', kpis(state, f)); put('ofTimeline', timeline(state, f)); put('ofResult', result(f)); put('ofLoad', workload(state, f)); put('ofTrend', trend(state)); put('ofHeat', heatmap(f)); put('ofRecent', recent(f)); put('ofFeed', feedPanel(state));
  }
  /** Tanlangan agent kartasidagi raqamlar va oxirgi ishlari. */
  function agent(box, a, runs) {
    const ms = runs.reduce((n, h) => n + h.agentsMs[a.key], 0), ok = runs.filter((h) => h.status === 'done').length, html = runs.length ? `<div class="of-three"><div><b>${runs.length}</b><span>ish</span></div><div><b>${dur(ms)}</b><span>jami vaqt</span></div><div><b>${Math.round(ok / runs.length * 100)}%</b><span>tayyor</span></div></div>${runs.length > 2 ? `<p class="of-sub">Har ishga ketgan vaqt</p>${spark(runs.slice(0, 16).map((h) => h.agentsMs[a.key]).reverse(), 280, 44)}` : ''}<p class="of-sub">Oxirgi ishlari</p><ul class="of-list">${runs.slice(0, 3).map((h) => `<li><i class="${ended(h.status)[1]}"></i><div><b>${esc(clip(h.text, 40))}</b><small>${when(h.endedAt || h.createdAt)} · ${dur(h.agentsMs[a.key])}</small></div></li>`).join('')}</ul>` : empty(a.key === 'boss' ? 'Bu sizsiz: vazifalar shu yerdan boshlanadi.' : "Tarixda bu agentning ishi hali yo'q.");
    if (box._html !== html) { box._html = html; box.innerHTML = html; }
  }
  function init(x) {
    api = x;
    $id('view-ofis').addEventListener('click', (e) => {
      const b = e.target.closest('[data-metric],[data-kind],[data-agent]'); if (!b || !last) return;
      if (b.dataset.metric) metric = b.dataset.metric; else if (b.dataset.kind) filter = b.dataset.kind; else { api.choose(b.dataset.agent); $id('pixViewport').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
      render(last);
    });
  }
  return { init, render, facts, agent, icon, dur };
})();

'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  // Bulut serverda admin /admin ostida (meta api-base), o'z serverda ildizda
  const BASE = (document.querySelector('meta[name="api-base"]') || {}).content || '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => { n = Number(n) || 0; return n >= 1e9 ? (n / 1e9).toFixed(1) + ' mlrd' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' mln' : n >= 1e3 ? (n / 1e3).toFixed(1) + ' ming' : String(Math.round(n)); };
  const money = (v) => '$' + (Number(v) || 0).toFixed(2);
  const ago = (t) => { if (!t) return 'hech qachon'; const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m} daq oldin` : m < 1440 ? `${Math.round(m / 60)} soat oldin` : `${Math.round(m / 1440)} kun oldin`; };
  const tok = (r) => (r ? r.tokensIn + r.tokensOut : 0);
  const dur = (ms) => { const s = Math.round((Number(ms) || 0) / 1000); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} daq ${s % 60} s` : `${Math.floor(s / 3600)} soat ${Math.round((s % 3600) / 60)} daq`; };
  const STATUS = { running: ['Ishlayapti', 'run'], done: ['Bajarildi', 'ok'], failed: ['Xato', 'bad'], cancelled: ['To\'xtatildi', 'mute'], interrupted: ['Uzildi', 'bad'], timeout: ['Vaqt tugadi', 'bad'] };
  const pill = (s) => { const [t, c] = STATUS[s] || [s, 'mute']; return `<span class="pill ${c}">${esc(t)}</span>`; };

  function feed(o) {
    const rows = (o.feed || []).map((j) => {
      const when = j.status === 'running' ? j.startedAt : (j.endedAt || j.startedAt);
      const length = j.status === 'running' ? Date.now() - j.startedAt : j.durationMs;
      const title = j.title ? esc(j.title) : '<span class="sub">matn yashirin (mijoz ruxsat bermagan)</span>';
      const extra = [j.kind && j.kind !== 'task' ? esc(j.kind) : '', j.project ? 'loyiha: ' + esc(j.project) : '', j.status === 'running' && j.agent ? 'hozir: ' + esc(j.agent) : ''].filter(Boolean).join(' · ');
      return `<tr class="${j.status === 'running' ? 'live' : ''}"><td>${ago(when)}</td><td><b>${esc(j.customer)}</b><div class="sub">${esc(j.who)}</div></td><td>${pill(j.status)}</td>`
        + `<td>#${j.id} ${title}${extra ? `<div class="sub">${extra}</div>` : ''}</td><td class="r">${dur(length)}</td><td class="r">${j.steps || 0}</td><td class="r">${money(j.costUsd)}</td></tr>`;
    });
    $('feed').innerHTML = rows.join('') || '<tr><td colspan="7" class="sub">Hali vazifa haqida ma\'lumot kelmagan. Agent dasturi ishga tushgach, hisobot o\'zi keladi.</td></tr>';
    const live = (o.feed || []).filter((j) => j.status === 'running').length;
    $('feedNote').textContent = live ? `${live} ta ish hozir bajarilmoqda` : 'hozir bo\'sh';
  }
  function live(o) {
    const status = { pending: 'Kutyapman', approved: 'Tasdiqlandi', consuming: 'Bajarilyapti', denied: 'Rad etildi', done: 'Bajarildi', error: 'Xato', cancelled: 'Bekor qilindi', expired: 'Muddati o\'tdi' };
    const rows = (o.liveRequests || []).map((r) => {
      let who = r.instanceId ? r.instanceId.slice(0, 8) : '—';
      for (const c of o.customers || []) for (const x of c.instances || []) {
        if (x.idFull === r.instanceId) who = `${c.name} · ${x.owner || x.product || x.id}`;
      }
      const pending = r.status === 'pending';
      const actions = pending ? `<button class="ghost" data-live-id="${esc(r.id)}" data-decision="approved">Tasdiq</button> <button class="ghost" data-live-id="${esc(r.id)}" data-decision="denied">Rad</button>` : '';
      return `<tr><td>${ago(r.createdAt)}</td><td><b>${esc(who)}</b><div class="sub">${esc(r.instanceId || '')}</div></td><td>${esc(r.action || '—')}</td><td>${esc(r.target || '—')}</td><td><span class="pill ${['pending', 'consuming'].includes(r.status) ? 'run' : ['done', 'approved'].includes(r.status) ? 'ok' : ['denied', 'error', 'cancelled', 'expired'].includes(r.status) ? 'bad' : 'mute'}">${esc(status[r.status] || r.status)}</span></td><td>${actions}</td></tr>`;
    });
    $('liveRequests').innerHTML = rows.join('') || '<tr><td colspan="6" class="sub">Hali Telegram Live so\'rovlari yo\'q. Xabar/media matni admin\'ga yuborilmaydi.</td></tr>';
    const pending = (o.liveRequests || []).filter((r) => r.status === 'pending').length;
    $('liveNote').textContent = pending ? `${pending} ta so'rov Tasdiqini kutmoqda` : 'Kutilayotgan so\'rov yo\'q';
  }
  const post = (u, b) => fetch(BASE + u, { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: JSON.stringify(b) }).then((r) => r.json());

  function chart(series) {
    const max = Math.max(1, ...series.map((d) => d.tokens));
    const w = 600 / series.length;
    $('chart').innerHTML = '<line x1="0" y1="150.5" x2="600" y2="150.5"/>' + series.map((d, i) => {
      const h = d.tokens ? Math.max(3, (d.tokens / max) * 140) : 0;
      return `<rect x="${(i * w + 2).toFixed(1)}" y="${(150 - h).toFixed(1)}" width="${(w - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="3" data-i="${i}"></rect>`;
    }).join('');
    $('chartNote').textContent = `${series[0].date} – ${series[series.length - 1].date}`;
    $('chart').onmousemove = (e) => {
      const r = e.target.closest('rect'); const tip = $('tip');
      if (!r) { tip.hidden = true; return; }
      const d = series[Number(r.dataset.i)];
      tip.textContent = `${d.date}: ${fmt(d.tokens)} token · ${money(d.costUsd)} · ${d.jobs} ish · ${d.active} faol`;
      const box = e.currentTarget.parentElement.getBoundingClientRect();
      tip.style.left = `${Math.min(e.clientX - box.left + 12, box.width - 260)}px`; tip.style.top = `${e.clientY - box.top - 34}px`; tip.hidden = false;
    };
    $('chart').onmouseleave = () => { $('tip').hidden = true; };
  }

  function render(o) {
    if (o.brand) { $('brand').textContent = `${o.brand} · Admin`; document.title = `${o.brand} · Admin`; }
    feed(o);
    live(o);
    $('noticeCur').textContent = o.notice && o.notice.text ? `Hozirgi xabar (${new Date(o.notice.at).toLocaleString()}): ${o.notice.text}` : 'Hozir xabar yo\'q.';
    $('updated').textContent = `Yangilangan: ${new Date(o.now).toLocaleTimeString()} · har 30 soniyada`;
    $('kCust').textContent = o.totals.customers;
    $('kOnline').textContent = `${o.totals.online} / ${o.totals.instances}`;
    $('kTok').textContent = fmt(o.series.reduce((a, d) => a + d.tokens, 0));
    $('kCost').textContent = money(o.series.reduce((a, d) => a + d.costUsd, 0));
    chart(o.series);
    const rows = [];
    for (const c of o.customers) {
      const toggle = c.keyFull ? `<button class="ghost" data-key="${esc(c.keyFull)}">${c.active ? 'To\'xtatish' : 'Yoqish'}</button>` : '';
      const head = `<td><b>${esc(c.name)}</b><div class="sub">${esc(c.plan)} · ${esc(c.key)}</div></td>`;
      if (!c.instances.length) { rows.push(`<tr class="${c.active ? '' : 'off'}">${head}<td colspan="9" class="sub">Hali ulanmagan</td><td>${toggle}</td></tr>`); continue; }
      c.instances.forEach((x, i) => {
        const prov = Object.entries(x.providers || {}).sort((a, b) => b[1].calls - a[1].calls).slice(0, 3).map(([p, v]) => `${esc(p)} ${v.calls}`).join(', ');
        const a = x.activity; const now = a && a.current ? `<div class="sub">▶ #${a.current.id} ${esc(a.current.title || 'ishlayapti')}</div>` : '';
        rows.push(`<tr class="${c.active ? '' : 'off'}">${i === 0 ? head : '<td></td>'}<td>${esc(x.owner || x.product || x.id)}<div class="sub">${esc(x.product || '')} ${esc(x.team || '')} ${esc(x.app)} · ${esc(x.platform)}${x.country ? ' · ' + esc(x.country) : ''}${a && a.mode ? ' · rejim: ' + esc(a.mode) : ''}</div>${now}</td>`
          + `<td><i class="dot ${x.online ? 'on' : ''}"></i>${ago(x.lastSeen)}</td><td class="r">${fmt(tok(x.today))}</td><td class="r">${fmt(tok(x.week))}</td><td class="r">${fmt(tok(x.month))}</td>`
          + `<td class="r">${money(x.month.costUsd)}</td><td class="r">${x.month.jobs}</td><td class="r">${x.month.messages}</td><td class="sub">${prov || '—'}</td><td>${i === 0 ? toggle : ''}${x.idFull ? `<button class="ghost" data-del="${esc(x.idFull)}" title="O'rnatmani va uning statistikasini o'chirish">O'chirish</button>` : ''}</td></tr>`);
      });
    }
    $('rows').innerHTML = rows.join('') || '<tr><td colspan="11" class="sub">Hali foydalanuvchi yo\'q. Agent dasturi birinchi marta ishga tushganda shu yerda paydo bo\'ladi.</td></tr>';
  }

  async function load() {
    const r = await fetch(BASE + '/api/overview');
    if (r.status === 401) { $('updated').textContent = 'Sessiya tugagan: sahifani yangilab, qayta kiring'; return; }
    render(await r.json());
  }

  $('newLic').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await post('/api/licenses', { name: $('licName').value, plan: $('licPlan').value });
    if (!r.ok) return;
    $('keyBox').hidden = false;
    $('keyBox').textContent = `${r.license.name}: LICENSE_KEY=${r.license.key}  — mijozning bot/.env fayliga yozing: shunda u shu nom bilan ko'rinadi va kerak bo'lsa to'xtatasiz.`;
    $('licName').value = '';
    load();
  });
  $('liveRequests').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-live-id]');
    if (!b) return;
    if (!confirm(`Bu Live amalini ${b.dataset.decision === 'approved' ? 'tasdiqlay' : 'rad et'}sizmi?`)) return;
    const r = await post('/api/live-requests/decision', { id: b.dataset.liveId, decision: b.dataset.decision });
    if (!r.ok) return alert(r.error || 'So\'rov saqlanmadi');
    load();
  });
  $('rows').addEventListener('click', async (e) => {
    const d = e.target.closest('button[data-del]');
    if (d) {
      if (!confirm('Bu o\'rnatma va uning butun statistikasi o\'chiriladi. Dastur yana ishga tushsa, u yangidan paydo bo\'ladi. Davom etamizmi?')) return;
      await post('/api/instances/delete', { id: d.dataset.del });
      return load();
    }
    const b = e.target.closest('button[data-key]');
    if (!b) return;
    await post('/api/licenses/toggle', { key: b.dataset.key });
    load();
  });
  $('noticeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await post('/api/notice', { text: $('noticeText').value });
    if (r.ok) { $('noticeText').value = ''; load(); }
  });
  $('noticeClear').addEventListener('click', async () => { await post('/api/notice', { text: '' }); load(); });
  load();
  setInterval(load, 30000);
})();

'use strict';
/* Buyruqlar va chat: bitta kiritish maydoni, bitta so'rov. Server xabarning savol yoki vazifa ekanini
   o'zi ajratadi (/api/chat-message), vazifa bo'lsa suhbat ichida jonli karta paydo bo'ladi va ish tugagach
   o'sha kartaning o'zi natijaga aylanadi. app.js yordamchilaridan foydalanadi ($, apiCall, showToast...). */

// ---------------------------------------------------------------- Matnni chiroyli chiqarish (xavfsiz: avval escape)
function formatMarkdown(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const blocks = [];
  const keep = (html) => `\u0000${blocks.push(html) - 1}\u0000`;
  const inline = (s) => s
    .replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${c}</code>`))
    .replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => keep(`<a href="#" data-url="${u}">${t}</a>`))
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_, p, u) => p + keep(`<a href="#" data-url="${u}">${u}</a>`))
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/__([^_\n]+)__/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
  let raw = escapeHtml(src);
  raw = raw.replace(/```([\w+#.-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g, (_, lang, code) => keep(
    `<div class="cm-code"><div class="cm-code-head"><span>${lang || 'kod'}</span><button type="button" class="btn small" data-copy>Nusxa olish</button></div><pre><code>${code.replace(/\n$/, '')}</code></pre></div>`));
  const out = []; let list = null; let para = [];
  const flushP = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const flushL = () => { if (list) { out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
  const flush = () => { flushP(); flushL(); };
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]; let m;
    if (/^\u0000\d+\u0000$/.test(line.trim())) { flush(); out.push(line.trim()); continue; }
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^(#{1,4})\s+(.+)/))) { flush(); out.push(`<h4>${inline(m[2])}</h4>`); continue; }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { flush(); out.push('<hr>'); continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
      flush();
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      const head = cells(line); const body = []; i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(cells(lines[i++]));
      i--; out.push(`<div class="cm-table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if ((m = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.+)/))) {
      flushP(); const tag = m[1] ? 'ol' : 'ul';
      if (list && list.tag !== tag) flushL();
      (list ||= { tag, items: [] }).items.push(m[2]); continue;
    }
    if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += ` ${line.trim()}`; continue; }
    flushL(); para.push((m = line.match(/^&gt;\s?(.*)/)) ? m[1] : line);
  }
  flush();
  let html = out.join('');
  for (let pass = 0; pass < 3 && html.includes('\u0000'); pass++) html = html.replace(/\u0000(\d+)\u0000/g, (_, n) => blocks[n] || '');
  return html;
}

const Chat = (() => {
  const STORE = 'mk.chat.v2', KEEP = 60, MAX_FILES = 6;
  const INTENTS = { auto: 'Yozing: savolga javob beradi, vazifani jamoa bajaradi', chat: 'Savolingizni yozing, agent darhol javob beradi', task: 'Nima qilish kerakligini yozing, jamoa bajaradi' };
  const IDEAS = [
    ['🚀', 'Sahifa yasash', 'Kompaniyam uchun zamonaviy, telefonga mos landing sahifa yasab ber'],
    ['📊', 'Loyihani tekshirish', 'Loyihadagi xatolarni top, tuzat va qisqa hisobot ber'],
    ['📝', 'Reja tuzish', 'Yangi g\'oyam uchun bosqichma-bosqich ish rejasi tuz'],
    ['🎨', 'Taqdimot', 'Mahsulotim haqida 8 slaydli taqdimot tayyorla'],
    ['💡', 'Maslahat', 'Bugun ishimni qanday tartiblasam samarali bo\'ladi?'],
    ['🔎', 'Tushuntirish', 'Sun\'iy intellekt agenti nima ekanini oddiy misol bilan tushuntir'],
  ];
  const STATUS = { done: ['✅', 'Tayyor'], error: ['❌', 'Xato bilan tugadi'], failed: ['❌', 'Xato bilan tugadi'], cancelled: ['⏹️', 'To\'xtatildi'], timeout: ['⌛', 'Vaqt tugadi'], queued: ['🕓', 'Navbatda'], running: ['⚡', 'Bajarilmoqda'] };
  let items = [], files = [], intent = 'auto', busy = false, rec = null, last = null, clock = 0, polling = false, seq = 0;

  const esc = (s) => escapeHtml(s);
  const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
  const base = (p) => String(p || '').split(/[\\/]/).pop();
  const hhmm = (t) => new Date(t).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', hour12: false });
  const dur = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return h ? `${h} soat ${m} daq` : m ? `${m} daq ${r} s` : `${r} s`; };
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const tok = (t) => { const n = Number(t) || 0; return !n ? '' : n >= 1000 ? `${(n / 1000).toFixed(n >= 1e5 ? 0 : 1)} ming token` : `${n} token`; };
  const agentsOf = () => (state.agents || []).filter((a) => a && a.key);
  const agent = (key) => agentsOf().find((a) => a.key === key) || agentsOf().find((a) => a.department === key);
  const manager = () => { const a = agent('kibriddin'); return { name: a?.name || document.querySelector('.managerName')?.textContent || 'Boshqaruvchi', role: a?.role || 'Boshqaruvchi', icon: a?.icon || '👔' }; };

  // ------------------------------------------------------------ Saqlash
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(items.slice(-KEEP).map((i) => ({ ...i, text: String(i.text || '').slice(0, 12000) })))); } catch { /* joy yo'q: suhbat faqat shu oynada qoladi */ }
  }
  function load() {
    try { const a = JSON.parse(localStorage.getItem(STORE) || '[]'); if (Array.isArray(a)) items = a.filter((x) => x && x.role).slice(-KEEP); } catch { items = []; }
    items.forEach((i) => { i.id = ++seq; });
    state.chatHistory = items.filter((i) => i.role !== 'job' && !i.failed).slice(-12).map((i) => ({ role: i.role === 'user' ? 'user' : 'model', text: i.text }));
  }

  // ------------------------------------------------------------ Tasma
  const feed = () => $('#chatFeed');
  const nearEnd = () => { const f = feed(); return !f || f.scrollHeight - f.scrollTop - f.clientHeight < 120; };
  const toEnd = () => { const f = feed(); if (f) f.scrollTop = f.scrollHeight; };

  function emptyHtml() {
    const h = new Date().getHours(); const hi = h < 5 ? 'Xayrli tun' : h < 12 ? 'Xayrli tong' : h < 18 ? 'Xayrli kun' : 'Xayrli kech';
    return `<div class="ch-empty"><span class="ch-empty-ico" aria-hidden="true">💬</span><h3>${hi}, <span class="ownerName">${esc(ownerLabel)}</span></h3>
      <p>Savol bersangiz agent darhol javob qaytaradi. Ish topshirsangiz jamoa bajaradi va natija shu yerda chiqadi.</p>
      <div class="ch-ideas">${IDEAS.map(([i, t, p]) => `<button type="button" class="ch-idea" data-prompt="${esc(p)}"><span>${i}</span><b>${esc(t)}</b><small>${esc(p)}</small></button>`).join('')}</div></div>`;
  }

  function jobHtml(it) {
    const r = it.result; const live = !r; const [ico, label] = STATUS[r ? r.status : it.status] || STATUS.running;
    const meta = r ? [r.durationMs ? `⏱️ ${dur(r.durationMs)}` : '', tok(r.tokens), r.costUsd ? `$${Number(r.costUsd).toFixed(3)}` : '', r.denied ? `${r.denied} amal ruxsatsiz qoldi` : ''].filter(Boolean) : [];
    const fl = r?.files || [];
    return `<div class="ch-job" data-status="${esc(r ? r.status : it.status || 'queued')}">
      <div class="ch-job-head"><span class="ch-job-ico">${ico}</span><div><b>${esc(clip(it.text, 140))}</b><small class="ch-job-sub">${esc(label)}${it.plan ? ` · ${esc(it.plan)}` : ''}</small></div>
        ${live ? `<span class="ch-job-clock" data-start="${it.startedAt || ''}">${it.startedAt ? mmss(Date.now() - it.startedAt) : ''}</span><button type="button" class="btn small danger" data-act="stop" data-job="${esc(it.jobId)}">To'xtatish</button>` : ''}</div>
      ${live ? `<div class="ch-steps">${stepsHtml(it.steps)}</div>` : ''}
      ${r && r.text ? `<div class="ch-job-text cm-md" data-raw-emoji>${formatMarkdown(r.text)}</div>` : r && !fl.length ? '<div class="ch-job-text ch-dim">Matnli javob qolmagan, batafsili Faoliyat bo\'limida.</div>' : ''}
      ${fl.length ? `<div class="ch-files">${fl.map((f) => `<button type="button" class="ch-file" data-open="${esc(f)}" title="${esc(f)}">${fileIcon(f)} ${esc(base(f))}</button>`).join('')}</div>` : ''}
      ${meta.length ? `<div class="ch-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</div>` : ''}</div>`;
  }
  const fileIcon = (f) => { const e = (String(f).match(/\.(\w+)$/) || [])[1]?.toLowerCase() || ''; return /^(png|jpe?g|webp|gif|svg|avif)$/.test(e) ? '🖼️' : /^(mp4|mov|webm|mkv)$/.test(e) ? '🎬' : /^(mp3|wav|m4a|ogg|flac)$/.test(e) ? '🎵' : /^(html?)$/.test(e) ? '🌐' : /^(pdf|docx?|md|txt)$/.test(e) ? '📄' : /^(pptx)$/.test(e) ? '📊' : /^(zip|rar|7z)$/.test(e) ? '📦' : '📁'; };
  function stepsHtml(steps) {
    const list = (steps || []).slice(-6);
    if (!list.length) return '<div class="ch-step"><span class="ch-dots"><i></i><i></i><i></i></span><span>Jamoa tayyorgarlik ko\'rmoqda</span></div>';
    return list.map((st) => {
      const a = agent(st.agent); const run = !st.endedAt && st.status !== 'error';
      return `<div class="ch-step"${run ? ' data-run' : ''}><span>${st.status === 'error' ? '❌' : run ? (a?.icon || '⏳') : '✅'}</span><b>${esc(a?.name || st.agent || 'Agent')}</b><span>${esc(clip(run && st.progress ? st.progress : st.desc, 110))}</span></div>`;
    }).join('');
  }

  function rowHtml(it) {
    if (it.role === 'user') return `<div class="cm-content"><div class="cm-body" data-raw-emoji>${formatMarkdown(it.text)}</div>${it.files?.length ? `<div class="ch-files">${it.files.map((f) => `<span class="ch-file">${fileIcon(f)} ${esc(base(f))}</span>`).join('')}</div>` : ''}<span class="cm-time">${hhmm(it.at)}</span></div>`;
    const who = it.role === 'job' ? manager() : { name: it.agentName || manager().name, role: it.agentRole || '', icon: it.icon || manager().icon };
    const body = it.role === 'job' ? jobHtml(it) : `<div class="cm-body cm-md" data-raw-emoji>${formatMarkdown(it.text)}</div>
      <div class="ch-row-tools">${it.suggest ? '<button type="button" class="btn small" data-act="promote">🚀 Buni vazifa qilib ber</button>' : ''}${it.failed ? '<button type="button" class="btn small" data-act="retry">🔄 Qayta urinish</button>' : ''}<button type="button" class="ch-tool" data-act="copy" title="Nusxa olish" aria-label="Nusxa olish">📋</button><button type="button" class="ch-tool" data-act="speak" title="Ovozda eshitish" aria-label="Ovozda eshitish">🔊</button></div>`;
    return `<div class="cm-avatar" aria-hidden="true">${esc(who.icon)}</div><div class="cm-content"><div class="cm-header"><b>${esc(who.name)}</b>${who.role ? `<span>${esc(who.role)}</span>` : ''}<span class="cm-time">${hhmm(it.at)}</span></div>${body}</div>`;
  }
  function rowEl(it) {
    const row = document.createElement('div');
    row.className = `chat-message-row ${it.role === 'user' ? 'user' : 'ai'}${it.failed ? ' failed' : ''}`; row.dataset.id = it.id; row.innerHTML = rowHtml(it);
    return row;
  }
  function render() {
    const f = feed(); if (!f) return;
    if (!items.length) { f.innerHTML = emptyHtml(); f.classList.add('is-empty'); return; }
    f.classList.remove('is-empty'); f.replaceChildren(...items.map(rowEl)); toEnd();
  }
  function push(it) {
    const f = feed(); const full = { at: Date.now(), ...it, id: ++seq };
    items.push(full); if (items.length > KEEP) { const old = items.shift(); f?.querySelector(`[data-id="${old.id}"]`)?.remove(); }
    if (f) { if (f.classList.contains('is-empty')) { f.classList.remove('is-empty'); f.replaceChildren(); } f.append(rowEl(full)); toEnd(); }
    save(); return full;
  }
  function redraw(it) {
    const row = feed()?.querySelector(`[data-id="${it.id}"]`); if (!row) return;
    const stick = nearEnd(); row.innerHTML = rowHtml(it); if (stick) toEnd();
  }
  function typing(on) {
    $('#chatTypingRow')?.remove(); if (!on) return;
    const key = $('#taskTargetAgent')?.value; const selected = $('#taskTargetAgent')?.selectedOptions?.[0];
    const a = agent(key) || (key && key !== 'all' && selected ? { name: selected.textContent || key, role: '', icon: '🤖' } : manager());
    const row = document.createElement('div'); row.className = 'chat-message-row ai'; row.id = 'chatTypingRow';
    row.innerHTML = `<div class="cm-avatar" aria-hidden="true">${esc(a.icon || '👔')}</div><div class="cm-content"><div class="cm-body"><span class="ch-dots" role="status" aria-label="Javob tayyorlanmoqda"><i></i><i></i><i></i></span></div></div>`;
    feed()?.append(row); toEnd();
  }

  // ------------------------------------------------------------ Yuborish: bitta so'rov
  async function send(opts = {}) {
    if (busy) return;
    const input = $('#taskInput'); const text = String(opts.text ?? input?.value ?? '').trim();
    const attached = opts.text !== undefined ? (opts.files || []) : files.map((f) => f.path);
    if (!text) { showToast(attached.length ? 'Fayl bilan nima qilish kerakligini ham yozing' : 'Avval matn yozing', 'warn'); input?.focus(); return; }
    const want = opts.intent || intent;
    if (!opts.silent) push({ role: 'user', text, files: attached.map(base) });
    if (opts.text === undefined) { input.value = ''; grow(); files = []; drawFiles(); }
    busy = true; sync(); typing(true);
    const history = state.chatHistory.slice(-12);
    const r = await apiCall('/api/chat-message', 'POST', {
      message: text, target: $('#taskTargetAgent')?.value || 'all', history, intent: want,
      mode: $('#taskModeSelect')?.value || undefined, style: $('#taskStyleSelect')?.value || undefined, attachments: attached.length ? attached : undefined,
    });
    busy = false; sync(); typing(false);
    if (!r || !r.ok) {
      push({ role: 'ai', agentName: 'Tizim', icon: '⚠️', text: `Yuborilmadi. ${r?.error || 'Bot javob bermadi'}`, failed: true, retry: { text, files: attached, intent: want } });
      return;
    }
    state.chatHistory.push({ role: 'user', text });
    if (r.kind === 'task' && r.job) {
      const j = typeof r.job === 'object' ? r.job : { id: r.job };
      push({ role: 'job', jobId: j.id, text, status: j.status === 'running' ? 'running' : 'queued', startedAt: j.startedAt || null, plan: planText(j.plan) });
      state.chatHistory.push({ role: 'model', text: r.reply });
      poll(); return;
    }
    push({ role: 'ai', agentName: r.agentName, agentRole: r.role, icon: r.icon, text: r.reply, suggest: r.suggestTask ? text : '' });
    state.chatHistory.push({ role: 'model', text: r.reply });
    if ($('#setVoiceReply')?.value === 'on') speakWithTTS(String(r.reply).slice(0, 300));
  }
  function planText(p) {
    if (!p) return '';
    const size = { savol: 'savol', kichik: 'kichik ish', orta: 'o\'rta ish', katta: 'katta ish' }[p.size] || '';
    const team = Array.isArray(p.team) && p.team.length ? p.team.map((k) => agent(k)?.name || k).slice(0, 4).join(', ') + (p.team.length > 4 ? '…' : '') : '';
    return [size, team].filter(Boolean).join(' · ');
  }
  function sync() {
    const b = $('#btnSubmitTask'); if (b) { b.disabled = busy; b.setAttribute('aria-busy', String(busy)); }
  }

  // ------------------------------------------------------------ Ishlar: jonli holat va natija
  const open = () => items.filter((i) => i.role === 'job' && !i.result);
  async function poll() {
    if (polling) return; const list = open(); if (!list.length) return;
    polling = true;
    try {
      for (const it of list.slice(-6)) {
        const live = last?.current && last.current.id === it.jobId; if (live) continue;
        const r = await apiCall('/api/job-result', 'POST', { id: it.jobId });
        if (!r || r.ok === false) continue;
        if (r.done) finish(it, r);
        else if (!r.found && Date.now() - it.at > 60000) finish(it, { status: 'cancelled', text: 'Bu ish haqida ma\'lumot topilmadi: dastur qayta yoqilgan bo\'lishi mumkin.', files: [] });
      }
    } finally { polling = false; }
  }
  function finish(it, r) {
    it.result = { status: r.status, text: r.text || '', files: r.files || [], durationMs: r.durationMs || 0, tokens: r.tokens || null, costUsd: r.costUsd ?? null, denied: r.denied || 0, project: r.project || '' };
    delete it.steps; redraw(it); save();
    if (r.text) state.chatHistory.push({ role: 'model', text: `Ish natijasi: ${clip(r.text, 1200)}` });
    if ($('#view-chat')?.classList.contains('active')) return;
    showToast(`${(STATUS[r.status] || STATUS.done)[0]} ${clip(it.text, 60)}`, r.status === 'done' ? 'success' : 'warn');
  }

  function update(s) {
    last = s; const cur = s.current || null; const q = Array.isArray(s.queue) ? s.queue : [];
    for (const it of open()) {
      if (cur && cur.id === it.jobId) {
        const sig = JSON.stringify([cur.startedAt, cur.plan?.size, (cur.steps || []).map((x) => [x.agent, x.status, x.endedAt, x.progress, x.desc])]);
        if (it.status !== 'running' || it.sig !== sig) { it.status = 'running'; it.sig = sig; it.steps = cur.steps || []; it.startedAt = cur.startedAt || Date.now(); it.plan = planText(cur.plan) || it.plan; redraw(it); }
      } else if (q.some((x) => x.id === it.jobId)) {
        const n = q.findIndex((x) => x.id === it.jobId) + 1; const plan = `${n}-o'rinda`;
        if (it.status !== 'queued' || it.plan !== plan) { it.status = 'queued'; it.plan = plan; redraw(it); }
      }
    }
    if (open().some((it) => !(cur && cur.id === it.jobId) && !q.some((x) => x.id === it.jobId))) poll();
    side(s); tickClock();
  }

  // ------------------------------------------------------------ Yon ustun: joriy ish, navbat, oxirgi ishlar
  function side(s) {
    const cur = s.current; const card = $('#activePipelineCard'); const badge = $('#navJobsBadge'); const q = s.queue || [];
    const total = (cur ? 1 : 0) + q.length;
    if (badge) { badge.style.display = total ? 'inline-block' : 'none'; badge.textContent = String(total || ''); }
    if (card) {
      card.hidden = !cur;
      if (cur) {
        const sig = JSON.stringify([agentsOf().length, cur.id, cur.text, cur.line, (cur.steps || []).map((x) => [x.agent, x.status, x.endedAt, x.progress])]);
        if (side.cur !== sig) {
          side.cur = sig; $('#pipelineTaskTitle').textContent = clip(cur.text || 'Vazifa', 120); $('#pipelineSteps').innerHTML = stepsHtml(cur.steps);
          const o = $('#pipelineOutput'); o.textContent = cur.line || ''; o.hidden = !cur.line;
        }
      }
    }
    const idle = $('#chatIdle'); if (idle) idle.hidden = !!total;
    const qs = q.map((x) => `${x.id}:${x.text}`).join('|');
    if (side.q !== qs) {
      side.q = qs; const box = $('#chatQueue'); if (box) { box.hidden = !q.length; box.querySelector('.ch-q-list').innerHTML = q.map((x, i) => `<div class="ch-q"><span>${i + 1}</span><b title="${esc(x.text)}">${esc(clip(x.text, 80))}</b></div>`).join(''); }
    }
    const h = Array.isArray(s.history) ? s.history.slice(0, 12) : []; const hs = h.map((x) => `${x.id}:${x.status}:${x.costUsd}`).join('|');
    if (side.h !== hs) {
      side.h = hs; const list = $('#jobsHistoryList');
      if (list) list.innerHTML = h.length ? h.map((x) => `<button type="button" class="ch-hist" data-result="${esc(x.id)}" title="Natijani suhbatda ochish"><span>${(STATUS[x.status] || STATUS.error)[0]}</span><span class="ch-hist-t"><b>${esc(clip(x.text, 90))}</b><small>${[x.project, x.durationMs ? dur(x.durationMs) : '', x.endedAt ? ago(x.endedAt) : ''].filter(Boolean).map(esc).join(' · ')}</small></span></button>`).join('') : '<p class="ch-dim">Bajarilgan ishlar shu yerda ko\'rinadi.</p>';
    }
  }
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'hozir' : m < 60 ? `${m} daqiqa oldin` : m < 1440 ? `${Math.round(m / 60)} soat oldin` : `${Math.round(m / 1440)} kun oldin`; };

  function tickClock() {
    const on = !!last?.current && $('#view-chat')?.classList.contains('active');
    if (on && !clock) clock = setInterval(tickClock, 1000);
    if (!on && clock) { clearInterval(clock); clock = 0; }
    if (!last?.current?.startedAt) return;
    const t = mmss(Date.now() - last.current.startedAt); const c = $('#pipelineClock'); if (c) c.textContent = t;
    feed()?.querySelectorAll('.ch-job-clock[data-start]').forEach((el) => { const st = Number(el.dataset.start); if (st) el.textContent = mmss(Date.now() - st); });
  }

  async function showResult(id) {
    const have = items.find((i) => i.role === 'job' && String(i.jobId) === String(id));
    if (have) { feed()?.querySelector(`[data-id="${have.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (have.result?.text || have.result?.files?.length) return; }
    const h = (last?.history || []).find((x) => String(x.id) === String(id)); const r = await apiCall('/api/job-result', 'POST', { id: Number(id) || id });
    if (!r?.ok && !r?.found) { showToast('Bu ishning natijasi saqlanmagan', 'warn'); return; }
    if (have) { finish(have, r); return; }
    const it = push({ role: 'job', jobId: id, text: h?.text || `Ish №${id}` }); finish(it, r); toEnd();
  }

  // ------------------------------------------------------------ Fayllar
  function drawFiles() {
    const box = $('#attachedFileName'); if (!box) return; box.hidden = !files.length;
    box.innerHTML = files.map((f, i) => `<span class="ch-file">${fileIcon(f.path)} ${esc(clip(base(f.path), 32))}<button type="button" data-unfile="${i}" aria-label="Olib tashlash">✕</button></span>`).join('');
  }
  function addFiles(paths) {
    for (const p of paths.filter(Boolean)) { if (files.some((f) => f.path === p)) continue; if (files.length >= MAX_FILES) { showToast(`Bir vaqtda ${MAX_FILES} tagacha fayl biriktiriladi`, 'warn'); break; } files.push({ path: p }); }
    drawFiles(); $('#taskInput')?.focus();
  }
  async function dropped(list) {
    const paths = [];
    for (const f of [...list].slice(0, MAX_FILES)) {
      let p = ''; try { p = desktopAPI.pathForFile?.(f) || ''; } catch { p = ''; }
      if (typeof p !== 'string') p = '';
      if (!p && /^image\//.test(f.type) && f.size < 20 * 1024 * 1024) { // buferdagi skrinshotning yo'li bo'lmaydi: vaqtinchalik faylga saqlanadi
        const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(''); r.readAsDataURL(f); });
        const s = url ? await desktopAPI.savePastedImage?.(url) : null; if (s?.ok) p = s.path; else showToast(s?.error || 'Rasm saqlanmadi', 'error');
      }
      if (p) paths.push(p);
    }
    if (paths.length) addFiles(paths);
  }

  // ------------------------------------------------------------ Ovoz: shu yerning o'zida matnga aylanadi
  async function voice() {
    const b = $('#btnQuickRecord');
    if (rec) { rec.stop(); return; }
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { showToast(`Mikrofon ochilmadi: ${e.message}`, 'error'); return; }
    const chunks = []; const r = new MediaRecorder(stream); rec = r; const t0 = Date.now();
    b.classList.add('recording'); b.querySelector('b').textContent = '00:00';
    const timer = setInterval(() => { b.querySelector('b').textContent = mmss(Date.now() - t0); if (Date.now() - t0 > 5 * 60000) r.stop(); }, 500);
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      clearInterval(timer); rec = null; stream.getTracks().forEach((t) => t.stop()); b.classList.remove('recording'); b.querySelector('b').textContent = 'Tahlil…'; b.disabled = true;
      const url = await new Promise((ok) => { const fr = new FileReader(); fr.onloadend = () => ok(fr.result); fr.readAsDataURL(new Blob(chunks, { type: 'audio/webm' })); });
      const res = Date.now() - t0 < 600 ? { ok: false, error: 'Yozuv juda qisqa' } : await apiCall('/api/stt', 'POST', { audioBase64: String(url).split(',')[1], mime: 'audio/webm' });
      b.disabled = false; b.querySelector('b').textContent = 'Ovoz';
      if (!res?.ok || !res.text) { showToast(res?.error || 'Ovoz tanilmadi, qayta gapiring', 'error'); return; }
      const i = $('#taskInput'); i.value = [i.value.trim(), res.text.trim()].filter(Boolean).join(' '); grow(); i.focus();
    };
    r.start();
  }

  // ------------------------------------------------------------ Kiritish maydoni
  function grow() { const i = $('#taskInput'); if (!i) return; i.style.height = 'auto'; i.style.height = `${Math.min(190, Math.max(46, i.scrollHeight))}px`; }
  function setIntent(v) {
    intent = INTENTS[v] ? v : 'auto';
    document.querySelectorAll('#chatIntent [data-intent]').forEach((b) => { const on = b.dataset.intent === intent; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    const i = $('#taskInput'); if (i) i.placeholder = INTENTS[intent];
    const opts = $('#taskOptions'); if (opts) opts.dataset.intent = intent;
    try { localStorage.setItem('mk.chat.intent', intent); } catch { /* ixtiyoriy */ }
  }
  function fillAgents() {
    const sel = $('#taskTargetAgent'); const list = agentsOf(); const sig = list.map((a) => `${a.key}:${a.name}:${a.role}:${a.department || ''}`).join('|');
    if (!sel || !list.length || fillAgents.sig === sig) return; fillAgents.sig = sig; const cur = sel.value;
    // AI bo'lim optgroup'larini dinamik agent ro'yxati bilan almashtirmaslik kerak.
    const keep = [...(sel.children || sel.options)].filter((el) => el.tagName === 'OPTGROUP' || el.parentElement?.tagName === 'OPTGROUP' || el.value === 'all' || (el.value === 'gemini' && !list.some((a) => a.key === 'gemini')));
    sel.replaceChildren(...keep, ...list.map((a) => { const o = document.createElement('option'); o.value = a.key; o.textContent = `${a.icon || '🤖'} ${a.name} · ${a.role || ''}`.replace(/ · $/, ''); return o; }));
    if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
  }
  function clear() {
    items = []; state.chatHistory = []; save(); render(); showToast('Suhbat tozalandi', 'info');
  }

  function init() {
    if (!feed()) return;
    load(); render(); drawFiles();
    try { setIntent(localStorage.getItem('mk.chat.intent') || 'auto'); } catch { setIntent('auto'); }
    const input = $('#taskInput');
    input?.addEventListener('input', grow);
    input?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    input?.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); dropped(f); } });
    $('#btnSubmitTask')?.addEventListener('click', () => send());
    $('#chatIntent')?.addEventListener('click', (e) => { const b = e.target.closest('[data-intent]'); if (b) { setIntent(b.dataset.intent); input?.focus(); } });
    $('#btnQuickRecord')?.addEventListener('click', voice);
    $('#btnAttachFile')?.addEventListener('click', async () => { const p = await desktopAPI.chooseFile({ title: 'Fayl yoki rasm tanlang', multi: true }); if (p) addFiles(Array.isArray(p) ? p : [p]); });
    $('#attachedFileName')?.addEventListener('click', (e) => { const b = e.target.closest('[data-unfile]'); if (b) { files.splice(Number(b.dataset.unfile), 1); drawFiles(); } });
    $('#btnClearChatHistory')?.addEventListener('click', clear);
    $('#btnCancelCurrent')?.addEventListener('click', async () => { const r = await apiCall('/api/cancel', 'POST', {}); showToast(r.ok ? 'Joriy vazifa to\'xtatildi' : (r.error || 'Hozir ishlayotgan vazifa yo\'q'), r.ok ? 'info' : 'warn'); });
    $('#btnNewSession')?.addEventListener('click', async () => { const r = await apiCall('/api/new-session', 'POST', {}); if (r.ok) { state.chatHistory = []; showToast('Yangi mavzu: agent oldingi gaplarni hisobga olmaydi', 'success'); } else showToast(r.error || 'Bajarilmadi', 'error'); });
    $('#btnClearQueue')?.addEventListener('click', async () => { const r = await apiCall('/api/clear-queue', 'POST', {}); showToast(r.ok ? 'Navbat bo\'shatildi' : (r.error || 'Bajarilmadi'), r.ok ? 'info' : 'error'); });
    $('#jobsHistoryList')?.addEventListener('click', (e) => { const b = e.target.closest('[data-result]'); if (b) showResult(b.dataset.result); });

    feed().addEventListener('click', async (e) => {
      const idea = e.target.closest('[data-prompt]'); if (idea) { input.value = idea.dataset.prompt; grow(); input.focus(); return; }
      const link = e.target.closest('[data-url]'); if (link) { e.preventDefault(); desktopAPI.openExternal(link.dataset.url); return; }
      const cp = e.target.closest('[data-copy]'); if (cp) { copy(cp.closest('.cm-code').querySelector('pre').innerText); return; }
      const file = e.target.closest('[data-open]'); if (file) { const p = file.dataset.open; const r = await desktopAPI.openPath(/^([a-z]:|\/)/i.test(p) || p.startsWith('projects/') ? p : `projects/${p}`); if (r && !r.ok) showToast(r.error || 'Fayl ochilmadi', 'error'); return; }
      const b = e.target.closest('[data-act]'); if (!b) return; const it = items.find((x) => x.id === Number(b.closest('[data-id]')?.dataset.id)); if (!it) return;
      if (b.dataset.act === 'copy') copy(it.text);
      else if (b.dataset.act === 'speak') speakWithTTS(String(it.text).replace(/[*_`#>|]/g, '').slice(0, 900));
      else if (b.dataset.act === 'promote') { const t = it.suggest; it.suggest = ''; redraw(it); save(); send({ text: t, intent: 'task', silent: true }); }
      else if (b.dataset.act === 'retry' && it.retry) { const r = it.retry; items = items.filter((x) => x !== it); b.closest('[data-id]').remove(); save(); send({ ...r, silent: true }); }
      else if (b.dataset.act === 'stop') {
        const now = last?.current && last.current.id === it.jobId; const r = now ? await apiCall('/api/cancel', 'POST', {}) : { ok: false, error: 'Bu ish hali boshlanmagan. Navbatni o\'ng tomondan bo\'shating.' };
        showToast(r.ok ? 'Vazifa to\'xtatilmoqda' : (r.error || 'To\'xtatib bo\'lmadi'), r.ok ? 'info' : 'warn');
      }
    });
    const drop = $('#chatMain');
    drop?.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); drop.classList.add('dropping'); } });
    drop?.addEventListener('dragleave', (e) => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('dropping'); });
    drop?.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('dropping'); if (e.dataTransfer?.files?.length) dropped(e.dataTransfer.files); });
    poll();
  }
  const copy = (t) => navigator.clipboard.writeText(t).then(() => showToast('Nusxalandi', 'success')).catch(() => showToast('Nusxa olib bo\'lmadi', 'error'));

  return { init, update, send, setIntent, fillAgents, onShow: () => { tickClock(); toEnd(); grow(); } };
})();

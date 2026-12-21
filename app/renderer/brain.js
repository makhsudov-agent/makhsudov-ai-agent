'use strict';
/* global desktopAPI, apiCall, showToast, switchView */
/**
 * 🧠 Ikkinchi miya: ChatGPT, Claude va Gemini biladigan narsalar Obsidian vaultiga va agent xotirasiga ko'chadi.
 * Hamma raqam botdan (GET /api/brain) keladi, bu yerda hech narsa taxmin qilinmaydi.
 */
const BrainView = (function () {
  const $id = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('uz-UZ').replace(/,/g, ' ');

  const SERVICES = [
    { id: 'chatgpt', name: 'ChatGPT', icon: '💬', tint: '#10a37f', how: ['Sahifani oching va kiring', '«Export data» → «Confirm export»', 'Pochtaga kelgan ZIP faylni yuklab oling'], wait: 'Fayl odatda 5-60 daqiqada keladi.' },
    { id: 'claude', name: 'Claude', icon: '✳️', tint: '#d97757', how: ['Sahifani oching va kiring', '«Export data» tugmasini bosing', 'Pochtaga kelgan ZIP faylni yuklab oling'], wait: 'Fayl odatda bir necha daqiqada keladi.' },
    { id: 'gemini', name: 'Google Gemini', icon: '✨', tint: '#4f8cff', how: ['Google Takeout sahifasini oching', 'Faqat «My Activity» → «Gemini Apps» ni belgilang', 'Tayyor arxivni yuklab oling'], wait: 'Kichik arxiv 5-30 daqiqada tayyor bo\'ladi.' },
  ];

  let data = null; let timer = 0; let active = false; let busy = false; let tab = 'fact'; let vaults = null; let query = ''; let hits = null;

  const isService = (s) => SERVICES.some((x) => x.id === s.kind);
  const srcIcon = (s) => (s.kind === 'claude-code' ? '💻' : /xotira/i.test(s.label || '') ? '🧠' : /qoida|CLAUDE|AGENTS|GEMINI/.test(`${s.label} ${s.name}`) ? '📌' : '📝');
  const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : n ? `${n} B` : '');
  const ago = (t) => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 90 ? 'hozirgina' : s < 5400 ? `${Math.round(s / 60)} daq oldin` : s < 129600 ? `${Math.round(s / 3600)} soat oldin` : `${Math.round(s / 86400)} kun oldin`; };

  async function load({ force = false } = {}) {
    const r = await apiCall(`/api/brain${force ? '?scan=1' : ''}`);
    if (r && r.ok) data = r;
    else if (!data) data = { offline: true, error: r?.error || '' };
    if (data.vault && !data.vault.ok && !vaults) findVaults();
    render(); plan();
    return data;
  }
  function plan() {
    clearTimeout(timer);
    if (!active) return;
    timer = setTimeout(() => load(), data?.run?.active ? 900 : data?.offline ? 4000 : 20000);
  }
  async function findVaults() {
    vaults = [];
    const r = await desktopAPI.vaultFind?.().catch(() => null);
    vaults = r?.ok ? r.vaults : [];
    render();
  }

  async function act(body, okText) {
    if (busy) return null;
    busy = true;
    const r = await apiCall('/api/brain', 'POST', body);
    busy = false;
    if (!r || r.ok === false) showToast(r?.needVault ? 'Avval Obsidian papkasini tanlang.' : (r?.error || 'Amal bajarilmadi'), 'error');
    else if (okText) showToast(okText, 'success');
    await load();
    return r;
  }

  // ---------- chizish ----------
  function vaultHtml() {
    const list = (vaults || []).slice(0, 4);
    return `<div class="br-connect">
      <span class="mac-tile" data-tint="purple">🗂️</span>
      <div class="br-connect-body"><h3>Obsidian papkasini ulang</h3>
        <p>Agent bilimni shu papkada saqlaydi. Sizning yozuvlaringizga tegmaydi, faqat ichidagi <b>Kibriddin</b> papkasiga yozadi.</p>
        <div class="br-vaults">${vaults === null || (busy && !list.length) ? '<span class="cc-muted">Kompyuterdan qidirilmoqda...</span>' : list.map((v, i) => `<button class="br-vault" type="button" data-vault="${esc(v.path)}"><b>${esc(v.name)}</b><small>${num(v.notes)} ta yozuv · ${esc(v.path)}</small>${i === 0 ? '<i>Tavsiya</i>' : ''}</button>`).join('') || '<span class="cc-muted">Tayyor vault topilmadi.</span>'}</div>
        <div class="br-row"><button class="cc-btn primary" type="button" data-act="vault-create">Yangi vault yaratish</button><button class="cc-btn" type="button" data-act="vault-pick">Boshqa papkani tanlash</button></div>
      </div></div>`;
  }

  function progressHtml(run) {
    const pct = run.total ? Math.min(100, Math.round((run.done / run.total) * 100)) : 0;
    return `<div class="br-progress" role="status"><div class="br-progress-top"><b>${esc(run.step || 'Ishlanmoqda')}</b><span>${run.total ? `${num(run.done)} / ${num(run.total)}` : run.done ? num(run.done) : ''}</span><button class="cc-btn small" type="button" data-act="stop">To'xtatish</button></div>
      <div class="br-bar${run.total ? '' : ' wait'}"><i style="transform:scaleX(${run.total ? pct / 100 : 0.3})"></i></div></div>`;
  }

  function serviceHtml(s) {
    const n = data.chats?.[s.id] || 0;
    const files = (data.sources || []).filter((x) => x.kind === s.id);
    const fresh = files.filter((x) => x.fresh);
    const st = fresh.length ? ['ready', 'Fayl topildi'] : n || files.length ? ['ok', n ? `${num(n)} ta suhbat` : 'Kiritilgan'] : ['off', 'Ulanmagan'];
    return `<article class="br-card" data-s="${st[0]}">
      <header><span class="mac-tile" style="--tile:${s.tint}">${s.icon}</span><div><h4>${s.name}</h4><span class="br-state">${st[1]}</span></div></header>
      ${fresh.length ? `<p class="br-file">${fresh.map((f) => `${esc(f.name)}${f.size ? ` · ${size(f.size)}` : ''}`).join('<br>')}</p>` : `<ol>${s.how.map((h) => `<li>${h}</li>`).join('')}</ol><p class="cc-muted">${s.wait} Fayl «Yuklanmalar»ga tushsa, agent uni o'zi topadi.</p>`}
      <footer>${fresh.length ? `<button class="cc-btn primary" type="button" data-import="${esc(fresh.map((f) => f.id).join('|'))}">Hammasini o'qish</button>` : `<button class="cc-btn ${n ? '' : 'primary'}" type="button" data-page="${s.id}">${n ? 'Yangi eksport olish' : 'Sahifani ochish'}</button>`}<button class="cc-btn ghost" type="button" data-act="file">Fayl tanlash</button></footer>
    </article>`;
  }

  function localHtml() {
    const rows = (data.sources || []).filter((x) => !isService(x));
    if (!rows.length) return '<p class="cc-muted br-pad">Bu kompyuterda boshqa manba topilmadi.</p>';
    return `<div class="cc-list">${rows.map((x) => `<div class="cc-row"><span class="br-src"><span class="br-emoji">${srcIcon(x)}</span><span class="cc-row-label"><b>${esc(x.label)}</b><small>${esc(x.name)}${x.size ? ` · ${size(x.size)}` : ''}${x.mtime ? ` · ${ago(x.mtime)}` : ''}</small></span></span>${x.fresh ? `<button class="cc-btn small" type="button" data-import="${esc(x.id)}">O'qish</button>` : '<span class="br-done">✅ Kiritilgan</span>'}</div>`).join('')}</div>`;
  }

  function memoryHtml() {
    const list = (data.recent || []).filter((f) => (f.kind === 'rule') === (tab === 'rule'));
    return `<div class="br-mem-head"><div class="cc-seg" role="radiogroup" aria-label="Xotira turi"><button type="button" role="radio" data-tab="fact" aria-checked="${tab === 'fact'}">Faktlar</button><button type="button" role="radio" data-tab="rule" aria-checked="${tab === 'rule'}">Qoidalar</button></div>
      <form id="brAdd"><input class="cc-input wide" id="brAddText" maxlength="400" autocomplete="off" placeholder="${tab === 'rule' ? 'Masalan: hisobotni har doim qisqa yoz' : 'Masalan: ish vaqtim 9:00 dan 18:00 gacha'}" aria-label="Xotiraga yozish"><button class="cc-btn primary" type="submit">Yozish</button></form></div>
      ${list.length ? `<div class="cc-list br-facts">${list.map((f) => `<div class="cc-row" data-fact="${esc(f.id)}"><span class="cc-row-label"><b>${esc(f.text)}</b><small>${f.source === 'owner' ? 'Siz yozgansiz' : esc(f.source || '')}${f.updated ? ` · ${ago(f.updated)}` : ''}</small></span><button class="cc-btn small ghost" type="button" data-del="${esc(f.id)}" aria-label="O'chirish">O'chirish</button></div>`).join('')}</div>` : `<p class="cc-muted br-pad">${tab === 'rule' ? 'Hali qoida yo\'q. Agent bularga har doim amal qiladi.' : 'Hali fakt yo\'q. Manbani o\'qing yoki o\'zingiz yozing.'}</p>`}`;
  }

  function hitsHtml() {
    if (!hits) return '';
    const facts = (hits.facts || []).map((f) => `<li><span class="br-emoji">📌</span><div><b>${esc(f.text)}</b><small>Xotira</small></div></li>`);
    const notes = (hits.hits || []).map((h) => `<li data-open="${esc(h.rel)}" tabindex="0"><span class="br-emoji">📄</span><div><b>${esc(h.title || h.rel)}</b><small>${esc(h.snippet || '')}</small></div></li>`);
    return facts.length + notes.length ? `<ul class="br-hits">${facts.join('')}${notes.join('')}</ul>` : `<p class="cc-muted br-pad">«${esc(query)}» bo'yicha hech narsa topilmadi.</p>`;
  }

  function render() {
    const root = $id('brainRoot'); if (!root || !data) return;
    const typing = document.activeElement; const keep = typing && root.contains(typing) && typing.tagName === 'INPUT' ? { id: typing.id, v: typing.value, a: typing.selectionStart, b: typing.selectionEnd } : null;
    if (data.offline) { root.innerHTML = `<div class="br-connect"><span class="mac-tile">🔌</span><div class="br-connect-body"><h3>Bot hali ulanmagan</h3><p>Bot ishga tushishi bilan bu bo'lim o'zi ochiladi.</p><div class="br-row"><button class="cc-btn primary" type="button" data-act="bot-start">Botni yoqish</button></div></div></div>`; return; }
    const v = data.vault; const total = Object.values(data.chats || {}).reduce((a, b) => a + b, 0);
    const fresh = (data.sources || []).filter((x) => x.fresh);
    const stat = (icon, n, label) => `<div class="br-stat"><span class="br-emoji">${icon}</span><b>${num(n)}</b><span>${label}</span></div>`;
    root.innerHTML = `
      ${v.ok ? '' : vaultHtml()}
      ${data.run.active ? progressHtml(data.run) : data.run.error ? `<p class="br-error">⚠️ ${esc(data.run.error)}</p>` : ''}
      <section class="br-stats">${stat('📚', v.notes, 'yozuv')}${stat('💬', total, 'suhbat')}${stat('📌', data.facts, 'fakt va qoida')}${stat('🏷️', (data.topics || []).length, 'mavzu')}</section>
      ${v.ok ? `<form class="br-search" id="brSearch"><span aria-hidden="true">🔎</span><input id="brQuery" type="search" autocomplete="off" placeholder="Agent nimani biladi? Masalan: loyiha narxi, uchrashuv, brend rangi" aria-label="Xotiradan qidirish" value="${esc(query)}"><button class="cc-btn" type="submit">Qidirish</button></form>${hitsHtml()}` : ''}
      <div class="br-sec-head"><h3>Manbalar</h3>${fresh.length && v.ok ? `<button class="cc-btn primary" type="button" data-import="*" ${data.run.active ? 'disabled' : ''}>Yangi ${fresh.length} ta manbani o'qish</button>` : ''}</div>
      <div class="br-grid">${SERVICES.map(serviceHtml).join('')}</div>
      <div class="br-sec-head"><h3>Shu kompyuterda</h3><button class="cc-btn ghost" type="button" data-act="scan">Qayta qidirish</button></div>
      ${localHtml()}
      ${data.toDistill ? `<div class="br-distill"><span class="mac-tile" data-tint="purple">✨</span><div><b>AI xulosa chiqarsin</b><small>${num(data.toDistill)} ta suhbatdan siz haqingizdagi muhim faktlar ajratiladi. Suhbat parchalari siz ulagan AI xizmatiga yuboriladi.</small></div><button class="cc-btn primary" type="button" data-act="distill" ${data.run.active ? 'disabled' : ''}>Boshlash</button></div>` : ''}
      ${(data.topics || []).length ? `<div class="br-sec-head"><h3>Mavzular</h3></div><div class="br-topics">${data.topics.slice(0, 24).map((t) => `<button type="button" class="br-topic" data-topic="${esc(t.name)}">${esc(t.name)} <b>${num(t.n)}</b></button>`).join('')}</div>` : ''}
      <div class="br-sec-head"><h3>Agent xotirasi</h3></div>${memoryHtml()}`;
    if (keep) { const el = $id(keep.id); if (el) { el.value = keep.v; el.focus(); try { el.setSelectionRange(keep.a, keep.b); } catch { /* qidiruv maydoni */ } } }
    const open = $id('brOpen'); if (open) open.hidden = !v.ok;
    const sub = $id('brSub'); if (sub) sub.textContent = v.ok ? `«${v.name}» vaultiga ulangan` : 'ChatGPT, Claude va Gemini biladigan hamma narsa bitta joyda';
  }

  // ---------- amallar ----------
  async function useVault(p) {
    showToast('Papka ulanmoqda, bot qayta yoqiladi...', 'info');
    const r = await desktopAPI.vaultUse(p);
    if (!r?.ok) return showToast(r?.error || 'Papka ulanmadi', 'error');
    data = { offline: true }; render(); clearTimeout(timer); timer = setTimeout(() => load({ force: true }), 3500);
  }
  async function onClick(e) {
    const b = e.target.closest('button,[data-open]'); if (!b) return;
    const d = b.dataset;
    if (d.vault) return useVault(d.vault);
    if (d.page) { const url = data.pages?.[d.page]; if (url) desktopAPI.openExternal(url); return; }
    if (d.import) return act({ action: 'import', ids: d.import === '*' ? null : d.import.split('|') }, 'O\'qish boshlandi');
    if (d.tab) { tab = d.tab; return render(); }
    if (d.topic) { query = d.topic; return search(); }
    if (d.open) return desktopAPI.vaultOpen(d.open);
    if (d.del) return act({ action: 'remove', id: d.del }, 'Xotiradan o\'chirildi');
    switch (d.act) {
      case 'vault-create': { const r = await desktopAPI.vaultCreate(); if (r?.ok) return useVault(r.path); return showToast(r?.error || 'Yaratilmadi', 'error'); }
      case 'vault-pick': { const p = await desktopAPI.chooseFolder('Obsidian vault papkasini tanlang'); if (p) useVault(p); return; }
      case 'file': { const f = await desktopAPI.chooseFile({ title: 'ChatGPT, Claude yoki Google eksport faylini tanlang', filters: [{ name: 'Eksport', extensions: ['zip', 'json', 'html', 'md'] }] }); if (f) act({ action: 'import', file: f }, 'O\'qish boshlandi'); return; }
      case 'scan': await load({ force: true }); return showToast('Qidiruv tugadi', 'success');
      case 'stop': return act({ action: 'stop' });
      case 'distill': return act({ action: 'distill' }, 'AI xulosasi boshlandi');
      case 'bot-start': await desktopAPI.startServer(); return showToast('Bot yoqilmoqda...', 'info');
      default:
    }
  }
  async function search() {
    if (!query.trim()) { hits = null; return render(); }
    const r = await apiCall('/api/brain', 'POST', { action: 'search', query });
    hits = r?.ok ? r : { hits: [], facts: [] }; render();
  }
  async function onSubmit(e) {
    e.preventDefault();
    if (e.target.id === 'brSearch') { query = $id('brQuery').value; return search(); }
    if (e.target.id === 'brAdd') { const el = $id('brAddText'); const text = el.value.trim(); if (text.length < 4) return; el.value = ''; await act({ action: 'add', text, kind: tab }, 'Xotiraga yozildi'); }
  }

  function init() {
    const root = $id('brainRoot'); if (!root) return;
    root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit);
    root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset?.open) desktopAPI.vaultOpen(e.target.dataset.open); });
    $id('brOpen')?.addEventListener('click', () => desktopAPI.vaultOpen('Kibriddin/Miya/Miya.md'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  return { activate() { active = true; load({ force: !data }); }, deactivate() { active = false; clearTimeout(timer); }, _render: (d) => { data = d; render(); } };
})();

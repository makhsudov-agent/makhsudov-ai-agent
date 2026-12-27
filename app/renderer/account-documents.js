/* Telegram dokumentlari: faqat trusted main process'dan o'qilgan, allowlist'dagi formatlar.
   HTML/SVG/Office binary kontenti renderer'ga injected qilinmaydi. */
window.AccountDocuments = (() => {
  const K = window.AccountKit;
  const { esc, ico } = K;
  const chat = () => window.AccountChat;
  const media = () => window.AccountMedia;
  const state = { open: false, turn: 0, source: null, box: null };

  const kindOf = (m) => {
    const kind = String(m?.media_kind || m?.kind || '').toLowerCase();
    const mime = String(m?.mime || '').toLowerCase().split(';')[0].trim();
    const name = String(m?.file_name || '');
    const ext = (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] || '').toLowerCase();
    if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
    if (['text/markdown', 'text/x-markdown'].includes(mime) || ['md', 'markdown'].includes(ext)) return 'markdown';
    if (['text/plain', 'application/json', 'text/csv'].includes(mime) || ['txt', 'json', 'csv', 'log'].includes(ext)) return 'text';
    if (['application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'].includes(mime)
      || ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp'].includes(ext)) return 'office';
    return kind === 'fayl' ? 'other' : '';
  };
  const canPreview = (m) => !!m && !chat()?.bridge?.isProtected?.(m) && ['pdf', 'markdown', 'text', 'office'].includes(kindOf(m));
  const titleOf = (m) => String(m?.file_name || ({ pdf: 'PDF hujjat', markdown: 'Markdown hujjat', text: 'Matn hujjat', office: 'Office hujjat' }[kindOf(m)] || 'Fayl')).slice(0, 180);

  // Markdown'ni HTML deb ishontirmaslik uchun avval barcha raw HTML escape qilinadi.
  // Faqat xavfsiz asosiy formatlash: sarlavha, qalin, kursiv, kod va http(s) havolalar.
  function markdownHtml(text) {
    const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const inline = (value) => escape(value)
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_\n]+)__/g, '<em>$1</em>')
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi, (match, label, url) => {
        try { const parsed = new URL(url); return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${label}</a>` : match; }
        catch { return match; }
      });
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const out = []; let code = false; let list = false;
    const closeList = () => { if (list) { out.push('</ul>'); list = false; } };
    for (const line of lines) {
      if (/^```/.test(line)) { closeList(); out.push(code ? '</code></pre>' : '<pre><code>'); code = !code; continue; }
      if (code) { out.push(escape(line)); continue; }
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      const item = /^\s*[-*]\s+(.+)$/.exec(line);
      if (heading) { closeList(); const n = heading[1].length; out.push(`<h${n}>${inline(heading[2])}</h${n}>`); }
      else if (item) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(item[1])}</li>`); }
      else { closeList(); out.push(line ? `<p>${inline(line)}</p>` : '<p><br></p>'); }
    }
    closeList(); if (code) out.push('</code></pre>');
    return out.join('');
  }

  function close() {
    if (!state.open) return;
    state.open = false; state.turn += 1;
    state.source?.drop('documents'); state.source = null;
    state.box?.close(); state.box = null;
  }

  function fail(box, text, m) {
    if (!box.open) return;
    box.body.innerHTML = `<div class="ak-state account-document-state">${ico('alert')}<p>${esc(text)}</p><p class="ak-note">Faylni saqlash orqali asl nusxani olib, boshqa dasturda ochishingiz mumkin.</p></div>`;
    box.foot.innerHTML = `<button type="button" class="tg-btn" data-sheet-close>Yopish</button><button type="button" class="tg-btn primary" data-document-save>Saqlash</button>`;
    box.on('click', '[data-document-save]', () => media()?.save(m));
  }

  async function open(m, { peer = chat()?.bridge?.S?.currentPeer } = {}) {
    if (!m || chat()?.bridge?.isProtected?.(m)) return showToast('Maxfiy hujjat ko\'rsatilmaydi.', 'warn');
    const kind = kindOf(m);
    if (!canPreview(m)) return media()?.save(m, peer);
    close();
    const box = K.sheet({
      title: titleOf(m), sub: kind === 'office' ? 'Office matn preview — asl format saqlanadi' : kind === 'pdf' ? 'PDF hujjat' : 'Xavfsiz matn ko\'rinishi', icon: 'file', cls: 'ak-wide account-document-sheet',
      body: K.loading('Hujjat keshga yuklanmoqda...'), foot: '<button type="button" class="tg-btn" data-sheet-close>Yopish</button><button type="button" class="tg-btn primary" data-document-save>Saqlash</button>',
      onClose: () => { if (state.box === box) { state.open = false; state.turn += 1; state.source?.drop('documents'); state.source = null; state.box = null; } },
    });
    state.box = box; state.open = true; const turn = ++state.turn;
    box.on('click', '[data-document-save]', () => media()?.save(m, peer));
    const source = media()?.source(peer, media().midOf(m)); state.source = source;
    try {
      const ready = await source.ready(`documents:${Date.now()}`, () => {
        if (turn === state.turn && box.open && !source.done) box.body.innerHTML = K.loading(`Yuklanmoqda: ${Math.round(source.percent)}%`);
      });
      if (turn !== state.turn || !box.open) return;
      const result = await window.desktopAPI?.accountReadCached?.(ready.state.key);
      if (turn !== state.turn || !box.open) return;
      if (!result?.ok) {
        if (result?.code === 'office_preview_unavailable') {
          box.body.innerHTML = `<div class="ak-state account-document-state">${ico('file')}<p>Office hujjati uchun to'liq preview mavjud emas.</p><p class="ak-note">Faqat matn/ PDF/ Markdown formatlari xavfsiz preview qilinadi. Original Office faylni saqlang.</p></div>`;
        } else fail(box, result?.error || 'Hujjatni o\'qib bo\'lmadi', m);
        return;
      }
      if (result.kind === 'pdf') {
        box.body.innerHTML = `<iframe class="account-document-pdf" title="${esc(result.name)}" src="${esc(result.dataUrl)}"></iframe>`;
      } else if (result.kind === 'markdown') {
        box.body.innerHTML = `<article class="account-document-markdown">${markdownHtml(result.text)}</article>`;
      } else {
        const pre = document.createElement('pre'); pre.className = 'account-document-text'; pre.textContent = result.text; box.body.replaceChildren(pre);
      }
      box.sub(`${result.name} · ${K.size(result.size)}`);
    } catch (error) { if (turn === state.turn && box.open) fail(box, error?.message || 'Yuklab bo\'lmadi', m); }
  }

  return { open, close, kindOf, canPreview, markdownHtml, _helpers: { kindOf, canPreview, markdownHtml } };
})();

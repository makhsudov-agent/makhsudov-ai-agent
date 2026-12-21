'use strict';
/* Yagona ikonka to'plami: qora squircle, oq belgi, moviy va qizil siljish.
   Menyu, sarlavhalar va Virtual Ofisdagi agentlar shu bitta manbadan chiziladi. */
window.StudioIcons = (() => {
  const CYAN = '#25f4ee';
  const RED = '#fe2c55';
  // 24x24 katakdagi chiziqli belgilar
  const GLYPHS = {
    home: 'M4 11 12 4l8 7M6 10v9h4v-5h4v5h4v-9',
    chat: 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8 11h.01M12 11h.01M16 11h.01',
    office: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
    mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
    phone: 'M6.6 3.5 9.5 8 7.6 10a12 12 0 0 0 6.4 6.4l2-1.9 4.5 2.9-.9 2.6c-.3.8-1.1 1.3-2 1.2C9.9 20.400 3.600 14.100 2.800 6.400c-.1-.9.4-1.7 1.2-2z',
    users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.700 6 6M16 4.500a3.500 3.500 0 0 1 0 6.400M18 14.500c1.800.900 3 2.900 3 5.500',
    folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    chart: 'M4 20h16M6 20v-6h3v6M11 20V9h3v11M16 20V4h3v16',
    terminal: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7 9l3 3-3 3M13 15h4',
    settings: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4M4 12h11M19 12h1M17 10v4',
    rocket: 'M5 15c-1.500 1.200-2 5-2 5s3.800-.5 5-2M9 14l-2-2c2-6 7-9 13-9 0 6-3 11-9 13zM15 9h.01',
    crown: 'M4 18h16M4 15 3 6l5 4 4-6 4 6 5-4-1 9z',
    spark: 'M11 3c.800 5 2.500 7 8 8-5.500 1-7.200 3-8 8-.800-5-2.500-7-8-8 5.500-1 7.200-3 8-8zM19 3v4M17 5h4',
    send: 'M21 3 3 11l7 3 3 7zM10 14 21 3',
    shield: 'M12 3l8 3v5c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10V6zM8.500 12l2.500 2.500 4.500-5',
    code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
    trend: 'M4 20h16M6 20v-5M11 20v-8M16 20v-6M4 10l5-4 3 2 7-5M15 3h4v4',
    pen: 'M12 3l6 9-2.500 6h-7L6 12zM12 3v7M12 12.500a1.500 1.500 0 1 0 0-.01M9 21h6',
    doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
    refresh: 'M20 11a8 8 0 0 0-14.500-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 4L20 15M20 20v-5h-5',
    bolt: 'M13 3 5 13h6l-1 8 8-10h-6z',
    theme: 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z',
    search: 'M11 4.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM20 20l-4.200-4.200',
  };

  function glyph(g, name, size, width) {
    const path = new Path2D(GLYPHS[name] || GLYPHS.spark);
    g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = width;
    const k = (size * 0.56) / 24, o = (size - 24 * k) / 2, shift = size * 0.022;
    for (const [color, dx] of [[CYAN, -shift], [RED, shift], ['#ffffff', 0]]) {
      g.save(); g.translate(o + dx, o + dx * 0.7); g.scale(k, k); g.strokeStyle = color; g.stroke(path); g.restore();
    }
  }

  // faqat belgining o'zi: fon va ramkasiz, geometrik rangli shakl (canvas o'lchami size x size)
  const SOLID = new Set(['crown', 'spark', 'send', 'shield', 'pen', 'doc', 'chat', 'trend', 'code']);
  function tile(g, name, size, accent) {
    const path = new Path2D(GLYPHS[name] || GLYPHS.spark);
    const k = (size * 0.78) / 24, o = (size - 24 * k) / 2, shift = size * 0.032;
    const layer = (color, dx, width, blur) => {
      g.save(); g.translate(o + dx, o + dx * 0.7); g.scale(k, k);
      g.shadowColor = color; g.shadowBlur = blur; g.strokeStyle = color; g.lineWidth = width; g.stroke(path); g.restore();
    };
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (SOLID.has(name) && name !== 'trend' && name !== 'code') {
      g.save(); g.translate(o, o); g.scale(k, k);
      const fill = g.createLinearGradient(4, 3, 20, 21);
      fill.addColorStop(0, CYAN); fill.addColorStop(0.5, accent); fill.addColorStop(1, RED);
      g.globalAlpha = 0.5; g.fillStyle = fill; g.fill(path); g.restore();
    }
    layer(accent, 0, 3, size * 0.11);
    layer(CYAN, -shift, 2.4, 0);
    layer(RED, shift, 2.4, 0);
    layer('#ffffff', 0, 2.1, 0);
  }

  // DOM uchun kichik SVG (menyu va sarlavhalar)
  function svg(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const root = document.createElementNS(NS, 'svg');
    root.setAttribute('viewBox', '0 0 24 24'); root.setAttribute('aria-hidden', 'true'); root.classList.add('si');
    for (const [cls, dx] of [['si-c', -0.8], ['si-r', 0.8], ['si-w', 0]]) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', GLYPHS[name] || GLYPHS.spark); p.setAttribute('class', cls);
      if (dx) p.setAttribute('transform', `translate(${dx} ${dx * 0.7})`);
      root.appendChild(p);
    }
    return root;
  }

  const VIEW_ICONS = { overview: 'home', chat: 'chat', ofis: 'office', voice: 'mic', call: 'phone', account: 'phone', agents: 'users', projects: 'folder', metrics: 'chart', terminal: 'terminal', settings: 'settings', updates: 'rocket' };
  const EMOJI = /^[\s\p{Extended_Pictographic}\p{Emoji_Component}‍️◉]+/u;

  // matn boshidagi emojini ikonka bilan almashtiradi
  function swap(el, name) {
    const first = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (first) first.textContent = first.textContent.replace(EMOJI, '');
    for (const old of el.querySelectorAll(':scope > .nav-icon, :scope > .si-box')) old.remove();
    const box = document.createElement('span'); box.className = 'si-box'; box.appendChild(svg(name));
    el.prepend(box);
  }

  function decorate() {
    for (const b of document.querySelectorAll('.nav-item[data-view]')) swap(b, VIEW_ICONS[b.dataset.view] || 'spark');
    for (const [view, name] of Object.entries(VIEW_ICONS)) {
      const h = document.querySelector(`#view-${view} .view-header h2`);
      if (h) swap(h, name);
    }
    const tools = { btnReceptionQuick: 'chat', btnGeminiQuick: 'bolt', btnThemeToggle: 'theme' };
    for (const [id, name] of Object.entries(tools)) { const el = document.getElementById(id); if (el) swap(el, name); }
    const restart = document.getElementById('btnRestartServer'); if (restart) restart.replaceChildren(svg('refresh'));
    const call = document.querySelector('.call-avatar'); if (call) call.replaceChildren(svg('crown'));
    const sidecar = document.querySelector('#sidecarStatusChip')?.previousElementSibling; if (sidecar) swap(sidecar, 'phone');
    const avatar = document.querySelector('.team-avatar'); if (avatar) avatar.replaceChildren(svg('crown'));
  }
  const AGENTS = { jarvis: 'spark', kibriddin: 'crown', reception: 'chat', peter: 'doc', mark: 'pen', jackson: 'code', tester: 'shield', 'abbos-marketing': 'trend', gemini: 'bolt' };
  // agent kartalari qayta chizilganda emojisi ikonkaga almashadi
  function avatars() { for (const el of document.querySelectorAll('.adc-avatar[data-agent]:not(.si-done)')) { el.classList.add('si-done'); el.replaceChildren(svg(AGENTS[el.dataset.agent] || 'spark')); } }
  const watch = () => { avatars(); new MutationObserver(avatars).observe(document.getElementById('view-agents'), { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  // tugma va sarlavhalardagi emojilar ham shu ikonkalarga almashadi
  const BY_EMOJI = { '📱': 'phone', '📞': 'phone', '📥': 'folder', '📎': 'doc', '🎙': 'mic', '🚀': 'rocket', '⚡': 'bolt', '🔄': 'refresh', '🧹': 'refresh', '📊': 'chart', '📝': 'doc', '📜': 'doc', '💬': 'chat', '👑': 'crown', '⚙': 'settings', '📁': 'folder', '📂': 'folder', '🔍': 'search', '🩺': 'shield', '🛡': 'shield', '💻': 'code', '🎨': 'pen', '🧪': 'shield', '👥': 'users', '🖥': 'terminal', '🆕': 'spark', '✨': 'spark', '🔔': 'spark', '🔕': 'spark', '🧠': 'spark', '📡': 'bolt', '▶': 'send' };
  // [data-raw-emoji] ichidagi kontent (Telegram chat, reaksiyalar) o'z ikonkalariga ega: tegmaymiz
  const RAW = '[data-raw-emoji]';
  function emojis(root) {
    if (!root || root.nodeType !== 1 || root.closest(RAW)) return;
    for (const el of root.querySelectorAll('button:not(.nav-item), h3, h4')) {
      if (el.closest(RAW)) continue;
      const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      if (!node || el.querySelector(':scope > .si-box')) continue;
      const key = [...node.textContent.trim()][0];
      const name = BY_EMOJI[key];
      if (!name) continue;
      node.textContent = node.textContent.replace(EMOJI, '');
      const box = document.createElement('span'); box.className = 'si-box si-inline'; box.appendChild(svg(name)); el.prepend(box);
    }
  }
  // O'zgarishlar bir kadrda yig'iladi: tez-tez qayta chizilganda ham bitta skan
  const later = () => {
    emojis(document.body);
    const pending = new Set();
    let frame = 0;
    const flush = () => { frame = 0; for (const el of pending) if (el.isConnected) emojis(el); pending.clear(); };
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type !== 'childList' || !m.addedNodes.length) continue;
        const el = m.target.nodeType === 1 ? (m.target.parentElement || m.target) : null;
        if (el && !el.closest(RAW)) pending.add(el);
      }
      if (pending.size && !frame) frame = requestAnimationFrame(flush);
    }).observe(document.getElementById('mainViewport') || document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later); else setTimeout(later, 0);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', decorate); else decorate();

  return { tile, svg, glyphs: Object.keys(GLYPHS) };
})();

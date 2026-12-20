/* Lokal Media Studio: canvas editing, network/fetch yo'q; save faqat desktopAPI orqali relay'ga. */
(() => {
  const S = { ready: false, open: false, attachment: null, onSave: null, original: null, working: null, loadId: 0, draw: false, drawing: false, last: null };
  const el = (id) => document.getElementById(id);
  const status = (text) => { const n = el('mediaStudioStatus'); if (n) n.textContent = text; };
  const canvas = () => el('mediaStudioCanvas');

  function makeCanvas(width, height) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(width)); c.height = Math.max(1, Math.round(height));
    return c;
  }
  function copyCanvas(source) {
    const c = makeCanvas(source.width, source.height);
    c.getContext('2d').drawImage(source, 0, 0);
    return c;
  }
  function render() {
    const out = canvas(); if (!out || !S.working) return;
    out.width = S.working.width; out.height = S.working.height;
    out.getContext('2d').drawImage(S.working, 0, 0);
    updateCropDefaults();
  }
  function setWorking(next) { S.working = next; render(); }
  function updateCropDefaults() {
    const out = canvas(); if (!out) return;
    const values = { mediaStudioCropX: 0, mediaStudioCropY: 0, mediaStudioCropW: out.width, mediaStudioCropH: out.height };
    for (const [id, value] of Object.entries(values)) { const n = el(id); if (n) n.value = String(value); }
  }

  async function load(attachment, loadId) {
    try {
      if (!window.desktopAPI?.accountRead) throw new Error('Fayl preview API mavjud emas');
      const r = await window.desktopAPI.accountRead(attachment.file);
      if (!r?.ok) throw new Error(r?.error || "Rasm o'qilmadi");
      if (!String(r.dataUrl || '').startsWith('data:image/')) throw new Error('Media Studio faqat rasm fayllari uchun');
      const image = new Image();
      image.onload = () => {
        if (!S.open || S.loadId !== loadId) return;
        const scale = Math.min(1, 2048 / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
        const original = makeCanvas((image.naturalWidth || 1) * scale, (image.naturalHeight || 1) * scale);
        original.getContext('2d').drawImage(image, 0, 0, original.width, original.height);
        S.original = original; setWorking(copyCanvas(original));
        status('Tahrirlash uchun yordam: rotate/crop, Chizish, matn, blur yoki emoji.');
      };
      image.onerror = () => { if (S.loadId === loadId) status("Rasm decodlardan o'tilmadi; boshqa fayl tanlang."); };
      image.src = r.dataUrl;
    } catch (e) { if (S.loadId === loadId) status(e.message || 'Rasm yuklanmadi'); }
  }

  function rotate(direction) {
    if (!S.working) return;
    const w = S.working.width; const h = S.working.height;
    const next = makeCanvas(h, w); const ctx = next.getContext('2d');
    ctx.translate(next.width / 2, next.height / 2); ctx.rotate(direction * Math.PI / 2);
    ctx.drawImage(S.working, -w / 2, -h / 2); setWorking(next);
  }

  function crop() {
    if (!S.working) return;
    const x = Number(el('mediaStudioCropX')?.value); const y = Number(el('mediaStudioCropY')?.value);
    const w = Number(el('mediaStudioCropW')?.value); const h = Number(el('mediaStudioCropH')?.value);
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > S.working.width || y + h > S.working.height) {
      return status('Crop qiymatlari rasm chegarasidan tashqarida.');
    }
    const next = makeCanvas(w, h); next.getContext('2d').drawImage(S.working, x, y, w, h, 0, 0, w, h); setWorking(next);
    status("Crop qo'llandi.");
  }

  function blur() {
    if (!S.working) return;
    const temp = copyCanvas(S.working); const ctx = S.working.getContext('2d');
    ctx.clearRect(0, 0, S.working.width, S.working.height); ctx.filter = 'blur(8px)';
    ctx.drawImage(temp, 0, 0); ctx.filter = 'none'; render(); status("Blur qo'llandi.");
  }

  function addText() {
    if (!S.working) return;
    const text = String(el('mediaStudioText')?.value || '').trim(); if (!text) return status('Avval matn kiriting.');
    const size = Math.max(12, Math.min(160, Number(el('mediaStudioSize')?.value) || 42));
    const ctx = S.working.getContext('2d'); ctx.fillStyle = el('mediaStudioColor')?.value || '#ff3b30';
    ctx.font = `bold ${size}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, S.working.width / 2, S.working.height / 2, S.working.width * 0.9); render();
  }

  function addEmoji() {
    if (!S.working) return;
    const emoji = String(el('mediaStudioEmoji')?.value || '').trim(); if (!emoji) return;
    const ctx = S.working.getContext('2d'); ctx.font = '64px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(emoji, S.working.width / 2, S.working.height / 2, S.working.width * 0.8); render();
  }

  function point(event) {
    const out = canvas(); const rect = out.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * out.width / Math.max(1, rect.width), y: (event.clientY - rect.top) * out.height / Math.max(1, rect.height) };
  }
  function pointerDown(event) {
    if (!S.draw || !S.working) return;
    event.preventDefault(); S.drawing = true; S.last = point(event); canvas().setPointerCapture?.(event.pointerId);
    const ctx = S.working.getContext('2d'); ctx.strokeStyle = el('mediaStudioColor')?.value || '#ff3b30';
    ctx.lineWidth = Math.max(2, (Number(el('mediaStudioSize')?.value) || 42) / 3); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(S.last.x, S.last.y); ctx.lineTo(S.last.x + 0.01, S.last.y + 0.01); ctx.stroke(); render();
  }
  function pointerMove(event) {
    if (!S.drawing || !S.working) return;
    event.preventDefault(); const p = point(event); const ctx = S.working.getContext('2d');
    ctx.beginPath(); ctx.moveTo(S.last.x, S.last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); S.last = p; render();
  }
  function pointerUp() { if (S.drawing) render(); S.drawing = false; S.last = null; }

  async function save() {
    if (!S.working) return status('Avval rasm yuklang.');
    if (!window.desktopAPI?.accountStageData) return status('Saqlash API mavjud emas');
    try {
      status("Relay'ga saqlanmoqda...");
      const r = await window.desktopAPI.accountStageData(canvas().toDataURL('image/png'));
      if (!r?.ok) throw new Error(r?.error || 'Rasm saqlanmadi');
      const staged = { file: r.file, name: r.name, size: Number(r.size) || 0 };
      const callback = S.onSave; close(); callback?.(staged);
    } catch (e) { status(e.message || 'Rasm saqlanmadi'); }
  }

  function close() {
    const modal = el('mediaStudioModal'); if (modal) modal.hidden = true;
    S.open = false; S.attachment = null; S.onSave = null; S.original = null; S.working = null; S.draw = false; S.drawing = false; S.loadId++;
  }

  async function open({ attachment, onSave }) {
    if (!attachment?.file) return status('Avval rasm faylini tanlang.');
    bind(); S.attachment = attachment; S.onSave = onSave; S.open = true; S.loadId++;
    const modal = el('mediaStudioModal'); if (modal) modal.hidden = false;
    status('Rasm yuklanmoqda...'); await load(attachment, S.loadId);
  }

  function bind() {
    if (S.ready) return; S.ready = true;
    el('mediaStudioClose')?.addEventListener('click', close);
    el('mediaStudioCancel')?.addEventListener('click', close);
    el('mediaStudioSave')?.addEventListener('click', save);
    el('mediaStudioRotateLeft')?.addEventListener('click', () => rotate(-1));
    el('mediaStudioRotateRight')?.addEventListener('click', () => rotate(1));
    el('mediaStudioCrop')?.addEventListener('click', crop);
    el('mediaStudioBlur')?.addEventListener('click', blur);
    el('mediaStudioAddText')?.addEventListener('click', addText);
    el('mediaStudioAddEmoji')?.addEventListener('click', addEmoji);
    el('mediaStudioReset')?.addEventListener('click', () => { if (S.original) setWorking(copyCanvas(S.original)); });
    el('mediaStudioDraw')?.addEventListener('click', () => { S.draw = !S.draw; status(S.draw ? "Chizish rejimida: sichqoncha/panel bilan chizing." : "Chizish o'chirildi."); });
    const out = canvas();
    out?.addEventListener('pointerdown', pointerDown);
    out?.addEventListener('pointermove', pointerMove);
    out?.addEventListener('pointerup', pointerUp);
    out?.addEventListener('pointercancel', pointerUp);
    el('mediaStudioModal')?.addEventListener('click', (event) => { if (event.target === el('mediaStudioModal')) close(); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && S.open) close(); });
  }

  window.MediaStudio = { open, close };
})();

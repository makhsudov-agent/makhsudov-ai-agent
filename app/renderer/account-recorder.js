/* Real Telegram voice/video-note recorder. No fake waveform or automatic AI upload. */
(() => {
  'use strict';
  const byId = (id) => document.getElementById(id);
  const toast = (text, type = 'info') => { if (typeof showToast === 'function') showToast(text, type); };
  const state = {
    generation: 0, mode: '', recorder: null, stream: null, chunks: [], analyser: null, audioContext: null,
    animation: 0, timer: null, startedAt: 0, pausedAt: 0, pausedTotal: 0, paused: false, locked: false,
    holding: null, suppressClick: false, finishing: false, cancelled: false, blob: null, url: '', staged: null, attached: false,
  };
  const MAX = { voice: 300, round: 60 };

  function active() { return !!state.recorder && state.recorder.state !== 'inactive' && !state.finishing; }
  function setStatus(text) { const node = byId('accountVoiceStatus'); if (node) node.textContent = text; }
  function setHidden(node, hidden) { if (node) node.hidden = !!hidden; }
  function button(id, label, handler, className = 'tg-btn') {
    let node = byId(id);
    if (!node) {
      node = document.createElement('button'); node.type = 'button'; node.id = id; node.className = className;
      const bar = byId('accountVoiceBar'); const stop = byId('btnAccountVoiceStop');
      if (bar && stop) bar.insertBefore(node, stop); else byId('accountVoiceBar')?.appendChild(node);
    }
    node.textContent = label; node.onclick = handler; return node;
  }
  function ensureUI() {
    const bar = byId('accountVoiceBar'); if (!bar) return;
    if (!byId('accountVoiceWave')) {
      const canvas = document.createElement('canvas'); canvas.id = 'accountVoiceWave'; canvas.width = 260; canvas.height = 30;
      canvas.setAttribute('aria-label', 'Mikrofon to’lqini'); bar.insertBefore(canvas, byId('accountVoiceStatus'));
    }
    if (!byId('accountVoicePreview')) { const preview = document.createElement('div'); preview.id = 'accountVoicePreview'; preview.className = 'account-voice-preview'; bar.appendChild(preview); }
    button('btnAccountVoicePause', '⏸ Pauza', togglePause);
    button('btnAccountVoiceLock', '🔓 Qulf', toggleLock);
    button('btnAccountVoiceTranscribe', '🔤 Matnga o’girish', transcribe);
    button('btnAccountVoiceDelete', '🗑 O‘chirish', deleteRecording);
    const stop = byId('btnAccountVoiceStop'); if (stop && !stop.dataset.recorderBound) {
      stop.dataset.recorderBound = '1'; stop.textContent = '⏹ Tayyorlash'; stop.onclick = finish;
    }
    const cancel = byId('btnAccountVoiceCancel'); if (cancel && !cancel.dataset.recorderBound) {
      cancel.dataset.recorderBound = '1'; cancel.textContent = 'Bekor'; cancel.onclick = cancelRecording;
    }
  }
  function elapsed() {
    const now = Date.now();
    const paused = state.paused ? now - state.pausedAt : 0;
    return Math.max(0, Math.floor((now - state.startedAt - state.pausedTotal - paused) / 1000));
  }
  function clock(seconds) { return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; }
  function tick() {
    if (!active()) return;
    const seconds = elapsed(); setStatus(`${state.mode === 'round' ? 'Video' : 'Ovoz'} yozilmoqda... ${clock(seconds)} / ${clock(MAX[state.mode])}`);
    if (seconds >= MAX[state.mode]) finish();
  }
  function drawWave() {
    if (!active() || !state.analyser) return;
    const canvas = byId('accountVoiceWave'), context = canvas?.getContext('2d');
    if (!context) return;
    const data = new Uint8Array(state.analyser.fftSize); state.analyser.getByteTimeDomainData(data);
    context.clearRect(0, 0, canvas.width, canvas.height); context.strokeStyle = '#4ea4f6'; context.lineWidth = 2; context.beginPath();
    data.forEach((value, index) => {
      const x = index * canvas.width / data.length, y = value / 255 * canvas.height;
      if (!index) context.moveTo(x, y); else context.lineTo(x, y);
    });
    context.stroke(); state.animation = requestAnimationFrame(drawWave);
  }
  function startAnalyser(stream) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    try {
      state.audioContext = new AudioContext(); const source = state.audioContext.createMediaStreamSource(stream);
      state.analyser = state.audioContext.createAnalyser(); state.analyser.fftSize = 256; source.connect(state.analyser);
      state.animation = requestAnimationFrame(drawWave);
    } catch { state.analyser = null; }
  }
  function stopMedia() {
    if (state.timer) clearInterval(state.timer); state.timer = null;
    if (state.animation) cancelAnimationFrame(state.animation); state.animation = 0;
    state.stream?.getTracks().forEach((track) => track.stop()); state.stream = null;
    if (state.audioContext) { try { state.audioContext.close().catch(() => {}); } catch { /* already closed */ } }
    state.audioContext = null; state.analyser = null;
  }
  function blobDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onloadend = () => resolve(String(reader.result || '')); reader.onerror = () => reject(new Error("Yozuv o'qib bo'lmadi")); reader.readAsDataURL(blob);
    });
  }
  function showPreview() {
    const box = byId('accountVoicePreview'); if (!box || !state.url) return;
    setHidden(box, false); box.textContent = '';
    const media = document.createElement(state.mode === 'round' ? 'video' : 'audio');
    media.controls = true; media.src = state.url; media.playsInline = true; media.className = 'account-voice-media'; box.appendChild(media);
  }
  async function stage(blob, generation) {
    if (!window.desktopAPI?.accountStageAudio) throw new Error('Audio staging API mavjud emas');
    const dataUrl = await blobDataUrl(blob); if (generation !== state.generation) return;
    const staged = await window.desktopAPI.accountStageAudio(dataUrl);
    if (!staged?.ok) throw new Error(staged?.error || 'Yozuv relay’ga saqlanmadi');
    if (generation !== state.generation) { await window.desktopAPI.accountRelease?.(staged.file); return; }
    const round = state.mode === 'round';
    const attachment = {
      file: staged.file, name: staged.name || `telegram-${round ? 'round' : 'voice'}-${Date.now()}.webm`,
      size: Number(staged.size) || blob.size, kind: staged.kind || (round ? 'video_note' : 'voice'),
      mime: staged.mime || blob.type, previewUrl: state.url,
    };
    if (!window.AccountChat?.bridge?.stage) {
      await window.desktopAPI.accountRelease?.(staged.file);
      throw new Error('Chat attachment bridge mavjud emas');
    }
    window.AccountChat.bridge.stage(attachment); state.staged = staged; state.attached = true;
    setStatus('Tayyor: preview/delete mumkin. Yuborish uchun ✅ tasdig’ini bosing.');
  }
  async function finalize(generation) {
    if (generation !== state.generation) return;
    const recorder = state.recorder, blob = new Blob(state.chunks, { type: recorder?.mimeType || (state.mode === 'round' ? 'video/webm' : 'audio/webm') });
    stopMedia(); state.recorder = null; state.finishing = false;
    if (state.cancelled || !blob.size) { reset(); return; }
    state.blob = blob; state.url = URL.createObjectURL(blob); state.paused = false; state.locked = false;
    showPreview(); setStatus('Yozuv tayyorlanmoqda...');
    try { await stage(blob, generation); }
    catch (error) { setStatus(error.message || 'Yozuv saqlanmadi'); toast(error.message || 'Yozuv saqlanmadi', 'error'); }
  }
  async function start(mode) {
    if (active()) return finish();
    if (state.blob) { toast('Avval joriy yozuvni preview/delete qiling.', 'warn'); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Bu qurilmada MediaRecorder qo’llanmaydi.', 'error');
    ensureUI(); const generation = ++state.generation; state.cancelled = false; state.mode = mode; state.chunks = []; state.paused = false; state.pausedTotal = 0; state.locked = false;
    const audio = { echoCancellation: true, noiseSuppression: true };
    const constraints = mode === 'round' ? { audio, video: { width: 640, height: 480, facingMode: 'user' } } : { audio };
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia(constraints); }
    catch (error) { toast(`Kamera/mikrofon ruxsati: ${error.message}`, 'error'); return; }
    if (generation !== state.generation) { stream.getTracks().forEach((track) => track.stop()); return; }
    const types = mode === 'round'
      ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    const mimeType = types.find((type) => window.MediaRecorder.isTypeSupported?.(type)) || '';
    let recorder;
    try { recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream); }
    catch (error) { stream.getTracks().forEach((track) => track.stop()); toast(error.message, 'error'); return; }
    Object.assign(state, { recorder, stream, startedAt: Date.now(), finishing: false });
    recorder.ondataavailable = (event) => { if (event.data?.size) state.chunks.push(event.data); };
    recorder.onerror = () => { toast('MediaRecorder xatosi.', 'error'); cancelRecording(); };
    recorder.onstop = () => { finalize(generation).catch((error) => toast(error.message, 'error')); };
    try { recorder.start(250); } catch (error) { stream.getTracks().forEach((track) => track.stop()); toast(error.message, 'error'); return; }
    startAnalyser(stream); setHidden(byId('accountVoiceBar'), false); byId('btnAccountVoice')?.classList.add('recording');
    setStatus(`${mode === 'round' ? 'Video' : 'Ovoz'} yozilmoqda... 00:00`); state.timer = setInterval(tick, 500);
  }
  function finish() {
    if (!active()) return;
    if (state.paused) resume();
    state.finishing = true;
    try { state.recorder.stop(); } catch (error) { state.finishing = false; toast(error.message, 'error'); }
  }
  function pause() {
    if (!active() || state.paused || state.recorder.state !== 'recording') return;
    state.recorder.pause(); state.paused = true; state.pausedAt = Date.now(); setStatus('Pauza');
  }
  function resume() {
    if (!active() || !state.paused) return;
    state.pausedTotal += Date.now() - state.pausedAt; state.paused = false; state.recorder.resume(); tick();
  }
  function togglePause() {
    if (state.paused) resume(); else pause();
    const node = byId('btnAccountVoicePause'); if (node) node.textContent = state.paused ? '▶ Davom' : '⏸ Pauza';
  }
  function toggleLock() {
    state.locked = !state.locked; const node = byId('btnAccountVoiceLock'); if (node) node.textContent = state.locked ? '🔒 Qulf' : '🔓 Qulf';
    setStatus(state.locked ? 'Qulf faol: tugmani qo’yib yuborish yozuvni to’xtatmaydi.' : 'Qulf ochirildi.');
  }
  function attachmentCleared() {
    if (!state.attached) return;
    state.attached = false; state.staged = null; state.blob = null; state.url = ''; state.chunks = []; setHidden(byId('accountVoiceBar'), true); setHidden(byId('accountVoicePreview'), true);
  }
  function reset() {
    state.generation += 1; stopMedia();
    if (state.url && !state.attached) { try { URL.revokeObjectURL(state.url); } catch { /* already revoked */ } }
    state.recorder = null; state.chunks = []; state.blob = null; state.url = ''; state.staged = null; state.attached = false;
    state.paused = false; state.locked = false; state.holding = null; state.finishing = false; state.cancelled = false;
    setHidden(byId('accountVoiceBar'), true); setHidden(byId('accountVoicePreview'), true); byId('btnAccountVoice')?.classList.remove('recording'); setStatus('');
  }
  function cancelRecording() {
    state.cancelled = true; state.generation += 1;
    if (state.recorder && state.recorder.state !== 'inactive') { try { state.recorder.stop(); } catch { /* already stopped */ } }
    if (state.attached && window.AccountChat?.bridge?.clearAttachment) window.AccountChat.bridge.clearAttachment(true);
    else if (state.url) { try { URL.revokeObjectURL(state.url); } catch { /* already revoked */ } }
    reset();
  }
  function deleteRecording() { cancelRecording(); toast('Yozuv o’chirildi.', 'info'); }
  async function transcribe() {
    if (!state.blob) return toast('Avval ovozni yozing.', 'warn');
    const request = window.apiCall || (typeof apiCall === 'function' ? apiCall : null);
    if (!request) return toast('STT xizmati mavjud emas.', 'error');
    setStatus('STT so’rov yuborilmoqda (faqat siz bosdingiz)...');
    try {
      const dataUrl = await blobDataUrl(state.blob);
      const result = await request('/api/stt', 'POST', { audioBase64: dataUrl.split(',')[1] || '', mime: state.blob.type });
      if (!result?.ok || !result.text) throw new Error(result?.error || 'Transkript topilmadi');
      const input = byId('accountMessageInput');
      if (input && !input.value.trim()) { input.value = result.text; input.dispatchEvent(new Event('input', { bubbles: true })); }
      setStatus('Transkript qoralamaga qo’shil di. Yuborishdan oldin tekshiring.');
    } catch (error) { setStatus(error.message || 'STT bajarilmadi'); toast(error.message || 'STT bajarilmadi', 'error'); }
  }
  function voice() { if (active()) finish(); else start('voice').catch((error) => toast(error.message, 'error')); }
  function round() { if (active()) finish(); else start('round').catch((error) => toast(error.message, 'error')); }
  function bindHold(id, mode) {
    const node = byId(id); if (!node || node.dataset.recorderBound) return; node.dataset.recorderBound = '1';
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || active() || state.blob) return;
      state.holding = { mode, at: Date.now() }; state.suppressClick = true; node.setPointerCapture?.(event.pointerId); event.preventDefault();
      start(mode).catch((error) => toast(error.message, 'error'));
    });
    node.addEventListener('pointerup', (event) => {
      const hold = state.holding; state.holding = null; if (!hold) return; event.preventDefault();
      if (Date.now() - hold.at < 250) { state.locked = true; setStatus('Qulf faol: yozuv davom etmoqda.'); }
      else if (!state.locked) finish();
      setTimeout(() => { state.suppressClick = false; }, 0);
    });
    node.addEventListener('pointercancel', () => { if (state.holding) cancelRecording(); state.holding = null; });
    node.addEventListener('click', (event) => {
      if (state.suppressClick) { state.suppressClick = false; return; }
      if (event.detail !== 0) return; // pointer click yuqoriidagi hold handlerda
      if (!window.AccountChat?.bridge?.S?.currentPeer) return toast('Avval suhbatni tanlang.', 'warn');
      if (active()) finish(); else if (mode === 'round') round(); else voice();
    });
  }
  function player(attachment) {
    const video = attachment?.kind === 'video_note' || String(attachment?.mime || '').startsWith('video/');
    if (!attachment?.previewUrl) { const note = document.createElement('span'); note.textContent = 'Fayl relay’da tayyor'; return note; }
    const media = document.createElement(video ? 'video' : 'audio'); media.controls = true; media.src = attachment.previewUrl; media.playsInline = true; media.className = 'account-voice-media'; return media;
  }
  function init() {
    ensureUI(); bindHold('btnAccountVoice', 'voice'); bindHold('btnAccountRound', 'round');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();
  window.AccountRecorder = { voice, round, active, finish, cancel: cancelRecording, pause, resume, attachmentCleared, player, delete: deleteRecording };
})();

'use strict';
/* Android ilovalar bo‘limi: APK manager + WebCodecs/H.264 ekran + sichqoncha/klaviatura. */
(() => {
  const byId = (id) => document.getElementById(id);
  const client = () => window.desktopAPI;
  const state = {
    active: false, initialized: false, apps: [], query: '', status: null,
    pendingApk: null, modalApp: null, busy: false, appsLoading: null, session: null,
  };
  let inputChain = Promise.resolve();
  let movePending = false;

  function toast(text, type = 'info') { if (typeof showToast === 'function') showToast(text, type); }
  function errorText(error) { return String(error?.message || error || 'Android amali bajarilmadi').slice(0, 1200); }
  function showError(error) { const box = byId('androidError'); if (!box) return; box.textContent = errorText(error); box.hidden = false; }
  function clearError() { const box = byId('androidError'); if (box) { box.hidden = true; box.textContent = ''; } }
  async function request(method, ...args) {
    const api = client();
    if (!api || typeof api[method] !== 'function') throw new Error('Android IPC ulanishi mavjud emas');
    try {
      const result = await api[method](...args);
      if (!result || typeof result !== 'object') throw new Error('Android’dan javob kelmadi');
      return result;
    } catch (error) { throw new Error(errorText(error)); }
  }
  function ok(result) { if (!result.ok) throw new Error(result.error || 'Android amali bajarilmadi'); return result; }
  function bytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (Array.isArray(value)) return Uint8Array.from(value);
    if (value && value.type === 'Buffer' && Array.isArray(value.data)) return Uint8Array.from(value.data);
    return new Uint8Array(0);
  }
  function formatBytes(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 'noma’lum';
    if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
    if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(n / 1024))} KB`;
  }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function appIcon(app, className = 'android-app-icon') {
    const icon = element('span', className);
    if (typeof app?.icon === 'string' && /^data:image\//.test(app.icon)) {
      const image = document.createElement('img'); image.src = app.icon; image.alt = ''; icon.append(image);
    } else icon.textContent = String(app?.label || app?.pkg || '?').trim().charAt(0).toUpperCase() || '?';
    return icon;
  }

  function paintStatus() {
    const chip = byId('androidStatusChip');
    const status = state.status;
    if (!chip || !status) return;
    chip.className = `android-status-chip ${status.ready ? 'is-ready' : status.status === 'starting' ? 'is-starting' : 'is-error'}`;
    chip.textContent = status.ready ? `Android API ${status.api} · tayyor` : status.status === 'starting' ? 'Android ishga tushirilmoqda...' : 'Android to‘xtatilgan';
    const start = byId('androidStartBtn');
    if (start) start.textContent = status.ready ? 'Runtime ishlayapti' : 'Runtime’ni yoqish';
    const stop = byId('androidStopBtn');
    if (stop) { stop.disabled = !status.managed; stop.title = status.managed ? 'Dasturning o‘zi ochgan runtime’ni to‘xtatadi' : 'Tashqi AVD’ni dasturning o‘zi to‘xtatmaydi'; }
  }
  async function refreshStatus() {
    const result = ok(await request('androidStatus'));
    state.status = result; paintStatus(); return result;
  }
  function listMessage(text) {
    const list = byId('androidAppList'); if (!list) return;
    list.replaceChildren(element('div', 'android-list-empty', text));
    byId('androidAppCount').textContent = '0';
  }
  async function loadApps() {
    if (state.appsLoading) return state.appsLoading;
    state.appsLoading = (async () => {
      listMessage('Ilovalar yuklanmoqda...');
      const result = ok(await request('androidApps', true));
      state.apps = Array.isArray(result.apps) ? result.apps : [];
      renderApps();
    })().finally(() => { state.appsLoading = null; });
    return state.appsLoading;
  }
  function renderApps() {
    const list = byId('androidAppList'); if (!list) return;
    const query = state.query.trim().toLowerCase();
    const apps = state.apps.filter((app) => !query || `${app.label || ''} ${app.pkg}`.toLowerCase().includes(query));
    byId('androidAppCount').textContent = String(apps.length);
    list.replaceChildren();
    if (!apps.length) { list.append(element('div', 'android-list-empty', query ? 'Hech narsa topilmadi' : 'Runtime’da ilova topilmadi')); return; }
    for (const app of apps) {
      const tile = element('div', `android-app-tile${state.session?.pkg === app.pkg ? ' is-active' : ''}`);
      const copy = element('div', 'android-app-copy');
      copy.append(element('b', '', app.label || app.pkg), element('small', '', app.pkg));
      const actions = element('div', 'android-app-actions');
      const open = element('button', 'android-app-open', 'Ochish'); open.type = 'button'; open.addEventListener('click', () => openApp(app));
      const info = element('button', 'android-app-info', 'ⓘ'); info.type = 'button'; info.title = 'Ilova ma’lumotlari'; info.setAttribute('aria-label', `${app.label || app.pkg} ma’lumotlari`); info.addEventListener('click', () => showAppDetails(app));
      actions.append(open, info); tile.append(appIcon(app), copy, actions); list.append(tile);
    }
  }

  function metaItem(label, value) {
    const item = element('div', 'android-meta-item'); item.append(element('small', '', label), element('b', '', value)); return item;
  }
  function renderInstall() {
    const pending = state.pendingApk; if (!pending) return;
    const info = pending.info;
    byId('androidInstallName').textContent = info.label || info.pkg;
    byId('androidInstallPackage').textContent = info.pkg;
    const icon = byId('androidInstallIcon'); icon.replaceChildren();
    if (typeof info.icon === 'string' && /^data:image\//.test(info.icon)) { const image = document.createElement('img'); image.src = info.icon; image.alt = ''; icon.append(image); }
    else icon.textContent = '📦';
    const meta = byId('androidInstallMeta'); meta.replaceChildren(
      metaItem('Versiya', info.version || String(info.code || 'noma’lum')),
      metaItem('Hajmi', formatBytes(info.size)),
      metaItem('Android', `API ${info.minSdk || 1}+`),
      metaItem('Protsessor', (info.abis || []).join(', ') || 'Java/Kotlin'),
      metaItem('Runtime', `API ${info.runtime?.api || state.status?.api || '—'}`),
      metaItem('Ruxsatlar', String((info.permissions || []).length)),
    );
    const warning = byId('androidInstallWarning');
    warning.hidden = !info.problem; warning.textContent = info.problem || '';
    byId('androidInstallConfirmBtn').disabled = state.busy || !!info.problem;
  }
  async function inspectApk(filePath) {
    if (!filePath || state.busy) return;
    state.busy = true; clearError(); await closeScreen({ showEmpty: false });
    byId('androidEmpty').hidden = true; byId('androidInstallCard').hidden = false;
    byId('androidInstallName').textContent = 'APK tekshirilmoqda...'; byId('androidInstallPackage').textContent = filePath;
    byId('androidInstallMeta').replaceChildren(); byId('androidInstallWarning').hidden = true;
    byId('androidInstallConfirmBtn').disabled = true;
    try {
      const result = ok(await request('androidInspect', filePath));
      state.pendingApk = { path: filePath, info: result.app }; renderInstall();
    } catch (error) {
      state.pendingApk = null; byId('androidInstallCard').hidden = true; byId('androidEmpty').hidden = false; showError(error);
    } finally { state.busy = false; renderInstall(); }
  }
  async function chooseApk() {
    try { const result = ok(await request('androidChooseApk')); if (result.filePath) await inspectApk(result.filePath); }
    catch (error) { showError(error); }
  }
  async function installPending() {
    const pending = state.pendingApk; if (!pending || state.busy || pending.info.problem) return;
    state.busy = true; const button = byId('androidInstallConfirmBtn'); button.disabled = true; button.textContent = 'O‘tqazilmoqda...'; clearError();
    try {
      const result = await request('androidInstall', pending.path);
      if (result.canceled) { toast('APK o‘tqazish bekor qilindi', 'info'); return; }
      ok(result); toast(`${result.app?.label || result.pkg} Android’ga o‘tqazildi`, 'success');
      state.pendingApk = null; byId('androidInstallCard').hidden = true; byId('androidEmpty').hidden = false;
      await loadApps();
    } catch (error) { showError(error); }
    finally { state.busy = false; button.textContent = 'O‘tqazish'; renderInstall(); }
  }

  function h264Codec(data) { return window.AndroidH264?.codec(data) || 'avc1.42001f'; }
  function h264Config(data) {
    if (window.AndroidH264) return window.AndroidH264.normalizeConfig(data);
    return { description: data?.[0] === 1 ? data : undefined, codec: h264Codec(data) };
  }
  function closeDecoder(session) {
    if (!session) return;
    session.generation = (session.generation || 0) + 1;
    if (session.decoder) { try { session.decoder.close(); } catch { /* already closed */ } }
    session.decoder = null; session.pendingChunks = [];
  }
  function sessionFailed(session, error) {
    if (state.session !== session || session.closed) return;
    session.closed = true; closeDecoder(session);
    const overlay = byId('androidScreenOverlay'); overlay.hidden = false;
    byId('androidScreenStatus').textContent = 'Android ekrani uzildi';
    byId('androidScreenHint').textContent = errorText(error);
    request('androidCloseStream').catch(() => {});
  }
  function drawFrame(session, frame) {
    try {
      if (state.session !== session || session.closed) return;
      const canvas = byId('androidCanvas'); const context = canvas.getContext('2d');
      context.drawImage(frame, 0, 0, canvas.width, canvas.height);
      session.frames = (session.frames || 0) + 1;
      if (session.frames === 1) byId('androidScreenOverlay').hidden = true;
    } catch (error) { sessionFailed(session, error); }
    finally { try { frame.close(); } catch { /* already closed */ } }
  }
  async function ensureDecoder(session) {
    if (!session || state.session !== session || session.closed || !session.config) return;
    if (session.decoder) return;
    if (session.decoderStarting) return session.decoderStarting;
    if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') throw new Error('Bu Electron versiyasida WebCodecs H.264 dekoderi mavjud emas');
    const generation = session.generation || 0;
    session.decoderStarting = (async () => {
      const normalized = h264Config(session.config);
      const config = { codec: normalized.codec, ...(normalized.description ? { description: normalized.description } : {}) };
      const support = await VideoDecoder.isConfigSupported(config);
      if (!support.supported) throw new Error(`H.264 konfiguratsiyasi qo‘llab-quvvatlanmadi: ${config.codec}`);
      const decoder = new VideoDecoder({ output: (frame) => drawFrame(session, frame), error: (error) => sessionFailed(session, error) });
      decoder.configure(config);
      if (state.session !== session || session.closed || generation !== (session.generation || 0)) { try { decoder.close(); } catch { /* */ } return; }
      session.decoder = decoder;
      const pending = session.pendingChunks.splice(0, session.pendingChunks.length);
      for (const chunk of pending) decodeChunk(session, chunk);
    })();
    try { await session.decoderStarting; }
    finally { session.decoderStarting = null; }
  }
  function decodeChunk(session, chunk) {
    if (!session.decoder || session.decoder.state !== 'configured' || session.closed) return;
    try { session.decoder.decode(chunk); }
    catch (error) { sessionFailed(session, error); }
  }
  function queueChunk(session, value) {
    if (typeof EncodedVideoChunk === 'undefined') { sessionFailed(session, new Error('WebCodecs EncodedVideoChunk mavjud emas')); return; }
    const source = bytes(value.data); if (!source.length) return;
    const data = session.useAvcc && window.AndroidH264 ? window.AndroidH264.annexBToAvcc(source) : source;
    const raw = Number(value.pts);
    const timestamp = Number.isSafeInteger(raw) && raw >= 0 ? raw : (session.nextTimestamp || 0);
    session.nextTimestamp = timestamp + 33333;
    const chunk = new EncodedVideoChunk({ type: value.key ? 'key' : 'delta', timestamp, duration: 33333, data });
    session.pendingChunks.push(chunk);
    if (session.pendingChunks.length > 90) session.pendingChunks.splice(0, session.pendingChunks.length - 90);
    ensureDecoder(session).catch((error) => sessionFailed(session, error));
    if (session.decoder) { const pending = session.pendingChunks.splice(0); for (const item of pending) decodeChunk(session, item); }
  }
  function handleVideo(value) {
    const session = state.session; if (!session) return;
    if (session.opening) { if (session.pendingEvents.length < 300) session.pendingEvents.push({ type: 'video', value }); return; }
    if (session.id && value.id && String(value.id) !== String(session.id)) return;
    const data = bytes(value.data); if (!data.length) return;
    if (value.config) {
      closeDecoder(session); session.config = data; session.nextTimestamp = 0;
      session.useAvcc = !!h264Config(data).description;
      ensureDecoder(session).catch((error) => sessionFailed(session, error)); return;
    }
    queueChunk(session, value);
  }
  function handleSize(value) {
    const session = state.session; if (!session) return;
    if (session.opening) { if (session.pendingEvents.length < 300) session.pendingEvents.push({ type: 'size', value }); return; }
    if (session.id && value.id && String(value.id) !== String(session.id)) return;
    if (!Number.isFinite(Number(value.width)) || !Number.isFinite(Number(value.height))) return;
    session.width = Math.max(320, Math.round(Number(value.width))); session.height = Math.max(320, Math.round(Number(value.height)));
    const canvas = byId('androidCanvas'); canvas.width = session.width; canvas.height = session.height;
  }
  function handleStreamEnd(value) {
    const session = state.session; if (!session) return;
    if (session.opening) { if (session.pendingEvents.length < 300) session.pendingEvents.push({ type: 'end', value }); return; }
    if (session.id && value.id && String(value.id) !== String(session.id)) return;
    session.closed = true; closeDecoder(session);
    const overlay = byId('androidScreenOverlay'); overlay.hidden = false;
    byId('androidScreenStatus').textContent = value.reason ? 'Android oqimi uzildi' : 'Android ekrani yopildi';
    byId('androidScreenHint').textContent = value.reason || 'Qayta ochish uchun ilvani yana tanlang';
  }
  function flushEvents(session) {
    const pending = session.pendingEvents.splice(0); session.opening = false;
    for (const item of pending) {
      if (item.type === 'size') handleSize(item.value);
      else if (item.type === 'video') handleVideo(item.value);
      else handleStreamEnd(item.value);
    }
  }

  async function openApp(app) {
    if (!app?.pkg || state.busy) return;
    clearError(); state.busy = true; await closeScreen({ showEmpty: false });
    byId('androidEmpty').hidden = true; byId('androidInstallCard').hidden = true; byId('androidScreenShell').hidden = false;
    byId('androidScreenTitle').textContent = app.label || app.pkg; byId('androidScreenPackage').textContent = app.pkg;
    byId('androidScreenOverlay').hidden = false; byId('androidScreenStatus').textContent = 'Android ekrani ochilmoqda...';
    byId('androidScreenHint').textContent = 'Runtime va ilova birinchi kadrni tayyorlamoqda';
    const session = { pkg: app.pkg, label: app.label || app.pkg, id: null, opening: true, pendingEvents: [], pendingChunks: [], config: null, decoder: null, decoderStarting: null, generation: 0, frames: 0, closed: false, nextTimestamp: 0, width: 720, height: 1280 };
    state.session = session; renderApps();
    try {
      const result = ok(await request('androidOpen', { pkg: app.pkg, width: 720, height: 1280 }));
      if (state.session !== session) { await request('androidCloseStream').catch(() => {}); return; }
      session.id = result.id; flushEvents(session);
    } catch (error) { if (state.session === session) sessionFailed(session, error); showError(error); }
    finally { state.busy = false; }
  }
  async function closeScreen({ showEmpty = true } = {}) {
    const session = state.session; state.session = null; closeDecoder(session);
    if (session) { try { await request('androidCloseStream'); } catch { /* runtime already closed */ } }
    const shell = byId('androidScreenShell'); if (shell) shell.hidden = true;
    if (showEmpty) { byId('androidEmpty').hidden = false; byId('androidInstallCard').hidden = true; }
    renderApps();
  }
  function sendInput(message) {
    const session = state.session;
    if (!session || session.closed) { showError('Birinchi Android ilova oynasini oching'); return Promise.resolve(false); }
    const moving = message.type === 'touch' && message.action === 'move';
    if (moving && movePending) return Promise.resolve(false);
    if (moving) movePending = true;
    const run = async () => {
      try {
        if (state.session !== session || session.closed) return false;
        const result = ok(await request('androidInput', message)); return result.ok === true;
      } catch (error) { showError(error); return false; }
      finally { if (moving) movePending = false; }
    };
    // Kirish xabarlari IPC navbatida saqlanadi; sudrash move’lari birlashtiriladi.
    const result = inputChain.then(run, run);
    inputChain = result.catch(() => {});
    return result;
  }

  const KEY_CODES = { Enter: 66, Escape: 111, Tab: 61, Backspace: 67, Delete: 112, ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22, Home: 3, ' ': 62 };
  function canvasPoint(event) {
    const canvas = byId('androidCanvas'); const rect = canvas.getBoundingClientRect(); const session = state.session;
    return { x: Math.max(0, Math.min(session.width - 1, Math.round((event.clientX - rect.left) / Math.max(1, rect.width) * session.width))), y: Math.max(0, Math.min(session.height - 1, Math.round((event.clientY - rect.top) / Math.max(1, rect.height) * session.height))) };
  }
  function bindCanvas() {
    const canvas = byId('androidCanvas'); if (!canvas || canvas.dataset.androidBound) return; canvas.dataset.androidBound = '1';
    let pointer = null;
    canvas.addEventListener('pointerdown', (event) => {
      if (!state.session || state.session.closed) return; event.preventDefault(); canvas.focus(); canvas.setPointerCapture?.(event.pointerId);
      pointer = event.pointerId; sendInput({ type: 'touch', action: 'down', ...canvasPoint(event) });
    });
    canvas.addEventListener('pointermove', (event) => {
      if (pointer !== event.pointerId || !state.session) return; event.preventDefault(); sendInput({ type: 'touch', action: 'move', ...canvasPoint(event) });
    });
    const release = (event) => {
      if (pointer !== event.pointerId) return; pointer = null; if (!state.session) return; sendInput({ type: 'touch', action: 'up', ...canvasPoint(event) });
    };
    canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('wheel', (event) => { if (!state.session) return; event.preventDefault(); sendInput({ type: 'scroll', h: event.deltaX / 16, v: event.deltaY / 16 }); }, { passive: false });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('keydown', (event) => {
      if (!state.session || event.ctrlKey || event.metaKey || event.altKey) return;
      const code = KEY_CODES[event.key];
      if (code) {
        event.preventDefault();
        sendInput({ type: 'key', action: 'down', code, repeat: event.repeat ? 1 : 0, meta: 0 });
        sendInput({ type: 'key', action: 'up', code, repeat: 0, meta: 0 });
      } else if (event.key.length === 1) { event.preventDefault(); sendInput({ type: 'text', text: event.key }); }
    });
  }
  function sendText() {
    const input = byId('androidTextInput'); const text = input.value;
    if (!text) return; sendInput({ type: 'text', text }).then((sent) => { if (sent) input.value = ''; });
  }

  function detailRow(label, value) { const row = element('div', 'android-detail-row'); row.append(element('span', '', label), element('b', '', value)); return row; }
  function renderModalApp() {
    const app = state.modalApp; if (!app) return;
    byId('androidAppModalTitle').textContent = app.label || app.pkg;
    const details = byId('androidAppDetails'); details.replaceChildren(
      detailRow('Paket', app.pkg), detailRow('Versiya', app.version || String(app.code || 'noma’lum')),
      detailRow('Android', `API ${app.minSdk || 1}+`), detailRow('Protsessor', (app.abis || []).join(', ') || 'Java/Kotlin'),
    );
    if ((app.permissions || []).length) { const row = element('div', 'android-detail-row'); row.append(element('span', '', 'Ruxsatlar'), element('div', 'android-detail-permissions', app.permissions.join('\n'))); details.append(row); }
  }
  async function showAppDetails(app) {
    state.modalApp = app; byId('androidAppModal').hidden = false; byId('androidAppModalTitle').textContent = app.label || app.pkg;
    byId('androidAppDetails').replaceChildren(element('div', 'android-list-empty', 'Ma’lumotlar yuklanmoqda...'));
    try {
      const result = app.details ? { ok: true, app } : ok(await request('androidAppInfo', app.pkg));
      state.modalApp = result.app; renderModalApp();
    } catch (error) { byId('androidAppDetails').replaceChildren(element('div', 'android-list-empty', errorText(error))); }
  }
  function closeModal() { byId('androidAppModal').hidden = true; state.modalApp = null; }
  async function modalAction(action) {
    const app = state.modalApp; if (!app) return;
    try {
      const result = await request(action, app.pkg);
      if (result.canceled) return;
      ok(result); toast('Android amali bajarildi', 'success'); closeModal(); await loadApps();
    } catch (error) { toast(errorText(error), 'error'); }
  }

  function bindDropzone() {
    const zone = byId('androidDropZone'); const input = byId('androidFileInput'); if (!zone || !input) return;
    const choose = () => byId('androidFileInput').click();
    zone.addEventListener('click', choose); zone.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); } });
    input.addEventListener('change', () => { const file = input.files?.[0]; const filePath = file && client()?.pathForFile?.(file); if (filePath) inspectApk(filePath); else if (file) showError('Fayl yo‘li olinmadi. “APK tanlash” tugmasini ishlating.'); input.value = ''; });
    for (const type of ['dragenter', 'dragover']) zone.addEventListener(type, (event) => { event.preventDefault(); zone.classList.add('is-dragging'); });
    for (const type of ['dragleave', 'drop']) zone.addEventListener(type, (event) => { event.preventDefault(); zone.classList.remove('is-dragging'); });
    zone.addEventListener('drop', (event) => { const file = event.dataTransfer?.files?.[0]; const filePath = file && client()?.pathForFile?.(file); if (filePath) inspectApk(filePath); else if (file) showError('Sudrab tashlangan fayl yo‘li olinmadi. Tugma orqali tanlang.'); });
  }
  function bindEvents() {
    if (state.initialized) return; state.initialized = true;
    byId('androidChooseBtn')?.addEventListener('click', chooseApk); byId('androidEmptyChooseBtn')?.addEventListener('click', chooseApk);
    byId('androidRefreshBtn')?.addEventListener('click', async () => { clearError(); try { await refreshStatus(); if (state.status.ready) await loadApps(); else listMessage('Runtime to‘xtatilgan. “Runtime’ni yoqish” tugmasini bosing.'); } catch (error) { showError(error); } });
    byId('androidStartBtn')?.addEventListener('click', async () => { clearError(); try { const result = ok(await request('androidStart')); state.status = result; paintStatus(); await loadApps(); toast('Android runtime tayyor', 'success'); } catch (error) { showError(error); } });
    byId('androidStopBtn')?.addEventListener('click', async () => { try { await closeScreen(); const result = ok(await request('androidStop')); state.status = await refreshStatus(); if (!result.stopped) toast('Tashqi AVD to‘xtatilmadi; faqat oqim yopildi', 'info'); else toast('Android runtime to‘xtatildi', 'success'); listMessage('Runtime to‘xtatilgan'); } catch (error) { showError(error); } });
    byId('androidSearch')?.addEventListener('input', (event) => { state.query = event.target.value; renderApps(); });
    byId('androidInstallCancelBtn')?.addEventListener('click', () => { state.pendingApk = null; byId('androidInstallCard').hidden = true; byId('androidEmpty').hidden = false; clearError(); });
    byId('androidInstallConfirmBtn')?.addEventListener('click', installPending);
    byId('androidCloseScreenBtn')?.addEventListener('click', () => closeScreen());
    byId('androidBackBtn')?.addEventListener('click', () => request('androidBack').then(ok).catch((error) => showError(error)));
    byId('androidHomeBtn')?.addEventListener('click', () => { if (state.session) sendInput({ type: 'app', name: state.session.pkg }); });
    byId('androidTextSendBtn')?.addEventListener('click', sendText); byId('androidTextInput')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); sendText(); } });
    byId('androidAppModalCloseBtn')?.addEventListener('click', closeModal); byId('androidAppModal')?.addEventListener('click', (event) => { if (event.target === byId('androidAppModal')) closeModal(); });
    byId('androidAppForceStopBtn')?.addEventListener('click', () => modalAction('androidForceStop'));
    byId('androidAppClearBtn')?.addEventListener('click', () => modalAction('androidClearData'));
    byId('androidAppUninstallBtn')?.addEventListener('click', () => modalAction('androidUninstall'));
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !byId('androidAppModal')?.hidden) closeModal(); });
    bindDropzone(); bindCanvas();
    const api = client();
    if (api?.onAndroidSize) api.onAndroidSize(handleSize);
    if (api?.onAndroidVideo) api.onAndroidVideo(handleVideo);
    if (api?.onAndroidStreamEnd) api.onAndroidStreamEnd(handleStreamEnd);
  }

  const AndroidApps = {
    async activate() {
      state.active = true; bindEvents(); clearError();
      try { const status = await refreshStatus(); if (status.ready) await loadApps(); else listMessage('Runtime to‘xtatilgan. “Runtime’ni yoqish” tugmasini bosing.'); }
      catch (error) { listMessage('Android runtime mavjud emas'); showError(error); }
    },
    deactivate() { state.active = false; closeScreen().catch(() => {}); },
    inspectApk,
    // Test va boshqa bo‘limlar uchun kichik, xavfsiz yordamchi.
    h264Codec,
  };
  window.AndroidApps = AndroidApps;
})();

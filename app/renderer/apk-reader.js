'use strict';
/* global showToast */

/**
 * APK Reader renderer: faqat trusted desktopAPI orqali lokal faylni o'qiydi.
 * Dinamik APK matnlari textContent orqali qo'shiladi, HTML sifatida bajarilmaydi.
 */
const ApkReader = (() => {
  const CATEGORY_LABELS = {
    manifest: 'Manifest', dex: 'DEX', resources: 'Resurs', native: 'Native',
    assets: 'Assets', signature: 'Imzo', other: 'Boshqa',
  };
  const CATEGORY_ICONS = {
    manifest: '📄', dex: '🧬', resources: '🎨', native: '⚙️',
    assets: '📁', signature: '🔐', other: '📎',
  };
  let api = null;
  let initialized = false;
  let sessions = new Map();
  let current = null;
  let activeTab = 'overview';
  let fileQuery = '';
  let fileCategory = 'all';
  let visibleFiles = 200;
  let loading = false;
  let previewRequest = 0;
  let previewCopyText = '';

  const byId = (id) => document.getElementById(id);
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const actionButton = (label, className, onClick) => {
    const button = make('button', className, label);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
  };
  const empty = (text) => make('div', 'apk-empty-inline', text);
  const display = (value) => {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'boolean') return value ? 'Ha' : 'Yo‘q';
    return String(value);
  };
  const errorText = (error) => error && error.message ? error.message : String(error || 'Noma’lum xato');
  const notify = (text, type = 'info') => { if (typeof showToast === 'function') showToast(text, type); };

  function formatBytes(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) return '—';
    if (number < 1024) return `${number} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = number;
    let unit = -1;
    do { size /= 1024; unit += 1; } while (size >= 1024 && unit < units.length - 1);
    return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unit]}`;
  }

  async function invoke(method, ...args) {
    if (!api || typeof api[method] !== 'function') throw new Error('Desktop API hozircha mavjud emas.');
    const result = await api[method](...args);
    if (!result || result.ok === false) throw new Error(result && result.error ? result.error : 'IPC so‘rovi bajarilmadi.');
    return result;
  }

  async function copyText(text, label = 'Matn') {
    try {
      await navigator.clipboard.writeText(String(text || ''));
      notify(`${label} nusxalandi`, 'success');
    } catch { notify('Clipboard ga kirish imkoni bo‘lmadi.', 'error'); }
  }

  function updateVisibility() {
    const hasError = byId('apkError') && !byId('apkError').hidden;
    if (byId('apkLoading')) byId('apkLoading').hidden = !loading;
    if (byId('apkEmpty')) byId('apkEmpty').hidden = loading || hasError || !!current;
    if (byId('apkContent')) byId('apkContent').hidden = loading || hasError || !current;
    if (byId('apkOpenInAndroidBtn')) byId('apkOpenInAndroidBtn').hidden = loading || !current || !current.sourcePath;
  }

  function clearError() {
    if (byId('apkError')) { byId('apkError').hidden = true; byId('apkError').textContent = ''; }
    updateVisibility();
  }

  function showError(message) {
    if (!byId('apkError')) return;
    byId('apkError').textContent = errorText(message);
    byId('apkError').hidden = false;
    updateVisibility();
  }

  function setLoading(value) { loading = Boolean(value); updateVisibility(); }

  function detail(label, value) {
    const row = make('div', 'apk-detail');
    row.append(make('span', '', label), make('b', '', display(value)));
    return row;
  }

  function status(text, kind = 'ok') { return make('span', `apk-status ${kind}`, text); }

  function renderSessionList() {
    const list = byId('apkSessionList');
    if (!list) return;
    list.replaceChildren();
    byId('apkSessionCount').textContent = String(sessions.size);
    if (!sessions.size) { list.append(empty('Hozircha APK ochilmagan.')); return; }
    for (const item of sessions.values()) {
      const row = make('div', `apk-session-row${current && current.id === item.id ? ' selected' : ''}`);
      const select = make('button', 'apk-session-select');
      select.type = 'button';
      select.title = item.fileName;
      select.append(make('b', '', item.fileName), make('small', '', `${item.packageName || 'Paket noma’lum'} · ${formatBytes(item.size)}`));
      select.addEventListener('click', () => selectSession(item.id));
      const close = actionButton('×', 'apk-session-close', () => closeSession(item.id));
      close.title = 'Sessiyani yopish';
      close.setAttribute('aria-label', `${item.fileName} sessiyasini yopish`);
      row.append(select, close);
      list.append(row);
    }
  }

  function renderHeader() {
    if (!current) return;
    const manifest = current.manifest || {};
    byId('apkFileName').textContent = current.fileName;
    byId('apkPackageName').textContent = manifest.packageName || 'Paket nomi topilmadi';
    byId('apkFormatBadge').textContent = manifest.format === 'binary' ? 'Binary AXML' : 'Matn XML';
    const stats = [
      ['Min SDK', manifest.minSdkVersion],
      ['Target SDK', manifest.targetSdkVersion],
      ['Fayllar', current.entryCount],
      ['DEX', current.stats && current.stats.dex],
      ['Resurslar', current.stats && current.stats.resources],
      ['Hajm', formatBytes(current.size)],
    ];
    const grid = byId('apkStats');
    grid.replaceChildren();
    for (const [label, value] of stats) {
      const card = make('div', 'apk-stat');
      card.append(make('span', '', label), make('b', '', display(value)));
      grid.append(card);
    }
  }

  function renderWarnings() {
    const box = byId('apkWarnings');
    box.replaceChildren();
    const warnings = current && Array.isArray(current.warnings) ? current.warnings : [];
    box.hidden = !warnings.length;
    if (!warnings.length) return;
    box.append(make('b', '', 'E’tibor bering'));
    const list = make('ul');
    for (const warning of warnings) list.append(make('li', '', warning));
    box.append(list);
  }

  function renderTabs() {
    const tabs = byId('apkTabs');
    if (!tabs) return;
    for (const tab of tabs.querySelectorAll('[data-apk-tab]')) {
      const selected = tab.getAttribute('data-apk-tab') === activeTab;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
  }

  function renderOverview(body) {
    const manifest = current.manifest || {};
    const application = manifest.application || {};
    const grid = make('div', 'apk-detail-grid');
    const values = [
      ['Paket nomi', manifest.packageName], ['Versiya kodi', manifest.versionCode],
      ['Versiya nomi', manifest.versionName], ['Min SDK', manifest.minSdkVersion],
      ['Target SDK', manifest.targetSdkVersion], ['Manifest formati', manifest.format === 'binary' ? 'Binary AXML' : 'Matn XML'],
      ['Ilova nomi / belgi', application.label], ['Ilova ikonkasi', application.icon],
      ['Round icon', application.roundIcon], ['Theme', application.theme],
      ['Fayl hajmi', formatBytes(current.size)], ['Fayllar soni', current.entryCount],
      ['Natija hajmi', formatBytes(current.totalUncompressed)], ['ABI', (current.abis || []).join(', ')],
    ];
    for (const [label, value] of values) grid.append(detail(label, value));
    body.append(grid);
    body.append(make('code', 'apk-hash', `SHA-256: ${current.sha256}`));
    body.append(actionButton('⧉ SHA-256 nusxasi', 'btn small', () => copyText(current.sha256, 'SHA-256')));
    if (application.label && String(application.label).startsWith('@')) {
      body.append(make('p', 'apk-note', 'Ilova belgisi resurs havolasi sifatida saqlandi; resources.arsc ichidagi qiymat to‘liq hal qilinmagan.'));
    }
  }

  function renderManifest(body) {
    const toolbar = make('div', 'apk-toolbar');
    toolbar.append(actionButton('⧉ XML nusxasi', 'btn small', () => copyText(current.manifest.xml, 'Manifest XML')));
    body.append(toolbar);
    if (current.manifest.format === 'binary') body.append(make('p', 'apk-note', 'Binary AXML’dan qayta yaratilgan XML; typed qiymatlar normalize qilinishi mumkin.'));
    if (!current.manifest.xml) { body.append(empty('Manifest XML topilmadi.')); return; }
    body.append(make('pre', 'apk-code', current.manifest.xml));
  }

  function renderPermissions(body) {
    const permissions = current.manifest.permissions || [];
    body.append(make('h4', 'apk-section-title', `Manifest ruxsatlari · ${permissions.length}`));
    if (!permissions.length) body.append(empty('Manifest’da ruxsati ko‘rsatilmagan.'));
    else {
      const list = make('div', 'apk-list');
      for (const permission of permissions) {
        const row = make('div', 'apk-list-row');
        const info = make('div', 'apk-list-info');
        info.append(make('b', '', permission), make('small', '', 'Android manifest ruxsati'));
        row.append(make('span', '', '🛡️'), info);
        list.append(row);
      }
      body.append(list);
    }
    const features = current.manifest.features || [];
    if (features.length) {
      body.append(make('h4', 'apk-section-title apk-subsection', `Kerakli funksiyalar · ${features.length}`));
      const list = make('div', 'apk-list');
      for (const feature of features) {
        const row = make('div', 'apk-list-row');
        const info = make('div', 'apk-list-info');
        info.append(make('b', '', display(feature.name)), make('small', '', `Majburiy: ${display(feature.required)}`));
        row.append(make('span', '', '📟'), info);
        list.append(row);
      }
      body.append(list);
    }
  }

  function filteredEntries() {
    const query = fileQuery.trim().toLocaleLowerCase('uz');
    return (current.entries || []).filter((entry) => {
      if (fileCategory !== 'all' && entry.category !== fileCategory) return false;
      return !query || entry.name.toLocaleLowerCase('uz').includes(query);
    });
  }

  function renderFileList(list) {
    const entries = filteredEntries();
    list.replaceChildren();
    if (!entries.length) { list.append(empty('Mos keluvchi fayl topilmadi.')); return; }
    for (const entry of entries.slice(0, visibleFiles)) {
      const row = make('div', 'apk-list-row');
      const info = make('div', 'apk-list-info');
      info.append(make('b', '', entry.name), make('small', '', `${CATEGORY_LABELS[entry.category] || entry.category} · ${formatBytes(entry.size)}`));
      row.append(make('span', '', CATEGORY_ICONS[entry.category] || '📎'), info, actionButton('Ko‘rish', 'btn small', () => openEntry(entry.name)));
      list.append(row);
    }
    if (entries.length > visibleFiles) {
      list.append(actionButton(`Yana ${Math.min(200, entries.length - visibleFiles)} ta ko‘rsatish`, 'btn small', () => { visibleFiles += 200; renderFileList(list); }));
    }
  }

  function renderFiles(body) {
    const toolbar = make('div', 'apk-toolbar');
    const search = make('input');
    search.type = 'search';
    search.placeholder = 'Fayl nomi bo‘yicha qidirish...';
    search.value = fileQuery;
    search.setAttribute('aria-label', 'APK fayllarini qidirish');
    const select = make('select');
    select.setAttribute('aria-label', 'Fayl turini tanlang');
    for (const [value, label] of [['all', 'Barcha turlar'], ...Object.entries(CATEGORY_LABELS)]) {
      const option = make('option', '', label); option.value = value; select.append(option);
    }
    select.value = fileCategory;
    const list = make('div', 'apk-list');
    search.addEventListener('input', () => { fileQuery = search.value; visibleFiles = 200; renderFileList(list); });
    select.addEventListener('change', () => { fileCategory = select.value; visibleFiles = 200; renderFileList(list); });
    toolbar.append(search, select);
    body.append(toolbar, list);
    renderFileList(list);
  }

  function renderDex(body) {
    const dex = current.dex || [];
    body.append(make('h4', 'apk-section-title', `DEX fayllari · ${dex.length}`));
    if (!dex.length) { body.append(empty('APK ichidagi DEX fayli topilmadi.')); return; }
    for (const item of dex) {
      const section = make('section', 'apk-subsection');
      const head = make('div', 'apk-list-row');
      const info = make('div', 'apk-list-info');
      info.append(make('b', '', item.name), make('small', '', item.valid ? `DEX ${display(item.version)} · ${formatBytes(item.size)}` : display(item.error)));
      head.append(make('span', '', '🧬'), info, item.valid ? status('Tahlil qilingan', 'ok') : status('Xato', 'bad'), actionButton('Bayt', 'btn small', () => openEntry(item.name)));
      section.append(head);
      if (item.valid) {
        const grid = make('div', 'apk-detail-grid');
        for (const [label, value] of [
          ['Strings', item.strings], ['Types', item.types], ['Protos', item.protos],
          ['Fields', item.fields], ['Methods', item.methods], ['Classes', item.classes],
          ['Header', formatBytes(item.headerSize)], ['Data', formatBytes(item.dataSize)],
        ]) grid.append(detail(label, value));
        section.append(grid);
      }
      body.append(section);
    }
  }

  function renderResources(body) {
    const resources = current.resources || { present: false };
    const grid = make('div', 'apk-detail-grid');
    for (const [label, value] of [
      ['Mavjud', resources.present ? 'Ha' : 'Yo‘q'], ['Hajm', resources.present ? formatBytes(resources.size) : '—'],
      ['Header hajm', resources.headerSize], ['Resurs fayllari', (current.entries || []).filter((entry) => entry.category === 'resources').length],
      ['Paketlar', resources.packageCount], ['Holat', resources.valid ? 'Tahlil qilingan' : (resources.error || 'Ma’lumot yo‘q')],
    ]) grid.append(detail(label, value));
    body.append(grid);
    body.append(make('p', 'apk-note', 'Resurs fayllari va ARSC boshi ko‘rsatiladi. Ilova belgisi/matnlarining resurs qiymatlari to‘liq hal qilinmaydi.'));
    const entries = (current.entries || []).filter((entry) => entry.category === 'resources').slice(0, 100);
    body.append(make('h4', 'apk-section-title apk-subsection', `Resurs fayllari · ${entries.length}${entries.length === 100 ? ' (cheklangan)' : ''}`));
    if (!entries.length) { body.append(empty('Resurs fayllari topilmadi.')); return; }
    const list = make('div', 'apk-list');
    for (const entry of entries) {
      const row = make('div', 'apk-list-row');
      const info = make('div', 'apk-list-info');
      info.append(make('b', '', entry.name), make('small', '', formatBytes(entry.size)));
      row.append(make('span', '', '🎨'), info, actionButton('Ko‘rish', 'btn small', () => openEntry(entry.name)));
      list.append(row);
    }
    body.append(list);
  }

  function renderSignature(body) {
    const signature = current.signature || {};
    const block = signature.apkSigningBlock || {};
    body.append(make('p', 'apk-note', signature.note || 'Imzo strukturasi aniqlanadi; kriptografik tasdiqlangan deb da’vo qilinmaydi.'));
    const grid = make('div', 'apk-detail-grid');
    for (const [label, value] of [
      ['V1 fayllari', (signature.v1Files || []).length],
      ['APK Signing Block', block.present ? (block.valid ? 'Struktura to‘g‘ri' : 'Buzilgan') : 'Topilmadi'],
      ['Tanilgan sxemalar', (block.schemes || []).join(', ')],
      ['Kriptografik tekshirish', 'Bajarilmagan'],
    ]) grid.append(detail(label, value));
    body.append(grid);

    body.append(make('h4', 'apk-section-title apk-subsection', `V1 imzo fayllari · ${(signature.v1Files || []).length}`));
    if (!(signature.v1Files || []).length) body.append(empty('META-INF ichida tanilgan V1 imzo fayllari yo‘q.'));
    else {
      const list = make('div', 'apk-list');
      for (const entry of signature.v1Files) {
        const row = make('div', 'apk-list-row');
        const info = make('div', 'apk-list-info');
        info.append(make('b', '', entry.name), make('small', '', formatBytes(entry.size)));
        row.append(make('span', '', '🔐'), info, actionButton('Ko‘rish', 'btn small', () => openEntry(entry.name)));
        list.append(row);
      }
      body.append(list);
    }

    body.append(make('h4', 'apk-section-title apk-subsection', `Signing block juftliklari · ${(block.pairs || []).length}`));
    if (!(block.pairs || []).length) body.append(empty('APK Signing Block juftliklari topilmadi.'));
    else {
      const list = make('div', 'apk-list');
      for (const pair of block.pairs) {
        const row = make('div', 'apk-list-row');
        const info = make('div', 'apk-list-info');
        info.append(make('b', '', pair.id), make('small', '', `${pair.scheme || 'noma’lum blok'} · ${formatBytes(pair.size)}`));
        row.append(make('span', '', '🧾'), info, status(pair.scheme || 'noma’lum', pair.scheme ? 'ok' : 'warn'));
        list.append(row);
      }
      body.append(list);
    }
  }

  function renderTab() {
    if (!current) return;
    renderTabs();
    const body = byId('apkTabBody');
    body.replaceChildren();
    if (activeTab === 'manifest') renderManifest(body);
    else if (activeTab === 'permissions') renderPermissions(body);
    else if (activeTab === 'files') renderFiles(body);
    else if (activeTab === 'dex') renderDex(body);
    else if (activeTab === 'resources') renderResources(body);
    else if (activeTab === 'signature') renderSignature(body);
    else renderOverview(body);
  }

  function renderCurrent() {
    if (current) { renderHeader(); renderWarnings(); renderTab(); }
    renderSessionList();
    updateVisibility();
  }

  async function loadSessions() {
    const result = await invoke('apkList');
    sessions = new Map((result.sessions || []).map((item) => [item.id, item]));
    renderSessionList();
  }

  async function selectSession(id) {
    try {
      const result = await invoke('apkGet', id);
      closePreview();
      current = result;
      activeTab = 'overview';
      fileQuery = ''; fileCategory = 'all'; visibleFiles = 200;
      clearError();
      renderCurrent();
    } catch (error) { showError(error); }
  }

  async function refreshSessions() {
    try {
      await loadSessions();
      if (current && !sessions.has(current.id)) current = null;
      if (current) {
        const result = await invoke('apkGet', current.id);
        current = result;
        clearError();
        renderCurrent();
      } else if (sessions.size) {
        await selectSession(sessions.keys().next().value);
      } else {
        clearError();
        renderCurrent();
      }
    } catch (error) { showError(error); }
  }

  async function openPath(filePath) {
    if (!filePath) return;
    if (!/\.apk$/i.test(String(filePath))) { showError('Faqat .apk kengaytmali faylni tanlang.'); return; }
    clearError();
    setLoading(true);
    try {
      const result = await invoke('apkOpen', filePath);
      closePreview();
      current = result;
      activeTab = 'overview';
      fileQuery = ''; fileCategory = 'all'; visibleFiles = 200;
      await loadSessions();
      renderCurrent();
      notify(`${current.fileName} tahlili tayyor`, 'success');
    } catch (error) { showError(error); }
    finally { setLoading(false); if (current && byId('apkError').hidden) renderCurrent(); }
  }

  async function chooseApk() {
    try {
      const result = await invoke('apkChoose');
      if (result.filePath) await openPath(result.filePath);
    } catch (error) { showError(error); }
  }

  function fileFromPicker(file) {
    if (!file) return;
    const filePath = api && typeof api.pathForFile === 'function' ? api.pathForFile(file) : '';
    if (filePath) openPath(filePath);
    else showError('Fayl yo‘li olindi. Iltimos, «APK tanlash» tugmasini foydalaning.');
  }

  async function closeSession(id) {
    try {
      await invoke('apkClose', id);
      sessions.delete(id);
      if (current && current.id === id) current = null;
      clearError();
      renderCurrent();
      if (!current && sessions.size) await selectSession(sessions.keys().next().value);
    } catch (error) { showError(error); }
  }

  async function clearSessions() {
    try {
      await invoke('apkClear');
      sessions.clear(); current = null; activeTab = 'overview';
      clearError(); renderCurrent();
      notify('Ochilgan APK sessiyalari yopildi. Fayllar o‘chirilmadi.', 'info');
    } catch (error) { showError(error); }
  }

  function closePreview() {
    previewRequest += 1;
    const modal = byId('apkPreviewModal');
    if (modal) modal.hidden = true;
    if (byId('apkPreviewBody')) byId('apkPreviewBody').replaceChildren();
    previewCopyText = '';
    if (byId('apkPreviewCopyBtn')) byId('apkPreviewCopyBtn').hidden = true;
  }

  function renderPreview(entry) {
    const body = byId('apkPreviewBody');
    body.replaceChildren();
    const kindLabel = entry.kind === 'text' ? 'Matn' : entry.kind === 'image' ? 'Rasm' : 'Bayt';
    let meta = `${formatBytes(entry.size)} · ${CATEGORY_LABELS[entry.category] || entry.category} · ${kindLabel}`;
    if (entry.kind === 'binary') meta += ` · ${entry.previewBytes || 0} bayt ko‘rish${entry.truncated ? ' · qisqargan ko‘rish · CRC tekshirilmadi' : ''}`;
    if (entry.normalized) meta += ' · Qayta yaratilgan XML';
    if (entry.warning) meta += ` · ${entry.warning}`;
    byId('apkPreviewMeta').textContent = meta;
    const copy = byId('apkPreviewCopyBtn');
    copy.hidden = false;
    copy.title = 'Nusxa olish';
    previewCopyText = '';
    if (entry.kind === 'text') {
      body.append(make('pre', 'apk-code', entry.text || ''));
      previewCopyText = entry.text || '';
    } else if (entry.kind === 'image') {
      const image = make('img'); image.src = entry.dataUrl; image.alt = entry.name;
      body.append(image); copy.hidden = true;
    } else if (entry.kind === 'binary') {
      body.append(make('pre', 'apk-hex', entry.hex || ''));
      previewCopyText = entry.hex || '';
      if (!entry.complete) copy.title = 'Faqat olingan preview baytlari nusxalanadi';
    } else body.append(empty('Bu fayl uchun preview mavjud emas.'));
    if (!previewCopyText) copy.hidden = true;
  }

  async function openEntry(entryName) {
    if (!current) return;
    const request = ++previewRequest;
    const modal = byId('apkPreviewModal');
    modal.hidden = false;
    byId('apkPreviewTitle').textContent = entryName;
    byId('apkPreviewMeta').textContent = 'Fayl o‘qilmoqda...';
    byId('apkPreviewBody').replaceChildren(make('div', 'apk-preview-loading', 'Preview tayyorlanmoqda...'));
    byId('apkPreviewCopyBtn').hidden = true;
    try {
      const result = await invoke('apkEntry', current.id, entryName);
      if (request !== previewRequest) return;
      renderPreview(result.entry);
    } catch (error) {
      if (request !== previewRequest) return;
      byId('apkPreviewMeta').textContent = 'Preview xatosi';
      byId('apkPreviewBody').replaceChildren(empty(errorText(error)));
    }
  }

  function bindEvents() {
    byId('apkChooseBtn').addEventListener('click', chooseApk);
    byId('apkEmptyChooseBtn').addEventListener('click', chooseApk);
    byId('apkOpenInAndroidBtn').addEventListener('click', () => {
      if (!current || !current.sourcePath) return;
      if (typeof switchView === 'function') switchView('android');
      if (window.AndroidApps && typeof window.AndroidApps.inspectApk === 'function') {
        window.AndroidApps.inspectApk(current.sourcePath);
      }
    });
    byId('apkRefreshBtn').addEventListener('click', () => refreshSessions());
    byId('apkClearBtn').addEventListener('click', clearSessions);
    byId('apkCloseCurrentBtn').addEventListener('click', () => { if (current) closeSession(current.id); });
    byId('apkPreviewCloseBtn').addEventListener('click', closePreview);
    byId('apkPreviewDoneBtn').addEventListener('click', closePreview);
    byId('apkPreviewCopyBtn').addEventListener('click', () => { if (previewCopyText) copyText(previewCopyText, 'Preview'); });
    byId('apkPreviewModal').addEventListener('click', (event) => { if (event.target === byId('apkPreviewModal')) closePreview(); });

    const dropzone = byId('apkDropZone');
    dropzone.addEventListener('click', chooseApk);
    dropzone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); chooseApk(); }
    });
    for (const name of ['dragenter', 'dragover']) dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.add('dragover'); });
    for (const name of ['dragleave', 'drop']) dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.remove('dragover'); });
    dropzone.addEventListener('drop', (event) => {
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) fileFromPicker(file);
    });
    byId('apkFileInput').addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      fileFromPicker(file);
    });

    byId('apkTabs').addEventListener('click', (event) => {
      const tab = event.target.closest && event.target.closest('[data-apk-tab]');
      if (!tab || !current) return;
      activeTab = tab.getAttribute('data-apk-tab');
      renderTab();
    });
    byId('apkTabs').addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      const tabs = [...byId('apkTabs').querySelectorAll('[data-apk-tab]')];
      const index = tabs.findIndex((tab) => tab.getAttribute('data-apk-tab') === activeTab);
      const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      if (next) { event.preventDefault(); activeTab = next.getAttribute('data-apk-tab'); renderTab(); next.focus(); }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && byId('apkPreviewModal') && !byId('apkPreviewModal').hidden) closePreview();
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;
    api = window.desktopAPI || null;
    bindEvents();
    refreshSessions();
  }

  function activate() { init(); refreshSessions(); }
  function deactivate() { closePreview(); }

  return { init, activate, deactivate, openPath };
})();

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => ApkReader.init(), { once: true });
else ApkReader.init();

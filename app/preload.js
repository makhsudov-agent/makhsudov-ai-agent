'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  // Window control
  windowAction: (action) => ipcRenderer.invoke('window:action', action),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onMaximizeChange: (cb) => {
    const handler = (_, val) => cb(val);
    ipcRenderer.on('window:maximized-change', handler);
    return () => ipcRenderer.removeListener('window:maximized-change', handler);
  },

  // Server Process Manager
  getServerStatus: () => ipcRenderer.invoke('server:status'),
  startServer: () => ipcRenderer.invoke('server:start'),
  stopServer: () => ipcRenderer.invoke('server:stop'),
  restartServer: () => ipcRenderer.invoke('server:restart'),
  getServerLogs: (limit) => ipcRenderer.invoke('server:getLogs', limit),
  clearServerLogs: () => ipcRenderer.invoke('server:clearLogs'),

  // Bot paneli API: so'rovni main jarayon token bilan yuboradi (renderer tarmoqqa chiqmaydi)
  panelApi: (endpoint, method = 'GET', body = null) => ipcRenderer.invoke('panel:api', { endpoint, method, body }),

  // Real-time server events
  onServerLog: (cb) => {
    const handler = (_, log) => cb(log);
    ipcRenderer.on('server:log', handler);
    return () => ipcRenderer.removeListener('server:log', handler);
  },
  onServerStatusChange: (cb) => {
    const handler = (_, status) => cb(status);
    ipcRenderer.on('server:status-change', handler);
    return () => ipcRenderer.removeListener('server:status-change', handler);
  },
  onSetupOperation: (cb) => {
    const handler = (_, operation) => cb(operation);
    ipcRenderer.on('setup:operation', handler);
    return () => ipcRenderer.removeListener('setup:operation', handler);
  },

  // Shell & Dialogs
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  openDialer: (number) => ipcRenderer.invoke('shell:openDialer', number),
  chooseFolder: (title) => ipcRenderer.invoke('dialog:chooseFolder', title),
  chooseFile: (opts) => ipcRenderer.invoke('dialog:chooseFile', opts),
  // APK Reader: lokal APK'ni o‘qish, tahlil qilish va preview qilish.
  apkChoose: () => ipcRenderer.invoke('apk:choose'),
  apkOpen: (filePath) => ipcRenderer.invoke('apk:open', filePath),
  apkList: () => ipcRenderer.invoke('apk:list'),
  apkGet: (sessionId) => ipcRenderer.invoke('apk:get', sessionId),
  apkEntry: (sessionId, entryName) => ipcRenderer.invoke('apk:entry', { sessionId, entryName }),
  apkClose: (sessionId) => ipcRenderer.invoke('apk:close', sessionId),
  apkClear: () => ipcRenderer.invoke('apk:clear'),
  // Android ilovalar: runtime, app manager va yashirin ekran oqimi.
  androidStatus: () => ipcRenderer.invoke('android:status'),
  androidStart: () => ipcRenderer.invoke('android:start'),
  androidStop: () => ipcRenderer.invoke('android:stop'),
  androidApps: (details = true) => ipcRenderer.invoke('android:apps', { details }),
  androidAppInfo: (pkg) => ipcRenderer.invoke('android:appInfo', pkg),
  androidChooseApk: () => ipcRenderer.invoke('android:chooseApk'),
  androidInspect: (filePath) => ipcRenderer.invoke('android:inspect', filePath),
  androidInstall: (filePath) => ipcRenderer.invoke('android:install', filePath),
  androidLaunch: (pkg) => ipcRenderer.invoke('android:launch', pkg),
  androidOpen: (payload) => ipcRenderer.invoke('android:open', payload),
  androidInput: (message) => ipcRenderer.invoke('android:input', message),
  androidBack: () => ipcRenderer.invoke('android:back'),
  androidCloseStream: () => ipcRenderer.invoke('android:closeStream'),
  androidForceStop: (pkg) => ipcRenderer.invoke('android:forceStop', pkg),
  androidUninstall: (pkg) => ipcRenderer.invoke('android:uninstall', pkg),
  androidClearData: (pkg) => ipcRenderer.invoke('android:clearData', pkg),
  onAndroidSize: (cb) => {
    const handler = (_, value) => cb(value);
    ipcRenderer.on('android:size', handler);
    return () => ipcRenderer.removeListener('android:size', handler);
  },
  onAndroidVideo: (cb) => {
    const handler = (_, value) => cb(value);
    ipcRenderer.on('android:video', handler);
    return () => ipcRenderer.removeListener('android:video', handler);
  },
  onAndroidStreamEnd: (cb) => {
    const handler = (_, value) => cb(value);
    ipcRenderer.on('android:streamEnd', handler);
    return () => ipcRenderer.removeListener('android:streamEnd', handler);
  },
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } }, // sudrab tashlangan fayl
  savePastedImage: (dataUrl) => ipcRenderer.invoke('chat:pasteImage', dataUrl),

  // Obsidian vaulti (ikkinchi miya)
  vaultFind: () => ipcRenderer.invoke('vault:find'),
  vaultCreate: () => ipcRenderer.invoke('vault:create'),
  vaultUse: (folder) => ipcRenderer.invoke('vault:use', folder),
  vaultOpen: (rel) => ipcRenderer.invoke('vault:open', rel),

  // Env file editor
  readEnv: () => ipcRenderer.invoke('env:read'),
  saveEnv: (content) => ipcRenderer.invoke('env:save', content),
  testKey: (provider, key) => ipcRenderer.invoke('key:test', { provider, key }),

  // Agent hisobi kuzatuvi (bot/data/ghost.json): darhol kuchga kiradi
  readGhost: () => ipcRenderer.invoke('ghost:read'),
  saveGhost: (patch) => ipcRenderer.invoke('ghost:save', patch),

  // App Metadata & Updater
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),
  checkUpdate: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  applyUpdate: (opts) => ipcRenderer.invoke('updater:apply', { force: Boolean(opts && opts.force) }),
  onUpdateAvailable: (cb) => {
    const handler = (_, info) => cb(info);
    ipcRenderer.on('updater:available', handler);
    return () => ipcRenderer.removeListener('updater:available', handler);
  },
  onUpdateProgress: (cb) => {
    const handler = (_, progress) => cb(progress);
    ipcRenderer.on('updater:download-progress', handler);
    return () => ipcRenderer.removeListener('updater:download-progress', handler);
  },
  runDiagnostics: () => ipcRenderer.invoke('system:diagnose'),
  launchSidecar: () => ipcRenderer.invoke('sidecar:launch'),
  exportHistory: () => ipcRenderer.invoke('history:export'),
  relaunchApp: () => ipcRenderer.invoke('app:relaunch'),

  // Sozlash ustasi
  setupStatus: () => ipcRenderer.invoke('setup:status'),
  setupRead: () => ipcRenderer.invoke('setup:read'),
  setupSave: (payload) => ipcRenderer.invoke('setup:save', payload),
  // Instagram Graph API: token renderer'ga berilmaydi.
  instagramStatus: () => ipcRenderer.invoke('instagram:status'),
  instagramVerify: () => ipcRenderer.invoke('instagram:verify'),
  instagramOAuthStart: () => ipcRenderer.invoke('instagram:oauthStart'),
  instagramRefreshToken: () => ipcRenderer.invoke('instagram:refreshToken'),
  instagramProfile: () => ipcRenderer.invoke('instagram:profile'),
  instagramMedia: (options = {}) => ipcRenderer.invoke('instagram:media', options),
  instagramStories: () => ipcRenderer.invoke('instagram:stories'),
  instagramInsights: (options = {}) => ipcRenderer.invoke('instagram:insights', options),
  instagramMediaInsights: (id, options = {}) => ipcRenderer.invoke('instagram:mediaInsights', { id, ...options }),
  instagramArchive: (id, thumbnail = false, childId = '') => ipcRenderer.invoke('instagram:archive', { id, thumbnail, childId }),
  instagramArchiveStory: (id) => ipcRenderer.invoke('instagram:archiveStory', { id }),
  instagramArchiveProfile: () => ipcRenderer.invoke('instagram:archiveProfile'),
  instagramArchiveList: () => ipcRenderer.invoke('instagram:archiveList'),
  instagramRevealArchive: (key) => ipcRenderer.invoke('instagram:revealArchive', { key }),
  instagramDeleteArchive: (key) => ipcRenderer.invoke('instagram:deleteArchive', { key }),
  instagramSaveMedia: (key) => ipcRenderer.invoke('instagram:saveMedia', { key }),
  instagramPublish: (payload) => ipcRenderer.invoke('instagram:publish', payload),
  instagramComments: (id, options = {}) => ipcRenderer.invoke('instagram:comments', { id, ...options }),
  instagramComment: (id, message) => ipcRenderer.invoke('instagram:comment', { id, message }),
  instagramReply: (id, message) => ipcRenderer.invoke('instagram:reply', { id, message }),
  instagramHideComment: (id, hide = true) => ipcRenderer.invoke('instagram:hideComment', { id, hide }),
  instagramDeleteComment: (id) => ipcRenderer.invoke('instagram:deleteComment', { id }),
  instagramMessages: () => ipcRenderer.invoke('instagram:messages'),
  instagramPrivateReply: (id, message, mediaId = '') => ipcRenderer.invoke('instagram:privateReply', { id, message, mediaId }),

  accountStatus: (accountId = 'primary') => ipcRenderer.invoke('account:status', { accountId }),
  accountLink: (apiId, apiHash, accountId = '') => ipcRenderer.invoke('account:link', { apiId, apiHash, accountId }),
  accountLinkAdditional: (accountId) => ipcRenderer.invoke('account:link', { accountId }),
  account2faSubmit: (password) => ipcRenderer.invoke('account:2faSubmit', { password }),
  account2faCancel: () => ipcRenderer.invoke('account:2faCancel'),
  onAccount2faRequest: (cb) => {
    const handler = (_, request) => cb(request);
    ipcRenderer.on('account:2fa-request', handler);
    return () => ipcRenderer.removeListener('account:2fa-request', handler);
  },
  onAccount2faClose: (cb) => {
    const handler = (_, request) => cb(request);
    ipcRenderer.on('account:2fa-close', handler);
    return () => ipcRenderer.removeListener('account:2fa-close', handler);
  },
  accountAttach: () => ipcRenderer.invoke('account:attach'),
  accountAttachMany: () => ipcRenderer.invoke('account:attachMany'),
  accountStageDropped: (file) => {
    let real = '';
    try { real = webUtils.getPathForFile(file); } catch { /* File emas */ }
    return real ? ipcRenderer.invoke('account:stagePath', { file: real }) : Promise.resolve({ ok: false, error: 'no-path' });
  },
  accountRelease: (file) => ipcRenderer.invoke('account:release', { file }),
  accountStageData: (dataUrl) => ipcRenderer.invoke('account:stageData', { dataUrl }),
  accountStageAudio: (dataUrl) => ipcRenderer.invoke('account:stageAudio', { dataUrl }),
  accountSaveMedia: (dataUrl, name) => ipcRenderer.invoke('account:saveMedia', { dataUrl, name }),
  accountSaveCached: (key) => ipcRenderer.invoke('account:saveCached', { key }),
  accountReadCached: (key) => ipcRenderer.invoke('account:readCached', { key }),
  accountSaveTarget: (name, ask) => ipcRenderer.invoke('account:saveTarget', { name, ask: !!ask }),
  accountShowSaved: (token) => ipcRenderer.invoke('account:showSaved', { token }),
  accountSaveText: (text, name, format) => ipcRenderer.invoke('account:saveText', { text, name, format }),
  accountNotify: (note) => ipcRenderer.invoke('account:notify', note),
  onAccountNotify: (cb) => {
    const handler = (_, id) => cb(id);
    ipcRenderer.on('account:notify-open', handler);
    return () => ipcRenderer.removeListener('account:notify-open', handler);
  },
  onCallState: (cb) => {
    const handler = (_, snapshot) => cb(snapshot);
    ipcRenderer.on('call:state', handler);
    return () => ipcRenderer.removeListener('call:state', handler);
  },
  accountRead: (file) => ipcRenderer.invoke('account:read', { file }),
  engineStatus: () => ipcRenderer.invoke('engine:status'),
  engineInstall: (kind) => ipcRenderer.invoke('engine:install', kind),
  engineLogin: (kind) => ipcRenderer.invoke('engine:login', kind),
  detectOwner: (token) => ipcRenderer.invoke('tg:detectOwner', { token }),
  cloudLoginStart: (token, ownerId) => ipcRenderer.invoke('cloud:loginStart', { token, ownerId }),
  cloudLoginPoll: () => ipcRenderer.invoke('cloud:loginPoll'),
  cloudAccount: () => ipcRenderer.invoke('cloud:account'),
  toolsStatus: () => ipcRenderer.invoke('tools:status'),
  toolsInstall: (id) => ipcRenderer.invoke('tools:install', id),

  // Avtomatik sozlash
  autoStatus: () => ipcRenderer.invoke('setup:auto:status'),
  autoStart: (options) => ipcRenderer.invoke('setup:auto:start', options),
  autoRetry: (id) => ipcRenderer.invoke('setup:auto:retry', id),
  autoSkip: (id) => ipcRenderer.invoke('setup:auto:skip', id),
  autoStop: () => ipcRenderer.invoke('setup:auto:stop'),
  autoReopen: () => ipcRenderer.invoke('setup:auto:reopen'),
  clipToken: () => ipcRenderer.invoke('setup:clipToken'),
  onAutopilot: (cb) => {
    const handler = (_, snap) => cb(snap);
    ipcRenderer.on('setup:autopilot', handler);
    return () => ipcRenderer.removeListener('setup:autopilot', handler);
  },
});

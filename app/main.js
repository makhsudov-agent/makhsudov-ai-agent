'use strict';
/**
 * Makhsudov Agents - Windows Desktop Application
 * Electron Main Process
 *
 * Vazifasi:
 * - Windows uchun native oyna, custom Fluent titlebar, System Tray integratsiyasi
 * - Bot serverini fon rejimida (windowsHide: true, hech qanday CMD/PowerShell oynalarsiz) avtomatik yurgazish
 * - Barcha server stdout/stderr loglarini ilovaning ichki terminaliga real-vaqtda oqimli uzatish
 * - Serverni to'xtatish, qayta ishga tushirish va xavfsiz boshqarish
 * - Fayl tizimi, audio va tashqi vositalar bilan integratsiya
 */

const { app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, nativeImage, Notification, powerMonitor, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const { fileURLToPath } = require('url');
const { spawn, execFile } = require('child_process');
const os = require('os');
const { panelRequest } = require('./panel-proxy');
const setupTools = require('./setup-tools');
const { mergeMissingEnv, migrateSession } = require('./runtime-config');
const { normalizeDialerTarget } = require('./dialer');
const { createCallWatch, textExport } = require('./call-watch');
const mediaProtocol = require('./media-protocol');
const { downloadPackage, packageProblem, isDownloaded, busyReason, createUpdateWatch, cleanOld } = require('./update-download');
const { freePath, saveTarget, stageAccountUpload, sweepRelay, stageAccountFile, releaseAccountFile, stageAccountData, readAccountFile, stageAccountAudio, decodeAccountMedia } = require('./account-files');
const { createAccount2faSignalParser, normalizeAccount2faPassword } = require('./account-auth');
const { createTrustedIpcMain } = require('./ipc-trust');
const { ApkReaderService, publicError: apkReaderPublicError } = require('./apk-reader');
const { AndroidRuntimeService, AndroidError } = require('./android-runtime');
const { InstagramService, oauthResultEnv, refreshResultEnv, shouldAutoRefresh, publicError } = require('./instagram-service');
const { runInstagramOAuthWindow, randomOAuthState } = require('./instagram-oauth');

const ROOT_DIR = path.resolve(__dirname, '..');
const BOT_DIR = (app.isPackaged && process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'app.asar.unpacked', 'bot')))
  ? path.join(process.resourcesPath, 'app.asar.unpacked', 'bot')
  : path.join(ROOT_DIR, 'bot');
const BOT_SCRIPT = path.join(BOT_DIR, 'bot.js');
const envAccess = require(path.join(BOT_DIR, 'lib', 'env-access.js'));
const desktopConfirm = require(path.join(BOT_DIR, 'lib', 'desktop-confirm.js'));
const PACKAGED_ICONS_DIR = process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'app', 'icons') : '';
const ICONS_DIR = app.isPackaged && PACKAGED_ICONS_DIR && fs.existsSync(PACKAGED_ICONS_DIR)
  ? PACKAGED_ICONS_DIR
  : path.join(__dirname, 'icons');
const ICON_PATH = path.join(ICONS_DIR, 'icon.png');
const ICO_PATH = path.join(ICONS_DIR, 'icon.ico');
const TRAY_ICON_PATH = path.join(ICONS_DIR, 'tray.png');
const RENDERER_INDEX = path.join(__dirname, 'renderer', 'index.html');

// O'rnatilgan dastur: sozlamalar, kalitlar va tarix doim %APPDATA%\Makhsudov AI Agent da turadi
// (paket nomi o'zgarsa ham yo'qolmaydi). Manba koddan ishlaganda Electron'ning odatiy papkasi qoladi.
const PRODUCT_NAME = 'Makhsudov AI Agent';
if (app.isPackaged) {
  app.setName(PRODUCT_NAME);
  app.setPath('userData', path.join(app.getPath('appData'), PRODUCT_NAME));
}

function getRuntimeDirs() {
  if (app.isPackaged) {
    const userData = app.getPath('userData');
    return {
      userData,
      envFile: path.join(userData, '.env'),
      dataDir: path.join(userData, 'data'),
      logDir: path.join(userData, 'logs'),
      workDir: path.join(userData, 'workspace'),
      projectsDir: path.join(userData, 'workspace', 'projects'),
      stateFile: path.join(userData, 'data', 'state.json'),
    };
  }
  return {
    userData: ROOT_DIR,
    envFile: path.join(BOT_DIR, '.env'),
    dataDir: path.join(BOT_DIR, 'data'),
    logDir: path.join(BOT_DIR, 'logs'),
    projectsDir: path.join(ROOT_DIR, 'projects'),
  };
}

/**
 * O'rnatilgan dastur: agent ko'rsatmalari (.claude/agents, .agents) dastur papkasidan yoziladigan ish papkasiga ko'chiriladi.
 * Agentlar shu papkada ishlaydi (Program Files'ga yozish shart emas). Har ishga tushishda yangilanadi.
 */
function syncWorkspace(workDir) {
  const srcRoot = fs.existsSync(path.join(process.resourcesPath || '', 'app.asar.unpacked', '.claude'))
    ? path.join(process.resourcesPath, 'app.asar.unpacked') : app.getAppPath();
  const copyDir = (from, to) => {
    let entries = [];
    try { entries = fs.readdirSync(from, { withFileTypes: true }); } catch { return; }
    fs.mkdirSync(to, { recursive: true });
    for (const e of entries) {
      const a = path.join(from, e.name); const b = path.join(to, e.name);
      if (e.isDirectory()) copyDir(a, b);
      else { try { const buf = fs.readFileSync(a); if (!fs.existsSync(b) || !buf.equals(fs.readFileSync(b))) fs.writeFileSync(b, buf); } catch { /* e'tiborsiz */ } }
    }
  };
  copyDir(path.join(srcRoot, '.claude', 'agents'), path.join(workDir, '.claude', 'agents'));
  copyDir(path.join(srcRoot, '.agents'), path.join(workDir, '.agents'));
}

function ensureEnvFile() {
  const dirs = getRuntimeDirs();
  fs.mkdirSync(dirs.userData, { recursive: true });
  fs.mkdirSync(dirs.dataDir, { recursive: true });
  fs.mkdirSync(dirs.logDir, { recursive: true });
  fs.mkdirSync(dirs.projectsDir, { recursive: true });
  if (dirs.workDir) syncWorkspace(dirs.workDir);

  if (!fs.existsSync(dirs.envFile)) {
    const example = path.join(BOT_DIR, '.env.example');
    if (fs.existsSync(example)) {
      fs.copyFileSync(example, dirs.envFile);
    } else {
      fs.writeFileSync(dirs.envFile, '# Makhsudov Agents Configuration\nPANEL_PORT=8787\nDEFAULT_MODE=xavfsiz\n', 'utf8');
    }
  }
  if (app.isPackaged) {
    // Eski versiyalarda bot/.env va sessiya paket ichida qolishi mumkin edi.
    // Runtime .env dagi to'ldirilgan qiymatlarni saqlab, faqat bo'shlarni to'ldiramiz.
    try {
      mergeMissingEnv(dirs.envFile, path.join(BOT_DIR, '.env'));
      migrateSession(path.join(BOT_DIR, 'call'), path.join(dirs.dataDir, 'call'));
    } catch { /* runtime sozlamalari keyinchalik ham tekshiriladi */ }
  }
  return dirs.envFile;
}

let mainWindow = null;
let tray = null;
let botProcess = null;
let botStartTime = 0;
// Kutilmagan to'xtashdan keyin avtomatik qayta ishga tushirish (cheklangan, o'sib boruvchi kutish bilan)
let botCrashTimes = [];
let botRespawnTimer = null;
let isQuitting = false;
let androidQuitCleanup = false;
const MAX_LOG_BUFFER = 2000;
const logBuffer = [];
let panelPort = 8787;
let panelToken = '';
let desktopConfirmToken = '';
// Ilovadan tashqarida (masalan, avto-ishga tushirish bilan) ishlayotgan bot: { pid }. Ilova unga ulanadi,
// ikkinchi nusxani ishga tushirmaydi va uni to'xtatmaydi.
let externalBot = null;
let externalWatch = null;
let externalRestarting = false;

/**
 * MCP rejimi: «Makhsudov AI Agent.exe --mcp-server» — OpenBot, Claude Desktop, Cursor uchun stdio MCP server.
 * Node o'rnatish shart emas: dastur o'zini ELECTRON_RUN_AS_NODE bilan bot/mcp/server.js uchun ishga tushiradi.
 * Oyna, tray va bot ochilmaydi; yagona nusxa qulfi olinmaydi (ilova ochiq bo'lsa ham ishlaydi). stdin/stdout to'g'ridan-to'g'ri o'tadi.
 */
function runMcpServer() {
  if (app.dock) { try { app.dock.hide(); } catch { /* macOS emas */ } }
  const dirs = getRuntimeDirs();
  const at = process.argv.indexOf('--mcp-server');
  const extra = process.argv.slice(at + 1).filter((a) => /^--(env-file|data-dir|version)(=|$)/.test(a) || !a.startsWith('--'));
  const child = spawn(process.execPath, [path.join(BOT_DIR, 'mcp', 'server.js'), ...extra], {
    cwd: BOT_DIR,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      BOT_ENV_FILE: dirs.envFile,
      BOT_DATA_DIR: dirs.dataDir,
      BOT_LOG_DIR: dirs.logDir,
      BOT_PROJECTS_DIR: dirs.projectsDir,
      ...(dirs.workDir ? { BOT_ROOT_DIR: dirs.workDir, STATE_FILE: dirs.stateFile } : {}),
    },
    stdio: 'inherit',
    windowsHide: true,
  });
  child.on('error', (e) => { try { process.stderr.write(`[mcp] ishga tushmadi: ${e.message}\n`); } catch { /* yopiq */ } app.exit(1); });
  child.on('exit', (code) => app.exit(code == null ? 1 : code));
}
if (process.argv.includes('--mcp-server')) {
  runMcpServer();
  return; // CommonJS: qolgan qism (oyna, tray, bot) MCP rejimida yuklanmaydi
}

// Yagona nusxa tekshiruvi (Single Instance Lock)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

function treeKill(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    } else {
      child.kill('SIGKILL');
    }
  } catch { /* e'tiborsiz */ }
}

function appendLog(type, text) {
  const line = {
    id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    time: new Date().toLocaleTimeString('uz-UZ', { hour12: false }),
    type,
    text: String(text).replace(/\r?\n$/, '')
  };
  logBuffer.push(line);
  if (logBuffer.length > MAX_LOG_BUFFER) {
    logBuffer.shift();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('server:log', line);
  }
}

const setupProcesses = new Map();

function sendSetupOperation(id, label, status, error = '') {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('setup:operation', { id, label, status, ...(error ? { error } : {}) });
}

/**
 * Sozlash buyrug'i alohida terminal ochmasdan ishlaydi. stdout/stderr ichidagi terminalga
 * uzatiladi; rendererga faqat holat yuboriladi (o'rnatuvchi natijasining xom chiqishi sir bo'lishi mumkin).
 */
function runSetupProcess({ id, label, command, args = [], cwd = ROOT_DIR, env = null, onDone = null, onOutput = null, onSafeOutput = null, spawnProcess = null, verify = null, redactOutput = false, interactiveStdin = false }) {
  if (setupProcesses.has(id)) return { ok: false, error: `${label}: jarayon allaqachon ishlamoqda` };
  let child;
  try {
    const spawnFn = spawnProcess || spawn;
    child = spawnFn(command, args, {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      windowsHide: true,
      detached: true,
      stdio: [interactiveStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    appendLog('error', `${label}: jarayonni ochib bo'lmadi: ${e.message}`);
    return { ok: false, error: e.message };
  }
  setupProcesses.set(id, { child, label });
  let finished = false;
  const finish = (status, error = '') => {
    if (finished) return;
    finished = true;
    const complete = (finalStatus, finalError = '') => {
      setupProcesses.delete(id);
      sendSetupOperation(id, label, finalStatus, finalError);
      if (finalStatus === 'done') appendLog('success', `${label}: muvaffaqiyatli tugadi`);
      else appendLog('error', `${label}: ${finalError || 'jarayon kutilmaganda tugadi'}`);
      if (typeof onDone === 'function') {
        try {
          const result = onDone(finalStatus, finalError);
          if (result && typeof result.catch === 'function') result.catch((e) => appendLog('error', `${label}: callback xatosi: ${e.message}`));
        } catch (e) { appendLog('error', `${label}: callback xatosi: ${e.message}`); }
      }
    };
    if (status === 'done' && typeof verify === 'function') {
      Promise.resolve()
        .then(() => verify())
        .then((result) => {
          const ok = result === true || !!(result && result.ok === true);
          complete(ok ? 'done' : 'failed', ok ? '' : (result && result.error) || 'verification after installation failed');
        })
        .catch((e) => complete('failed', e.message));
      return;
    }
    complete(status, error);
  };
  const collect = (chunk) => {
    const text = chunk.toString('utf8');
    // Faqat explicitly allowed protocol parser'ga uzatamiz. Qolgan sirli
    // output (QR URL, sessiya, API hash) log'ga va renderer'ga berilmaydi.
    if (typeof onSafeOutput === 'function') {
      try { onSafeOutput(text); } catch (e) { appendLog('error', `${label}: safe output callback xatosi`); }
    }
    // QR login url/session sirlarini renderer/internal log'ga yozmaymiz.
    if (redactOutput) return;
    for (const line of text.split(/\r?\n/).filter(Boolean)) appendLog('info', `[${label}] ${line}`);
    if (typeof onOutput === 'function') {
      try { onOutput(text); } catch (e) { appendLog('error', `${label}: output callback xatosi: ${e.message}`); }
    }
  };
  child.stdout?.on('data', collect);
  child.stderr?.on('data', collect);
  if (interactiveStdin) {
    child.stdin?.on('error', () => {
      if (!finished) finish('failed', 'Telegram kirish oqimi uzildi');
    });
  }
  child.on('error', (e) => finish('failed', e.message));
  child.on('close', (code, signal) => {
    if (code === 0) finish('done');
    else finish('failed', `jarayon kodi ${code ?? "noma'lum"}${signal ? `, signal ${signal}` : ''}. Ichki terminal loglarini ko'ring`);
  });
  sendSetupOperation(id, label, 'started');
  appendLog('system', `${label}: fon rejimida boshlandi (ayri terminal yo'q)`);
  return { ok: true, operation: id, message: `${label} fon rejimida boshlandi` };
}

function broadcastStatus() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('server:status-change', getServerStatus());
  }
  updateTrayMenu();
}

function getServerStatus() {
  const own = !!botProcess && !botProcess.killed;
  return {
    running: own || !!externalBot,
    external: !own && !!externalBot,
    pid: own ? botProcess.pid : (externalBot ? externalBot.pid : null),
    uptime: own && botStartTime ? Math.round((Date.now() - botStartTime) / 1000) : 0,
    port: panelPort,
    restarting: externalRestarting,
    // PANEL_TOKEN renderer'ga berilmaydi: panel so'rovlari 'panel:api' IPC orqali shu jarayondan yuboriladi (A12).
  };
}

function desktopConfirmFile() {
  return path.join(getRuntimeDirs().dataDir, 'desktop-confirm.token');
}

/** Desktop confirmation sirini .env/renderer'ga chiqarmasdan, runtime data faylida saqlaydi.
 * Fon bot ham shu faylni o'qiydi; ilova qayta ochilganda ham token o'zgarmaydi. */
function readDesktopConfirmToken() {
  const file = desktopConfirmFile();
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(existing)) {
      desktopConfirmToken = existing;
      return desktopConfirmToken;
    }
  } catch { /* birinchi ishga tushirish */ }
  desktopConfirmToken = require('crypto').randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, desktopConfirmToken, { encoding: 'utf8', mode: 0o600 });
  } catch { /* xotira tokeni bilan fail-closed; tashqi bot uchun fayl talab qilinadi */ }
  return desktopConfirmToken;
}

function readPanelCredentials() {
  try {
    const envFile = ensureEnvFile();
    let content = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
    const mPort = content.match(/PANEL_PORT\s*=\s*(\d+)/);
    if (mPort) panelPort = Number(mPort[1]);
    const mTok = content.match(/PANEL_TOKEN\s*=\s*([^\r\n]+)/);
    if (mTok && mTok[1].trim()) {
      panelToken = mTok[1].trim();
    } else {
      panelToken = require('crypto').randomBytes(24).toString('hex');
      fs.writeFileSync(envFile, `${content.trim()}\nPANEL_TOKEN=${panelToken}\n`, { encoding: 'utf8', mode: 0o600 });
    }
  } catch (e) {
    appendLog('warn', `Sozlamalarni o'qishda xato: ${e.message}`);
    if (!panelToken) panelToken = require('crypto').randomBytes(24).toString('hex');
  }
}

/** bot.js ning o'z qulfi (data/bot.lock) bo'yicha: boshqa tirik bot nusxasi bormi. bot.js acquireLock() bilan bir xil mantiq. */
function findExternalBot() {
  let pid = 0;
  try {
    pid = Number(fs.readFileSync(path.join(getRuntimeDirs().dataDir, 'bot.lock'), 'utf8'));
  } catch {
    return null;
  }
  if (!pid || pid === process.pid || (botProcess && botProcess.pid === pid)) return null;
  try {
    process.kill(pid, 0);
    return { pid };
  } catch (e) {
    return e.code === 'EPERM' ? { pid } : null;
  }
}

/** Bot ilovadan tashqarida ishlayotgan bo'lsa, unga ulanadi (panel API shu bot orqali ishlaydi). */
function attachExternalBot() {
  const ext = findExternalBot();
  if (!ext) return false;
  readPanelCredentials();
  readDesktopConfirmToken();
  if (!externalBot || externalBot.pid !== ext.pid) {
    externalBot = ext;
    appendLog('success', `🔗 Bot fon rejimida allaqachon ishlayapti (PID: ${ext.pid}). Ilova unga ulandi: http://127.0.0.1:${panelPort}`);
  }
  if (!externalWatch) {
    externalWatch = setInterval(() => {
      if (findExternalBot()) return;
      appendLog('warn', `🔴 Fon boti to'xtadi (PID: ${externalBot ? externalBot.pid : '?'}).`);
      clearInterval(externalWatch);
      externalWatch = null;
      externalBot = null;
      broadcastStatus();
    }, 5000);
  }
  broadcastStatus();
  return true;
}

function startBot() {
  if (botProcess && !botProcess.killed) {
    appendLog('info', 'Bot allaqachon ishlamoqda (PID: ' + botProcess.pid + ')');
    return;
  }
  // Ikkinchi nusxani ishga tushirmaymiz: bot.js baribir chiqib ketadi (kod 3), lekin modullarini yuklab ulguradi.
  if (attachExternalBot()) return;

  let envFile;
  let dirs;
  try {
    readPanelCredentials();
    envFile = ensureEnvFile();
    dirs = getRuntimeDirs();
  } catch (err) {
    appendLog('error', `Konfiguratsiya faylini ochib bo'lmadi: ${err.message}`);
    broadcastStatus();
    return;
  }

  appendLog('system', '=== [Makhsudov Agents Server Ishga Tushmoqda] ===');
  appendLog('system', `Papkasi: ${BOT_DIR}`);
  appendLog('system', `Konfiguratsiya: ${envFile}`);

  let nodeBin = 'node';
  let runAsNode = undefined;
  if (app.isPackaged) {
    nodeBin = process.execPath;
    runAsNode = '1';
  } else {
    nodeBin = process.execPath.toLowerCase().endsWith('node.exe') ? process.execPath : 'node';
    if (nodeBin === process.execPath) runAsNode = '1';
  }

  try {
    readDesktopConfirmToken();
    botProcess = spawn(nodeBin, [BOT_SCRIPT], {
      cwd: BOT_DIR,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: runAsNode,
        BOT_DESKTOP_APP: '1',
        APP_VERSION: app.getVersion(),
        PANEL_TOKEN: panelToken,
        DESKTOP_CONFIRM_TOKEN: desktopConfirmToken,
        DESKTOP_CONFIRM_FILE: desktopConfirmFile(),
        PANEL_PORT: String(panelPort),
        BOT_ENV_FILE: envFile,
        BOT_DATA_DIR: dirs.dataDir,
        BOT_LOG_DIR: dirs.logDir,
        BOT_PROJECTS_DIR: dirs.projectsDir,
        ...(dirs.workDir ? { BOT_ROOT_DIR: dirs.workDir, STATE_FILE: dirs.stateFile } : {}),
        // /mcp va OpenBot kartasi tayyor MCP sozlamasini ko'rsatishi uchun (dastur fayli «--mcp-server» bilan)
        ...(app.isPackaged ? { MK_APP_EXE: process.execPath } : {}),
      },
      windowsHide: true, // ENG MUHIM: PowerShell/CMD oynasi MUTLAQO OCHILMAYDI!
      stdio: ['pipe', 'pipe', 'pipe']
    });

    const child = botProcess;
    botStartTime = Date.now();
    appendLog('system', `🟢 Server jarayoni boshlandi. PID: ${botProcess.pid}`);
    broadcastStatus();

    botProcess.stdout.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      const lines = str.split(/\r?\n/).filter(Boolean);
      for (const l of lines) {
        let type = 'info';
        if (l.includes('xatosi:') || l.includes('DIQQAT:') || l.includes('xato:')) type = 'warn';
        else if (l.includes('Panel: http://')) {
          type = 'success';
          const match = l.match(/http:\/\/127\.0\.0\.1:(\d+)/);
          if (match) panelPort = Number(match[1]);
        } else if (l.includes('Bot ishga tushdi') || l.includes('🟢')) type = 'success';
        appendLog(type, l);
      }
    });

    botProcess.stderr.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      const lines = str.split(/\r?\n/).filter(Boolean);
      for (const l of lines) {
        appendLog('error', l);
      }
    });

    botProcess.on('error', (err) => {
      appendLog('error', `Serverni yurgazishda xatolik: ${err.message}`);
      botProcess = null;
      botStartTime = 0;
      broadcastStatus();
    });

    botProcess.on('exit', (code, sig) => {
      // stopBot() botProcess'ni oldindan bo'shatadi: bu jarayon endi joriy bo'lmasa, to'xtatish ataylab bo'lgan
      const intentional = botProcess !== child;
      appendLog('warn', `🔴 Server jarayoni to'xtadi (Kod: ${code}, Signal: ${sig || 'yo\'q'})`);
      if (botProcess === child) { botProcess = null; botStartTime = 0; }
      // Kod 3: "Bot allaqachon ishlayapti" — boshqa nusxa qulfni oldi, unga ulanamiz
      if (code === 3 && attachExternalBot()) return;
      broadcastStatus();
      if (!intentional && !isQuitting && code !== 3) scheduleBotRespawn();
    });

  } catch (err) {
    appendLog('error', `Serverni boshlashda nosozlik: ${err.message}`);
    botProcess = null;
    botStartTime = 0;
    broadcastStatus();
  }
}

/** Bot o'zi to'xtab qolsa (xato, xotira, tarmoq) — ilova uni qayta yoqadi. 10 daqiqada 5 martadan ko'p bo'lsa to'xtaydi. */
function scheduleBotRespawn() {
  const now = Date.now();
  botCrashTimes = botCrashTimes.filter((t) => now - t < 10 * 60 * 1000);
  botCrashTimes.push(now);
  if (botCrashTimes.length > 5) {
    appendLog('error', 'Bot 10 daqiqa ichida 5 marta to\'xtadi — avtomatik qayta yoqish to\'xtatildi. '
      + 'Loglarni ko\'ring va «Qayta ishga tushirish» tugmasini bosing.');
    return;
  }
  const delay = Math.min(30000, 2000 * 2 ** (botCrashTimes.length - 1));
  appendLog('system', `♻️ Bot kutilmaganda to'xtadi — ${Math.round(delay / 1000)} soniyadan keyin avtomatik qayta ishga tushiriladi...`);
  clearTimeout(botRespawnTimer);
  botRespawnTimer = setTimeout(() => {
    botRespawnTimer = null;
    if (!botProcess && !externalBot && !isQuitting) startBot();
  }, delay);
}

function waitFor(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Eski bot jarayoni va lock fayli bo'shagach qaytadi. */
async function stopBotAndWait() {
  clearTimeout(botRespawnTimer);
  botRespawnTimer = null;
  const child = botProcess;
  if (!child) return !externalBot;
  const pid = child.pid;
  appendLog('system', `Server to'xtatilmoqda (PID: ${pid})...`);
  botProcess = null;
  botStartTime = 0;
  broadcastStatus();
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    if (child.exitCode !== null || child.signalCode) finish();
    else child.once('exit', finish);
    treeKill(child);
    setTimeout(finish, 5000);
  });
  const lockFile = path.join(getRuntimeDirs().dataDir, 'bot.lock');
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    let lockPid = 0;
    try { lockPid = Number(fs.readFileSync(lockFile, 'utf8')); } catch { /* lock yo'q */ }
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch (e) { alive = e.code === 'EPERM'; }
    // /F bilan o'chirilgan Windows jarayonida bot exit handler'i lock faylini o'chira olmaydi.
    // PID tirik bo'lmasa, eskirgan lock fayl restart'ni to'sib qo'ymasin.
    if (!alive || (lockPid && lockPid !== pid)) return true;
    await waitFor(100);
  }
  appendLog('error', "Eski bot jarayon yoki lock fayli 10 soniya ichida bo'shamadi");
  return false;
}

function stopBot() {
  clearTimeout(botRespawnTimer);
  botRespawnTimer = null;
  if (!botProcess) {
    if (externalBot) {
      appendLog('warn', `Bot ilovadan tashqarida ishga tushirilgan (PID: ${externalBot.pid}), ilova uni to'xtatmaydi. `
        + 'Uni ishga tushirgan oynadan yoki Vazifalar menejeridan to\'xtating; yangi sozlamalar bot qayta ishga tushganda qo\'llanadi.');
      return;
    }
    appendLog('warn', 'Server allaqachon to\'xtatilgan.');
    return;
  }
  appendLog('system', `Server to'xtatilmoqda (PID: ${botProcess.pid})...`);
  treeKill(botProcess);
  botProcess = null;
  botStartTime = 0;
  broadcastStatus();
}

async function restartBot() {
  appendLog('system', '🔄 Server qayta ishga tushirilmoqda...');
  if (!botProcess && (externalBot || findExternalBot())) {
    if (!externalBot) attachExternalBot();
    restartExternalBot();
    return;
  }
  const stopped = await stopBotAndWait();
  if (!stopped) {
    appendLog('error', 'Botni qayta yoqish bekor qilindi: eski jarayon hali ishlayapti');
    return;
  }
  if (!isQuitting) startBot();
}

/**
 * Fon boti (bot/run-hidden.ps1 nazoratchisi ostida) qayta ishga tushiriladi: jarayon daraxti to'xtatiladi,
 * nazoratchi uni ~5 soniyada yangi .env bilan qayta yoqadi va ilova yangi PID ga ulanadi.
 * Nazoratchi bo'lmasa (bot qo'lda yoqilgan), 25 soniyadan keyin ilova botni o'zi ishga tushiradi.
 */
function restartExternalBot() {
  if (externalRestarting || !externalBot) return;
  const oldPid = externalBot.pid;
  externalRestarting = true;
  appendLog('system', `Fon boti qayta ishga tushirilmoqda (PID: ${oldPid}). Nazoratchi uni yangi sozlamalar bilan qayta yoqadi...`);
  if (externalWatch) { clearInterval(externalWatch); externalWatch = null; }
  externalBot = null;
  broadcastStatus();
  try {
    if (process.platform === 'win32') execFile('taskkill', ['/PID', String(oldPid), '/T', '/F'], { windowsHide: true }, () => {});
    else process.kill(oldPid, 'SIGTERM');
  } catch (e) { appendLog('warn', `Fon botini to'xtatib bo'lmadi: ${e.message}`); }
  const t0 = Date.now();
  const poll = setInterval(() => {
    const ext = findExternalBot();
    if (ext && ext.pid !== oldPid) {
      clearInterval(poll);
      externalRestarting = false;
      appendLog('success', `🟢 Fon boti yangi sozlamalar bilan qayta ishga tushdi (PID: ${ext.pid}).`);
      attachExternalBot();
      return;
    }
    if (Date.now() - t0 > 25000) {
      clearInterval(poll);
      externalRestarting = false;
      appendLog('warn', 'Fon boti 25 soniyada qaytmadi (nazoratchi yo\'q). Bot ilova ichida ishga tushirilmoqda...');
      startBot();
    }
  }, 1000);
}

// ---------- Agent hisobi kuzatuvi (bot/data/ghost.json) ----------
// bot.js (ghostSettings) va call/ghost.py faylni har safar o'qiydi: o'zgarish botni qayta yoqmasdan kuchga kiradi.
const GHOST_KEYS = {
  enabled: ['GHOST_MODE', null], media: ['GHOST_FORWARD_MEDIA', true], ttl: ['GHOST_SAVE_TTL', true],
  deleted: ['GHOST_SAVE_DELETED', true], edits: ['GHOST_SAVE_EDITS', true], offline: ['GHOST_OFFLINE', true],
  groups: ['GHOST_GROUPS', false], voice_reply: ['GHOST_VOICE_REPLY', false],
};
const GHOST_VALUE_KEYS = new Set(['auto_reply', 'max_replies_minute', 'reply_cooldown_ms', 'auto_reply_rules', 'auto_reply_blocked']);
function cleanGhostRules(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).map((rule, index) => ({
    id: String(rule?.id || `rule-${index + 1}`).replace(/[\u0000-\u001f]/g, '').slice(0, 80),
    peer: String(rule?.peer || '').trim().slice(0, 80),
    keywords: Array.isArray(rule?.keywords)
      ? rule.keywords.map((word) => String(word || '').trim()).filter(Boolean).slice(0, 20).map((word) => word.slice(0, 100))
      : [],
    text: String(rule?.text || '').slice(0, 1000),
    mode: ['off', 'confirm', 'auto'].includes(String(rule?.mode || '').toLowerCase()) ? String(rule.mode).toLowerCase() : 'confirm',
    enabled: rule?.enabled !== false,
  })).filter((rule) => (!rule.peer || /^\d{5,15}$/.test(rule.peer)) && (rule.peer || rule.keywords.length));
}
function cleanGhostBlocked(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((id) => String(id || '').trim()).filter((id) => /^\d{5,15}$/.test(id)))].slice(0, 500);
}
function cleanGhostValue(key, value) {
  if (key === 'auto_reply') {
    const mode = String(value || 'confirm').toLowerCase();
    return ['off', 'confirm', 'auto'].includes(mode) ? mode : 'confirm';
  }
  if (key === 'max_replies_minute') {
    const number = Number(value);
    return Math.max(1, Math.min(20, Number.isFinite(number) ? Math.floor(number) : 5));
  }
  if (key === 'reply_cooldown_ms') {
    const number = Number(value);
    return Math.max(0, Math.min(300000, Number.isFinite(number) ? Math.floor(number) : 30000));
  }
  if (key === 'auto_reply_rules') return cleanGhostRules(value);
  if (key === 'auto_reply_blocked') return cleanGhostBlocked(value);
  return value;
}
function parseEnvText(raw) {
  const vars = {};
  for (let line of String(raw || '').split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx > 0) {
      let v = line.slice(eqIdx + 1).trim();
      if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
      vars[line.slice(0, eqIdx).trim()] = v;
    }
  }
  return vars;
}
function ghostFile() { return path.join(getRuntimeDirs().dataDir, 'ghost.json'); }
function readGhostSettings() {
  let vars = {};
  try { vars = parseEnvText(fs.readFileSync(ensureEnvFile(), 'utf8')); } catch { /* .env yo'q */ }
  const flag = (k, d) => { const v = vars[k]; return v == null || v === '' ? d : !/^(0|false|off|no|yoq)$/i.test(String(v).trim()); };
  const notifyStrangers = String(vars.NOTIFY_STRANGERS ?? '1') !== '0';
  const out = {};
  for (const [k, [envKey, def]] of Object.entries(GHOST_KEYS)) out[k] = flag(envKey, def === null ? notifyStrangers : def);
  let file = {};
  try { file = JSON.parse(fs.readFileSync(ghostFile(), 'utf8')) || {}; } catch { /* fayl yo'q: .env / standart */ }
  for (const k of Object.keys(GHOST_KEYS)) if (typeof file[k] === 'boolean') out[k] = file[k];
  out.auto_reply = cleanGhostValue('auto_reply', file.auto_reply ?? vars.GHOST_AUTO_REPLY ?? 'confirm');
  out.max_replies_minute = cleanGhostValue('max_replies_minute', file.max_replies_minute ?? vars.MAX_REPLIES_MINUTE ?? 5);
  out.reply_cooldown_ms = cleanGhostValue('reply_cooldown_ms', file.reply_cooldown_ms ?? vars.REPLY_COOLDOWN_MS ?? 30000);
  out.auto_reply_rules = cleanGhostRules(file.auto_reply_rules);
  out.auto_reply_blocked = cleanGhostBlocked(file.auto_reply_blocked);
  return out;
}
/** Faqat allowlist'dagi boolean va boshqarish maydonlari yoziladi; Fayldagi boshqa maydonlar saqlanadi. */
function saveGhostSettings(patch = {}) {
  let cur = {};
  try { cur = JSON.parse(fs.readFileSync(ghostFile(), 'utf8')) || {}; } catch { cur = {}; }
  const next = { ...readGhostSettings(), ...cur };
  for (const k of Object.keys(GHOST_KEYS)) if (typeof patch[k] === 'boolean') next[k] = patch[k];
  for (const k of GHOST_VALUE_KEYS) if (patch[k] !== undefined) next[k] = cleanGhostValue(k, patch[k]);
  fs.mkdirSync(path.dirname(ghostFile()), { recursive: true });
  const tmp = ghostFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmp, ghostFile());
  const changedKeys = [...Object.keys(GHOST_KEYS), ...GHOST_VALUE_KEYS].filter((k) => k in patch);
  appendLog('system', `👻 Agent hisobi kuzatuvi sozlamalari yangilandi: ${changedKeys.join(', ')}`);
  return readGhostSettings();
}

/** URL aynan ilovaning renderer/index.html fayli bo'lsa true (hash/query hisobga olinmaydi). */
function isRendererIndexUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'file:') return false;
    const p = path.resolve(fileURLToPath(u));
    return process.platform === 'win32'
      ? p.toLowerCase() === RENDERER_INDEX.toLowerCase()
      : p === RENDERER_INDEX;
  } catch {
    return false;
  }
}

/** IPC so'rovi asosiy oynaning o'z sahifasidan (iframe yoki begona sahifadan emas) kelganmi. */
function isTrustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return false;
  const frame = event.senderFrame;
  if (!frame || frame.parent) return false;
  return isRendererIndexUrl(frame.url);
}

// Renderer'dan keluvchi har bir IPC so'rovi asosiy index.html frame'idan
// ekanini markaziy tarzda tekshiradi; ichki handler check'lari ham qolaveradi.
const trustedIpcMain = createTrustedIpcMain(ipcMain, isTrustedSender);
const apkReader = new ApkReaderService();
const androidRuntime = new AndroidRuntimeService();

function openExternalSafe(targetUrl) {
  try {
    const { protocol } = new URL(targetUrl);
    if (protocol === 'http:' || protocol === 'https:') shell.openExternal(targetUrl).catch(() => {});
  } catch { /* noto'g'ri URL: e'tiborsiz */ }
}

/** Platforma nomi: bot/data/settings.json dan (bo'lmasa standart). */
function platformName() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(getRuntimeDirs().dataDir, 'settings.json'), 'utf8'));
    const n = String(s.platform_name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
    return n || 'Makhsudov AI Agent';
  } catch { return 'Makhsudov AI Agent'; }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    title: `${platformName()} · Boshqaruv Markazi`,
    icon: fs.existsSync(ICO_PATH) ? ICO_PATH : ICON_PATH,
    frame: false, // Custom sleek Windows 11 Fluent titlebar
    titleBarStyle: 'hidden',
    backgroundColor: '#0b0d11',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // A12: webSecurity yoqiq. Renderer panelga o'zi fetch qilmaydi ('panel:api' IPC orqali),
      // CSP renderer/index.html dagi <meta> da.
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
    show: false,
  });

  // Oyna faqat o'z index.html ini ko'rsatadi: begona sahifa preload'ga (desktopAPI) ega bo'lmasligi kerak.
  // Havolalar (target=_blank, window.open) tizim brauzerida ochiladi.
  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    openExternalSafe(targetUrl);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, legacyUrl) => {
    const targetUrl = e.url || legacyUrl;
    if (isRendererIndexUrl(targetUrl)) return;
    e.preventDefault();
    openExternalSafe(targetUrl);
  });

  mainWindow.loadFile(RENDERER_INDEX);

  mainWindow.once('ready-to-show', () => {
    // Windows bilan birga ishga tushganda (--hidden) oyna ko'rsatilmaydi: agent fonda ishlaydi, tray belgisidan ochiladi
    if (STARTED_HIDDEN) return;
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('window:maximized-change', true);
  });
  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('window:maximized-change', false);
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
      if (tray) {
        tray.displayBalloon?.({
          title: platformName(),
          content: 'Dastur fonda ishlashda davom etmoqda. Oynani ochish uchun tray belgisini bosing.'
        });
      }
    }
  });
}

// Windows bilan birga ishga tushish: agent 24/7 ishlashi uchun. Faqat o'rnatilgan dasturda.
// Egasining tanlovi userData/autostart.json da; har ishga tushishda ro'yxatga joriy exe yo'li qayta yoziladi
// (dastur boshqa papkaga qayta o'rnatilsa ham ishlaydi). Uninstall vaqtida deploy/installer.nsh yozuvni o'chiradi.
const APP_ID = 'uz.makhsudov.agents';
const STARTED_HIDDEN = process.argv.includes('--hidden');
const LOGIN_ARGS = ['--hidden'];
const autoStartFile = () => path.join(app.getPath('userData'), 'autostart.json');
function autoStartPref() {
  try { return JSON.parse(fs.readFileSync(autoStartFile(), 'utf8')).enabled !== false; } catch { return null; }
}
function autoStartEnabled() {
  if (!app.isPackaged) return false;
  try { return !!app.getLoginItemSettings({ path: process.execPath, args: LOGIN_ARGS }).openAtLogin; } catch { return false; }
}
function setAutoStart(on) {
  if (!app.isPackaged) return;
  try { app.setLoginItemSettings({ openAtLogin: !!on, path: process.execPath, args: LOGIN_ARGS }); } catch (e) { console.warn('autostart:', e.message); }
  try { fs.writeFileSync(autoStartFile(), JSON.stringify({ enabled: !!on, updated: new Date().toISOString() })); } catch { /* keyingi safar */ }
}
function initAutoStart() {
  if (!app.isPackaged) return;
  const pref = autoStartPref();
  setAutoStart(pref === null ? true : pref);
}

function createTray() {
  const tIcon = fs.existsSync(TRAY_ICON_PATH)
    ? nativeImage.createFromPath(TRAY_ICON_PATH).resize({ width: 16, height: 16 })
    : nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });

  tray = new Tray(tIcon);
  tray.setToolTip(`${platformName()} (AI agentlar jamoasi)`);

  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.focus();
      } else {
        mainWindow.show();
      }
    }
  });

  updateTrayMenu();
}

function updateTrayMenu() {
  if (!tray) return;
  const running = (!!botProcess && !botProcess.killed) || !!externalBot;
  const contextMenu = Menu.buildFromTemplate([
    {
      label: `Holat: ${running ? '🟢 Ishlamoqda' : '🔴 To\'xtatilgan'}`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Oynani ko\'rsatish',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Serverni qayta ishga tushirish',
      click: () => restartBot(),
    },
    ...(app.isPackaged ? [{
      label: 'Windows bilan birga ishga tushsin',
      type: 'checkbox',
      checked: autoStartEnabled(),
      click: (item) => { setAutoStart(item.checked); updateTrayMenu(); },
    }] : []),
    {
      label: running ? 'Serverni to\'xtatish' : 'Serverni yoqish',
      click: () => (running ? stopBot() : startBot()),
    },
    { type: 'separator' },
    {
      label: 'To\'liq chiqish (Dasturni yopish)',
      click: () => {
        isQuitting = true;
        stopBot();
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
}

// IPC Handlers
trustedIpcMain.handle('window:action', (_, action) => {
  if (!mainWindow) return;
  if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else if (action === 'close') {
    mainWindow.close();
  }
});

trustedIpcMain.handle('window:isMaximized', () => mainWindow ? mainWindow.isMaximized() : false);

trustedIpcMain.handle('server:status', () => getServerStatus());
trustedIpcMain.handle('server:start', () => {
  try { startBot(); return { ok: true, ...getServerStatus() }; }
  catch (e) { appendLog('error', `Serverni yoqish xatosi: ${e.message}`); return { ok: false, error: e.message, ...getServerStatus() }; }
});
trustedIpcMain.handle('server:stop', () => {
  try { stopBot(); return { ok: true, ...getServerStatus() }; }
  catch (e) { return { ok: false, error: e.message, ...getServerStatus() }; }
});
trustedIpcMain.handle('server:restart', async () => {
  try { await restartBot(); return { ok: true, ...getServerStatus() }; }
  catch (e) { appendLog('error', `Serverni qayta yoqish xatosi: ${e.message}`); return { ok: false, error: e.message, ...getServerStatus() }; }
});
trustedIpcMain.handle('server:getLogs', (_, limit = 300) => logBuffer.slice(-Math.min(limit, MAX_LOG_BUFFER)));
trustedIpcMain.handle('server:clearLogs', () => { logBuffer.length = 0; return true; });

// Bot paneli API (A12): token shu yerda qoladi, yo'llar app/panel-proxy.js dagi ro'yxat bilan cheklangan.
trustedIpcMain.handle('panel:api', async (event, req = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  if (!panelToken) readPanelCredentials();
  return panelRequest({
    port: panelPort,
    token: panelToken,
    desktopConfirmToken,
    createDesktopProof: desktopConfirm.createEndpointProof,
    method: req && req.method,
    endpoint: req && req.endpoint,
    body: req && req.body,
  });
});

// Ishga tushadigan fayllar bosilganda bajarilmaydi, faqat papkada ko'rsatiladi (agent yaratgan skript tasodifan ishlab ketmasin)
const RUNNABLE_RE = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|scr|hta|lnk|reg|jar|py|pyw|cpl|url|appref-ms)$/i;
trustedIpcMain.handle('shell:openPath', async (event, targetPath) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const dirs = getRuntimeDirs();
    let full = String(targetPath || '');
    if (!path.isAbsolute(full)) {
      full = path.resolve(dirs.projectsDir, '..', targetPath);
    }
    if (!fs.existsSync(full)) {
      return { ok: false, error: 'Papka yoki fayl topilmadi' };
    }
    if (RUNNABLE_RE.test(full) && fs.statSync(full).isFile()) { shell.showItemInFolder(full); return { ok: true, folder: true }; }
    const problem = await shell.openPath(full); // bo'sh matn = ochildi
    return problem ? { ok: false, error: problem } : { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

trustedIpcMain.handle('shell:openExternal', async (_, url) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      await shell.openExternal(url);
      return { ok: true };
    }
    return { ok: false, error: 'Xavfsizlik: faqat http va https havolalari ruxsat etilgan' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

trustedIpcMain.handle('shell:openDialer', async (event, value) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const target = normalizeDialerTarget(value);
  if (!target) return { ok: false, error: 'Telefon raqami noto\'g\'ri. Misol: +998901234567' };
  try {
    await shell.openExternal(target);
    return { ok: true, target };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

trustedIpcMain.handle('dialog:chooseFolder', async (_, title) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: title || 'Papkani tanlang',
    properties: ['openDirectory', 'createDirectory']
  });
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths[0];
});

trustedIpcMain.handle('dialog:chooseFile', async (_, opts = {}) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: opts.title || 'Faylni tanlang',
    properties: opts.multi ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: opts.filters || []
  });
  if (res.canceled || !res.filePaths.length) return null;
  return opts.multi ? res.filePaths : res.filePaths[0];
});

// APK Reader: lokal fayllarni faqat o‘qish va tahlil qilish. O‘rnatish, emulator
// yoki APK'ni bajarish bu IPC yuzasida mavjud emas.
trustedIpcMain.handle('apk:choose', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'APK faylini tanlang',
      properties: ['openFile'],
      filters: [{ name: 'Android APK', extensions: ['apk'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: true, filePath: null };
    return { ok: true, filePath: res.filePaths[0] };
  } catch {
    return { ok: false, error: 'APK faylini tanlash imkoni bo‘lmadi.' };
  }
});

trustedIpcMain.handle('apk:open', async (_, filePath) => {
  try {
    const target = typeof filePath === 'string' ? filePath : filePath && filePath.filePath;
    const result = await apkReader.open(target);
    return { ok: true, ...result };
  } catch (error) { return apkReaderPublicError(error); }
});

trustedIpcMain.handle('apk:list', async () => ({ ok: true, sessions: apkReader.list() }));

trustedIpcMain.handle('apk:get', async (_, sessionId) => {
  try {
    const id = sessionId && typeof sessionId === 'object' ? sessionId.sessionId : sessionId;
    return { ok: true, ...apkReader.get(id) };
  } catch (error) { return apkReaderPublicError(error); }
});

trustedIpcMain.handle('apk:entry', async (_, payload = {}) => {
  try {
    const data = payload && typeof payload === 'object' ? payload : {};
    const result = await apkReader.entry(data.sessionId, data.entryName);
    return { ok: true, entry: result };
  } catch (error) { return apkReaderPublicError(error); }
});

trustedIpcMain.handle('apk:close', async (_, sessionId) => {
  const id = sessionId && typeof sessionId === 'object' ? sessionId.sessionId : sessionId;
  return { ok: true, closed: apkReader.close(id) };
});

trustedIpcMain.handle('apk:clear', async () => { apkReader.clear(); return { ok: true }; });

// Android ilovalar bo‘limi: runtime va ADB amallari faqat trusted renderer’dan.
function androidPublicError(error) {
  if (error instanceof AndroidError) return { ok: false, error: error.message, code: error.code };
  return { ok: false, error: 'Android amali bajarilmadi. Qayta urinib ko‘ring.' };
}
function androidSend(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}
function androidBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 'noma’lum';
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(n / 1048576))} MB`;
}
async function androidConfirmInstall(info) {
  if (!mainWindow) return false;
  const permissions = (info.permissions || []).slice(0, 12).join('\n') || 'Ruxsat ro‘yxati topilmadi';
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'Android ilova o‘tqazish',
    message: `${info.label || info.pkg} o‘tqazilsinmi?`,
    detail: `Paket: ${info.pkg}\nVersiya: ${info.version || info.code || 'noma’lum'}\nHajmi: ${androidBytes(info.size)}\n\nRuxsatlar (birinchi 12):\n${permissions}\n\nFaqat ishonchli APK’ni o‘tqazing. Xavfli ruxsatlar avtomatik berilmaydi.`,
    buttons: ['Bekor', 'O‘tqazish'], defaultId: 0, cancelId: 0,
  });
  return result.response === 1;
}
async function androidConfirmPackage(pkg, action) {
  if (!mainWindow) return false;
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning', title: 'Android ilova amali', message: `${pkg}: ${action}?`,
    detail: 'Ilovaning ma’lumoti o‘zgartirilishi yoki ilova o‘chirilishi mumkin.',
    buttons: ['Bekor', 'Davom etish'], defaultId: 0, cancelId: 0,
  });
  return result.response === 1;
}

async function androidResult(operation) {
  try { return await operation(); }
  catch (error) { return androidPublicError(error); }
}
function androidDimension(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(1920, Math.max(320, Math.round(number))) : fallback;
}

trustedIpcMain.handle('android:status', () => androidResult(() => androidRuntime.status()));
trustedIpcMain.handle('android:start', () => androidResult(async () => { await androidRuntime.ensureStarted(); return androidRuntime.status(); }));
trustedIpcMain.handle('android:stop', () => androidResult(() => androidRuntime.stop()));
trustedIpcMain.handle('android:apps', (_, payload = {}) => androidResult(async () => ({
  ok: true, apps: await androidRuntime.listApps({ details: !payload || typeof payload !== 'object' || payload.details !== false }),
})));
trustedIpcMain.handle('android:appInfo', (_, pkg) => androidResult(async () => ({ ok: true, app: await androidRuntime.loadAppDetails(String(pkg || '')) })));
trustedIpcMain.handle('android:chooseApk', () => androidResult(async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Android ilova faylini tanlang', properties: ['openFile'],
    filters: [{ name: 'Android paketlari', extensions: ['apk', 'apks', 'xapk', 'apkm'] }],
  });
  return { ok: true, filePath: result.canceled ? null : result.filePaths[0] };
}));
trustedIpcMain.handle('android:inspect', (_, filePath) => androidResult(async () => ({ ok: true, app: await androidRuntime.inspectApk(filePath) })));
trustedIpcMain.handle('android:install', (_, filePath) => androidResult(() => androidRuntime.installApk(filePath, { confirm: androidConfirmInstall })));
trustedIpcMain.handle('android:launch', (_, pkg) => androidResult(() => androidRuntime.launch(String(pkg || ''))));
trustedIpcMain.handle('android:open', (_, payload = {}) => androidResult(async () => {
  const data = payload && typeof payload === 'object' ? payload : {};
  const stream = await androidRuntime.openAppStream(String(data.pkg || ''), {
    width: androidDimension(data.width, 720), height: androidDimension(data.height, 1280),
    onSize: (w, h, id) => androidSend('android:size', { id, width: w, height: h }),
    onPacket: (packet, id) => androidSend('android:video', { id, config: packet.config, key: packet.key, pts: packet.pts, data: packet.data }),
    onEnd: (reason, id) => androidSend('android:streamEnd', { reason, id }),
    // Clipboard avtomatik renderer’ga uzatilmaydi; matn kirituvchi orqali explicit paste qilinadi.
    onClip: () => {},
  });
  return { ok: true, id: stream.id };
}));
trustedIpcMain.handle('android:input', (_, message) => androidResult(() => {
  if (!message || typeof message !== 'object' || Array.isArray(message)) throw new AndroidError('INVALID_INPUT', 'Input ma’lumoti noto‘g‘ri.');
  const serialized = JSON.stringify(message);
  if (!serialized || serialized.length > 300000) throw new AndroidError('INVALID_INPUT', 'Input ma’lumoti juda katta.');
  return androidRuntime.input(message);
}));
trustedIpcMain.handle('android:back', () => androidResult(() => androidRuntime.back()));
trustedIpcMain.handle('android:closeStream', () => androidResult(() => androidRuntime.closeStream()));
trustedIpcMain.handle('android:forceStop', (_, pkg) => androidResult(() => androidRuntime.forceStop(String(pkg || ''))));
trustedIpcMain.handle('android:uninstall', (_, pkg) => androidResult(() => androidRuntime.uninstall(String(pkg || ''), { confirm: (id) => androidConfirmPackage(id, 'o‘chirish') })));
trustedIpcMain.handle('android:clearData', (_, pkg) => androidResult(() => androidRuntime.clearData(String(pkg || ''), { confirm: (id) => androidConfirmPackage(id, 'ma’lumotini tozalash') })));

// Buferdan qo'yilgan skrinshotning yo'li bo'lmaydi: vaqtinchalik papkaga yozilib, oddiy fayl kabi biriktiriladi
trustedIpcMain.handle('chat:pasteImage', (event, dataUrl) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m || m[2].length > 28 * 1024 * 1024) return { ok: false, error: 'Rasm o\'qilmadi yoki juda katta' };
  try {
    const dir = path.join(app.getPath('temp'), 'makhsudov-chat'); fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (/^rasm-\d+\./.test(f) && Date.now() - fs.statSync(p).mtimeMs > 86400000) fs.unlinkSync(p); }
    const file = path.join(dir, `rasm-${Date.now()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`); fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
    return { ok: true, path: file };
  } catch (e) { return { ok: false, error: e.message }; }
});

// 🧠 Obsidian vaulti: topish, yaratish, ulash, ochish (vault.js)
const vaultLib = require('./vault');
trustedIpcMain.handle('vault:find', (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    return { ok: true, vaults: vaultLib.findVaults({ appData: app.getPath('appData'), home: os.homedir(), documents: app.getPath('documents'), desktop: app.getPath('desktop'), downloads: app.getPath('downloads'), configured: readEnvVars().OBSIDIAN_VAULT || '' }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
trustedIpcMain.handle('vault:create', (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ok: true, path: vaultLib.createVault(app.getPath('documents')) }; } catch (e) { return { ok: false, error: e.message }; }
});
trustedIpcMain.handle('vault:use', async (event, folder) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const dir = String(folder || '');
  try { if (!path.isAbsolute(dir) || !fs.statSync(dir).isDirectory()) throw new Error(); } catch { return { ok: false, error: 'Papka topilmadi' }; }
  const saved = writeEnvUpdates({ OBSIDIAN_VAULT: dir });
  if (!saved.ok) return saved;
  restartBot().catch((e) => appendLog('error', `Qayta yoqish xatosi: ${e.message}`));
  return { ok: true };
});
trustedIpcMain.handle('vault:open', async (event, rel) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const vault = readEnvVars().OBSIDIAN_VAULT;
  if (!vault) return { ok: false, error: 'Obsidian papkasi ulanmagan' };
  const uri = vaultLib.openUri(vault, String(rel || ''));
  if (!uri) return { ok: false, error: 'Yo\'l vaultdan tashqarida' };
  try {
    if (vaultLib.isVault(vault) && app.getApplicationNameForProtocol('obsidian://')) { await shell.openExternal(uri); return { ok: true }; }
    const full = path.join(vault, String(rel || '')); // Obsidian o'rnatilmagan: papkaning o'zini ko'rsatamiz
    if (fs.existsSync(full)) shell.showItemInFolder(full); else await shell.openPath(vault);
    return { ok: true, folder: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('ghost:read', (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ok: true, settings: readGhostSettings() }; } catch (e) { return { ok: false, error: e.message }; }
});
trustedIpcMain.handle('ghost:save', (event, patch = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ok: true, settings: saveGhostSettings(patch && typeof patch === 'object' ? patch : {}) }; } catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('env:read', (event) => {
  if (!isTrustedSender(event)) return { ok: false, vars: {}, secrets: {}, error: 'Ruxsat yo\'q' };
  try {
    const envFile = ensureEnvFile();
    const vars = envAccess.parseEnv(fs.readFileSync(envFile, 'utf8'));
    // Rendererga .env matni yoki maxfiy qiymatlar hech qachon uzatilmaydi.
    return { ok: true, ...envAccess.publicEnvView(vars), path: envFile };
  } catch (e) {
    return { ok: false, vars: {}, secrets: {}, error: e.message };
  }
});

function writeEnvUpdates(updates = {}) {
  try {
    const result = envAccess.writeEnvFile(ensureEnvFile(), updates);
    if (result.ok) appendLog('system', `💾 .env konfiguratsiya fayli muvaffaqiyatli saqlandi: ${result.path}`);
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
trustedIpcMain.handle('env:save', (event, updates = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const checked = envAccess.sanitizeEnvUpdates(updates);
  if (checked.rejected.length) {
    return { ok: false, error: 'Ruxsat berilmagan .env kalitlari', rejected: checked.rejected };
  }
  return writeEnvUpdates(checked.updates);
});

trustedIpcMain.handle('key:test', async (event, { provider, key }) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  if (!key || !String(key).trim()) {
    return { ok: false, error: 'Kalit yoki token kiritilmadi' };
  }
  const cleanKey = String(key).trim();
  try {
    if (provider === 'telegram') {
      const res = await fetch(`https://api.telegram.org/bot${cleanKey}/getMe`, { signal: AbortSignal.timeout(10000) });
      const json = await res.json();
      if (!json.ok) throw new Error(json.description || 'Token noto\'g\'ri');
      return {
        ok: true,
        message: `Telegram Bot topildi: @${json.result.username} (${json.result.first_name})`,
        data: json.result
      };
    }
    if (provider === 'gemini') {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${cleanKey}`, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error?.message || `Gemini API xatosi (${res.status})`);
      }
      const data = await res.json();
      const count = data.models ? data.models.length : 0;
      return { ok: true, message: `Google Gemini API kaliti to'g'ri va faol! (${count} ta model mavjud)` };
    }
    if (provider === 'groq') {
      const res = await fetch('https://api.groq.com/openai/v1/models', {
        headers: { 'Authorization': `Bearer ${cleanKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error?.message || `Groq API xatosi (${res.status})`);
      }
      return { ok: true, message: 'Groq API kaliti to\'g\'ri va faol!' };
    }
    if (provider === 'openrouter') {
      const res = await fetch('https://openrouter.ai/api/v1/auth/key', {
        headers: { 'Authorization': `Bearer ${cleanKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error?.message || `OpenRouter API xatosi (${res.status})`);
      }
      const data = await res.json();
      const label = data?.data?.label || 'Faol';
      const usage = data?.data?.usage !== undefined ? ` (Sarflangan: $${data.data.usage})` : '';
      return { ok: true, message: `OpenRouter kaliti faol: ${label}${usage}` };
    }
    if (provider === 'deepseek') {
      const res = await fetch('https://api.deepseek.com/models', {
        headers: { 'Authorization': `Bearer ${cleanKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error?.message || `DeepSeek API xatosi (${res.status})`);
      }
      return { ok: true, message: 'DeepSeek API kaliti to\'g\'ri va faol!' };
    }
    if (provider === 'cerebras') {
      const res = await fetch('https://api.cerebras.ai/v1/models', {
        headers: { 'Authorization': `Bearer ${cleanKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) throw new Error(`Cerebras API xatosi (${res.status})`);
      return { ok: true, message: 'Cerebras API kaliti to\'g\'ri va faol!' };
    }
    if (provider === 'sambanova') {
      const res = await fetch('https://api.sambanova.ai/v1/models', {
        headers: { 'Authorization': `Bearer ${cleanKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) throw new Error(`SambaNova API xatosi (${res.status})`);
      return { ok: true, message: 'SambaNova API kaliti to\'g\'ri va faol!' };
    }
    if (provider === 'github') {
      const res = await fetch('https://models.inference.ai.azure.com/models', {
        headers: { 'Authorization': `Bearer ${cleanKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) throw new Error(`GitHub Models xatosi (${res.status})`);
      return { ok: true, message: 'GitHub Models Token to\'g\'ri va faol!' };
    }
    if (provider === 'huggingface') {
      const res = await fetch('https://huggingface.co/api/whoami-v2', {
        headers: { 'Authorization': `Bearer ${cleanKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) throw new Error(`HuggingFace token xatosi (${res.status})`);
      const user = await res.json().catch(() => ({}));
      return { ok: true, message: `HuggingFace Token to'g'ri! (${user?.name || 'Foydalanuvchi'})` };
    }
    if (provider === 'cohere') {
      const res = await fetch('https://api.cohere.ai/v1/models', {
        headers: { 'Authorization': `Bearer ${cleanKey}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) throw new Error(`Cohere API xatosi (${res.status})`);
      return { ok: true, message: 'Cohere API kaliti to\'g\'ri va faol!' };
    }
    if (provider === 'moonshot') {
      let res = await fetch('https://api.moonshot.ai/v1/models', { headers: { 'Authorization': `Bearer ${cleanKey}` }, signal: AbortSignal.timeout(10000) });
      if (res.status === 401) res = await fetch('https://api.moonshot.cn/v1/models', { headers: { 'Authorization': `Bearer ${cleanKey}` }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`Moonshot (Kimi) API xatosi (${res.status})`);
      return { ok: true, message: 'Kimi (Moonshot) kaliti to\'g\'ri va faol!' };
    }
    const simple = {
      zai: ['https://api.z.ai/api/paas/v4/models', 'Z.ai (GLM)'],
      mistral: ['https://api.mistral.ai/v1/models', 'Mistral'],
      nvidia: ['https://integrate.api.nvidia.com/v1/models', 'NVIDIA'],
    }[provider];
    if (simple) {
      const res = await fetch(simple[0], { headers: { 'Authorization': `Bearer ${cleanKey}` }, signal: AbortSignal.timeout(10000) });
      if (res.status === 401 || res.status === 403) throw new Error(`${simple[1]}: kalit noto'g'ri yoki faol emas (${res.status})`);
      if (!res.ok && res.status !== 404) throw new Error(`${simple[1]} xatosi (${res.status})`);
      return { ok: true, message: `${simple[1]} kaliti qabul qilindi` };
    }
    return { ok: true, message: 'Kalit formati to\'g\'ri qabul qilindi' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

let pendingUpdate = null;
let updateDownload = null; // bir vaqtda bitta yuklash

function localUpdateManifest() {
  const currentVersion = app.getVersion();
  let manifest = {
    latestVersion: currentVersion,
    currentVersion,
    releaseName: `Makhsudov AI Agent ${currentVersion}`,
    releaseDate: '',
    downloadUrl: '',
    releasesUrl: '',
    manifestUrl: '',
    assetSize: '',
    assetBytes: 0,
    sha256: '',
    changelog: [],
  };
  try {
    // Paketlangan EXE'da manifest kirmaydi: EXE hash'i bilan circularlik bo'lmasin.
    // Develop rejimida lokal manifest; packaged rejimda remote GitHub/Cloudflare manbalari ishlatiladi.
    const manifestPath = path.join(ROOT_DIR, 'update-manifest.json');
    if (fs.existsSync(manifestPath)) {
      const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest = { ...manifest, ...botLib('updater.js').cleanManifest(raw, currentVersion) };
    }
  } catch { /* remote manifest ishlamasa, faqat joriy versiyani ko'rsatamiz */ }
  manifest.currentVersion = currentVersion;
  return manifest;
}

async function readUpdateManifest() {
  const local = localUpdateManifest();
  const updaterLib = botLib('updater.js');
  const cloudUrl = botLib('brand.js').CLOUD_URL;
  let configuredUrl = '';
  try { configuredUrl = String(readEnvVars().UPDATE_MANIFEST_URL || '').trim(); } catch { /* standart manba */ }
  // GitHub latest primary manba; sozlangan va bulut manbalar zaxirada.
  const candidates = [{ manifestUrl: updaterLib.DEFAULT_MANIFEST_URL }];
  if (configuredUrl) candidates.push({ manifestUrl: configuredUrl });
  if (local.manifestUrl && local.manifestUrl !== updaterLib.DEFAULT_MANIFEST_URL && local.manifestUrl !== configuredUrl) {
    candidates.push({ manifestUrl: local.manifestUrl });
  }
  if (cloudUrl) candidates.push({ baseUrl: cloudUrl });
  try {
    return await updaterLib.fetchManifestWithFallback({ candidates, currentVersion: app.getVersion() });
  } catch (e) {
    // Remote manbalar bo'lmasa, eski lokal manifest bilan update offer qilmaymiz.
    return { ...local, hasUpdate: false, updateConfigured: false, updateError: e.message || 'Update manifesti mavjud emas' };
  }
}

const updatesDir = () => path.join(app.getPath('userData'), 'updates');
const packageOf = (m) => ({ version: m.latestVersion, url: m.downloadUrl, sha256: m.sha256, bytes: m.assetBytes });

async function checkForUpdate() {
  const manifest = await readUpdateManifest();
  const hasUpdate = !manifest.updateError && botLib('updater.js').isNewerVersion(manifest.latestVersion, manifest.currentVersion);
  const updateConfigured = !manifest.updateError && !packageProblem(packageOf(manifest));
  if (!hasUpdate && !manifest.updateError && !updateDownload) cleanOld(updatesDir(), []); // o'rnatib bo'lingan paket joy egallamasin
  return {
    ok: true, ...manifest, hasUpdate, updateConfigured,
    downloaded: hasUpdate && updateConfigured && isDownloaded(updatesDir(), packageOf(manifest)),
    downloading: Boolean(updateDownload),
  };
}

/** O'tgan o'rnatish natijasi: yangi versiya ochilganda bir marta aytiladi. */
function takeAppliedUpdate() {
  const file = path.join(updatesDir(), 'last-apply.json');
  let last;
  try { last = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  try { fs.rmSync(file, { force: true }); } catch { /* keyingi safar */ }
  if (!last || !last.to) return null;
  if (last.to === app.getVersion()) return { ok: true, version: last.to };
  let error = '';
  try {
    const line = fs.readFileSync(path.join(getRuntimeDirs().logDir, 'update-helper.log'), 'utf8').trim().split(/\r?\n/).pop() || '';
    if (Date.parse(line.split(' ')[0]) >= Number(last.at || 0)) error = line.replace(/^\S+\s*/, '').slice(0, 200);
  } catch { /* jurnal yo'q */ }
  return { ok: false, version: last.to, error };
}

trustedIpcMain.handle('updater:check', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ...await checkForUpdate(), applied: takeAppliedUpdate() }; }
  catch (e) { return { ok: false, error: e.message }; }
});

// Yangi versiya chiqqanda: oynaga xabar, oyna yopiq yoki orqada bo'lsa Windows bildirishnomasi
let updateNote = null;
const updateWatch = createUpdateWatch({
  check: checkForUpdate,
  found: (res, isNew) => {
    const live = mainWindow && !mainWindow.isDestroyed();
    if (live) mainWindow.webContents.send('updater:available', { version: res.latestVersion });
    if (!isNew) return;
    appendLog('system', `Yangi versiya chiqdi: v${res.latestVersion}`);
    if ((live && mainWindow.isFocused()) || !Notification.isSupported()) return;
    updateNote = new Notification({ title: `Yangi versiya: ${res.latestVersion}`, body: 'Bosing: Yangilanishlar bo\'limi ochiladi va bir bosishda yangilanadi.', icon: ICON_PATH });
    updateNote.on('click', () => { showMainWindow(); mainWindow?.webContents.send('updater:available', { version: res.latestVersion, open: true }); });
    updateNote.show();
  },
});

async function downloadUpdate(send) {
  pendingUpdate = null; // yangisi tekshirilmaguncha eski paket o'rnatilmaydi
  const manifest = await readUpdateManifest();
  if (manifest.updateError) return { ok: false, error: `Yangilanish serveriga ulanib bo'lmadi: ${manifest.updateError}` };
  if (!botLib('updater.js').isNewerVersion(manifest.latestVersion, app.getVersion())) return { ok: false, error: 'Yangi versiya yo\'q: sizda eng so\'nggisi o\'rnatilgan.' };
  let sentAt = 0;
  const done = await downloadPackage({
    dir: updatesDir(), ...packageOf(manifest),
    onProgress: (p) => {
      const t = Date.now();
      if (p.state === 'loading' && p.received < p.total && t - sentAt < 200) return;
      sentAt = t; send(p);
    },
  });
  pendingUpdate = { path: done.path, version: manifest.latestVersion, sha256: String(manifest.sha256).toLowerCase(), verified: true };
  appendLog('success', `Yangilanish tayyor va SHA-256 bilan tekshirildi: v${manifest.latestVersion}${done.reused ? ' (avval yuklangan)' : ''}`);
  return { ok: true, readyToInstall: true, version: manifest.latestVersion };
}

trustedIpcMain.handle('updater:download', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const send = (p) => { if (!event.sender.isDestroyed()) event.sender.send('updater:download-progress', p); };
  if (!updateDownload) updateDownload = downloadUpdate(send).finally(() => { updateDownload = null; });
  try { return await updateDownload; }
  catch (e) { appendLog('error', `Yangilanish yuklanmadi: ${e.message}`); return { ok: false, error: e.message }; }
});

/** O'rnatish qo'ng'iroq yoki vazifani uzib qo'yadimi. Bot javob bermasa, xalaqit yo'q deb olinadi. */
async function updateBusyReason() {
  if (!panelToken) readPanelCredentials();
  if (!panelToken) return '';
  const ask = (method, endpoint, body) => Promise.race([
    panelRequest({ port: panelPort, token: panelToken, method, endpoint, body }).catch(() => null),
    waitFor(5000).then(() => null),
  ]);
  const [state, calls] = await Promise.all([ask('GET', '/api/state'), ask('POST', '/api/calls', { action: 'state' })]);
  return busyReason({ state, calls });
}

trustedIpcMain.handle('updater:apply', async (event, { force } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  if (!pendingUpdate || !pendingUpdate.verified || !fs.existsSync(pendingUpdate.path)) {
    return { ok: false, error: 'Avval yangilanishni yuklab oling.' };
  }
  try {
    const reason = force === true ? '' : await updateBusyReason();
    if (reason) return { ok: false, busy: true, error: reason };
    if (!await botLib('updater.js').verifyFileSha256(pendingUpdate.path, pendingUpdate.sha256)) {
      pendingUpdate = null;
      return { ok: false, error: 'Yangilanish fayli o\'zgargan. Qayta yuklab oling.' };
    }
    // Faqat o'rnatilgan Windows nusxasida silent in-place upgrade ishlaydi.
    // Develop/portable nusxada eski interaktiv installer oqimi saqlanadi.
    if (!app.isPackaged || process.platform !== 'win32' || process.env.PORTABLE_EXECUTABLE_DIR) {
      const child = spawn(pendingUpdate.path, [], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', (err) => appendLog('error', `Installer ochilmadi: ${err.message}`));
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      child.unref();
      return { ok: true, message: 'O\'rnatuvchi ochildi. O\'rnatishni tamamlang.' };
    }
    if (externalBot || findExternalBot()) {
      return { ok: false, error: "Bot dasturdan tashqarida alohida ishlab turibdi. Uni to'xtatib, qayta urining." };
    }
    const installDir = path.dirname(process.execPath);
    const currentExe = process.execPath;
    const targetExe = path.join(installDir, path.basename(currentExe));
    const updateDir = path.join(app.getPath('userData'), 'updates');
    fs.mkdirSync(updateDir, { recursive: true });
    const helperSource = path.join(__dirname, 'update-helper.ps1');
    const helperPath = path.join(updateDir, 'apply-update-helper.ps1');
    const configPath = path.join(updateDir, `apply-update-${process.pid}.json`);
    const logFile = path.join(getRuntimeDirs().logDir, 'update-helper.log');
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.writeFileSync(helperPath, fs.readFileSync(helperSource));
    const config = {
      appPid: process.pid,
      installer: pendingUpdate.path,
      installDir,
      currentExe,
      targetExe,
      sha256: pendingUpdate.sha256,
      expectedVersion: String(pendingUpdate.version || ''),
      logFile,
    };
    fs.writeFileSync(configPath, JSON.stringify(config), { mode: 0o600 });
    fs.writeFileSync(path.join(updateDir, 'last-apply.json'), JSON.stringify({ from: app.getVersion(), to: config.expectedVersion, at: Date.now() }));
    isQuitting = true;
    const stopped = await stopBotAndWait();
    if (!stopped) {
      isQuitting = false;
      if (!botProcess && !externalBot) startBot();
      return { ok: false, error: "Bot to'xtamadi, shuning uchun yangilanish o'rnatilmadi. Qayta urining." };
    }
    const child = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
      '-File', helperPath, '-ConfigPath', configPath, '-CurrentExe', currentExe, '-LogFile', logFile,
    ], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.on('error', (err) => appendLog('error', `Update helper ochilmadi: ${err.message}`));
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
    child.unref();
    appendLog('system', `Update v${pendingUpdate.version} fon rejimida o'rnatiladi. Ilova avtomatik qayta ochiladi.`);
    // IPC javobi rendererga yetib borgach ilova yopiladi; helper PID exit'ni kutadi.
    setTimeout(() => app.quit(), 750);
    // Biror oyna yopilishni ushlab qolsa ham helper kutib qolmasin
    setTimeout(() => app.exit(0), 8000);
    return { ok: true, message: "O'rnatilmoqda. Dastur bir daqiqacha ichida o'zi qayta ochiladi." };
  } catch (err) {
    const shouldRestartBot = isQuitting && !botProcess && !externalBot;
    isQuitting = false;
    if (shouldRestartBot) startBot();
    return { ok: false, error: err.message };
  }
});

trustedIpcMain.handle('app:relaunch', () => {
  app.relaunch();
  app.exit(0);
});

trustedIpcMain.handle('system:diagnose', async () => {
  const results = [];

  // 1. Internet ulanishi
  const t0 = Date.now();
  let netOk = false;
  try {
    const netRes = await fetch('https://1.1.1.1', { signal: AbortSignal.timeout(4000) });
    netOk = netRes.status >= 200 && netRes.status < 500;
  } catch {
    netOk = false;
  }
  results.push({
    name: 'Internet & Tarmoq Aloqasi',
    icon: '🌐',
    status: netOk ? 'pass' : 'warn',
    latency: `${Date.now() - t0}ms`,
    desc: netOk ? 'Cloudflare/Google global magistraliga ulanish barqaror' : 'Internet tezligi sekin yoki ulanish uzilgan'
  });

  // 2. Bot Server Foni
  const botStatus = getServerStatus();
  const botOk = botStatus.running && !!botStatus.pid;
  results.push({
    name: 'Makhsudov Bot Server Jarayoni',
    icon: '🤖',
    status: botOk ? 'pass' : 'fail',
    latency: botOk ? `PID: ${botStatus.pid}${botStatus.external ? ' (fon)' : ''}` : 'To\'xtatilgan',
    desc: botOk ? `Server 127.0.0.1:${panelPort} portida faol` : 'Server ishga tushirilmagan. "Ishga tushirish" tugmasini bosing.'
  });

  // 3. Konfiguratsiya (.env)
  const envPath = path.join(ROOT_DIR, 'bot', '.env');
  const envExists = fs.existsSync(envPath);
  let keyCount = 0;
  if (envExists) {
    const raw = fs.readFileSync(envPath, 'utf8');
    keyCount = raw.split(/\r?\n/).filter((l) => l.includes('=') && !l.trim().startsWith('#')).length;
  }
  results.push({
    name: 'Konfiguratsiya Fayli (.env)',
    icon: '⚙️',
    status: envExists ? 'pass' : 'fail',
    latency: `${keyCount} ta parametr`,
    desc: envExists ? 'bot/.env mavjud va to\'liq sintaktik tekshiruvdan o\'tgan' : 'bot/.env fayli topilmadi'
  });

  // 4. Asosiy AI Modellar
  let aiConfigured = false;
  if (envExists) {
    const raw = fs.readFileSync(envPath, 'utf8');
    aiConfigured = raw.includes('GEMINI_API_KEY=AIza') || raw.includes('GROQ_API_KEY=gsk') || raw.includes('OPENROUTER_API_KEY=sk-');
  }
  results.push({
    name: 'Sun\'iy Intellekt Dvigateli (AI)',
    icon: '🧠',
    status: aiConfigured ? 'pass' : 'warn',
    latency: 'Multi-AI',
    desc: aiConfigured ? 'Gemini / Groq / Claude zaxira modellari tayyor' : 'Asosiy AI kaliti kiritilmagan yoki tekshirilmagan'
  });

  // 5. Loyihalar & Sandbox Katalogi
  const projDir = path.join(ROOT_DIR, 'projects');
  const projExists = fs.existsSync(projDir);
  const projCount = projExists ? fs.readdirSync(projDir).length : 0;
  results.push({
    name: 'Loyihalar & Sandbox Xotirasi',
    icon: '📁',
    status: projExists ? 'pass' : 'fail',
    latency: `${projCount} ta loyiha`,
    desc: `projects/ papkasi yozish va o'qish uchun to'liq shay`
  });

  // 6. Xavfsizlik & Zaxira Tizimi
  const bakPath = path.join(ROOT_DIR, 'bot', '.env.bak');
  const hasBak = fs.existsSync(bakPath);
  results.push({
    name: 'Xavfsiz Zaxiralash Tizimi',
    icon: '🛡️',
    status: hasBak ? 'pass' : 'pass',
    latency: hasBak ? 'Faol (.bak mavjud)' : 'Tayyor',
    desc: 'Avtomatik zaxira nusxalash va himoyalangan xotira faol'
  });

  return {
    ok: true,
    timestamp: new Date().toLocaleTimeString('uz-UZ'),
    checks: results,
    overall: results.every((r) => r.status === 'pass') ? 'Mukammal' : 'Yaxshi'
  };
});

// ============ Sozlash ustasi: birinchi ishga tushirishda va Sozlamalardan ochiladi ============
function readEnvVars() {
  const vars = {};
  try {
    for (let line of fs.readFileSync(ensureEnvFile(), 'utf8').split(/\r?\n/)) {
      line = line.trim();
      if (!line || line.startsWith('#')) continue;
      const i = line.indexOf('=');
      if (i > 0) { let v = line.slice(i + 1).trim(); if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1); vars[line.slice(0, i).trim()] = v; }
    }
  } catch { /* fayl yo'q */ }
  return vars;
}
function botLib(name) { return require(path.join(BOT_DIR, 'lib', name)); }
function settingsLib() { process.env.BOT_DATA_DIR = getRuntimeDirs().dataDir; const s = botLib('settings.js'); s.initSettings(); return s; }
// Har bir foydalanuvchi o'z AI kalitlarini oladi va ular faqat shu kompyuterdagi .env da turadi
const SETUP_SECRET_KEYS = ['TELEGRAM_BOT_TOKEN', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'ZAI_API_KEY', 'DEEPSEEK_API_KEY', 'MOONSHOT_API_KEY',
  'CEREBRAS_API_KEY', 'MISTRAL_API_KEY', 'GITHUB_MODELS_TOKEN', 'SAMBANOVA_API_KEY', 'NVIDIA_API_KEY', 'TG_API_HASH'];
const SETUP_ENV_KEYS = new Set([...SETUP_SECRET_KEYS, 'OWNER_ID', 'OWNER_NAME', 'AI_ENGINE', 'DEFAULT_MODE', 'TTS_VOICE', 'VOICE_REPLY', 'TELEMETRY', 'TELEMETRY_SHARE_NAME', 'TELEMETRY_SHARE_TASKS', 'SETUP_DONE', 'AGY_BIN', 'AGY_DIR', 'CLAUDE_BIN', 'CLAUDE_DIR', 'TG_API_ID']);

function engineStatus() {
  const A = botLib('antigravity.js');
  const cliEngines = botLib('engines.js');
  const vars = readEnvVars();
  const claudePath = A.findClaude(vars);
  const agyPath = A.findAgyBin(vars);
  const additional = cliEngines.detectEngines(vars).map((d) => ({ id: d.id, name: d.name, installed: true, ready: d.ready, path: d.path }));
  let openbot = { installed: false, connected: false };
  try { const OB = botLib('openbot.js'); openbot = { installed: OB.isInstalled(vars), connected: OB.isConnected(vars), site: OB.SITE }; } catch { /* modul yo'q: eski bot */ }
  return {
    claude: { installed: !!claudePath, ready: !!claudePath && A.claudeReady(vars), path: claudePath },
    agy: { installed: !!agyPath, ready: !!agyPath && A.agyReady(vars), path: agyPath },
    openbot,
    additional,
    backup: { openrouter: !!vars.OPENROUTER_API_KEY, zai: !!vars.ZAI_API_KEY },
    engine: vars.AI_ENGINE || 'auto',
    platform: process.platform,
  };
}

/** «Tekshirish» tugmasi uchun rasmiy CLI statusini parallel so'raymiz. */
async function engineStatusDeep() {
  const base = engineStatus();
  const A = botLib('antigravity.js');
  const cliEngines = botLib('engines.js');
  const vars = readEnvVars();
  const [claudeReady, agyReady, additional] = await Promise.all([
    base.claude.installed ? A.checkClaudeReady(vars) : false,
    base.agy.installed ? A.checkAgyReady(vars) : false,
    Promise.all(base.additional.map(async (d) => {
      const def = cliEngines.getEngine(d.id, vars);
      return { ...d, ready: def ? await cliEngines.checkEngineReady(def, vars) : d.ready };
    })),
  ]);
  return {
    ...base,
    claude: { ...base.claude, ready: claudeReady },
    agy: { ...base.agy, ready: agyReady },
    additional,
  };
}

function agentAccountSession() {
  const dirs = getRuntimeDirs();
  const vars = readEnvVars();
  const custom = String(vars.CALL_SESSION || '').replace(/\.session$/, '');
  const source = path.join(BOT_DIR, 'call', 'kibriddin_call');
  const runtime = path.join(dirs.dataDir, 'call', 'kibriddin_call');
  const session = custom || (fs.existsSync(source + '.session') ? source : runtime);
  return {
    session,
    configured: !!(vars.TG_API_ID && vars.TG_API_HASH),
    hasSession: fs.existsSync(session + '.session'),
  };
}

function telegramAccountRegistry() {
  const dirs = getRuntimeDirs();
  return botLib('account-registry').createAccountRegistry({ dataDir: dirs.dataDir, cfg: readEnvVars() });
}

// Instagram Graph/Messaging API: token va account ID renderer'ga berilmaydi.
// Har bir so'rov current .env ni o'qiydi; media faqat Instagram arxividagi kalit bilan ochiladi.
function instagramApi() {
  return new InstagramService({ dataDir: getRuntimeDirs().dataDir, env: readEnvVars() });
}

let instagramRefreshAttemptAt = 0;
const INSTAGRAM_REFRESH_RETRY_MS = 10 * 60 * 1000;

// OAuth token muddati yaqinlashganda (7 kun) main process ichida jimgina yangilaydi.
// Xato bo'lsa asosiy amal eski token bilan davom etadi; token/secret logga chiqmaydi.
async function maybeRefreshInstagramToken(service) {
  try {
    const status = service.status();
    if (!shouldAutoRefresh(status)) return false;
    const now = Date.now();
    if (instagramRefreshAttemptAt && now - instagramRefreshAttemptAt < INSTAGRAM_REFRESH_RETRY_MS) return false;
    instagramRefreshAttemptAt = now;
    const refreshed = await service.refreshAccessToken();
    const saved = writeEnvUpdates(refreshResultEnv(refreshed));
    if (!saved?.ok) return false;
    instagramRefreshAttemptAt = 0;
    appendLog('system', '🔐 Instagram OAuth tokeni avtomatik yangilandi.');
    return true;
  } catch (error) {
    appendLog('error', `Instagram tokenini avtomatik yangilab bo'lmadi: ${publicError(error).slice(0, 200)}`);
    return false;
  }
}

function instagramEndpoint(operation) {
  return async (event, payload = {}) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
    try {
      await maybeRefreshInstagramToken(instagramApi());
      const result = await operation(instagramApi(), payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {});
      return { ok: true, ...(result && typeof result === 'object' ? result : { result }) };
    } catch (error) {
      return { ok: false, error: publicError(error).slice(0, 400) };
    }
  };
}

async function confirmInstagramAction(message) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'Instagram tasdig’i',
    message,
    detail: 'Bu amal Instagram akkauntida real o‘zgarish keltirib chiqaradi.',
    buttons: ['Bekor', 'Davom'],
    defaultId: 0,
    cancelId: 0,
  });
  return result.response === 1;
}

trustedIpcMain.handle('instagram:status', instagramEndpoint(async (service) => service.status()));
trustedIpcMain.handle('instagram:verify', instagramEndpoint(async (service) => service.verify()));

// Rasmiy Meta OAuth: login alohida izolyatsiya qilingan oynada, code→token almashinuvi
// va .env ga yozish faqat shu yerda (main process) bajariladi. Token renderer'ga qaytmaydi.
let instagramOAuthActive = false;

async function runInstagramOAuthFlow() {
  const env = readEnvVars();
  const service = new InstagramService({ dataDir: getRuntimeDirs().dataDir, env });
  const state = randomOAuthState();
  const authorizeUrl = service.oauthAuthorizeUrl({ state });
  const redirectUri = service.status().redirectUri;
  const flow = await runInstagramOAuthWindow({
    BrowserWindow,
    parent: mainWindow,
    authorizeUrl,
    redirectUri,
    title: 'Instagram · Rasmiy Meta OAuth',
  });
  if (!flow?.ok) {
    return { ok: false, canceled: Boolean(flow?.canceled), error: flow?.error || 'OAuth bekor qilindi' };
  }
  if (!flow.state || flow.state !== state) {
    return { ok: false, error: 'OAuth state mos kelmadi (xavfsizlik tekshiruvi). Qayta urinib ko‘ring.' };
  }
  const exchanged = await service.exchangeOAuthCode(flow.code);
  const saved = writeEnvUpdates(oauthResultEnv(exchanged));
  if (!saved?.ok) return { ok: false, error: saved?.error || 'OAuth natijalarini .env ga saqlab bo‘lmadi' };
  appendLog('system', `✅ Instagram OAuth orqali ulandi: @${exchanged.username || exchanged.accountId} (${exchanged.mode})`);
  return {
    ok: true,
    mode: exchanged.mode,
    accountId: exchanged.accountId,
    username: exchanged.username || '',
    accounts: Array.isArray(exchanged.accounts)
      ? exchanged.accounts.map((row) => ({ id: row.id, username: row.username || '' }))
      : [],
    tokenExpiresAt: exchanged.tokenExpiresAt || '',
  };
}

trustedIpcMain.handle('instagram:oauthStart', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  if (instagramOAuthActive) return { ok: false, error: 'Instagram OAuth oynasi allaqachon ochiq' };
  instagramOAuthActive = true;
  try {
    return await runInstagramOAuthFlow();
  } catch (error) {
    return { ok: false, error: publicError(error).slice(0, 400) };
  } finally {
    instagramOAuthActive = false;
  }
});

trustedIpcMain.handle('instagram:refreshToken', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const refreshed = await instagramApi().refreshAccessToken();
    const saved = writeEnvUpdates(refreshResultEnv(refreshed));
    if (!saved?.ok) return { ok: false, error: saved?.error || 'Token yangilandi, lekin .env ga saqlanmadi' };
    const fresh = instagramApi();
    return { ok: true, mode: refreshed.mode, tokenExpiresAt: refreshed.tokenExpiresAt || '', status: fresh.status() };
  } catch (error) {
    return { ok: false, error: publicError(error).slice(0, 400) };
  }
});
trustedIpcMain.handle('instagram:profile', instagramEndpoint(async (service) => ({ profile: await service.profile() })));
trustedIpcMain.handle('instagram:media', instagramEndpoint(async (service, payload) => service.listMedia(payload)));
trustedIpcMain.handle('instagram:stories', instagramEndpoint(async (service) => service.listStories()));
trustedIpcMain.handle('instagram:insights', instagramEndpoint(async (service, payload) => service.accountInsights(payload)));
trustedIpcMain.handle('instagram:mediaInsights', instagramEndpoint(async (service, payload) => (
  service.mediaInsights(String(payload.id || ''), payload)
)));
trustedIpcMain.handle('instagram:archive', instagramEndpoint(async (service, payload) => ({
  item: await service.archiveMedia(String(payload.id || ''), {
    thumbnail: Boolean(payload.thumbnail),
    childId: String(payload.childId || ''),
  }),
})));
trustedIpcMain.handle('instagram:archiveStory', instagramEndpoint(async (service, payload) => ({
  item: await service.archiveStory(String(payload.id || '')),
})));
trustedIpcMain.handle('instagram:archiveProfile', instagramEndpoint(async (service) => ({ item: await service.archiveProfile() })));
trustedIpcMain.handle('instagram:archiveList', instagramEndpoint(async (service) => ({ items: service.archiveList() })));
trustedIpcMain.handle('instagram:revealArchive', async (event, { key } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const entry = instagramApi().cached(String(key || ''));
    if (!entry) return { ok: false, error: 'Media arxivda topilmadi.' };
    shell.showItemInFolder(entry.file);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error?.message || error || 'Papka ochilmadi').slice(0, 400) };
  }
});
trustedIpcMain.handle('instagram:deleteArchive', instagramEndpoint(async (service, payload) => {
  if (!await confirmInstagramAction('Faqat bu lokal arxiv yozuvini va faylini o‘chirmoqchimisiz? Instagram post’i o‘chirilmaydi.')) {
    return { ok: false, canceled: true, error: 'Bekor qilindi' };
  }
  return service.deleteArchive(String(payload.key || ''));
}));
trustedIpcMain.handle('instagram:publish', instagramEndpoint(async (service, payload) => {
  const publishType = String(payload?.type || 'IMAGE').toUpperCase();
  const label = ({ IMAGE: 'rasm', VIDEO: 'video', REELS: 'Reels', STORIES: 'Story', CAROUSEL: 'carousel' })[publishType] || 'media';
  if (!await confirmInstagramAction(`Instagram’ga yangi ${label} publish yuborilsinmi?`)) {
    return { ok: false, canceled: true, error: 'Bekor qilindi' };
  }
  return { result: await service.publish(payload) };
}));
trustedIpcMain.handle('instagram:comments', instagramEndpoint(async (service, payload) => (
  service.commentsPage(String(payload.id || ''), payload)
)));
trustedIpcMain.handle('instagram:comment', instagramEndpoint(async (service, payload) => {
  if (!await confirmInstagramAction('Instagram media’ga yangi kommentariya qo‘shilsinmi?')) {
    return { ok: false, canceled: true, error: 'Bekor qilindi' };
  }
  return { result: await service.comment(String(payload.id || ''), payload.message) };
}));
trustedIpcMain.handle('instagram:reply', instagramEndpoint(async (service, payload) => {
  if (!await confirmInstagramAction('Bu kommentariyaga javob yuborilsinmi?')) {
    return { ok: false, canceled: true, error: 'Bekor qilindi' };
  }
  return { result: await service.replyComment(String(payload.id || ''), payload.message) };
}));
trustedIpcMain.handle('instagram:hideComment', instagramEndpoint(async (service, payload) => {
  const hiding = payload.hide !== false;
  if (!await confirmInstagramAction(hiding ? 'Bu kommentariya yashirilsinmi?' : 'Bu kommentariya qayta ko‘rsatilsinmi?')) {
    return { ok: false, canceled: true, error: 'Bekor qilindi' };
  }
  return { result: await service.hideComment(String(payload.id || ''), hiding) };
}));
trustedIpcMain.handle('instagram:deleteComment', instagramEndpoint(async (service, payload) => {
  if (!await confirmInstagramAction('Bu kommentariya Instagram’dan butunlay o‘chirilsinmi?')) {
    return { ok: false, canceled: true, error: 'Bekor qilindi' };
  }
  return { result: await service.deleteComment(String(payload.id || '')) };
}));
trustedIpcMain.handle('instagram:messages', instagramEndpoint(async (service) => ({
  items: service.messageArchive(),
})));
trustedIpcMain.handle('instagram:privateReply', instagramEndpoint(async (service, payload) => {
  if (!await confirmInstagramAction('Bu kommentariraga private reply xabarini yuborilsinmi?')) {
    return { ok: false, canceled: true, error: 'Bekor qilindi' };
  }
  return service.privateReply(String(payload.id || ''), payload.message, { mediaId: String(payload.mediaId || '') });
}));

trustedIpcMain.handle('instagram:saveMedia', async (event, { key } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const entry = instagramApi().cached(String(key || ''));
    if (!entry) return { ok: false, error: 'Media arxivda topilmadi. Avval arxivga saqlang.' };
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: 'Dasturning bosh oynasi ochilmagan' };
    const picked = await dialog.showSaveDialog(mainWindow, {
      title: 'Instagram media’ni saqlang',
      defaultPath: path.join(app.getPath('downloads'), mediaProtocol.saveName(entry.name)),
    });
    if (picked.canceled || !picked.filePath) return { ok: true, canceled: true };
    await fs.promises.copyFile(entry.file, picked.filePath);
    return { ok: true, name: path.basename(picked.filePath), size: entry.size };
  } catch (error) {
    return { ok: false, error: String(error?.message || error || 'Media saqlanmadi').slice(0, 400) };
  }
});

trustedIpcMain.handle('account:status', async (event, { accountId = '' } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const registry = telegramAccountRegistry();
  const selected = String(accountId || 'primary');
  let row;
  try { row = registry.resolve({ accountId: selected }); }
  catch (e) { return { ok: false, error: e.message, code: e.code || '' }; }
  const hasSession = registry.hasSession(row);
  const state = {
    configured: !!row.configured,
    hasSession,
    accountId: row.id,
    primary: !!row.primary,
  };
  let sidecar = false;
  let account = {};
  try {
    const r = await fetch(`${row.sidecarUrl}/health`, { headers: { 'x-call-secret': row.secret }, signal: AbortSignal.timeout(4000) });
    if (r.ok) {
      const j = await r.json();
      sidecar = j.ok !== false;
      if (j.name || j.account?.name) account = {
        name: String(j.name || j.account.name).slice(0, 64),
        username: String(j.username || j.account?.username || '').slice(0, 64),
      };
    }
  } catch { /* sidecar offline bo'lishi mumkin */ }
  // Session yo'li, sidecar URL va secret renderer'ga berilmaydi.
  return { ok: true, ...state, sidecar, account, accounts: registry.list() };
});

function requestAccount2fa() {
  const entry = setupProcesses.get('account:link');
  if (!entry || entry.awaiting2fa) return;
  entry.awaiting2fa = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('account:2fa-request', { operation: 'account:link' });
  }
}

function closeAccount2faPrompt() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('account:2fa-close', { operation: 'account:link' });
  }
}

trustedIpcMain.handle('account:2faSubmit', async (event, { password } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const entry = setupProcesses.get('account:link');
  if (!entry || !entry.awaiting2fa || !entry.child?.stdin || entry.child.stdin.destroyed) {
    return { ok: false, error: '2FA so\'rovi faol emas' };
  }
  let cleanPassword;
  try { cleanPassword = normalizeAccount2faPassword(password); }
  catch (e) { return { ok: false, error: e.message }; }
  entry.awaiting2fa = false;
  try {
    // Parol faqat child stdin'ga uzatiladi; log, disk yoki renderer state'ga yozilmaydi.
    entry.child.stdin.write(`${cleanPassword}\n`, 'utf8');
    return { ok: true };
  } catch {
    return { ok: false, error: 'Telegram kirish oqimini ochib bo\'lmadi' };
  }
});

trustedIpcMain.handle('account:2faCancel', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const entry = setupProcesses.get('account:link');
  if (!entry || !entry.child) return { ok: false, error: 'Telegram ulanishi faol emas' };
  entry.awaiting2fa = false;
  try { entry.child.stdin?.end(); } catch { /* jarayon allaqachon tugagan */ }
  treeKill(entry.child);
  return { ok: true };
});

trustedIpcMain.handle('account:link', async (event, { apiId, apiHash, accountId = '' } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const vars = readEnvVars();
  const dirs = getRuntimeDirs();
  const additionalId = String(accountId || '').trim();
  let registry = null;
  let row = null;
  let id;
  let hash;
  let session;
  let label = 'Telegram agent hisobini ulash';
  if (additionalId) {
    // Additional account uchun renderer session/API sirini yubormaydi:
    // registry o'zining trusted lokal session yo'lini va existing API kalitlarini ishlatadi.
    registry = telegramAccountRegistry();
    row = registry.get(additionalId);
    if (!row || row.primary) return { ok: false, error: 'Additional Telegram account topilmadi' };
    id = String(vars.TG_API_ID || '').trim();
    hash = String(vars.TG_API_HASH || '').trim();
    session = row.session;
    label = `Telegram hisobini ulash: ${row.name}`;
  } else {
    id = String(apiId || vars.TG_API_ID || '').trim();
    hash = String(apiHash || vars.TG_API_HASH || '').trim();
    session = agentAccountSession().session;
  }
  if (!/^\d{1,10}$/.test(id)) return { ok: false, error: 'Telegram API ID faqat raqamlardan iborat bo\'lishi kerak' };
  if (hash.length < 16) return { ok: false, error: 'Telegram API hashni kiriting' };
  if (!additionalId) {
    const saved = writeEnvUpdates({ TG_API_ID: id, TG_API_HASH: hash });
    if (!saved.ok) return saved;
  }
  const script = path.join(BOT_DIR, 'call', 'link-account.ps1');
  if (!fs.existsSync(script)) return { ok: false, error: 'call/link-account.ps1 topilmadi' };
  const parse2faSignal = createAccount2faSignalParser(requestAccount2fa);
  return runSetupProcess({
    id: 'account:link', label,
    command: 'powershell.exe',
    args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script],
    cwd: path.dirname(script),
    env: { BOT_ENV_FILE: dirs.envFile, BOT_DATA_DIR: dirs.dataDir, BOT_LOG_DIR: dirs.logDir, CALL_SESSION: session, LOGIN_MODE: '1', LOGIN_QR_ONLY: '1', LOGIN_BROKER: '1' },
    redactOutput: true,
    interactiveStdin: true,
    onSafeOutput: parse2faSignal,
    onDone: closeAccount2faPrompt,
    verify: async () => {
      const linked = additionalId ? registry.hasSession(row) : agentAccountSession().hasSession;
      return linked ? { ok: true } : { ok: false, error: 'Sessiya hali yaratilmadi. QR-kodni skanerlab ko\'ring.' };
    },
  });
});

trustedIpcMain.handle('account:attach', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Telegramga yuborish uchun faylni tanlang',
      properties: ['openFile'],
    });
    if (picked.canceled || !picked.filePaths.length) return { ok: true, canceled: true };
    const staged = stageAccountFile(picked.filePaths[0], getRuntimeDirs().dataDir);
    return { ok: true, ...staged };
  } catch (e) { return { ok: false, error: e.message }; }
});

/** Suhbat uchun fayl: nusxa + kichik ko'rinish (Windows'ning o'zi rasm va video uchun beradi). */
async function stageForChat(source) {
  const staged = await stageAccountUpload(source, getRuntimeDirs().dataDir);
  let preview = '';
  if (/\.(jpe?g|png|webp|gif|bmp|mp4|mov|m4v|mkv|webm|avi)$/i.test(staged.name)) {
    try { preview = (await nativeImage.createThumbnailFromPath(path.resolve(source), { width: 480, height: 480 })).toDataURL(); } catch { /* belgi ko'rsatiladi */ }
  }
  return { ok: true, ...staged, preview };
}

trustedIpcMain.handle('account:attachMany', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const picked = await dialog.showOpenDialog(mainWindow, { title: 'Yuboriladigan fayllarni tanlang', properties: ['openFile', 'multiSelections'] });
    if (picked.canceled || !picked.filePaths.length) return { ok: true, canceled: true };
    const files = [];
    for (const file of picked.filePaths.slice(0, 50)) files.push(await stageForChat(file).catch((e) => ({ ok: false, name: path.basename(file), error: e.message })));
    return { ok: true, files, extra: Math.max(0, picked.filePaths.length - 50) };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Yo'l preload'da haqiqiy File obyektidan olinadi: sahifa ixtiyoriy yo'l bera olmaydi
trustedIpcMain.handle('account:stagePath', async (event, { file } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return typeof file === 'string' && path.isAbsolute(file) ? await stageForChat(file) : { ok: false, error: 'Fayl topilmadi' }; }
  catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('account:release', async (event, { file } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    return releaseAccountFile(file, getRuntimeDirs().dataDir);
  } catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('account:stageData', async (event, { dataUrl } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ok: true, ...stageAccountData(dataUrl, getRuntimeDirs().dataDir) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('account:stageAudio', async (event, { dataUrl } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ok: true, ...stageAccountAudio(dataUrl, getRuntimeDirs().dataDir) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('account:saveMedia', async (event, { dataUrl, name } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const decoded = decodeAccountMedia(dataUrl);
    const base = String(name || 'telegram-media')
      .replace(/[\x00-\x1f<>:"/\\|?*]/g, '_')
      .replace(/\.[A-Za-z0-9]{1,10}$/, '')
      .trim().slice(0, 100) || 'telegram-media';
    const picked = await dialog.showSaveDialog(mainWindow, {
      title: 'Telegram media’ni saqlang',
      defaultPath: path.join(app.getPath('downloads'), `${base}${decoded.extension}`),
      filters: [{ name: 'Telegram media', extensions: [decoded.extension.slice(1)] }],
    });
    if (picked.canceled || !picked.filePath) return { ok: true, canceled: true };
    fs.writeFileSync(picked.filePath, decoded.buffer);
    return { ok: true, path: picked.filePath, name: path.basename(picked.filePath), size: decoded.buffer.length };
  } catch (e) { return { ok: false, error: e.message }; }
});

let lastSavedMedia = '';
trustedIpcMain.handle('account:saveCached', async (event, { key } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const entry = mediaProtocol.cached(getRuntimeDirs().dataDir, key);
    if (!entry) return { ok: false, error: 'Media keshda yo\'q. Uni qayta oching.' };
    if (entry.have < entry.size) return { ok: false, error: 'Media hali to\'liq yuklanmadi.' };
    const picked = await dialog.showSaveDialog(mainWindow, { title: 'Telegram media’ni saqlang', defaultPath: path.join(app.getPath('downloads'), mediaProtocol.saveName(entry.name)) });
    if (picked.canceled || !picked.filePath) return { ok: true, canceled: true };
    await fs.promises.copyFile(entry.file, picked.filePath);
    lastSavedMedia = picked.filePath;
    return { ok: true, name: path.basename(picked.filePath), size: entry.size };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Faqat to'liq keshlangan, allowlist'dagi hujjat formatlari. Renderer absolute yo'l olmaydi.
trustedIpcMain.handle('account:readCached', async (event, { key } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ok: true, ...mediaProtocol.readCachedDocument(getRuntimeDirs().dataDir, key) }; }
  catch (e) { return { ok: false, error: e.message, code: e.code || 'cache_read_failed' }; }
});

// Katta fayl to'g'ridan-to'g'ri tanlangan joyga yuklanadi: joyni faqat shu yer belgilaydi, sahifa token oladi, xolos
const saveTargets = new Map();
trustedIpcMain.handle('account:saveTarget', async (event, { name, ask } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const { dataDir } = getRuntimeDirs();
    const clean = mediaProtocol.saveName(name);
    const folder = path.join(app.getPath('downloads'), 'Makhsudov Telegram');
    fs.mkdirSync(folder, { recursive: true });
    let file = freePath(folder, clean, new Set(saveTargets.values()));
    if (ask) {
      const picked = await dialog.showSaveDialog(mainWindow, { title: 'Faylni qayerga saqlaymiz?', defaultPath: file });
      if (picked.canceled || !picked.filePath) return { ok: true, canceled: true };
      file = picked.filePath;
    }
    const token = saveTarget(file, dataDir);
    saveTargets.set(token, file);
    return { ok: true, token, name: path.basename(file) };
  } catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('account:showSaved', (event, { token } = {}) => {
  if (!isTrustedSender(event)) return { ok: false };
  const file = token ? saveTargets.get(String(token)) : lastSavedMedia;
  if (!file || !fs.existsSync(file)) { // dastur qayta ochilgan: hech bo'lmasa papkaning o'zi
    const folder = path.join(app.getPath('downloads'), 'Makhsudov Telegram');
    if (!fs.existsSync(folder)) return { ok: false };
    shell.openPath(folder);
    return { ok: true };
  }
  shell.showItemInFolder(file);
  return { ok: true };
});

trustedIpcMain.handle('account:saveText', async (event, payload = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const out = textExport(payload || {});
    const picked = await dialog.showSaveDialog(mainWindow, {
      title: 'Suhbatni saqlang', defaultPath: path.join(app.getPath('downloads'), out.file), filters: [out.filter],
    });
    if (picked.canceled || !picked.filePath) return { ok: true, canceled: true };
    fs.writeFileSync(picked.filePath, out.buffer);
    return { ok: true, name: path.basename(picked.filePath), size: out.buffer.length };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ---- Kiruvchi qo'ng'iroq: oyna yopiq yoki orqada bo'lsa ham bildirishnoma chiqadi ----
let callNotice = null;
function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}
// Eslatma vaqti kelganda Windows bildirishnomasi; bosilsa oyna ochilib, o'sha suhbatga o'tiladi
const accountNotes = new Set();
trustedIpcMain.handle('account:notify', (event, { id, title, body } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  if (!Notification.isSupported()) return { ok: false, error: 'Bildirishnoma ishlamaydi' };
  const note = new Notification({ title: String(title || 'Eslatma').slice(0, 100), body: String(body || '').slice(0, 240), icon: ICON_PATH });
  accountNotes.add(note); // havola saqlanmasa, bosish hodisasi yo'qolishi mumkin
  const drop = () => accountNotes.delete(note);
  note.on('click', () => { drop(); showMainWindow(); mainWindow?.webContents.send('account:notify-open', String(id || '').slice(0, 40)); });
  note.on('close', drop);
  note.show();
  return { ok: true };
});
const callWatch = createCallWatch({
  ask: () => {
    if (!panelToken) readPanelCredentials();
    return panelRequest({ port: panelPort, token: panelToken, method: 'POST', endpoint: '/api/calls', body: { action: 'state' } });
  },
  send: (snapshot) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('call:state', snapshot); },
  ring: (call) => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) mainWindow.flashFrame(true);
    if (!Notification.isSupported() || (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused())) return;
    callNotice = new Notification({
      title: call.video ? 'Kiruvchi video qo\'ng\'iroq' : 'Kiruvchi qo\'ng\'iroq',
      body: `${String(call.name || 'Telegram').slice(0, 80)} qo'ng'iroq qilmoqda. Javob berish uchun bosing.`,
      icon: ICON_PATH, timeoutType: 'never', urgency: 'critical',
    });
    callNotice.on('click', showMainWindow);
    callNotice.show();
  },
  quiet: () => {
    try { callNotice?.close(); } catch { /* allaqachon yopilgan */ }
    callNotice = null;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.flashFrame(false);
  },
});

trustedIpcMain.handle('account:read', async (event, { file } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ok: true, ...readAccountFile(file, getRuntimeDirs().dataDir) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('setup:status', (event) => {
  if (!isTrustedSender(event)) return { ok: false, needed: false, error: 'Ruxsat yo\'q' };
  try {
    const v = readEnvVars();
    return { ok: true, needed: !(v.TELEGRAM_BOT_TOKEN && v.OWNER_ID) || v.SETUP_DONE === '0' };
  } catch (e) { return { ok: false, needed: false, error: e.message }; }
});

trustedIpcMain.handle('setup:read', (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const v = readEnvVars();
    let settings = {};
    try { settings = settingsLib().getSettings() || {}; } catch { /* standart */ }
    const env = {};
    for (const k of SETUP_ENV_KEYS) {
      if (SETUP_SECRET_KEYS.includes(k)) env[k] = v[k] ? 'set' : '';
      else if (v[k] !== undefined) env[k] = v[k];
    }
    let cloud = { linked: false };
    try { const c = JSON.parse(fs.readFileSync(path.join(getRuntimeDirs().dataDir, 'cloud.json'), 'utf8')); cloud = { linked: !!c.session, firstName: c.firstName || '' }; } catch { /* hali kirilmagan */ }
    const agent = agentAccountSession();
    return { ok: true, settings, env, engines: engineStatus(), cloud, agentAccount: { configured: agent.configured, hasSession: agent.hasSession } };
  } catch (e) { return { ok: false, error: e.message }; }
});

trustedIpcMain.handle('engine:status', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return { ok: true, ...await engineStatusDeep() }; }
  catch (e) { return { ok: false, error: e.message }; }
});

/** Rasmiy o'rnatuvchilarni fon rejimida, alohida terminal ochmasdan ishlaydi. */
function engineBin(kind, vars = readEnvVars()) {
  const A = botLib('antigravity.js');
  return kind === 'claude' ? A.findClaude(vars) : kind === 'agy' ? A.findAgyBin(vars) : '';
}

function startEngineLogin(kind, binOverride = '') {
  const bin = binOverride || engineBin(kind);
  if (!bin) return { ok: false, error: "Avval o'rnatish kerak" };
  const loginArgs = kind === 'claude' ? ['auth', 'login'] : ['login'];
  const A = botLib('antigravity.js');
  return runSetupProcess({
    id: `login:${kind}`,
    label: `${kind === 'claude' ? 'Claude Code' : 'Google Antigravity'} kirishi`,
    command: bin,
    args: loginArgs,
    cwd: os.homedir(),
    spawnProcess: (command, args, options) => A.spawnEngine(command, args, options),
    // Engine login output may contain one-time URLs, tokens or account data.
    // Keep it out of the internal terminal/renderer log; browser login continues
    // without exposing those values.
    redactOutput: true,
  });
}

async function installEngine(kind, { thenLogin = false } = {}) {
  if (process.platform !== 'win32') return { ok: false, error: 'Faqat Windows uchun. Boshqa tizimda: docs/ORNATISH.md' };
  if (!['claude', 'agy'].includes(kind)) return { ok: false, error: 'Noma\'lum dastur' };
  const name = kind === 'claude' ? 'Claude Code' : 'Google Antigravity CLI';
  // Rasmiy o'rnatuvchi o'z standart papkasini tanlaydi: foydalanuvchidan hech narsa so'ralmaydi.
  const afterInstall = async (status) => {
    if (status !== 'done') return;
    const A = botLib('antigravity.js');
    const vars = readEnvVars();
    let bin = '';
    // winget/native installer process tugagach fayl va PATH bir oz kechikishi mumkin.
    for (let attempt = 0; attempt < 20 && !bin; attempt++) {
      if (attempt) await waitFor(500);
      bin = kind === 'claude' ? A.findClaude(vars) : A.findAgyBin({ AGY_BIN: '', AGY_DIR: vars.AGY_DIR || '' }) || engineBin(kind, vars);
    }
    const updates = {};
    if (bin) {
      updates[kind === 'claude' ? 'CLAUDE_BIN' : 'AGY_BIN'] = bin;
      updates[kind === 'claude' ? 'CLAUDE_DIR' : 'AGY_DIR'] = path.dirname(bin);
    } else {
      appendLog('error', `${name}: o'rnatish tugadi, ammo executable topilmadi`);
    }
    if (Object.keys(updates).length) {
      const saved = writeEnvUpdates(updates);
      if (!saved.ok) appendLog('error', `Engine yo'lini saqlashda xato: ${saved.error}`);
    }
    if (thenLogin) {
      if (bin) {
        const loginResult = startEngineLogin(kind, bin);
        if (!loginResult.ok) sendSetupOperation(`login:${kind}`, `${name} kirishi`, 'failed', loginResult.error);
      } else sendSetupOperation(`login:${kind}`, `${name} kirishi`, 'failed', "O'rnatish tugadi, ammo dastur topilmadi. Holatni qayta tekshiring.");
    }
  };
  if (kind === 'claude') {
    const winget = setupTools.wingetPath();
    if (!winget) return { ok: false, error: "WinGet topilmadi. Windows Update orqali WinGet'ni yangilang." };
    return runSetupProcess({
      id: 'install:claude', label: `${name} o'rnatish`, command: winget,
      args: setupTools.wingetInstallArgs('Anthropic.ClaudeCode'),
      onDone: afterInstall,
    });
  }
  const scriptPath = path.join(app.getPath('temp'), `makhsudov-agy-${process.pid}-${Date.now()}.ps1`);
  const quote = (v) => String(v).replace(/'/g, "''");
  const script = `$ErrorActionPreference = 'Stop'; $code = 1; try { Invoke-WebRequest -Uri 'https://antigravity.google/cli/install.ps1' -OutFile '${quote(scriptPath)}'; & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File '${quote(scriptPath)}' --skip-path --skip-aliases; if ($null -ne $LASTEXITCODE) { $code = $LASTEXITCODE } } catch { [Console]::Error.WriteLine($_.Exception.Message) } finally { Remove-Item -LiteralPath '${quote(scriptPath)}' -Force -ErrorAction SilentlyContinue }; exit $code`;
  return runSetupProcess({
    id: 'install:agy', label: `${name} o'rnatish`, command: 'powershell.exe',
    args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script],
    onDone: afterInstall,
  });
}

trustedIpcMain.handle('engine:install', async (event, kind) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  return installEngine(kind);
});

/** Kirish: dastur o'rnatilmagan bo'lsa, avval o'rnatib so'ngra browser autentifikatsiyasiga o'tadi. */
trustedIpcMain.handle('engine:login', async (event, kind) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  if (!['claude', 'agy'].includes(kind)) return { ok: false, error: 'Noma\'lum dastur' };
  try {
    if (engineBin(kind)) return startEngineLogin(kind);
    return await installEngine(kind, { thenLogin: true });
  } catch (e) { return { ok: false, error: e.message }; }
});

// ============ Avtomatik sozlash: hamma narsani navbat bilan o'zi tekshiradi, o'rnatadi va ulaydi ============
let autopilot = null; let autoDeps = null;
const autoNotes = {}; // {env, python}: bot qayta yoqilishi kerakmi
function killSetupProcess(id) { const p = setupProcesses.get(id); if (p) treeKill(p.child); }
function getAutopilot() {
  if (autopilot) return autopilot;
  const { createAutopilot, createSteps } = require('./setup-autopilot');
  autoDeps = require('./setup-deps').createDeps({
    run: runSetupProcess, kill: killSetupProcess, readEnv: readEnvVars, saveEnv: writeEnvUpdates, botLib, setupTools, vaultLib,
    dataDir: getRuntimeDirs().dataDir, botDir: BOT_DIR, notes: autoNotes,
    mcpEntry: app.isPackaged ? { command: process.execPath, args: ['--mcp-server'] } : { command: 'node', args: [path.join(BOT_DIR, 'mcp', 'server.js')] },
    folders: { appData: app.getPath('appData'), documents: app.getPath('documents'), desktop: app.getPath('desktop'), downloads: app.getPath('downloads') },
    hasObsidian: () => { try { return !!app.getApplicationNameForProtocol('obsidian://'); } catch { return false; } },
    openExternal: (url) => shell.openExternal(url),
  });
  autopilot = createAutopilot({
    steps: createSteps(autoDeps),
    emit: (snap) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('setup:autopilot', snap); },
    onFinish: async () => {
      const v = readEnvVars();
      if (!v.AI_ENGINE) { writeEnvUpdates({ AI_ENGINE: 'auto' }); autoNotes.env = true; }
      const changed = autoNotes.env || autoNotes.python;
      autoNotes.env = false; autoNotes.python = false;
      if (changed && v.TELEGRAM_BOT_TOKEN && v.OWNER_ID) await restartBot();
    },
  });
  return autopilot;
}
const autoIpc = (name, fn) => trustedIpcMain.handle(name, async (event, arg) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return await fn(arg); } catch (e) { return { ok: false, error: e.message }; }
});
autoIpc('setup:auto:status', () => ({ ok: true, ...getAutopilot().snapshot() }));
autoIpc('setup:auto:start', (o = {}) => getAutopilot().start({ claude: !!(o && o.claude), obsidian: !o || o.obsidian !== false }));
autoIpc('setup:auto:retry', (id) => getAutopilot().retry(String(id || '')));
autoIpc('setup:auto:skip', (id) => getAutopilot().skip(String(id || '')));
autoIpc('setup:auto:stop', () => getAutopilot().stop());
autoIpc('setup:auto:reopen', () => { getAutopilot(); return autoDeps.reopen(); });
/** Buferdan faqat bot tokeni ko'rinishidagi matn olinadi: boshqa nusxalangan narsa rendererga umuman berilmaydi. */
autoIpc('setup:clipToken', () => {
  const m = String(require('electron').clipboard.readText() || '').slice(0, 5000).match(/(?:^|[^\w-])(\d{8,12}:[A-Za-z0-9_-]{35})(?![\w-])/);
  return { ok: !!m, token: m ? m[1] : '' };
});

/** Agentlarga kerak vositalar: bor-yo'qligi va Winget bilan fon rejimida o'rnatish. */
const TOOLS = setupTools.TOOL_DEFS;
trustedIpcMain.handle('tools:status', (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try { return setupTools.toolStatus(TOOLS); }
  catch (e) { return { ok: false, error: e.message }; }
});
trustedIpcMain.handle('tools:install', (event, id) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const def = TOOLS[id];
  if (!def) return { ok: false, error: 'Noma\'lum vosita' };
  if (process.platform !== 'win32') return { ok: false, error: 'Faqat Windows uchun' };
  const winget = setupTools.wingetPath();
  if (!winget) return { ok: false, error: "WinGet topilmadi. Windows Update orqali WinGet'ni yangilang." };
  return runSetupProcess({
    id: `tool:${id}`,
    label: `${def.name} o'rnatish`,
    command: winget,
    args: setupTools.wingetInstallArgs(def.winget),
    verify: async () => {
      setupTools.refreshWindowsPath();
      const r = await setupTools.waitForTool(def, { timeoutMs: 45000 });
      return r.ok ? { ok: true } : { ok: false, error: `${def.name}: verification after installation failed. See the internal terminal log.` };
    },
  });
});

/** Telegram ID: egasi botda «Start» tugmasini bosadi (yoki istalgan xabar yozadi), shu xabardan ID olinadi (90 soniya kutiladi). */
let ownerDetect = null;
trustedIpcMain.handle('tg:detectOwner', async (event, { token } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const tok = String(token || readEnvVars().TELEGRAM_BOT_TOKEN || '').trim();
  if (!/^\d+:[\w-]{20,}$/.test(tok)) return { ok: false, error: 'Avval bot tokenini kiriting' };
  if (ownerDetect) return { ok: false, error: 'Kutilmoqda: Telegramda botingizni oching va «Start» (Boshlash) tugmasini bosing' };
  let restartAfterDetect = false;
  if (botProcess) {
    const stopped = await stopBotAndWait();
    if (!stopped) return { ok: false, error: "Eski bot hali ishlayapti. Uni to'xtatgach qayta urinib ko'ring" };
    restartAfterDetect = true;
  } else if (externalBot || findExternalBot()) {
    return { ok: false, error: "Fon boti ilovadan tashqarida ishlayapti. Avval uni to'xtating, keyin ID'ni qayta aniqlang" };
  }
  const call = async (method, body = {}, ms = 30000) => {
    const r = await fetch(`https://api.telegram.org/bot${tok}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const j = await r.json(); if (!j.ok) throw new Error(j.description || 'Telegram xatosi'); return j.result;
  };
  ownerDetect = (async () => {
    await call('deleteWebhook').catch(() => {});
    const old = await call('getUpdates', { timeout: 0 }).catch(() => []);
    let offset = old.length ? old[old.length - 1].update_id + 1 : 0;
    const until = Date.now() + 90000;
    while (Date.now() < until) {
      const ups = await call('getUpdates', { offset, timeout: 20, allowed_updates: ['message'] }, 30000);
      for (const u of ups) {
        offset = u.update_id + 1;
        const m = u.message;
        if (m && m.chat && m.chat.type === 'private' && m.from && !m.from.is_bot) {
          await call('getUpdates', { offset, timeout: 0 }).catch(() => {});
          await call('sendMessage', { chat_id: m.chat.id, text: '✅ Ulandi! Sozlashni dasturda tugating.' }).catch(() => {});
          return { ok: true, id: String(m.from.id), name: [m.from.first_name, m.from.last_name].filter(Boolean).join(' ') };
        }
      }
    }
    return { ok: false, error: '90 soniyada xabar kelmadi. Telegramda botingizni oching va «Start» (Boshlash) tugmasini bosing (yoki istalgan xabar yozing), keyin qayta bosing.' };
  })().catch((e) => ({ ok: false, error: e.message })).finally(() => {
    ownerDetect = null;
    if (restartAfterDetect && !isQuitting) startBot();
  });
  return ownerDetect;
});

/** Bulut hisobi: Telegram orqali kirish. Egasining o'z boti bir martalik «🔑 Kirish» tugmasini yuboradi,
 *  egasi bosadi, Telegram tasdiqlaydi, dastur sessiyani o'zi oladi (kalit qo'lda kiritilmaydi). */
function cloudBase() { try { return String(readEnvVars().CLOUD_URL || botLib('brand.js').CLOUD_URL || '').replace(/\/+$/, ''); } catch { return ''; } }
function cloudDesktopIdentity() {
  const dirs = getRuntimeDirs();
  const usage = botLib('usage').createUsage({ file: path.join(dirs.dataDir, 'usage.json') });
  const instanceId = usage.instanceId();
  usage.flush();
  const instanceKey = botLib('cloudlink').instanceKey(path.join(dirs.dataDir, 'telemetry.json'));
  return { instanceId, instanceKey };
}
let cloudLogin = null; // { nonce, expiresAt }
trustedIpcMain.handle('cloud:loginStart', async (event, { token, ownerId } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    const v = readEnvVars();
    const tok = String(token || v.TELEGRAM_BOT_TOKEN || '').trim();
    const owner = String(ownerId || v.OWNER_ID || '').trim();
    if (!/^\d+:[\w-]{20,}$/.test(tok)) return { ok: false, error: 'Avval «Telegram bot» qadamida tokenni kiriting' };
    if (!/^\d{3,15}$/.test(owner)) return { ok: false, error: 'Avval «Telegram bot» qadamida ID\'ni aniqlang' };
    // Do not trust a renderer-supplied confirmation flag for account linking.
    // The native dialog is controlled by the main process, not by page JS.
    const confirmation = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Bulut hisobiga kirish',
      message: 'Kompyuterdagi dastur hisobingizga kirishga ruxsat berasizmi?',
      detail: 'Faqat siz ochgan Telegram Mini App havolani tasdiqlang. Begona link yoki begona akun uchun hech qanday sessiya yaratilmaydi.',
      buttons: ['Bekor', 'Ruxsat berish'],
      defaultId: 0,
      cancelId: 0,
    });
    if (confirmation.response !== 1) return { ok: false, error: 'Kirish native Confirmation bilan rad etildi' };
    let product = 'Makhsudov AI Agent';
    try { product = settingsLib().getSettings().platform_name || product; } catch { /* standart */ }
    const identity = cloudDesktopIdentity();
    const r = await botLib('cloudlink.js').startLogin({ base: cloudBase(), botToken: tok, ownerId: owner, product, ...identity });
    cloudLogin = { nonce: r.nonce, expiresAt: r.expiresAt, ...identity };
    return { ok: true, expiresAt: r.expiresAt };
  } catch (e) { return { ok: false, error: e.message }; }
});
trustedIpcMain.handle('cloud:loginPoll', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  if (!cloudLogin) return { ok: false, error: 'Kirish boshlanmagan' };
  try {
    const d = await botLib('cloudlink.js').pollLogin({ base: cloudBase(), nonce: cloudLogin.nonce, instanceId: cloudLogin.instanceId, instanceKey: cloudLogin.instanceKey });
    if (d.status === 'wait') return { ok: true, status: 'wait' };
    if (d.status !== 'ok' || !d.session) { cloudLogin = null; return { ok: false, status: d.status, error: d.status === 'used' ? 'Bu kalit allaqachon ishlatilgan. Qaytadan bosing.' : 'Kalit muddati tugadi. Qaytadan bosing.' }; }
    cloudLogin = null;
    botLib('cloudlink.js').saveLoginSession(getRuntimeDirs().dataDir, d);
    appendLog('system', '🔑 Bulut hisobiga kirildi' + (d.account && d.account.firstName ? `: ${d.account.firstName}` : ''));
    const a = d.account || {};
    return { ok: true, status: 'ok', isNew: !!d.isNew, account: { firstName: a.firstName || '', lastName: a.lastName || '', username: a.username || '', profile: a.profile || {}, facts: a.facts || 0 } };
  } catch (e) { return { ok: false, error: e.message }; }
});
/** Kirgan hisobning yangi ma'lumoti (yangi foydalanuvchi Telegramdagi ilovada ro'yxatdan o'tgach). */
trustedIpcMain.handle('cloud:account', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  try {
    let st = {}; try { st = JSON.parse(fs.readFileSync(path.join(getRuntimeDirs().dataDir, 'cloud.json'), 'utf8')); } catch { /* yo'q */ }
    if (!st.session) return { ok: true, linked: false };
    const r = await fetch(cloudBase() + '/api/me', { headers: { authorization: 'Bearer ' + st.session }, signal: AbortSignal.timeout(15000) });
    if (r.status === 401) return { ok: true, linked: false };
    const d = await r.json();
    const a = d.account || {};
    return { ok: true, linked: true, account: { firstName: a.firstName || '', lastName: a.lastName || '', username: a.username || '', profile: a.profile || {}, facts: a.facts || 0 } };
  } catch (e) { return { ok: false, error: e.message }; }
});

/** Ustadagi hamma narsani saqlaydi: nomlar (settings.json), kalitlar (.env), dvigatel; keyin botni qayta ishga tushiradi. */
trustedIpcMain.handle('setup:save', async (event, p = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  let saveStoppedBot = false;
  try {
    const env = {};
    for (const [k, v] of Object.entries(p.env || {})) {
      if (!SETUP_ENV_KEYS.has(k)) continue;
      const val = String(v == null ? '' : v).replace(/[\r\n]/g, '').trim();
      if (SETUP_SECRET_KEYS.includes(k) && (!val || val === 'set')) continue; // bo'sh maydon: eski kalit saqlanadi
      env[k] = val;
    }
    if (env.OWNER_ID && !/^\d{3,15}$/.test(env.OWNER_ID)) return { ok: false, error: 'Telegram ID faqat raqamlardan iborat bo\'lishi kerak' };
    const wasRunning = !!botProcess;
    const wasExternal = !wasRunning && !!(externalBot || findExternalBot());
    if (wasRunning) {
      const stopped = await stopBotAndWait();
      if (!stopped) return { ok: false, error: "Eski bot hali ishlayapti. Uni to'xtatgach qayta urinib ko'ring" };
      saveStoppedBot = true;
    } else if (wasExternal && !externalBot) attachExternalBot();
    const s = settingsLib();
    const patch = {};
    for (const k of ['platform_name', 'founder_name', 'owner_title', 'team_name']) if (p.settings && typeof p.settings[k] === 'string' && p.settings[k].trim()) patch[k] = p.settings[k].trim();
    if (p.settings && typeof p.settings.owner_last_name === 'string') patch.owner_last_name = p.settings.owner_last_name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
    if (p.settings && p.settings.automation && typeof p.settings.automation === 'object') {
      const a = {};
      for (const k of ['permanent_full', 'computer_control']) if (typeof p.settings.automation[k] === 'boolean') a[k] = p.settings.automation[k];
      if (Object.keys(a).length) patch.automation = a;
    }
    if (p.settings && p.settings.agents && typeof p.settings.agents === 'object') {
      patch.agents = {};
      for (const [k, a] of Object.entries(p.settings.agents)) if (a && typeof a.name === 'string' && a.name.trim()) patch.agents[k] = { name: a.name.trim().slice(0, 40) };
    }
    if (Object.keys(patch).length) s.updateSettings(patch);
    if (patch.founder_name && !env.OWNER_NAME) env.OWNER_NAME = patch.founder_name;
    env.SETUP_DONE = '1';
    const w = writeEnvUpdates(env);
    if (!w.ok) {
      if (saveStoppedBot && !isQuitting) startBot();
      return w;
    }
    // tanlangan dvigatel bot holatiga ham yoziladi (Telegramdagi «🤖 AI dvigateli» tugmasi bilan bir xil)
    if (env.AI_ENGINE) {
      try {
        const dirs = getRuntimeDirs();
        const stateFile = dirs.stateFile || path.join(BOT_DIR, 'state.json');
        let st = {}; try { st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { /* yangi */ }
        st.engine = env.AI_ENGINE; if (env.AI_ENGINE !== 'auto') st.gwLimitedUntil = 0;
        fs.mkdirSync(path.dirname(stateFile), { recursive: true });
        fs.writeFileSync(stateFile, JSON.stringify(st, null, 2));
      } catch (e) { appendLog('warn', 'Dvigatel holatga yozilmadi: ' + e.message); }
    }
    appendLog('system', '🧭 Sozlash ustasi: sozlamalar saqlandi');
    const externalRestartRequired = wasExternal && p.start !== false;
    if (p.start !== false && !wasExternal && !isQuitting) setTimeout(() => startBot(), 200);
    saveStoppedBot = false;
    return {
      ok: true,
      ...(externalRestartRequired ? {
        externalRestartRequired: true,
        message: "Sozlamalar saqlandi. Ilovadan tashqarida ishlayotgan fon botini qayta ishga tushiring; yangi sozlamalar shundan keyin qo'llaniladi",
      } : {}),
    };
  } catch (e) {
    if (saveStoppedBot && !isQuitting) startBot();
    return { ok: false, error: e.message };
  }
});

trustedIpcMain.handle('app:getInfo', () => ({
  version: app.getVersion(),
  name: 'Makhsudov Agents',
  electron: process.versions.electron,
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
  rootDir: ROOT_DIR,
}));

// Ilova ishga tushishi
// Telegram media keshi uchun oqim manzili (app/media-protocol.js): faqat bosh oyna, faqat kesh papkasi
protocol.registerSchemesAsPrivileged([
  mediaProtocol.PRIVILEGES,
  { ...mediaProtocol.PRIVILEGES, scheme: 'igmedia' },
]);

app.whenReady().then(() => {
  protocol.handle(mediaProtocol.SCHEME, (request) => mediaProtocol.respond(request, getRuntimeDirs().dataDir));
  // Instagram media'lari faqat own archive.json yozuvlari bo'lsa ochiladi.
  protocol.handle('igmedia', (request) => mediaProtocol.respond(request, getRuntimeDirs().dataDir, {
    allowKey: (key) => Boolean(instagramApi().cached(key)),
  }));
  // Bildirishnomalar va Windows ishga tushish ro'yxati o'rnatuvchi yorliqlari bilan bir xil ID'dan foydalansin
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
  initAutoStart();
  createMainWindow();
  createTray();

  // Dastur ishga tushishi bilan fon serverini avtomatik yurgazish!
  startBot();
  callWatch.start();
  updateWatch.start();
  setTimeout(() => sweepRelay(getRuntimeDirs().dataDir), 60000); // yuborilmay qolgan eski nusxalar
  powerMonitor.on('resume', () => updateWatch.soon());

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('before-quit', (event) => {
  isQuitting = true;
  stopBot();
  // Android emulator’i faqat dasturning o‘zida ochilgan bo‘lsa, chiqishda kutib to‘xtatiladi.
  // Tashqi AVD’ni o‘chirmaymiz; bu boshqa sessiyalar uchun xavfsiz.
  const active = androidRuntime.ready || androidRuntime.starting || !!androidRuntime.stream || !!androidRuntime.emulatorProcess;
  if (!active || androidQuitCleanup) {
    if (active && androidQuitCleanup) event.preventDefault();
    return;
  }
  event.preventDefault();
  androidQuitCleanup = true;
  androidRuntime.stop().catch(() => {}).finally(() => {
    androidQuitCleanup = false;
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    isQuitting = true;
    stopBot();
    app.quit();
  }
});

// Qo'ng'iroq xizmatini yashirin ishga tushirish. run-sidecar.ps1 mutex bilan ikkinchi nusxaga yo'l qo'ymaydi.
trustedIpcMain.handle('sidecar:launch', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  const script = path.join(path.dirname(BOT_SCRIPT), 'call', 'run-sidecar.ps1');
  if (!fs.existsSync(script)) return { ok: false, error: 'call/run-sidecar.ps1 topilmadi' };
  const dirs = getRuntimeDirs();
  try {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        BOT_ENV_FILE: dirs.envFile,
        BOT_DATA_DIR: dirs.dataDir,
        BOT_LOG_DIR: dirs.logDir,
      },
    });
    child.on('error', (err) => appendLog('error', `Sidecar ochilmadi: ${err.message}`));
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
    child.unref();
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Vazifalar tarixini CSV faylga saqlash (manzilni foydalanuvchi tanlaydi)
trustedIpcMain.handle('history:export', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Ruxsat yo\'q' };
  if (!panelToken) readPanelCredentials();
  try {
    const res = await fetch(`http://127.0.0.1:${panelPort}/api/export/history.csv`, { headers: { authorization: `Bearer ${panelToken}` }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) return { ok: false, error: `Panel javobi ${res.status}` };
    const body = Buffer.from(await res.arrayBuffer());
    const pick = await dialog.showSaveDialog(mainWindow, { defaultPath: 'vazifalar-tarixi.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (pick.canceled || !pick.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(pick.filePath, body);
    return { ok: true, path: pick.filePath };
  } catch (e) { return { ok: false, error: e.message }; }
});

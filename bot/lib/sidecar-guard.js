'use strict';
/**
 * Qo'ng'iroq va agent hisobi xizmati (bot/call/sidecar.py) qo'riqchisi.
 *
 * Avval sidecar faqat BOTNI-FONDA-ISHGA-TUSHIR yoki dasturdagi tugma bilan yoqilardi: dastur orqali ishga
 * tushganda yoki kompyuter qayta yonganda u o'chiq qolib, «📞 Qo'ng'iroq» xato berardi. Endi bot o'zi:
 *  - ishga tushganda sidecar'ni yashirin yoqadi (run-sidecar.ps1: mutex bilan bitta nusxa, qulasa qayta yoqadi);
 *  - har 30 soniyada tekshiradi, javob bermay qolsa qayta yoqadi;
 *  - qo'ng'iroq yoki hisob amali oldidan ensure(): kerak bo'lsa yoqib, tayyor bo'lishini kutadi va aniq sababni aytadi.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createSidecarGuard({ callDir, logFile, ping, log = console, enabled = true, platform = process.platform, spawnFn = spawn, now = Date.now, dataDir, envFile }) {
  const script = path.join(callDir, 'run-sidecar.ps1');
  const sourcePython = path.join(callDir, '.venv', platform === 'win32' ? 'Scripts' : 'bin', platform === 'win32' ? 'python.exe' : 'python');
  const sourceSession = path.join(callDir, 'kibriddin_call.session');
  const hasRuntimeDir = !!(dataDir || process.env.BOT_DATA_DIR);
  const runtimeDataDir = path.resolve(dataDir || process.env.BOT_DATA_DIR || path.join(callDir, '..', 'data'));
  const runtimePython = path.join(runtimeDataDir, 'call', '.venv', platform === 'win32' ? 'Scripts' : 'bin', platform === 'win32' ? 'python.exe' : 'python');
  const runtimeSession = path.join(runtimeDataDir, 'call', 'kibriddin_call.session');
  const computedPython = hasRuntimeDir && !fs.existsSync(sourcePython) ? runtimePython : sourcePython;
  const computedSession = hasRuntimeDir && !fs.existsSync(sourceSession) ? runtimeSession : sourceSession;
  // Foydalanuvchi .env da CALL_PYTHON/CALL_SESSION ko'rsatsa, mavjud yo'l ustuvor bo'ladi.
  // .session kengaytmasi run-sidecar.ps1 va sidecar.py uchun bazaga keltiriladi.
  const explicitPython = String(process.env.CALL_PYTHON || '').trim();
  const explicitSessionRaw = String(process.env.CALL_SESSION || '').trim();
  const explicitSession = explicitSessionRaw ? ( /\.session$/i.test(explicitSessionRaw) ? explicitSessionRaw : `${explicitSessionRaw}.session` ) : '';
  const python = explicitPython && fs.existsSync(explicitPython) ? explicitPython : computedPython;
  const session = explicitSession && fs.existsSync(explicitSession) ? explicitSession : computedSession;
  const sessionBase = session.replace(/\.session$/i, '');
  const envPath = envFile || process.env.BOT_ENV_FILE || path.join(callDir, '..', '.env');
  let lastLaunch = 0;
  let downSince = 0;
  let timer = null;
  let launches = 0;

  /** O'rnatilganmi: Python muhiti va agent akkaunti sessiyasi bor-yo'qligi. */
  function installed() {
    if (!fs.existsSync(python)) return { ok: false, reason: 'qo\'ng\'iroq qismi o\'rnatilmagan: Sozlash ustasi → Avtomatik sozlash' };
    if (!fs.existsSync(session)) return { ok: false, reason: 'agent Telegram hisobi ulanmagan: Sozlash ustasi → Agent hisobi' };
    if (platform === 'win32' && !fs.existsSync(script)) return { ok: false, reason: 'call/run-sidecar.ps1 topilmadi' };
    return { ok: true };
  }

  /** Paketlangan build .venv/sessiyani saqlamaydi: launcher birinchi ishga tushirishda yaratishi mumkin. */
  function canBootstrap() {
    return platform === 'win32' && fs.existsSync(script) && fs.existsSync(path.join(callDir, 'requirements.txt'));
  }

  /**
   * run-sidecar.ps1 ni yashirin ishga tushiradi. Ikkinchi nusxa bo'lsa skript o'zi chiqib ketadi.
   * Ikki bosqichli: `detached` (konsolsiz) PowerShell hech narsa bajarmay chiqib ketadi, oddiy bola jarayon esa
   * bot bilan birga o'ladi (libuv job). Shuning uchun qisqa yashirin PowerShell `Start-Process` bilan skriptni
   * o'z yashirin oynasida, botdan mustaqil yoqadi — bot qayta yonsa ham qo'ng'iroq xizmati uzilmaydi.
   */
  function launchCommand() {
    const q = (x) => `'${String(x).replace(/'/g, "''")}'`;
    const inner = `-NoProfile -ExecutionPolicy Bypass -File "${script}"`;
    const cmd = `Start-Process -FilePath powershell.exe -WindowStyle Hidden -WorkingDirectory ${q(callDir)} -ArgumentList ${q(inner)}`;
    return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(cmd, 'utf16le').toString('base64')];
  }

  function launch({ minGapMs = 90000 } = {}) {
    if (!enabled || platform !== 'win32') return false;
    if (!installed().ok && !canBootstrap()) return false;
    if (now() - lastLaunch < minGapMs) return false;
    lastLaunch = now();
    try {
      const child = spawnFn('powershell.exe', launchCommand(), {
        cwd: callDir,
        stdio: 'ignore',
        windowsHide: true,
        env: {
          ...process.env,
          BOT_ENV_FILE: envPath,
          BOT_DATA_DIR: runtimeDataDir,
          BOT_LOG_DIR: path.dirname(logFile),
          CALL_SESSION: sessionBase,
          CALL_PYTHON: python,
        },
      });
      child.on?.('error', (e) => log.warn?.('qo\'ng\'iroq xizmati ishga tushmadi:', e.message));
      child.on?.('exit', (code) => { if (code) log.warn?.(`qo'ng'iroq xizmatini yoqib bo'lmadi (PowerShell kodi ${code})`); });
      child.unref?.();
      launches++;
      log.info?.('Qo\'ng\'iroq xizmati (sidecar) ishga tushirildi');
      return true;
    } catch (e) {
      log.warn?.('qo\'ng\'iroq xizmati ishga tushmadi:', e.message);
      return false;
    }
  }

  /** sidecar.log oxiridan tushunarli sabab (bo'lsa). */
  function lastProblem() {
    let tail = '';
    try {
      const st = fs.statSync(logFile);
      const len = Math.min(st.size, 8192);
      const fd = fs.openSync(logFile, 'r');
      try { const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, st.size - len); tail = buf.toString('utf8'); } finally { fs.closeSync(fd); }
    } catch { return ''; }
    const last = tail.split(/\r?\n/).filter((l) => l.trim()).slice(-15).join('\n');
    if (/akkaunt\w* ulanmagan|sessiya chiqib ketgan|kod 4\)/i.test(last)) return 'agent Telegram hisobidan chiqib ketilgan: Sozlash ustasi → Agent hisobi orqali qayta ulang';
    if (/ModuleNotFoundError|ImportError|DLL load failed/i.test(last)) return 'qo\'ng\'iroq kutubxonalari buzilgan: Sozlash ustasi → Avtomatik sozlash ni qayta ishga tushiring';
    if (/database is locked/i.test(last)) return 'agent sessiyasi band (ikkinchi nusxa): 1 daqiqadan keyin qayta urining';
    if (/network location cannot be reached|connecting failed|TimeoutError|ConnectionAborted|ConnectionReset|getaddrinfo|Server closed the connection|Cannot send requests while disconnected|reconnect/i.test(last)) {
      return 'Telegram serverlariga ulanib bo\'lmayapti: internet (yoki VPN/proksi) ni tekshiring';
    }
    return '';
  }

  /**
   * Sidecar tayyor bo'lishini ta'minlaydi: javob bermasa yoqadi va kutadi.
   * Natija: { ok:true, started? } yoki { ok:false, reason }.
   */
  async function ensure({ wait = 45000, step = 1500 } = {}) {
    let p = await ping();
    if (p.ok) { downSince = 0; return { ok: true }; }
    const inst = installed();
    if (!inst.ok && !canBootstrap()) return { ok: false, reason: inst.reason };
    let started = false;
    if (!p.listening) started = launch({ minGapMs: 15000 });
    const until = now() + wait;
    while (now() < until) {
      await sleep(step);
      p = await ping();
      if (p.ok) { downSince = 0; return { ok: true, started }; }
    }
    return { ok: false, reason: lastProblem() || p.reason || 'qo\'ng\'iroq xizmati javob bermayapti' };
  }

  /** Doimiy kuzatuv: xizmat 45+ soniya tinglamasa qayta yoqiladi (Telegram uzilishi sidecar'ning o'zida tiklanadi). */
  function watch(intervalMs = 30000) {
    if (!enabled || timer) return;
    const tick = async () => {
      const p = await ping().catch(() => ({ ok: false }));
      if (p.ok || p.listening) { downSince = 0; return; }
      if (!downSince) { downSince = now(); if (launches === 0) launch({ minGapMs: 0 }); return; }
      if (now() - downSince >= 45000) launch();
    };
    tick();
    timer = setInterval(tick, intervalMs);
    timer.unref?.();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }

  return { ensure, launch, watch, stop, installed, lastProblem, launches: () => launches };
}

module.exports = { createSidecarGuard };

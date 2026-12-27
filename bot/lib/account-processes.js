'use strict';
/** Additional Telegram account'lar uchun izolangan lightweight sidecar processes. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { createRedactor } = require('./redaction');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createAccountProcessManager({ registry, cfg, log = console, python = '', spawnFn = spawn, fetchImpl = fetch, now = Date.now, waitMs = 20000, stepMs = 500, archiveRoot = '' } = {}) {
  if (!registry || !cfg?.DATA_DIR) throw new Error('registry va cfg.DATA_DIR kerak');
  const callDir = path.join(__dirname, '..', 'call');
  const script = path.join(callDir, 'account_sidecar.py');
  const children = new Map();
  const launching = new Map();

  function pythonBinary() {
    const explicit = String(python || cfg.CALL_PYTHON || process.env.CALL_PYTHON || '').trim();
    if (explicit && fs.existsSync(explicit)) return explicit;
    const name = process.platform === 'win32' ? path.join('Scripts', 'python.exe') : path.join('bin', 'python');
    const source = path.join(callDir, '.venv', name);
    if (fs.existsSync(source)) return source;
    const runtime = path.join(cfg.DATA_DIR, 'call', '.venv', name);
    return fs.existsSync(runtime) ? runtime : source;
  }

  function accountDataDir(account) { return path.join(cfg.DATA_DIR, 'accounts', account.id); }
  function archiveDir(account) { return path.join(archiveRoot || path.join(os.homedir(), '.makhsudov-agent', 'agent-archive'), account.id); }
  function portOf(account) { return Number(String(account.sidecarUrl).split(':').pop()) || 8801; }

  function environment(account) {
    const data = accountDataDir(account);
    fs.mkdirSync(data, { recursive: true, mode: 0o700 });
    fs.mkdirSync(archiveDir(account), { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(cfg.DATA_DIR, 'tmp', 'relay'), { recursive: true });
    if (account.settings && typeof account.settings === 'object') {
      fs.writeFileSync(path.join(data, 'ghost.json'), JSON.stringify(account.settings, null, 2), { encoding: 'utf8', mode: 0o600 });
    }
    const inherited = { ...process.env };
    // Tests and embedders may provide cfg directly instead of loading
    // process.env through config.js. Pass only the sidecar's required public
    // configuration explicitly; account credentials are overwritten below.
    for (const key of ['TG_API_ID', 'TG_API_HASH', 'OWNER_ID', 'CALL_ENABLED', 'CALL_LIVE', 'FFMPEG_BIN']) {
      if (cfg[key] !== undefined && cfg[key] !== null && cfg[key] !== '') inherited[key] = String(cfg[key]);
    }
    return {
      ...inherited,
      BOT_ENV_FILE: cfg.ENV_FILE || process.env.BOT_ENV_FILE || '',
      BOT_DATA_DIR: data,
      BOT_LOG_DIR: cfg.LOG_DIR || process.env.BOT_LOG_DIR || data,
      CALL_SESSION: account.session,
      CALL_ACCOUNT_ID: account.id,
      CALL_SECRET: account.secret,
      BRIDGE_SECRET: cfg.BRIDGE_SECRET || cfg.CALL_SECRET || '',
      CALL_PORT: String(cfg.CALL_PORT || 8790),
      SIDECAR_PORT: String(portOf(account)),
      ACCOUNT_RELAY_DIR: path.join(cfg.DATA_DIR, 'tmp', 'relay'),
      GHOST_ARCHIVE_DIR: archiveDir(account),
      GHOST_MODE: account.ghostEnabled === true ? '1' : '0',
      CALL_LIVE: '0',
    };
  }

  async function health(accountOrId) {
    const account = typeof accountOrId === 'string' ? registry.get(accountOrId) : accountOrId;
    if (!account || account.primary) return { ok: false, listening: false, reason: 'primary sidecar guard ishlatiladi' };
    try {
      const response = await fetchImpl(`${account.sidecarUrl}/health`, {
        headers: { 'x-call-secret': account.secret }, signal: AbortSignal.timeout(2500),
      });
      const value = await response.json().catch(() => ({}));
      if (response.status === 401) return { ok: false, listening: true, reason: 'account sidecar secret mos emas', account: value.account };
      if (!response.ok) return { ok: false, listening: true, reason: `sidecar HTTP ${response.status}`, account: value.account };
      return { ok: value.ok !== false, listening: true, reason: value.ok === false ? (value.reason || 'account ulanmagan') : '', account: value.account || value };
    } catch (error) {
      return { ok: false, listening: false, reason: error.message };
    }
  }

  function launch(accountOrId) {
    const account = typeof accountOrId === 'string' ? registry.get(accountOrId) : accountOrId;
    if (!account || account.primary) return null;
    if (!account.enabled || !account.configured || !fs.existsSync(`${account.session}.session`)) return null;
    if (children.has(account.id) || launching.has(account.id)) return children.get(account.id) || launching.get(account.id);
    const binary = pythonBinary();
    if (!fs.existsSync(binary) || !fs.existsSync(script)) return null;
    const child = spawnFn(binary, [script], {
      cwd: callDir, env: environment(account), windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    launching.set(account.id, child);
    const logFile = path.join(cfg.LOG_DIR || accountDataDir(account), `account-${account.id}.log`);
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    const secrets = [cfg.TG_API_HASH, cfg.CALL_SECRET, cfg.BRIDGE_SECRET, account.secret, account.session];
    const redactError = createRedactor(secrets);
    const stdoutRedact = createRedactor(secrets, { streaming: true });
    const stderrRedact = createRedactor(secrets, { streaming: true });
    const append = (chunk, redact) => {
      const clean = redact(chunk);
      if (!clean) return;
      try { fs.appendFileSync(logFile, clean); } catch { /* log best effort */ }
    };
    const flush = () => {
      append(stdoutRedact.flush(), stdoutRedact);
      append(stderrRedact.flush(), stderrRedact);
    };
    child.stdout?.on('data', (chunk) => append(chunk, stdoutRedact));
    child.stderr?.on('data', (chunk) => append(chunk, stderrRedact));
    child.stdout?.on('end', flush);
    child.stderr?.on('end', flush);
    child.on?.('close', flush);
    child.on?.('error', (error) => log.warn?.(`account ${account.id} sidecar xatosi:`, redactError(error.message)));
    child.on?.('exit', (code) => {
      launching.delete(account.id); children.delete(account.id);
      if (code) log.warn?.(`account ${account.id} sidecar chiqdi (code ${code})`);
    });
    children.set(account.id, child);
    log.info?.(`account ${account.id} sidecar ishga tushirildi`);
    return child;
  }

  async function ensure(accountOrId) {
    const account = typeof accountOrId === 'string' ? registry.get(accountOrId) : accountOrId;
    if (!account) return { ok: false, reason: 'account topilmadi' };
    if (account.primary) return { ok: false, reason: 'primary sidecar guard ishlatiladi' };
    if (!account.enabled) return { ok: false, reason: 'account o\'chirilgan' };
    let state = await health(account);
    if (state.ok) return state;
    // Process tirik tursa, auth/secret xatosi qayta launch qilmaydi:
    // bu Telegram session yoki sidecar kaliti muammosini yashirish emas.
    if (state.listening) return state;
    if (!fs.existsSync(`${account.session}.session`)) return { ok: false, reason: 'account sessiyasi ulanmagan' };
    const child = launch(account);
    if (!child) return { ok: false, reason: 'account sidecar jarayonini ochib bo\'lmadi' };
    const until = now() + waitMs;
    while (now() < until) {
      await sleep(stepMs);
      state = await health(account);
      if (state.ok) return state;
    }
    return state;
  }

  function stop(accountOrId) {
    const id = typeof accountOrId === 'string' ? accountOrId : accountOrId?.id;
    const child = children.get(id) || launching.get(id);
    if (!child) return false;
    try { child.kill(); } catch { /* already exited */ }
    children.delete(id); launching.delete(id);
    return true;
  }
  function stopAll() { for (const id of [...children.keys(), ...launching.keys()]) stop(id); }

  return { ensure, health, launch, stop, stopAll, environment, children };
}

module.exports = { createAccountProcessManager };

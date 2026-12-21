'use strict';
/**
 * Avtomatik sozlash uchun haqiqiy buyruqlar (setup-autopilot.js bosqichlari shularni chaqiradi).
 * Hamma narsa rasmiy manbadan: Winget va Google/Anthropic o'rnatuvchilari. Papka so'ralmaydi: standart joy ishlatiladi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const MCP_NAME = 'makhsudov-agent';
const LOGIN_LIMIT_MS = 5 * 60 * 1000;
const LOGIN_POLL_MS = 4000;
/** Kirish oynasi faqat shu saytlarda ochiladi: o'rnatuvchi chiqarishidagi boshqa havola ochilmaydi. */
const LOGIN_HOSTS = ['accounts.google.com', 'antigravity.google', 'claude.ai', 'claude.com', 'platform.claude.com', 'console.anthropic.com'];

function loginUrl(text) {
  for (const raw of String(text || '').match(/https:\/\/[^\s"'<>\x1b]+/g) || []) {
    try { const u = new URL(raw); if (LOGIN_HOSTS.includes(u.hostname)) return u.toString(); } catch { /* havola emas */ }
  }
  return '';
}

function createDeps(ctx) {
  const { run, kill, readEnv, saveEnv, botLib, setupTools, vaultLib, dataDir, botDir, mcpEntry, folders, hasObsidian = () => false, openExternal = async () => {}, env = process.env, wait = (ms) => new Promise((r) => setTimeout(r, ms)), notes = {} } = ctx;
  const A = () => botLib('antigravity.js');
  const win = process.platform === 'win32';
  const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  let lastUrl = '';

  /** runSetupProcess + bekor qilish → promise. */
  function proc(opts, signal) {
    return new Promise((resolve) => {
      if (signal && signal.aborted) { resolve({ ok: false, error: 'To\'xtatildi' }); return; }
      const onAbort = () => kill(opts.id);
      const r = run({ ...opts, onDone: (status, error) => { if (signal) signal.removeEventListener('abort', onAbort); resolve(status === 'done' ? { ok: true } : { ok: false, error }); } });
      if (!r.ok) { resolve(r); return; }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function winget(signal) {
    let bin = setupTools.wingetPath(env);
    if (bin) return bin;
    // Yangi Windows'da Winget bor, lekin hali foydalanuvchiga ulanmagan bo'lishi mumkin.
    await proc({ id: 'auto:winget', label: 'Windows o\'rnatuvchisi', command: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', 'Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe'] }, signal);
    bin = setupTools.wingetPath(env);
    return bin;
  }

  /** Winget kodi «allaqachon bor» desa ham, natijani haqiqiy tekshiruv hal qiladi. */
  async function wingetInstall(id, label, pkg, check, signal) {
    const bin = await winget(signal);
    if (!bin) return { ok: false, error: 'Windows o\'rnatuvchisi (Winget) topilmadi. Microsoft Store\'da «App Installer» ni yangilab, qayta urinib ko\'ring.' };
    const r = await proc({ id: `auto:${id}`, label, command: bin, args: setupTools.wingetInstallArgs(pkg) }, signal);
    if (signal && signal.aborted) return r;
    for (let i = 0; i < (r.ok ? 20 : 2); i++) {
      setupTools.refreshWindowsPath(env);
      if (await check()) return { ok: true };
      await wait(1000);
    }
    return r.ok ? { ok: false, error: `${label} tugadi, lekin dastur topilmadi. Kompyuterni qayta yoqib, yana urinib ko'ring.` } : r;
  }

  const toolCheck = async (id) => {
    const r = await setupTools.checkToolAsync(setupTools.TOOL_DEFS[id], env);
    if (id === 'python' && r.ok) { const [a, b] = r.version.split('.').map(Number); if (a < 3 || (a === 3 && b < 10)) return { ok: false, error: 'eski versiya' }; }
    return r;
  };

  function saveBin(kind, bin) {
    const up = kind === 'claude' ? { CLAUDE_BIN: bin, CLAUDE_DIR: path.dirname(bin) } : { AGY_BIN: bin, AGY_DIR: path.dirname(bin) };
    const cur = readEnv();
    if (Object.entries(up).every(([k, v]) => cur[k] === v)) return;
    saveEnv(up); notes.env = true;
  }

  function engine(kind) {
    const name = kind === 'claude' ? 'Claude Code' : 'Google Antigravity';
    const bin = () => (kind === 'claude' ? A().findClaude(readEnv()) : A().findAgyBin(readEnv()));
    const ready = () => (kind === 'claude' ? A().checkClaudeReady(readEnv()) : A().checkAgyReady(readEnv()));
    return {
      bin: async () => bin(), ready,
      async install(signal) {
        if (!win) return { ok: false, error: 'Avtomatik o\'rnatish hozircha faqat Windows\'da ishlaydi' };
        let r;
        if (kind === 'claude') r = await wingetInstall('claude', `${name} o'rnatish`, 'Anthropic.ClaudeCode', async () => !!bin(), signal);
        else {
          const file = path.join(os.tmpdir(), `makhsudov-agy-${process.pid}-${Date.now()}.ps1`);
          const q = (v) => String(v).replace(/'/g, "''");
          const script = `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; $code = 1; try { Invoke-WebRequest -UseBasicParsing -Uri 'https://antigravity.google/cli/install.ps1' -OutFile '${q(file)}'; & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File '${q(file)}' --skip-path --skip-aliases; if ($null -ne $LASTEXITCODE) { $code = $LASTEXITCODE } } catch { [Console]::Error.WriteLine($_.Exception.Message) } finally { Remove-Item -LiteralPath '${q(file)}' -Force -ErrorAction SilentlyContinue }; exit $code`;
          const official = async () => {
            const x = await proc({ id: 'auto:agy', label: `${name} o'rnatish`, command: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script] }, signal);
            for (let i = 0; i < (x.ok ? 20 : 1) && !bin(); i++) await wait(500);
            return bin() ? { ok: true } : (x.ok ? { ok: false, error: 'dastur topilmadi' } : x);
          };
          r = await official();
          if (!r.ok && !(signal && signal.aborted)) r = await wingetInstall('agy2', `${name} o'rnatish`, 'Google.AntigravityCLI', async () => !!bin(), signal); // zaxira yo'l
        }
        if (r.ok) saveBin(kind, bin());
        return r;
      },
      /** Brauzer o'zi ochiladi; tasdiqlangani rasmiy holat buyrug'i bilan tekshirib turiladi. */
      async login({ signal } = {}) {
        const b = bin();
        if (!b) return { ok: false, error: `${name} o'rnatilmagan` };
        lastUrl = '';
        const stop = new AbortController();
        const outer = () => stop.abort();
        if (signal) { if (signal.aborted) return { ok: false, error: 'To\'xtatildi' }; signal.addEventListener('abort', outer, { once: true }); }
        let ended = null; let buf = '';
        const p = proc({
          id: `login:${kind}`, label: `${name} hisobiga kirish`, command: b, args: kind === 'claude' ? ['auth', 'login'] : ['login'], cwd: os.homedir(), redactOutput: true,
          onSafeOutput: (t) => { buf = (buf + t).slice(-8000); lastUrl = loginUrl(buf) || lastUrl; },
          spawnProcess: (c, a, o) => A().spawnEngine(c, a, o),
        }, stop.signal).then((r) => { ended = r; });
        const until = Date.now() + (ctx.loginLimitMs || LOGIN_LIMIT_MS);
        try {
          while (Date.now() < until) {
            await Promise.race([p, wait(ctx.loginPollMs || LOGIN_POLL_MS)]);
            if (signal && signal.aborted) return { ok: false, error: 'To\'xtatildi' };
            if (await ready()) return { ok: true };
            if (ended) return { ok: false, error: ended.ok ? 'Hisobga kirish tasdiqlanmadi. Qayta urinib ko\'ring.' : ended.error };
          }
          return { ok: false, error: '5 daqiqada tasdiqlanmadi. «Qayta» ni bosib, brauzerda ruxsat berish tugmasini bosing.' };
        } finally { lastUrl = ''; if (!ended) stop.abort(); if (signal) signal.removeEventListener('abort', outer); }
      },
    };
  }

  // ---- Python kutubxonalari (ovoz va kompyuter boshqaruvi) ----
  const tail = win ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const venv = path.join(dataDir, 'py', '.venv');
  const venvPy = path.join(venv, ...tail);
  const imports = (bin, mods) => new Promise((resolve) => {
    if (!fs.existsSync(bin)) { resolve(false); return; }
    require('child_process').execFile(bin, ['-c', mods.map((m) => `import importlib.util as u; assert u.find_spec('${m}')`).join('\n')], { timeout: 20000, windowsHide: true }, (e) => resolve(!e));
  });
  const python = {
    async ready() {
      const own = (part) => path.join(botDir, part, '.venv', ...tail);
      const [voice, screen] = await Promise.all([
        imports(fs.existsSync(own('tts')) ? own('tts') : venvPy, ['edge_tts']),
        imports(fs.existsSync(own('tools')) ? own('tools') : venvPy, ['pyautogui', 'PIL']),
      ]);
      return voice && screen;
    },
    async install(signal) {
      const py = await toolCheck('python');
      if (!py.ok) return { ok: false, error: 'Python topilmadi' };
      fs.mkdirSync(path.dirname(venv), { recursive: true });
      if (!fs.existsSync(venvPy)) {
        const v = await proc({ id: 'auto:venv', label: 'Python muhiti', command: py.path, args: [...py.prefix, '-m', 'venv', venv] }, signal);
        if (!v.ok) return v;
      }
      // Ekran kutubxonasining 8 ta qismi manba holida keladi. Har biri uchun alohida muhit yasalmasin: setuptools bir marta qo'yiladi (bir necha barobar tez).
      const pip = ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input'];
      const base = await proc({ id: 'auto:pip', label: 'Python kutubxonalari', command: venvPy, args: [...pip, 'setuptools', 'wheel'], env: { PYTHONUTF8: '1' } }, signal);
      if (!base.ok) return base;
      const reqs = ['tts', 'tools'].flatMap((d) => ['-r', path.join(botDir, d, 'requirements.txt')]);
      const r = await proc({ id: 'auto:pip', label: 'Ovoz va ekran kutubxonalari', command: venvPy, args: [...pip, '--no-build-isolation', '--use-pep517', ...reqs], env: { PYTHONUTF8: '1' } }, signal);
      if (!r.ok) return r;
      if (!(await python.ready())) return { ok: false, error: 'Kutubxonalar o\'rnatildi, lekin ishga tushmadi. Qayta urinib ko\'ring.' };
      notes.python = true;
      return { ok: true };
    },
  };

  // ---- Antigravity ↔ agent: MCP ulanishi ----
  const mcpFile = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
  const mcp = {
    async linked() {
      try {
        const s = JSON.parse(fs.readFileSync(ctx.mcpFile || mcpFile, 'utf8')).mcpServers[MCP_NAME];
        return !!s && !s.disabled && s.command === mcpEntry.command && JSON.stringify(s.args || []) === JSON.stringify(mcpEntry.args);
      } catch { return false; }
    },
    async link() {
      const b = A().findAgyBin(readEnv());
      if (!b) return { ok: false, error: 'Antigravity topilmadi' };
      const r = await proc({ id: 'auto:mcp', label: 'Antigravity hamkorligi', command: b, args: ['mcp', 'add', MCP_NAME, '--', mcpEntry.command, ...mcpEntry.args], cwd: os.homedir(), spawnProcess: (c, a, o) => A().spawnEngine(c, a, o) });
      if (!r.ok) return r;
      return (await mcp.linked()) ? { ok: true } : { ok: false, error: 'Antigravity sozlamani saqlamadi. Qayta urinib ko\'ring.' };
    },
  };

  const obsidian = {
    installed: async () => hasObsidian() || [path.join(local, 'Programs', 'Obsidian', 'Obsidian.exe'), path.join(local, 'Obsidian', 'Obsidian.exe'), path.join(env.ProgramFiles || 'C:\\Program Files', 'Obsidian', 'Obsidian.exe')].some((f) => fs.existsSync(f)),
    install: (signal) => (win ? wingetInstall('obsidian', 'Obsidian o\'rnatish', 'Obsidian.Obsidian', () => obsidian.installed(), signal) : Promise.resolve({ ok: false, error: 'Avtomatik o\'rnatish hozircha faqat Windows\'da ishlaydi' })),
  };

  const vault = {
    async current() { const v = readEnv().OBSIDIAN_VAULT; try { return v && fs.statSync(v).isDirectory() ? v : ''; } catch { return ''; } },
    async pick() {
      const found = vaultLib.findVaults({ ...folders, home: os.homedir(), configured: '' }).filter((v) => v.valid);
      const dir = found.length ? found[0].path : vaultLib.createVault(folders.documents);
      if (!found.length) vaultLib.registerVault(folders.appData, dir);
      const saved = saveEnv({ OBSIDIAN_VAULT: dir });
      if (!saved.ok) return { ok: false, error: saved.error || 'Papkani saqlab bo\'lmadi' };
      notes.env = true;
      return { ok: true, path: dir, created: !found.length };
    },
  };

  return {
    tools: { check: toolCheck, install: (id, signal) => (win ? wingetInstall(id, `${setupTools.TOOL_DEFS[id].name} o'rnatish`, setupTools.TOOL_DEFS[id].winget, async () => (await toolCheck(id)).ok, signal) : Promise.resolve({ ok: false, error: 'Avtomatik o\'rnatish hozircha faqat Windows\'da ishlaydi' })) },
    agy: engine('agy'), claude: engine('claude'), python, mcp, obsidian, vault,
    /** «Brauzerni qayta ochish»: faqat hozir kutilayotgan kirish havolasi. */
    async reopen() { if (!lastUrl) return { ok: false, error: 'Havola hali tayyor emas. Bir necha soniya kuting.' }; await openExternal(lastUrl); return { ok: true }; },
  };
}

module.exports = { createDeps, loginUrl, LOGIN_HOSTS, MCP_NAME };

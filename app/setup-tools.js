'use strict';
/**
 * Setup'da kerak bo'ladigan Windows vositalarini aniqlash va Winget bilan o'rnatish.
 * Bu modul Electron main/process'dan mustaqil: sinonim yo'llar va Winget argumentlari testlanadi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFile } = require('child_process');

const TOOL_DEFS = {
  node: {
    name: 'Node.js LTS', winget: 'OpenJS.NodeJS.LTS',
    commands: [{ bin: 'node', args: ['--version'] }],
    paths: ['{programFiles}\\nodejs\\node.exe', '{local}\\Microsoft\\WinGet\\Links\\node.exe'],
  },
  git: {
    name: 'Git', winget: 'Git.Git',
    commands: [{ bin: 'git', args: ['--version'] }],
    paths: [
      '{programFiles}\\Git\\cmd\\git.exe', '{programFilesX86}\\Git\\cmd\\git.exe',
      '{local}\\Programs\\Git\\cmd\\git.exe', '{local}\\Microsoft\\WinGet\\Links\\git.exe',
    ],
  },
  python: {
    name: 'Python 3.12', winget: 'Python.Python.3.12',
    commands: [{ bin: 'python', args: ['--version'] }, { bin: 'py', args: ['-3.12', '--version'] }],
    paths: [
      '{local}\\Programs\\Python\\Python312\\python.exe', '{programFiles}\\Python312\\python.exe',
      '{local}\\Microsoft\\WinGet\\Links\\python3.12.exe', '{local}\\Microsoft\\WinGet\\Links\\python.exe',
    ],
  },
  ffmpeg: {
    name: 'FFmpeg', winget: 'Gyan.FFmpeg',
    commands: [{ bin: 'ffmpeg', args: ['-version'] }],
    paths: [
      'C:\\ffmpeg\\bin\\ffmpeg.exe', '{programFiles}\\ffmpeg\\bin\\ffmpeg.exe',
      '{local}\\Programs\\ffmpeg\\bin\\ffmpeg.exe', '{local}\\Microsoft\\WinGet\\Links\\ffmpeg.exe',
    ],
  },
};

function pathVars(env = process.env, home = os.homedir()) {
  return {
    home,
    local: env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
    appData: env.APPDATA || path.join(home, 'AppData', 'Roaming'),
    programFiles: env.ProgramFiles || 'C:\\Program Files',
    programFilesX86: env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    systemRoot: env.SystemRoot || 'C:\\Windows',
  };
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); }
  catch (e) { return e && (e.code === 'EACCES' || e.code === 'EPERM'); }
}

function candidatePaths(def, env = process.env, home = os.homedir()) {
  const vars = pathVars(env, home);
  return (def.paths || []).map((p) => p.replace(/\{([A-Za-z0-9]+)\}/g, (_, key) => vars[key] || ''));
}

function runCommand(command, args, env = process.env) {
  try {
    const r = spawnSync(command, args, { encoding: 'utf8', timeout: 8000, windowsHide: true, env });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    // Windows Store'ning «Python o install» yorlig'i haqiqiy Python emas.
    const storeAlias = /Microsoft Store|was not found|appears to be part of the Windows Store/i.test(out);
    return { ok: !r.error && r.status === 0 && !storeAlias, path: command, output: out, error: r.error ? r.error.message : '' };
  } catch (e) {
    return { ok: false, path: command, output: '', error: e.message };
  }
}

function which(bin, env = process.env, run = spawnSync) {
  const win = process.platform === 'win32';
  const r = run(win ? 'where' : 'which', win ? [bin] : ['-a', bin], {
    encoding: 'utf8', timeout: 4000, windowsHide: true, env, stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (r.error || r.status !== 0) return '';
  const lines = String(r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  // WindowsApps'dagi symlink/junction'larni Node fs.statSync ba'zan EACCES bilan rad etadi;
  // where/which itself successful bo'lgani uchun birinchi yo'l ishlatilsin.
  return lines[0] || '';
}

/** Vosita haqiqatan ham ishlaydi: yo'q bo'lsa false, Store alias'i ham false. */
function checkTool(def, env = process.env, home = os.homedir()) {
  const candidates = candidatePaths(def, env, home).filter(isFile);
  for (const candidate of candidates) {
    const r = runCommand(candidate, def.commands[0].args, env);
    if (r.ok) return { ok: true, path: candidate };
  }
  for (const command of def.commands || []) {
    const r = runCommand(command.bin, command.args, env);
    if (r.ok) return { ok: true, path: r.path || which(command.bin, env) };
  }
  return { ok: false, path: candidates[0] || '', error: 'dastur topilmadi' };
}

function toolStatus(defs = TOOL_DEFS, env = process.env, home = os.homedir()) {
  const out = { ok: true };
  for (const [id, def] of Object.entries(defs)) {
    const r = checkTool(def, env, home);
    out[id] = { ok: r.ok, name: def.name, path: r.path || '', ...(r.ok ? {} : { error: r.error }) };
  }
  return out;
}

/** Dasturni qotirmaydigan tekshiruv: natijada versiya va (py uchun) oldingi argumentlar ham bor. */
function runCommandAsync(command, args, env = process.env) {
  return new Promise((resolve) => {
    execFile(command, args, { encoding: 'utf8', timeout: 8000, windowsHide: true, env }, (err, so, se) => {
      const out = `${so || ''}${se || ''}`;
      const storeAlias = /Microsoft Store|was not found|appears to be part of the Windows Store/i.test(out);
      resolve({ ok: !err && !storeAlias, output: out, version: (out.match(/\d+\.\d+(?:\.\d+)?/) || [''])[0] });
    });
  });
}
async function checkToolAsync(def, env = process.env, home = os.homedir()) {
  for (const candidate of candidatePaths(def, env, home).filter(isFile)) {
    const r = await runCommandAsync(candidate, def.commands[0].args, env);
    if (r.ok) return { ok: true, path: candidate, prefix: [], version: r.version };
  }
  for (const command of def.commands || []) {
    const r = await runCommandAsync(command.bin, command.args, env);
    if (r.ok) return { ok: true, path: command.bin, prefix: command.args.filter((a) => !/^-?-version$/.test(a)), version: r.version };
  }
  return { ok: false, path: '', prefix: [], version: '', error: 'dastur topilmadi' };
}

const APPINSTALLER_WINGET_QUERY = "$ErrorActionPreference = 'Stop'; $packages = @(); " +
  "try { $packages += @(Get-AppxPackage -Name Microsoft.DesktopAppInstaller -ErrorAction Stop) } catch { } " +
  "try { $packages += @(Get-AppxPackage -Name Microsoft.DesktopAppInstaller -AllUsers -ErrorAction Stop) } catch { } " +
  "foreach ($package in $packages) { try { $candidate = Join-Path $package.InstallLocation 'winget.exe'; " +
  "if (Test-Path $candidate) { [Console]::Out.Write($candidate); break } } catch { } }; exit 0";

/** Find Winget in the App Installer install directory, including elevated and custom-PATH processes. */
function wingetPathFromAppInstaller(env = process.env, run = spawnSync) {
  if (process.platform !== 'win32') return '';
  const systemPowerShell = path.join(pathVars(env).systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = isFile(systemPowerShell) ? systemPowerShell : 'powershell.exe';
  const r = run(command, ['-NoProfile', '-NonInteractive', '-Command', APPINSTALLER_WINGET_QUERY], {
    encoding: 'utf8', timeout: 8000, windowsHide: true, env,
  });
  if (!r || r.error || r.status !== 0) return '';
  return String(r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).find((p) => isFile(p)) || '';
}

/** Resolve Winget from System32, the user alias, PATH, or App Installer. */
function wingetPath(env = process.env, run = spawnSync) {
  const vars = pathVars(env);
  const system = path.join(vars.systemRoot, 'System32', 'winget.exe');
  if (isFile(system)) return system;
  const alias = path.join(vars.local, 'Microsoft', 'WindowsApps', 'winget.exe'); // Windows 10/11 dagi odatiy joyi
  try { if (fs.lstatSync(alias)) return alias; } catch { /* yo'q */ }
  const found = which('winget', env, run);
  if (found) return found;
  return wingetPathFromAppInstaller(env, run);
}

function wingetInstallArgs(id, { location = '' } = {}) {
  const args = ['install', '--id', id, '-e', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity', '--silent'];
  if (location) args.push('--location', location);
  return args;
}

function expandWindowsVariables(value, env) {
  return String(value || '').replace(/%([^%]+)%/g, (all, key) => env[key] || all);
}

/** After Winget installation, merge the new system/user Path into the current process. */
function refreshWindowsPath(env = process.env) {
  if (process.platform !== 'win32') return false;
  const command = "[Console]::Out.Write([Environment]::GetEnvironmentVariable('Path','Machine') + \"`n\" + [Environment]::GetEnvironmentVariable('Path','User'))";
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8', timeout: 8000, windowsHide: true, env,
  });
  if (r.error || r.status !== 0) return false;
  const extra = String(r.stdout || '').split(/\r?\n/).map((s) => expandWindowsVariables(s.trim(), env)).filter(Boolean);
  const current = String(env.Path || env.PATH || '').split(';').filter(Boolean);
  const seen = new Set(); const merged = [];
  for (const p of [...current, ...extra]) {
    const key = p.toLowerCase(); if (seen.has(key)) continue; seen.add(key); merged.push(p);
  }
  env.Path = merged.join(';'); env.PATH = env.Path;
  return true;
}

async function waitForTool(def, { timeoutMs = 30000, intervalMs = 1000, env = process.env, home = os.homedir() } = {}) {
  const until = Date.now() + timeoutMs;
  let last = null;
  do {
    last = checkTool(def, env, home);
    if (last.ok) return last;
    if (Date.now() >= until) break;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  } while (Date.now() < until);
  return last || { ok: false, error: 'tekshiruv natijasiz' };
}

module.exports = {
  TOOL_DEFS, candidatePaths, checkTool, checkToolAsync, toolStatus, wingetPath, wingetPathFromAppInstaller, wingetInstallArgs,
  refreshWindowsPath, waitForTool, runCommand, which,
};

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

/**
 * Windows DPAPI (CurrentUser) adapter. Plaintext and ciphertext travel over
 * stdin/stdout as base64; neither is put in argv, a shell command or an error
 * message. The helper is deliberately synchronous because the registry API is
 * synchronous and is shared by Electron main and the bot process.
 */
function createDpapiStore({ platform = process.platform, spawnSyncFn = spawnSync, scriptPath = path.join(__dirname, 'dpapi-store.ps1'), timeoutMs = 30000 } = {}) {
  if (platform !== 'win32' || !fs.existsSync(scriptPath)) {
    return { available: false, reason: 'Windows DPAPI unavailable on this platform' };
  }

  function run(operation, value) {
    if (typeof value !== 'string') throw new Error('DPAPI input must be text');
    const result = spawnSyncFn('powershell.exe', [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', scriptPath, operation,
    ], {
      // protect expects base64-encoded plaintext; unprotect expects the
      // base64 ciphertext emitted by protect (not a second encoding layer).
      input: operation === 'protect' ? Buffer.from(value, 'utf8').toString('base64') : value,
      encoding: 'utf8',
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      shell: false,
    });
    if (result.error || result.status !== 0) {
      // Do not include stdout/stderr: DPAPI errors can contain input material.
      throw new Error(`DPAPI ${operation} failed${result.error ? `: ${result.error.message}` : ` (code ${result.status})`}`);
    }
    const output = String(result.stdout || '').trim();
    if (!output || !/^[A-Za-z0-9+/]+={0,2}$/.test(output)) throw new Error(`DPAPI ${operation} returned invalid data`);
    return output;
  }

  return {
    available: true,
    protect(text) { return run('protect', text); },
    unprotect(ciphertext) {
      const plainBase64 = run('unprotect', ciphertext);
      return Buffer.from(plainBase64, 'base64').toString('utf8');
    },
  };
}

module.exports = { createDpapiStore };

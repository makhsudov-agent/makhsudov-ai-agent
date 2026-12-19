const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSidecarGuard } = require('../lib/sidecar-guard');

test('sidecar guard explicit CALL_PYTHON va CALL_SESSION yo\'llarini hurmat qiladi', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidecar-env-'));
  const callDir = path.join(dir, 'call');
  const runtimeDir = path.join(dir, 'runtime');
  const explicitDir = path.join(dir, 'explicit');
  fs.mkdirSync(callDir, { recursive: true });
  fs.mkdirSync(explicitDir, { recursive: true });
  fs.writeFileSync(path.join(callDir, 'run-sidecar.ps1'), '');
  const python = path.join(explicitDir, 'python.exe');
  const session = path.join(explicitDir, 'agent');
  fs.writeFileSync(python, '');
  fs.writeFileSync(`${session}.session`, '');
  const oldPython = process.env.CALL_PYTHON;
  const oldSession = process.env.CALL_SESSION;
  let launchedEnv = null;
  try {
    process.env.CALL_PYTHON = python;
    process.env.CALL_SESSION = `${session}.session`;
    const guard = createSidecarGuard({
      callDir,
      dataDir: runtimeDir,
      envFile: path.join(dir, '.env'),
      logFile: path.join(dir, 'sidecar.log'),
      ping: async () => ({ ok: false, listening: false }),
      platform: 'win32',
      log: { info() {}, warn() {} },
      spawnFn: (command, args, options) => {
        launchedEnv = options.env;
        return { unref() {}, on() {} };
      },
    });
    assert.equal(guard.installed().ok, true);
    assert.equal(guard.launch({ minGapMs: 0 }), true);
    assert.equal(launchedEnv.CALL_PYTHON, python);
    assert.equal(launchedEnv.CALL_SESSION, session);
  } finally {
    if (oldPython === undefined) delete process.env.CALL_PYTHON; else process.env.CALL_PYTHON = oldPython;
    if (oldSession === undefined) delete process.env.CALL_SESSION; else process.env.CALL_SESSION = oldSession;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

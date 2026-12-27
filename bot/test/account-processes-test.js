'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { createAccountRegistry } = require('../lib/account-registry');
const { createAccountProcessManager } = require('../lib/account-processes');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makhsudov-account-process-'));
  const archiveRoot = path.join(dir, 'archive');
  const cfg = {
    DATA_DIR: dir, LOG_DIR: path.join(dir, 'logs'), ENV_FILE: path.join(dir, '.env'), CALL_PORT: '8790',
    CALL_SESSION: path.join(dir, 'call', 'primary'), CALL_SIDECAR_URL: 'http://127.0.0.1:8791', CALL_SECRET: 'primary-secret-0123456789',
    TG_API_ID: '12345', TG_API_HASH: 'api-hash-0123456789',
  };
  const registry = createAccountRegistry({ dataDir: dir, cfg });
  const row = registry.create({ name: 'Test account' });
  fs.writeFileSync(`${row.session}.session`, 'fake-session');
  const children = [];
  const spawnFn = (binary, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.killed = false; child.kill = () => { child.killed = true; };
    children.push({ binary, args, options, child });
    return child;
  };
  let healthCalls = 0;
  const fetchImpl = async (url) => {
    assert(url.endsWith('/health'));
    healthCalls += 1;
    if (healthCalls === 1) throw new Error('offline');
    return { ok: true, status: 200, json: async () => ({ ok: true, account: { id: row.id, name: 'Test' } }) };
  };
  const manager = createAccountProcessManager({
    registry, cfg, python: process.execPath, spawnFn, fetchImpl, archiveRoot,
    waitMs: 200, stepMs: 1, log: { info() {}, warn() {} },
  });
  try {
    const ready = await manager.ensure(row.id);
    assert.strictEqual(ready.ok, true);
    assert.strictEqual(children.length, 1, 'one additional sidecar process');
    assert.strictEqual(children[0].args[0], path.join(__dirname, '..', 'call', 'account_sidecar.py'));
    assert.strictEqual(children[0].options.env.CALL_SESSION, row.session);
    assert.strictEqual(children[0].options.env.TG_API_ID, '12345');
    assert.strictEqual(children[0].options.env.TG_API_HASH, 'api-hash-0123456789');
    assert.strictEqual(children[0].options.env.BRIDGE_SECRET, 'primary-secret-0123456789');
    assert.strictEqual(children[0].options.env.CALL_ACCOUNT_ID, row.id);
    assert.strictEqual(children[0].options.env.SIDECAR_PORT, String(Number(row.sidecarUrl.split(':').pop())));
    assert.strictEqual(children[0].options.env.GHOST_MODE, '0');
    assert(children[0].options.env.GHOST_ARCHIVE_DIR.startsWith(archiveRoot));
    assert.strictEqual(manager.children.has(row.id), true);
    assert.strictEqual(manager.stop(row.id), true);
    assert.strictEqual(children[0].child.killed, true);
    registry.update(row.id, { enabled: false });
    const disabled = await manager.ensure(row.id);
    assert.strictEqual(disabled.ok, false);
    assert.match(disabled.reason, /o'chirilgan/);
    console.log('account-processes-test: all assertions passed');
  } finally {
    manager.stopAll();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });

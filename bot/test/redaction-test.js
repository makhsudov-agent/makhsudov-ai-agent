'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRedactor } = require('../lib/redaction');
const { createAccountRegistry } = require('../lib/account-registry');
const { createAccountProcessManager } = require('../lib/account-processes');
const { EventEmitter } = require('events');

const redact = createRedactor(['api-hash-secret', 'call-secret-value', 'C:\\private\\account.session']);
const cleaned = redact('api_hash=api-hash-secret CALL_SECRET=call-secret-value session=C:\\private\\account.session __MAKHSUDOV_TELEGRAM_2FA_REQUIRED__ otp=123456');
assert(!cleaned.includes('api-hash-secret'));
assert(!cleaned.includes('call-secret-value'));
assert(!cleaned.includes('C:\\private\\account.session'));
assert(!cleaned.includes('123456'));
assert(!cleaned.includes('__MAKHSUDOV_TELEGRAM_2FA_REQUIRED__'));
assert(cleaned.includes('[REDACTED]'));

const streaming = createRedactor(['split-secret-value'], { streaming: true });
let streamed = streaming('api_hash=split-');
streamed += streaming('secret-value');
streamed += streaming.flush();
assert(!streamed.includes('split-secret-value'), 'split secret must not leak across chunks');
assert(streamed.includes('[REDACTED]'));
const assignment = createRedactor([], { streaming: true });
let assignmentOutput = assignment('password=abc');
assignmentOutput += assignment('def next');
assignmentOutput += assignment.flush();
assert(!assignmentOutput.includes('abcdef'), 'sensitive assignment must be buffered until complete');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makhsudov-redaction-'));
  const cfg = { DATA_DIR: dir, LOG_DIR: path.join(dir, 'logs'), ENV_FILE: path.join(dir, '.env'), CALL_PORT: '8790', CALL_SECRET: 'call-secret-value', TG_API_HASH: 'api-hash-secret' };
  const registry = createAccountRegistry({ dataDir: dir, cfg });
  const row = registry.create({ name: 'Test' });
  fs.writeFileSync(`${row.session}.session`, 'fake');
  const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => {};
  const manager = createAccountProcessManager({
    registry, cfg, python: process.execPath, archiveRoot: path.join(dir, 'archive'),
    spawnFn: () => child, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
    log: { info() {}, warn() {} },
  });
  try {
    manager.launch(row);
    child.stdout.emit('data', 'api_hash=api-hash-secret session=C:\\private\\account.session');
    child.stdout.emit('end');
    const log = fs.readFileSync(path.join(cfg.LOG_DIR, `account-${row.id}.log`), 'utf8');
    assert(!log.includes('api-hash-secret'));
    assert(!log.includes('C:\\private\\account.session'));
    console.log('redaction-test: all assertions passed');
  } finally { manager.stopAll(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch((error) => { console.error(error); process.exitCode = 1; });

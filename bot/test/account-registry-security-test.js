'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAccountRegistry } = require('../lib/account-registry');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makhsudov-registry-security-'));
const cfg = { CALL_SESSION: path.join(dir, 'primary'), CALL_SIDECAR_URL: 'http://127.0.0.1:8791', CALL_SECRET: 'primary-secret-test' };
// Test adapter only: production uses Windows DPAPI. It verifies the registry
// envelope contract without putting a real credential in a test fixture.
const store = {
  available: true,
  protect(value) { return Buffer.from(`protected:${value}`, 'utf8').toString('base64'); },
  unprotect(value) { return Buffer.from(value, 'base64').toString('utf8').replace(/^protected:/, ''); },
};
try {
  const registry = createAccountRegistry({ dataDir: dir, cfg, secureStore: store });
  const row = registry.create({ name: 'Secure account' });
  const raw = fs.readFileSync(registry.file, 'utf8');
  const envelope = JSON.parse(raw);
  assert.strictEqual(envelope.encrypted, true);
  assert(!raw.includes(row.secret), 'sidecar secret must not be plaintext in registry');
  assert(!raw.includes(row.session), 'session path must not be plaintext in registry');
  const second = createAccountRegistry({ dataDir: dir, cfg, secureStore: store });
  assert.strictEqual(second.get(row.id).secret, row.secret);
  assert.strictEqual(second.get(row.id).session, row.session);

  const locked = createAccountRegistry({ dataDir: dir, cfg, secureStore: { available: false } });
  assert.throws(() => locked.list(), /DPAPI|secure store/, 'encrypted registry must fail closed');

  const legacyFile = path.join(dir, 'legacy.json');
  fs.writeFileSync(legacyFile, JSON.stringify({ version: 1, accounts: [row] }));
  const legacy = createAccountRegistry({ dataDir: dir, cfg, filePath: legacyFile, secureStore: store });
  assert.strictEqual(legacy.get(row.id).id, row.id, 'legacy plaintext remains readable');
  legacy.update(row.id, { name: 'Migrated' });
  assert.strictEqual(JSON.parse(fs.readFileSync(legacyFile, 'utf8')).encrypted, true, 'next write migrates to encrypted envelope');

  const failing = createAccountRegistry({ dataDir: dir, cfg, filePath: path.join(dir, 'failing.json'), secureStore: { available: true, protect() { throw new Error('no DPAPI'); }, unprotect() { throw new Error('no DPAPI'); } } });
  assert.throws(() => failing.create({ name: 'Must not fallback' }), /plaintext fallback/, 'crypto failure must not silently write plaintext');
  console.log('account-registry-security-test: all assertions passed');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAccountRegistry, localUrl, sessionBase } = require('../lib/account-registry');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makhsudov-accounts-'));
const cfg = {
  CALL_SESSION: path.join(dir, 'call', 'primary'),
  CALL_SIDECAR_URL: 'http://127.0.0.1:8791',
  CALL_SECRET: 'primary-secret-0123456789',
  TG_API_ID: '12345', TG_API_HASH: 'api-hash-0123456789', OWNER_ID: '111', ACCOUNT_NAME: 'Asosiy',
};
try {
  const registry = createAccountRegistry({ dataDir: dir, cfg, now: () => 1700000000000 });
  assert.deepStrictEqual(registry.list().map((x) => x.id), ['primary']);
  assert.strictEqual(registry.resolve({}).id, 'primary');
  assert.strictEqual(registry.resolve({ accountId: '' }).id, 'primary');
  assert.throws(() => registry.resolve({ accountId: '../bad' }), (e) => e.code === 'invalid_account');
  assert.throws(() => registry.resolve({ accountId: 'missing' }), (e) => e.code === 'unknown_account');
  assert.throws(() => registry.resolve({ accountId: { id: 'primary' } }), (e) => e.code === 'invalid_account');

  const row = registry.create({ name: '  Ikkinchi   hisob  ' });
  assert.match(row.id, /^acc-/);
  assert.strictEqual(row.name, 'Ikkinchi hisob');
  assert(path.isAbsolute(row.session));
  assert(row.session.startsWith(path.join(dir, 'accounts')));
  assert.strictEqual(row.secret.length >= 16, true);
  const publicRow = registry.publicAccount(row, false);
  assert.strictEqual(publicRow.secret, undefined);
  assert.strictEqual(publicRow.session, undefined);
  assert.strictEqual(publicRow.sidecarUrl, undefined);
  assert.strictEqual(publicRow.hasSession, false);

  // Ikkinchi registry instances ham faylni ko'rishi kerak (Electron + bot).
  const second = createAccountRegistry({ dataDir: dir, cfg });
  assert.strictEqual(second.get(row.id).id, row.id);
  assert.strictEqual(second.list().length, 2);
  fs.writeFileSync(`${row.session}.session`, 'test-only');
  assert.strictEqual(second.hasSession(row), true);
  assert.strictEqual(second.list().find((x) => x.id === row.id).hasSession, true);

  second.update(row.id, { name: 'YanGI nom', enabled: false, ghostEnabled: true });
  assert.strictEqual(second.get(row.id).name, 'YanGI nom');
  assert.strictEqual(second.get(row.id).enabled, false);
  assert.strictEqual(second.get(row.id).ghostEnabled, true);
  assert.throws(() => second.update('primary', { name: 'x' }));
  assert.throws(() => second.remove('primary'));
  const removed = second.remove(row.id);
  assert.strictEqual(removed.id, row.id);
  assert.strictEqual(second.list().length, 1);
  assert.strictEqual(fs.existsSync(`${row.session}.session`), true, 'remove must not delete user session');

  assert.strictEqual(localUrl('https://127.0.0.1:8801'), '');
  assert.strictEqual(localUrl('http://example.com:8801'), '');
  assert.strictEqual(localUrl('http://127.0.0.1:8801/path'), '');
  assert.strictEqual(localUrl('http://user:pass@127.0.0.1:8801'), '');
  assert.strictEqual(localUrl('http://127.0.0.1:8801'), 'http://127.0.0.1:8801');
  assert.strictEqual(sessionBase('/tmp/a.session'), '/tmp/a');
  console.log('account-registry-test: all assertions passed');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

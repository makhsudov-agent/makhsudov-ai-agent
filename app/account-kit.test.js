'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

async function run() {
  const requests = []; const values = new Map();
  const window = {
    AccountChat: { accountId: () => 'acc-two' },
    AccountManager: { selectedId: () => 'acc-two' },
  };
  const context = {
    window, console, localStorage: { getItem: (k) => values.get(k) || null, setItem: (k, v) => values.set(k, v) },
    escapeHtml: (v) => String(v ?? ''),
    apiCall: async (endpoint, method, body) => { requests.push({ endpoint, body }); return { ok: true }; },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-kit.js'), 'utf8'), context);
  const kit = window.AccountKit;
  await kit.tool('search', '', { query: 'salom' });
  await kit.calls('history');
  assert.strictEqual(requests[0].body.accountId, 'acc-two');
  assert.strictEqual(requests[1].body.accountId, 'acc-two');
  kit.store.set('templates', ['salom']);
  assert(values.has('account.acc-two.templates'));
  assert(!values.has('account.templates'));
  window.AccountChat.accountId = () => 'primary';
  values.set('account.templates', JSON.stringify(['asosiysi']));
  assert.strictEqual(kit.store.get('templates', []).length, 1);
  assert.strictEqual(kit.store.get('templates', [])[0], 'asosiysi');
  console.log('account-kit.test.js: all assertions passed');
}
run().catch((e) => { console.error(e); process.exitCode = 1; });

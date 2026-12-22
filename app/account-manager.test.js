'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

async function run() {
  const listeners = new Map();
  const select = {
    innerHTML: '', value: '', title: '',
  };
  const document = {
    getElementById(id) { return id === 'accountSwitcher' ? select : null; },
    addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) || []), fn]); },
  };
  const storage = new Map();
  const requests = [];
  const switched = [];
  const window = {
    localStorage: { getItem: (k) => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    desktopAPI: { onSetupOperation() {} },
    AccountChat: { switchAccount: async (id) => switched.push(id) },
  };
  const context = {
    window, document, console, escapeHtml: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    showToast() {}, setTimeout, clearTimeout,
    apiCall: async (endpoint, method, body) => {
      requests.push({ endpoint, method, body });
      return { ok: true, accounts: [
        { id: 'primary', name: 'Asosiy', primary: true, hasSession: true, enabled: true },
        { id: 'acc-one', name: 'Ish', primary: false, hasSession: false, enabled: true },
      ] };
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-manager.js'), 'utf8'), context);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(requests[0].endpoint, '/api/accounts');
  assert.strictEqual(requests[0].body.action, 'list');
  assert(select.innerHTML.includes('Ish'));
  assert.strictEqual(window.AccountManager.selectedId(), 'primary');

  window.AccountManager.setSelected('acc-one');
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(window.AccountManager.selectedId(), 'acc-one');
  assert.strictEqual(storage.get('telegram.accountId'), 'acc-one');
  assert.deepStrictEqual(switched, ['acc-one']);
  assert.strictEqual(select.value, 'acc-one');

  window.AccountManager.setSelected('../not-valid');
  assert.strictEqual(window.AccountManager.selectedId(), 'acc-one', 'unknown account id is rejected by loaded registry list');
  console.log('account-manager.test.js: all assertions passed');
}
run().catch((e) => { console.error(e); process.exitCode = 1; });

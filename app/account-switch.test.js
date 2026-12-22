'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function element() {
  return {
    textContent: '', innerHTML: '', value: '', hidden: false, style: {}, dataset: {}, attributes: {}, listeners: {},
    scrollHeight: 0, clientHeight: 0, scrollTop: 0, parentElement: null,
    classList: { toggle() {}, add() {}, remove() {} },
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    setAttribute(key, value) { this.attributes[key] = String(value); },
    appendChild() {}, remove() {}, focus() {}, select() {}, scrollIntoView() {}, scrollTo() {},
  };
}

async function run() {
  const elements = new Map();
  const document = {
    hidden: false, activeElement: null,
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const requests = []; const statuses = [];
  const window = {
    AccountManager: { selectedId: () => 'primary', accounts: () => [{ id: 'primary', name: 'Asosiy' }, { id: 'acc-two', name: 'Ikkinchi' }] },
    desktopAPI: { accountStatus: async (id) => { statuses.push(id); return { ok: true, hasSession: true, sidecar: true, account: { name: id === 'primary' ? 'Asosiy' : 'Ikkinchi' }, profile: { name: id === 'primary' ? 'Asosiy' : 'Ikkinchi' } }; } },
  };
  const context = {
    window, document, console, escapeHtml: (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    showToast() {}, setTimeout, clearTimeout,
    setInterval: () => 1, clearInterval() {}, requestAnimationFrame: (fn) => fn(),
    URL, Blob, FileReader: function () {}, MediaRecorder: function () {},
    apiCall: async (endpoint, method, body) => {
      requests.push({ endpoint, body });
      if (body?.action === 'dialogs') return { ok: true, dialogs: [{ id: 123, name: body.accountId === 'primary' ? 'Birinchi chat' : 'Ikkinchi chat', date: 1 }] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'ping') return { ok: true, hasSession: true, sidecar: true, account: { name: body.accountId === 'primary' ? 'Asosiy' : 'Ikkinchi' }, profile: { name: body.accountId === 'primary' ? 'Asosiy' : 'Ikkinchi' } };
      return { ok: true };
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-chat.js'), 'utf8'), context);
  const chat = window.AccountChat;
  await chat.activate();
  assert(requests.some((r) => r.body?.accountId === 'primary'), 'primary requests carry accountId');
  await chat.switchAccount('acc-two');
  assert(requests.some((r) => r.endpoint === '/api/accounts' && r.body?.action === 'ping' && r.body?.accountId === 'acc-two'), 'additional status uses account-scoped ping');
  assert(requests.some((r) => r.body?.accountId === 'acc-two' && r.body?.action === 'dialogs'));
  assert(requests.some((r) => r.body?.accountId === 'acc-two' && r.body?.action === 'read'));
  assert.strictEqual(chat.accountId(), 'acc-two');
  chat.deactivate();
  console.log('account-switch.test.js: all assertions passed');
}
run().catch((e) => { console.error(e); process.exitCode = 1; });

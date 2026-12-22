const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function element() {
  return {
    textContent: '', innerHTML: '', value: '', hidden: false, style: {}, dataset: {}, attributes: {}, listeners: {},
    scrollHeight: 0, clientHeight: 0, scrollTop: 0,
    classList: { toggle() {}, add() {}, remove() {} },
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    setAttribute(key, value) { this.attributes[key] = String(value); },
    focus() {}, select() {}, scrollIntoView() {},
  };
}

async function main() {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    addEventListener() {},
  };
  const dialog = { id: -1001234567890, name: 'Channel', username: 'channel', is_channel: true, is_group: false, unread: 0, date: 1 };
  const context = {
    window: { desktopAPI: { accountStatus: async () => ({ ok: true, hasSession: true, sidecar: true }) } },
    document, console, URL, Blob, FileReader: function () {}, MediaRecorder: function () {},
    escapeHtml: (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    showToast() {}, setTimeout, clearTimeout,
    setInterval: () => 1, clearInterval() {},
    apiCall: async (endpoint, method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [{ msg_id: 42, out: true, from_name: 'Men', date: 1700000000, text: 'hello', has_media: false }] };
      return { ok: true };
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-chat.js'), 'utf8'), context);
  const chat = context.window.AccountChat;
  await chat.loadDialogs();
  await chat.openDialog(dialog.id, dialog.name);
  assert.strictEqual(chat.messageLink({ msg_id: 42 }), 'https://t.me/channel/42');
  assert.deepStrictEqual(Array.from(chat.selectedIds()), []);

  chat.toggleSelection('42');
  assert.deepStrictEqual(Array.from(chat.selectedIds()), ['42']);
  assert.strictEqual(elements.get('accountSelectionCount').textContent, '1');
  assert.strictEqual(elements.get('accountSelectionBar').hidden, false);
  assert(elements.get('accountMessages').innerHTML.includes('data-select-message="42"'));
  chat.clearSelection();
  assert.deepStrictEqual(Array.from(chat.selectedIds()), []);
  assert.strictEqual(elements.get('accountSelectionBar').hidden, true);

  dialog.username = '';
  await chat.openDialog(dialog.id, dialog.name);
  assert.strictEqual(chat.messageLink({ msg_id: 42 }), 'https://t.me/c/1234567890/42');
  console.log('account-expansion.test.js: OK');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

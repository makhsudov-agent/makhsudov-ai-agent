const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

async function main() {
  const fields = new Map();
  const patches = [];
  const settings = { auto_reply: 'confirm', max_replies_minute: 5, reply_cooldown_ms: 30000, auto_reply_rules: [], auto_reply_blocked: [] };
  const box = {
    open: true, body: { innerHTML: '' }, handlers: {},
    on(type, selector, fn) { this.handlers[selector] = fn; return this; },
    $(selector) { return fields.get(selector) || null; },
  };
  let confirmations = 0;
  const K = {
    esc: (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    ico: () => '', loading: (text) => text, empty: () => '',
    sheet: () => box,
    confirm: async () => { confirmations += 1; return true; },
  };
  const document = {
    readyState: 'complete',
    getElementById: () => ({ addEventListener() {} }),
    addEventListener() {},
  };
  const window = {
    AccountKit: K,
    desktopAPI: {
      readGhost: async () => ({ ok: true, settings }),
      saveGhost: async (patch) => { patches.push(patch); Object.assign(settings, patch); return { ok: true, settings }; },
    },
  };
  const context = { window, document, console, showToast() {}, setTimeout, clearTimeout };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-automation.js'), 'utf8'), context);
  await window.AccountAutomation.open();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert(box.body.innerHTML.includes('Avtomatik javob'));

  await box.handlers['[data-auto-mode]']({ dataset: { autoMode: 'off' } });
  assert.strictEqual(patches.at(-1).auto_reply, 'off');
  await box.handlers['[data-auto-mode]']({ dataset: { autoMode: 'auto' } });
  assert.strictEqual(confirmations, 1, 'auto mode requires confirmation');
  assert.strictEqual(patches.at(-1).auto_reply, 'auto');

  fields.set('[data-rule-peer]', { value: '22222' });
  fields.set('[data-rule-keywords]', { value: 'salom, help' });
  fields.set('[data-rule-text]', { value: 'Salom' });
  fields.set('[data-rule-mode]', { value: 'auto' });
  fields.set('[data-rule-enabled]', { checked: true });
  await box.handlers['[data-rule-save]']();
  assert.strictEqual(patches.at(-1).auto_reply_rules[0].peer, '22222');
  assert.deepStrictEqual(Array.from(patches.at(-1).auto_reply_rules[0].keywords), ['salom', 'help']);

  fields.set('[data-block-input]', { value: '33333' });
  await box.handlers['[data-block-add]']();
  assert(patches.at(-1).auto_reply_blocked.includes('33333'));
  console.log('account-automation.test.js: OK');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

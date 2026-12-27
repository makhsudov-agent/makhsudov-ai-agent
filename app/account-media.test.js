'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const K = {
  esc: (value) => String(value ?? ''), ico: () => '', clock: (value) => String(value || 0), size: (value) => String(value || 0),
  store: { get: (_key, fallback) => fallback, set: () => true }, request: async () => ({ ok: false }),
};
const window = {
  AccountKit: K,
  AccountChat: { accountId: () => 'acc', bridge: { S: { messages: [], currentPeer: 'peer' }, isProtected: () => false } },
};
const document = { readyState: 'complete', getElementById: () => null, addEventListener() {}, createElement: () => ({}) };
const context = { window, document, console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, CSS: { escape: String }, navigator: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-media.js'), 'utf8'), context);

(async () => {
  assert.doesNotThrow(() => window.AccountMedia.rendered({ querySelectorAll: () => [] }));
  const source = window.AccountMedia.source('peer', '7', 'acc');
  let calls = 0;
  source.ask = async () => {
    calls += 1;
    if (calls === 1) throw new Error('offline');
    return { ok: true, key: '0123456789abcdef0123456789abcdef', size: 4, have: 4, done: true, mime: 'audio/ogg', name: 'voice.ogg' };
  };
  await assert.rejects(source.ready('first'), /offline/);
  assert.strictEqual(source.busy, false, 'busy flag must reset after network exception');
  const ready = await source.ready('second');
  assert.strictEqual(calls, 2);
  assert.strictEqual(ready.done, true);
  assert.strictEqual(ready.url, 'tgmedia://m/0123456789abcdef0123456789abcdef');
  console.log('account-media: all assertions passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });

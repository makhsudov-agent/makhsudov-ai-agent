'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createTelegramAutomation } = require('../lib/telegram-automation');

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'account-automation-'));
  const sent = []; const confirmations = []; const reads = [];
  const make = (id, settings) => createTelegramAutomation({
    cfg: { DATA_DIR: path.join(root, id), OWNER_ID: 111, RELAY_DIR: path.join(root, 'relay') },
    accountId: id, allowGlobalAuto: false,
    call: {
      sendAs: async (payload) => { sent.push(payload); return { id: sent.length }; },
      readChat: async (payload) => { reads.push(payload); return []; },
    },
    llm: { available: () => [], chat: async () => { throw new Error('AI not needed'); } },
    getSettings: () => settings, getKnownContacts: () => [],
    onConfirm: async (payload) => confirmations.push(payload),
  });
  const a = make('acc-a', {
    auto_reply: 'auto', max_replies_minute: 5, reply_cooldown_ms: 0,
    auto_reply_rules: [{ id: 'a-rule', peer: '22222', keywords: ['salom'], text: 'A javobi', mode: 'auto', enabled: true }],
    auto_reply_blocked: [],
  });
  const b = make('acc-b', { auto_reply: 'auto', max_replies_minute: 5, reply_cooldown_ms: 0,
    auto_reply_rules: [{ id: 'b-rule', peer: '22222', keywords: ['salom'], text: 'B tasdig’i', mode: 'confirm', enabled: true }], auto_reply_blocked: [] });
  const message = (id) => ({ event: 'message', fromId: 22222, chatId: 22222, msgId: id, private: true, who: 'Ali', text: 'salom' });
  try {
    await a.handle(message(1));
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0].accountId, 'acc-a');
    assert.strictEqual(sent[0].text, 'A javobi');

    await b.handle(message(2));
    assert.strictEqual(sent.length, 1, 'additional account with no explicit auto rule never auto-sends');
    assert.strictEqual(confirmations.length, 1);
    assert.strictEqual(confirmations[0].accountId, 'acc-b');
    assert.strictEqual(confirmations[0].text, 'B tasdig’i', 'confirmation is generated independently');
    console.log('account-automation-test: all assertions passed');
  } finally {
    a.stop(); b.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });

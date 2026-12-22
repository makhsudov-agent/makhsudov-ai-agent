const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createTelegramAutomation } = require('../lib/telegram-automation');

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'telegram-rules-'));
  const settings = {
    auto_reply: 'auto', auto_call: false, call_mode: 'known', ai_context: false, voice_reply: false,
    max_replies_minute: 100, reply_cooldown_ms: 1000,
    auto_reply_rules: [
      { id: 'fixed', peer: '22222', keywords: ['salom'], text: 'Fixed salom', mode: 'auto', enabled: true },
      { id: 'global-help', peer: '', keywords: ['help'], text: 'Global help', mode: 'auto', enabled: true },
    ],
    auto_reply_blocked: ['33333'],
  };
  const sent = [];
  const confirmations = [];
  let now = 1000000;
  const automation = createTelegramAutomation({
    cfg: { DATA_DIR: dir, OWNER_ID: 111 },
    call: { sendAs: async (payload) => { sent.push(payload); return { id: 100 + sent.length }; } },
    llm: { available: () => [], chat: async () => { throw new Error('AI should not be called for fixed text'); } },
    getSettings: () => settings,
    getKnownContacts: () => [],
    onConfirm: async (payload) => confirmations.push(payload),
    now: () => now,
  });
  const message = (id, peer, text) => ({ event: 'message', fromId: peer, chatId: peer, msgId: id, private: true, who: String(peer), text });
  try {
    assert.strictEqual(automation.matchingRule(22222, 'Salom', automation.settings()).id, 'fixed');
    assert.strictEqual(automation.isBlocked(33333, automation.settings()), true);
    await automation.handle(message(1, 22222, 'Salom'));
    assert.strictEqual(sent.length, 1, 'fixed auto rule sends once');
    assert.strictEqual(sent[0].text, 'Fixed salom');

    now += 2000;
    settings.auto_reply = 'confirm';
    await automation.handle(message(2, 22222, 'Salom'));
    assert.strictEqual(sent.length, 1, 'global confirm never sends automatically');
    assert.strictEqual(confirmations.length, 1, 'global confirm asks for approval');
    assert.strictEqual(confirmations[0].text, 'Fixed salom');

    settings.auto_reply = 'auto';
    settings.auto_reply_rules = [{ id: 'off', peer: '22222', keywords: [], text: '', mode: 'off', enabled: true }];
    now += 2000;
    await automation.handle(message(3, 22222, 'Salom'));
    assert.strictEqual(sent.length, 1, 'rule off suppresses reply');
    assert.strictEqual(confirmations.length, 1);

    settings.auto_reply_rules = [{ id: 'confirm', peer: '22222', keywords: [], text: 'Confirm me', mode: 'confirm', enabled: true }];
    now += 2000;
    await automation.handle(message(4, 22222, 'Salom'));
    assert.strictEqual(sent.length, 1, 'rule confirm remains confirmation-only');
    assert.strictEqual(confirmations.length, 2);
    assert.strictEqual(confirmations.at(-1).text, 'Confirm me');

    settings.auto_reply_blocked = ['22222'];
    now += 2000;
    await automation.handle(message(5, 22222, 'Salom'));
    assert.strictEqual(sent.length, 1, 'blocklist suppresses reply');
    assert.strictEqual(confirmations.length, 2);

    settings.auto_reply_blocked = ['33333'];
    settings.auto_reply_rules = [{ id: 'global-help', peer: '', keywords: ['help'], text: 'Global help', mode: 'auto', enabled: true }];
    now += 2000;
    await automation.handle(message(6, 44444, 'help needed'));
    assert.strictEqual(sent.length, 2, 'global keyword rule works for another peer');
    assert.strictEqual(sent.at(-1).text, 'Global help');
    console.log('telegram-automation-rules-test: OK');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

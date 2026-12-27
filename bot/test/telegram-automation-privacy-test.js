'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createTelegramAutomation } = require('../lib/telegram-automation');

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'telegram-ai-privacy-'));
  let now = 1000000;
  let llmCalls = 0;
  let readCalls = 0;
  const confirmations = [];
  const notices = [];
  const sent = [];
  const settings = { auto_reply: 'confirm', auto_call: false, call_mode: 'known', ai_context: false, voice_reply: false, max_replies_minute: 20, reply_cooldown_ms: 0 };
  const call = {
    sendAs: async (p) => { sent.push(p); return { id: 1 }; },
    readChat: async () => { readCalls++; return []; },
  };
  const llm = {
    available: () => ['fake'],
    chat: async () => { llmCalls++; return { text: 'AI qoralama' }; },
  };
  const automation = createTelegramAutomation({
    cfg: { DATA_DIR: dir, OWNER_ID: 111 }, call, llm,
    getSettings: () => settings, getKnownContacts: () => [],
    onConfirm: async (p) => confirmations.push(p), onNotice: async (t) => notices.push(t),
    now: () => now,
  });
  const msg = { event: 'message', fromId: 222, chatId: 222, msgId: 1, private: true, who: 'Ali', text: 'Salom' };
  try {
    await automation.handle(msg);
    assert.strictEqual(confirmations.length, 1);
    assert.strictEqual(confirmations[0].aiRequired, true);
    assert.strictEqual(llmCalls, 0, 'confirm rejimida LLM chaqiqilmasin');
    assert.strictEqual(readCalls, 0, "confirm rejimida context o'qilmasin");
    assert.strictEqual(sent.length, 0);
    await assert.rejects(() => automation.generateReply(msg, settings), /explicit/, 'default generate fail-closed');
    assert.strictEqual(llmCalls, 0);
    const draft = await confirmations[0].generate();
    assert.strictEqual(draft, 'AI qoralama');
    assert.strictEqual(llmCalls, 1, 'explicit generate callback LLM chaqirsin');

    now += 31000;
    await automation.handle({ ...msg, msgId: 2, protected: true });
    assert.strictEqual(llmCalls, 1, 'protected message LLM ga kirmasin');
    assert.strictEqual(confirmations.length, 1, 'protected message AI card ochilmasin');
    now += 31000;
    await automation.handle({ ...msg, msgId: 3, text: 'TELEGRAM_BOT_TOKEN=supersecret-value' });
    assert.strictEqual(llmCalls, 1, 'secret canary LLM ga kirmasin');
    assert.strictEqual(confirmations.length, 1, 'secret message AI card ochilmasin');
    assert(notices.length >= 2, 'protected/secret notice berilsin');

    const autoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'telegram-ai-auto-privacy-'));
    const autoSettings = { ...settings, auto_reply: 'auto', ai_context: true };
    let autoLlm = 0;
    let autoRead = 0;
    let autoSent = 0;
    const autoConfirmations = [];
    const auto = createTelegramAutomation({
      cfg: { DATA_DIR: autoDir, OWNER_ID: 111 },
      call: { sendAs: async () => { autoSent++; return { id: 1 }; }, readChat: async () => { autoRead++; return [{ text: 'protected context', protected: true }]; } },
      llm: { available: () => ['fake'], chat: async () => { autoLlm++; return { text: 'bad' }; } },
      getSettings: () => autoSettings, getKnownContacts: () => [], now: () => now,
      onConfirm: async (payload) => autoConfirmations.push(payload),
    });
    await auto.handle({ ...msg, msgId: 10, protected: true });
    assert.strictEqual(autoLlm, 0, 'auto protected message fail-closed');
    assert.strictEqual(autoConfirmations.length, 0, 'protected message must not open AI draft');
    now += 31000;
    await auto.handle({ ...msg, msgId: 11 });
    assert.strictEqual(autoRead, 0, 'auto AI must not read context before explicit draft consent');
    assert.strictEqual(autoLlm, 0, 'auto AI must not call LLM before explicit draft consent');
    assert.strictEqual(autoSent, 0, 'AI-generated auto reply must never auto-send');
    assert.strictEqual(autoConfirmations.length, 1, 'auto AI reply opens a separate draft approval');
    assert.strictEqual(autoConfirmations[0].aiRequired, true);
    assert.strictEqual(typeof autoConfirmations[0].generate, 'function');
    fs.rmSync(autoDir, { recursive: true, force: true });
    console.log('telegram-automation-privacy-test: OK');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });

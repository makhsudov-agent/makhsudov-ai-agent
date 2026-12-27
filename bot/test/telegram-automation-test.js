const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createTelegramAutomation } = require('../lib/telegram-automation');
const { fromIntent } = require('../lib/account-agent');

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'telegram-automation-'));
  const settings = { auto_reply: 'confirm', auto_call: false, call_mode: 'known', ai_context: false, voice_reply: false };
  const autoRule = { id: 'auto-fixed', peer: '', keywords: ['salom'], text: 'Avtomatik javobi', mode: 'auto', enabled: true };
  const sent = [];
  const confirmations = [];
  const reports = [];
  const notices = [];
  let now = 1000000;
  let readChatCalls = 0;
  let llmUser = '';
  const call = {
    sendAs: async (p) => { sent.push(p); return { id: sent.length + 100 }; },
    readChat: async () => { readChatCalls++; return [{ out: false, text: 'oldingi savol' }, { out: true, text: 'oldingi javob' }]; },
  };
  const llm = {
    available: () => ['fake'],
    chat: async ({ history }) => { llmUser = history[0].text; return { text: 'Salom, yordam bera olaman.' }; },
  };
  const tts = {
    status: () => ({ ok: true }),
    synthesize: async () => {
      const tmp = path.join(dir, 'tmp');
      fs.mkdirSync(tmp, { recursive: true });
      const file = path.join(tmp, 'tts-test.ogg');
      fs.writeFileSync(file, 'fake-voice');
      return { path: file, format: 'ogg' };
    },
  };
  const automation = createTelegramAutomation({
    cfg: { DATA_DIR: dir, OWNER_ID: 111 }, call, llm, tts,
    getSettings: () => settings,
    getKnownContacts: () => [{ id: 222, name: 'Ali', is_user: true }, { id: 333, name: 'Guruh', is_group: true }],
    onReport: async (m) => reports.push(m), onConfirm: async (p) => confirmations.push(p),
    onNotice: async (t) => notices.push(t), onSent: async () => {}, now: () => now,
  });

  assert.strictEqual(automation.settings().autoReply, 'confirm');
  assert.strictEqual(automation.allowedCaller(111), true, 'owner har doim ruxsatli');
  assert.strictEqual(automation.allowedCaller(222), false, 'auto_call o\'chiriganda boshqa kontakt taqiqanadi');
  settings.auto_call = true;
  assert.strictEqual(automation.allowedCaller(222), true, 'known kontakt ruxsatli');
  assert.strictEqual(automation.allowedCaller(444), false, 'known mode da begona taqiqanadi');
  settings.call_mode = 'all';
  assert.strictEqual(automation.allowedCaller(444), true, 'all mode da barcha user ruxsatli');
  settings.call_mode = 'known';

  const msg = { event: 'message', fromId: 222, chatId: 222, msgId: 1, private: true, who: 'Ali', text: 'Salom' };
  await automation.handle(msg);
  assert.strictEqual(reports.length, 1);
  assert.strictEqual(confirmations.length, 1, 'confirm rejimida tasdiq kartasi');
  assert.strictEqual(sent.length, 0);

  settings.auto_reply = 'auto';
  settings.auto_reply_rules = [autoRule];
  now += 31000;
  const autoMsg = { ...msg, msgId: 10 };
  await automation.handle(autoMsg);
  await automation.handle(autoMsg); // dedup: bir xil msg_id ikkinchi javob bermaydi
  assert.strictEqual(sent.length, 1, 'dedup avtomatik javobni bir martalaydi');
  now += 1000; // cooldown 30 soniya: boshqa xabar ham chekkilanadi
  await automation.handle({ ...msg, msgId: 2 });
  assert.strictEqual(sent.length, 1, 'cooldown rate-limit ishlaydi');
  now += 31000;
  await automation.handle({ ...msg, msgId: 3, private: false });
  assert.strictEqual(sent.length, 1, 'guruh default o\'chiq');

  settings.ai_context = true;
  settings.auto_reply_rules = [];
  now += 31000;
  await automation.handle({ ...msg, msgId: 4 });
  const aiDraft = confirmations.at(-1);
  assert.strictEqual(aiDraft.aiRequired, true, 'AI reply remains a separate draft approval');
  await aiDraft.generate();
  assert.strictEqual(readChatCalls > 0, true, 'AI konteksti explicit generate callback’da opts-in');
  assert.ok(llmUser.includes('oldingi savol'), 'chat konteksti AI ga boradi');

  settings.auto_reply_rules = [autoRule];
  settings.voice_reply = true;
  now += 31000;
  await automation.handle({ ...msg, msgId: 5 });
  const voice = sent[sent.length - 1];
  assert.strictEqual(voice.kind, 'voice');
  assert.ok(voice.file.includes(`${path.sep}relay${path.sep}`), 'ovoz relay papkasida');
  assert.strictEqual(fs.existsSync(voice.file), false, 'vaqtinchalik voz fayli tozalanadi');

  assert.strictEqual(fromIntent({ kind: 'call', target: 'Ali' }).action, 'call');
  assert.strictEqual(fromIntent({ kind: 'call' }).action, 'call_me');
  assert.strictEqual(notices.length, 0);

  // Disconnected HTTP metadata outbox retry'ga yetib borishi va audio fayli saqlanishi kerak.
  const voiceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'telegram-voice-retry-'));
  const voiceSettings = { ...settings, auto_reply: 'auto', voice_reply: true, auto_reply_rules: [autoRule] };
  let failVoice = true;
  const voicePayloads = [];
  const recoveredVoice = [];
  const voiceCall = {
    sendAs: async (payload) => {
      voicePayloads.push(payload);
      if (failVoice) throw Object.assign(new Error('Cannot send requests while disconnected'), { status: 503, kind: 'offline' });
      return { id: 555 };
    },
  };
  const voiceTts = {
    status: () => ({ ok: true }),
    synthesize: async () => {
      const file = path.join(voiceDir, 'voice.ogg');
      fs.writeFileSync(file, 'fake-voice-retry');
      return { path: file, format: 'ogg' };
    },
  };
  const voiceAutomation = createTelegramAutomation({
    cfg: { DATA_DIR: voiceDir, OWNER_ID: 111 }, call: voiceCall, llm, tts: voiceTts,
    getSettings: () => voiceSettings, getKnownContacts: () => [], sleepFn: async () => {},
    onSent: async (event) => recoveredVoice.push(event),
  });
  await voiceAutomation.handle({ ...msg, msgId: 77 });
  const voiceState = JSON.parse(fs.readFileSync(path.join(voiceDir, 'telegram-automation-state.json'), 'utf8'));
  assert.strictEqual(voiceState.outbox.length, 1, "disconnected voice outbox'da saqlanadi");
  const savedVoice = voiceState.outbox[0].file;
  assert(savedVoice && fs.existsSync(savedVoice), "retry uchun audio fayli o'chirilmaydi");
  failVoice = false;
  await voiceAutomation.flushOutbox();
  assert.strictEqual(voicePayloads.at(-1).file, savedVoice, 'tiklanganda asl audio fayli yuboriladi');
  assert.strictEqual(voicePayloads.at(-1).kind, 'voice');
  assert.strictEqual(fs.existsSync(savedVoice), false, "yuvarilgandan so'ng audio tozalanadi");
  assert.strictEqual(recoveredVoice.at(-1).voice, true, 'recovered event voice belgisini saqlaydi');

  const dnsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'telegram-dns-retry-'));
  const dnsAutomation = createTelegramAutomation({
    cfg: { DATA_DIR: dnsDir, OWNER_ID: 111 },
    call: { sendAs: async () => { throw new Error('fetch failed (ENOTFOUND)'); } },
    llm, getSettings: () => ({ ...settings, auto_reply: 'auto', voice_reply: false, auto_reply_rules: [autoRule] }), sleepFn: async () => {},
  });
  await dnsAutomation.handle({ ...msg, msgId: 88 });
  const dnsState = JSON.parse(fs.readFileSync(path.join(dnsDir, 'telegram-automation-state.json'), 'utf8'));
  assert.strictEqual(dnsState.outbox.length, 1, 'DNS transient error outbox ga tushadi');
  fs.rmSync(dnsDir, { recursive: true, force: true });

  fs.rmSync(voiceDir, { recursive: true, force: true });

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('telegram-automation-test: OK');
}

main().catch((e) => { console.error(e); process.exitCode = 1; });

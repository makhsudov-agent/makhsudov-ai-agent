const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mergeMissingEnv, migrateSession, parseEnv } = require('./runtime-config');

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-config-')); }

test('mergeMissingEnv bo\'sh Telegram/Call qiymatlarni to\'ldiradi, mavjudlarini saqlaydi', () => {
  const dir = tempDir();
  const target = path.join(dir, '.env');
  const source = path.join(dir, 'source.env');
  fs.writeFileSync(target, 'PANEL_TOKEN=keep-panel\nCALL_ENABLED=\nTELEMETRY=1\nEXISTING=keep\n');
  fs.writeFileSync(source, 'PANEL_TOKEN=do-not-copy\nCALL_ENABLED=1\nCALL_SECRET=call-secret\nTG_API_ID=123\nTG_API_HASH=hash\nTELEGRAM_BOT_TOKEN=bot-token\nTELEMETRY=0\nEXISTING=replace-me\n');
  const result = mergeMissingEnv(target, source);
  assert.deepEqual(result.updated.sort(), ['CALL_ENABLED', 'CALL_SECRET', 'TELEGRAM_BOT_TOKEN', 'TG_API_HASH', 'TG_API_ID']);
  const values = parseEnv(fs.readFileSync(target, 'utf8'));
  assert.equal(values.PANEL_TOKEN, 'keep-panel');
  assert.equal(values.CALL_ENABLED, '1');
  assert.equal(values.CALL_SECRET, 'call-secret');
  assert.equal(values.TG_API_ID, '123');
  assert.equal(values.TG_API_HASH, 'hash');
  assert.equal(values.TELEGRAM_BOT_TOKEN, 'bot-token');
  assert.equal(values.TELEMETRY, '1');
  assert.equal(values.EXISTING, 'keep');
  assert.ok(fs.existsSync(`${target}.bak`));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('migrateSession faqat missing runtime sessiyasini ko\'chiradi', () => {
  const dir = tempDir();
  const source = path.join(dir, 'source');
  const target = path.join(dir, 'target');
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, 'kibriddin_call.session'), 'session-data');
  fs.writeFileSync(path.join(source, 'kibriddin_call.session-journal'), 'journal-data');
  assert.deepEqual(migrateSession(source, target).copied.sort(), ['kibriddin_call.session', 'kibriddin_call.session-journal']);
  assert.equal(fs.readFileSync(path.join(target, 'kibriddin_call.session'), 'utf8'), 'session-data');
  fs.writeFileSync(path.join(target, 'kibriddin_call.session'), 'keep-runtime');
  assert.deepEqual(migrateSession(source, target).copied, []);
  assert.equal(fs.readFileSync(path.join(target, 'kibriddin_call.session'), 'utf8'), 'keep-runtime');
  fs.rmSync(dir, { recursive: true, force: true });
});

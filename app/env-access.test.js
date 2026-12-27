'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const envAccess = require('../bot/lib/env-access');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makhsudov-env-'));
const file = path.join(dir, '.env');
try {
  const raw = 'TELEGRAM_BOT_TOKEN=super-secret-token\nPANEL_TOKEN=panel-secret\nOWNER_ID=123\nCUSTOM_KEEP=preserved\n';
  fs.writeFileSync(file, raw, 'utf8');
  const view = envAccess.publicEnvView(envAccess.parseEnv(raw));
  const serialized = JSON.stringify(view);
  assert(!serialized.includes('super-secret-token'), 'bot token renderer ko\'rinishida oqib chiqmasin');
  assert(!serialized.includes('panel-secret'), 'panel token renderer ko\'rinishida oqib chiqmasin');
  assert(!Object.prototype.hasOwnProperty.call(view, 'raw'), 'raw .env matni qaytarilmasin');
  assert.strictEqual(view.vars.OWNER_ID, '123');
  assert.strictEqual(view.secrets.TELEGRAM_BOT_TOKEN, 'set');
  assert.strictEqual(view.secrets.PANEL_TOKEN, 'set');
  assert.strictEqual(view.secrets.GEMINI_API_KEY, '');

  const rejected = envAccess.sanitizeEnvUpdates({ OWNER_ID: '456', EVIL_KEY: 'bad' });
  assert.deepStrictEqual(rejected.rejected, ['EVIL_KEY']);
  const beforeRejected = fs.readFileSync(file, 'utf8');
  const rejectedWrite = envAccess.writeEnvFile(file, { OWNER_ID: '456', EVIL_KEY: 'bad' });
  assert.strictEqual(rejectedWrite.ok, false);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), beforeRejected, 'ruxsat berilmagan kalit fayzni o\'zgartirmasin');

  const saved = envAccess.writeEnvFile(file, {
    OWNER_ID: '456',
    TELEGRAM_BOT_TOKEN: 'new-secret-token',
    PANEL_TOKEN: '',
    GEMINI_API_KEY: 'set',
  });
  assert.strictEqual(saved.ok, true);
  assert.strictEqual(saved.secrets.TELEGRAM_BOT_TOKEN, 'set');
  assert.strictEqual(saved.secrets.PANEL_TOKEN, 'set', 'bo\'sh maxfiy maydon eski qiymatni o\'chirmasin');
  assert.strictEqual(saved.secrets.GEMINI_API_KEY, '', 'set belgisi yangi kalit yaratmasin');
  const savedRaw = fs.readFileSync(file, 'utf8');
  assert(savedRaw.includes('TELEGRAM_BOT_TOKEN=new-secret-token'));
  assert(savedRaw.includes('PANEL_TOKEN=panel-secret'));
  assert(savedRaw.includes('CUSTOM_KEEP=preserved'), 'mavjud custom kalit saqlanib qolsun');
  assert(!fs.existsSync(file + '.bak'), 'maxfiy .bak nusxasi yaratilmasin');
  const afterView = envAccess.publicEnvView(envAccess.parseEnv(savedRaw));
  assert(!JSON.stringify(afterView).includes('new-secret-token'));
  assert(!JSON.stringify(afterView).includes('panel-secret'));
  console.log('env-access: all tests passed');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

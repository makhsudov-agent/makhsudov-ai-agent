const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const env = require('../bot/lib/env-access');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'instagram-config-'));
try {
  const parsed = env.sanitizeEnvUpdates({
    INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123',
    INSTAGRAM_APP_ID: 'app', INSTAGRAM_APP_SECRET: 'shh', INSTAGRAM_GRAPH_VERSION: 'v22.0',
    INSTAGRAM_AUTH_MODE: 'instagram_login', INSTAGRAM_OAUTH_REDIRECT_URI: 'https://app.example/callback',
    INSTAGRAM_CONFIG_ID: 'cfg-1', INSTAGRAM_OAUTH_SCOPES: 'instagram_business_basic',
    INSTAGRAM_CLIENT_BUSINESS_ID: 'biz-1', INSTAGRAM_SYSTEM_USER_ID: 'sys-1',
    INSTAGRAM_TOKEN_EXPIRES_AT: '2027-01-01T00:00:00.000Z', INSTAGRAM_TOKEN_UPDATED_AT: '2026-12-01T00:00:00.000Z',
  });
  assert.deepStrictEqual(parsed.rejected, []);
  assert.strictEqual(parsed.updates.INSTAGRAM_AUTH_MODE, 'instagram_login');
  assert.strictEqual(parsed.updates.INSTAGRAM_CONFIG_ID, 'cfg-1');
  assert.strictEqual(parsed.updates.INSTAGRAM_CLIENT_BUSINESS_ID, 'biz-1');
  assert.strictEqual(parsed.updates.INSTAGRAM_SYSTEM_USER_ID, 'sys-1');
  // Bo'sh yoki "set" maxfiy maydonlar eski qiymatni saqlaydi
  const blankSecret = env.sanitizeEnvUpdates({
    INSTAGRAM_ACCESS_TOKEN: '', INSTAGRAM_APP_SECRET: 'set', INSTAGRAM_TOKEN_EXPIRES_AT: '',
  });
  assert.deepStrictEqual(blankSecret.rejected, []);
  assert.strictEqual('INSTAGRAM_ACCESS_TOKEN' in blankSecret.updates, false);
  assert.strictEqual('INSTAGRAM_APP_SECRET' in blankSecret.updates, false);
  assert.strictEqual(blankSecret.updates.INSTAGRAM_TOKEN_EXPIRES_AT, '', 'ochiq kalitni bo‘sh qilib tozalash mumkin');
  // Ruxsat etilmagan kalit rad etiladi
  const rejected = env.sanitizeEnvUpdates({ EVIL_KEY: 'x' });
  assert.deepStrictEqual(rejected.rejected, ['EVIL_KEY']);
  const view = env.publicEnvView({
    INSTAGRAM_ACCESS_TOKEN: 'secret', INSTAGRAM_APP_SECRET: 'shh', INSTAGRAM_BUSINESS_ACCOUNT_ID: '123',
    INSTAGRAM_TOKEN_EXPIRES_AT: '2027-01-01T00:00:00.000Z', INSTAGRAM_AUTH_MODE: 'instagram_login',
  });
  assert.strictEqual(view.vars.INSTAGRAM_BUSINESS_ACCOUNT_ID, '123');
  assert.strictEqual(view.vars.INSTAGRAM_TOKEN_EXPIRES_AT, '2027-01-01T00:00:00.000Z');
  assert.strictEqual(view.vars.INSTAGRAM_AUTH_MODE, 'instagram_login');
  assert.strictEqual(view.vars.INSTAGRAM_ACCESS_TOKEN, undefined);
  assert.strictEqual(view.vars.INSTAGRAM_APP_SECRET, undefined);
  assert.strictEqual(view.secrets.INSTAGRAM_ACCESS_TOKEN, 'set');
  assert.strictEqual(view.secrets.INSTAGRAM_APP_SECRET, 'set');
  const file = path.join(dir, '.env');
  const saved = env.writeEnvFile(file, parsed.updates);
  assert.strictEqual(saved.ok, true);
  const raw = fs.readFileSync(file, 'utf8');
  assert(raw.includes('INSTAGRAM_ACCESS_TOKEN=secret'));
  assert(raw.includes('INSTAGRAM_AUTH_MODE=instagram_login'));
  assert(raw.includes('INSTAGRAM_TOKEN_EXPIRES_AT=2027-01-01T00:00:00.000Z'));
  assert(raw.includes('# --- 8. Instagram Graph API ---'));
  // Empty expiry saqlangach eski qiymat o'chirilishi kerak
  const cleared = env.writeEnvFile(file, { INSTAGRAM_TOKEN_EXPIRES_AT: '', INSTAGRAM_ACCESS_TOKEN: '' });
  assert.strictEqual(cleared.ok, true);
  const rawCleared = fs.readFileSync(file, 'utf8');
  assert(rawCleared.includes('INSTAGRAM_ACCESS_TOKEN=secret'), 'bo‘sh secret eski tokenni o‘chirmasligi kerak');
  assert(rawCleared.includes('INSTAGRAM_TOKEN_EXPIRES_AT=\n'), 'expiry bo‘sh qilinishi kerak');
  assert.strictEqual(env.parseEnv(rawCleared).INSTAGRAM_TOKEN_EXPIRES_AT, '');
  console.log('instagram-config: OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

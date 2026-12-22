'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAccountRegistry } = require('../lib/account-registry');
const { createCall } = require('../lib/call');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'makhsudov-routing-'));
  const cfg = {
    DATA_DIR: dir, TMP_DIR: path.join(dir, 'tmp'), LOG_DIR: path.join(dir, 'logs'), OWNER_ID: '111',
    CALL_ENABLED: true, CALL_PORT: 0, CALL_SESSION: path.join(dir, 'call', 'primary'),
    CALL_SIDECAR_URL: 'http://127.0.0.1:8791', CALL_SECRET: 'primary-secret-0123456789',
    TG_API_ID: '12345', TG_API_HASH: 'api-hash-0123456789', FFMPEG_BIN: 'ffmpeg',
  };
  const registry = createAccountRegistry({ dataDir: dir, cfg });
  const row = registry.create({ name: 'Routing account' });
  fs.writeFileSync(`${row.session}.session`, 'fake-session');
  const ensured = []; const stopped = [];
  const accountProcesses = {
    ensure: async (account) => { ensured.push(account.id); return { ok: true }; },
    stopAll: () => stopped.push('all'), stop: (id) => stopped.push(id),
  };
  const seen = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, options = {}) => {
    seen.push({ url: String(url), options });
    const pathname = new URL(String(url)).pathname;
    const value = pathname === '/health'
      ? { ok: true, name: 'Routing', account: { id: row.id, name: 'Routing' }, in_call: false }
      : pathname === '/dialogs' ? { ok: true, dialogs: [] } : { ok: true, id: 42 };
    return { ok: true, status: 200, text: async () => JSON.stringify(value), json: async () => value };
  };
  const events = [];
  const call = createCall({
    cfg, log: { info() {}, warn() {} }, stt: { status: () => ({ ok: true }) }, tts: { status: () => ({ ok: true }) },
    brain: { kind: () => 'test' }, audit: { add() {} }, accountRegistry: registry, accountProcesses,
    onMessage: async (msg) => events.push(msg),
  });
  try {
    await call.sendAs({ peer: 123, text: 'primary', accountId: 'primary' });
    assert.strictEqual(seen.at(-1).url, 'http://127.0.0.1:8791/send');
    assert.strictEqual(JSON.parse(seen.at(-1).options.body).accountId, undefined, 'primary payload remains backward compatible');

    await call.sendAs({ peer: 123, text: 'additional', accountId: row.id });
    assert.strictEqual(seen.at(-1).url, `${row.sidecarUrl}/send`);
    assert.strictEqual(JSON.parse(seen.at(-1).options.body).accountId, row.id);
    assert.strictEqual(seen.at(-1).options.headers['x-call-secret'], row.secret);
    assert(ensured.includes(row.id));

    await call.dialogs({ accountId: row.id });
    assert.strictEqual(seen.at(-1).url, `${row.sidecarUrl}/dialogs`);
    await call.tools({ action: 'search', query: 'salom', accountId: row.id });
    assert.strictEqual(seen.at(-1).url, `${row.sidecarUrl}/tools`);
    assert.strictEqual(JSON.parse(seen.at(-1).options.body).accountId, row.id);
    await call.liveAction({ action: 'reaction', peer: 123, emoji: '👍', accountId: row.id });
    assert.strictEqual(seen.at(-1).url, `${row.sidecarUrl}/live`);
    assert.strictEqual(JSON.parse(seen.at(-1).options.body).accountId, row.id);
    const health = await call.ping(row.id);
    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.accountId, row.id);

    const before = seen.length;
    await assert.rejects(() => call.dialogs({ accountId: 'unknown' }), /Noma'lum Telegram account/);
    await assert.rejects(() => call.place(123, { accountId: row.id }), (e) => e.code === 'account_call_unsupported');
    assert.strictEqual(seen.length, before, 'invalid account and non-primary calls never reach fetch');

    // Real localhost bridge, lekin hech qanday Telegram so'rovi yo'q.
    global.fetch = originalFetch;
    const bridgePort = await call.start();
    const event = async (body) => {
      const response = await originalFetch(`http://127.0.0.1:${bridgePort}/event`, {
        method: 'POST', headers: { 'x-call-secret': cfg.CALL_SECRET, 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      return response.status;
    };
    assert.strictEqual(await event({ account: row.id, event: 'message', from_id: 55, chat_id: 55, msg_id: 8, text: 'salom' }), 200);
    assert.strictEqual(events.length, 1);
    assert.strictEqual(events[0].accountId, row.id);
    assert.strictEqual(await event({ account: row.id, event: 'started', user_id: 55 }), 200);
    assert.strictEqual(events.length, 1, 'additional call event cannot open primary call session');
    assert.strictEqual(await event({ account: 'unknown', event: 'message', text: 'x' }), 403);
    console.log('account-routing-test: all assertions passed');
  } finally {
    await call.stop();
    global.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });

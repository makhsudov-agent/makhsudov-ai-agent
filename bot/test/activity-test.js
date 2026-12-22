const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createActivity } = require('../lib/activity');
const { createPanel } = require('../lib/panel');
const { createTelegramAutomation } = require('../lib/telegram-automation');
const { isAllowedRoute } = require('../../app/panel-proxy');

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'activity-test-'));
  let now = 1700000000000;
  const file = path.join(dir, 'activity.json');
  const activity = createActivity({ file, now: () => now });
  const received = [];
  activity.subscribe((e) => received.push(e));
  activity.record({ type: 'telegram', action: 'message_received', status: 'info', title: 'Test\nxabar', detail: 'token sk-abcdefghijklmnop1234', peer: 42, direction: 'in' });
  now += 1000;
  activity.record({ type: 'call', action: 'call_ended', status: 'success', title: 'Qo\'ng\'iroq tugadi', detail: '1 daqiqa', peer: 42, direction: 'out' });
  assert.strictEqual(received.length, 2);
  assert.strictEqual(received[0].detail.includes('sk-'), false, 'secret masklanadi');
  assert.strictEqual(received[0].title.includes('\n'), false, 'preview bir qatorda');
  const restored = createActivity({ file, now: () => now });
  assert.strictEqual(restored.list().length, 2, 'activity diskdan tiklanadi');
  assert.strictEqual(restored.list()[0].action, 'call_ended', 'eng yangi event birinchi');

  const port = 24000 + Math.floor(Math.random() * 1000);
  const token = 'a'.repeat(40);
  const panel = createPanel({
    cfg: { PANEL_PORT: port, PANEL_HOST: '127.0.0.1', PROJECTS_DIR: dir }, token,
    getSnapshot: () => ({}), actions: {}, logger: { tail: () => [], warn() {} }, extras: { activity: restored },
  });
  await panel.start();
  const panelBody = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/api/activity?n=100', headers: { authorization: `Bearer ${token}` } }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    }).on('error', reject);
  });
  await panel.stop();
  assert.strictEqual(panelBody.status, 200);
  assert.strictEqual(panelBody.body.ok, true);
  assert.strictEqual(panelBody.body.events.length, 2, 'panel activity API ishlaydi');

  assert.strictEqual(isAllowedRoute('GET', '/api/activity?n=100'), true, 'desktop proxy activity route');
  assert.strictEqual(isAllowedRoute('POST', '/api/account-send-request'), false, "maxfiy POST yo'llari yopiq qoladi");
  assert.strictEqual(isAllowedRoute('POST', '/api/live'), true, "desktop Live yo'li ruxsat etiladi");
  assert.strictEqual(isAllowedRoute('POST', '/api/live-request'), false, "admin request yo'li desktop proxy'ga kirmaydi");
  assert.strictEqual(isAllowedRoute('POST', '/api/live/../account-send-request'), false, "yo'l traversal rad etiladi");

  const stateDir = path.join(dir, 'automation');
  fs.mkdirSync(stateDir, { recursive: true });
  const settings = { auto_reply: 'auto', auto_call: false, call_mode: 'known', groups: false };
  const llm = { available: () => ['fake'], chat: async () => ({ text: 'Avtomatik javob' }) };
  const msg = { event: 'message', fromId: 222, chatId: 222, msgId: 7, private: true, who: 'Ali', text: 'Salom' };
  let failedSends = 0;
  const failingCall = { sendAs: async () => { failedSends++; throw new Error('network offline'); } };
  const first = createTelegramAutomation({
    cfg: { DATA_DIR: stateDir, OWNER_ID: 111 }, call: failingCall, llm,
    getSettings: () => settings, getKnownContacts: () => [], sleepFn: async () => {},
  });
  await first.handle(msg);
  assert.strictEqual(failedSends, 3, 'transient error retry qilinadi');
  const state = JSON.parse(fs.readFileSync(path.join(stateDir, 'telegram-automation-state.json'), 'utf8'));
  assert.strictEqual(state.outbox.length, 1, 'uzilishda outbox saqlanadi');

  let recovered = 0;
  const recoveredCall = { sendAs: async () => { recovered++; return { id: 99 }; } };
  const second = createTelegramAutomation({
    cfg: { DATA_DIR: stateDir, OWNER_ID: 111 }, call: recoveredCall, llm,
    getSettings: () => settings, getKnownContacts: () => [], sleepFn: async () => {},
  });
  await second.flushOutbox();
  assert.strictEqual(recovered, 1, 'outbox tiklanganda yuboriladi');
  await second.handle(msg);
  assert.strictEqual(recovered, 1, 'restartdan keyin dedup takror javob bermaydi');
  const finalState = JSON.parse(fs.readFileSync(path.join(stateDir, 'telegram-automation-state.json'), 'utf8'));
  assert.strictEqual(finalState.outbox.length, 0, 'outbox muvaffaqiyatli yuborilgandan sonra tozalanadi');

  // Desktop confirmation token .env/renderer'ga chiqmasdan runtime fayldan o'qiladi.
  const confirmDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-confirm-'));
  const confirmToken = 'b'.repeat(64);
  fs.writeFileSync(path.join(confirmDir, 'desktop-confirm.token'), confirmToken);
  const childEnv = { ...process.env, BOT_DATA_DIR: confirmDir, BOT_ENV_FILE: path.join(confirmDir, 'missing.env'), EXPECTED_CONFIRM: confirmToken };
  delete childEnv.DESKTOP_CONFIRM_TOKEN;
  delete childEnv.DESKTOP_CONFIRM_FILE;
  const configPath = path.join(__dirname, '../lib/config.js');
  const script = `const c = require(${JSON.stringify(configPath)}); if (c.DESKTOP_CONFIRM_TOKEN !== process.env.EXPECTED_CONFIRM) throw new Error('token fayl o\\'qilmadi');`;
  const confirmCheck = require('child_process').spawnSync(process.execPath, ['-e', script], { env: childEnv, encoding: 'utf8' });
  assert.strictEqual(confirmCheck.status, 0, confirmCheck.stderr);
  fs.rmSync(confirmDir, { recursive: true, force: true });

  const renderer = fs.readFileSync(path.join(__dirname, '../../app/renderer/activity.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../../app/renderer/index.html'), 'utf8');
  assert(renderer.includes('ActivityDashboard') && !renderer.includes('fetch('), 'renderer bevosita network qilmaydi');
  assert(html.includes('data-view="activity"') && html.includes('activity.css'), "vizual bo'lim ulandi");
  // sendAs sidecar HTTP status/kind metadata'sini outbox retry'ga yetkazishi kerak.
  const callDir = fs.mkdtempSync(path.join(os.tmpdir(), 'call-sendas-'));
  const { createCall } = require('../lib/call');
  const call = createCall({
    cfg: { DATA_DIR: callDir, CALL_SIDECAR_URL: 'http://127.0.0.1:1', CALL_SECRET: 'x', CALL_PORT: 0 },
    log: { warn() {} },
  });
  const originalFetch = global.fetch;
  global.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'Cannot send requests while disconnected', kind: 'offline' }), {
    status: 503, headers: { 'content-type': 'application/json' },
  });
  try {
    await assert.rejects(call.sendAs({ peer: 1, text: 'x' }), (error) => {
      assert.strictEqual(error.status, 503);
      assert.strictEqual(error.kind, 'offline');
      return true;
    });
  } finally {
    global.fetch = originalFetch;
    fs.rmSync(callDir, { recursive: true, force: true });
  }

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('activity-test: OK');
}

main().catch((e) => { console.error(e); process.exitCode = 1; });

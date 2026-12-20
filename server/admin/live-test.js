'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-admin-live-'));
process.env.ADMIN_DATA_DIR = path.join(tmp, 'admin');
const { createServer, addLicense, ingest } = require('./server');
const { hashPayload } = require('../../bot/lib/live-approval');

const TOKEN = 'admin-live-token-1234567890';
const KEY = 'a'.repeat(64);
const INSTANCE = '3f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c11';
const REQUEST = '4f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c22';
const ERROR_REQUEST = '5f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c33';
const lic = addLicense('Live sinov', 'pro');
ingest(lic, { v: 1, instanceId: INSTANCE, app: '3.4.3' }, KEY);

(async () => {
  const srv = createServer({ token: TOKEN, log: { warn() {} } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const login = await fetch(base + '/?t=' + TOKEN, { redirect: 'manual' });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const payload = { peer: 555, text: 'maxfiy matn' };
    const payloadHash = hashPayload(payload);
    const created = await fetch(base + '/api/live/request', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
      body: JSON.stringify({ id: REQUEST, instanceId: INSTANCE, action: 'account.send', target: 'Dilnoza', payloadHash, ttlMs: 300000 }),
    });
    const createdBody = await created.json();
    assert.strictEqual(created.status, 201, JSON.stringify(createdBody));
    assert(!JSON.stringify(createdBody).includes('maxfiy matn'));
    const poll = async () => (await (await fetch(base + '/api/live/poll?instanceId=' + INSTANCE, { headers: { 'x-instance-key': KEY } })).json());
    assert.deepStrictEqual((await poll()).requests, []);
    const decision = await fetch(base + '/api/live-requests/decision', {
      method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-admin': '1', origin: base },
      body: JSON.stringify({ id: REQUEST, decision: 'approved' }),
    });
    assert.strictEqual(decision.status, 200, await decision.text());
    // Ikkinchi decision pending bo'lmagani uchun rad etiladi.
    const secondDecision = await fetch(base + '/api/live-requests/decision', {
      method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-admin': '1', origin: base },
      body: JSON.stringify({ id: REQUEST, decision: 'denied' }),
    });
    assert.strictEqual(secondDecision.status, 409);
    const approved = (await poll()).requests.find((r) => r.id === REQUEST);
    assert(approved && approved.token && approved.status === 'approved');
    assert(!JSON.stringify(approved).includes('maxfiy matn'));
    const binding = { id: REQUEST, instanceId: INSTANCE, action: 'account.send', payloadHash };
    const consume = (token, extra = {}) => fetch(base + '/api/live/consume', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
      body: JSON.stringify({ ...binding, token, ...extra }),
    });
    assert.strictEqual((await consume('bad')).status, 403);
    assert.strictEqual((await consume(approved.token, { action: 'live.delete' })).status, 403, 'action bog');
    assert.strictEqual((await consume(approved.token, { payloadHash: '0'.repeat(64) })).status, 403, 'hash bog');
    assert.strictEqual((await consume(approved.token)).status, 200);
    assert.strictEqual((await consume(approved.token)).status, 403, 'bir marta ishlatiladigan token');
    const result = (kind, extra = {}) => fetch(base + '/api/live/result', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
      body: JSON.stringify({ ...binding, token: approved.token, kind, ...extra }),
    });
    assert.strictEqual((await result('executed', { action: 'live.delete' })).status, 403);
    assert.strictEqual((await result('executed')).status, 200, "consume reservation'dan keyin natija");
    assert.strictEqual((await result('action_failed')).status, 403, 'natija bir marta yoziladi');

    // Yangi registry action va xato natijasi ham reservation'dan keyin saqlanadi.
    const errorPayload = { peer: 555, text: 'reply', replyTo: 7 };
    const errorHash = hashPayload(errorPayload);
    const errorCreated = await fetch(base + '/api/live/request', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
      body: JSON.stringify({ id: ERROR_REQUEST, instanceId: INSTANCE, action: 'live.reply', target: 'chat', payloadHash: errorHash }),
    });
    assert.strictEqual(errorCreated.status, 201, await errorCreated.text());
    await fetch(base + '/api/live-requests/decision', {
      method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-admin': '1', origin: base },
      body: JSON.stringify({ id: ERROR_REQUEST, decision: 'approved' }),
    });
    const errorApproved = (await poll()).requests.find((r) => r.id === ERROR_REQUEST);
    const errorBinding = { id: ERROR_REQUEST, instanceId: INSTANCE, action: 'live.reply', payloadHash: errorHash };
    const errorConsume = await fetch(base + '/api/live/consume', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
      body: JSON.stringify({ ...errorBinding, token: errorApproved.token }),
    });
    assert.strictEqual(errorConsume.status, 200);
    const errorResult = await fetch(base + '/api/live/result', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
      body: JSON.stringify({ ...errorBinding, token: errorApproved.token, kind: 'action_failed' }),
    });
    assert.strictEqual(errorResult.status, 200, "xato natija reservation'dan keyin qabul qilinadi");

    const overview = await (await fetch(base + '/api/overview', { headers: { cookie } })).json();
    assert(overview.liveRequests.some((r) => r.id === REQUEST && r.status === 'done'));
    assert(overview.liveRequests.some((r) => r.id === ERROR_REQUEST && r.status === 'error' && r.result === 'action_failed'));

    const limitedInstance = '6f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c44';
    const limitedRequest = '7f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c55';
    for (let i = 0; i < 61; i++) {
      const response = await fetch(base + '/api/live/request', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
        body: JSON.stringify({ id: limitedRequest, instanceId: limitedInstance, action: 'not.allowlisted', payloadHash: '0'.repeat(64) }),
      });
      assert.strictEqual(response.status, i < 60 ? 400 : 429, `rate limit urinish #${i + 1}`);
    }
    console.log('OK   standalone admin live approval: metadata, signed binding, atomic consume, result and rate limit');
  } finally {
    srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e.stack || e); process.exitCode = 1; });

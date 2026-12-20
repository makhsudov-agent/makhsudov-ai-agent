'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createLiveApproval, hashPayload, ACTIONS } = require('../lib/live-approval');

const ID = '3f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c11';
const KEY = 'a'.repeat(64);
const cfg = { TELEMETRY: '1', TELEMETRY_URL: 'https://admin.example' };

function mockServer() {
  const state = { requests: new Map(), calls: [], next: 1, rejectConsume: false, invalidConsume: false };
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url);
    const body = opt.body ? JSON.parse(opt.body) : {};
    state.calls.push({ path: u.pathname, body, headers: opt.headers });
    const json = (status, value) => ({ ok: status >= 200 && status < 300, status, json: async () => value });
    if (u.pathname === '/api/live/request' && opt.method === 'POST') {
      const id = body.id || `request-${state.next++}`;
      const expiresAt = Date.now() + 300000;
      state.requests.set(id, { id, ...body, status: 'pending', token: 'token-' + id, expiresAt });
      return json(201, { ok: true, id, status: 'pending', expiresAt });
    }
    if (u.pathname === '/api/live/poll') {
      const requests = [...state.requests.values()].filter((r) => ['approved', 'denied'].includes(r.status) && !r.consumed).map((r) => ({
        id: r.id, action: r.action, target: r.target, payloadHash: r.payloadHash,
        status: r.status, token: r.token, expiresAt: r.expiresAt,
      }));
      return json(200, { ok: true, requests });
    }
    if (u.pathname === '/api/live/consume') {
      if (state.invalidConsume) return json(200, {});
      const r = state.requests.get(body.id);
      if (state.rejectConsume || !r || r.token !== body.token || r.status !== 'approved' || r.consumed
        || r.action !== body.action || r.payloadHash !== body.payloadHash) return json(403, { ok: false, error: 'consume rejected' });
      r.status = 'consuming'; r.consumed = true;
      return json(200, { ok: true });
    }
    if (u.pathname === '/api/live/result') {
      const r = state.requests.get(body.id);
      if (!r || r.token !== body.token || r.status !== 'consuming' || r.action !== body.action || r.payloadHash !== body.payloadHash) {
        return json(403, { ok: false, error: 'result rejected' });
      }
      r.status = body.kind === 'executed' ? 'done' : 'error'; r.result = body.kind;
      return json(200, { ok: true });
    }
    return json(404, { ok: false, error: 'not found' });
  };
  return { state, fetchImpl };
}

(async () => {
  assert.strictEqual(hashPayload({ b: 2, a: 1 }), hashPayload({ a: 1, b: 2 }));
  assert.strictEqual(createLiveApproval({ cfg: { TELEMETRY: '0' }, instanceId: ID, key: KEY }).enabled, false);
  assert.strictEqual(createLiveApproval({ cfg: { TELEMETRY: '1', TELEMETRY_URL: 'http://evil.example' }, instanceId: ID, key: KEY }).enabled, false);

  // Bitta canonical registry bot, admin va sidecar uchun ham manba bo'ladi.
  const registry = require('../../shared/live-actions.json');
  assert.deepStrictEqual([...ACTIONS].sort(), [...registry.actions].sort());
  for (const action of ['live.reply', 'live.schedule', 'live.unpin', 'live.story_send', 'live.story_repost']) assert(ACTIONS.has(action), action);
  const python = fs.readFileSync(path.join(__dirname, '../call/live_actions.py'), 'utf8');
  const pythonBlock = /ACTIONS = frozenset\(\{([\s\S]*?)\}\)/.exec(python);
  assert(pythonBlock, 'Python sidecar ACTIONS topilmadi');
  const pythonActions = [...pythonBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
  const registryLiveActions = registry.actions.filter((a) => a.startsWith('live.')).map((a) => a.slice(5)).sort();
  assert.deepStrictEqual(pythonActions, registryLiveActions, 'Node va Python action allowlist aynan bir xil');

  const { state, fetchImpl } = mockServer();
  let handled = 0;
  let handlerSawReservation = false;
  const approval = createLiveApproval({ cfg, instanceId: ID, key: KEY, fetchImpl, onStatus() {} });
  const mutablePayload = { peer: 555, text: 'maxfiy matn' };
  const sent = await approval.request({
    action: 'account.send', target: 'Dilnoza', payload: mutablePayload,
    handler: async (p) => { handled++; assert.strictEqual(p.text, 'maxfiy matn', "handler approved snapshot'ni ko'rishi kerak"); handlerSawReservation = state.requests.get(sent.id).status === 'consuming'; return { ok: true }; },
  });
  mutablePayload.text = 'keyin o\'zgartirilgan';
  assert(sent.ok && sent.pending);
  const createCall = state.calls.find((c) => c.path === '/api/live/request');
  assert(createCall && !JSON.stringify(createCall.body).includes('maxfiy matn'), 'xabar matni admin ga yuborilmasligi kerak');
  assert.strictEqual(createCall.body.payloadHash, hashPayload({ peer: 555, text: 'maxfiy matn' }));
  assert.strictEqual(handled, 0, 'pending action bajarilmasligi kerak');

  const r = state.requests.get(sent.id);
  r.status = 'approved';
  await approval.poll();
  assert.strictEqual(handled, 1);
  assert.strictEqual(handlerSawReservation, true, 'handler consume bandlashidan keyin ishlaydi');
  const consumeCall = state.calls.find((c) => c.path === '/api/live/consume');
  assert(consumeCall && consumeCall.body.action === 'account.send' && consumeCall.body.payloadHash === r.payloadHash);
  const resultCall = state.calls.find((c) => c.path === '/api/live/result');
  assert(resultCall && resultCall.body.kind === 'executed' && resultCall.body.action === 'account.send');
  assert.strictEqual(r.status, 'done');
  await approval.poll();
  assert.strictEqual(handled, 1, "done so'rov qayta bajarilmasligi kerak");

  const second = mockServer();
  let deniedHandled = 0;
  const a2 = createLiveApproval({ cfg, instanceId: ID, key: KEY, fetchImpl: second.fetchImpl, onStatus() {} });
  const s2 = await a2.request({ action: 'live.delete', target: 'chat', payload: { id: 1 }, handler: async () => { deniedHandled++; } });
  second.state.requests.get(s2.id).status = 'denied';
  await a2.poll();
  assert.strictEqual(deniedHandled, 0);

  const third = mockServer();
  let errorHandled = 0;
  const a3 = createLiveApproval({ cfg, instanceId: ID, key: KEY, fetchImpl: third.fetchImpl, onStatus() {} });
  const s3 = await a3.request({ action: 'live.send', target: 'chat', payload: { text: 'x' }, handler: async () => { errorHandled++; throw new Error('test error'); } });
  third.state.requests.get(s3.id).status = 'approved';
  await a3.poll();
  await a3.poll();
  assert.strictEqual(errorHandled, 1, "xatodan keyin avtomatik retry bo'lmasligi kerak");
  const errorResult = third.state.calls.find((c) => c.path === '/api/live/result');
  assert(errorResult && errorResult.body.kind === 'action_failed');
  assert.strictEqual(third.state.requests.get(s3.id).status, 'error');

  const fourth = mockServer();
  let mismatchHandled = 0;
  const a4 = createLiveApproval({ cfg, instanceId: ID, key: KEY, fetchImpl: fourth.fetchImpl, onStatus() {} });
  const s4 = await a4.request({ action: 'live.send', target: 'chat', payload: { text: 'x' }, handler: async () => { mismatchHandled++; } });
  fourth.state.requests.get(s4.id).status = 'approved';
  fourth.state.requests.get(s4.id).action = 'live.delete';
  await a4.poll();
  assert.strictEqual(mismatchHandled, 0, "action mos bo'lmasa handler chaqirilmaydi");
  assert(!fourth.state.calls.some((c) => c.path === '/api/live/consume'));

  const fifth = mockServer();
  fifth.state.rejectConsume = true;
  let rejectedHandled = 0;
  const a5 = createLiveApproval({ cfg, instanceId: ID, key: KEY, fetchImpl: fifth.fetchImpl, onStatus() {} });
  const s5 = await a5.request({ action: 'live.send', target: 'chat', payload: { text: 'x' }, handler: async () => { rejectedHandled++; } });
  fifth.state.requests.get(s5.id).status = 'approved';
  await a5.poll();
  assert.strictEqual(rejectedHandled, 0, "consume rad etilsa side effect bo'lmaydi");

  const sixth = mockServer();
  sixth.state.invalidConsume = true;
  let malformedHandled = 0;
  const a6 = createLiveApproval({ cfg, instanceId: ID, key: KEY, fetchImpl: sixth.fetchImpl, onStatus() {} });
  const s6 = await a6.request({ action: 'live.send', target: 'chat', payload: { text: 'x' }, handler: async () => { malformedHandled++; } });
  sixth.state.requests.get(s6.id).status = 'approved';
  await a6.poll();
  assert.strictEqual(malformedHandled, 0, "HTTP 200 + bo'sh JSON consume tasdig'i bo'lmaydi");

  console.log('OK   live approval: metadata-only request, signed action/hash binding, atomic consume, result and replay protection');
})().catch((e) => { console.error(e.stack || e); process.exit(1); });

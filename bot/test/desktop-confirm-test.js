'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const d = require('../lib/desktop-confirm');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-confirm-'));
const key = 'a'.repeat(64);
const body = { action: 'send', peer: '7', text: 'salom', accountId: 'acc-1', source: 'desktop', confirm: true };
try {
  const binding = d.bindingForEndpoint('/api/live', body);
  const token = d.createEndpointProof('/api/live', body, key, { now: 1000, ttlMs: 120000, nonce: 'b'.repeat(48) });
  assert.notStrictEqual(token, key, "doimiy sir proof o'rnida yuborilmasin");
  const payload = d.verifyProof(token, { key, binding, now: 2000 });
  assert(payload, 'valid proof qabul qilinsin');
  assert.strictEqual(d.verifyProof(token, { key, binding: { ...binding, hash: d.hashJson({ ...body, text: 'x' }) }, now: 2000 }), null);
  assert.strictEqual(d.verifyProof(token, { key, binding: { ...binding, peer: '8' }, now: 2000 }), null);
  assert.strictEqual(d.verifyProof(token, { key, binding: { ...binding, action: 'live:delete' }, now: 2000 }), null);
  assert.strictEqual(d.verifyProof(token, { key, binding, now: 121001 }), null, 'expiry rad etilisin');
  assert.strictEqual(d.verifyProof(key, { key, binding, now: 2000 }), null, 'eski persistent token rad etilisin');
  const replay = new d.ReplayStore(path.join(dir, 'main'));
  assert.strictEqual(replay.consume(payload.nonce, payload.exp, 2000), true);
  assert.strictEqual(replay.consume(payload.nonce, payload.exp, 2001), false, 'replay rad etilisin');

  const sideBody = { action: 'send', peer: 7, text: 'salom' };
  const raw = JSON.stringify(sideBody);
  const sideBinding = { ...d.bindingForSidecar('/send', sideBody, 'acc-1'), hash: d.hashRawJson(raw) };
  const sideToken = d.createSidecarProof('/send', sideBody, 'acc-1', 's'.repeat(64), raw, { now: 1000, nonce: 'c'.repeat(48) });
  assert(d.verifyProof(sideToken, { key: 's'.repeat(64), binding: sideBinding, now: 2000 }));
  assert.strictEqual(d.verifyProof(sideToken, { key: 's'.repeat(64), binding: { ...sideBinding, hash: d.hashRawJson(raw + ' ') }, now: 2000 }), null, 'raw JSON tamper rad etilisin');
  assert.strictEqual(d.requiresSidecarConfirmation('/live', { action: 'stories' }), false);
  assert.strictEqual(d.requiresSidecarConfirmation('/live', { action: 'send' }), true);
  assert.strictEqual(d.requiresSidecarConfirmation('/tools', { action: 'profile' }), true);
  console.log('desktop-confirm: all tests passed');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

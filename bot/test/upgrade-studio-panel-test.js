const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { createPanel } = require('../lib/panel');

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mk studio panel '));
  const port = await freePort();
  const token = 'studio-panel-test-token';
  const calls = [];
  const actions = {
    upgradeStudioStatus: async () => ({ ok: true, owner: { configured: true, verified: true }, engines: [], providers: [], capabilities: {}, history: [] }),
    upgradeStudioOwner: async (body) => { calls.push(body); return { ok: true, verified: true }; },
    upgradeStudioChat: async () => ({ ok: false, error: 'owner required', code: 'owner_required' }),
    upgradeStudioRun: async () => ({ ok: true, reply: 'done' }),
    upgradeStudioReset: async () => ({ ok: true }),
  };
  const panel = createPanel({
    cfg: { PANEL_PORT: port, PANEL_HOST: '127.0.0.1', PROJECTS_DIR: path.join(tmp, 'projects') },
    token, getSnapshot: () => ({ queue: [], history: [] }), actions,
    logger: { tail: () => [], warn() {}, info() {} },
  });
  try {
    const actual = await panel.start();
    const base = `http://127.0.0.1:${actual}`;
    let res = await fetch(`${base}/api/upgrade-studio`);
    assert.strictEqual(res.status, 401, 'tokenсыз so‘rov rad etiladi');
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: actual, path: '/api/upgrade-studio', headers: { authorization: `Bearer ${token}`, host: 'evil.example' } }, (response) => {
        response.resume(); response.on('end', () => resolve(response.statusCode));
      });
      req.on('error', reject); req.end();
    });
    assert.strictEqual(badHostStatus, 403, 'begona Host rad etiladi');
    res = await fetch(`${base}/api/upgrade-studio`, { headers: { authorization: `Bearer ${token}` } });
    assert.strictEqual(res.status, 200);
    const dto = await res.json();
    assert.strictEqual(dto.owner.verified, true);
    assert.strictEqual(dto.history.length, 0);

    res = await fetch(`${base}/api/upgrade-studio/owner`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'lock' }) });
    assert.strictEqual(res.status, 403, 'CSRF sarlavhasi bo‘lmasa POST rad etiladi');
    res = await fetch(`${base}/api/upgrade-studio/owner`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-panel': '1', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'lock' }) });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(calls, [{ action: 'lock' }]);

    res = await fetch(`${base}/api/upgrade-studio/chat`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-panel': '1', 'content-type': 'application/json' }, body: JSON.stringify({ message: 'x' }) });
    assert.strictEqual(res.status, 403, 'owner_required 403 bo‘ladi');
    assert.strictEqual((await res.json()).code, 'owner_required');
    console.log('OK Upgrade Studio panel auth/CSRF/owner routes');
  } finally {
    await panel.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error(error); process.exit(1); });

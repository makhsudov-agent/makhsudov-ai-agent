'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { startScenario, waitFor, PANEL_TOKEN } = require('./harness');
const desktopConfirm = require('../lib/desktop-confirm');
const { createAccountRegistry } = require('../lib/account-registry');

const CONFIRM = 'desktop-confirm-accounts-test-0123456789abcdef';

(async () => {
  const S = await startScenario({ name: 'accounts-panel', env: {
    CALL_ENABLED: '1', CALL_PORT: '18991', CALL_SECRET: 'account-panel-secret-0123456789',
    CALL_SIDECAR_URL: 'http://127.0.0.1:9', DESKTOP_CONFIRM_TOKEN: CONFIRM,
  } });
  const match = await waitFor(() => S.output.match(/127\.0\.0\.1:(18[7-9]\d\d)/), 'panel port').catch(() => null);
  assert(match, `panel port topilmadi: ${S.output}`);
  const port = Number(match[1]);
  const request = async (body, confirmed = false) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/accounts`, {
      method: 'POST',
      headers: { authorization: `Bearer ${PANEL_TOKEN}`, 'x-panel': '1', 'content-type': 'application/json', ...(confirmed ? { 'x-desktop-confirm': desktopConfirm.createEndpointProof('/api/accounts', body, CONFIRM) } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };
  try {
    const initial = await request({ action: 'list', source: 'desktop' });
    assert.strictEqual(initial.status, 200, JSON.stringify(initial.body));
    assert.strictEqual(initial.body.accounts[0].id, 'primary');

    assert.strictEqual((await request({ action: 'create', name: 'Ruxsatsiz', source: 'desktop' })).status, 400);
    const created = await request({ action: 'create', name: 'Ikkinchi', source: 'desktop' }, true);
    assert.strictEqual(created.status, 200, JSON.stringify(created.body));
    const id = created.body.account.id;
    assert.match(id, /^acc-/);
    // Registry is encrypted at rest on Windows; use its trusted API rather
    // than assuming a plaintext accounts array in the test fixture.
    const registry = createAccountRegistry({ dataDir: S.dirs.data, cfg: { CALL_SECRET: 'account-panel-secret-0123456789' } });
    const row = registry.get(id);
    assert(row, 'registry contains additional account');
    fs.writeFileSync(`${row.session}.session`, 'fake-session');

    const updated = await request({ action: 'update', accountId: id, name: 'Yangilangan', enabled: true, ghostEnabled: true,
      settings: { auto_reply: 'auto', auto_reply_rules: [{ id: 'r1', peer: '22222', keywords: ['salom'], text: 'Salom!', mode: 'auto' }], auto_reply_blocked: ['33333'], reply_cooldown_ms: 0 }, source: 'desktop' }, true);
    assert.strictEqual(updated.status, 200, JSON.stringify(updated.body));
    assert.strictEqual(updated.body.account.name, 'Yangilangan');
    assert.strictEqual(updated.body.account.settings.auto_reply, 'auto');
    assert.strictEqual(updated.body.account.settings.reply_cooldown_ms, 0);
    const ghost = JSON.parse(fs.readFileSync(path.join(S.dirs.data, 'accounts', id, 'ghost.json'), 'utf8'));
    assert.strictEqual(ghost.auto_reply_rules[0].text, 'Salom!');

    assert.strictEqual((await request({ action: 'remove', accountId: id, confirm: true, source: 'desktop' }, false)).status, 400);
    const removed = await request({ action: 'remove', accountId: id, confirm: true, source: 'desktop' }, true);
    assert.strictEqual(removed.status, 200, JSON.stringify(removed.body));
    assert.strictEqual(fs.existsSync(`${row.session}.session`), true, 'session is preserved');
    const final = await request({ action: 'list', source: 'desktop' });
    assert.deepStrictEqual(final.body.accounts.map((item) => item.id), ['primary']);
    console.log('accounts-panel-test: all assertions passed');
  } finally {
    await S.stop(false);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });

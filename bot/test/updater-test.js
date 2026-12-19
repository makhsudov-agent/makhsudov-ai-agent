'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const u = require('../lib/updater');

async function main() {
  const versions = [
    ['3.2.1', '3.2.0', 1], ['3.2.1', '3.2.1', 0], ['3.2.1-beta', '3.2.1', -1],
    ['v4.0.0', '3.9.9', 1], ['3.2.1', '3.2.1-beta.2', 1], ['3.2.1-beta.10', '3.2.1-beta.2', 1],
    ['3.2.1-alpha', '3.2.1-beta', -1], ['not-a-version', '3.2.1', null],
  ];
  for (const [a, b, expected] of versions) assert.strictEqual(u.compareVersions(a, b), expected, `${a} / ${b}`);
  assert.strictEqual(u.isNewerVersion('3.2.1', '3.2.0'), true);
  assert.strictEqual(u.isNewerVersion('3.2.1', 'bad'), false);

  const manifest = u.cleanManifest({
    latestVersion: '3.3.0', releaseName: 'Test', downloadUrl: 'https://example.com/setup.exe',
    releasesUrl: 'https://example.com/releases', assetBytes: 123, assetSize: '123 B', sha256: 'a'.repeat(64),
    changelog: ['Yangilanish'],
  }, '3.2.1');
  assert.strictEqual(manifest.assetBytes, 123);
  assert.strictEqual(manifest.sha256, 'a'.repeat(64));
  assert.throws(() => u.cleanManifest({ latestVersion: '3.3.0', downloadUrl: 'javascript:alert(1)' }, '3.2.1'));
  assert.throws(() => u.cleanManifest({ latestVersion: '3.3.0', downloadUrl: 'https://example.com/setup.zip' }, '3.2.1'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-updater-'));
  try {
    const file = path.join(tmp, 'setup.exe');
    fs.writeFileSync(file, 'test-binary');
    const hash = crypto.createHash('sha256').update('test-binary').digest('hex');
    assert.strictEqual(await u.verifyFileSha256(file, hash), true);
    assert.strictEqual(await u.verifyFileSha256(file, 'b'.repeat(64)), false);
    assert.strictEqual(await u.verifyFileSha256(file, 'bad'), false);

    const remote = await u.fetchManifest({
      baseUrl: 'https://updates.example.com', currentVersion: '3.2.1',
      fetchImpl: async (url) => {
        assert.strictEqual(url, 'https://updates.example.com/api/update/manifest');
        return new Response(JSON.stringify({ latestVersion: '3.3.0', downloadUrl: '', releasesUrl: '' }), { status: 200 });
      },
    });
    assert.strictEqual(remote.latestVersion, '3.3.0');
    assert.strictEqual(remote.updateSource, 'remote');

    const calls = [];
    const fallback = await u.fetchManifestWithFallback({
      currentVersion: '3.2.1',
      candidates: [
        { manifestUrl: 'https://updates.example.com/first.json' },
        { manifestUrl: 'https://updates.example.com/first.json' },
        'https://updates.example.com/second.json',
      ],
      fetchImpl: async (url) => {
        calls.push(url);
        if (url.endsWith('first.json')) return new Response('failed', { status: 503 });
        return new Response(JSON.stringify({ latestVersion: '3.4.0', downloadUrl: '', releasesUrl: '' }), { status: 200 });
      },
    });
    assert.strictEqual(fallback.latestVersion, '3.4.0');
    assert.deepStrictEqual(calls, ['https://updates.example.com/first.json', 'https://updates.example.com/second.json']);
    await assert.rejects(() => u.fetchManifestWithFallback({
      candidates: [{ manifestUrl: 'https://updates.example.com/only.json' }],
      fetchImpl: async () => new Response('no', { status: 500 }),
    }), /HTTP 500/);

    await assert.rejects(() => u.fetchManifest({
      manifestUrl: 'http://insecure.example.com/manifest.json', currentVersion: '3.2.1', fetchImpl: async () => new Response('{}'),
    }), /HTTPS/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  const menu = require('../lib/menu');
  assert.deepStrictEqual(menu.COMMANDS, []);
  assert.deepStrictEqual(menu.labelToCommand('🔄 Yangilanishlar'), { cmd: '/yangilanish', arg: '' });
  assert(menu.SETTINGS.flat().includes('🔄 Yangilanishlar'));
  console.log('OK update/version/checksum/menu tests');
}
main().catch((e) => { console.error(e); process.exit(1); });

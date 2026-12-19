const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const sourceRoot = path.resolve(__dirname, '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-release-finalize-'));
try {
  fs.mkdirSync(path.join(root, 'deploy'));
  fs.mkdirSync(path.join(root, 'dist'));
  for (const file of ['package.json', 'update-manifest.json']) fs.copyFileSync(path.join(sourceRoot, file), path.join(root, file));
  fs.copyFileSync(path.join(sourceRoot, 'deploy', 'finalize-release.js'), path.join(root, 'deploy', 'finalize-release.js'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const version = pkg.version;
  assert.strictEqual(pkg.build.files.includes('update-manifest.json'), false, 'EXE ichidagi manifest hash circularligini hosil qiladi');
  const setupName = `Makhsudov-AI-Agent-Setup-${version}.exe`;
  fs.writeFileSync(path.join(root, 'dist', setupName), 'fake setup for test');
  const script = path.join(root, 'deploy', 'finalize-release.js');
  const env = {
    ...process.env,
    GITHUB_REPOSITORY: 'makhsudov-agent/makhsudov-ai-agent',
    RELEASE_TAG: 'v123',
    GITHUB_REF_NAME: 'main',
    DIST_DIR: path.join(root, 'dist'),
  };
  execFileSync(process.execPath, [script], { env, stdio: 'pipe' });
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'update-manifest.json'), 'utf8'));
  assert.strictEqual(manifest.latestVersion, version);
  assert.strictEqual(manifest.manifestUrl, 'https://github.com/makhsudov-agent/makhsudov-ai-agent/releases/latest/download/update-manifest.json');
  assert.strictEqual(manifest.downloadUrl, `https://github.com/makhsudov-agent/makhsudov-ai-agent/releases/download/v123/${setupName}`);
  assert.strictEqual(manifest.releasesUrl, 'https://github.com/makhsudov-agent/makhsudov-ai-agent/releases/tag/v123');
  assert.strictEqual(manifest.assetBytes, Buffer.byteLength('fake setup for test'));
  assert.match(manifest.sha256, /^[0-9a-f]{64}$/);

  delete env.RELEASE_TAG;
  delete env.GITHUB_REF_NAME;
  execFileSync(process.execPath, [script], { env, stdio: 'pipe' });
  const fallback = JSON.parse(fs.readFileSync(path.join(root, 'update-manifest.json'), 'utf8'));
  assert.strictEqual(fallback.downloadUrl, `https://github.com/makhsudov-agent/makhsudov-ai-agent/releases/latest/download/${setupName}`);
  assert.strictEqual(fallback.releasesUrl, 'https://github.com/makhsudov-agent/makhsudov-ai-agent/releases/latest');
  console.log('OK release finalization tests');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

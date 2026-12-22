#!/usr/bin/env node
'use strict';
/**
 * Android APK build'dan keyin update-manifest.json ga `android` bo'limini yozadi.
 *   node deploy/finalize-android.js [APK yo'li]
 * Windows manifest maydonlariga tegmaydi: eski Windows dasturlari `android` bo'limini e'tiborsiz qoldiradi,
 * Android ilova esa shu bo'limdan yangi APK'ni topadi (SHA-256 bilan tekshiradi).
 * Versiya Windows dasturi bilan bir xil (package.json): 4.1.0 -> versionCode 40100.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

function versionCode(v) {
  const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) throw new Error(`Versiya noto'g'ri: ${v}`);
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

const apkName = `Makhsudov-AI-Agent-${version}.apk`;
const apk = path.resolve(process.argv[2] || process.env.APK_PATH || path.join(ROOT, 'dist', 'android', apkName));
if (!fs.existsSync(apk)) {
  console.error(`${apkName} topilmadi: ${apk}\nAvval android/build-release.ps1 ni ishga tushiring.`);
  process.exit(2);
}
const bytes = fs.readFileSync(apk);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

const manifestPath = path.join(ROOT, 'update-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const repo = process.env.GITHUB_REPOSITORY
  || ((manifest.releasesUrl || '').match(/github\.com\/([^/]+\/[^/]+)\//) || [])[1]
  || 'makhsudov-agent/makhsudov-ai-agent';
const tag = process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME || `v${version}`;
const validTag = /^v?\d+(?:\.\d+){0,2}(?:-[0-9A-Za-z.-]+)?$/.test(tag) ? tag : `v${version}`;

manifest.android = {
  versionName: version,
  versionCode: versionCode(version),
  apkUrl: `https://github.com/${repo}/releases/download/${validTag}/${apkName}`,
  sha256,
  size: bytes.length,
  minVersionCode: (manifest.android && manifest.android.minVersionCode) || 0,
  urgent: false,
  releaseDate: new Date().toISOString().slice(0, 10),
  changelog: Array.isArray(manifest.changelog) ? manifest.changelog.slice(0, 8) : [],
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Manifest (android) yangilandi: v${version} (versionCode ${manifest.android.versionCode})`);
console.log(`APK: ${apkName}  ${bytes.length} bayt`);
console.log(`SHA-256: ${sha256}`);
console.log(`Yuklab olish: ${manifest.android.apkUrl}`);
console.log('Keyingi qadam: node server/cloud/build.js && (cd server/cloud && npx wrangler deploy), APK ni GitHub release ga yuklang.');

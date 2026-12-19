#!/usr/bin/env node
'use strict';
/**
 * EXE build'dan keyin update-manifest.json ni to'ldiradi.
 *   node deploy/finalize-release.js
 * GitHub Actions'da GITHUB_REPOSITORY va tag GITHUB_REF_NAME bo'lsa havolalar ham qo'shiladi.
 * Manifest EXE ichiga kirmaydi: hash release'dan keyin ham o'zgarmaydi.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const upgradeDist = path.resolve(process.env.DIST_DIR || path.join(ROOT, 'dist', `upgrade-${version}`));
const setupName = `Makhsudov-AI-Agent-Setup-${version}.exe`;
const dist = fs.existsSync(path.join(upgradeDist, setupName)) ? upgradeDist : path.join(ROOT, 'dist');
const setup = path.join(dist, setupName);
const manifestPath = path.join(ROOT, 'update-manifest.json');
if (!fs.existsSync(setup)) {
  console.error(`${setupName} topilmadi: ${setup}\nAvval Windows build-ni bajaring.`);
  process.exit(2);
}
const bytes = fs.readFileSync(setup);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const repo = process.env.GITHUB_REPOSITORY || '';
// workflow_dispatch'da GITHUB_REF_NAME branch nomini qaytaradi. Workflow
// RELEASE_TAG'ni aniq berib, shu tag bilan release ochadi.
const tag = process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME || '';
const validTag = /^v?\d+(?:\.\d+){0,2}(?:-[0-9A-Za-z.-]+)?$/.test(tag);
if (repo) {
  // Har bir yangi tag uchun manifest latest release'ga ko'rsatishi kerak.
  // Eski tag-specific manifestUrl qoldirilsa, users eski versiyada qolib ketadi.
  manifest.manifestUrl = `https://github.com/${repo}/releases/latest/download/update-manifest.json`;
  if (validTag) {
    manifest.downloadUrl = `https://github.com/${repo}/releases/download/${tag}/${setupName}`;
    manifest.releasesUrl = `https://github.com/${repo}/releases/tag/${tag}`;
  } else {
    // Lokal/manual chaqiruvda tag bo'lmasa ham versionli latest asset'dan foydalanamiz.
    manifest.downloadUrl = `https://github.com/${repo}/releases/latest/download/${setupName}`;
    manifest.releasesUrl = `https://github.com/${repo}/releases/latest`;
  }
}
Object.assign(manifest, {
  latestVersion: version,
  currentVersion: version,
  releaseName: `Makhsudov AI Agent ${version}`,
  releaseDate: new Date().toISOString().slice(0, 10),
  assetBytes: bytes.length,
  assetSize: `${(bytes.length / 1024 / 1024).toFixed(1)} MB`,
  sha256,
});
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Manifest updated: v${version}`);
console.log(`EXE: ${setupName}`);
console.log(`Bytes: ${bytes.length}`);
console.log(`SHA-256: ${sha256}`);
if (manifest.downloadUrl) console.log(`Download: ${manifest.downloadUrl}`);

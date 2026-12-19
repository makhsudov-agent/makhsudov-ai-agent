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
const tag = process.env.GITHUB_REF_NAME || '';
if (repo && /^v?\d+\.\d+\.\d+/.test(tag)) {
  if (!manifest.downloadUrl) manifest.downloadUrl = `https://github.com/${repo}/releases/download/${tag}/${setupName}`;
  if (!manifest.releasesUrl) manifest.releasesUrl = `https://github.com/${repo}/releases/tag/${tag}`;
}
Object.assign(manifest, {
  latestVersion: version,
  currentVersion: version,
  releaseName: manifest.releaseName || `Makhsudov AI Agent ${version}`,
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

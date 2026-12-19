#!/usr/bin/env node
'use strict';
/**
 * Foydalanuvchilarga (masalan Telegram orqali) yuboriladigan ZIP: dist/Makhsudov-AI-Agent-<versiya>.zip
 *
 *   npm run build:win            (avval setup.exe yig'iladi)
 *   node deploy/make-release-zip.js
 *
 * ZIP ichida faqat ikkita fayl: setup.exe va O'QING.txt. Tokenlar, kalitlar va sozlamalar setup.exe'ga
 * kirmaydi (package.json build.files ularni chiqarib tashlaydi); bu skript buni o'rnatuvchi ichidagi
 * app.asar va bot fayllarini sir qoliplariga tekshirib yana bir bor tasdiqlaydi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { SECRET } = require('./make-package');

const ROOT = path.resolve(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const dist = path.resolve(process.env.DIST_DIR || path.join(ROOT, 'dist'));
const setupName = `Makhsudov-AI-Agent-Setup-${version}.exe`;
const setup = path.join(dist, setupName);
const unpacked = path.join(dist, 'win-unpacked', 'resources');

function fail(msg) { console.error(msg); process.exit(2); }

if (!fs.existsSync(setup)) fail(`${setupName} topilmadi. Avval: npm run build:win`);

// O'rnatuvchiga kirgan fayllarni sirlarga tekshirish (win-unpacked = setup.exe ichidagi aynan o'sha fayllar)
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, out); } else out.push(p);
  }
  return out;
}
const hits = [];
const forbidden = [/[\\/]\.env$/, /\.session(-journal)?$/, /[\\/]bot[\\/]data[\\/]/, /[\\/]state\.json$/, /[\\/]history\.json$/, /\.admin-token\.txt$/];
if (fs.existsSync(unpacked)) {
  const files = walk(unpacked).filter((f) => !/\.(png|jpe?g|gif|ico|webp|woff2?|mp3|wav|ogg|zip|pdf|node|dll|exe|pak|dat|bin)$/i.test(f));
  for (const f of files) {
    if (forbidden.some((re) => re.test(f))) { hits.push(`${path.relative(unpacked, f)}: shaxsiy fayl`); continue; }
    if (f.endsWith('app.asar')) continue;
    if (fs.statSync(f).size > 5 * 1024 * 1024) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const [name, re] of SECRET) if (re.test(text)) hits.push(`${path.relative(unpacked, f)}: ${name}ga o'xshash qator`);
  }
  const asar = path.join(unpacked, 'app.asar');
  if (fs.existsSync(asar)) {
    const buf = fs.readFileSync(asar).toString('latin1');
    for (const [name, re] of SECRET) if (re.test(buf)) hits.push(`app.asar: ${name}ga o'xshash qator`);
    if (/"\.env":\{/.test(buf)) hits.push('app.asar: .env fayli bor');
  }
} else {
  fail('dist/win-unpacked topilmadi: setup.exe ichini tekshirib bo\'lmaydi. Avval: npm run build:win');
}
if (hits.length) {
  console.error('ZIP yaratilmadi: o\'rnatuvchida shaxsiy ma\'lumotga o\'xshash narsa bor:');
  for (const h of hits) console.error('  - ' + h);
  process.exit(2);
}

// ZIP: vaqtinchalik papkada ikkita fayl, keyin Windows tar (bsdtar) bilan siqish
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-release-'));
fs.copyFileSync(setup, path.join(stage, setupName));
const readme = fs.readFileSync(path.join(__dirname, 'OQING.txt'), 'utf8').replace(/\r?\n/g, '\r\n');
fs.writeFileSync(path.join(stage, "O'QING.txt"), '\ufeff' + readme, 'utf8');
const zip = path.join(dist, `Makhsudov-AI-Agent-${version}.zip`);
try { fs.unlinkSync(zip); } catch { /* yo'q */ }
const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
execFileSync(tar, ['-a', '-c', '-f', zip, setupName, "O'QING.txt"], { cwd: stage, stdio: 'inherit' });
fs.rmSync(stage, { recursive: true, force: true });

const mb = (fs.statSync(zip).size / 1024 / 1024).toFixed(1);
console.log(`Tayyor: ${path.relative(ROOT, zip)} (${mb} MB)`);
console.log(`Ichida: ${setupName}, O'QING.txt. Tokenlar, kalitlar va sozlamalar yo'q.`);
if (Number(mb) > 50) console.log('Eslatma: Telegram bot orqali 50 MB dan katta fayl yuborilmaydi, lekin oddiy Telegram chatida 2 GB gacha yuborish mumkin.');

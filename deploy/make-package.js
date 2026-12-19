#!/usr/bin/env node
'use strict';
/**
 * Boshqa odamga berish uchun tarqatma paket: dist/makhsudov-ai-agent-manba-<versiya>.zip
 *
 *   node deploy/make-package.js
 *
 * Paketga faqat .gitignore ruxsat bergan fayllar kiradi (git ls-files). Sizning bot tokeningiz, kalitlaringiz,
 * Telegram sessiyalari, suhbatlar, loyihalar va sozlamalaringiz KIRMAYDI. Qo'shimcha himoya: har bir fayl sir
 * qoliplariga tekshiriladi; topilsa paket yaratilmaydi.
 * Oluvchi zip'ni ochadi va ORNATISH.bat (Windows) yoki deploy/server-setup.sh (Linux server) ni ishga tushiradi.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const NEVER = [/^bot\/(state|history)\.json$/, /^bot\/data\//, /^bot\/logs\//, /(^|\/)\.env$/, /\.session(-journal)?$/, /^\.claude\/settings\.local\.json$/, /^dist\//, /^projects\//, /^server\/cloud\/(\.admin-token|\.wrangler\/|src\/assets\.generated)/];
const SECRET = [
  ['Telegram bot tokeni', /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}\b/],
  ['Anthropic kaliti', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI kaliti', /\bsk-(proj-)?[A-Za-z0-9]{32,}/],
  ['Google/Gemini kaliti', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Groq kaliti', /\bgsk_[A-Za-z0-9]{40,}/],
  ['OpenRouter kaliti', /\bsk-or-v1-[a-f0-9]{40,}/],
  ['litsenziya kaliti', /\bmk_[A-Za-z0-9_-]{24}\b/],
];
// sinov fayllaridagi soxta qiymatlar va namuna fayllar tekshirilmaydi
const SKIP_SCAN = [/^bot\/test\//, /^server\/admin\/test\.js$/, /\.example$/, /\.(png|jpe?g|gif|ico|webp|woff2?|mp3|wav|ogg|zip|pdf)$/i, /package-lock\.json$/];

function list() {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  return out.toString('utf8').split('\0').filter(Boolean).filter((f) => fs.existsSync(path.join(ROOT, f)) && !NEVER.some((re) => re.test(f)));
}

function scan(files) {
  const hits = [];
  for (const f of files) {
    if (SKIP_SCAN.some((re) => re.test(f))) continue;
    const abs = path.join(ROOT, f);
    if (fs.statSync(abs).size > 5 * 1024 * 1024) continue;
    const text = fs.readFileSync(abs, 'utf8');
    for (const [name, re] of SECRET) if (re.test(text)) hits.push(`${f}: ${name}ga o'xshash qator`);
  }
  return hits;
}

function main() {
  const files = list();
  const hits = scan(files);
  if (hits.length) {
    console.error('Paket yaratilmadi: quyidagi fayllarda sirga o\'xshash qiymat bor. Ularni olib tashlang yoki .gitignore ga qo\'shing:');
    for (const h of hits) console.error('  - ' + h);
    process.exit(2);
  }
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '0.0.0';
  const dist = path.join(ROOT, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const zip = path.join(dist, `makhsudov-ai-agent-manba-${version}.zip`);
  const listFile = path.join(dist, '.files.txt');
  fs.writeFileSync(listFile, files.join('\n') + '\n');
  try { fs.unlinkSync(zip); } catch { /* yo'q */ }
  // Windows 10+ va Linux/macOS dagi tar (bsdtar) zip yarata oladi
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  if (process.platform === 'win32' || /bsdtar/.test(execFileSync(tar, ['--version']).toString())) {
    execFileSync(tar, ['-a', '-c', '-f', zip, '-T', listFile], { cwd: ROOT, stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-q', '-@', zip], { cwd: ROOT, input: files.join('\n') });
  }
  fs.unlinkSync(listFile);
  const mb = (fs.statSync(zip).size / 1024 / 1024).toFixed(1);
  console.log(`Tayyor: ${path.relative(ROOT, zip)} (${files.length} ta fayl, ${mb} MB)`);
  console.log('Ichida yo\'q: bot tokeni, .env, kalitlar, Telegram sessiyalari, sozlamalar, suhbatlar, loyihalar.');
}

if (require.main === module) main();
module.exports = { list, scan, SECRET };

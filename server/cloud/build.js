// Admin sahifa (server/admin/public) va Mini App (server/cloud/app) fayllarini Worker ichiga joylaydi: src/assets.generated.js
// wrangler deploy / dev buni o'zi ishga tushiradi (wrangler.toml [build]).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', 'admin', 'public');
const app = join(here, 'app');
const assets = {};
for (const f of ['index.html', 'admin.js', 'admin.css']) assets[f] = readFileSync(join(pub, f), 'utf8');
for (const f of ['app.html', 'app.js', 'app.css']) assets[f] = readFileSync(join(app, f), 'utf8');
// Desktop va Telegram bot update manifestini shu serverdan oladi. EXE ichidagi manifest emas,
// release'dan keyin EXE hashini o'zgartirmasdan yangilash mumkin bo'lsin.
assets['update-manifest.json'] = readFileSync(join(here, '..', '..', 'update-manifest.json'), 'utf8');
writeFileSync(join(here, 'src', 'assets.generated.js'), `// Avtomatik yaratilgan (node build.js). Qo'lda o'zgartirmang.\nexport const ASSETS = ${JSON.stringify(assets)};\n`);
console.log('assets.generated.js tayyor');

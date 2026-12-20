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
// Bot, standalone admin va Cloudflare Worker bir xil action allowlist'dan foydalanadi.
// JSON manba/root shared papkasida; generated modul Worker bundle'iga qo'shiladi.
const liveActions = JSON.parse(readFileSync(join(here, '..', '..', 'shared', 'live-actions.json'), 'utf8'));
if (!Array.isArray(liveActions.actions) || !liveActions.actions.length || new Set(liveActions.actions).size !== liveActions.actions.length) {
  throw new Error('shared/live-actions.json actions ro\'yxati noto\'g\'ri');
}
writeFileSync(join(here, 'src', 'live-actions.generated.js'), `// Avtomatik yaratilgan (node build.js). Qo'lda o'zgartirmang.\n// Manba: shared/live-actions.json\nexport const LIVE_ACTIONS = new Set(${JSON.stringify(liveActions.actions)});\n`);
console.log('assets.generated.js va live-actions.generated.js tayyor');

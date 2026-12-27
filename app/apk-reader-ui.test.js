'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, 'renderer', 'apk-reader.js'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, 'renderer', 'app.js'), 'utf8');
const preload = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.strictEqual(new Set(ids).size, ids.length, 'HTML ID’lari UNIQUE bo‘lsin');
for (const id of ['view-apk', 'apkChooseBtn', 'apkDropZone', 'apkSessionList', 'apkTabBody', 'apkPreviewModal']) {
  assert(ids.includes(id), `Kerakli ID topilmadi: ${id}`);
}
for (const match of renderer.matchAll(/byId\('([^']+)'\)/g)) {
  assert(ids.includes(match[1]), `Renderer reference HTML'da yo'q: ${match[1]}`);
}
assert(html.includes('data-view="apk"'), 'Navigatsiya APK Reader bo‘limi');
assert(html.includes('href="apk-reader.css"'), 'APK Reader CSS ulangan');
assert(html.includes('src="apk-reader.js"'), 'APK Reader renderer skripti ulangan');
assert(app.includes("switchView('apk')"), 'Command palette APK Reader buyrug‘i');
assert(app.includes("viewName === 'apk'"), 'View aktivatsiya hook’i');
for (const channel of ['apk:choose', 'apk:open', 'apk:list', 'apk:get', 'apk:entry', 'apk:close', 'apk:clear']) {
  assert(main.includes(`'${channel}'`), `Main IPC channel yo'q: ${channel}`);
  assert(preload.includes(`'${channel}'`), `Preload IPC channel yo'q: ${channel}`);
}
assert(!main.includes("apk:install"), 'APK Reader o‘rnatish IPC yaratilmasin');
assert(!main.includes("apk:run"), 'APK Reader ishga tushirish IPC yaratilmasin');
assert(renderer.includes('textContent'), 'APK matnlari xavfsiz textContent orqali ko‘rsatilsin');

console.log('apk-reader-ui: all assertions passed');

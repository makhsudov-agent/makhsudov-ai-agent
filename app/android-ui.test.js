'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, 'renderer', 'android.js'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, 'renderer', 'app.js'), 'utf8');
const preload = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.strictEqual(new Set(ids).size, ids.length, 'HTML ID’lari UNIQUE bo‘lsin');
for (const id of ['view-android', 'androidDropZone', 'androidFileInput', 'androidAppList', 'androidInstallCard', 'androidScreenShell', 'androidCanvas', 'androidAppModal']) {
  assert(ids.includes(id), `Kerakli ID topilmadi: ${id}`);
}
for (const match of renderer.matchAll(/byId\('([^']+)'\)/g)) {
  assert(ids.includes(match[1]), `Renderer reference HTML'da yo'q: ${match[1]}`);
}
assert(html.includes('data-view="android"'), 'Navigatsiya Android bo‘limi');
assert(html.includes('href="android.css"'), 'Android CSS ulangan');
assert(html.includes('src="android.js"'), 'Android renderer skripti ulangan');
assert(html.includes('src="../android-h264.js"'), 'H.264 normalizatori ulangan');
assert(app.includes("switchView('android')"), 'Command palette Android buyrug‘i');
assert(app.includes("viewName === 'android'"), 'View aktivatsiya hook’i');
for (const channel of ['status', 'start', 'stop', 'apps', 'appInfo', 'chooseApk', 'inspect', 'install', 'launch', 'open', 'input', 'back', 'closeStream', 'forceStop', 'uninstall', 'clearData']) {
  assert(main.includes(`'android:${channel}'`), `Main IPC channel yo'q: android:${channel}`);
}
for (const method of ['androidStatus', 'androidStart', 'androidStop', 'androidApps', 'androidAppInfo', 'androidChooseApk', 'androidInspect', 'androidInstall', 'androidLaunch', 'androidOpen', 'androidInput', 'androidBack', 'androidCloseStream', 'androidForceStop', 'androidUninstall', 'androidClearData']) {
  assert(preload.includes(method), `Preload metod yo'q: ${method}`);
}
assert(main.includes('dialog.showMessageBox'), 'APK o‘tqazish native confirmationsiz qolmasin');
assert(main.includes('confirm: androidConfirmInstall'), 'Install confirmation bog‘lanmagan');
assert(!/ipcMain\.handle\('android:/.test(main), 'Android IPC’lari trusted wrapper’siz qolmasin');
assert(renderer.includes('textContent'), 'Android matnlari xavfsiz textContent orqali ko‘rsatilsin');
assert(!renderer.includes('innerHTML'), 'Android renderer innerHTML ishlatmasin');
assert(renderer.includes('VideoDecoder'), 'H.264 WebCodecs dekoderi ulansin');
assert(renderer.includes('annexBToAvcc'), 'Scrcpy Annex-B paketlari AVCC ga aylantirilishi kerak');
assert(renderer.includes('pathForFile'), 'Drag/drop lokal fayl yo‘li olinsin');
assert(packageJson.build.asarUnpack.includes('app/apk/**/*'), 'scrcpy server packaged app’da unpack bo‘lsin');

console.log('android-ui: all assertions passed');

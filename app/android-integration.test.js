'use strict';

/* Real emulator testi: ANDROID_INTEGRATION=1 ANDROID_TEST_PACKAGE=cc.honista.app node app/android-integration.test.js */
const assert = require('assert');
const { AndroidRuntimeService } = require('./android-runtime');

(async () => {
  if (process.env.ANDROID_INTEGRATION !== '1') {
    console.log('android-integration: skipped (ANDROID_INTEGRATION=1 bilan ishga tushiring)');
    return;
  }
  const service = new AndroidRuntimeService();
  let stream = null;
  try {
    await service.ensureStarted();
    const status = await service.status();
    assert.strictEqual(status.ready, true);
    assert(status.api > 0); assert(Array.isArray(status.abis) && status.abis.length > 0);
    const pkg = process.env.ANDROID_TEST_PACKAGE || 'com.android.settings';
    const packages = await service.runAdb(['-s', service.serial, 'shell', 'pm', 'list', 'packages']);
    assert(String(packages).includes(`package:${pkg}`), `${pkg} emulator’da o‘rnatilgan bo‘lsin`);
    const apps = await service.listApps({ details: false });
    assert(apps.some((app) => app.pkg === pkg) || !pkg.startsWith('cc.'), 'Third-party app ro‘yxatga kirsin');

    let packets = 0; let size = null;
    stream = await service.openAppStream(pkg, {
      width: 720, height: 1280,
      onSize: (w, h) => { size = { w, h }; },
      onPacket: () => { packets++; },
    });
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline && packets < 3) await new Promise((resolve) => setTimeout(resolve, 100));
    assert(size && size.w >= 320 && size.h >= 320, 'Android ekran o‘lchami kelsin');
    assert(packets >= 3, 'Real H.264 paketlari kelsin');
    assert.strictEqual((await service.input({ type: 'key', action: 'down', code: 4, repeat: 0, meta: 0 })).ok, true);
    assert.strictEqual((await service.input({ type: 'key', action: 'up', code: 4, repeat: 0, meta: 0 })).ok, true);
    await service.closeStream(); stream = null;

    if (process.env.ANDROID_TEST_APK) {
      const result = await service.installApk(process.env.ANDROID_TEST_APK, { confirm: async () => false });
      assert.strictEqual(result.canceled, true, 'Confirm rad etilganda install qilinmasin');
    }
    console.log('android-integration: all assertions passed', { pkg, packets, size, api: status.api, abis: status.abis });
  } finally {
    if (stream) await service.closeStream().catch(() => {});
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });

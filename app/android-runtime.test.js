'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AndroidRuntimeService, AndroidError, cleanPackageList, publicApkInfo } = require('./android-runtime');
const { problemOf } = require('./android-apk');

(async () => {
  assert.deepStrictEqual(cleanPackageList('package:com.example.one\r\npackage:com.example.one\nnot-a-package\npackage:bad\npackage:com.example.two\n'), ['com.example.one', 'com.example.two']);
  const publicInfo = publicApkInfo({ pkg: 'com.example.one', label: 'Test', permissions: ['a', 'a'], files: ['x'], internal: 'secret' });
  assert.deepStrictEqual(publicInfo.permissions, ['a']);
  assert.strictEqual(publicInfo.internal, undefined);
  assert.strictEqual(publicInfo.size, undefined);

  const armApp = { minSdk: 28, native: true, abis: ['arm64-v8a'], starts: true, needs: false };
  assert.strictEqual(problemOf(armApp, true, { api: 30, abis: ['x86_64', 'arm64-v8a'] }), '');
  assert.match(problemOf(armApp, true, { api: 30, abis: ['x86_64'] }), /protsessor/);
  assert.match(problemOf({ ...armApp, minSdk: 36 }, true, { api: 30, abis: ['arm64-v8a'] }), /yangiroq Android/);
  assert.match(problemOf({ ...armApp, starts: false }, true, { api: 30, abis: ['arm64-v8a'] }), /ochiladigan/);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-runtime-test-'));
  try {
    const avdHome = path.join(root, 'avd'); fs.mkdirSync(path.join(avdHome, 'mk.avd'), { recursive: true });
    fs.writeFileSync(path.join(avdHome, 'mk.avd', 'config.ini'), 'abi.type=x86_64\nhw.cpu.arch=x86_64\n');
    fs.mkdirSync(path.join(avdHome, 'arm.avd'), { recursive: true });
    fs.writeFileSync(path.join(avdHome, 'arm.avd', 'config.ini'), 'abi.type=arm64-v8a\nhw.cpu.arch=arm64\n');
    const service = new AndroidRuntimeService({ sdkRoot: path.join(root, 'missing-sdk'), avdHome, bootTimeout: 1 });
    assert.strictEqual(service.avdName, 'mk', 'x86 host uchun mos AVD tanlanadi');
    assert(service.abis.includes('x86_64'));

    const apk = path.join(root, 'sample.apk'); fs.writeFileSync(apk, Buffer.from('not really an apk'));
    assert.throws(() => service.validateApk('relative.apk'), (error) => error instanceof AndroidError && error.code === 'INVALID_PATH');
    assert.throws(() => service.validateApk(path.join(root, 'sample.txt')), (error) => error.code === 'INVALID_EXTENSION');
    assert.throws(() => service.validateApk(path.join(root, 'missing.apk')), (error) => error.code === 'FILE_NOT_FOUND');
    assert.strictEqual(service.validateApk(apk).size > 0, true);

    const realApk = process.env.ANDROID_TEST_APK;
    if (realApk) {
      const info = await service.inspectApk(realApk);
      assert(info.pkg); assert(info.label); assert.strictEqual(typeof info.problem, 'string');
      assert(info.runtime && Array.isArray(info.runtime.abis));
      assert.strictEqual(info.size, fs.statSync(realApk).size);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }

  console.log('android-runtime: all assertions passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });

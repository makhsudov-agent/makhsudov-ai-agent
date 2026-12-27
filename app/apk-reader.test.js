'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { crc32, parseZip, openZipFile, readEntry, readEntryPrefix } = require('./apk-zip');
const { parseManifest } = require('./apk-manifest');
const {
  ApkReaderService,
  MAX_APK_BYTES,
  inspectApkBuffer,
  inspectApkFile,
  parseDexHeader,
  parseApkSigningBlock,
  publicError,
} = require('./apk-reader');

function makeSigningBlock(pairs) {
  const pairData = pairs.map(({ id, value }) => {
    const data = Buffer.isBuffer(value) ? value : Buffer.from(value || '');
    const header = Buffer.alloc(12);
    header.writeBigUInt64LE(BigInt(4 + data.length), 0);
    header.writeUInt32LE(id, 8);
    return Buffer.concat([header, data]);
  });
  const pairsBuffer = Buffer.concat(pairData);
  const footerSize = BigInt(24 + pairsBuffer.length);
  const first = Buffer.alloc(8); first.writeBigUInt64LE(footerSize, 0);
  const second = Buffer.alloc(8); second.writeBigUInt64LE(footerSize, 0);
  return Buffer.concat([first, pairsBuffer, second, Buffer.from('APK Sig Block 42', 'ascii')]);
}

/** Kichik, deterministic ZIP/APK fixture builder; test uchun tashqi kutubxona kerak emas. */
function makeZip(entries, options = {}) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const item of entries) {
    const name = Buffer.from(item.name, 'utf8');
    const data = Buffer.isBuffer(item.data) ? item.data : Buffer.from(item.data || '');
    const method = item.method === 0 ? 0 : 8;
    const compressed = method === 8 ? zlib.deflateRawSync(data) : data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const localBuffer = Buffer.concat([local, name, compressed]);
    localParts.push(localBuffer);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(Buffer.concat([central, name]));
    localOffset += localBuffer.length;
  }
  const localData = Buffer.concat(localParts);
  const centralData = Buffer.concat(centralParts);
  const signingBlock = options.signingBlock ? makeSigningBlock(options.signingBlock) : Buffer.alloc(0);
  const centralOffset = localData.length + signingBlock.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralData.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([localData, signingBlock, centralData, eocd]);
}

function makeDex() {
  const data = Buffer.alloc(112);
  data.write('dex\n035\0', 0, 'latin1');
  data.writeUInt32LE(112, 32);
  data.writeUInt32LE(112, 36);
  data.writeUInt32LE(0x12345678, 40);
  data.writeUInt32LE(112, 108);
  return data;
}

function makeArsc() {
  const data = Buffer.alloc(12);
  data.writeUInt16LE(0x0002, 0);
  data.writeUInt16LE(12, 2);
  data.writeUInt32LE(12, 4);
  data.writeUInt32LE(1, 8);
  return data;
}

const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="uz.test.reader" android:versionCode="7" android:versionName="1.2">
  <uses-sdk android:minSdkVersion="23" android:targetSdkVersion="35" />
  <uses-permission android:name="android.permission.INTERNET" />
  <application android:label="Test Ilova" android:icon="@mipmap/ic_launcher">
    <activity android:name=".MainActivity" android:exported="true" />
  </application>
</manifest>`;

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const fixtureEntries = () => [
  { name: 'AndroidManifest.xml', data: manifestXml, method: 8 },
  { name: 'classes.dex', data: makeDex(), method: 0 },
  { name: 'resources.arsc', data: makeArsc(), method: 8 },
  { name: 'assets/note.txt', data: 'Salom, APK Reader!', method: 8 },
  { name: 'assets/raw.txt', data: 'raw-text', method: 0 },
  { name: 'assets/icon.png', data: png, method: 0 },
  { name: 'assets/large.bin', data: Buffer.alloc(256 * 1024, 0x5a), method: 8 },
  { name: 'lib/arm64-v8a/libtest.so', data: Buffer.from([1, 2, 3, 4]), method: 0 },
  { name: 'META-INF/TEST.SF', data: 'Signature-Version: 1.0\n', method: 8 },
  { name: 'META-INF/TEST.RSA', data: Buffer.from([0x30, 0x03, 0x02, 0x01, 0x01]), method: 8 },
];

function makeApk(options = {}) {
  return makeZip(fixtureEntries(), {
    signingBlock: options.signingBlock === false ? null : [
      { id: 0x7109871a, value: Buffer.alloc(16, 1) },
      { id: 0xf05368c0, value: Buffer.alloc(16, 2) },
    ],
  });
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-reader-'));
  try {
    const apk = makeApk();
    const summary = inspectApkBuffer(apk, 'reader.apk');
    assert.strictEqual(summary.manifest.packageName, 'uz.test.reader');
    assert.strictEqual(summary.manifest.versionCode, '7');
    assert.strictEqual(summary.manifest.minSdkVersion, '23');
    assert.deepStrictEqual(summary.manifest.permissions, ['android.permission.INTERNET']);
    assert.strictEqual(summary.manifest.components.activities[0].name, '.MainActivity');
    assert.strictEqual(summary.dex.length, 1);
    assert.strictEqual(summary.dex[0].valid, true);
    assert.strictEqual(summary.resources.valid, true);
    assert.strictEqual(summary.resources.packageCount, 1);
    assert.deepStrictEqual(summary.abis, ['arm64-v8a']);
    assert.deepStrictEqual(summary.signature.apkSigningBlock.schemes, ['v2', 'v3']);
    assert.strictEqual(summary.signature.apkSigningBlock.valid, true);
    assert.strictEqual(summary.signature.cryptographicVerification, false);
    assert.strictEqual(summary.stats.entries, fixtureEntries().length);

    const zip = parseZip(apk);
    const smallPrefix = await readEntryPrefix(zip, 'assets/note.txt', 128);
    assert.strictEqual(smallPrefix.complete, true);
    assert.strictEqual(smallPrefix.crcVerified, true);
    assert.strictEqual(smallPrefix.data.toString(), 'Salom, APK Reader!');
    const largePrefix = await readEntryPrefix(zip, 'assets/large.bin', 128);
    assert.strictEqual(largePrefix.data.length, 128);
    assert.strictEqual(largePrefix.truncated, true);
    assert.strictEqual(largePrefix.crcVerified, false);
    assert.strictEqual(largePrefix.data.equals(Buffer.alloc(128, 0x5a)), true);
    assert.strictEqual(readEntry(zip, 'assets/raw.txt', 128).toString(), 'raw-text');

    const service = new ApkReaderService();
    const apkPath = path.join(root, 'reader.apk');
    fs.writeFileSync(apkPath, apk);
    assert.strictEqual(MAX_APK_BYTES, null, '150 MB umumiy APK limiti olib tashlangan bo‘lishi kerak');
    const fdZip = await openZipFile(apkPath);
    try {
      assert.strictEqual(fdZip.entries.length, fixtureEntries().length);
      const streamedManifest = await fdZip.readEntry('AndroidManifest.xml', 1024 * 1024);
      assert(streamedManifest.toString('utf8').includes('uz.test.reader'));
      const streamedPrefix = await fdZip.readEntryPrefix('assets/large.bin', 64);
      assert.strictEqual(streamedPrefix.data.length, 64);
      assert.strictEqual(streamedPrefix.truncated, true);
    } finally {
      await fdZip.close();
    }
    const inspectedFile = await inspectApkFile(apkPath);
    assert.strictEqual(inspectedFile.sourcePath, path.resolve(apkPath));
    assert.deepStrictEqual(inspectedFile.signature.apkSigningBlock.schemes, ['v2', 'v3']);

    // Minimal ZIP64 EOCD test (no 150 MB / 4 GB limit in central dir parser)
    const z64File = path.join(root, 'zip64.apk');
    const baseName = Buffer.from('AndroidManifest.xml', 'utf8');
    const baseData = Buffer.from(manifestXml, 'utf8');
    const baseCrc = crc32(baseData);
    const localH = Buffer.alloc(30);
    localH.writeUInt32LE(0x04034b50, 0); localH.writeUInt16LE(45, 4); localH.writeUInt16LE(0x0800, 6);
    localH.writeUInt16LE(0, 8); localH.writeUInt32LE(baseCrc, 14);
    localH.writeUInt32LE(baseData.length, 18); localH.writeUInt32LE(baseData.length, 22);
    localH.writeUInt16LE(baseName.length, 26);
    const localChunk = Buffer.concat([localH, baseName, baseData]);
    const centralH = Buffer.alloc(46);
    centralH.writeUInt32LE(0x02014b50, 0); centralH.writeUInt16LE(45, 4); centralH.writeUInt16LE(45, 6);
    centralH.writeUInt16LE(0x0800, 8); centralH.writeUInt16LE(0, 10); centralH.writeUInt32LE(baseCrc, 16);
    centralH.writeUInt32LE(baseData.length, 20); centralH.writeUInt32LE(baseData.length, 24);
    centralH.writeUInt16LE(baseName.length, 28); centralH.writeUInt32LE(0, 42);
    const centralChunk = Buffer.concat([centralH, baseName]);
    const eocd64Offset = localChunk.length + centralChunk.length;
    const eocd64 = Buffer.alloc(56);
    eocd64.writeUInt32LE(0x06064b50, 0); eocd64.writeBigUInt64LE(44n, 4);
    eocd64.writeUInt16LE(45, 12); eocd64.writeUInt16LE(45, 14);
    eocd64.writeBigUInt64LE(1n, 24); eocd64.writeBigUInt64LE(1n, 32);
    eocd64.writeBigUInt64LE(BigInt(centralChunk.length), 40);
    eocd64.writeBigUInt64LE(BigInt(localChunk.length), 48);
    const loc64 = Buffer.alloc(20);
    loc64.writeUInt32LE(0x07064b50, 0); loc64.writeBigUInt64LE(BigInt(eocd64Offset), 8); loc64.writeUInt32LE(1, 16);
    const eocdStd = Buffer.alloc(22);
    eocdStd.writeUInt32LE(0x06054b50, 0); eocdStd.writeUInt16LE(0xffff, 8); eocdStd.writeUInt16LE(0xffff, 10);
    eocdStd.writeUInt32LE(0xffffffff, 12); eocdStd.writeUInt32LE(0xffffffff, 16);
    fs.writeFileSync(z64File, Buffer.concat([localChunk, centralChunk, eocd64, loc64, eocdStd]));
    const z64Opened = await inspectApkFile(z64File);
    assert.strictEqual(z64Opened.isZip64, true);
    assert.strictEqual(z64Opened.manifest.packageName, 'uz.test.reader');
    const opened = await service.open(apkPath);
    assert.strictEqual(opened.manifest.packageName, 'uz.test.reader');
    const listed = service.list();
    assert.strictEqual(listed.length, 1);
    assert.strictEqual(listed[0].packageName, 'uz.test.reader');
    assert.strictEqual(listed[0].manifest, undefined, 'list IPC lightweight bo‘lishi kerak');
    assert.strictEqual(service.get(opened.id).manifest.packageName, 'uz.test.reader');
    const manifestPreview = await service.entry(opened.id, 'AndroidManifest.xml');
    assert.strictEqual(manifestPreview.kind, 'text');
    assert(manifestPreview.text.includes('uz.test.reader'));
    const textPreview = await service.entry(opened.id, 'assets/note.txt');
    assert.strictEqual(textPreview.text, 'Salom, APK Reader!');
    const imagePreview = await service.entry(opened.id, 'assets/icon.png');
    assert.strictEqual(imagePreview.kind, 'image');
    assert(imagePreview.dataUrl.startsWith('data:image/png;base64,'));
    const binaryPreview = await service.entry(opened.id, 'assets/large.bin');
    assert.strictEqual(binaryPreview.kind, 'binary');
    assert.strictEqual(binaryPreview.hex.length, 256);
    assert.strictEqual(binaryPreview.truncated, true);
    assert.strictEqual(binaryPreview.previewBytes, 128);
    const smallBinary = await service.entry(opened.id, 'lib/arm64-v8a/libtest.so');
    assert.strictEqual(smallBinary.complete, true);
    assert.strictEqual(smallBinary.crcVerified, true);
    assert.strictEqual(service.close(opened.id), true);
    assert.strictEqual(service.list().length, 0);

    const changedPath = path.join(root, 'changed.apk');
    fs.writeFileSync(changedPath, apk);
    const changedService = new ApkReaderService();
    const changed = await changedService.open(changedPath);
    fs.appendFileSync(changedPath, Buffer.from([0]));
    await assert.rejects(() => changedService.entry(changed.id, 'assets/note.txt'), (error) => error.code === 'FILE_CHANGED');

    const damagedCrc = Buffer.from(apk);
    const damagedZip = parseZip(damagedCrc);
    const rawEntry = damagedZip.byName.get('assets/raw.txt');
    damagedCrc[rawEntry.dataOffset] ^= 0xff;
    assert.throws(() => readEntry(parseZip(damagedCrc), 'assets/raw.txt', 128), /CRC/);

    assert.throws(() => parseZip(makeZip([{ name: '../evil.txt', data: 'x', method: 0 }])), (error) => error.code === 'UNSAFE_APK_ENTRY');
    assert.throws(() => inspectApkBuffer(makeZip([{ name: 'assets/a.txt', data: 'x', method: 0 }]), 'missing.apk'), (error) => error.code === 'MISSING_MANIFEST');
    assert.throws(() => parseZip(makeZip([{ name: 'a.txt', data: 'x', method: 0 }, { name: 'a.txt', data: 'y', method: 0 }])), /takrorlangan/);
    assert.throws(() => parseZip(apk.subarray(0, apk.length - 10)), (error) => error.code === 'DAMAGED_APK');
    assert.throws(() => parseManifest(Buffer.from('<!DOCTYPE manifest><manifest package="uz.test.reader" />')), (error) => error.code === 'UNSAFE_MANIFEST');
    assert.strictEqual(parseDexHeader(Buffer.alloc(112), 'classes.dex').valid, false);

    const badSigning = Buffer.from(apk);
    const badSigningZip = parseZip(badSigning);
    badSigning.writeBigUInt64LE(0n, badSigningZip.centralOffset - 24);
    const badBlock = parseApkSigningBlock(badSigning, badSigningZip.centralOffset);
    assert.strictEqual(badBlock.present, true);
    assert.strictEqual(badBlock.valid, false);
    assert(badBlock.error);
    assert.deepStrictEqual(publicError(new Error('sir')), { ok: false, error: 'APK o‘qish jarayonida kutilmagan xato yuz berdi.' });

    const realApkPath = process.env.APK_READER_TEST_APK;
    if (realApkPath) {
      assert(fs.existsSync(realApkPath), 'APK_READER_TEST_APK yo‘li topilmadi');
      const realService = new ApkReaderService();
      const real = await realService.open(realApkPath);
      assert(real.manifest.packageName);
      assert(real.dex.length > 0);
      assert(real.dex.every((item) => item.valid));
      assert.strictEqual(typeof real.signature.apkSigningBlock.valid, 'boolean');
      const realManifest = await realService.entry(real.id, 'AndroidManifest.xml');
      assert.strictEqual(realManifest.kind, 'text');
      assert(realManifest.text.includes(real.manifest.packageName));
      realService.clear();
    }

    console.log('apk-reader: all assertions passed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });

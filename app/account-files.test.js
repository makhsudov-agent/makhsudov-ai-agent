'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stageAccountUpload, sweepRelay, MAX_ACCOUNT_UPLOAD_BYTES, stageAccountFile, releaseAccountFile, stageAccountData, stageAccountAudio, readAccountFile, relayDirectory, decodeAccountMedia, MAX_ACCOUNT_FILE_BYTES, MAX_ACCOUNT_AUDIO_BYTES } = require('./account-files');

(async () => {
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'account-files-'));
try {
  const data = path.join(root, 'data');
  const source = path.join(root, 'photo.jpg');
  fs.writeFileSync(source, Buffer.from('fake-image'));
  const staged = stageAccountFile(source, data);
  assert.strictEqual(staged.name, 'photo.jpg');
  assert.strictEqual(fs.readFileSync(staged.file, 'utf8'), 'fake-image');
  assert(relayDirectory(data) === path.dirname(staged.file));
  assert.throws(() => releaseAccountFile(source, data), /ruxsat etilmagan/);
  assert.strictEqual(fs.existsSync(source), true, "relaydan tashqari fayl o'chirilmaydi");
  releaseAccountFile(staged.file, data);
  assert.strictEqual(fs.existsSync(staged.file), false);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const studio = stageAccountData(png, data);
  assert.strictEqual(studio.size > 0, true);
  assert.strictEqual(readAccountFile(studio.file, data).dataUrl.startsWith('data:image/png;base64,'), true);
  assert.throws(() => stageAccountData('data:text/html;base64,PHNjcmlwdD4=', data), /PNG/);
  assert.throws(() => readAccountFile(source, data), /ruxsat etilmagan/);
  const manual = path.join(relayDirectory(data), 'manual.txt');
  fs.writeFileSync(manual, 'not staged');
  assert.throws(() => readAccountFile(manual, data), /ruxsat etilmagan/);
  assert.throws(() => releaseAccountFile(manual, data), /ruxsat etilmagan/);
  const linkFile = stageAccountFile(source, data).file;
  fs.rmSync(linkFile);
  try {
    fs.symlinkSync(source, linkFile);
    assert.throws(() => readAccountFile(linkFile, data), /symlink|xavfsiz/);
    assert.throws(() => releaseAccountFile(linkFile, data), /symlink|xavfsiz/);
    assert.strictEqual(fs.readFileSync(source, 'utf8'), 'fake-image');
    fs.rmSync(linkFile);
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
  }
  const webm = `data:audio/webm;base64,${Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]).toString('base64')}`;
  const voice = stageAccountAudio(webm, data);
  assert.strictEqual(voice.kind, 'voice');
  assert.strictEqual(voice.mime, 'audio/webm');
  assert.strictEqual(fs.existsSync(voice.file), true);
  const withCodec = webm.replace('audio/webm;', 'audio/webm;codecs=opus;'); // MediaRecorder aynan shunday beradi
  assert.strictEqual(stageAccountAudio(withCodec, data).mime, 'audio/webm');
  assert.strictEqual(stageAccountAudio(webm.replace('audio/webm;', 'video/webm;codecs=vp8,opus;'), data).kind, 'video_note');
  const ogg = `data:audio/ogg;base64,${Buffer.from('OggS-test-audio').toString('base64')}`;
  const oggVoice = stageAccountAudio(ogg, data);
  assert(readAccountFile(oggVoice.file, data).dataUrl.startsWith('data:audio/ogg;base64,'));
  assert.throws(() => stageAccountAudio('data:audio/webm;base64,ZmFrZQ==', data), /magic byte/);
  assert.throws(() => stageAccountAudio('data:text/html;base64,PHNjcmlwdD4=', data), /audio/);
  const decodedImage = decodeAccountMedia(png);
  assert.strictEqual(decodedImage.extension, '.png');
  assert.strictEqual(decodedImage.mime, 'image/png');
  const mp4Buffer = Buffer.alloc(16);
  mp4Buffer.write('ftyp', 4, 'ascii');
  const decodedVideo = decodeAccountMedia(`data:video/mp4;base64,${mp4Buffer.toString('base64')}`);
  assert.strictEqual(decodedVideo.extension, '.mp4');
  assert.throws(() => decodeAccountMedia('data:application/x-msdownload;base64,TVpZ'), /xavfsiz|format/);
  assert.throws(() => decodeAccountMedia('data:image/png;base64,ZmFrZQ==', data), /Rasm/);
  const tooLargeAudio = `data:audio/ogg;base64,${Buffer.alloc(MAX_ACCOUNT_AUDIO_BYTES + 1).toString('base64')}`;
  assert.throws(() => stageAccountAudio(tooLargeAudio, data), /20 MB/);
  const large = path.join(root, 'large.bin');
  fs.writeFileSync(large, Buffer.alloc(1));
  fs.truncateSync(large, MAX_ACCOUNT_FILE_BYTES + 1);
  assert.throws(() => stageAccountFile(large, data), /50 MB/);
  // Suhbatga yuborish: 50 MB dan katta fayl ham o'tadi, papka/bo'sh/2 GB dan katta fayl o'tmaydi
  const upload = await stageAccountUpload(large, data);
  assert.deepStrictEqual([upload.name, upload.size], ['large.bin', MAX_ACCOUNT_FILE_BYTES + 1]);
  await assert.rejects(stageAccountUpload(root, data), /Papka/);
  const empty = path.join(root, 'empty.txt'); fs.writeFileSync(empty, '');
  await assert.rejects(stageAccountUpload(empty, data), /bo'sh/);
  const stat = fs.promises.stat;
  fs.promises.stat = async (f) => (f === large ? { isDirectory: () => false, isFile: () => true, size: MAX_ACCOUNT_UPLOAD_BYTES + 1 } : stat(f));
  try { await assert.rejects(stageAccountUpload(large, data), /2 GB/); } finally { fs.promises.stat = stat; }
  // Tozalash: faqat eski va shu sessiyada ishlatilmayotgan o'z nusxalarimiz
  const relay = relayDirectory(data), old = new Date(Date.now() - 72 * 3600000);
  const mine = path.join(relay, 'desktop-1700000000000-abc123.jpg'), fresh = path.join(relay, 'desktop-1700000000001-abc123.jpg'), other = path.join(relay, 'telegram-hujjat.jpg');
  for (const f of [mine, fresh, other]) fs.writeFileSync(f, 'x');
  for (const f of [mine, other, upload.file]) fs.utimesSync(f, old, old);
  assert.strictEqual(sweepRelay(data), 1);
  assert.deepStrictEqual([mine, fresh, other, upload.file].map((f) => fs.existsSync(f)), [false, true, true, true]);
  assert.strictEqual(sweepRelay(path.join(root, 'yoq')), 0);
  console.log('account-files: OK');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
})().catch((e) => { console.error(e); process.exit(1); });

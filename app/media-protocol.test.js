'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { cacheDir, parseRange, respond, safeType, saveName } = require('./media-protocol');

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'tgmedia-'));
  try {
    const dir = cacheDir(data);
    fs.mkdirSync(dir, { recursive: true });
    const key = 'a'.repeat(32);
    const body = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
    const put = (k, bytes, size = body.length, mime = 'video/mp4') => {
      fs.writeFileSync(path.join(dir, `${k}.bin`), bytes);
      fs.writeFileSync(path.join(dir, `${k}.json`), JSON.stringify({ size, mime, name: 'x.mp4' }));
    };
    put(key, body);
    const ask = (k, range, method = 'GET') => respond(new Request(`http://m/${k}`, { method, headers: range ? { range } : {} }), data, { stallMs: 400, tickMs: 10 });
    const bytes = async (r) => Buffer.from(await r.arrayBuffer());

    let r = ask(key);
    assert.strictEqual(r.status, 200);
    assert.ok((await bytes(r)).equals(body));
    r = ask(key, 'bytes=10-19');
    assert.strictEqual(r.status, 206);
    assert.strictEqual(r.headers.get('content-range'), 'bytes 10-19/1000');
    assert.ok((await bytes(r)).equals(body.subarray(10, 20)));
    assert.strictEqual(ask(key, 'bytes=5000-').status, 416);
    assert.strictEqual(ask(key, null, 'POST').status, 404);
    for (const bad of ['b'.repeat(32), '..%2f..%2fsecret', 'A'.repeat(32), '']) assert.strictEqual(ask(bad).status, 404, bad);
    const gated = respond(new Request(`http://m/${key}`), data, { allowKey: () => false });
    assert.strictEqual(gated.status, 404, 'allowKey rad etgan kalit ochilmasligi kerak');

    // Sahifa kodi faqat stiker baytlarini o'qiy oladi
    assert.strictEqual(ask(key).headers.get('access-control-allow-origin'), null);
    const tgs = 'e'.repeat(32);
    put(tgs, body, body.length, 'application/x-tgsticker');
    assert.strictEqual(ask(tgs).headers.get('access-control-allow-origin'), '*');

    // Yuklanayotgan fayl: qolgan baytlar kelishini kutadi
    const live = 'c'.repeat(32);
    put(live, body.subarray(0, 300));
    r = ask(live, 'bytes=0-');
    setTimeout(() => fs.appendFileSync(path.join(dir, `${live}.bin`), body.subarray(300)), 60);
    assert.ok((await bytes(r)).equals(body), 'oqim to\'liq kelishi kerak');
    // Uzoq joyi so'ralganda fayl o'sib turgan bo'lsa, kutish vaqti qaytadan boshlanadi (400 ms dan uzoq, xatosiz)
    const slow = 'f'.repeat(32);
    put(slow, body.subarray(0, 100));
    r = ask(slow, 'bytes=900-999');
    let at = 100;
    const drip = setInterval(() => { fs.appendFileSync(path.join(dir, `${slow}.bin`), body.subarray(at, at + 100)); at += 100; if (at >= 1000) clearInterval(drip); }, 90);
    assert.ok((await bytes(r)).equals(body.subarray(900)), 'sekin, lekin kelayotgan fayl uzilmasligi kerak');
    // To'xtab qolgan yuklash abadiy kutmaydi
    const dead = 'd'.repeat(32);
    put(dead, body.subarray(0, 10));
    await assert.rejects(bytes(ask(dead)));

    assert.deepStrictEqual(parseRange('bytes=-5', 100), [95, 99]);
    assert.strictEqual(parseRange('bytes=-', 100), false);
    assert.strictEqual(parseRange(null, 100), null);
    assert.strictEqual(safeType('text/html'), 'application/octet-stream');
    assert.strictEqual(safeType('image/svg+xml'), 'application/octet-stream');
    assert.strictEqual(safeType('video/quicktime'), 'video/mp4');
    assert.strictEqual(saveName('..\\..\\a:b.mp4'), 'a_b.mp4');
    console.log('media-protocol.test: OK');
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });

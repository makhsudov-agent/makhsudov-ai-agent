'use strict';

const assert = require('assert');
const { encode, videoParser, deviceParser, cut, even } = require('./android-stream');

function videoHeader(flags, pts, size) {
  const b = Buffer.alloc(12);
  const high = Math.floor(pts / 0x100000000);
  b.writeUInt32BE(high & 0x1fffffff, 0);
  b[0] |= flags;
  b.writeUInt32BE(pts >>> 0, 4);
  b.writeUInt32BE(size, 8);
  return b;
}

(async () => {
  const size = { width: 720, height: 1280 };
  const touch = encode({ type: 'touch', action: 'down', x: 10, y: 20 }, size);
  assert.strictEqual(touch.length, 32);
  assert.strictEqual(touch[0], 2); assert.strictEqual(touch[1], 0);
  assert.strictEqual(touch.readInt32BE(10), 10); assert.strictEqual(touch.readInt32BE(14), 20);
  assert.strictEqual(encode({ type: 'touch', action: 'unknown', x: 1, y: 2 }, size), null);
  const key = encode({ type: 'key', action: 'down', code: 66, repeat: 0, meta: 0 }, size);
  assert.strictEqual(key.length, 14); assert.strictEqual(key.readUInt32BE(2), 66);
  assert.strictEqual(encode({ type: 'key', action: 'down', code: 0 }, size), null);
  assert.strictEqual(encode({ type: 'text', text: 'Salom' }, size)[0], 1, 'ASCII matn to‘g‘ridan-to‘g‘ri kiritiladi');
  assert.strictEqual(encode({ type: 'text', text: 'Salom😀' }, size)[0], 9, 'Unicode matn paste jako keladi');
  assert.strictEqual(encode({ type: 'back' })[0], 4);
  assert.strictEqual(encode({ type: 'unknown' }), null);
  assert.strictEqual(cut('a😀b', 3).toString('utf8'), 'a', 'UTF-8 belgisi o‘rtasidan kesilmaydi');
  assert.strictEqual(even(721), 720); assert.strictEqual(even(1), 320);

  const config = Buffer.from([1, 100, 0, 31, 255, 1, 0, 4, 103, 100, 0, 31]);
  const body = Buffer.from([0, 0, 0, 1, 101, 102]);
  const packets = []; let resolved = null;
  const feed = videoParser({ onSize: (w, h) => { resolved = { w, h }; }, onPacket: (packet) => packets.push(packet) });
  const stream = Buffer.concat([
    Buffer.from([0]), Buffer.from('h264', 'ascii'),
    videoHeader(0x40, 1000, config.length), config,
    Buffer.from([0x80, 0, 0, 0, 0, 0, 2, 208, 0, 0, 5, 0]),
    videoHeader(0x20, 1033333, body.length), body,
  ]);
  for (const byte of stream) feed(Buffer.from([byte]));
  assert.deepStrictEqual(resolved, { w: 720, h: 1280 });
  assert.strictEqual(packets.length, 2);
  assert.strictEqual(packets[0].config, true); assert.strictEqual(packets[0].data.equals(config), true);
  assert.strictEqual(packets[1].key, true); assert.strictEqual(packets[1].pts, 1033333); assert.strictEqual(packets[1].data.equals(body), true);

  const clips = [];
  const deviceFeed = deviceParser((text) => clips.push(text));
  const text = Buffer.from('Salom', 'utf8');
  const clip = Buffer.alloc(5 + text.length); clip[0] = 0; clip.writeUInt32BE(text.length, 1); text.copy(clip, 5);
  const input = Buffer.alloc(9); input[0] = 1;
  const other = Buffer.alloc(7); other[0] = 2; other.writeUInt16BE(2, 3);
  const deviceStream = Buffer.concat([input, clip, other]);
  for (let at = 0; at < deviceStream.length; at += 3) deviceFeed(deviceStream.subarray(at, at + 3));
  assert.deepStrictEqual(clips, ['Salom']);

  console.log('android-stream: all assertions passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });

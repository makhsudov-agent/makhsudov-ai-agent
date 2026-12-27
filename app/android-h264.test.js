'use strict';

const assert = require('assert');
const { normalizeConfig, codec, annexBNalu, annexBToAvcc } = require('./android-h264');

// Real scrcpy 5.2 konfiguratsiyasidan olingan Annex-B SPS/PPS.
const annexB = Buffer.from('000000016742c0298d680b40a1a42000000300f08846a00000000168ce01a835c8', 'hex');
const normalized = normalizeConfig(annexB);
assert.strictEqual(codec(annexB), 'avc1.42c029');
assert.strictEqual(normalized.codec, 'avc1.42c029');
assert(normalized.description instanceof Uint8Array);
assert.strictEqual(normalized.description[0], 1);
assert.strictEqual(normalized.description[1], 0x42);
assert.strictEqual(normalized.description[2], 0xc0);
assert.strictEqual(normalized.description[3], 0x29);
assert.strictEqual(normalized.description[4], 0xff);
assert.strictEqual(normalized.description[5] & 0x1f, 1);
const units = annexBNalu(annexB);
assert(units.some((unit) => (unit[0] & 0x1f) === 7));
assert(units.some((unit) => (unit[0] & 0x1f) === 8));
const again = normalizeConfig(normalized.description);
assert.strictEqual(again.codec, normalized.codec);
assert.deepStrictEqual(again.description, normalized.description);
assert.strictEqual(normalizeConfig(Buffer.from([1, 100, 0, 31, 255, 225, 0, 0])).codec, 'avc1.64001f');
const avcc = annexBToAvcc(annexB);
assert.strictEqual(avcc.length, annexB.length, 'Bu fixture’da start-code va length-prefix bir xil hajmda');
assert.strictEqual(Buffer.from(avcc).readUInt32BE(0), units[0].length);
assert.strictEqual(Buffer.from(avcc.subarray(4, 4 + units[0].length)).equals(units[0]), true);
const alreadyAvcc = Uint8Array.from([0, 0, 0, 2, 103, 104]);
assert.strictEqual(annexBToAvcc(alreadyAvcc), alreadyAvcc);

console.log('android-h264: all assertions passed');

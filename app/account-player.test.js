'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Core = require('./renderer/account-player-core.js');

assert.strictEqual(Core.safeSource('data:audio/webm;codecs=opus;base64,AAAA'), 'data:audio/webm;codecs=opus;base64,AAAA');
assert.strictEqual(Core.safeSource('tgmedia://m/abc'), 'tgmedia://m/abc');
assert.strictEqual(Core.safeSource('blob:https://example.test/id'), 'blob:https://example.test/id');
assert.strictEqual(Core.safeSource('https://example.test/a.mp3'), 'https://example.test/a.mp3');
for (const bad of ['javascript:alert(1)', 'http://example.test/a.mp3', 'data:image/png;base64,AAAA', '']) {
  assert.strictEqual(Core.safeSource(bad), '', `unsafe source accepted: ${bad}`);
}
assert.strictEqual(Core.formatTime(0), '00:00');
assert.strictEqual(Core.formatTime(65.9), '01:05');
assert.strictEqual(Core.formatTime(3661), '1:01:01');

const lazy = Core.normalizeItem({ id: 'lazy', title: 'Voice', load: async () => ({ src: 'tgmedia://m/lazy' }) });
assert.strictEqual(lazy.src, '');
assert.strictEqual(typeof lazy.load, 'function');
assert.throws(() => Core.normalizeItem({ id: 'bad', src: 'javascript:alert(1)' }), /manbasi/);

const queue = new Core.PlayerQueue({ random: () => 0 });
queue.set([
  { id: 'a', src: 'tgmedia://m/a', title: 'A' },
  { id: 'b', src: 'tgmedia://m/b', title: 'B' },
  { id: 'c', src: 'tgmedia://m/c', title: 'C' },
], 'a');
assert.strictEqual(queue.current().id, 'a');
assert.strictEqual(queue.next().id, 'b');
assert.strictEqual(queue.next(true).id, 'c');
assert.strictEqual(queue.next(true), null, 'repeat off stops at queue end');
queue.setRepeat('all');
assert.strictEqual(queue.next(true).id, 'a', 'repeat all wraps');
queue.setRepeat('one');
assert.strictEqual(queue.next(true).id, 'a', 'repeat one stays on current track');
queue.setRepeat('off');
queue.setShuffle(true);
assert.strictEqual(queue.next().id, 'b', 'shuffle uses injected random source');
queue.setShuffle(false);
assert.strictEqual(queue.previous().id, 'a');
queue.add({ id: 'd', src: 'tgmedia://m/d' });
assert.strictEqual(queue.items.length, 4);
assert.strictEqual(queue.remove('b'), true);
assert.strictEqual(queue.items.some((item) => item.id === 'b'), false);
queue.set([], '');
assert.strictEqual(queue.current(), null);

const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
const playerAt = html.indexOf('id="accountPlayer"');
const accountViewAt = html.indexOf('id="view-account"');
assert(playerAt > accountViewAt, 'global player must be outside the account view panel');
for (const id of ['accountPlayerAudio', 'accountPlayerToggle', 'accountPlayerPrevious', 'accountPlayerNext', 'accountPlayerProgress', 'accountPlayerVolume', 'accountPlayerRate', 'accountPlayerQueue']) {
  assert(html.includes(`id="${id}"`), `missing player control ${id}`);
}
const coreAt = html.indexOf('src="account-player-core.js"');
const playerAtScript = html.indexOf('src="account-player.js"');
const chatAt = html.indexOf('src="account-chat.js"');
assert(coreAt > 0 && playerAtScript > coreAt && chatAt > playerAtScript, 'player scripts must load before account chat');
assert(html.includes('account-player.css'), 'player stylesheet missing');

const media = fs.readFileSync(path.join(__dirname, 'renderer', 'account-media.js'), 'utf8');
assert(media.includes('window.AccountPlayer'), 'AccountMedia must delegate audio to global player');
assert(!media.includes('function paintBar('), 'old competing player bar must be removed');
console.log('account-player: all assertions passed');

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Core = require('./renderer/account-player-core.js');

class FakeElement {
  constructor(id = '') {
    this.id = id; this.hidden = true; this.dataset = {}; this.style = {}; this.children = []; this.listeners = {};
    this.classList = { add() {}, remove() {}, toggle() {} }; this.textContent = ''; this.value = ''; this.disabled = false;
  }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; if (name === 'src') this.src = ''; }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { this.children.push(...children); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  focus() {}
}
class FakeAudio extends FakeElement {
  constructor() { super('accountPlayerAudio'); this.paused = true; this.ended = false; this.duration = 100; this.currentTime = 0; this.volume = 1; this.playbackRate = 1; this.src = ''; }
  load() {}
  async play() { this.paused = false; this.ended = false; }
  pause() { this.paused = true; }
}
const ids = ['accountPlayer', 'accountPlayerToggle', 'accountPlayerToggleFull', 'accountPlayerPrevious', 'accountPlayerNext', 'accountPlayerExpand', 'accountPlayerClose', 'accountPlayerTitle', 'accountPlayerSubtitle', 'accountPlayerFullTitle', 'accountPlayerFullSubtitle', 'accountPlayerFull', 'accountPlayerProgress', 'accountPlayerTime', 'accountPlayerVolume', 'accountPlayerRate', 'accountPlayerShuffle', 'accountPlayerRepeat', 'accountPlayerQueue'];
const elements = new Map(ids.map((id) => [id, new FakeElement(id)]));
const audio = new FakeAudio(); elements.set(audio.id, audio);
const document = { getElementById: (id) => elements.get(id) || null, createElement: () => new FakeElement(), addEventListener() {} };
const window = { AccountPlayerCore: Core, localStorage: { getItem: () => null, setItem() {} }, MediaMetadata: class {}, showToast() {} };
const context = { window, document, navigator: {}, console, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: (fn) => fn(), cancelAnimationFrame() {}, URL, Blob };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-player.js'), 'utf8'), context);

(async () => {
  const player = window.AccountPlayer;
  assert(player, 'AccountPlayer was not initialized');
  const items = [
    { id: 'a', src: 'tgmedia://m/a', title: 'A' },
    { id: 'b', src: 'tgmedia://m/b', title: 'B' },
  ];
  await player.play(items[0], items);
  assert.strictEqual(audio.src, 'tgmedia://m/a');
  assert.strictEqual(audio.paused, false);
  assert.strictEqual(player.getState().items.length, 2);
  assert.strictEqual(elements.get('accountPlayer').hidden, false);
  player.next(); await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(player.getState().current.id, 'b');
  assert.strictEqual(audio.src, 'tgmedia://m/b');
  player.pause(); assert.strictEqual(audio.paused, true);
  player.resume(); await new Promise((resolve) => setImmediate(resolve)); assert.strictEqual(audio.paused, false);
  const sameAudio = audio;
  player.stop(); assert.strictEqual(audio, sameAudio, 'player must reuse one audio element');
  assert.strictEqual(elements.get('accountPlayer').hidden, true);
  console.log('account-player-ui: all assertions passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });

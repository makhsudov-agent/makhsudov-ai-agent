'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class FakeClassList {
  constructor(value = '') { this.values = new Set(String(value).split(/\s+/).filter(Boolean)); }
  add(...names) { for (const name of names) this.values.add(name); }
  contains(name) { return this.values.has(name); }
}
class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.nodeType = 1;
    this.children = [];
    this.childNodes = this.children;
    this.attributes = {};
    this.dataset = {};
    this.style = { values: {}, setProperty(key, value) { this.values[key] = value; } };
    this.classList = new FakeClassList();
    this.parentElement = null;
  }
  set className(value) { this.classList = new FakeClassList(value); }
  get className() { return [...this.classList.values].join(' '); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  replaceChildren(...children) { this.children = this.childNodes = children; for (const child of children) child.parentElement = this; }
  querySelectorAll() { return []; }
  closest() { return null; }
  matches() { return false; }
}

const document = {
  readyState: 'loading',
  addEventListener() {},
  createElementNS: (_ns, tag) => new FakeElement(tag),
  createElement: (tag) => new FakeElement(tag),
};
const window = {};
const context = vm.createContext({ window, document, console, setTimeout, clearTimeout });
vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'icons.js'), 'utf8'), context, { filename: 'icons.js' });
const icons = window.StudioIcons;

assert(icons, 'StudioIcons init bo‘lishi kerak');
assert(icons.glyphs.length >= 60, 'professional glyph to‘plami yetarli bo‘lsin');
for (const [view, [name]] of Object.entries(icons.views)) {
  assert(icons.glyphs.includes(name), `${view} glyph topilmadi: ${name}`);
  assert(!/[\p{Extended_Pictographic}]/u.test(name), `${view} hali emoji ishlatmoqda`);
}
assert.strictEqual(icons.iconName('🚀 Yangilanish'), 'rocket');
assert.strictEqual(icons.iconName('🧠 Ikkinchi miya'), 'brain');
assert.strictEqual(icons.iconName('oddiy matn'), '');

const svg = icons.svg('home');
assert.strictEqual(svg.tagName, 'svg');
assert.strictEqual(svg.attributes.viewBox, '0 0 24 24');
assert.strictEqual(svg.attributes.width, '24', 'SVG fallback eni aniq ko‘rsatilsin');
assert.strictEqual(svg.attributes.height, '24', 'SVG fallback bo‘yi aniq ko‘rsatilsin');
assert.strictEqual(svg.children.length, 3, 'SVG qatlamlari bir xil geometriyada bo‘lsin');
assert(svg.children.every((node) => node.tagName === 'path' && node.attributes.d));

const tile = icons.tileEl('brain', 'big');
assert.strictEqual(tile.children[0].tagName, 'svg');
assert(tile.classList.contains('si-done'));
assert.strictEqual(tile.dataset.icon, 'brain');
assert.strictEqual(tile.style.values['--tile'], '#ff6fae');

const avatar = icons.avatar('jackson', 'Jackson', '#10b981', 'ad-avatar');
assert(avatar.classList.contains('agent-avatar') && avatar.classList.contains('ad-avatar'));
assert.strictEqual(avatar.dataset.agentAvatar, 'jackson');
assert.strictEqual(avatar.children[0].tagName, 'svg', 'agent avatar SVG bo‘lsin');
assert.strictEqual(avatar.style.values['--avatar-c'], '#10b981');
const unsafeAvatar = icons.avatar('jackson', 'Jackson', 'javascript:alert(1)');
assert.strictEqual(unsafeAvatar.dataset.color, '#6366f1', 'avatar rangi sanitizatsiya qilinishi kerak');
const fallbackAvatar = document.createElement('span');
fallbackAvatar.dataset.agentAvatar = 'jackson';
fallbackAvatar.dataset.color = '#10b981';
fallbackAvatar.textContent = 'Ja';
icons.hydrateAvatars({ querySelectorAll: (selector) => selector === '[data-agent-avatar]' ? [fallbackAvatar] : [] });
assert.strictEqual(fallbackAvatar.children[0].tagName, 'svg', 'fallback initial SVG ga aylanishi kerak');

const studioCss = fs.readFileSync(path.join(__dirname, 'renderer', 'studio.css'), 'utf8');
assert(/\.si\s*\{[^}]*width:\s*1em/.test(studioCss), 'Global SVG o‘lchami chegaralanmagan parent’da kattalashmasin');
assert(/\.si-box\s*>\s*\.si\s*\{[^}]*width:\s*100%/.test(studioCss), 'si-box ichidagi SVG to‘liq to‘ldirilsin');
const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
const chat = fs.readFileSync(path.join(__dirname, 'renderer', 'chat.js'), 'utf8');
assert(html.includes('data-raw-emoji'), 'Telegram account raw emoji zone saqlanib qolsin');
assert(html.includes('id="accountDialogList"') && html.includes('data-raw-emoji'), 'Dialog preview raw zone saqlanib qolsin');
assert(chat.includes('cm-body" data-raw-emoji'), 'Chat message body raw emoji zone saqlanib qolsin');
const accountChat = fs.readFileSync(path.join(__dirname, 'renderer', 'account-chat.js'), 'utf8');
assert(accountChat.includes('account-message-text" data-raw-emoji'), 'Account message text raw zone saqlanib qolsin');
assert(accountChat.includes('tg-reactions" data-raw-emoji'), 'Reactions raw zone saqlanib qolsin');

console.log('OK professional SVG icons and raw emoji boundaries');

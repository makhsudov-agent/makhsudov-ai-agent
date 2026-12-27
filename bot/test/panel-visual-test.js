'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'lib', 'panel.html'), 'utf8');
const match = html.match(/<script>([\s\S]*?)<\/script>/);
assert(match, 'panel inline script topilmadi');
new vm.Script(match[1], { filename: 'panel.html:inline.js' });
assert(html.includes('function panelAvatarIcon(key)'), 'SVG avatar helper yo`q');
assert(html.includes("h('div', { class: 'avatar', 'aria-hidden': 'true' }, panelAvatarIcon(a.key))"), 'agent card SVG avatar yo`q');
assert(html.includes("h('div', { class: 'agst-av' }, panelAvatarIcon(a.key))"), 'agent stats SVG avatar yo`q');
assert(html.includes('modalAvatar.appendChild(panelAvatarIcon(key))'), 'agent modal SVG avatar yo`q');
assert(!html.includes("class: 'avatar', 'aria-hidden': 'true', text: a.icon"), 'emoji agent card avatar qolgan');
assert(html.includes('prefers-reduced-motion'), 'web panel reduced-motion qo`ri yo`q');

const start = match[1].indexOf('  var PANEL_AGENT_PATHS');
const end = match[1].indexOf('  var S = null', start);
assert(start >= 0 && end > start, 'avatar helper bloki topilmadi');
const context = vm.createContext({
  document: {
    createElementNS: (_ns, tag) => ({
      tag, attributes: {}, children: [],
      setAttribute(key, value) { this.attributes[key] = String(value); },
      appendChild(child) { this.children.push(child); return child; },
    }),
  },
});
vm.runInContext(`${match[1].slice(start, end)}\nglobalThis.testIcon = panelAvatarIcon('jackson');\nglobalThis.fallbackIcon = panelAvatarIcon('unknown');\nglobalThis.sparkIcon = panelAvatarIcon('spark');`, context);
assert.strictEqual(context.testIcon.tag, 'svg');
assert.strictEqual(context.testIcon.attributes.viewBox, '0 0 24 24');
assert.strictEqual(context.testIcon.children[0].tag, 'path');
assert(context.testIcon.children[0].attributes.d.length > 10);
assert.strictEqual(context.fallbackIcon.children[0].attributes.d, context.sparkIcon.children[0].attributes.d, 'unknown agent spark fallback’dan foydalanisin');

console.log('panel-visual: OK');

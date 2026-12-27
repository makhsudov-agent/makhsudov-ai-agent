'use strict';
/** Chat targetlari: dinamik agent ro'yxati AI bo'lim optgroup'ini o'chirmasligi kerak. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const option = (value, tagName = 'OPTION', parentElement = null) => ({ value, tagName, parentElement, textContent: value });
const all = option('all');
const design = option('design');
const gemini = option('gemini');
const group = { tagName: 'OPTGROUP', options: [design] };
design.parentElement = group;
const select = {
  value: 'all',
  options: [all, design, gemini],
  children: [all, group, gemini],
  replaceChildren(...children) {
    this.children = children;
    this.options = children.flatMap((el) => el.tagName === 'OPTGROUP' ? el.options : [el]);
  },
};
const context = {
  state: { agents: [{ key: 'mark', name: 'Mark', role: 'Dizayner', icon: '🎨', department: 'design' }] },
  $: (selector) => (selector === '#taskTargetAgent' ? select : null),
  document: { createElement: (tag) => option('', tag.toUpperCase()) },
  console,
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'chat.js'), 'utf8'), context);
const Chat = vm.runInContext('Chat', context);
Chat.fillAgents();

assert(select.children.some((el) => el.tagName === 'OPTGROUP'), "AI bo'lim optgroup'i saqlanmadi");
assert(select.options.some((el) => el.value === 'design'), "AI bo'lim targeti yo'qoldi");
assert(select.options.some((el) => el.value === 'mark'), "dinamik agent varianti qo'shilmadi");
assert.strictEqual(select.value, 'all', 'oldingi target saqlanmadi');
const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
for (const id of ['core', 'management', 'reception', 'architecture', 'design', 'engineering', 'quality', 'media', 'cognitive', 'account']) {
  assert(html.includes(`value="${id}"`), `panel target yo'q: ${id}`);
}
console.log('chat-departments: OK');

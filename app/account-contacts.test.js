'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const wait = () => new Promise((resolve) => setTimeout(resolve, 15));

async function main() {
  const sheets = [];
  const fields = new Map();
  const calls = [];
  let confirmations = 0;
  const list = { innerHTML: '' };
  function field(selector, value = '') { const item = { value, checked: false }; fields.set(selector, item); return item; }
  function sheet() {
    const box = {
      open: true, body: { innerHTML: '' }, handlers: {},
      on(type, selector, fn) { this.handlers[selector] = fn; return this; },
      $(selector) {
        if (selector === '[data-contact-list]') return list;
        return fields.get(selector) || null;
      },
      close() { this.open = false; },
    };
    sheets.push(box);
    return box;
  }
  const K = {
    esc: (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    ico: () => '', loading: (text) => text, empty: () => '',
    sheet,
    confirm: async () => { confirmations += 1; return true; },
    tool: async (name, peer, args = {}, write = false) => {
      calls.push({ name, peer, args, write });
      if (name === 'contacts') return { ok: true, items: [{ id: 7, name: 'Ali', first_name: 'Ali', phone: '+998901234567' }] };
      return { ok: true };
    },
  };
  const document = { getElementById: () => ({ addEventListener() {} }) };
  const window = { AccountKit: K };
  const context = { window, document, console, showToast() {}, setTimeout, clearTimeout };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-contacts.js'), 'utf8'), context);

  const box = await window.AccountContacts.open();
  assert.strictEqual(calls[0].name, 'contacts');
  assert.strictEqual(calls[0].write, false);
  assert(list.innerHTML.includes('Ali'));

  field('[data-contact-field="phone"]', '+998 (90) 123-45-67');
  field('[data-contact-field="firstName"]', 'Ali');
  field('[data-contact-field="lastName"]', 'Valiyev');
  field('[data-contact-field="note"]', 'do\'st');
  field('[data-contact-field=note]');
  box.handlers['[data-add-contact]']();
  await wait();
  const add = calls.find((call) => call.name === 'contact_add');
  assert(add && add.write, 'kontakt add write bo‘lishi kerak');
  assert.strictEqual(add.args.firstName, 'Ali');
  assert.strictEqual(confirmations, 1);

  box.handlers['[data-contact-action]']({ dataset: { contactAction: 'delete', contactId: '7' } });
  await wait();
  const remove = calls.find((call) => call.name === 'contact_delete');
  assert(remove && remove.write && remove.peer === '7');
  assert.strictEqual(confirmations, 2);

  box.handlers['[data-contact-action]']({ dataset: { contactAction: 'note', contactId: '7' } });
  const noteBox = sheets.at(-1);
  assert.notStrictEqual(noteBox, box);
  field('[data-note-input]', 'yangi eslatma');
  noteBox.handlers['[data-note-save]']();
  await wait();
  const note = calls.find((call) => call.name === 'contact_note');
  assert(note && note.write && note.peer === '7');
  assert.strictEqual(note.args.note, 'yangi eslatma');
  assert.strictEqual(confirmations, 3);
  console.log('account-contacts.test.js: OK');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

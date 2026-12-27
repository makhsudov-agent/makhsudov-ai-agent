'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const listeners = {}, store = new Map();
const state = { currentPeer: '-200', mode: 'telegram', messages: [] };
let owner = 'primary';
const bridge = {
  S: state, dialog: () => null, isProtected: m => m.protected, dialogs() {}, render() {},
};
const context = {
  window: {
    AccountChat: { accountId: () => owner, bridge },
    AccountKit: { store: {
      get: (k, fallback) => store.get(owner + k) || fallback,
      set: (k, v) => { store.set(owner + k, v); return true; },
    } },
  },
  document: {getElementById(id) {return id === 'btnAccountFavorite' ? {
    addEventListener(ev,fn) {listeners[ev] = fn;}, setAttribute() {},
  } : null;}},
  showToast() {},
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'renderer','account-shelf.js'),'utf8'), context);
const shelf = context.window.AccountShelf;
shelf.load();
listeners.click();
assert(shelf.favorite(-200));
const m = { msg_id: 44, text: 'Not retained', from_name:'Test sender' };
const secret = { msg_id: 45, protected:true };
state.messages = [m, secret];
shelf.toggle(m);
shelf.toggle(secret);
assert(shelf.has(44));
assert(!shelf.has(45));
const items = store.get('primaryshelf.v1').items;
assert.deepEqual(Object.keys(items[0]).sort(), ['at','group','id','peer']);
assert.equal(items.length,1);
owner = 'work';
shelf.load();
assert(!shelf.has(44));
assert(!shelf.favorite(-200));
owner = 'primary';
shelf.load();
assert(shelf.has(44));
shelf.toggle(m);
assert(!shelf.has(44));
state.mode = 'agent';
shelf.toggle(m);
assert(!shelf.has(44));

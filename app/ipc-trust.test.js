'use strict';
const assert = require('assert');
const { createTrustedIpcMain } = require('./ipc-trust');

const handlers = new Map();
const ipcMain = { handle(name, handler) { handlers.set(name, handler); } };
let trusted = false;
const trustedIpc = createTrustedIpcMain(ipcMain, () => trusted);
let calls = 0;
trustedIpc.handle('example', (event, value) => { calls += 1; return { ok: true, value, event }; });
const handler = handlers.get('example');
assert(handler, "handler ro'yxatdan o'tdi");

const denied = handler({ sender: 'other' }, 42);
assert.strictEqual(denied.ok, false);
assert.strictEqual(calls, 0, 'untrusted sender handler ichida ishlamasin');

trusted = true;
const event = { sender: 'main' };
const allowed = handler(event, 42);
assert.strictEqual(allowed.ok, true);
assert.strictEqual(allowed.value, 42);
assert.strictEqual(allowed.event, event);
assert.strictEqual(calls, 1);
assert.throws(() => createTrustedIpcMain(null, () => true), /ipcMain/);
assert.throws(() => createTrustedIpcMain(ipcMain, null), /isTrustedSender/);
console.log('ipc-trust: all assertions passed');

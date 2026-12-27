'use strict';
const assert = require('assert');
const { createDpapiStore } = require('../lib/dpapi-store');

const calls = [];
const store = createDpapiStore({
  platform: 'win32',
  spawnSyncFn(command, args, options) {
    calls.push({ command, args, options });
    const operation = args[args.length - 1];
    const output = operation === 'protect' ? 'Y2lwaGVydGV4dA==' : 'cGxhaW50ZXh0';
    return { status: 0, stdout: output, stderr: '' };
  },
});
assert.strictEqual(store.available, true);
const encrypted = store.protect('dummy plaintext');
assert.strictEqual(encrypted, 'Y2lwaGVydGV4dA==');
assert.strictEqual(calls[0].options.input, Buffer.from('dummy plaintext').toString('base64'));
assert(!calls[0].args.some((arg) => arg.includes('dummy plaintext')), 'plaintext must not be in argv');
assert.strictEqual(store.unprotect(encrypted), 'plaintext');
assert.strictEqual(calls[1].options.input, encrypted, 'ciphertext must not be base64-encoded twice');

const unavailable = createDpapiStore({ platform: 'linux' });
assert.strictEqual(unavailable.available, false);
console.log('dpapi-store-test: all assertions passed');

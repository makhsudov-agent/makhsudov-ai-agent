const assert = require('assert');
const {
  ACCOUNT_2FA_SIGNAL,
  MAX_ACCOUNT_2FA_PASSWORD_LENGTH,
  createAccount2faSignalParser,
  normalizeAccount2faPassword,
} = require('./account-auth');

let requests = 0;
const parse = createAccount2faSignalParser(() => { requests += 1; });
parse('ordinary output without a marker');
parse(ACCOUNT_2FA_SIGNAL.slice(0, 8));
assert.strictEqual(requests, 0, 'A partial marker must not request a password');
parse(ACCOUNT_2FA_SIGNAL.slice(8) + '\n');
assert.strictEqual(requests, 1, 'A split marker should be recognized once');
parse('another line\n' + ACCOUNT_2FA_SIGNAL + '\n');
assert.strictEqual(requests, 2, 'A later genuine 2FA request is allowed');

assert.strictEqual(normalizeAccount2faPassword('  p@ss word  '), '  p@ss word  ');
assert.strictEqual(normalizeAccount2faPassword('пароль'), 'пароль');
for (const value of ['', 'two\nlines', 'two\rlines', 'bad\0value', 'x'.repeat(MAX_ACCOUNT_2FA_PASSWORD_LENGTH + 1), null, 42]) {
  assert.throws(() => normalizeAccount2faPassword(value), /2FA paroli/);
}

console.log('account-auth.test.js: all assertions passed');

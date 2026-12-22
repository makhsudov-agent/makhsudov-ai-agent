const assert = require('assert');
const { resolveTarget } = require('../lib/account-agent');

assert.strictEqual(resolveTarget('me').match.id, 'me');
assert.strictEqual(resolveTarget('Saved').match.is_saved, true);
assert.strictEqual(resolveTarget('saqlangan xabarlar').match.name, 'Saqlangan xabarlar');
assert.strictEqual(resolveTarget('123456').match.id, 123456);
assert.strictEqual(resolveTarget('@some_user').match.id, '@some_user');
assert.strictEqual(resolveTarget('@some_user').match.username, 'some_user');
console.log('account-target-test: OK');

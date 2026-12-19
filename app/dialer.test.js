const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeDialerTarget } = require('./dialer');

test("normalizeDialerTarget international va lokal raqamlarni to'g'ri tayyorlaydi", () => {
  assert.equal(normalizeDialerTarget('+998 90 123 45 67'), 'tel:+998901234567');
  assert.equal(normalizeDialerTarget('00998901234567'), 'tel:+998901234567');
  assert.equal(normalizeDialerTarget('(90) 123-45-67'), 'tel:901234567');
});

test("normalizeDialerTarget xavfli yoki noto'g'ri qiymatlarni rad etadi", () => {
  for (const value of ['', 'abc', '+998abc123', 'tel:+998901234567', '+123', 'https://example.com']) {
    assert.equal(normalizeDialerTarget(value), null, value);
  }
});

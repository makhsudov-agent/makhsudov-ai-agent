'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, 'renderer', 'office.js'), 'utf8');
const context = vm.createContext({
  window: {}, console,
  document: { getElementById: () => null },
  requestAnimationFrame: () => 0,
  setInterval: () => 0,
  setTimeout, clearTimeout, clearInterval,
});
vm.runInContext(`${source}\nglobalThis.Office = Office;`, context, { filename: 'office.js' });
const office = context.Office;
assert(office?._helpers, 'office helper export’i mavjud bo’lsin');
const { filterActors, targetFor, durationLabel, timeLabel } = office._helpers;
const rows = [
  { key: 'jackson', name: 'Jackson', role: 'Kod', task: '', working: false },
  { key: 'reception', name: 'Zilola', role: 'Qabulxona', task: 'Salom', working: true },
];
assert.deepStrictEqual(filterActors(rows, 'jackson').map((a) => a.key), ['jackson']);
assert.deepStrictEqual(filterActors(rows, 'salom').map((a) => a.key), ['reception']);
assert.deepStrictEqual(filterActors(rows, '', 'busy').map((a) => a.key), ['reception']);
assert.deepStrictEqual(filterActors(rows, '', 'idle').map((a) => a.key), ['jackson']);
assert.deepStrictEqual(filterActors(rows, 'topilmaydi'), []);
assert.strictEqual(rows.length, 2, 'filter original massivni o’zgartirmasin');
assert.strictEqual(targetFor('kibriddin'), 'all');
assert.strictEqual(targetFor('gemini'), 'all');
assert.strictEqual(targetFor('reception'), 'all');
assert.strictEqual(targetFor('jackson'), 'jackson');
assert.strictEqual(durationLabel(1000, 31000), '30 s');
assert.strictEqual(durationLabel(1000, 61000), '1 daq 0 s');
assert.strictEqual(durationLabel(0, 1000), '');
assert.strictEqual(timeLabel(0), '—');
assert(/\d/.test(timeLabel(1000)));

(async () => {
  const calls = [];
  let refreshes = 0;
  context.apiCall = async (path, method, body) => { calls.push({ path, method, body }); return { ok: true, job: { id: 77 } }; };
  context.window.requestStateRefresh = () => { refreshes++; };
  const empty = await office._helpers.sendOfficeTask('   ');
  assert.strictEqual(empty.ok, false);
  assert.strictEqual(calls.length, 0, 'bo’sh topshiri API’ga yuborilmasin');
  const ok = await office._helpers.sendOfficeTask('  Test vazifa  ', 'jarvis');
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(calls[0].path, '/api/task');
  assert.strictEqual(calls[0].method, 'POST');
  assert.strictEqual(calls[0].body.text, 'Test vazifa');
  assert.strictEqual(calls[0].body.target, 'jarvis');
  assert.strictEqual(refreshes, 1, 'submit’dan so’ng snapshot refresh chaqirilsin');
  context.apiCall = async () => ({ ok: false, error: 'queue_full' });
  const failed = await office._helpers.sendOfficeTask('Test', 'all');
  assert.strictEqual(failed.ok, false);
  assert.strictEqual(failed.error, 'queue_full');
  const tooLong = await office._helpers.sendOfficeTask('x'.repeat(2001));
  assert.strictEqual(tooLong.ok, false);
  console.log('office-model: OK');
})().catch((error) => { console.error(error); process.exitCode = 1; });

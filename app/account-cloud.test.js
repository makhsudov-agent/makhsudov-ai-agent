/* Bulut: bo'laklangan katta fayl ro'yxatda bitta bo'lib chiqishi kerak. Ofis: raqamlar faqat haqiqiy tarixdan. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const load = (file, extra = {}) => {
  const window = { AccountKit: { esc: String, ico: () => '', size: String, store: { get: (_k, d) => d, set() {} } }, ...extra };
  const context = vm.createContext({ window, console, Date, Map, Set, Math, Number, Object, Array, String, document: { getElementById: () => null, createElement: () => ({}) }, localStorage: { getItem: () => null, setItem() {} } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', file), 'utf8'), context);
  return window;
};

{
  const { group } = load('account-cloud.js').AccountCloud;
  const part = (i) => ({ msg_id: i, name: 'arxiv.zip', size: 2000, date: 1, kind: 'fayl', part: { mark: 'aa11', index: i, count: 3, total: '6 KB' } });
  const out = group([part(1), { msg_id: 9, name: 'rasm.jpg', size: 10, date: 2, kind: 'rasm' }, part(2), part(3)]);
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual([...out[0].rows.map((r) => r.msg_id)], [1, 2, 3]);
  assert.strictEqual(out[0].size, 6000);
  assert.strictEqual(out[1].kind, 'rasm');
  assert.strictEqual(group([]).length, 0);
}
{
  const { facts } = load('office-panels.js').OfficePanels, now = new Date().toISOString();
  const f = facts({ history: [
    { status: 'done', endedAt: now, durationMs: 1000, agentsMs: { peter: 600, mark: 0 } },
    { status: 'done', endedAt: '2020-01-06T10:00:00', durationMs: 3000, agentsMs: { peter: 400 } },
    { status: 'error', endedAt: now, agentsMs: {} }, { kind: 'chat', status: 'done', endedAt: now },
  ] });
  assert.strictEqual(f.jobs.length, 3); assert.strictEqual(f.done, 2); assert.strictEqual(f.today, 1); assert.strictEqual(f.median, 3000);
  assert.strictEqual(f.agents.peter.ms, 1000); assert.strictEqual(f.agents.mark, undefined);
  assert.strictEqual(f.heat[0][10], 1); // 2020-01-06 dushanba
  assert.strictEqual(facts(null).done, 0);
}
console.log('account-cloud: OK');

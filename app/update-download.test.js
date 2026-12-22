'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { downloadPackage, packageProblem, packagePath, isDownloaded, busyReason, createUpdateWatch } = require('./update-download');

const DATA = crypto.randomBytes(300000);
const SHA = crypto.createHash('sha256').update(DATA).digest('hex');
const URL_ = 'https://example.com/r/Makhsudov-AI-Agent-Setup-9.9.9.exe';

/** Soxta server: har so'rov uchun qoida (cut: shuncha baytdan keyin uziladi, hang: jim qoladi). */
function server(rules, data = DATA) {
  const log = [];
  const fetchImpl = async (url, { signal, headers }) => {
    const rule = rules[log.length] || {};
    log.push(headers.range || '');
    if (rule.offline) throw new TypeError('fetch failed');
    if (rule.status) return { ok: false, status: rule.status, url, body: null, headers: new Headers() };
    const from = headers.range && !rule.noRange ? Number(/bytes=(\d+)-/.exec(headers.range)[1]) : 0;
    const end = rule.cut ? Math.min(data.length, from + rule.cut) : data.length;
    async function* body() {
      for (let i = from; i < end; i += 20000) yield data.subarray(i, Math.min(end, i + 20000));
      if (rule.hang) await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
      if (rule.cut) throw new Error('ECONNRESET');
    }
    const h = new Headers({ 'content-length': String(data.length - from) });
    if (from) h.set('content-range', `bytes ${from}-${data.length - 1}/${data.length}`);
    return { ok: true, status: from ? 206 : 200, url: 'https://cdn.example.com/x', body: body(), headers: h };
  };
  return { fetchImpl, log };
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-upd-'));
  let n = 0;
  const fresh = () => path.join(root, String(++n));
  const run = (dir, s, extra = {}) => downloadPackage({ dir, version: '9.9.9', url: URL_, sha256: SHA, bytes: DATA.length, fetchImpl: s.fetchImpl, wait: async () => {}, ...extra });
  try {
    // Oddiy yuklash va foizlar
    let dir = fresh(); let s = server([]); const seen = [];
    let r = await run(dir, s, { onProgress: (p) => seen.push(p) });
    assert(fs.readFileSync(r.path).equals(DATA) && !r.reused);
    assert.strictEqual(seen.at(-1).percent, 100);
    assert(seen.slice(0, -1).every((p) => p.percent <= 99 && p.total === DATA.length));
    assert.strictEqual(isDownloaded(dir, { version: '9.9.9', url: URL_, bytes: DATA.length }), true);
    // Ikkinchi marta internetga chiqilmaydi
    s = server([{ offline: true }]);
    assert.strictEqual((await run(dir, s)).reused, true); assert.strictEqual(s.log.length, 0);
    // Buzilgan tayyor fayl qayta yuklanadi
    fs.writeFileSync(r.path, Buffer.alloc(DATA.length)); s = server([]);
    r = await run(dir, s); assert(!r.reused && fs.readFileSync(r.path).equals(DATA));

    // Uzilish va jim qolish: kelgan joyidan davom etadi
    dir = fresh(); s = server([{ cut: 100000 }, { offline: true }, { cut: 60000, hang: true }, {}]);
    const states = [];
    r = await run(dir, s, { stallMs: 60, onProgress: (p) => states.push(p.state) });
    assert(fs.readFileSync(r.path).equals(DATA));
    assert.deepStrictEqual(s.log, ['', 'bytes=100000-', 'bytes=100000-', 'bytes=160000-']);
    assert(states.includes('retry'));

    // Sekin internet: umumiy vaqt stallMs dan uzun bo'lsa ham uzilmaydi
    dir = fresh();
    r = await run(dir, { fetchImpl: async (url) => ({ ok: true, status: 200, url, headers: new Headers({ 'content-length': String(DATA.length) }),
      body: (async function* slow() { for (let i = 0; i < DATA.length; i += 30000) { await new Promise((k) => setTimeout(k, 40)); yield DATA.subarray(i, i + 30000); } }()) }) }, { stallMs: 200, retries: 0 });
    assert(fs.readFileSync(r.path).equals(DATA), '400 ms yuklash 200 ms jimlik chegarasida tugaydi');

    // Server Range'ni bilmasa, boshidan yoziladi
    dir = fresh(); s = server([{ cut: 100000 }, { noRange: true }]);
    assert(fs.readFileSync((await run(dir, s)).path).equals(DATA));

    // Uzoq oflayn: aniq xabar, bo'lak saqlanadi va keyingi safar davom etadi
    dir = fresh(); s = server([{ cut: 100000 }, ...Array(9).fill({ offline: true })]);
    await assert.rejects(run(dir, s, { retries: 2 }), /shu joyidan davom etadi/);
    s = server([]); await run(dir, s); assert.deepStrictEqual(s.log, ['bytes=100000-']);

    // Almashtirilgan fayl: hech qachon tayyor hisoblanmaydi
    dir = fresh(); s = server([], crypto.randomBytes(DATA.length));
    await assert.rejects(run(dir, s), /SHA-256/); assert.deepStrictEqual(fs.readdirSync(dir), []); assert.strictEqual(s.log.length, 2);
    await assert.rejects(run(fresh(), server([], Buffer.concat([DATA, DATA]))), /hajm/);
    dir = fresh(); s = server([{ status: 404 }]);
    await assert.rejects(run(dir, s), /topilmadi/); assert.strictEqual(s.log.length, 1, '404 da qayta urinilmaydi');

    // Eski paketlar tozalanadi, boshqa fayllarga tegilmaydi
    dir = fresh(); fs.mkdirSync(dir);
    for (const f of ['v4.0.0-Makhsudov-AI-Agent-Setup-4.0.0.exe', 'v4.0.0-Makhsudov-AI-Agent-Setup-4.0.0.exe.0123456789ab.part', 'apply-update-helper.ps1', 'Makhsudov-AI-Agent-Setup-3.3.2.exe']) fs.writeFileSync(path.join(dir, f), 'x');
    r = await run(dir, server([]));
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['Makhsudov-AI-Agent-Setup-3.3.2.exe', 'apply-update-helper.ps1', path.basename(r.path)].sort());
    assert.strictEqual(path.dirname(packagePath(dir, { version: '../../x', url: URL_ })), dir);

    for (const bad of [{ url: 'http://a/b.exe' }, { url: 'https://a/b.zip' }, { sha256: 'x' }, { bytes: 1e12 }]) assert(packageProblem({ url: URL_, sha256: SHA, bytes: 1, ...bad }));
    assert.strictEqual(packageProblem({ url: URL_, sha256: SHA, bytes: 1 }), '');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }

  assert.strictEqual(busyReason({ state: null, calls: null }), '');
  assert.strictEqual(busyReason({ state: { current: null, queue: [], call: { active: false } }, calls: { ok: true, call: null } }), '');
  assert(/qo'ng'iro/.test(busyReason({ calls: { ok: true, call: { id: 1, phase: 'active' } } })));
  assert(/2 ta/.test(busyReason({ state: { current: {}, queue: [1, 2] } })));

  // Kuzatuvchi: har versiya bir marta "yangi", xato to'xtatmaydi
  const found = []; const timers = []; let answer = () => { throw new Error('net'); };
  const w = createUpdateWatch({ check: async () => answer(), found: (x, isNew) => found.push([x.latestVersion, isNew]), timer: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clear() {} });
  w.start(); w.start(); assert.strictEqual(timers.length, 1);
  await timers[0][0](); assert.strictEqual(timers.length, 2, 'xatodan keyin ham davom etadi');
  answer = () => ({ hasUpdate: true, latestVersion: '4.5.1' }); await w.tick(); await w.tick();
  answer = () => ({ hasUpdate: true, latestVersion: '4.6.0' }); await w.tick();
  answer = () => ({ hasUpdate: false, latestVersion: '4.6.0' }); await w.tick();
  assert.deepStrictEqual(found, [['4.5.1', true], ['4.5.1', false], ['4.6.0', true]]);
  w.stop(); await timers[1][0](); assert.strictEqual(timers.length, 2);

  console.log('update-download.test.js: barcha tekshiruvlar o\'tdi');
})().catch((e) => { console.error(e); process.exit(1); });

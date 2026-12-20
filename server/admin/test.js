'use strict';
/**
 * Admin server va foydalanish hisoboti sinovi: node server/admin/test.js
 * Vaqtinchalik papkalarda ishlaydi, tarmoqqa chiqmaydi.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-admin-'));
process.env.ADMIN_DATA_DIR = path.join(tmp, 'admin');
const { createServer, addLicense } = require('./server');
const { createUsage, providerOf } = require('../../bot/lib/usage');
const { buildReport, startTelemetry, urlOk } = require('../../bot/lib/telemetry');

let ok = 0;
async function t(name, fn) { await fn(); ok++; console.log('OK   ' + name); }

(async () => {
  const TOKEN = 'admin-token-1234567890';
  const srv = createServer({ token: TOKEN, log: { warn() {} } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const usage = createUsage({ file: path.join(tmp, 'usage.json') });
  try {
    await t('usage: ishlar, tokenlar, provayderlar, xabarlar hisoblanadi', () => {
      usage.recordJob({ status: 'done', costUsd: 0.5, usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 5000 } });
      usage.recordJob({ status: 'error', costUsd: 0.1 });
      usage.recordLlm({ base: 'https://api.groq.com/openai/v1', model: 'llama', usage: { prompt_tokens: 50, completion_tokens: 20 } });
      usage.recordLlm({ provider: 'gemini', ok: false });
      usage.recordMessage({ voice: true }); usage.recordMessage({});
      const s = usage.summary(7);
      assert.strictEqual(s.total.jobs, 2); assert.strictEqual(s.total.done, 1); assert.strictEqual(s.total.failed, 1);
      assert.strictEqual(s.total.tokensIn, 1000); assert.strictEqual(s.total.tokensOut, 200); assert.strictEqual(s.total.cacheRead, 5000);
      assert.strictEqual(s.total.llm.groq.tokensIn, 50); assert.strictEqual(s.total.llm.gemini.errors, 1);
      assert.strictEqual(s.total.messages, 2); assert.strictEqual(s.total.voice, 1);
      assert.strictEqual(providerOf('https://openrouter.ai/api/v1'), 'openrouter');
    });

    await t('hisobot: faqat sonlar, ism standart bo\'yicha yuborilmaydi', () => {
      const r = buildReport({ usage, version: '3.0.0', settings: { founder_name: 'Ali', team_name: 'Jamoa' }, cfg: { LICENSE_KEY: 'k' } });
      assert.strictEqual(r.owner, ''); assert.strictEqual(r.team, '');
      const allowed = new Set(['date', 'jobs', 'done', 'failed', 'costUsd', 'tokensIn', 'tokensOut', 'cacheRead', 'messages', 'voice', 'llmCalls']);
      for (const d of r.days) for (const [k, v] of Object.entries(d)) { assert(allowed.has(k), 'kutilmagan maydon: ' + k); if (k !== 'date') assert.strictEqual(typeof v, 'number'); }
      assert(buildReport({ usage, settings: { founder_name: 'Ali' }, cfg: { TELEMETRY_SHARE_NAME: '1' } }).owner === 'Ali');
    });

    await t('telemetriya: sozlanmagan bo\'lsa yoqilmaydi (standart o\'chiq)', async () => {
      assert.strictEqual(startTelemetry({ cfg: {}, usage }).enabled, false);
      assert.strictEqual(startTelemetry({ cfg: { TELEMETRY: '1', TELEMETRY_URL: 'http://x', LICENSE_KEY: 'k' }, usage }).enabled, false, 'faqat https');
      assert(urlOk('http://127.0.0.1:8899') && urlOk('http://localhost:8899/'), 'shu serverning o\'zi (admin bilan bitta serverda) ruxsat');
      assert(!urlOk('http://127.0.0.1.evil.example') && !urlOk('http://localhost.evil.example'), 'loopback niqobidagi begona manzil rad etiladi');
    });

    const act = { mode: 'full', queue: 1, current: { id: 9, text: 'Sayt yarat TELEGRAM_BOT_TOKEN=123:abc', startedAt: Date.now() - 5000, steps: [{}, {}], agent: 'Jackson' },
      recent: [{ id: 8, text: 'Kalkulyator', status: 'done', startedAt: Date.now() - 90000, endedAt: Date.now() - 60000, durationMs: 30000, costUsd: 0.2, steps: 3, files: 2, project: 'calc' }] };
    await t('hisobot: faoliyat standart bo\'yicha matnsiz; ruxsat bilan vazifa nomi (sirlar yashirilgan)', () => {
      const r = buildReport({ usage, cfg: {}, activity: act, product: 'Aziz AI' });
      assert.strictEqual(r.product, 'Aziz AI');
      assert.strictEqual(r.activity.current.title, ''); assert.strictEqual(r.activity.recent[0].title, ''); assert.strictEqual(r.activity.recent[0].project, '');
      assert.strictEqual(r.activity.current.steps, 2); assert.strictEqual(r.activity.recent[0].status, 'done'); assert.strictEqual(r.activity.shareTasks, false);
      const s = buildReport({ usage, cfg: { TELEMETRY_SHARE_TASKS: '1' }, activity: act });
      assert.strictEqual(s.activity.recent[0].title, 'Kalkulyator');
      assert(s.activity.current.title.startsWith('Sayt yarat') && !s.activity.current.title.includes('123:abc'), s.activity.current.title);
    });

    const lic = addLicense('Sinov mijozi', 'pro');
    await t('admin: hisobot faqat yaroqli litsenziya bilan qabul qilinadi', async () => {
      let sent = null;
      const fakeFetch = async (url, opt) => { sent = { url, opt }; return fetch(base + '/api/report', opt); };
      const tel = startTelemetry({ cfg: { TELEMETRY: '1', TELEMETRY_URL: 'https://admin.example', LICENSE_KEY: lic.key }, usage, version: '3.0.0', fetchImpl: fakeFetch, log: { info() {}, warn() {} } });
      const res = await tel.sendNow(); tel.stop();
      assert.deepStrictEqual(res, { ok: true });
      assert.strictEqual(sent.url, 'https://admin.example/api/report');
      const bad = await fetch(base + '/api/report', { method: 'POST', headers: { authorization: 'Bearer mk_soxta' }, body: '{}' });
      assert.strictEqual(bad.status, 403);
    });

    await t('admin: sahifa va ma\'lumot faqat kirgandan keyin; litsenziya yaratish CSRF himoyali', async () => {
      assert.strictEqual((await fetch(base + '/api/overview')).status, 401);
      assert.strictEqual((await fetch(base + '/?t=notogri', { redirect: 'manual' })).status, 401);
      const login = await fetch(base + '/?t=' + TOKEN, { redirect: 'manual' });
      assert.strictEqual(login.status, 302);
      const cookie = login.headers.get('set-cookie').split(';')[0];
      assert(/HttpOnly/i.test(login.headers.get('set-cookie')));
      const page = await fetch(base + '/', { headers: { cookie } });
      assert.strictEqual(page.status, 200);
      assert(/script-src 'self'/.test(page.headers.get('content-security-policy')));
      const o = await (await fetch(base + '/api/overview', { headers: { cookie } })).json();
      const c = o.customers.find((x) => x.name === 'Sinov mijozi');
      assert(c && c.instances.length === 1, JSON.stringify(o.customers));
      assert.strictEqual(c.instances[0].today.tokensIn, 1000);
      assert.strictEqual(c.instances[0].today.jobs, 2);
      assert(c.instances[0].online && o.totals.online === 1);
      // «bugun» mijozning mahalliy sanasi bo'yicha: UTC+14 mijozda UTC sanasi boshqa kun bo'lsa ham bugungi ishlar ko'rinadi
      const farLic = addLicense('Uzoq mijoz');
      const farDay = new Date(Date.now() + 840 * 60000).toISOString().slice(0, 10);
      const farRep = { v: 1, instanceId: require('crypto').randomUUID(), tz: -840, days: [{ date: farDay, jobs: 7, done: 7, failed: 0, costUsd: 0, tokensIn: 0, tokensOut: 0, cacheRead: 0, messages: 0, voice: 0, llmCalls: 0 }] };
      assert.strictEqual((await fetch(base + '/api/report', { method: 'POST', headers: { authorization: 'Bearer ' + farLic.key }, body: JSON.stringify(farRep) })).status, 200);
      const far = (await (await fetch(base + '/api/overview', { headers: { cookie } })).json()).customers.find((x) => x.name === 'Uzoq mijoz');
      assert.strictEqual(far.instances[0].today.jobs, 7, 'bugun mijozning mahalliy sanasi bo\'yicha');
      // faoliyat lentasi: hozirgi ish birinchi, keyin tugaganlari
      const rep2 = buildReport({ usage, cfg: { LICENSE_KEY: lic.key, TELEMETRY_SHARE_TASKS: '1' }, activity: act, product: 'Aziz AI' });
      assert.strictEqual((await fetch(base + '/api/report', { method: 'POST', headers: { authorization: 'Bearer ' + lic.key }, body: JSON.stringify(rep2) })).status, 200);
      const o2 = await (await fetch(base + '/api/overview', { headers: { cookie } })).json();
      assert.strictEqual(o2.brand, 'Makhsudov AI Agent');
      assert.strictEqual(o2.feed[0].status, 'running'); assert.strictEqual(o2.feed[0].customer, 'Sinov mijozi'); assert.strictEqual(o2.feed[0].agent, 'Jackson');
      assert(o2.feed.some((j) => j.id === 8 && j.title === 'Kalkulyator' && j.durationMs === 30000));
      assert.strictEqual(o2.customers.find((x) => x.name === 'Sinov mijozi').instances[0].product, 'Aziz AI');
      const noCsrf = await fetch(base + '/api/licenses', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{"name":"x"}' });
      assert.strictEqual(noCsrf.status, 403);
      const evil = await fetch(base + '/api/licenses', { method: 'POST', headers: { cookie, 'x-admin': '1', origin: 'https://evil.example' }, body: '{"name":"x"}' });
      assert.strictEqual(evil.status, 403);
      const made = await (await fetch(base + '/api/licenses', { method: 'POST', headers: { cookie, 'x-admin': '1' }, body: '{"name":"Yangi"}' })).json();
      assert(made.ok && made.license.key.startsWith('mk_'));
      const tg = await (await fetch(base + '/api/licenses/toggle', { method: 'POST', headers: { cookie, 'x-admin': '1' }, body: JSON.stringify({ key: made.license.key }) })).json();
      assert.strictEqual(tg.active, false);
      const off = await fetch(base + '/api/report', { method: 'POST', headers: { authorization: 'Bearer ' + made.license.key }, body: '{}' });
      assert.strictEqual(off.status, 403, 'to\'xtatilgan litsenziya');
    });
    console.log(`\nNATIJA: ${ok} ta sinov o'tdi`);
  } catch (e) {
    console.error('XATO:', e.stack || e.message);
    process.exitCode = 1;
  } finally {
    srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})();

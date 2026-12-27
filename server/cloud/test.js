// Bulut admin serverning sinovlari: Worker kodi Node'da, D1 o'rniga node:sqlite bilan (internet va Cloudflare kerak emas).
//   node server/cloud/test.js
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
execFileSync(process.execPath, [join(here, 'build.js')]);
const { default: worker } = await import('./src/worker.js');
const { verifyInitData, mergeFacts, InstanceHub } = await import('./src/accounts.js');
const require = createRequire(import.meta.url);
const { buildReport, startTelemetry } = require('../../bot/lib/telemetry.js');
const { hashPayload } = require('../../bot/lib/live-approval.js');

/** D1 ga o'xshash yupqa qatlam. */
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'));
  const prepare = (sql) => {
    let args = [];
    const s = {
      bind: (...a) => { args = a; return s; },
      first: async () => { const r = db.prepare(sql).get(...args); return r ? { ...r } : null; },
      all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })), success: true }),
      run: async () => { const i = db.prepare(sql).run(...args); return { success: true, meta: { changes: i.changes, last_row_id: Number(i.lastInsertRowid) } }; },
    };
    return s;
  };
  return {
    prepare,
    batch: async (list) => { db.exec('BEGIN'); try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    raw: db,
  };
}

const TOKEN = 'cloud-admin-token-1234567890';
const env = { DB: d1(), ADMIN_TOKEN: TOKEN, BRAND: 'Makhsudov AI Agent' };
const BASE = 'https://ai-agent.example.workers.dev';
const call = (path, init = {}) => worker.fetch(new Request(BASE + path, init), env);
const KEY = 'a'.repeat(64);
const ID = '3f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c11';
const now = Date.now();
const usage = { summary: () => ({ instanceId: ID, since: now - 5 * 864e5, days: [{ date: new Date(now).toISOString().slice(0, 10), jobs: 4, done: 3, failed: 1, costUsd: 0.5, tokensIn: 1000, tokensOut: 500, cacheRead: 0, messages: 7, voice: 0, llmCalls: 3 }], total: { llm: { claude: { calls: 3, errors: 0, tokensIn: 1000, tokensOut: 500 } } } }) };
const act = { mode: 'full', queue: 0, current: { id: 7, text: 'Landing sahifa', startedAt: now - 60000, steps: [{}], agent: 'Jackson' }, recent: [{ id: 6, text: 'Kalkulyator', status: 'done', startedAt: now - 9e5, endedAt: now - 6e5, durationMs: 3e5, costUsd: 0.1, steps: 2, files: 1 }] };
const send = (body, headers = {}) => call('/api/report', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('OK  ', name); } catch (e) { console.log('XATO', name, '\n    ', e.stack); process.exitCode = 1; }
}

let cookie = '';
await t('ochiq sahifa ma\'lumot ko\'rsatmaydi; admin kirishsiz yopiq', async () => {
  const r = await call('/');
  assert.strictEqual(r.status, 200);
  const h = await r.text();
  assert(h.includes('Server ishlayapti') && !h.includes('api/overview'));
  assert.strictEqual((await call('/admin/api/overview')).status, 401);
  const a = await (await call('/admin')).text();
  assert(a.includes('name="token"') && !a.includes('admin.js'), 'kirmagan odamga faqat kirish shakli');
});

await t('hisobot: ro\'yxatdan o\'tishsiz qabul qilinadi; keyin faqat o\'sha kalit bilan', async () => {
  const rep = buildReport({ usage, cfg: { TELEMETRY_SHARE_NAME: '1', TELEMETRY_SHARE_TASKS: '1' }, settings: { founder_name: 'Janob Makhsudov' }, activity: act, product: 'Makhsudov AI Agent', version: '3.0.0' });
  assert.strictEqual((await send(rep)).status, 401, 'kalitsiz rad');
  assert.strictEqual((await send(rep, { 'x-instance-key': KEY })).status, 200);
  assert.strictEqual((await send(rep, { 'x-instance-key': 'b'.repeat(64) })).status, 403, 'boshqa kalit bilan o\'g\'irlab bo\'lmaydi');
  assert.strictEqual((await send({ ...rep, instanceId: 'x' }, { 'x-instance-key': KEY })).status, 400);
  assert.strictEqual((await send(rep, { 'x-instance-key': KEY, authorization: 'Bearer mk_soxta' })).status, 403, 'soxta litsenziya rad');
});

await t('admin: noto\'g\'ri kalit rad, to\'g\'risi bilan kirish (Secure cookie); begona origin 403', async () => {
  const form = (v, origin = BASE) => call('/admin/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin }, body: 'token=' + encodeURIComponent(v) });
  assert.strictEqual((await form('notogri')).status, 401);
  assert.strictEqual((await form(TOKEN, 'https://evil.example')).status, 403);
  const ok = await form(TOKEN);
  assert.strictEqual(ok.status, 303);
  const sc = ok.headers.get('set-cookie');
  assert(/HttpOnly/.test(sc) && /Secure/.test(sc) && /SameSite=Strict/.test(sc));
  cookie = sc.split(';')[0];
  const page = await (await call('/admin', { headers: { cookie } })).text();
  assert(page.includes('<meta name="api-base" content="/admin">') && page.includes('/admin/admin.js'));
});

await t('overview: foydalanuvchi, faoliyat lentasi, statistika', async () => {
  const o = await (await call('/admin/api/overview', { headers: { cookie } })).json();
  assert.strictEqual(o.brand, 'Makhsudov AI Agent');
  assert.strictEqual(o.totals.instances, 1); assert.strictEqual(o.totals.customers, 1);
  const c = o.customers[0];
  assert.strictEqual(c.name, 'Janob Makhsudov'); assert.strictEqual(c.plan, 'litsenziyasiz'); assert.strictEqual(c.keyFull, '');
  assert.strictEqual(c.instances[0].today.jobs, 4); assert.strictEqual(c.instances[0].product, 'Makhsudov AI Agent');
  assert.strictEqual(o.feed[0].status, 'running'); assert.strictEqual(o.feed[0].agent, 'Jackson'); assert.strictEqual(o.feed[0].title, 'Landing sahifa');
  assert(o.feed.some((j) => j.id === 6 && j.title === 'Kalkulyator'));
  assert.strictEqual(o.series.length, 30); assert.strictEqual(o.series[29].tokens, 1500);
});

await t('live approval: metadata-only request, signed binding, atomic consume and success/error result', async () => {
  const { LIVE_ACTIONS } = await import('./src/live-actions.generated.js');
  const sourceRegistry = require('../../shared/live-actions.json');
  assert.deepStrictEqual([...LIVE_ACTIONS], sourceRegistry.actions, 'Cloud generated registry shared manba bilan mos');
  const rid = '4f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c22';
  const payload = { peer: 555, text: 'maxfiy matn' };
  const payloadHash = hashPayload(payload);
  const created = await call('/api/live/request', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
    body: JSON.stringify({ id: rid, instanceId: ID, action: 'account.send', target: 'Dilnoza', payloadHash, ttlMs: 300000 }),
  });
  const createdBody = await created.json();
  assert.strictEqual(created.status, 201, JSON.stringify(createdBody));
  assert(!JSON.stringify(createdBody).includes('maxfiy matn'));
  const poll = async () => (await call('/api/live/poll?instanceId=' + ID, { headers: { 'x-instance-key': KEY } })).json();
  assert.deepStrictEqual((await poll()).requests, []);
  const adminPost = (p, b) => call(p, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-admin': '1', origin: BASE }, body: JSON.stringify(b) });
  const decision = await adminPost('/admin/api/live-requests/decision', { id: rid, decision: 'approved' });
  assert.strictEqual(decision.status, 200, await decision.text());
  assert.strictEqual((await adminPost('/admin/api/live-requests/decision', { id: rid, decision: 'denied' })).status, 409);
  const approved = (await poll()).requests.find((r) => r.id === rid);
  assert(approved && approved.status === 'approved' && approved.token, JSON.stringify(approved));
  assert.strictEqual(approved.payloadHash, payloadHash);
  assert(!JSON.stringify(approved).includes('maxfiy matn'));
  const binding = { id: rid, instanceId: ID, action: 'account.send', payloadHash };
  const consume = (token, extra = {}) => call('/api/live/consume', { method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY }, body: JSON.stringify({ ...binding, token, ...extra }) });
  assert.strictEqual((await consume('bad-token')).status, 403);
  assert.strictEqual((await consume(approved.token, { action: 'live.delete' })).status, 403);
  assert.strictEqual((await consume(approved.token, { payloadHash: '0'.repeat(64) })).status, 403);
  const parallel = await Promise.all([consume(approved.token), consume(approved.token)]);
  assert.deepStrictEqual(parallel.map((r) => r.status).sort((a, b) => a - b), [200, 403], 'parallel consume faqat bir marta bandlaydi');
  assert.strictEqual((await consume(approved.token)).status, 403, 'bir marta ishlatiladigan token');
  const result = (kind, extra = {}) => call('/api/live/result', { method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY }, body: JSON.stringify({ ...binding, token: approved.token, kind, ...extra }) });
  assert.strictEqual((await result('executed', { action: 'live.delete' })).status, 403);
  assert.strictEqual((await result('executed')).status, 200);
  assert.strictEqual((await result('action_failed')).status, 403);

  const rid2 = '5f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c33';
  const payload2 = { peer: 555, text: 'reply', replyTo: 7 };
  const hash2 = hashPayload(payload2);
  const created2 = await call('/api/live/request', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
    body: JSON.stringify({ id: rid2, instanceId: ID, action: 'live.reply', target: 'chat', payloadHash: hash2 }),
  });
  assert.strictEqual(created2.status, 201, await created2.text());
  assert.strictEqual((await adminPost('/admin/api/live-requests/decision', { id: rid2, decision: 'approved' })).status, 200);
  const approved2 = (await poll()).requests.find((r) => r.id === rid2);
  const binding2 = { id: rid2, instanceId: ID, action: 'live.reply', payloadHash: hash2 };
  const consume2 = await call('/api/live/consume', { method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY }, body: JSON.stringify({ ...binding2, token: approved2.token }) });
  assert.strictEqual(consume2.status, 200);
  const errorResult = await call('/api/live/result', { method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY }, body: JSON.stringify({ ...binding2, token: approved2.token, kind: 'action_failed' }) });
  assert.strictEqual(errorResult.status, 200, "reservation'dan keyin xato natija ham yoziladi");
  const overview = await (await call('/admin/api/overview', { headers: { cookie } })).json();
  assert(overview.liveRequests.some((r) => r.id === rid && r.status === 'done'));
  assert(overview.liveRequests.some((r) => r.id === rid2 && r.status === 'error' && r.result === 'action_failed'));
});

await t('litsenziya, hammaga xabar (hisobot javobida keladi), CSRF', async () => {
  const post = (p, b, h = {}) => call(p, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-admin': '1', origin: BASE, ...h }, body: JSON.stringify(b) });
  assert.strictEqual((await post('/admin/api/notice', { text: 'x' }, { origin: 'https://evil.example' })).status, 403);
  assert.strictEqual((await post('/admin/api/notice', { text: 'x' }, { 'x-admin': '' })).status, 403);
  const lic = (await (await post('/admin/api/licenses', { name: 'Makhsudov (asosiy)', plan: 'egasi' })).json()).license;
  assert(/^mk_[A-Za-z0-9_-]{24}$/.test(lic.key));
  const n = await (await post('/admin/api/notice', { text: 'Yangi versiya chiqdi' })).json();
  assert(n.ok && n.notice.id);
  const rep = buildReport({ usage, cfg: { LICENSE_KEY: lic.key }, activity: act });
  const r = await (await send(rep, { 'x-instance-key': KEY, authorization: 'Bearer ' + lic.key })).json();
  assert.strictEqual(r.notice.text, 'Yangi versiya chiqdi');
  const o = await (await call('/admin/api/overview', { headers: { cookie } })).json();
  const mine = o.customers.find((c) => c.name === 'Makhsudov (asosiy)');
  assert(mine && mine.instances.length === 1, 'o\'rnatma litsenziyaga bog\'landi');
  assert.strictEqual(o.totals.customers, 1, 'litsenziyasiz ro\'yxatdan chiqdi');
  await post('/admin/api/licenses/toggle', { key: lic.key });
  assert.strictEqual((await send(rep, { 'x-instance-key': KEY, authorization: 'Bearer ' + lic.key })).status, 403, 'to\'xtatilgan litsenziya');
});

await t('o\'rnatmani o\'chirish; yangi o\'rnatmalar IP bo\'yicha cheklanadi; noto\'g\'ri kirish 10 martadan keyin bloklanadi', async () => {
  const post = (p, b) => call(p, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-admin': '1', origin: BASE }, body: JSON.stringify(b) });
  assert.strictEqual((await post('/admin/api/instances/delete', { id: ID })).status, 200);
  let o = await (await call('/admin/api/overview', { headers: { cookie } })).json();
  assert.strictEqual(o.totals.instances, 0);
  const ip = { 'cf-connecting-ip': '203.0.113.5' };
  let last = 0;
  for (let i = 0; i < 21; i++) {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    last = (await send({ ...buildReport({ usage, cfg: {} }), instanceId: id }, { 'x-instance-key': KEY, ...ip })).status;
  }
  assert.strictEqual(last, 429, '21-chi yangi o\'rnatma bir IP dan rad');
  const form = (v) => call('/admin/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: BASE, 'cf-connecting-ip': '198.51.100.1' }, body: 'token=' + v });
  for (let i = 0; i < 10; i++) assert.strictEqual((await form('xato' + i)).status, 401);
  assert.strictEqual((await form(TOKEN)).status, 429, 'bloklangan IP to\'g\'ri kalit bilan ham kutadi');
});

await t('bot telemetriyasi: o\'rnatma kaliti bilan, litsenziyasiz yuboradi va xabarni bir marta beradi', async () => {
  const env2 = { DB: d1(), ADMIN_TOKEN: TOKEN, BRAND: 'X' };
  const notices = [];
  const tel = startTelemetry({
    cfg: { TELEMETRY: '1', TELEMETRY_URL: BASE }, usage, version: '3.0.0', log: { info() {}, warn() {} },
    fetchImpl: (u, init) => worker.fetch(new Request(u, init), env2), onNotice: (n) => notices.push(n.text),
  });
  assert(tel.enabled);
  assert((await tel.sendNow()).ok);
  await env2.DB.prepare('INSERT INTO meta (k, v) VALUES (?, ?)').bind('notice', JSON.stringify({ id: '1', text: 'Salom', at: 1 })).run();
  await tel.sendNow(); await tel.sendNow();
  tel.stop();
  assert.deepStrictEqual(notices, ['Salom']);
  assert.strictEqual(startTelemetry({ cfg: { TELEMETRY: '0', TELEMETRY_URL: BASE }, usage }).enabled, false, 'TELEMETRY=0 o\'chiradi');
});

// ================================================================ hisoblar, Telegram orqali kirish, Mini App
const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const PUB = Buffer.from(await crypto.subtle.exportKey('raw', kp.publicKey)).toString('hex');
/** Telegram kabi imzolangan initData (sinov kaliti bilan). */
async function initData(botId, user, { authDate = Math.floor(Date.now() / 1000), extra = {} } = {}) {
  const fields = { auth_date: String(authDate), chat_instance: '77', chat_type: 'private', user: JSON.stringify(user), ...extra };
  const dcs = `${botId}:WebAppData\n` + Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const sig = Buffer.from(await crypto.subtle.sign({ name: 'Ed25519' }, kp.privateKey, new TextEncoder().encode(dcs))).toString('base64url');
  return new URLSearchParams({ ...fields, signature: sig, hash: 'f'.repeat(64) }).toString();
}
const BOT = '7000000001';
const OWNER = { id: 5551234, first_name: 'Ali', last_name: 'Valiyev', username: 'ali_v' };
const STRANGER = { id: 999, first_name: 'Begona' };
const IID = '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const IKEY = 'c'.repeat(64);

function fakeHub(envRef) {
  const objs = new Map();
  return {
    objs,
    idFromName: (n) => n,
    get(id) {
      if (!objs.has(id)) {
        const socks = [];
        const ctx = { getWebSockets: () => socks, acceptWebSocket: (x) => socks.push(x), setWebSocketAutoResponse() {} };
        objs.set(id, { hub: new InstanceHub(ctx, envRef), socks });
      }
      const o = objs.get(id);
      return { fetch: (u, init) => o.hub.fetch(u instanceof Request ? u : new Request(u, init)) };
    },
  };
}
const envA = { DB: d1(), ADMIN_TOKEN: TOKEN, BRAND: 'Makhsudov AI Agent', TG_PUBKEY: PUB };
const callA = (path, init = {}) => worker.fetch(new Request(BASE + path, init), envA);
const postA = (path, body, headers = {}) => {
  let payload = body;
  let hs = { ...headers };
  if (path === '/api/login/start' && body && body.botId && body.botId !== 'x') {
    payload = { ...body, ownerId: String(OWNER.id), instanceId: IID };
    hs = { 'x-instance-key': IKEY, ...hs };
  }
  if (path === '/api/login/confirm' && body && body.nonce && body.confirm === undefined) payload = { ...body, confirm: true };
  return callA(path, { method: 'POST', headers: { 'content-type': 'application/json', ...hs }, body: JSON.stringify(payload) });
};
const getA = (path, headers = {}) => {
  let hs = { ...headers };
  if (path.startsWith('/api/login/poll')) {
    if (!path.includes('instanceId=')) path += '&instanceId=' + encodeURIComponent(IID);
    hs = { 'x-instance-key': IKEY, ...hs };
  }
  return callA(path, { headers: hs });
};
const sync = (body) => postA('/api/instance/sync', { instanceId: IID, botId: BOT, ownerTg: String(OWNER.id), ...body }, { 'x-instance-key': IKEY });

// Desktop login start/poll uchun linked instance fixture'i.
async function ensureDesktopLink() {
  await envA.DB.prepare('INSERT OR REPLACE INTO instances (id, key_hash, first_seen, last_seen) VALUES (?, ?, ?, ?)').bind(IID, require('crypto').createHash('sha256').update(IKEY).digest('hex'), now, now).run();
  await envA.DB.prepare("INSERT OR REPLACE INTO links (instance_id, bot_id, owner_tg, tg_id, state, state_at, seen_at, watch_until, linked_at) VALUES (?, ?, ?, NULL, '{}', 1, 1, 0, NULL)").bind(IID, BOT, String(OWNER.id)).run();
}
await ensureDesktopLink();

await t('Telegram imzosi: haqiqiy Telegram namunasi (Ed25519, ishlab chiqarish kaliti) o\'tadi, boshqa bot yoki eskirgani rad', async () => {
  // Telegram imzolagan ochiq namuna (Telegram-Mini-Apps/tma.js, packages/init-data/test/fixtures.ts, MIT)
  const REAL = 'user=%7B%22id%22%3A279058397%2C%22first_name%22%3A%22Vladislav%20%2B%20-%20%3F%20%5C%2F%22%2C%22last_name%22%3A%22Kibenko%22%2C%22username%22%3A%22vdkfrost%22%2C%22language_code%22%3A%22ru%22%2C%22is_premium%22%3Atrue%2C%22allows_write_to_pm%22%3Atrue%2C%22photo_url%22%3A%22https%3A%5C%2F%5C%2Ft.me%5C%2Fi%5C%2Fuserpic%5C%2F320%5C%2F4FPEE4tmP3ATHa57u6MqTDih13LTOiMoKoLDRG4PnSA.svg%22%7D&chat_instance=8134722200314281151&chat_type=private&auth_date=1733584787&signature=zL-ucjNyREiHDE8aihFwpfR9aggP2xiAo3NSpfe-p7IbCisNlDKlo7Kb6G4D0Ao2mBrSgEk4maLSdv6MLIlADQ&hash=2174df5b000556d044f3f020384e879c8efcab55ddea2ced4eb752e93e7080d6';
  const at = 1733584787000 + 5000;
  const ok = await verifyInitData(REAL, '7342037359', {}, { now: at });
  assert(ok.ok && ok.user.id === '279058397', JSON.stringify(ok));
  assert(!(await verifyInitData(REAL, '7342037360', {}, { now: at })).ok, 'boshqa bot');
  assert(!(await verifyInitData(REAL, '7342037359', {}, {})).ok, 'eskirgan');
  assert(!(await verifyInitData(REAL.replace('Kibenko', 'Kibenkx'), '7342037359', {}, { now: at })).ok, 'o\'zgartirilgan');
  assert(!(await verifyInitData(REAL.replace(/&signature=[^&]+/, ''), '7342037359', {}, { now: at })).ok, 'imzosiz');
});

await t('Mini App future timestamps: future auth_date va fact vaqtlari qabul qilinmaydi', async () => {
  const at = Date.now();
  const future = await initData(BOT, OWNER, { authDate: Math.floor(at / 1000) + 120 });
  assert.strictEqual((await verifyInitData(future, BOT, envA, { now: at })).ok, false);
  const facts = mergeFacts([{ id: 'future', text: 'future', created: at + 86400000, updated: at + 86400000 }], [], at);
  assert.strictEqual(facts[0].created, at);
  assert.strictEqual(facts[0].updated, at);
});

await t('Mini App sahifasi: Telegram skripti va ramkasiga ruxsat, boshqasiga yo\'q', async () => {
  const r = await getA('/app');
  assert.strictEqual(r.status, 200);
  const csp = r.headers.get('content-security-policy');
  assert(csp.includes("script-src 'self' https://telegram.org") && csp.includes('frame-ancestors https://web.telegram.org'));
  const h = await r.text();
  assert(h.includes('telegram-web-app.js') && h.includes('/app/app.js'));
  assert.strictEqual((await getA('/app/app.js')).status, 200);
  assert.strictEqual((await getA('/api/me')).status, 401, 'kirmasdan ma\'lumot yo\'q');
});

let appSession = '';
let miniSession = '';
await t('dasturdan kirish: bir martalik kalit -> foydalanuvchi o\'z botida tasdiqlaydi -> dastur sessiyani o\'zi oladi', async () => {
  assert.strictEqual((await postA('/api/login/start', { botId: 'x' })).status, 400);
  const st = await (await postA('/api/login/start', { botId: BOT })).json();
  assert(st.ok && st.nonce.length > 20 && st.url === `${BASE}/app?login=${st.nonce}`);
  assert.strictEqual((await (await getA('/api/login/poll?nonce=' + st.nonce)).json()).status, 'wait');
  // boshqa bot uchun imzo, buzilgan imzo, eskirgan sana: rad
  assert.strictEqual((await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData('7000000002', OWNER) })).status, 403);
  assert.strictEqual((await postA('/api/login/confirm', { nonce: st.nonce, initData: (await initData(BOT, OWNER)).replace('Ali', 'Vali') })).status, 403);
  assert.strictEqual((await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, OWNER, { authDate: Math.floor(Date.now() / 1000) - 7200 }) })).status, 403);
  assert.strictEqual((await postA('/api/login/confirm', { nonce: 'yoq', initData: await initData(BOT, OWNER) })).status, 410);
  const c = await (await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, OWNER) })).json();
  assert(c.ok && c.isNew === true && c.session && c.account.firstName === 'Ali', JSON.stringify(c));
  miniSession = c.session;
  assert.strictEqual((await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, OWNER) })).status, 409, 'kalit bir martalik');
  const p = await (await getA('/api/login/poll?nonce=' + st.nonce)).json();
  assert(p.ok && p.status === 'ok' && p.isNew && p.session && p.session !== c.session && p.account.tgId === String(OWNER.id));
  appSession = p.session;
  assert.strictEqual((await getA('/api/login/poll?nonce=' + st.nonce)).status, 410, 'sessiya bir marta beriladi');
  const me = await (await getA('/api/me', { authorization: 'Bearer ' + appSession })).json();
  assert(me.ok && me.account.firstName === 'Ali' && me.instances.length === 0);
});

await t('eski foydalanuvchi qayta kirsa: o\'sha hisob (yangi emas) va eski ma\'lumotlar', async () => {
  await postA('/api/profile', { profile: { first_name: 'Ali', owner_title: 'Janob', team_name: 'Ali jamoasi', agents: { kibriddin: { name: 'Bobur' }, hacker: { name: 'x' } } } }, { authorization: 'Bearer ' + miniSession });
  await postA('/api/memory', { op: 'add', text: 'Hisobotlarni PDF qilib ber', kind: 'rule' }, { authorization: 'Bearer ' + miniSession });
  const st = await (await postA('/api/login/start', { botId: BOT })).json();
  const c = await (await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, OWNER) })).json();
  assert.strictEqual(c.isNew, false);
  assert.strictEqual(c.account.profile.owner_title, 'Janob');
  assert.strictEqual(c.account.profile.agents.kibriddin.name, 'Bobur');
  assert(!c.account.profile.agents.hacker, 'noma\'lum agent kaliti saqlanmaydi');
  assert.strictEqual(c.account.memory[0].text, 'Hisobotlarni PDF qilib ber');
});

await t('kompyuter sync: kalitsiz rad; sessiya bilan hisobga bog\'lanadi; profil va xotira keladi; begona sessiya bog\'lay olmaydi', async () => {
  assert.strictEqual((await postA('/api/instance/sync', { instanceId: IID })).status, 401);
  const r0 = await (await sync({ state: { teamName: 'X' } })).json();
  assert(r0.ok && r0.linked === false && r0.poll === 900 && !r0.account && !r0.ws);
  // begona foydalanuvchi login confirm’ni o‘ta olmaydi va sessiya olmaydi
  const st = await (await postA('/api/login/start', { botId: BOT })).json();
  const strangerConfirm = await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, STRANGER) });
  assert.strictEqual(strangerConfirm.status, 403, 'owner bo‘lmagan Telegram initData rad etilsin');
  const strangerPoll = await (await getA('/api/login/poll?nonce=' + st.nonce)).json();
  assert.strictEqual(strangerPoll.status, 'wait');
  assert(!strangerPoll.session, 'begona sessiya berilmasin');
  const r = await (await sync({ session: appSession, state: { teamName: 'Ali jamoasi', mode: 'safe', current: null } })).json();
  assert(r.linked && r.poll === 60 && r.account.firstName === 'Ali', JSON.stringify(r));
  assert.strictEqual(r.account.profile.owner_title, 'Janob');
  assert.strictEqual(r.account.memory.length, 1);
  const again = await (await sync({ knownProfileAt: r.account.profileAt, knownMemoryAt: r.account.memoryAt })).json();
  assert(!again.account.profile && !again.account.memory, 'o\'zgarmagan narsa qayta yuborilmaydi');
  const me = await (await getA('/api/me', { authorization: 'Bearer ' + miniSession })).json();
  assert(me.instances.length === 1 && me.instances[0].id === IID && me.instances[0].online);
});

await t('Mini App menyu tugmasidan: faqat bot egasi kiradi; holat va buyruqlar navbati', async () => {
  assert.strictEqual((await postA('/api/app/auth', { i: IID, initData: await initData(BOT, STRANGER) })).status, 403, 'begona');
  assert.strictEqual((await postA('/api/app/auth', { i: IID, initData: await initData('7000000009', OWNER) })).status, 403, 'boshqa bot imzosi');
  assert.strictEqual((await postA('/api/app/auth', { i: '11111111-2222-4333-8444-555555555555', initData: await initData(BOT, OWNER) })).status, 404);
  const a = await (await postA('/api/app/auth', { i: IID, initData: await initData(BOT, OWNER) })).json();
  assert(a.ok && a.session && a.isNew === false);
  const H = { authorization: 'Bearer ' + a.session };
  const s = await (await getA('/api/state?i=' + IID, H)).json();
  assert(s.ok && s.online && s.state.teamName === 'Ali jamoasi');
  // kuzatuv yoqildi -> agent tez yangilaydi
  assert.strictEqual((await (await sync({})).json()).poll, 20);
  assert.strictEqual((await postA('/api/command', { i: IID, kind: 'rm -rf', payload: {} }, H)).status, 400);
  const c = await (await postA('/api/command', { i: IID, kind: 'chat', payload: { text: 'Salom, ishlar qalay?' } }, H)).json();
  assert(c.ok && c.id > 0 && c.online === true && c.delivered === false);
  const s1 = await (await sync({})).json();
  assert.strictEqual(s1.commands.length, 1);
  assert.deepStrictEqual(s1.commands[0].payload, { text: 'Salom, ishlar qalay?' });
  assert.strictEqual((await (await sync({})).json()).commands.length, 0, 'buyruq bir marta beriladi');
  await sync({ results: [{ id: c.id, ok: true, result: 'Hammasi joyida!' }] });
  const s2 = await (await getA('/api/state?i=' + IID, H)).json();
  assert.strictEqual(s2.commands[0].status, 'done'); assert.strictEqual(s2.commands[0].result, 'Hammasi joyida!');
  // begona sessiya bu kompyuterni ko'rmaydi va buyruq bera olmaydi
  const st = await (await postA('/api/login/start', { botId: BOT })).json();
  const scResponse = await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, STRANGER) });
  assert.strictEqual(scResponse.status, 403, 'stranger desktop session yaratilmasin');
  const sc = await scResponse.json();
  assert(!sc.session);
  assert.strictEqual((await getA('/api/state?i=' + IID, { authorization: 'Bearer ' + String(sc.session || 'invalid') })).status, 401);
  assert.strictEqual((await postA('/api/command', { i: IID, kind: 'task', payload: { text: 'x' } }, { authorization: 'Bearer ' + String(sc.session || 'invalid') })).status, 401);
});

await t('xotira: ilovadan qo\'shish/tahrir/o\'chirish va kompyuterdagi o\'zgarishlar bilan birlashish', async () => {
  const H = { authorization: 'Bearer ' + miniSession };
  const add = await (await postA('/api/memory', { op: 'add', text: 'Mening ismim Ali, dizayner', kind: 'fact' }, H)).json();
  assert.strictEqual(add.memory.length, 2);
  assert((await (await postA('/api/memory', { op: 'add', text: 'mening ismim ali, dizayner' }, H)).json()).duplicate);
  const id = add.memory.find((m) => m.kind === 'fact').id;
  const up = await (await postA('/api/memory', { op: 'update', id, text: 'Mening ismim Ali, UI dizayner' }, H)).json();
  assert(up.memory.some((m) => m.text === 'Mening ismim Ali, UI dizayner'));
  // kompyuter o'zi o'rgangan fakt + eskirgan nusxa (eski updated) -> yangisi qoladi
  const now2 = Date.now();
  const r = await (await sync({ memory: [{ id: 'local-1', text: 'Har kuni 9:00 da ish boshlaydi', source: 'agent', created: now2, updated: now2 }, { id, text: 'ESKI MATN', updated: 1 }] })).json();
  assert(r.account.memory.some((m) => m.id === 'local-1') && r.account.memory.find((m) => m.id === id).text === 'Mening ismim Ali, UI dizayner');
  await postA('/api/memory', { op: 'delete', id: 'local-1' }, H);
  const me = await (await getA('/api/me', H)).json();
  assert(!me.account.memory.some((m) => m.id === 'local-1'), 'o\'chirilgan ko\'rinmaydi');
  const r2 = await (await sync({ knownMemoryAt: 0 })).json();
  assert(r2.account.memory.find((m) => m.id === 'local-1').deleted, 'kompyuter o\'chirilganini biladi');
  // mergeFacts: o'chirish eskiroq tahrirdan ustun emas
  const m = mergeFacts([{ id: 'a', text: 'xx', updated: 10, deleted: true }], [{ id: 'a', text: 'yy', updated: 20 }], 30);
  assert.strictEqual(m[0].text, 'yy'); assert(!m[0].deleted);
});

await t('bot yoki egasi almashsa bog\'lanish uziladi; chiqish sessiyani bekor qiladi', async () => {
  const r = await (await sync({ ownerTg: '123' })).json();
  assert.strictEqual(r.linked, false, 'yangi egasi qayta kirishi kerak');
  assert.strictEqual((await postA('/api/app/auth', { i: IID, initData: await initData(BOT, OWNER) })).status, 403);
  assert.strictEqual((await (await sync({ ownerTg: '123', session: appSession })).json()).linked, false, 'eski egasi sessiyasi bilan qaytib olmaydi');
  const r2 = await (await sync({ ownerTg: String(OWNER.id), session: appSession })).json();
  assert.strictEqual(r2.linked, true);
  assert.strictEqual((await postA('/api/logout', {}, { authorization: 'Bearer ' + miniSession })).status, 200);
  assert.strictEqual((await getA('/api/me', { authorization: 'Bearer ' + miniSession })).status, 401);
});

await t('WebSocket uyg\'otish: buyruq kelganda ulangan agentga darhol signal; chiptasiz ulanib bo\'lmaydi', async () => {
  envA.HUB = fakeHub(envA);
  const r = await (await sync({})).json();
  assert(r.ws && r.ws.url.startsWith('/api/instance/ws?i=' + IID + '&t=') && r.poll === 600 || r.poll === 20);
  assert.strictEqual((await getA('/api/instance/ws?i=' + IID + '&t=1.' + 'a'.repeat(64), { upgrade: 'websocket' })).status, 403, 'soxta chipta');
  const other = '22222222-3333-4444-8555-666666666666';
  assert.strictEqual((await getA(r.ws.url.replace(IID, other), { upgrade: 'websocket' })).status, 403, 'boshqa o\'rnatma chiptasi');
  assert.strictEqual((await getA(r.ws.url, { upgrade: 'websocket' })).status, 426, 'chipta to\'g\'ri, Node da WebSocketPair yo\'q');
  const sent = [];
  envA.HUB.get(IID); envA.HUB.objs.get(IID).socks.push({ send: (m) => sent.push(JSON.parse(m)) });
  const a = await (await postA('/api/app/auth', { i: IID, initData: await initData(BOT, OWNER) })).json();
  const c = await (await postA('/api/command', { i: IID, kind: 'task', payload: { text: 'Sayt yasab ber' } }, { authorization: 'Bearer ' + a.session })).json();
  assert(c.delivered === true && sent.length === 1 && sent[0].t === 'wake' && sent[0].reason === 'cmd');
  await postA('/api/memory', { op: 'add', text: 'Kofe ichmaydi' }, { authorization: 'Bearer ' + a.session });
  assert.strictEqual(sent[1].reason, 'memory', 'xotira o\'zgarsa ham uyg\'otadi');
  delete envA.HUB;
});

await t('admin: o\'rnatma o\'chirilsa bog\'lanish va buyruqlar ham o\'chadi', async () => {
  const lg = await call('/admin/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: BASE }, body: 'token=' + encodeURIComponent(TOKEN) });
  const ck = lg.headers.get('set-cookie').split(';')[0];
  const del = await worker.fetch(new Request(BASE + '/admin/api/instances/delete', { method: 'POST', headers: { cookie: ck, 'content-type': 'application/json', 'x-admin': '1', origin: BASE }, body: JSON.stringify({ id: IID }) }), envA);
  assert.strictEqual(del.status, 200);
  assert.strictEqual((await envA.DB.prepare('SELECT COUNT(*) AS n FROM links').first()).n, 0);
  assert.strictEqual((await envA.DB.prepare('SELECT COUNT(*) AS n FROM commands').first()).n, 0);
});

await t('update manifesti ochiq va xavfsiz formatda beriladi', async () => {
  const r = await call('/api/update/manifest');
  assert.strictEqual(r.status, 200);
  const m = await r.json();
  assert(m.latestVersion && m.currentVersion);
  assert(!('ADMIN_TOKEN' in m) && !('token' in m));
});

await t('login sessiyasi parallel poll’da faqat bir marta beriladi', async () => {
  await ensureDesktopLink();
  const st = await (await postA('/api/login/start', { botId: BOT })).json();
  await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, OWNER) });
  const polls = await Promise.all([getA('/api/login/poll?nonce=' + st.nonce), getA('/api/login/poll?nonce=' + st.nonce)]);
  const statuses = polls.map((r) => r.status).sort((a, b) => a - b);
  assert(statuses.includes(200), JSON.stringify(statuses));
  assert(statuses.some((s) => s === 409 || s === 410), JSON.stringify(statuses));
});

await t('cloud login binding: unlinked start, wrong poll key va explicit confirm rad etiladi', async () => {
  await ensureDesktopLink();
  const anonymous = await callA('/api/login/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ botId: BOT, ownerId: String(OWNER.id), instanceId: IID }) });
  assert.strictEqual(anonymous.status, 401, 'instance key’siz start rad etilsin');
  const st = await (await postA('/api/login/start', { botId: BOT })).json();
  const wrongPoll = await getA('/api/login/poll?nonce=' + st.nonce, { 'x-instance-key': 'e'.repeat(64) });
  assert.strictEqual(wrongPoll.status, 403, "boshqa instance key poll rad etilsin");
  const noConfirm = await callA('/api/login/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nonce: st.nonce, initData: await initData(BOT, OWNER) }) });
  assert.strictEqual(noConfirm.status, 400, 'explicit confirm bayrog‘isiz rad etilsin');
  const confirmed = await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, OWNER) });
  assert.strictEqual(confirmed.status, 200);
});

await t('WebSocket fallbak kaliti bo‘lmasa chipta bermaydi', async () => {
  const envNoSecret = { DB: d1() };
  envNoSecret.HUB = fakeHub(envNoSecret);
  const id = '33333333-4444-4555-8666-777777777777';
  const r = await worker.fetch(new Request(BASE + '/api/instance/sync', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': IKEY },
    body: JSON.stringify({ instanceId: id, botId: BOT, ownerTg: String(OWNER.id) }),
  }), envNoSecret);
  const j = await r.json();
  assert.strictEqual(r.status, 200);
  assert(j.ok && !j.ws, JSON.stringify(j));
  const forged = await worker.fetch(new Request(BASE + `/api/instance/ws?i=${id}&t=1.${'a'.repeat(64)}`, { headers: { upgrade: 'websocket' } }), envNoSecret);
  assert.strictEqual(forged.status, 403);
});

await t('telefon ilovasi: Telegramdagi sessiya kod yaratadi, Android kodni bir marta almashtirib, o\'sha hisobga 1 yillik sessiya oladi', async () => {
  await ensureDesktopLink();
  const st = await (await postA('/api/login/start', { botId: BOT })).json();
  const c = await (await postA('/api/login/confirm', { nonce: st.nonce, initData: await initData(BOT, OWNER) })).json();
  const H = { authorization: 'Bearer ' + c.session };
  assert.strictEqual((await postA('/api/pair/create', {})).status, 401, 'kirmasdan kod yo\'q');
  const made = await (await postA('/api/pair/create', {}, H)).json();
  assert(made.ok && /^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(made.code) && made.expiresAt > Date.now(), JSON.stringify(made));
  assert.strictEqual((await postA('/api/pair/redeem', { code: 'ABCDE-FGHJK' })).status, 410, 'noto\'g\'ri kod');
  assert.strictEqual((await postA('/api/pair/redeem', { code: 'qisqa' })).status, 400);
  const r = await (await postA('/api/pair/redeem', { code: made.code.toLowerCase() })).json();
  assert(r.ok && r.session && r.account.tgId === String(OWNER.id) && Array.isArray(r.instances), JSON.stringify(r));
  assert.strictEqual((await postA('/api/pair/redeem', { code: made.code })).status, 409, 'kod bir martalik');
  assert.strictEqual((await (await getA('/api/me', { authorization: 'Bearer ' + r.session })).json()).account.tgId, String(OWNER.id));
  const row = envA.DB.raw.prepare("SELECT kind, expires_at - created_at AS ttl FROM sessions WHERE kind = 'mobile'").get();
  assert(row && row.ttl > 300 * 86400000, 'mobil sessiya uzoq muddatli');
  // telefon buyrug'i kompyuter navbatiga tushadi (ikki tomonlama ish)
  assert.strictEqual((await postA('/api/pair/create', {}, { authorization: 'Bearer ' + r.session })).status, 200, 'telefondan ham boshqa qurilma ulash mumkin');
  // kod eskirsa ishlamaydi
  const old = await (await postA('/api/pair/create', {}, H)).json();
  envA.DB.raw.exec("UPDATE logins SET expires_at = 1 WHERE bot_id = 'pair' AND status = 'pair'");
  assert.strictEqual((await postA('/api/pair/redeem', { code: old.code })).status, 410, 'eskirgan kod');
  // kod login kaliti sifatida ishlamasligi kerak
  assert.notStrictEqual((await postA('/api/login/confirm', { nonce: 'pair:' + made.code.replace('-', ''), initData: await initData(BOT, OWNER) })).status, 200);
});

await t('telefon: Telegram boti orqali avtomatik kirish (tasdiqlash, bir martalik, soxta so\'rov yo\'q)', async () => {
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, init) => {
    if (!String(u).startsWith('https://tg.test/bot')) return realFetch(u, init);
    const method = String(u).split('/').pop();
    sent.push({ method, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ ok: true, result: method === 'getMe' ? { username: 'MkLoginBot' } : true }), { headers: { 'content-type': 'application/json' } });
  };
  try {
    const envM = { ...envA, LOGIN_BOT_TOKEN: '123456:TESTTOKEN', TG_API_BASE: 'https://tg.test' };
    const cm = (path, init = {}) => worker.fetch(new Request(BASE + path, init), envM);
    const device = { deviceId: 'mobile-test-device', deviceKey: 'd'.repeat(64) };
    const startMobile = (extra = {}) => cm('/api/mobile/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...device, ...extra }) });
    const pollMobile = (nonce, proof = '') => cm(`/api/mobile/poll?nonce=${encodeURIComponent(nonce)}&deviceId=${encodeURIComponent(device.deviceId)}${proof ? '&proof=' + encodeURIComponent(proof) : ''}`, { headers: { 'x-device-key': device.deviceKey } });
    const hook = async (update, secret) => cm('/api/tg/hook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify(update) });
    // bot sozlanmagan bo'lsa: ilova kod bilan ulanishga o'tadi
    assert.strictEqual((await (await getA('/api/mobile/config')).json()).bot, null);
    assert.strictEqual((await postA('/api/mobile/start', device)).status, 503);
    // sozlash faqat admin uchun
    assert.strictEqual((await cm('/api/mobile/setup', { method: 'POST' })).status, 401);
    const setup = await (await cm('/api/mobile/setup', { method: 'POST', headers: { authorization: 'Bearer ' + TOKEN } })).json();
    assert(setup.ok && setup.bot === 'MkLoginBot', JSON.stringify(setup));
    const sw = sent.find((x) => x.method === 'setWebhook').body;
    assert(sw.url === BASE + '/api/tg/hook' && /^[0-9a-f]{48}$/.test(sw.secret_token));
    assert.strictEqual((await (await cm('/api/mobile/config')).json()).bot, 'MkLoginBot');
    // 1) ilova boshlaydi
    const st = await (await startMobile()).json();
    assert(st.ok && st.url === `https://t.me/MkLoginBot?start=m_${st.nonce}` && /^[0-9A-F]{4}$/.test(st.check), JSON.stringify(st));
    assert(('m_' + st.nonce).length <= 64 && /^[A-Za-z0-9_-]+$/.test(st.nonce), 'Telegram start parametri');
    assert.strictEqual((await pollMobile(st.nonce)).status, 403, 'proof’siz mobile poll rad etiladi');
    const wrongDevice = await cm(`/api/mobile/poll?nonce=${st.nonce}&deviceId=${device.deviceId}`, { headers: { 'x-device-key': 'e'.repeat(64) } });
    assert.strictEqual(wrongDevice.status, 403, 'boshqa mobile device key rad etilsin');
    // 2) webhook: noto'g'ri maxfiy so'z rad etiladi
    assert.strictEqual((await hook({ message: {} }, 'x')).status, 403);
    const secret = sw.secret_token;
    sent.length = 0;
    // 3) foydalanuvchi botda /start m_<nonce> bosadi: bot tasdiq so'raydi, hali kirish yo'q
    const U = { id: 777001, first_name: 'Vali', username: 'vali_u' };
    await hook({ message: { chat: { id: 777001, type: 'private' }, from: U, text: `/start m_${st.nonce}` } }, secret);
    const ask = sent.find((x) => x.method === 'sendMessage');
    assert(ask && ask.body.text.includes(st.check) && ask.body.reply_markup.inline_keyboard[0].length === 2, 'tasdiq so\'raladi');
    assert.strictEqual((await pollMobile(st.nonce)).status, 403, 'tasdiqsiz va proof’siz sessiya yo\'q');
    // 4) tasdiqlash: bu odamning kompyuteri ham ulanadi
    envA.DB.raw.prepare("INSERT OR REPLACE INTO links (instance_id, bot_id, owner_tg, tg_id, state, state_at, seen_at, watch_until, linked_at) VALUES (?, ?, ?, NULL, '{}', 1, 1, 0, NULL)").run('9f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c77', BOT, '777001');
    sent.length = 0;
    await hook({ callback_query: { id: 'cb-stranger', from: STRANGER, data: 'mc:' + st.nonce, message: { chat: { id: 777001 }, message_id: 5 } } }, secret);
    assert(!sent.some((x) => x.method === 'editMessageText'), 'stranger callback sessiya yaratmasin');
    await hook({ callback_query: { id: 'cb-wrong-chat', from: U, data: 'mc:' + st.nonce, message: { chat: { id: 999999 }, message_id: 5 } } }, secret);
    assert(!sent.some((x) => x.method === 'editMessageText'), 'wrong chat callback rad etilsin');
    sent.length = 0;
    await hook({ callback_query: { id: 'cb1', from: U, data: 'mc:' + st.nonce, message: { chat: { id: 777001 }, message_id: 5 } } }, secret);
    assert(sent.some((x) => x.method === 'editMessageText' && /\/open$/.test(x.body.reply_markup.inline_keyboard[0][0].url)), 'ilovaga qaytish tugmasi');
    const proofMessage = sent.find((x) => x.method === 'sendMessage' && /proof/i.test(x.body.text || ''));
    const proofUrl = proofMessage && proofMessage.body.reply_markup.inline_keyboard[0][0].url;
    const proof = proofUrl ? new URL(proofUrl).searchParams.get('proof') : '';
    assert(proof, 'owner’ga private poll proof yuborilsin');
    const done = await (await pollMobile(st.nonce, proof)).json();
    assert(done.ok && done.status === 'ok' && done.isNew && done.session && done.account.tgId === '777001', JSON.stringify(done));
    assert.strictEqual(done.instances.length, 1, 'egasi bo\'lgan kompyuter ulangan');
    assert.strictEqual((await (await getA('/api/me', { authorization: 'Bearer ' + done.session })).json()).account.tgId, '777001');
    assert.strictEqual((await pollMobile(st.nonce, proof)).status, 410, 'sessiya bir marta beriladi');
    // qayta tasdiqlab bo'lmaydi
    sent.length = 0;
    await hook({ callback_query: { id: 'cb2', from: U, data: 'mc:' + st.nonce, message: { chat: { id: 777001 }, message_id: 5 } } }, secret);
    assert(!sent.some((x) => x.method === 'editMessageText'), 'ikkinchi tasdiq e\'tiborsiz');
    // 5) rad etish: sessiya berilmaydi
    const st2 = await (await startMobile()).json();
    await hook({ callback_query: { id: 'cb3', from: U, data: 'mx:' + st2.nonce, message: { chat: { id: 777001 }, message_id: 6 } } }, secret);
    assert.strictEqual((await pollMobile(st2.nonce)).status, 403);
    // 6) eskirgan va noma'lum kalit
    assert.strictEqual((await pollMobile('z'.repeat(32))).status, 410);
    // /open sahifasi ilovani ochadi
    const open = await cm('/open');
    assert(open.status === 200 && (await open.text()).includes('makhsudov://pair'));
  } finally { globalThis.fetch = realFetch; }
});

await t('live request: per-instance 60/daqiqa rate limit', async () => {
  const limitedInstance = '6f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c44';
  const limitedRequest = '7f1c2a9e-6b1d-4c3e-9a51-2d7f0e8b4c55';
  for (let i = 0; i < 61; i++) {
    const response = await call('/api/live/request', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-instance-key': KEY },
      body: JSON.stringify({ id: limitedRequest, instanceId: limitedInstance, action: 'not.allowlisted', payloadHash: '0'.repeat(64) }),
    });
    assert.strictEqual(response.status, i < 60 ? 400 : 429, `rate limit urinish #${i + 1}`);
  }
});

console.log(`\nNATIJA: ${passed} ta sinov o'tdi`);

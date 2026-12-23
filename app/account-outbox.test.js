/* Yuborish navbati: tartib, xato, yo'qolgan javob, takror xabar, tasdiq sozlamasi. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function setup() {
  const store = new Map(), calls = [], toasts = [], released = [];
  let server = [], reply = async () => ({ ok: true }), current = '1';
  const S = { currentPeer: '1', mode: 'telegram', messages: [], dialogs: [{ id: 1, name: 'Ali', last: '' }] };
  const window = {
    toast: (text) => toasts.push(text),
    desktopAPI: { accountRelease: async (file) => released.push(file) },
    AccountKit: { ico: (n) => `<i>${n}</i>`, esc: (v) => String(v ?? '').replace(/</g, '&lt;').replace(/"/g, '&quot;') },
    AccountChat: {
      accountId: () => current === '1' ? 'primary' : current,
      refreshLive: async () => { S.messages = server.slice(); },
      bridge: {
        S, idOf: (m) => String(m.id), render() {}, dialogs() {}, link() {}, kindInfo: (k) => ['doc', k],
        html: (m, _s, ctx) => `[${m.text}|${ctx.cls}|${ctx.tick || 'ok'}|${ctx.above || ''}|${ctx.below || ''}]`,
        api: async (url, _method, body) => { calls.push({ url, body }); return reply(body, calls.length); },
      },
    },
  };
  // KEEP muddati testda kutilmaydi: uzoq taymerlar jarayonni ushlab turmasin
  const timer = (fn, ms) => { const t = setTimeout(fn, Math.min(ms, 60000) === 60000 ? ms : 1); if (ms >= 60000) t.unref(); return t; };
  const context = { window, setTimeout: timer, localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, Date, Promise, Map, console };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-outbox.js'), 'utf8'), context);
  return { box: window.AccountOutbox, S, calls, toasts, released, store, server: (v) => { server = v; }, onReply: (fn) => { reply = fn; } };
}
const rest = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const text = (t, extra = {}) => ({ peer: '1', name: 'Ali', text: t, ...extra });
const button = (kind, id) => ({ target: { closest: () => ({ dataset: { [kind]: id } }) } });

(async () => {
  { // Darhol ko'rinadi, so'ng haqiqiy nusxa o'rnini oladi; tartib saqlanadi
    const h = setup(), free = [];
    h.onReply((b) => new Promise((r) => free.push(() => { h.server([...h.S.messages, { id: 10 + free.length, out: true, text: b.text }]); r({ ok: true, id: 10 + free.length }); })));
    h.box.push(text('bir')); h.box.push(text('ikki'));
    await rest();
    assert.strictEqual(h.calls.length, 1, 'ikkinchi xabar birinchisini kutadi');
    assert(h.box.html('1').includes('bir') && h.box.html('1').includes('ikki'), 'ikkisi ham darhol ko\'rinadi');
    assert(h.box.html('1').includes('clock'), 'ketayotgan xabarda soat belgisi');
    assert.strictEqual(h.S.dialogs[0].last, 'ikki', 'ro\'yxatda oxirgi matn yangilanadi');
    assert.strictEqual(h.calls[0].body.confirm, true);
    free[0](); await rest();
    assert.deepStrictEqual(h.calls.map((c) => c.body.text), ['bir', 'ikki']);
    assert(!h.box.html('1').includes('bir'), 'haqiqiy nusxa kelgach vaqtinchalik xabar yo\'qoladi');
    free[1](); await rest();
    assert.strictEqual(h.box.html('1'), ''); assert.strictEqual(h.box.size(), 0);
  }
  { // Xato: xabar yo'qolmaydi, o'zicha qayta ketmaydi, tugma bilan ketadi
    const h = setup();
    h.onReply(async () => ({ ok: false, error: 'yozish <taqiqlangan' }));
    const id = h.box.push(text('salom')); await rest();
    assert(h.box.html('1').includes('failed') && h.box.html('1').includes('yozish &lt;taqiqlangan'), 'xato xabarda xavfsiz ko\'rinadi');
    await rest(); assert.strictEqual(h.calls.length, 1, 'o\'zicha qayta yuborilmaydi');
    h.onReply(async () => { h.server([{ id: 5, out: true, text: 'salom' }]); return { ok: true, id: 5 }; });
    assert.strictEqual(h.box.click(button('outboxRetry', id)), true); await rest();
    assert.strictEqual(h.calls.length, 2); assert.strictEqual(h.box.size(), 0);
  }
  { // Javob yo'lda yo'qolgan, xabar esa yetib borgan: «ketmadi» deyilmaydi
    const h = setup();
    h.onReply(async () => { h.server([{ id: 7, out: true, text: 'yetdi' }]); throw new Error('aloqa uzildi'); });
    h.box.push(text('yetdi')); await rest();
    assert.strictEqual(h.box.size(), 0, 'yetib borgan xabar xato deb ko\'rsatilmaydi');
  }
  { // Bir xil matnli ikkinchi xabar ketmasa, birinchisining nusxasi uni yashirmaydi
    const h = setup();
    h.onReply(async (_b, n) => { if (n === 1) return { ok: true, id: 20 }; h.server([{ id: 20, out: true, text: 'ha' }]); return { ok: false, error: 'uzildi' }; });
    h.box.push(text('ha')); h.box.push(text('ha')); await rest(60);
    assert.strictEqual((h.box.html('1').match(/failed/g) || []).length, 1, 'ikkinchisi «ketmadi» bo\'lib qoladi');
  }
  { // Ro'yxat kechiksa ham yuborilgan xabar ko'zdan yo'qolmaydi
    const h = setup(); h.onReply(async () => ({ ok: true, id: 30 }));
    h.box.push(text('kechikdi')); await rest(60);
    assert(h.box.html('1').includes('kechikdi') && h.box.html('1').includes('|ok|'), 'oddiy belgi bilan turadi');
    h.S.messages = [{ id: 30, out: true, text: 'kechikdi' }];
    assert.strictEqual(h.box.html('1'), '', 'haqiqiysi kelganda takror chiqmaydi');
  }
  { // Boshqa suhbat va boshqa hisobga aralashmaydi; fayl bo'shatiladi
    const h = setup(); h.onReply(async () => ({ ok: false, error: 'x' }));
    const id = h.box.push(text('', { live: true, payload: { kind: 'photo', text: 'izoh', file: 'C:/a.jpg' } })); await rest();
    assert.strictEqual(h.calls[0].url, '/api/live');
    assert.strictEqual(h.box.html('2'), '');
    h.box.click(button('outboxRemove', id));
    assert.deepStrictEqual(h.released, ['C:/a.jpg']); assert.strictEqual(h.box.size(), 0);
  }
  { // Tasdiq sozlamasi: boshida o'chiq
    const h = setup();
    assert.strictEqual(h.box.confirmOn(), false); h.box.setConfirm(true); assert.strictEqual(h.box.confirmOn(), true);
    h.box.setConfirm(false); assert.strictEqual(h.box.confirmOn(), false);
  }
  // Fayllar ulangan
  const index = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  for (const name of ['account-outbox.js', 'account-look.js', 'account-look.css']) {
    assert(index.includes(name), `${name} ulanmagan`);
    assert(fs.existsSync(path.join(__dirname, 'renderer', name)), `${name} yo'q`);
  }
  console.log('account-outbox: hammasi o\'tdi');
})().catch((e) => { console.error(e); process.exit(1); });

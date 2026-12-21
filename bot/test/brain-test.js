'use strict';
// Ikkinchi miya sinovlari: node test/brain-test.js (tarmoqsiz, vaqtinchalik papkada)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const { listZip, entryStream, streamText, streamJsonItems } = require('../lib/zip-reader');
const { terms, createBrainIndex, chunks } = require('../lib/brain-index');
const P = require('../lib/brain-parse');
const { createBrain, scrub, topicsOf } = require('../lib/brain-import');
const { createMemory } = require('../lib/memory');
const { createFacts } = require('../lib/facts');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kib-brain-'));
const log = { info() {}, warn() {}, error() {} };
let pass = 0; let fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log(`OK   ${name}`); } catch (e) { fail++; console.log(`XATO ${name}\n       -> ${e.stack.split('\n').slice(0, 3).join('\n       ')}`); } }

function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; }
function makeZip(file, entries, { store = false } = {}) {
  const loc = []; const cen = []; let off = 0;
  for (const [name, data] of Object.entries(entries)) {
    const n = Buffer.from(name); const raw = Buffer.from(data); const z = store ? raw : zlib.deflateRawSync(raw); const c = crc(raw);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(0x800, 6); l.writeUInt16LE(store ? 0 : 8, 8); l.writeUInt32LE(c, 14); l.writeUInt32LE(z.length, 18); l.writeUInt32LE(raw.length, 22); l.writeUInt16LE(n.length, 26);
    const h = Buffer.alloc(46); h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(0x800, 8); h.writeUInt16LE(store ? 0 : 8, 10); h.writeUInt32LE(c, 16); h.writeUInt32LE(z.length, 20); h.writeUInt32LE(raw.length, 24); h.writeUInt16LE(n.length, 28); h.writeUInt32LE(off, 42);
    loc.push(l, n, z); cen.push(h, n); off += 30 + n.length + z.length;
  }
  const cd = Buffer.concat(cen); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(entries).length, 8); e.writeUInt16LE(Object.keys(entries).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.concat([...loc, cd, e]));
}
const FAKE_KEY = 'sk-' + 'a1B2c3D4e5F6g7H8i9J0';
const gpt = (id, title, msgs, extra = {}) => {
  const mapping = { root: { id: 'root', message: null, parent: null, children: [] } }; let prev = 'root';
  if (extra.profile) { mapping.ctx = { id: 'ctx', parent: 'root', children: [], message: { author: { role: 'user' }, content: { content_type: 'user_editable_context', user_profile: extra.profile, user_instructions: 'Doim qisqa va o\'zbekcha javob ber.' } } }; mapping.root.children.push('ctx'); prev = 'ctx'; }
  if (extra.saved) { mapping.sav = { id: 'sav', parent: prev, children: [], message: { author: { role: 'tool' }, content: { content_type: 'model_editable_context', model_set_context: extra.saved } } }; mapping[prev].children.push('sav'); prev = 'sav'; }
  msgs.forEach(([role, text], i) => { const k = `m${i}`; mapping[k] = { id: k, parent: prev, children: [], message: { author: { role }, create_time: 1735700000 + i * 60, content: { content_type: 'text', parts: [text] }, recipient: 'all' } }; mapping[prev].children.push(k); prev = k; });
  // tahrirlangan (tashlab ketilgan) shox: import qilinmasligi kerak
  mapping.dead = { id: 'dead', parent: 'root', children: [], message: { author: { role: 'user' }, create_time: 1, content: { content_type: 'text', parts: ['TASHLANGAN SHOX'] } } };
  return { conversation_id: id, title, create_time: 1735700000, update_time: 1735700000 + msgs.length * 60, mapping, current_node: prev };
};
const chats = [
  gpt('c1', 'Kofe do\'koni biznes rejasi', [['user', `Kofe do'koni uchun biznes reja kerak, mijoz va narxlar bilan. Kalitim ${FAKE_KEY} parol: Zebra12345`], ['assistant', '# Reja\nMijozlar segmenti va narx siyosati.']], { profile: 'Men Toshkentda dizayn studiyam bor.', saved: '1. [2025-01-02]. Foydalanuvchi mushukini Mosh deb ataydi.\n2. [2025-01-03]. Foydalanuvchi TypeScript tilini afzal ko\'radi.' }),
  gpt('c2', 'React xatosi', [['user', 'React kodimda hydration bug bor, server va client kod boshqacha'], ['assistant', 'useEffect ishlating.']]),
];
const vault = path.join(tmp, 'vault'); const down = path.join(tmp, 'Downloads'); const home = path.join(tmp, 'home');
fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true }); fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(path.join(vault, 'Mening yozuvim.md'), '# Velosiped\nKo\'k velosipedni garajga qo\'ydim.');
const cfg = { OBSIDIAN_VAULT: vault, MEMORY_ENABLED: true, MEMORY_CONTEXT_CHARS: 2400, DATA_DIR: path.join(tmp, 'data') };
const all = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const read = (re) => all(vault).filter((p) => re.test(p.replace(/\\/g, '/'))).map((p) => fs.readFileSync(p, 'utf8')).join('\n');

(async () => {
  makeZip(path.join(down, 'chatgpt.zip'), { 'conversations.json': JSON.stringify(chats), 'chat.html': '<html>', 'user.json': '{"email":"a@b.c"}' });
  makeZip(path.join(down, 'boshqa.zip'), { 'rasm.txt': 'oddiy arxiv' });
  fs.writeFileSync(path.join(down, 'yarim.zip'), Buffer.alloc(500, 1));
  makeZip(path.join(down, 'data-2026.zip'), {
    'conversations.json': JSON.stringify([{ uuid: 'k1', name: 'Shartnoma', created_at: '2026-01-05T10:00:00Z', updated_at: '2026-01-05T11:00:00Z', chat_messages: [{ sender: 'human', text: 'Ijara shartnoma matni kerak', created_at: '2026-01-05T10:00:00Z' }, { sender: 'assistant', content: [{ type: 'text', text: 'Mana shartnoma.' }], created_at: '2026-01-05T10:01:00Z' }] }]),
    'users.json': '[{"email_address":"a@b.c"}]',
    'memories.json': JSON.stringify([{ conversations_memory: '**Ish**\n\nFoydalanuvchi Kunliy ilovasini ishlab chiqyapti va React Native ishlatadi.' }]),
    'projects.json': JSON.stringify([{ uuid: 'p1', name: 'Brend: kitob', description: 'Brend hujjati', docs: [{ filename: 'ranglar.md', content: 'Asosiy rang yashil 1D5B41' }] }]),
  }, { store: true });
  makeZip(path.join(down, 'takeout-1.zip'), { 'Takeout/Моя активность/Gemini Apps/MyActivity.json': JSON.stringify([
    { header: 'Gemini Apps', title: 'Prompted Samarqandga sayohat rejasi', time: '2026-02-01T09:00:00Z', safeHtmlItem: [{ html: '<p>Registondan boshlang &amp; <b>dam oling</b></p>' }] },
    { header: 'Gemini Apps', title: 'Used Gemini Apps', time: '2026-02-01T09:01:00Z' },
    { header: 'Gemini Apps', title: 'Prompted Poyezd chiptasi qancha?', time: '2026-02-01T09:10:00Z', safeHtmlItem: [{ html: 'Narx o\'zgaradi' }] },
    { header: 'Gemini Apps', title: 'Prompted Ertalabki mashqlar', time: '2026-02-01T18:00:00Z', safeHtmlItem: [{ html: '<ul><li>Yugurish</li></ul>' }] }]) });
  const proj = path.join(home, '.claude', 'projects', 'C--loyiha'); fs.mkdirSync(path.join(proj, 'memory'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'memory', 'uslub.md'), '---\nname: javob-uslubi\ndescription: Javob uslubi\n---\n\nFoydalanuvchi tayyor natijani afzal ko\'radi, qo\'llanma emas.\n');
  const line = (o) => JSON.stringify({ timestamp: '2026-03-01T08:00:00Z', ...o });
  fs.writeFileSync(path.join(proj, 's1.jsonl'), [
    line({ type: 'user', message: { content: '<system-reminder>YASHIRIN TIZIM MATNI</system-reminder>Ombor uchun shtrix-kod skaneri dasturini yozib ber, telefon kamerasi bilan ishlasin' } }),
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'dir' } }] } }),
    line({ type: 'user', toolUseResult: { ok: 1 }, message: { content: [{ type: 'tool_result', content: 'VOSITA NATIJASI' }] } }),
    line({ type: 'assistant', message: { content: [{ type: 'text', text: 'Skaner tayyor.' }] } }), 'x'.repeat(30000)].join('\n'));

  await t('zip: ro\'yxat, siqilgan va siqilmagan yozuv, buzilgan arxiv rad etiladi', async () => {
    const f = path.join(down, 'chatgpt.zip'); const { entries } = listZip(f);
    assert.deepStrictEqual(entries.map((e) => e.name), ['conversations.json', 'chat.html', 'user.json']);
    assert.strictEqual(JSON.parse(await streamText(entryStream(f, entries[0]))).length, 2);
    await assert.rejects(streamText(entryStream(f, entries[0], { maxBytes: 50 })), /juda katta/);
    assert.throws(() => listZip(path.join(down, 'yarim.zip')), /ZIP/);
  });
  await t('katta JSON massivi: bo\'laklar chegarasida ham elementlar buzilmaydi', async () => {
    const items = [{ a: 'qavs ] } [ "ichki" \\ belgilar', b: [1, { c: 2 }] }, { a: 'o\'zbek ʻ ш 🧠' }, 'x']; const buf = Buffer.from(` ${JSON.stringify(items)} `);
    for (const step of [1, 3, 7, 1000]) {
      const got = []; const src = (async function* () { for (let i = 0; i < buf.length; i += step) yield buf.subarray(i, i + step); }());
      await streamJsonItems(src, (x) => got.push(x));
      assert.deepStrictEqual(got, items.slice(0, 2), `bo'lak ${step}`);
    }
    const one = []; await streamJsonItems((async function* () { yield Buffer.from('{"a":'); yield Buffer.from('[1,2]}'); }()), (x) => one.push(x)); assert.deepStrictEqual(one, [{ a: [1, 2] }]);
  });
  await t('scrub: kalit, parol, token va karta raqami niqoblanadi, oddiy matn qoladi', () => {
    const s = scrub(`${FAKE_KEY} Parol: Zebra12345 ghp_${'a'.repeat(30)} karta 4111 1111 1111 1111 telefon +998901234567 token sarfi: kam`);
    for (const x of [FAKE_KEY, 'Zebra12345', 'ghp_a', '4111 1111']) assert.ok(!s.includes(x), x);
    assert.ok(s.includes('**** 1111') && s.includes('+998901234567') && s.includes('token sarfi: kam'), s);
  });
  await t('Gemini HTML kartasi (Takeout) o\'qiladi', () => {
    const h = '<div class="outer-cell mdl-cell"><div class="mdl-grid"><div class="header-cell"><p>Gemini Apps</p></div><div class="content-cell mdl-cell mdl-cell--6-col mdl-typography--body-1">Prompted\u00a0Salom, reja tuz<br>Dec 21, 2026, 9:05:11\u202fAM GMT+05:00<br><p>Mana <b>reja</b></p></div><div class="content-cell mdl-cell"></div></div></div>';
    const r = P.geminiHtml(h); assert.strictEqual(r.length, 1); assert.strictEqual(r[0].prompt, 'Salom, reja tuz'); assert.strictEqual(r[0].answer, 'Mana reja'); assert.strictEqual(new Date(r[0].at).toISOString(), '2026-12-21T04:05:11.000Z');
  });
  await t('savol so\'zlari: qo\'shimchalar olinadi, salomlashish bo\'sh', () => {
    assert.deepStrictEqual(terms('Mening loyihalarimni ko\'rsat').map((x) => x.word).slice(0, 1), ['loyiha']);
    assert.strictEqual(terms('Salom, rahmat').length, 0); assert.ok(terms('tillarda')[0].alts.includes('language'));
    assert.deepStrictEqual(topicsOf('python kod yozib ber, api server'), ['Dasturlash']);
    assert.ok(chunks(`---\na: 1\n---\n# Bosh\n${'matn '.repeat(600)}`).every((c) => c.text.length <= 1400 && !c.text.includes('a: 1')));
  });

  const facts = createFacts({ file: path.join(cfg.DATA_DIR, 'memory.json'), log });
  facts.add('Doim PDF qilib ber', { kind: 'rule', source: 'owner' });
  const memory = createMemory({ cfg, log, facts });
  const asked = [];
  const llm = { chat: async (o) => { asked.push(o); return { text: '- Kofe do\'koni ochishni rejalashtirgan\nboshqa gap\n- Ombor uchun skaner dasturi yozdirgan' }; } };
  const brain = createBrain({ cfg, log, memory, facts, llm, home, downloads: [down] });

  await t('manbalar topiladi: ChatGPT, Claude, Gemini, Claude Code; begona arxiv emas', async () => {
    const l = await brain.scan({ force: true });
    assert.deepStrictEqual(l.map((s) => s.kind).sort(), ['chatgpt', 'claude', 'claude-code', 'gemini', 'md']);
    assert.ok(l.every((s) => s.fresh && !s.files));
  });
  await t('import: suhbatlar, profil, loyihalar, xotira yozuvga aylanadi', async () => {
    assert.strictEqual(brain.start().ok, true); assert.strictEqual(brain.start().ok, false, 'bir vaqtda bitta import');
    const r = await brain.wait();
    assert.deepStrictEqual(r.errors, []); assert.strictEqual(r.sources, 5); assert.strictEqual(r.new, 6, JSON.stringify(r));
    const chat = read(/Suhbatlar\/ChatGPT/); assert.ok(chat.includes('Kofe do\'koni') && chat.includes('Mijozlar segmenti')); assert.ok(!chat.includes('TASHLANGAN SHOX'));
    const code = read(/Suhbatlar\/Claude Code/); assert.ok(code.includes('shtrix-kod') && code.includes('Skaner tayyor') && !/YASHIRIN|VOSITA NATIJASI/.test(code));
    assert.ok(read(/Profil\/ChatGPT/).includes('Mosh')); assert.ok(read(/Profil\/Claude\.md/).includes('Kunliy')); assert.ok(read(/Loyihalar\//).includes('1D5B41')); assert.ok(read(/Bilim\/javob uslubi/).includes('tayyor natija'));
    const g = read(/Suhbatlar\/Gemini/); assert.ok(g.includes('Registondan boshlang & dam oling') && g.includes('- Yugurish'));
  });
  await t('hech qaysi yozuvda kalit, parol yoki akkaunt pochtasi yo\'q; egasining yozuvi o\'zgarmagan', () => {
    const x = read(/./) + fs.readFileSync(path.join(cfg.DATA_DIR, 'memory.json'), 'utf8') + fs.readFileSync(path.join(cfg.DATA_DIR, 'brain.json'), 'utf8').replace(/"seen".*?"sources"/s, '');
    for (const s of ['Zebra12345', 'a@b.c']) assert.ok(!x.includes(s), s);
    assert.ok(!read(/Kibriddin/).includes(FAKE_KEY));
    assert.strictEqual(fs.readFileSync(path.join(vault, 'Mening yozuvim.md'), 'utf8'), '# Velosiped\nKo\'k velosipedni garajga qo\'ydim.');
    assert.ok(all(vault).every((p) => p.includes('Kibriddin') || p.endsWith('Mening yozuvim.md')));
  });
  await t('holat faylida ham sirlar niqoblangan', () => { const s = fs.readFileSync(path.join(cfg.DATA_DIR, 'brain.json'), 'utf8'); assert.ok(!s.includes(FAKE_KEY) && !s.includes('Zebra12345')); });
  await t('faktlar agent xotirasida, lekin bulutga yuborilmaydi; egasining qoidasi joyida', () => {
    assert.ok(facts.list().some((f) => /TypeScript/.test(f.text) && f.local)); assert.ok(facts.localCount() >= 4);
    assert.deepStrictEqual(facts.pending().map((f) => f.text), ['Doim PDF qilib ber']);
    for (let i = 0; i < 520; i++) facts.add(`import qilingan sinov fakti raqam ${i} ta`, { local: true });
    assert.ok(facts.list().some((f) => f.kind === 'rule')); assert.ok(facts.localCount() <= 500);
  });
  await t('qidiruv: o\'zbekcha savol, qo\'shimcha, egasining o\'z yozuvi', () => {
    assert.match(memory.search('velosipedim qayerda')[0].rel, /Mening yozuvim/);
    assert.match(memory.search('kofe do\'konim')[0].title, /Kofe/);
    assert.match(memory.search('Samarqandga sayohat')[0].title, /Samarqand/);
    assert.deepStrictEqual(memory.search('zzzyyyxxx'), []);
  });
  await t('kontekst: salomda vault yo\'q, savolda aloqadori bor, chegara saqlanadi', () => {
    const hi = memory.contextBlock('Salom!'); assert.ok(hi.includes('Doim PDF') && !hi.includes('XOTIRA (Obsidian'));
    const q = memory.contextBlock('kofe do\'koni rejasi qayerda edi'); assert.ok(/Kofe/.test(q) && q.length <= 2400); assert.ok(!/hydration/.test(q), 'aloqasiz yozuv tushmasin');
  });
  await t('qisqacha profil har bir savolga qo\'shiladi', () => {
    assert.ok(memory.write('Miya/Profil.md', '# Profil\n\n## Qisqacha\n- **Ismi:** Sinov Egasi\n- Shahar: Toshkent\n\n## Batafsil\nUzun matn'));
    const c = memory.contextBlock('bugun qanday ob-havo'); assert.ok(c.includes('Ismi: Sinov Egasi') && !c.includes('Uzun matn'), c);
  });
  await t('qayta import: o\'zgarmagan suhbat yozilmaydi, yangilangani o\'z o\'rniga yoziladi', async () => {
    assert.strictEqual((await brain.scan({ force: true })).filter((s) => s.fresh).length, 0);
    const before = all(vault).length;
    chats[1].mapping.x = { id: 'x', parent: 'm1', children: [], message: { author: { role: 'user' }, create_time: 1735709999, content: { content_type: 'text', parts: ['Rahmat, hydration tuzaldi'] } } }; chats[1].current_node = 'x'; chats[1].update_time += 500;
    makeZip(path.join(down, 'chatgpt.zip'), { 'conversations.json': JSON.stringify(chats), 'chat.html': '<html>' });
    brain.start(); const r = await brain.wait();
    assert.strictEqual(r.new, 0); assert.strictEqual(r.updated, 1); assert.strictEqual(r.same, 1); assert.strictEqual(all(vault).length, before);
    assert.ok(read(/React xatosi/).includes('hydration tuzaldi'));
  });
  await t('noma\'lum fayl tushunarli xato beradi', async () => { brain.start({ file: path.join(down, 'boshqa.zip') }); const r = await brain.wait(); assert.match(r.errors[0], /eksporti topilmadi/); });
  await t('AI xulosasi: faqat so\'ralganda, sirsiz matn ketadi, ikkinchi marta takrorlanmaydi', async () => {
    assert.strictEqual(asked.length, 0, 'import AI chaqirmaydi');
    assert.strictEqual(brain.distill().ok, true); await brain.wait();
    assert.strictEqual(asked.length, 1); assert.ok(!JSON.stringify(asked).includes(FAKE_KEY) && !JSON.stringify(asked).includes('Zebra12345'));
    assert.ok(read(/Profil\/AI xulosalari/).includes('skaner dasturi')); assert.strictEqual(brain.distill().ok, false);
  });
  await t('bosh sahifa bor va barcha ichki havolalar mavjud faylga olib boradi', () => {
    const s = read(/Miya\/Miya\.md/); assert.ok(s.includes('ChatGPT: 2 ta') && s.includes('Profil: kimman'));
    for (const m of (s + read(/Mavzular/)).matchAll(/\[\[([^\]|]+)/g)) assert.ok(fs.existsSync(path.join(vault, `${m[1]}.md`)), m[1]);
  });
  await t('indeks: o\'chirilgan yozuv qidiruvdan ham yo\'qoladi, buzilgan indeks qayta quriladi', async () => {
    fs.rmSync(path.join(vault, 'Mening yozuvim.md')); await memory.reindex(); assert.deepStrictEqual(memory.search('velosiped'), []);
    memory.close(); const f = path.join(tmp, 'buzuq.db'); fs.writeFileSync(f, 'bu baza emas '.repeat(200));
    const i = createBrainIndex({ vault, file: f, log }); await i.refresh(); assert.ok(i.count() > 5 && i.search('shartnoma').length); i.close();
  });
  await t('vault ulanmagan bo\'lsa import tushunarli javob beradi', () => {
    const m2 = createMemory({ cfg: { ...cfg, OBSIDIAN_VAULT: '' }, log, facts }); const r = createBrain({ cfg, log, memory: m2, facts, home, downloads: [down] }).start(); assert.strictEqual(r.ok, false); assert.strictEqual(r.needVault, true);
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* band fayl */ }
  console.log(`\nMiya: ${pass} o'tdi, ${fail} xato`);
  process.exit(fail ? 1 : 0);
})();

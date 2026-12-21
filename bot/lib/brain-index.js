'use strict';
/**
 * Ikkinchi miya qidiruvi: Obsidian yozuvlarining lokal indeksi (Node ichidagi SQLite FTS5, npm kutubxonasiz).
 * Oldin har bir savolda vault'dagi hamma fayl qayta o'qilardi. Endi faqat o'zgargan fayllar indekslanadi, qidiruv
 * millisekundlarda ishlaydi va AI'ga faqat mos parchalar ketadi (token tejaladi). Indeks: data/brain-index.db;
 * o'chirilsa o'zi qayta quriladi, yozuvlaringizga tegmaydi.
 */
const fs = require('fs');
const path = require('path');

const VERSION = 2;
const CHUNK = 900;
const MAX_FILE = 400 * 1024;
const HUB = /^Kibriddin\/Miya\/(Miya\.md|Mavzular\/)/;   // faqat havolalar ro'yxati: qidiruvda foydasi yo'q
const SKIP = new Set(['node_modules', 'Templates', '99 Templates', 'Assets', '13 Assets', 'Archive', '12 Archive']);
const STOP = new Set(('va bilan uchun bu shu men sen siz biz ular bor yoq yo\'q nima qanday qaysi qachon qayer qayerda kim the and for that with this what how are you '
  + 'qil qilib qilish kerak haqida ham xam yoki lekin endi bir ber berib mening menga meni seni sening iltimos keyin yana hamma barcha agar '
  + 'salom assalomu alaykum rahmat raxmat ok okay hello thanks xop xo\'p ha mayli aka uka это как что для или при').split(' '));
// O'zbekcha savol inglizcha yozuvni ham topsin (AI eksportlari ko'pincha inglizcha)
const SYN = {
  loyiha: ['project'], vazifa: ['task'], ism: ['name'], ish: ['work', 'job'], mijoz: ['client', 'customer'], narx: ['price'], til: ['language'], maqsad: ['goal'],
  oila: ['family'], dastur: ['program', 'app'], ilova: ['app'], sayt: ['site', 'website'], biznes: ['business'], dizayn: ['design'], rang: ['color'], reja: ['plan'],
  kompaniya: ['company'], jamoa: ['team'], xodim: ['employee'], odat: ['habit'], sevimli: ['favorite', 'prefer'], afzal: ['prefer'], shahar: ['city'], yosh: ['age'], daromad: ['income'], xarajat: ['expense'],
};
const SUFFIX = ['larimizni', 'laringiz', 'larimiz', 'larining', 'larimni', 'lardagi', 'larini', 'lariga', 'larida', 'larim', 'laring', 'larni', 'larga', 'larda', 'lardan', 'lari', 'imizning', 'imizni', 'ingizni', 'imiz', 'ingiz', 'ning', 'imni', 'ingni', 'imga', 'imda', 'dagi', 'dan', 'lar', 'im', 'ing', 'ni', 'ga', 'da', 'si', 'i'];

const APOS = /(\p{L})['ʻʼ’‘`´](?=\p{L})/gu;
const norm = (s) => String(s || '').normalize('NFC').replace(APOS, '$1ʼ');   // ʼ — harf hisoblanadi: o'zbek bitta so'z
const denorm = (s) => String(s || '').replace(/ʼ/g, '\'');

function stem(w) {
  let s = w;
  for (let k = 0; k < 3; k++) {
    const x = SUFFIX.find((e) => s.endsWith(e) && (s.length - e.length >= 4 || SYN[denorm(s.slice(0, -e.length))]));
    if (!x) break;
    s = s.slice(0, -x.length);
  }
  return s;
}
/** Savoldan ma'noli so'zlar: [{ word, alts:[...] }]. Salomlashish va bog'lovchilar chiqarib tashlanadi. */
function terms(q) {
  const seen = new Set(); const out = [];
  for (const raw of norm(q).toLowerCase().split(/[^\p{L}\p{N}ʼ]+/u)) {
    if (raw.length < 2 || STOP.has(denorm(raw)) || (raw.length < 3 && !/\d/.test(raw))) continue;
    const s = stem(raw);
    if (seen.has(s) || STOP.has(denorm(s))) continue;
    seen.add(s);
    out.push({ word: s, alts: [s, ...(SYN[denorm(s)] || [])] });
    if (out.length >= 14) break;
  }
  return out;
}

/** Yozuvni sarlavha va xatboshi bo'yicha parchalarga bo'ladi. */
function chunks(text) {
  const body = String(text || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const out = []; let head = ''; let cur = '';
  const push = () => { const t = cur.trim(); if (t) out.push({ head, text: t }); cur = ''; };
  for (const block of body.split(/\r?\n(?=#{1,4} )|\r?\n\s*\r?\n/)) {
    const h = /^#{1,4} +(.+)/.exec(block);
    if (h) { push(); head = h[1].trim().slice(0, 120); }
    if (cur.length + block.length > CHUNK) push();
    if (block.length <= CHUNK * 1.5) cur += (cur ? '\n' : '') + block;
    else for (let i = 0; i < block.length; i += CHUNK) { cur = block.slice(i, i + CHUNK); push(); }
  }
  push();
  return out;
}

function openDb(file) {
  let DatabaseSync;
  const w = process.emitWarning;
  try { process.emitWarning = () => {}; ({ DatabaseSync } = require('node:sqlite')); } catch { return null; } finally { process.emitWarning = w; }
  const make = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    try { setup(db); } catch (e) { try { db.close(); } catch { /* */ } throw e; }   // ochiq qolsa Windows faylni o'chirtirmaydi
    return db;
  };
  const setup = (db) => {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=1500;');
    if (db.prepare('PRAGMA user_version').get().user_version !== VERSION) {
      db.exec(`DROP TABLE IF EXISTS files; DROP TABLE IF EXISTS chunks;
        CREATE TABLE files(id INTEGER PRIMARY KEY, rel TEXT UNIQUE, mtime REAL, size INTEGER);
        CREATE VIRTUAL TABLE chunks USING fts5(title, head, body, file UNINDEXED, tokenize="unicode61 remove_diacritics 2", prefix='3 4');
        PRAGMA user_version=${VERSION};`);
    }
  };
  try { return make(); } catch {
    // Buzilgan indeks: faqat o'zimiz yaratgan fayl o'chiriladi va qayta quriladi
    for (const x of ['', '-wal', '-shm']) { try { fs.rmSync(file + x, { force: true }); } catch { /* band */ } }
    try { return make(); } catch { return null; }
  }
}

function createBrainIndex({ vault, file, log = console }) {
  const db = vault ? openDb(file) : null;
  if (!db) return null;
  const q = {
    get: db.prepare('SELECT id, mtime, size FROM files WHERE rel=?'),
    addFile: db.prepare('INSERT INTO files(rel, mtime, size) VALUES(?,?,?)'),
    updFile: db.prepare('UPDATE files SET mtime=?, size=? WHERE id=?'),
    delFile: db.prepare('DELETE FROM files WHERE id=?'),
    all: db.prepare('SELECT id, rel, mtime, size FROM files'),
    count: db.prepare('SELECT count(*) AS n FROM files'),
    addChunk: db.prepare('INSERT INTO chunks(title, head, body, file) VALUES(?,?,?,?)'),
    delChunks: db.prepare('DELETE FROM chunks WHERE rowid IN (SELECT rowid FROM chunks WHERE file=?)'),
    find: db.prepare('SELECT f.rel AS rel, c.title AS title, c.head AS head, c.body AS body, bm25(chunks, 6.0, 3.0, 1.0) AS r FROM chunks c JOIN files f ON f.id = c.file WHERE chunks MATCH ? ORDER BY r LIMIT ?'),
  };
  const st = { ready: false, running: null, at: 0, dirty: false, closed: false };
  const relOf = (abs) => path.relative(vault, abs).replace(/\\/g, '/');

  function put(rel, text, mtime, size) {
    const old = q.get.get(rel);
    db.exec('BEGIN');
    try {
      let id = old && old.id;
      if (id) { q.delChunks.run(id); q.updFile.run(mtime, size, id); } else id = Number(q.addFile.run(rel, mtime, size).lastInsertRowid);
      const title = norm(path.basename(rel, '.md'));
      if (!HUB.test(rel)) for (const c of chunks(text)) q.addChunk.run(title, norm(c.head), norm(c.text), id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  /** Bitta fayl hozir yozildi: darhol indeksga. */
  function touch(abs) {
    if (st.closed) return;
    try { const s = fs.statSync(abs); if (s.size <= MAX_FILE) put(relOf(abs), fs.readFileSync(abs, 'utf8'), s.mtimeMs, s.size); } catch (e) { st.dirty = true; log.warn?.('miya indeksi:', e.message); }
  }

  async function walk(dir, depth, out) {
    let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name) && depth < 8) await walk(p, depth + 1, out); }
      else if (/\.md$/i.test(e.name)) out.push(p);
    }
  }
  /** Faqat o'zgargan fayllarni qayta o'qiydi. Bot oqimini to'xtatmaydi. */
  function refresh() {
    if (st.running) return st.running;
    if (st.closed) return Promise.resolve();
    st.running = (async () => {
      const t0 = Date.now(); const files = []; let changed = 0;
      await walk(vault, 0, files);
      const known = new Map(q.all.all().map((f) => [f.rel, f]));
      for (const p of files) {
        if (st.closed) return;
        const rel = relOf(p); const k = known.get(rel); known.delete(rel);
        let s; try { s = await fs.promises.stat(p); } catch { continue; }
        if (s.size > MAX_FILE || (k && k.mtime === s.mtimeMs && k.size === s.size)) continue;
        try { const text = await fs.promises.readFile(p, 'utf8'); if (st.closed) return; put(rel, text, s.mtimeMs, s.size); changed++; } catch (e) { log.warn?.('miya indeksi:', e.message); }
        if (changed % 20 === 0) await new Promise((r) => setImmediate(r));
      }
      for (const f of known.values()) { q.delChunks.run(f.id); q.delFile.run(f.id); }
      st.ready = true; st.at = Date.now(); st.dirty = false;
      if (changed > 50) log.info?.(`miya indeksi: ${changed} yozuv, ${Date.now() - t0} ms`);
    })().catch((e) => log.warn?.('miya indeksi:', e.message)).finally(() => { st.running = null; });
    return st.running;
  }

  const weight = (rel) => (/^Kibriddin\/Miya\/(Profil|Loyihalar|Bilim)/.test(rel) ? 1.5 : /\/Suhbatlar\//.test(rel) ? 0.85 : /^Kibriddin\/(Ishlar|Kunlik)\//.test(rel) ? 0.7 : 1.1);
  function snippet(body, ts, n) {
    const flat = denorm(body).replace(/\s+/g, ' ').trim();
    if (flat.length <= n) return flat;
    const low = norm(flat).toLowerCase(); let at = -1;
    for (const t of ts) for (const a of t.alts) { const i = low.indexOf(a); if (i >= 0 && (at < 0 || i < at)) at = i; }
    const s = Math.max(0, Math.min(at < 0 ? 0 : at - 60, flat.length - n));
    return (s ? '…' : '') + flat.slice(s, s + n).trim() + (s + n < flat.length ? '…' : '');
  }
  /** [{ rel, title, head, snippet, score, cover }]; cover — savol so'zlarining nechtasi topilgani (0..1). */
  function search(query, { limit = 5, snippetChars = 320, minCover = 0 } = {}) {
    if (st.closed) return [];
    if (st.dirty || Date.now() - st.at > 60000) refresh();
    const ts = terms(query);
    if (!ts.length) return [];
    const match = ts.map((t) => (t.alts.length > 1 ? '(' + t.alts.map((a) => `"${a}"*`).join(' OR ') + ')' : `"${t.word}"*`)).join(' OR ');
    let rows; try { rows = q.find.all(match, 60); } catch (e) { log.warn?.('miya qidiruvi:', e.message); return []; }
    const best = new Map();
    for (const r of rows) {
      const low = `${r.title} ${r.head} ${r.body}`.toLowerCase();
      const cover = ts.filter((t) => t.alts.some((a) => low.includes(a))).length / ts.length;
      if (cover < minCover) continue;
      const score = -r.r * weight(r.rel) * (0.4 + cover);
      const old = best.get(r.rel);
      if (!old || score > old.score) best.set(r.rel, { rel: r.rel, title: denorm(r.title), head: denorm(r.head), body: r.body, score, cover });
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit)
      .map(({ body, ...x }) => ({ ...x, snippet: snippet(body, ts, snippetChars) }));
  }
  function close() { st.closed = true; const end = () => { try { db.close(); } catch { /* yopilgan */ } }; if (st.running) st.running.finally(end); else end(); }
  return { search, refresh, touch, close, count: () => (st.closed ? 0 : q.count.get().n), ready: () => st.ready || (!st.closed && q.count.get().n > 0) };
}

module.exports = { createBrainIndex, terms, stem, chunks, norm };

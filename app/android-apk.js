'use strict';
/**
 * APK faylni o'rnatishdan oldin o'qish: nomi, belgisi, versiyasi, mosligi (Elektronsiz sinaladi, qo'shimcha kutubxonasiz).
 * .apk bilan birga bo'laklangan to'plamlar ham o'qiladi: .apks, .xapk, .apkm.
 * Fayl ichidagi hech narsa ishga tushirilmaydi; o'lchamlar chegaralangan, nomlar yo'l sifatida ishlatilmaydi.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');

const MB = 1024 * 1024;
const MAX_EXTRACT = 512 * MB;
// Faylning umumiy hajmi cheklanmaydi: ZIP katalogi va alohida entry’lar
// xotira/disk xavfsizligi uchun chegaralanadi. Katta APK’lar ham o‘qilishi mumkin.
const LIMIT = { list: 256 * MB, manifest: 16 * MB, table: 256 * MB, icon: 8 * MB, xml: 4 * MB };
const ABIS = ['arm64-v8a', 'x86_64', 'x86', 'armeabi-v7a', 'armeabi'];
const API = 36;
const MAX_ZIP_ENTRIES = 100000;

class BadFile extends Error {}

// ---------- ZIP ----------
async function openZip(file) {
  const fd = await fs.promises.open(file, 'r');
  try {
    const { size } = await fd.stat();
    const read = async (at, n) => { const b = Buffer.alloc(n); const { bytesRead } = await fd.read(b, 0, n, at); if (bytesRead !== n) throw new BadFile('Fayl to\'liq emas'); return b; };
    if (size < 22) throw new BadFile('Bu APK fayl emas');
    const tail = await read(Math.max(0, size - 65557), Math.min(size, 65557));
    let e = -1; for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new BadFile('Bu APK fayl emas yoki u to\'liq yuklanmagan');
    let count = tail.readUInt16LE(e + 10), len = tail.readUInt32LE(e + 12), at = tail.readUInt32LE(e + 16);
    if (at === 0xffffffff || count === 0xffff || len === 0xffffffff) {
      if (e < 20 || tail.readUInt32LE(e - 20) !== 0x07064b50) throw new BadFile('Fayl tuzilishi noto\'g\'ri');
      const z = await read(Number(tail.readBigUInt64LE(e - 12)), 56);
      if (z.readUInt32LE(0) !== 0x06064b50) throw new BadFile('Fayl tuzilishi noto\'g\'ri');
      count = Number(z.readBigUInt64LE(32)); len = Number(z.readBigUInt64LE(40)); at = Number(z.readBigUInt64LE(48));
    }
    if (count > MAX_ZIP_ENTRIES) throw new BadFile('Fayl ichidagi entry soni juda ko\'p');
    if (len > LIMIT.list || at + len > size) throw new BadFile('Fayl tuzilishi noto\'g\'ri');
    const dir = await read(at, len), entries = new Map();
    for (let i = 0, p = 0; i < count && p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50; i++) {
      const n = dir.readUInt16LE(p + 28), x = dir.readUInt16LE(p + 30), c = dir.readUInt16LE(p + 32);
      const it = { name: dir.toString('utf8', p + 46, p + 46 + n), method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), at: dir.readUInt32LE(p + 42) };
      for (let q = p + 46 + n, end = q + x; q + 4 <= end;) { // ZIP64 qo'shimchasi
        const id = dir.readUInt16LE(q), l = dir.readUInt16LE(q + 2); let v = q + 4;
        if (id === 1) for (const k of ['size', 'packed', 'at']) if (it[k] === 0xffffffff && v + 8 <= q + 4 + l) { it[k] = Number(dir.readBigUInt64LE(v)); v += 8; }
        q += 4 + l;
      }
      if (!entries.has(it.name)) entries.set(it.name, it);
      p += 46 + n + x + c;
    }
    const start = async (it) => { const h = await read(it.at, 30); if (h.readUInt32LE(0) !== 0x04034b50) throw new BadFile('Fayl tuzilishi noto\'g\'ri'); return it.at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28); };
    return {
      entries, names: [...entries.keys()],
      async read(name, max) {
        const it = entries.get(name); if (!it) return null;
        if (it.size > max || it.packed > max) throw new BadFile('Fayl ichidagi ma\'lumot juda katta');
        const raw = await read(await start(it), it.packed);
        // Ba'zi APKlarda siqish usuli ataylab noto'g'ri yozilgan: Android 0 dan boshqasini deflate deb o'qiydi
        return it.method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: max });
      },
      async extract(name, dest) {
        const it = entries.get(name);
        if (!it) throw new BadFile('Fayl ichidagi entry topilmadi');
        if (it.size > MAX_EXTRACT || it.packed > MAX_EXTRACT) throw new BadFile('Fayl ichidagi entry juda katta');
        const from = await start(it);
        const src = fs.createReadStream(file, { start: from, end: Math.max(from, from + it.packed - 1) });
        let total = 0;
        const limiter = new Transform({
          transform(chunk, encoding, callback) {
            total += chunk.length;
            if (total > MAX_EXTRACT) callback(new BadFile('Fayl ichidagi entry siqilgan holda ham juda katta'));
            else callback(null, chunk);
          },
        });
        await pipeline(...[src, ...(it.method === 0 ? [] : [zlib.createInflateRaw()]), limiter, fs.createWriteStream(dest)]);
      },
      close: () => fd.close(),
    };
  } catch (e) { await fd.close(); throw e; }
}

// ---------- Ikkilik XML va resurslar jadvali ----------
function strings(b, at) {
  const count = b.readUInt32LE(at + 8), utf8 = !!(b.readUInt32LE(at + 16) & 0x100), base = at + b.readUInt32LE(at + 20), idx = at + b.readUInt16LE(at + 2);
  return (i) => {
    if (i < 0 || i >= count) return '';
    let p = base + b.readUInt32LE(idx + i * 4);
    if (utf8) {
      p += b[p] & 0x80 ? 2 : 1; let n = b[p++]; if (n & 0x80) n = ((n & 0x7f) << 8) | b[p++];
      return b.toString('utf8', p, p + n);
    }
    let n = b.readUInt16LE(p); p += 2; if (n & 0x8000) { n = ((n & 0x7fff) << 16) | b.readUInt16LE(p); p += 2; }
    return b.toString('utf16le', p, p + n * 2);
  };
}
/** Sistema atributlarining raqamlari: siqilgan APKlarda atribut nomi o'chirilgan bo'ladi. */
const ATTR = {
  0x01010001: 'label', 0x01010002: 'icon', 0x01010003: 'name', 0x0101020c: 'minSdkVersion', 0x0101021b: 'versionCode', 0x0101021c: 'versionName', 0x01010199: 'drawable',
  0x01010402: 'viewportWidth', 0x01010403: 'viewportHeight', 0x01010404: 'fillColor', 0x01010405: 'pathData', 0x01010406: 'strokeColor', 0x01010407: 'strokeWidth',
  0x01010324: 'scaleX', 0x01010325: 'scaleY', 0x01010326: 'rotation', 0x010101b5: 'pivotX', 0x010101b6: 'pivotY', 0x0101045a: 'translateX', 0x0101045b: 'translateY',
};
function xml(b) {
  if (!b || b.length < 8 || b.readUInt16LE(0) !== 3) return null;
  const root = { tag: '', attrs: {}, kids: [] }, stack = [root]; let str = () => '', map = [];
  for (let p = b.readUInt16LE(2); p + 8 <= b.length;) {
    const type = b.readUInt16LE(p), size = b.readUInt32LE(p + 4); if (size < 8) break;
    if (type === 0x0001) str = strings(b, p);
    else if (type === 0x0180) { map = []; for (let q = p + 8; q + 4 <= p + size; q += 4) map.push(b.readUInt32LE(q)); }
    else if (type === 0x0102) {
      const x = p + b.readUInt16LE(p + 2), node = { tag: str(b.readInt32LE(x + 4)), attrs: {}, kids: [] };
      const first = x + b.readUInt16LE(x + 8), step = b.readUInt16LE(x + 10), n = b.readUInt16LE(x + 12);
      for (let i = 0, q = first; i < n; i++, q += step) {
        const k = b.readInt32LE(q + 4), t = b[q + 15], data = b.readUInt32LE(q + 16);
        node.attrs[ATTR[map[k]] || str(k)] = { t, data, s: t === 3 ? str(data) : '' };
      }
      stack[stack.length - 1].kids.push(node); if (stack.length < 200) stack.push(node); else throw new BadFile('Fayl tuzilishi noto\'g\'ri');
    } else if (type === 0x0103 && stack.length > 1) stack.pop();
    p += size;
  }
  return root.kids[0] || null;
}
function table(b) {
  if (!b || b.length < 12 || b.readUInt16LE(0) !== 2) return () => [];
  let str = () => ''; const packs = new Map();
  for (let p = b.readUInt16LE(2); p + 8 <= b.length;) {
    const type = b.readUInt16LE(p), size = b.readUInt32LE(p + 4); if (size < 8) break;
    if (type === 1) str = strings(b, p);
    else if (type === 0x0200) {
      const types = new Map();
      for (let q = p + b.readUInt16LE(p + 2); q + 8 <= p + size;) {
        const s = b.readUInt32LE(q + 4); if (s < 8) break;
        if (b.readUInt16LE(q) === 0x0201) { const id = b[q + 8]; if (!types.has(id)) types.set(id, []); types.get(id).push(q); }
        q += s;
      }
      packs.set(b.readUInt32LE(p + 8) & 0xff, types);
    }
    p += size;
  }
  return (id) => {
    const out = [], entry = id & 0xffff;
    for (const q of packs.get(id >>> 24)?.get((id >>> 16) & 0xff) || []) {
      const head = b.readUInt16LE(q + 2), flags = b[q + 9], count = b.readUInt32LE(q + 12), from = q + b.readUInt32LE(q + 16); let off = -1;
      if (flags & 1) { for (let i = 0; i < count; i++) if (b.readUInt16LE(q + head + i * 4) === entry) { off = b.readUInt16LE(q + head + i * 4 + 2) * 4; break; } }
      else if (entry < count) { if (flags & 2) { off = b.readUInt16LE(q + head + entry * 2); off = off === 0xffff ? -1 : off * 4; } else off = b.readInt32LE(q + head + entry * 4); }
      if (off < 0) continue;
      const e = from + off, f = b.readUInt16LE(e + 2); let t, data;
      if (f & 8) { t = f >> 8; data = b.readUInt32LE(e + 4); } else { if (f & 1) continue; t = b[e + 11]; data = b.readUInt32LE(e + 12); }
      out.push({ lang: b[q + 28] ? b.toString('latin1', q + 28, q + 30) : '', density: b.readUInt16LE(q + 34), night: head > 53 && (b[q + 53] & 0x30) === 0x20, sdk: b.readUInt16LE(q + 44), t, data, s: t === 3 ? str(data) : '' });
    }
    return out;
  };
}

/** Havolalarni oxirigacha ochadi (@string/... → matn, @color/... → rang). */
function resolver(find) {
  const all = (v, deep = 0) => (!v ? [] : v.t !== 1 ? [v] : deep > 8 ? [] : find(v.data).flatMap((r) => (r.t === 1 ? all(r, deep + 1).map((x) => ({ ...x, density: r.density || x.density })) : [r])));
  const text = (v) => { const list = all(v).filter((x) => x.t === 3 && x.s); for (const l of ['uz', '', 'en', 'ru']) { const hit = list.find((x) => (x.lang || '') === l); if (hit) return hit.s; } return list[0]?.s || ''; };
  const day = (v) => { const list = all(v).filter((x) => !x.night); return list.find((x) => x.t >= 0x1c && x.t <= 0x1f) || null; };
  return { all, text, day };
}

// ---------- Belgi ----------
const mime = (b) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b.toString('latin1', 0, 4) === 'RIFF' ? 'image/webp' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : '');
const uri = (type, b) => `data:${type};base64,${b.toString('base64')}`;
const float = (a, d = 0) => { if (!a) return d; if (a.t === 4) { const b = Buffer.alloc(4); b.writeUInt32LE(a.data); const f = b.readFloatLE(0); return Number.isFinite(f) ? f : d; } return a.t === 0x10 ? a.data | 0 : d; };
const paint = (data) => { const h = (data >>> 0).toString(16).padStart(8, '0'); return { color: `#${h.slice(2)}`, alpha: parseInt(h.slice(0, 2), 16) / 255 }; };

function vector(root, res, color) {
  let id = 0, count = 0; const defs = [];
  const fill = (a, node, name) => {
    const c = a && color(a); if (c) return paint(c.data);
    // Gradient ichki teg bo'lib keladi: birinchi rangi olinadi
    const g = node.kids.find((k) => k.tag === 'attr' && k.attrs.name?.s.endsWith(name));
    const item = g?.kids[0], first = item && (item.attrs.startColor || item.kids[0]?.attrs.color);
    const f = first && color(first); return f ? paint(f.data) : null;
  };
  const walk = (node) => node.kids.map((k) => {
    if (++count > 3000) return '';
    if (k.tag === 'group') {
      const f = (n, d) => float(k.attrs[n], d), px = f('pivotX', 0), py = f('pivotY', 0);
      const clip = k.kids.find((c) => c.tag === 'clip-path'), d = clip?.attrs.pathData && res.text(clip.attrs.pathData); let use = '';
      if (d && /^[\w\s.,+-]*$/.test(d)) { defs.push(`<clipPath id="c${++id}"><path d="${d}"/></clipPath>`); use = ` clip-path="url(#c${id})"`; }
      return `<g transform="translate(${f('translateX', 0) + px} ${f('translateY', 0) + py}) rotate(${f('rotation', 0)}) scale(${f('scaleX', 1)} ${f('scaleY', 1)}) translate(${-px} ${-py})"${use}>${walk(k)}</g>`;
    }
    if (k.tag !== 'path') return '';
    const d = k.attrs.pathData ? res.text(k.attrs.pathData) : ''; if (!d || d.length > 200000 || !/^[\w\s.,+-]*$/.test(d)) return '';
    const f = fill(k.attrs.fillColor, k, 'fillColor'), s = fill(k.attrs.strokeColor, k, 'strokeColor');
    return `<path d="${d}" fill="${f ? f.color : 'none'}" fill-opacity="${(f ? f.alpha : 1) * float(k.attrs.fillAlpha, 1)}"${k.attrs.fillType?.data === 1 ? ' fill-rule="evenodd"' : ''}${s ? ` stroke="${s.color}" stroke-opacity="${s.alpha}" stroke-width="${float(k.attrs.strokeWidth, 0)}"` : ''}/>`;
  }).join('');
  const w = float(root.attrs.viewportWidth, 24) || 24, h = float(root.attrs.viewportHeight, 24) || 24, body = walk(root);
  return body ? { w, h, body: `<defs>${defs.join('')}</defs>${body}` } : null;
}

async function iconOf(zip, find, ref) {
  const res = resolver(find), color = (a) => res.day(a);
  const load = async (name) => { try { return await zip.read(name, LIMIT.icon); } catch { return null; } };
  const files = (v) => res.all(v).filter((x) => x.t === 3 && zip.entries.has(x.s));
  /** Bitta qatlam: rasm, vektor yoki rang. SVG bo'lagi qaytadi (108x108 maydonda). */
  async function layer(v, deep = 0) {
    if (!v || deep > 6) return '';
    const c = color(v); if (c) { const p = paint(c.data); return `<rect width="108" height="108" fill="${p.color}" fill-opacity="${p.alpha}"/>`; }
    for (const f of files(v).sort((a, b) => best(b) - best(a))) {
      const b = await load(f.s); if (!b) continue;
      const type = mime(b); if (type) return `<image width="108" height="108" href="${uri(type, b)}"/>`;
      const root = xml(b); if (!root) continue;
      if (root.tag === 'vector') { const s = vector(root, res, color); if (s) return `<svg width="108" height="108" viewBox="0 0 ${s.w} ${s.h}">${s.body}</svg>`; }
      const inner = root.attrs.drawable || root.attrs.src || root.kids.find((k) => k.attrs.drawable)?.attrs.drawable;
      if (inner) { const s = await layer(inner, deep + 1); if (s) return s; }
      const solid = root.kids.find((k) => k.tag === 'solid')?.attrs.color || root.kids.find((k) => k.tag === 'gradient')?.attrs.startColor;
      const p = solid && color(solid); if (p) return `<rect width="108" height="108" fill="${paint(p.data).color}"/>`;
    }
    return '';
  }
  const best = (x) => (x.density >= 0xfffe ? 330 : x.density > 480 ? 300 : x.density || 160);
  const list = files(ref);
  for (const f of [...list].sort((a, b) => best(b) - best(a))) {
    const b = await load(f.s); if (!b) continue;
    const type = mime(b); if (type) return uri(type, b);
    const root = xml(b); if (!root) continue;
    if (root.tag === 'adaptive-icon') {
      const part = async (tag) => { const k = root.kids.find((x) => x.tag === tag); return k ? (k.attrs.drawable ? layer(k.attrs.drawable) : '') : ''; };
      const [back, front] = [await part('background'), await part('foreground')];
      if (front) return uri('image/svg+xml', Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72" width="192" height="192">${back || '<rect width="108" height="108" fill="#fff"/>'}${front}</svg>`));
    } else { const s = await layer({ t: 3, s: f.s, data: 0 }); if (s) return uri('image/svg+xml', Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="192" height="192">${s}</svg>`)); }
  }
  return '';
}

// ---------- APK ----------
const ID = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
async function readApk(file, { light = false } = {}) {
  const zip = await openZip(file);
  try {
    const top = xml(await zip.read('AndroidManifest.xml', LIMIT.manifest));
    if (!top || top.tag !== 'manifest') throw new BadFile('Bu Android ilovasi emas');
    const pkg = top.attrs.package?.s || ''; if (!ID.test(pkg)) throw new BadFile('Ilova nomi noto\'g\'ri yozilgan');
    const abis = ABIS.filter((a) => zip.names.some((n) => n.startsWith(`lib/${a}/`) && n.endsWith('.so')));
    const permissions = top.kids.filter((k) => k.tag === 'uses-permission' || k.tag === 'uses-permission-sdk-23')
      .map((k) => k.attrs.name?.s).filter(Boolean);
    const out = { pkg, split: top.attrs.split?.s || '', code: top.attrs.versionCode?.data || 0, abis, native: zip.names.some((n) => /^lib\/[^/]+\/.+\.so$/.test(n)), permissions: [...new Set(permissions)] };
    if (light || out.split) return out;
    const app = top.kids.find((k) => k.tag === 'application');
    let find = () => []; try { find = table(await zip.read('resources.arsc', LIMIT.table)); } catch { /* nomsiz ham o'rnatiladi */ }
    const res = resolver(find), sdk = top.kids.find((k) => k.tag === 'uses-sdk')?.attrs.minSdkVersion;
    let label = '', icon = '';
    try { label = res.text(app?.attrs.label); } catch { /* */ }
    try { icon = await iconOf(zip, find, app?.attrs.icon); } catch { /* belgisiz */ }
    const starts = (app?.kids || []).some((a) => /^activity(-alias)?$/.test(a.tag) && a.kids.some((f) => f.tag === 'intent-filter' && f.kids.some((c) => c.tag === 'category' && /\.(LEANBACK_)?LAUNCHER$/.test(c.attrs.name?.s || ''))));
    const needs = (top.attrs.requiredSplitTypes?.s || '') !== '' || app?.kids.some((k) => k.tag === 'meta-data' && k.attrs.name?.s === 'com.android.vending.splits.required' && k.attrs.value?.data) || false;
    return { ...out, label: label.replace(/\s+/g, ' ').trim().slice(0, 80) || pkg, version: (res.text(top.attrs.versionName) || '').slice(0, 40), minSdk: sdk?.t === 0x10 ? sdk.data : 1, icon, starts, needs };
  } finally { await zip.close(); }
}
/** O'rnatib bo'lmasa sababi, aks holda ''. */
function problemOf(a, single = true, runtime = { api: API, abis: ABIS }) {
  const api = runtime.api || API;
  const supportedAbis = runtime.abis || ABIS;
  if (a.minSdk > api) return `Bu ilova yangiroq Android talab qiladi (kerak: ${a.minSdk}-daraja, bizda ${api}). Ilovaning eskiroq versiyasini toping.`;
  if (a.native && (!a.abis.length || !a.abis.some((abi) => supportedAbis.includes(abi)))) return 'Bu ilova ushbu Android runtime’ining protsessor turiga mos emas.';
  if (single && a.needs) return 'Bu faylda ilovaning faqat bir qismi bor. To\'liq to\'plamni (.apks, .xapk yoki .apkm) tanlang.';
  if (!a.starts) return 'Bu faylda ochiladigan ilova yo\'q (u boshqa ilovaga qo\'shimcha).';
  return '';
}

/**
 * Faylni o'qiydi. To'plam bo'lsa kerakli bo'laklarini work papkasiga chiqaradi.
 * Qaytaradi: { pkg, label, version, code, icon, files: [...], obb: [{ from, name }], problem }.
 */
async function inspect(file, work, runtime = { api: API, abis: ABIS }) {
  const zip = await openZip(file); let names;
  try {
    names = zip.names;
    if (names.includes('AndroidManifest.xml')) { const a = await readApk(file); return { ...a, files: [file], obb: [], problem: problemOf(a, true, runtime) }; }
    let parts = names.filter((n) => /\.apk$/i.test(n) && !/(^|\/)(standalones|instant)\//.test(n));
    const whole = names.find((n) => /(^|\/)universal\.apk$/i.test(n)); if (whole) parts = [whole];
    if (!parts.length || parts.length > 400) throw new BadFile('Bu faylda Android ilovasi topilmadi');
    // Faqat runtime qo‘llab-quvvatlaydigan protsessor turi olinadi; tarjima bor bo‘lsa ARM ham tanlanishi mumkin.
    const runtimeAbis = Array.isArray(runtime.abis) && runtime.abis.length ? runtime.abis : ABIS;
    const abiOf = (n) => ABIS.find((a) => new RegExp(`(^|[._/-])${a.replace(/-/g, '[_-]')}(_\\d+)?\\.apk$`, 'i').test(n));
    const available = ABIS.find((a) => parts.some((n) => abiOf(n) === a));
    const have = runtimeAbis.find((a) => parts.some((n) => abiOf(n) === a)) || available;
    parts = parts.filter((n) => !abiOf(n) || abiOf(n) === have);
    fs.mkdirSync(work, { recursive: true });
    const read = [];
    for (const [i, n] of parts.entries()) { const to = path.join(work, `qism-${i}.apk`); await zip.extract(n, to); read.push({ file: to, ...(await readApk(to, { light: true })) }); }
    const base = read.find((r) => !r.split); if (!base) throw new BadFile('To\'plamda ilovaning asosiy qismi yo\'q');
    const mine = read.filter((r) => r.pkg === base.pkg && (r === base || r.split) && r.code === base.code), seen = new Set();
    const files = mine.filter((r) => !seen.has(r.split) && seen.add(r.split)).map((r) => r.file);
    const obb = [];
    for (const n of names.filter((x) => /\.obb$/i.test(x)).slice(0, 4)) {
      const name = path.posix.basename(n); if (!/^(main|patch)\.\d+\.[\w.]+\.obb$/.test(name) || !name.endsWith(`.${base.pkg}.obb`)) continue;
      const to = path.join(work, `obb-${obb.length}`); await zip.extract(n, to); obb.push({ from: to, name });
    }
    const a = await readApk(base.file), abis = [...new Set(mine.flatMap((r) => r.abis))], native = mine.some((r) => r.native);
    return { ...a, abis, native, files, obb, problem: problemOf({ ...a, abis, native }, files.length === 1, runtime) };
  } finally { await zip.close(); }
}

module.exports = { inspect, readApk, problemOf, openZip, BadFile, ID, API, ABIS, LIMIT, MAX_ZIP_ENTRIES };

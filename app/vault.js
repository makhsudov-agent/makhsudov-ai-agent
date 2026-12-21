'use strict';
/**
 * Obsidian vaultini avtomatik topish, yaratish va ochish.
 * Obsidian o'z vaultlari ro'yxatini %APPDATA%/obsidian/obsidian.json da saqlaydi: shu ro'yxat birinchi manba.
 * Ro'yxat bo'sh bo'lsa, odatiy papkalarda `.obsidian` bor papkalar qidiriladi (chuqurligi 2, tez).
 */
const fs = require('fs');
const path = require('path');

const isVault = (dir) => { try { return fs.statSync(path.join(dir, '.obsidian')).isDirectory(); } catch { return false; } };
const isDir = (dir) => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };
const SKIP = new Set(['node_modules', '.git', 'AppData', '$RECYCLE.BIN', 'System Volume Information', 'Windows', 'Program Files', 'Program Files (x86)', 'ProgramData']);

function countNotes(dir, max = 2000) {
  let n = 0; const stack = [[dir, 0]];
  while (stack.length && n < max) {
    const [d, depth] = stack.pop();
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory()) { if (depth < 6) stack.push([path.join(d, e.name), depth + 1]); } else if (/\.md$/i.test(e.name)) n++;
    }
  }
  return n;
}

function scanFolder(root, depth, out) {
  if (isVault(root)) { out.add(root); return; }
  if (depth <= 0) return;
  let list; try { list = fs.readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const e of list.slice(0, 200)) if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) scanFolder(path.join(root, e.name), depth - 1, out);
}

/** Kompyuterdagi vaultlar: eng ko'p yozuvli va oxirgi ochilgani birinchi. */
function findVaults({ appData, home, documents, desktop, downloads, configured = '' }) {
  const seen = new Map();
  const add = (p, extra = {}) => { if (!p || !isDir(p)) return; const k = path.resolve(p).toLowerCase(); seen.set(k, { path: path.resolve(p), name: path.basename(p), ts: 0, open: false, ...seen.get(k), ...extra }); };
  if (configured) add(configured, { configured: true });
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(appData, 'obsidian', 'obsidian.json'), 'utf8'));
    for (const v of Object.values(cfg.vaults || {})) if (typeof v?.path === 'string') add(v.path, { ts: Number(v.ts) || 0, open: !!v.open });
  } catch { /* Obsidian o'rnatilmagan yoki hali ochilmagan */ }
  const found = new Set();
  const roots = [documents, desktop, downloads, home && path.join(home, 'Obsidian')].filter(Boolean);
  if (downloads) roots.push(path.join(downloads, 'Obsidian'));
  for (const r of new Set(roots)) scanFolder(r, 2, found);
  for (const p of found) add(p);
  return [...seen.values()].map((v) => ({ ...v, notes: countNotes(v.path), valid: isVault(v.path) }))
    .sort((a, b) => (b.configured ? 1 : 0) - (a.configured ? 1 : 0) || b.notes - a.notes || b.ts - a.ts);
}

/** Yangi vault: bor papka va fayllarga tegilmaydi. */
function createVault(documents, name = 'Ikkinchi miya') {
  const safe = String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 60) || 'Ikkinchi miya';
  const dir = path.join(documents, safe);
  fs.mkdirSync(path.join(dir, '.obsidian'), { recursive: true });
  const readme = path.join(dir, 'Boshlash.md');
  if (!fs.existsSync(readme)) fs.writeFileSync(readme, '# Ikkinchi miya\n\nBu papka Obsidian vaulti. Agent o\'z yozuvlarini `Kibriddin/` papkasida saqlaydi, qolgan joylar sizniki.\n', 'utf8');
  return dir;
}

/**
 * Yangi vaultni Obsidian ro'yxatiga qo'shish: birinchi ochilishda o'zi chiqadi.
 * Faqat ro'yxat hali yo'q bo'lsa yoziladi: mavjud sozlamaga tegilmaydi.
 */
function registerVault(appData, dir) {
  const file = path.join(appData, 'obsidian', 'obsidian.json');
  if (fs.existsSync(file)) return false;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const id = require('crypto').randomBytes(8).toString('hex');
    fs.writeFileSync(file, JSON.stringify({ vaults: { [id]: { path: dir, ts: Date.now(), open: true } } }), 'utf8');
    return true;
  } catch { return false; }
}

/** obsidian:// havolasi faqat vault ichidagi yo'l uchun. */
function openUri(vault, rel = '') {
  const root = path.resolve(vault); const full = path.resolve(root, rel);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return `obsidian://open?path=${encodeURIComponent(full)}`;
}

module.exports = { findVaults, createVault, registerVault, openUri, isVault, countNotes };

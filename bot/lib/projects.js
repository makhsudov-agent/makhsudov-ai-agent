'use strict';
/** projects/ papkasi bilan ishlash: ro'yxat, oxirgi o'zgargan loyiha, fayl daraxti, ZIP. */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', '.next', 'dist-cache']);

function newestMtime(dir, depth = 4) {
  let max = 0;
  try {
    max = fs.statSync(dir).mtimeMs;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth > 0) max = Math.max(max, newestMtime(p, depth - 1)); }
      else { try { max = Math.max(max, fs.statSync(p).mtimeMs); } catch { /* o'tkazib yuboriladi */ } }
    }
  } catch { /* papka yo'q */ }
  return max;
}

/** `_` bilan boshlanadigan (ichki) papkalar ro'yxatga kirmaydi. */
function listProjects(projectsDir) {
  let entries = [];
  try { entries = fs.readdirSync(projectsDir, { withFileTypes: true }); } catch { return []; }
  return entries
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => ({ name: d.name, mtime: newestMtime(path.join(projectsDir, d.name), 3) }))
    .sort((a, b) => b.mtime - a.mtime);
}

function latestProject(projectsDir, since) {
  const best = listProjects(projectsDir).find((p) => p.mtime >= since);
  return best ? best.name : null;
}

/** Foydalanuvchi matnidan haqiqiy loyiha nomini topadi (faqat mavjud papkalar, katta-kichik harfga e'tiborsiz). */
function findProject(projectsDir, name) {
  const want = String(name || '').trim().toLowerCase();
  if (!want) return null;
  const all = listProjects(projectsDir);
  return (all.find((p) => p.name.toLowerCase() === want) || all.find((p) => p.name.toLowerCase().startsWith(want)) || {}).name || null;
}

/** Fayl daraxti (tekis ro'yxat): [{ path, dir, size }], limit bilan. */
function fileTree(root, { depth = 4, limit = 400 } = {}) {
  const out = [];
  (function walk(dir, rel, d) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name));
    for (const e of entries) {
      if (out.length >= limit) return;
      if (SKIP.has(e.name)) continue;
      const p = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.push({ path: r, dir: true, size: 0 });
        if (d < depth) walk(p, r, d + 1);
      } else {
        let size = 0; try { size = fs.statSync(p).size; } catch { /* yo'q */ }
        out.push({ path: r, dir: false, size });
      }
    }
  })(root, '', 0);
  return out;
}

// Windows'ning o'z bsdtar'i ZIP (-a) yarata oladi; PATH'da Git'ning GNU tar'i birinchi kelsa ZIP buziladi, shuning uchun aniq yo'l
const TAR_BIN = (() => {
  if (process.platform !== 'win32') return 'tar';
  const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return fs.existsSync(sys) ? sys : 'tar';
})();

function zipDir(dir, outDir) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(outDir, { recursive: true });
    const out = path.join(outDir, `${path.basename(dir)}-${Date.now()}.zip`);
    execFile(TAR_BIN, ['-a', '-c', '-f', out, '--exclude', 'node_modules', '--exclude', '.git', '--exclude', '__pycache__', '-C', path.dirname(dir), path.basename(dir)],
      { windowsHide: true, maxBuffer: 1 << 24 }, (err) => (err ? reject(err) : resolve(out)));
  });
}

module.exports = { listProjects, latestProject, findProject, fileTree, zipDir, newestMtime };

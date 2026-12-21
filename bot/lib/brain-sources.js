'use strict';
/**
 * Ikkinchi miya manbalari: shu kompyuterdagi AI eksportlari (ChatGPT, Claude, Google Takeout), Claude Code xotirasi
 * va seanslarini topadi. Faqat ro'yxat tuzadi: arxivning ichidan fayl nomlari o'qiladi, xolos.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { listZip } = require('./zip-reader');

const LABEL = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', 'claude-code': 'Claude Code', md: 'Yozuvlar' };
const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 12);
const base = (n) => n.split('/').pop();
const readDir = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const tick = () => new Promise((r) => setImmediate(r));

function walkAny(dir, depth, out = []) {
  for (const e of readDir(dir)) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) walkAny(p, depth - 1, out); } else if (out.length < 3000) out.push(p);
  }
  return out;
}
const walkMd = (dir, max = 2000) => walkAny(dir, 6).filter((p) => /\.(md|markdown|txt)$/i.test(p)).slice(0, max);

/** Fayl nomlariga qarab arxiv turi (Takeout papkalari nomi tilga qarab o'zgaradi, shuning uchun faqat «gemini» qidiriladi). */
function kindOf(names) {
  const has = (re) => names.some((n) => re.test(base(n)));
  const conv = has(/^conversations(-\d+)?\.json$/i);
  if (conv && has(/^(chat\.html|message_feedback\.json|user\.json|shared_conversations\.json|user_settings\.json)$/i)) return 'chatgpt';
  if (conv && has(/^(users|projects|memories)\.json$/i)) return 'claude';
  if (names.some((n) => /gemini/i.test(n) && /\.(json|html)$/i.test(n))) return 'gemini';
  return conv ? 'conv' : '';
}

function createSources({ home, downloads = null, previous = () => null }) {
  let folders = downloads;

  /** Downloads ko'chirilgan bo'lishi mumkin (masalan, D: diskka): Windows sozlamasidan olinadi. */
  function searchFolders() {
    if (folders) return Promise.resolve(folders);
    return new Promise((res) => {
      const std = ['Downloads', 'Desktop', 'Documents', 'OneDrive/Downloads', 'OneDrive/Desktop', 'OneDrive/Documents'].map((x) => path.join(home, x));
      const done = (extra) => { folders = [...new Set([...extra, ...std].map((x) => path.resolve(x)))].filter((x) => fs.existsSync(x)); res(folders); };
      if (process.platform !== 'win32') { done([]); return; }
      execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders'], { windowsHide: true, timeout: 5000 }, (e, out) => {
        const ex = [];
        for (const m of String(out || '').matchAll(/^\s+(\{374DE290-123F-4565-9164-39C4925E467B\}|Desktop|Personal)\s+REG_\w+\s+(.+?)\s*$/gmi)) ex.push(m[2].replace(/%([^%]+)%/g, (x, n) => process.env[n] || x));
        done(ex);
      });
    });
  }
  function describe(kind, p, st, extra = {}) {
    const id = hash(`${kind}|${path.resolve(p).toLowerCase()}`);
    const prev = previous(id);
    return {
      id, kind, label: LABEL[kind] || 'AI eksporti', path: p, name: path.basename(p), size: st.size, mtime: st.mtimeMs,
      imported: prev ? prev.at : 0, fresh: !prev || prev.stamp !== `${st.size}:${Math.round(st.mtimeMs)}`, result: prev ? prev.result : null, ...extra,
    };
  }
  /** Bitta arxiv yoki papka: tanish bo'lsa manba, aks holda null. */
  function peek(p, isDir) {
    try {
      const st = fs.statSync(p);
      if (!isDir) { const k = kindOf(listZip(p).entries.map((e) => e.name)); return k ? describe(k, p, st) : null; }
      const k = kindOf(readDir(p).map((e) => e.name));
      if (k) return describe(k, p, st, { dir: true });
      if (/^(takeout|gemini)/i.test(path.basename(p)) && kindOf(walkAny(p, 4).map((x) => path.relative(p, x).replace(/\\/g, '/'))) === 'gemini') return describe('gemini', p, st, { dir: true });
      if (/claude-memor|memory-export|ai-memory/i.test(path.basename(p)) && walkMd(p, 60).length) return describe('md', p, st, { dir: true, label: 'Claude xotirasi' });
    } catch { /* o'qib bo'lmaydigan yoki yarim yuklangan arxiv */ }
    return null;
  }
  /** Egasi o'zi tanlagan fayl yoki papka. */
  function pick(p) {
    const st = fs.statSync(p);
    if (!st.isDirectory()) return peek(p, false);
    return peek(p, true) || (walkMd(p, 5).length ? describe('md', p, st, { dir: true }) : null);
  }

  /** Claude Code: ~/.claude ichidagi xotira fayllari, umumiy ko'rsatmalar va seanslar. */
  function codeSources() {
    const out = []; const root = path.join(home, '.claude', 'projects');
    const mem = []; const ses = []; let size = 0; let newest = 0;
    for (const d of readDir(root)) {
      if (!d.isDirectory()) continue;
      const dir = path.join(root, d.name);
      for (const f of readDir(path.join(dir, 'memory'))) if (/\.md$/i.test(f.name) && f.name !== 'MEMORY.md') mem.push(path.join(dir, 'memory', f.name));
      for (const f of readDir(dir)) {
        if (!/\.jsonl$/i.test(f.name)) continue;
        try { const p = path.join(dir, f.name); const st = fs.statSync(p); if (st.size > 20000) { ses.push(p); size += st.size; newest = Math.max(newest, st.mtimeMs); } } catch { /* ketgan */ }
      }
    }
    for (const p of [path.join(home, '.claude', 'CLAUDE.md'), path.join(home, '.gemini', 'GEMINI.md'), path.join(home, '.codex', 'AGENTS.md')]) { try { if (fs.statSync(p).size > 20) mem.push(p); } catch { /* yo'q */ } }
    if (mem.length) {
      let m = 0; let z = 0;
      for (const p of mem) { const st = fs.statSync(p); m = Math.max(m, st.mtimeMs); z += st.size; }
      out.push(describe('md', path.join(root, '_memory_'), { size: z, mtimeMs: m }, { files: mem, name: `${mem.length} ta xotira fayli`, label: 'Claude Code xotirasi', local: true }));
    }
    if (ses.length) out.push(describe('claude-code', root, { size, mtimeMs: newest }, { files: ses, name: `${ses.length} ta seans`, label: 'Claude Code suhbatlari', local: true }));
    return out;
  }

  async function scan() {
    const list = [];
    for (const dir of await searchFolders()) {
      for (const e of readDir(dir).slice(0, 3000)) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!/chatgpt|openai|claude|gemini|takeout|memory|export|data-/i.test(e.name)) continue;
          const s = peek(p, true);
          if (s) { list.push(s); continue; }
          for (const c of readDir(p).slice(0, 40)) if (c.isDirectory()) { const x = peek(path.join(p, c.name), true); if (x) list.push(x); }
        } else if (/\.zip$/i.test(e.name)) { const s = peek(p, false); if (s) list.push(s); await tick(); }
      }
    }
    return [...list, ...codeSources()].sort((a, b) => b.mtime - a.mtime);
  }
  return { scan, pick };
}

module.exports = { createSources, kindOf, walkAny, walkMd, hash, readDir, LABEL };

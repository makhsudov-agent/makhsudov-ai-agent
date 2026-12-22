'use strict';
/**
 * Yangilanish paketini yuklash (Elektronsiz sinaladi).
 *  - umumiy vaqt chegarasi yo'q: faqat ma'lumot kelmay qolsa (stallMs) ulanish uziladi, sekin internetda ham oxiriga yetadi;
 *  - uzilsa, kelgan joyidan davom etadi (Range) va o'zi qayta urinadi;
 *  - avval yuklangan va SHA-256 to'g'ri fayl qayta yuklanmaydi;
 *  - fayl faqat hajm va SHA-256 mos kelgandagina tayyor hisoblanadi.
 */
const fs = require('fs');
const path = require('path');
const { verifyFileSha256 } = require('../bot/lib/updater');

const HARD_MAX = 500 * 1024 * 1024;
const PACKAGE_RE = /^v[A-Za-z0-9._-]+-Makhsudov-AI-Agent-Setup-[A-Za-z0-9._-]+\.exe(?:\.[0-9a-f]{12}\.part)?$/;

class Fatal extends Error {}
const safe = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_');
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return 0; } };

function packagePath(dir, { version, url }) {
  return path.join(dir, `v${safe(version)}-${safe(path.basename(new URL(url).pathname))}`);
}

/** Manifestni yuklashdan oldin tekshiradi; muammo bo'lsa tushunarli matn, aks holda ''. */
function packageProblem({ url, sha256, bytes }) {
  let u;
  try { u = new URL(url); } catch { return 'Yangilanish manzili noto\'g\'ri.'; }
  if (u.protocol !== 'https:' || !/\.exe$/i.test(u.pathname)) return 'Yangilanish manzili xavfsiz emas (faqat HTTPS va .exe).';
  if (!/^[0-9a-f]{64}$/i.test(String(sha256 || ''))) return 'Yangilanishning nazorat kodi (SHA-256) yo\'q, xavfsizlik uchun yuklanmadi.';
  if (Number(bytes) > HARD_MAX) return 'Yangilanish fayli haddan tashqari katta.';
  return '';
}

/** Shu versiya fayli to'liq yuklanganmi (tez tekshiruv: faqat hajm; SHA-256 o'rnatishdan oldin albatta tekshiriladi). */
function isDownloaded(dir, pkg) {
  try { return Number(pkg.bytes) > 0 && sizeOf(packagePath(dir, pkg)) === Number(pkg.bytes); } catch { return false; }
}

/** Boshqa versiyalarning eski paketlarini o'chiradi: faqat shu modul yaratgan nomlar. */
function cleanOld(dir, keep) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names) {
    if (!PACKAGE_RE.test(name) || keep.includes(name)) continue;
    try { fs.rmSync(path.join(dir, name), { force: true }); } catch { /* band bo'lsa keyingi safar */ }
  }
}

async function downloadPackage({
  dir, version, url, sha256, bytes = 0, onProgress = () => {}, fetchImpl = globalThis.fetch,
  stallMs = 45000, retries = 6, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now,
}) {
  const problem = packageProblem({ url, sha256, bytes });
  if (problem) throw new Error(problem);
  fs.mkdirSync(dir, { recursive: true });
  const target = packagePath(dir, { version, url });
  // .part nomida nazorat kodi bor: qayta chiqarilgan paketning eski bo'lagi yangisiga ulanib qolmaydi
  const part = `${target}.${String(sha256).slice(0, 12).toLowerCase()}.part`;
  const expected = Number(bytes) > 0 ? Number(bytes) : 0;
  const maxBytes = expected || HARD_MAX;

  if (fs.existsSync(target)) {
    if (await verifyFileSha256(target, sha256)) { cleanOld(dir, [path.basename(target)]); return { path: target, reused: true, bytes: sizeOf(target) }; }
    fs.rmSync(target, { force: true });
  }

  let total = expected; let speedAt = now(); let speedFrom = sizeOf(part); let speed = 0;
  const report = (received, state = 'loading') => {
    const t = now();
    if (t - speedAt >= 1000) { speed = Math.max(0, (received - speedFrom) / ((t - speedAt) / 1000)); speedAt = t; speedFrom = received; }
    onProgress({ state, received, total, speed, percent: total ? Math.min(99, Math.floor(received / total * 100)) : 0 });
  };

  /** Bitta ulanish. To'liq tugasa true; uzilsa xato (Fatal bo'lsa qayta urinilmaydi). */
  async function attempt() {
    let from = sizeOf(part);
    if (from > maxBytes) { fs.rmSync(part, { force: true }); from = 0; }
    if (expected && from === expected) return true;
    const ctl = new AbortController();
    let timer = setTimeout(() => ctl.abort(), stallMs);
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), stallMs); };
    let fd = null;
    try {
      const res = await fetchImpl(url, { signal: ctl.signal, headers: from ? { range: `bytes=${from}-` } : {} });
      if (new URL(res.url || url).protocol !== 'https:') throw new Fatal('Yuklash manzili HTTPS emas.');
      if (res.status === 416) { fs.rmSync(part, { force: true }); throw new Error('bo\'lak mos emas'); }
      if (res.status === 404 || res.status === 403 || res.status === 410) throw new Fatal(`Yangilanish fayli serverda topilmadi (HTTP ${res.status}).`);
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const range = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(res.headers.get('content-range') || '');
      const resumed = res.status === 206 && range && Number(range[1]) === from;
      if (res.status === 206 && !resumed) { fs.rmSync(part, { force: true }); throw new Error('server boshqa bo\'lak yubordi'); }
      if (!resumed) { from = 0; speedFrom = 0; speedAt = now(); }
      const length = Number(res.headers.get('content-length') || 0);
      const whole = length ? from + length : 0;
      if (whole > maxBytes || (expected && whole && whole !== expected)) throw new Fatal('Yangilanish faylining hajmi e\'lon qilingan hajmga mos emas.');
      total = expected || whole;
      fd = await fs.promises.open(part, resumed ? 'a' : 'w');
      let received = from;
      report(received);
      for await (const chunk of res.body) {
        alive();
        received += chunk.length;
        if (received > maxBytes) throw new Fatal('Yangilanish fayli e\'lon qilinganidan katta.');
        await fd.writeFile(chunk);
        report(received);
      }
      if (total && received < total) throw new Error('ulanish uzildi');
      return true;
    } finally {
      clearTimeout(timer);
      if (fd) await fd.close().catch(() => {});
    }
  }

  let failures = 0; let hashRetry = false;
  for (;;) {
    const before = sizeOf(part);
    try {
      await attempt();
      if (await verifyFileSha256(part, sha256)) break;
      fs.rmSync(part, { force: true });
      if (hashRetry) throw new Fatal('Yuklangan fayl nazorat kodidan (SHA-256) o\'tmadi va o\'chirildi. Keyinroq qayta urining.');
      hashRetry = true;
    } catch (e) {
      if (e instanceof Fatal) { fs.rmSync(part, { force: true }); throw new Error(e.message); }
      if (['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(e.code)) {
        throw new Error(e.code === 'ENOSPC' ? 'Diskda joy yetmadi. Joy bo\'shatib, qayta urining.' : 'Yangilanish faylini diskka yozib bo\'lmadi.');
      }
      failures = sizeOf(part) > before ? 1 : failures + 1; // oldinga siljigan bo'lsa, hisob qaytadan boshlanadi
      if (failures > retries) throw new Error('Internet uzildi. Yuklangan qismi saqlandi: qayta bossangiz, shu joyidan davom etadi.');
      report(sizeOf(part), 'retry');
      await wait(Math.min(15000, 1000 * 2 ** (failures - 1)));
    }
  }
  fs.renameSync(part, target);
  cleanOld(dir, [path.basename(target)]);
  const size = sizeOf(target);
  onProgress({ state: 'done', received: size, total: size, speed, percent: 100 });
  return { path: target, reused: false, bytes: size };
}

/** Hozir o'rnatish nimani uzib qo'yadi: bo'sh matn bo'lsa, xalaqit yo'q. */
function busyReason({ state, calls } = {}) {
  if (calls && calls.ok !== false && calls.call) return 'Hozir Telegram qo\'ng\'irog\'i ketmoqda.';
  if (!state || state.ok === false) return '';
  if (state.call && state.call.active) return 'Hozir Telegram qo\'ng\'irog\'i ketmoqda.';
  const queued = Array.isArray(state.queue) ? state.queue.length : 0;
  if (state.current || state.chat) return queued ? `Agent hozir vazifa bajarmoqda, navbatda yana ${queued} ta bor.` : 'Agent hozir vazifa bajarmoqda.';
  return queued ? `Navbatda ${queued} ta vazifa bor.` : '';
}

/**
 * Yangi versiyani fonda kuzatish. Oyna yopiq (treyda) bo'lsa ham ishlaydi.
 * check() -> {hasUpdate, latestVersion}; found(res, isNew) har topilganda chaqiriladi, isNew har versiya uchun bir marta.
 */
function createUpdateWatch({ check, found, firstMs = 15000, everyMs = 15 * 60 * 1000, timer = setTimeout, clear = clearTimeout }) {
  let handle = null; let stopped = true; let seen = ''; let busy = null;
  function tick() {
    if (!busy) {
      busy = (async () => {
        let res = null;
        try { res = await check(); } catch { /* internet yo'q: keyingi safar */ }
        if (res && res.hasUpdate && res.latestVersion && !stopped) {
          const isNew = seen !== res.latestVersion; seen = res.latestVersion;
          found(res, isNew);
        }
      })().finally(() => { busy = null; });
    }
    return busy;
  }
  const plan = (ms) => { if (stopped) return; clear(handle); handle = timer(async () => { await tick(); plan(everyMs); }, ms); handle?.unref?.(); };
  return {
    tick,
    start() { if (!stopped) return; stopped = false; plan(firstMs); },
    soon() { plan(5000); }, // uyqudan turganda
    stop() { stopped = true; clear(handle); handle = null; },
  };
}

module.exports = { downloadPackage, packageProblem, packagePath, isDownloaded, busyReason, createUpdateWatch, cleanOld, HARD_MAX };

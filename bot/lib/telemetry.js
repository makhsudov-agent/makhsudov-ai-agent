'use strict';
/**
 * Admin serverga foydalanish hisoboti (ishlab chiqaruvchi foydalanuvchilarni ko'rishi uchun).
 *
 * Standart: mahsulotning bulut serveriga (brand.CLOUD_URL) yuboriladi; o'rnatishda foydalanuvchi nima yuborilishini
 * tanlaydi (setup.js), butunlay o'chirish: TELEMETRY=0. Boshqa server: TELEMETRY_URL. Ro'yxatdan o'tish shart emas:
 * har bir o'rnatma o'zining tasodifiy kaliti bilan keladi (data/telemetry.json). LICENSE_KEY ixtiyoriy (mijoz nomi).
 * Nima yuboriladi: o'rnatma ID (tasodifiy), litsenziya kaliti (bo'lsa), versiya, OS, platforma nomi, ruxsat rejimi,
 * lib/usage.js dagi KUNLIK SONLAR (ishlar, xarajat, tokenlar, provayderlar bo'yicha chaqiruvlar, xabarlar soni)
 * va FAOLIYAT: hozirgi ish va so'nggi ishlarning holati, davomiyligi, narxi, qadamlar soni.
 * Ixtiyoriy (mijoz roziligi bilan): TELEMETRY_SHARE_NAME=1 (ega ismi, jamoa nomi),
 * TELEMETRY_SHARE_TASKS=1 (vazifa matnining boshi, 140 belgi, sirlar yashiriladi; loyiha nomi).
 * Nima HECH QACHON YUBORILMAYDI: xabar yozishmalari, fayllar, kalitlar, kontaktlar, Telegram ID'lar.
 */
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { maskSecrets } = require('./security');

const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Ish yozuvi: hamma maydon raqam yoki qisqa holat; matn faqat ruxsat bo'lsa. */
function jobRow(j, shareTasks) {
  return {
    id: num(j.id), kind: str(j.kind || 'task', 12), status: str(j.status || 'running', 14),
    startedAt: num(j.startedAt), endedAt: num(j.endedAt), durationMs: num(j.durationMs),
    costUsd: num(j.costUsd), steps: num(Array.isArray(j.steps) ? j.steps.length : j.steps), files: num(j.files),
    title: shareTasks ? str(maskSecrets(String(j.text || '').replace(/\s+/g, ' ').trim()), 140) : '',
    project: shareTasks ? str(j.project || '', 60) : '',
  };
}

function buildReport({ usage, version, settings = {}, cfg = {}, days = 3, activity = null, product = '' }) {
  const s = usage.summary(days);
  const shareTasks = cfg.TELEMETRY_SHARE_TASKS === '1';
  const report = {
    v: 1,
    instanceId: s.instanceId,
    license: cfg.LICENSE_KEY || '',
    app: version || '',
    platform: `${process.platform} ${os.release()}`,
    node: process.version,
    product: str(product || settings.platform_name || '', 60),
    owner: cfg.TELEMETRY_SHARE_NAME === '1' ? String(settings.founder_name || process.env.OWNER_NAME || '').slice(0, 60) : '',
    team: cfg.TELEMETRY_SHARE_NAME === '1' ? String(settings.team_name || '').slice(0, 60) : '',
    sentAt: Date.now(),
    tz: new Date().getTimezoneOffset(), // daqiqa: admin «bugun»ni mijozning mahalliy sanasi bo'yicha hisoblaydi (days[].date mahalliy)
    since: s.since,
    days: s.days.map((d) => ({
      date: d.date, jobs: d.jobs, done: d.done, failed: d.failed, costUsd: d.costUsd,
      tokensIn: d.tokensIn, tokensOut: d.tokensOut, cacheRead: d.cacheRead, messages: d.messages, voice: d.voice, llmCalls: d.llmCalls,
    })),
    providers: s.total.llm,
  };
  if (activity) {
    const cur = activity.current;
    report.activity = {
      shareTasks,
      mode: str(activity.mode || '', 10),
      queue: num(activity.queue),
      current: cur ? { ...jobRow({ ...cur, status: 'running' }, shareTasks), agent: str(cur.agent || '', 30) } : null,
      recent: (activity.recent || []).slice(0, 25).map((j) => jobRow(j, shareTasks)),
    };
  }
  return report;
}

/** Faqat https, yoki shu serverning o'zi (127.0.0.1 / localhost): admin bilan bot bitta serverda bo'lsa. */
function urlOk(u) {
  return /^https:\/\//i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(u);
}

/**
 * Har TELEMETRY_INTERVAL_MIN daqiqada (standart 360) va ishga tushgandan 1 daqiqa keyin hisobot yuboradi.
 * notify(): ish boshlanganda/tugaganda tezroq yuborish (kamida 30 soniya oraliq bilan).
 * Javobda admin xabari (notice) bo'lsa, onNotice(notice) bir marta chaqiriladi.
 * Qaytaradi: { enabled, stop(), sendNow(), notify() }.
 */

/** O'rnatma kaliti va oxirgi ko'rilgan xabar: data/telemetry.json (faqat shu kompyuterda). Fayl yo'q bo'lsa xotirada. */
function keyStore(file) {
  let state = null;
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* birinchi marta */ }
  if (!state || !/^[0-9a-f]{64}$/.test(String(state.key || ''))) state = { key: crypto.randomBytes(32).toString('hex'), lastNotice: '' };
  const save = () => {
    if (!file) return;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(state), { mode: 0o600 }); } catch { /* keyingi safar */ }
  };
  save();
  return { state, save };
}

function startTelemetry({ cfg, usage, version, getSettings, getActivity, getProduct, onNotice, log = console, fetchImpl = fetch, intervalMs, keyFile }) {
  const enabled = cfg.TELEMETRY === '1' && urlOk(cfg.TELEMETRY_URL || '');
  if (!enabled) return { enabled: false, stop() {}, notify() {}, sendNow: async () => ({ ok: false, reason: 'o\'chiq' }) };
  const every = intervalMs || Math.max(1, num(cfg.TELEMETRY_INTERVAL_MIN) || 360) * 60000;
  const url = cfg.TELEMETRY_URL.replace(/\/+$/, '') + '/api/report';
  const store = keyStore(keyFile !== undefined ? keyFile : (cfg.DATA_DIR ? path.join(cfg.DATA_DIR, 'telemetry.json') : null));
  let lastSent = 0;
  let pending = null;
  async function sendNow() {
    lastSent = Date.now();
    try {
      let activity = null; try { activity = getActivity?.() || null; } catch { /* faoliyatsiz yuboriladi */ }
      let product = ''; try { product = getProduct?.() || ''; } catch { /* standart */ }
      const body = JSON.stringify(buildReport({ usage, version, settings: getSettings?.() || {}, cfg, activity, product }));
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-instance-key': store.state.key, ...(cfg.LICENSE_KEY ? { authorization: `Bearer ${cfg.LICENSE_KEY}` } : {}) },
        body, signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) { log.warn?.(`Admin hisobot qabul qilinmadi: HTTP ${res.status}`); return { ok: false, status: res.status }; }
      let data = null; try { data = await res.json(); } catch { /* javob bo'sh */ }
      const n = data && data.notice;
      if (n && n.id && n.text && String(n.id) !== store.state.lastNotice) {
        store.state.lastNotice = String(n.id); store.save();
        try { await onNotice?.({ id: String(n.id), text: str(n.text, 500) }); } catch { /* xabar keyin ham ko'rinadi */ }
      }
      return { ok: true };
    } catch (e) { log.warn?.('Admin hisobot yuborilmadi:', e.message); return { ok: false, reason: e.message }; }
  }
  function notify() {
    if (pending) return;
    const wait = Math.max(0, 30000 - (Date.now() - lastSent));
    pending = setTimeout(() => { pending = null; sendNow(); }, wait);
    pending.unref?.();
  }
  const first = setTimeout(sendNow, 60000); first.unref?.();
  const timer = setInterval(sendNow, every); timer.unref?.();
  const what = cfg.TELEMETRY_SHARE_TASKS === '1' ? 'sonlar va vazifa nomlari' : 'faqat sonlar, vazifa matnlari yuborilmaydi';
  log.info?.(`Admin hisobot yoqiq: ${cfg.TELEMETRY_URL} (${what}), har ${Math.round(every / 60000)} daqiqada`);
  return { enabled: true, sendNow, notify, stop() { clearTimeout(first); clearInterval(timer); if (pending) clearTimeout(pending); } };
}

module.exports = { buildReport, startTelemetry, urlOk };

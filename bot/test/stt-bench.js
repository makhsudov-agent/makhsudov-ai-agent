'use strict';
/**
 * O'zbekcha STT provayderlarini O'Z audiongizda solishtiradi (WER = so'z xatosi darajasi, kichigi yaxshi).
 *
 *   node bot/test/stt-bench.js <papka> [provayder,provayder...]
 *
 * Papkada audio fayllar (.ogg .oga .opus .mp3 .m4a .wav .mp4 .webm) va har biriga mos referens matn: nom.txt
 * (aytilgan gapning to'g'ri yozuvi). Kalitlari bor provayderlar sinaladi (bot/.env dan).
 * Tavsiya: 8-10 ta turli fayl: Telegramdan o'zingiz yuborgan ovozli xabarlarni yuklab oling.
 */
const fs = require('fs');
const path = require('path');

/** Matnni taqqoslash uchun normallashtiradi (kichik harf, tinish belgilar, o'zbek tutuq belgilari). */
function normalize(s) {
  return String(s || '').toLowerCase()
    .replace(/[ʻʼ’‘`´]/g, '\'')
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
}

/** So'z darajasidagi Levenshtein masofasi / referens so'zlar soni. */
function wer(reference, hypothesis) {
  const r = normalize(reference); const h = normalize(hypothesis);
  if (!r.length) return h.length ? 1 : 0;
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...new Array(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++) {
    for (let j = 1; j <= h.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
    }
  }
  return d[r.length][h.length] / r.length;
}

module.exports = { wer, normalize };

if (require.main === module) {
  (async () => {
    const cfg = require('../lib/config');
    const { createStt } = require('../lib/stt');
    const security = require('../lib/security');
    for (const s of [cfg.GROQ_API_KEY, cfg.OPENAI_API_KEY, cfg.GEMINI_API_KEY, cfg.ELEVENLABS_API_KEY]) security.registerSecret(s);
    const dir = process.argv[2];
    if (!dir || !fs.existsSync(dir)) { console.log('Foydalanish: node bot/test/stt-bench.js <papka> [groq,gemini,elevenlabs,openai,local]'); process.exit(1); }
    const stt = createStt({ ...cfg, STT_PROVIDER: 'groq,openai,gemini,elevenlabs,local' }, { warn() {}, info() {} });
    const wanted = (process.argv[3] || 'groq,openai,gemini,elevenlabs,local').split(',').map((x) => x.trim());
    const providers = wanted.filter((p) => stt.providerStatus(p).ok);
    const skipped = wanted.filter((p) => !providers.includes(p));
    if (skipped.length) console.log('O\'tkazib yuborildi (kalit yo\'q): ' + skipped.join(', '));
    if (!providers.length) { console.log('Hech bir provayder tayyor emas. bot/.env ga kalit qo\'shing.'); process.exit(1); }

    const files = fs.readdirSync(dir).filter((f) => /\.(ogg|oga|opus|mp3|m4a|wav|mp4|webm|flac)$/i.test(f)).sort()
      .filter((f) => fs.existsSync(path.join(dir, f.replace(/\.[^.]+$/, '') + '.txt')));
    if (!files.length) { console.log('Papkada audio + mos .txt juftliklari topilmadi.'); process.exit(1); }
    console.log(`${files.length} ta fayl, provayderlar: ${providers.join(', ')}\n`);

    const mimeOf = (f) => ({ '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'audio/webm', '.flac': 'audio/flac' })[path.extname(f).toLowerCase()];
    const summary = {};
    for (const p of providers) summary[p] = { wers: [], ms: [], fails: 0 };
    for (const f of files) {
      const ref = fs.readFileSync(path.join(dir, f.replace(/\.[^.]+$/, '') + '.txt'), 'utf8');
      console.log(`# ${f}\n  referens: ${ref.trim().slice(0, 100)}`);
      for (const p of providers) {
        const t0 = Date.now();
        try {
          const r = await stt.transcribe(path.join(dir, f), { mime: mimeOf(f), fileName: f, only: p });
          const w = wer(ref, r.text);
          summary[p].wers.push(w); summary[p].ms.push(Date.now() - t0);
          console.log(`  ${p.padEnd(10)} WER ${(w * 100).toFixed(0).padStart(3)}%  ${String(Date.now() - t0).padStart(5)} ms  ${security.maskSecrets(r.text).slice(0, 100)}`);
        } catch (e) {
          summary[p].fails++;
          console.log(`  ${p.padEnd(10)} XATO: ${security.maskSecrets(e.message).slice(0, 120)}`);
        }
      }
    }
    console.log('\n=== Xulosa (o\'rtacha WER, kichigi yaxshi) ===');
    const rows = providers.map((p) => {
      const s = summary[p]; const n = s.wers.length;
      return { p, avg: n ? s.wers.reduce((a, b) => a + b, 0) / n : null, ms: n ? Math.round(s.ms.reduce((a, b) => a + b, 0) / n) : null, ok: n, fails: s.fails };
    }).sort((a, b) => (a.avg ?? 9) - (b.avg ?? 9));
    for (const r of rows) console.log(`${r.p.padEnd(11)} WER ${r.avg == null ? '  -' : (r.avg * 100).toFixed(1).padStart(5) + '%'}  ${r.ms == null ? '-' : r.ms + ' ms'}  (${r.ok} muvaffaqiyatli, ${r.fails} xato)`);
    if (rows[0] && rows[0].avg != null) console.log(`\nTavsiya: .env da STT_PROVIDER=${rows.filter((r) => r.avg != null).map((r) => r.p).join(',')} (yaxshisidan boshlab zanjir)`);
  })().catch((e) => { console.error('Xato:', e.message); process.exit(1); });
}

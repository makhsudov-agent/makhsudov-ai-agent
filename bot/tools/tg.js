'use strict';
/**
 * TELEGRAM HISOB BOSHQARUVI — agent jamoasi uchun CLI.
 *
 * Agent (Kibriddin/Jackson) `Bash` orqali ishlatadi. Hamma amal AGENT AKKAUNTI nomidan,
 * sidecar (127.0.0.1:8791) orqali bajariladi. Xabarlar O'QILGAN deb BELGILANMAYDI.
 *
 *   node tools/tg.js inbox [--since=<minut>] [--limit=N]   -> so'nggi kiruvchi xabarlar (lokal arxiv)
 *   node tools/tg.js check [--since=<minut>]                -> yangi xabar bor/yo'qligini aytadi
 *   node tools/tg.js dialogs [--limit=N]                    -> so'nggi suhbatlar (o'qilmaganlar soni bilan)
 *   node tools/tg.js read <peer> [--limit=N]                -> chatdagi so'nggi xabarlar
 *   node tools/tg.js send <peer> <matn...>                  -> xabar yuboradi (agent nomidan)
 *   node tools/tg.js call <user_id> [sabab...]              -> jonli qo'ng'iroq boshlaydi
 *   node tools/tg.js hangup                                 -> qo'ng'iroqni tugatadi
 *   node tools/tg.js status                                 -> sidecar/qo'ng'iroq holati
 *
 * --json qo'shilsa, chiqish JSON bo'ladi (skriptlar uchun). peer: user_id yoki @username.
 */
const cfg = require('../lib/config');

const args = process.argv.slice(2);
const cmd = (args.shift() || '').toLowerCase();
const flag = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const JSON_OUT = args.includes('--json');
const rest = args.filter((x) => !x.startsWith('--'));

const BASE = cfg.CALL_SIDECAR_URL || 'http://127.0.0.1:8791';
const SECRET = cfg.CALL_SECRET || '';

async function post(pathname, body, timeout = 30000) {
  const res = await fetch(`${BASE}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-call-secret': SECRET },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(timeout),
  });
  const txt = await res.text();
  let data; try { data = JSON.parse(txt); } catch { data = { ok: res.ok, raw: txt }; }
  if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status} ${txt.slice(0, 200)}`);
  return data;
}
async function get(pathname, timeout = 8000) {
  const res = await fetch(`${BASE}${pathname}`, { headers: { 'x-call-secret': SECRET }, signal: AbortSignal.timeout(timeout) });
  return res.json();
}

const ago = (sec) => { const d = Math.max(0, Math.floor(Date.now() / 1000 - sec)); if (d < 60) return `${d}s oldin`; if (d < 3600) return `${Math.floor(d / 60)} daq oldin`; if (d < 86400) return `${Math.floor(d / 3600)} soat oldin`; return `${Math.floor(d / 86400)} kun oldin`; };
const who = (m) => m.from_name ? `${m.from_name}${m.username ? ' (@' + m.username + ')' : ''} [id:${m.from_id}]` : `id:${m.from_id}`;
const line = (m) => `• ${who(m)} — ${ago(m.date)}${m.deleted ? ' [O\'CHIRILGAN]' : ''}${m.ttl ? ' [bir martalik]' : ''}\n  ${m.kind}${m.has_media ? ' 📎' : ''}: ${(m.text || '(matnsiz)').replace(/\n/g, ' ')}`;

function out(obj, human) {
  if (JSON_OUT) { console.log(JSON.stringify(obj, null, 2)); return; }
  console.log(human);
}

(async () => {
  try {
    switch (cmd) {
      case 'inbox': case 'check': {
        const sinceMin = Number(flag('since', cmd === 'check' ? 1440 : 240));
        const since = Math.floor(Date.now() / 1000 - sinceMin * 60);
        const r = await post('/inbox', { since, limit: Number(flag('limit', 50)) });
        if (cmd === 'check') {
          const n = r.messages.length;
          out({ ok: true, new: n, since_minutes: sinceMin, messages: r.messages },
            n ? `✅ ${sinceMin} daqiqada ${n} ta kiruvchi xabar bor:\n\n${r.messages.map(line).join('\n')}`
              : `ℹ️ So'nggi ${sinceMin} daqiqada yangi kiruvchi xabar yo'q.`);
        } else {
          out(r, r.messages.length ? r.messages.map(line).join('\n') : 'Arxivda xabar yo\'q.');
        }
        break;
      }
      case 'dialogs': {
        const r = await post('/dialogs', { limit: Number(flag('limit', 20)) }, 20000);
        out(r, r.dialogs.map((d) => `• ${d.name}${d.username ? ' (@' + d.username + ')' : ''} [id:${d.id}]${d.unread ? ' — ' + d.unread + ' o\'qilmagan' : ''}${d.is_group ? ' (guruh)' : d.is_channel ? ' (kanal)' : ''}`).join('\n') || 'Suhbatlar yo\'q.');
        break;
      }
      case 'read': {
        if (!rest[0]) throw new Error('peer kerak: node tools/tg.js read <user_id|@username>');
        const r = await post('/read', { peer: rest[0], limit: Number(flag('limit', 20)) }, 20000);
        out(r, r.messages.map((m) => `${m.out ? '→ (men)' : '←'} ${ago(m.date)}: ${(m.text || '(' + m.kind + ')').replace(/\n/g, ' ')}`).reverse().join('\n') || 'Xabar yo\'q.');
        break;
      }
      case 'send': {
        const peer = rest.shift();
        const text = rest.join(' ');
        if (!peer || !text) throw new Error('foydalanish: node tools/tg.js send <peer> <matn>');
        const r = await post('/send', { peer, text }, 60000);
        out({ ok: true, id: r.id }, `✅ Yuborildi (xabar #${r.id}).`);
        break;
      }
      case 'call': {
        const uid = rest.shift();
        if (!uid) throw new Error('foydalanish: node tools/tg.js call <user_id> [sabab]');
        const r = await post('/call', { user_id: Number(uid), reason: rest.join(' ') || 'agent' }, 30000);
        out(r, `✅ Qo'ng'iroq boshlandi: ${JSON.stringify(r)}`);
        break;
      }
      case 'hangup': { const r = await post('/hangup', {}); out(r, '✅ Qo\'ng\'iroq tugatildi.'); break; }
      case 'status': { const r = await get('/health'); out(r, `Sidecar: ${JSON.stringify(r)}`); break; }
      default:
        console.log('Buyruqlar: inbox | check | dialogs | read <peer> | send <peer> <matn> | call <id> | hangup | status  (--json, --limit=N, --since=<daqiqa>)');
        process.exit(cmd ? 1 : 0);
    }
  } catch (e) {
    const msg = String(e.message || e);
    if (JSON_OUT) console.log(JSON.stringify({ ok: false, error: msg }));
    else console.error(`⚠️ Xato: ${msg}${/fetch failed|ECONNREFUSED|timeout/i.test(msg) ? '\n(Sidecar ishlamayapti bo\'lishi mumkin. Egasi botda 📱 Hisob tugmasi bilan tekshirsin.)' : ''}`);
    process.exit(1);
  }
})();

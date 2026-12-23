// CI sinovlari: ro'yxat TESTS muhit o'zgaruvchisidan (har qatorda bitta buyruq) olinadi.
// PowerShell bloki faqat oxirgi buyruq natijasini hisobga olardi; bu yerda har biri tekshiriladi
// va yiqilgani GitHub annotatsiyasida xato matni bilan ko'rinadi.
const { spawnSync } = require('child_process');

const parse = (text) => String(text || '').split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
// Workflow buyruqlari qoidasi: %, CR va LF kodlanadi, sarlavhada yana : va ,
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');
// Python hisobotida asosiy xato oxirida emas, "=====" dan keyin turadi (undan keyin asyncio shovqini keladi)
function gist(out) {
  const text = out.replace(/\r/g, '').trim(), at = text.search(/^={20,}\n(?:FAIL|ERROR): /m);
  return at < 0 ? text.slice(-3000) : text.slice(at, at + 3000);
}
const annotation = (cmd, code, out) =>
  `::error title=${esc(cmd).replace(/:/g, '%3A').replace(/,/g, '%2C')}::${esc(`chiqish kodi ${code}\n${gist(out)}`)}`;

function run(list, { exec = spawnSync, log = console.log } = {}) {
  const failed = [];
  for (const cmd of list) {
    const [bin, ...args] = cmd.split(/\s+/);
    const started = Date.now();
    const r = exec(bin, args, { encoding: 'utf8', timeout: 5 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });
    const out = `${r.stdout || ''}${r.stderr || ''}${r.error ? `\n${r.error.message}` : ''}`;
    const ok = r.status === 0 && !r.error;
    log(`${ok ? 'OK ' : 'XATO'} ${cmd} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    if (!ok) { failed.push(cmd); log(out); log(annotation(cmd, r.status, out)); }
  }
  log(`${list.length} ta sinov, ${failed.length} tasi yiqildi`);
  return failed;
}

module.exports = { parse, gist, annotation, run };

if (require.main === module) {
  const list = parse(process.env.TESTS);
  if (!list.length) { console.error("TESTS ro'yxati bo'sh"); process.exit(1); }
  process.exitCode = run(list).length ? 1 : 0;
}

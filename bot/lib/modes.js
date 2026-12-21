'use strict';
const { cleanArgs } = require('./claude-flags');
/**
 * Ruxsat rejimlari.
 *  - xavfsiz (safe): acceptEdits + faqat ro'yxatdagi buyruqlar + xavfli buyruqlar/botning o'z fayllari taqiqlangan.
 *    Hech kim tasdiqlay olmaydi (--permission-prompts none), shuning uchun ro'yxatdan tashqari narsa avtomatik rad etiladi.
 *  - to'liq (full): PERMISSION_MODE (odatda bypassPermissions), hamma narsaga avto-ruxsat.
 *
 * DIQQAT: xavfsiz rejim sandbox EMAS. `node`/`python` ruxsat etilgani uchun ular ichidan istalgan ish qilish mumkin;
 * qoidalar tasodifiy zararni va oddiy suiiste'molni kamaytiradi, qasddan chetlab o'tishdan himoya qilmaydi.
 * Headless rejimda PowerShell vositasi buyruqni tahlil qila olmaydi, shuning uchun xavfsiz rejimda faqat Bash (Git Bash) ishlatiladi.
 */
const SAFE_ALLOW = [
  'Bash(node *)', 'Bash(npm *)', 'Bash(npx *)',
  'Bash(python *)', 'Bash(python3 *)', 'Bash(py *)', 'Bash(pip *)', 'Bash(pip3 *)',
  // video va ovoz yasash (rasm/ovoz/matndan MP4): fayllar loyiha papkasida yaratiladi
  'Bash(ffmpeg *)', 'Bash(ffprobe *)',
  'Bash(git status*)', 'Bash(git init*)', 'Bash(git add *)', 'Bash(git commit *)', 'Bash(git log*)', 'Bash(git diff*)', 'Bash(git -C *)',
  'Bash(ls*)', 'Bash(cd *)', 'Bash(pwd)', 'Bash(sleep *)', 'Bash(wc *)', 'Bash(which *)', 'Bash(echo *)',
];

const SAFE_DENY = [
  // PowerShell vositasi headless rejimda ishonchsiz
  'PowerShell',
  // yo'q qiluvchi va tizimga ta'sir qiluvchi buyruqlar
  'Bash(rm -r*)', 'Bash(rm -f*)', 'Bash(rm *-rf*)', 'Bash(rm *-fr*)', 'Bash(rmdir *)',
  'Bash(sudo *)', 'Bash(chmod *)', 'Bash(chown *)', 'Bash(dd *)', 'Bash(mkfs*)',
  'Bash(shutdown*)', 'Bash(reboot*)', 'Bash(taskkill*)', 'Bash(reg *)', 'Bash(schtasks*)', 'Bash(netsh*)',
  // yuklab olib ishga tushirish va boshqa qobiqlarga chiqish
  'Bash(curl *)', 'Bash(wget *)', 'Bash(bash *)', 'Bash(sh *)', 'Bash(zsh *)', 'Bash(powershell*)', 'Bash(pwsh*)', 'Bash(cmd*)', 'Bash(eval *)',
  // tashqariga chiqaruvchi amallar
  'Bash(git push*)', 'Bash(git -C * push*)', 'Bash(git reset --hard*)', 'Bash(git clean*)', 'Bash(git remote*)',
  'Bash(npm publish*)', 'Bash(npm login*)', 'Bash(npm adduser*)', 'Bash(npm token*)', 'Bash(npm whoami*)',
  'Bash(pip config*)', 'Bash(twine *)',
  // botning o'z kodi, agent ta'riflari va ishga tushirish fayllari.
  // MUHIM: "/NOM" ko'rinishi faqat loyiha ildizini bildiradi (haqiqiy claude bilan tekshirilgan); "NOM" yoki "./NOM" har qanday
  // chuqurlikda mos keladi va projects/<loyiha>/README.md ni ham taqiqlab qo'yardi. Qoida nomi "Edit" Write vositasini ham qamraydi.
  'Edit(/bot/**)', 'Edit(/.claude/**)',
  'Edit(/SOZLASH.bat)', 'Edit(/SOZLASH-OVOZ.bat)', 'Edit(/BOTNI-ISHGA-TUSHIR.bat)', 'Edit(/AVTO-ISHGA-TUSHIR.bat)', 'Edit(/AVTO-OCHIR.bat)',
  'Edit(/README.md)', 'Edit(/PROMPT.md)', 'Edit(/package.json)', 'Edit(/package-lock.json)', 'Edit(/node_modules/**)', 'Edit(/.outbox/**)',
  // sirlar
  'Read(/bot/.env)', 'Read(/bot/.env.*)', 'Read(/bot/data/**)', 'Read(/bot/state.json)', 'Read(/bot/logs/**)',
  'Read(~/.claude/settings*.json)', 'Read(~/.claude/.credentials.json)', 'Read(~/.ssh/**)', 'Read(~/.aws/**)',
];

const ABBOS_DENY = ['Agent(abbos-marketing)', 'Task(abbos-marketing)'];

/**
 * claude buyrug'i argumentlari. Variadik (--allowedTools / --disallowedTools) bayroqlar OXIRIDA turishi shart.
 * agent: null bo'lsa --agent qo'shilmaydi (sinov uchun).
 */
/**
 * Mutlaq yo'l qoidasi uchun yo'l ("D:/papka/**"). Haqiqiy claude bilan tekshirilgan: Windows'da "C:/yo'l/**" (yoki "//c/yo'l/**",
 * "~/yo'l/**") ishlaydi; "//C:/...", "/C:/..." va "///..." shakllari JIM e'tiborsiz qoldiriladi (taqiq ishlamaydi!).
 */
function absRule(p, suffix = '/**') { return `${String(p).replace(/\\/g, '/').replace(/\/+$/, '')}${suffix}`; }

function buildClaudeArgs({ cfg, job, mode, resumeId, maxBudgetUsd = 0, agent, extraDeny = [], vaultDir = '', mcpConfig = '', flags = null, work = null, effort = '' }) {
  const chat = !!job && job.kind === 'chat';
  if (agent === undefined) agent = chat ? 'suhbat' : 'kibriddin';
  // suhbat agenti faqat o'qiydi: har qanday rejimda vositalari qattiq cheklanadi
  const safe = chat ? true : mode !== 'full';
  const args = [...cfg.PREFIX_ARGS, '-p'];
  if (agent) args.push('--agent', agent);
  args.push('--output-format', 'stream-json', '--verbose');
  args.push('--permission-mode', safe ? 'acceptEdits' : cfg.FULL_PERMISSION_MODE);
  if (safe) args.push('--permission-prompts', 'none');
  args.push('--name', `${chat ? 'Suhbat' : 'Kibriddin'} - ${String(job?.text || 'sinov').replace(/\s+/g, ' ').slice(0, 40)}`);
  // zaxira shlyuzda (viaGateway) model shlyuznikidir: sozlamadagi tanlov faqat Claude'ning o'ziga tegishli
  const picked = !chat && work && work.model && !(job && job.viaGateway) ? work.model : '';
  const model = chat && cfg.CHAT_MODEL ? cfg.CHAT_MODEL : picked || cfg.MODEL;
  if (model) args.push('--model', model);
  if (maxBudgetUsd > 0) args.push('--max-budget-usd', String(maxBudgetUsd));
  if (resumeId) args.push('--resume', resumeId);
  // Obsidian vault: agentlar O'QIY oladi (--add-dir), YOZA olmaydi (faqat bot yozadi: <vault>/Kibriddin/ ga)
  if (vaultDir) args.push('--add-dir', vaultDir);
  // kompyuter boshqaruvi (faqat to'liq rejim va jamoa ishi): alohida MCP server, jamoaga vazifa beruvchi asboblarsiz
  if (mcpConfig && !safe && !chat) args.push('--mcp-config', mcpConfig);
  // tejamkor ishga tushirish (lib/claude-flags.js): o'rnatilgan claude bilmaydigan bayroq hech qachon qo'shilmaydi
  const lean = cleanArgs(flags, { chat, safe, clean: !work || work.clean !== false, skills: !!(work && work.skills), effort });
  args.push(...lean.args);

  const deny = [...extraDeny];
  if (vaultDir) deny.push(`Edit(${absRule(vaultDir)})`, `Read(${absRule(vaultDir, '/.obsidian/**')})`);
  if (safe) deny.push(...SAFE_DENY);
  if (job && !job.presentation) deny.push(...ABBOS_DENY);
  if (chat) args.push('--tools', 'Read', 'Glob', 'Grep');
  else if (lean.tools) args.push('--tools', ...lean.tools);
  if (safe) args.push('--allowedTools', ...(chat ? ['Read', 'Glob', 'Grep'] : SAFE_ALLOW));
  if (deny.length) args.push('--disallowedTools', ...deny);
  return args;
}

module.exports = { SAFE_ALLOW, SAFE_DENY, ABBOS_DENY, buildClaudeArgs, absRule };

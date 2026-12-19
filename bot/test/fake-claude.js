'use strict';
// Sinov uchun soxta `claude` - haqiqiy modelni chaqirmaydi, faqat stream-json hodisalarini chiqaradi.
// Muhit: FAKE_PROJECTS_DIR, FAKE_LOG, FAKE_COST, FAKE_DELAY_MS, FAKE_SESSION
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('claude 1.0.0 (fake)'); process.exit(0); }
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { prompt += d; });
process.stdin.on('end', () => { run().catch((e) => { console.error(e); process.exit(2); }); });

const out = (o) => console.log(JSON.stringify(o));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const projects = process.env.FAKE_PROJECTS_DIR || path.resolve(__dirname, '..', '..', 'projects');
  const delay = /DEMOSLOW/.test(prompt) ? 5000 : Number(process.env.FAKE_DELAY_MS || 150);
  const deniedList = args.slice(args.indexOf('--disallowedTools') + 1);
  const entry = { args, prompt, gw: process.env.ANTHROPIC_AUTH_TOKEN ? { url: process.env.ANTHROPIC_BASE_URL, model: process.env.ANTHROPIC_MODEL, token: !!process.env.ANTHROPIC_AUTH_TOKEN } : null };
  if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(entry) + '\n');

  const pres = /PRESENTATION: yes/.test(prompt);
  const denied = deniedList.includes('Agent(abbos-marketing)');
  const resumed = args.includes('--resume');
  const mode = args[args.indexOf('--permission-mode') + 1];
  const attach = /ATTACHMENTS/.test(prompt);

  if (/FAILRESUME/.test(prompt) && resumed) { console.error('No conversation found'); process.exit(1); }

  // Claude limiti: shlyuzsiz ishga tushganda xato; shlyuz (ANTHROPIC_BASE_URL) orqali muvaffaqiyatli
  if (/LIMITME/.test(prompt) && !process.env.ANTHROPIC_AUTH_TOKEN) {
    out({ type: 'system', subtype: 'init', session_id: 'limit-1' });
    out({ type: 'result', subtype: 'success', is_error: true, session_id: 'limit-1', total_cost_usd: 0, result: "You've hit your limit · resets 9pm (Asia/Tashkent)" });
    return;
  }

  if (args[args.indexOf('--agent') + 1] === 'suhbat') { // yengil suhbat agenti
    const sid = process.env.FAKE_CHAT_SESSION || 'chat-1';
    out({ type: 'system', subtype: 'init', session_id: sid });
    await sleep(60);
    const q = (prompt.split('\n').slice(-1)[0] || '').slice(0, 80);
    const tools = args.slice(args.indexOf('--tools') + 1, args.indexOf('--tools') + 4).join(',');
    let result = `Albatta. Savolingiz: ${q}. (tools=${tools}, resume=${resumed})`;
    if (/TASKME/.test(prompt)) result += '\nBuni jamoaga topshiryapman.\nTASK: Savdo paneli yarating, qorong\'i rangda';
    out({ type: 'result', subtype: 'success', is_error: false, session_id: sid, total_cost_usd: 0.01, result });
    return;
  }
  out({ type: 'system', subtype: 'init', session_id: process.env.FAKE_SESSION || 'sess-123' });
  if (/\bSLOW\b/.test(prompt)) { out({ type: 'assistant', message: { content: [{ type: 'text', text: 'sekin ishlayapman' }] } }); await sleep(60000); }

  const steps = ['peter', 'mark', 'jackson', 'tester'].concat(pres ? ['abbos-marketing'] : []);
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'Reja tuzdim, jamoaga topshiryapman' }] } });
  const deny = /DENY/.test(prompt);
  const asyncMode = /ASYNC/.test(prompt);
  for (let i = 0; i < steps.length; i++) {
    await sleep(delay);
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't' + i, name: 'Agent', input: { subagent_type: steps[i], description: 'ish: ' + steps[i] } }] } });
    if (deny && steps[i] === 'jackson') { // sub-agent ichki hodisalari: rad etilgan amal va jarayon
      out({ type: 'system', subtype: 'task_started', task_id: 'tk' + i, tool_use_id: 't' + i, description: 'ish: jackson', subagent_type: 'jackson' });
      out({ type: 'assistant', parent_tool_use_id: 't' + i, message: { content: [{ type: 'tool_use', id: 'sub' + i, name: 'Bash', input: { command: 'rm -rf projects/x' } }] } });
      out({ type: 'system', subtype: 'permission_denied', tool_name: 'Bash', tool_use_id: 'sub' + i, agent_id: 'tk' + i, decision_reason_type: 'asyncAgent', message: 'denied automatically' });
      out({ type: 'system', subtype: 'task_progress', task_id: 'tk' + i, tool_use_id: 't' + i, description: 'Writing projects/x/hello.js', subagent_type: 'jackson', usage: { tool_uses: 2 } });
    }
    await sleep(delay);
    const text = asyncMode ? 'Async agent launched successfully. (This tool result is internal metadata)' : '[Subagent hand-back] ' + steps[i] + ' tayyor';
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't' + i, content: [{ type: 'text', text }] }] } });
  }
  const pm = /PROJECT: projects\/([\w.-]+)\//.exec(prompt);
  if (pm) { fs.mkdirSync(path.join(projects, pm[1]), { recursive: true }); fs.writeFileSync(path.join(projects, pm[1], 'touched.txt'), String(Date.now())); }
  const dir = path.join(projects, '_test');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hello.txt'), 'salom');
  fs.writeFileSync(path.join(dir, '.env'), 'SECRET=1');
  fs.mkdirSync(path.join(dir, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'skip.txt'), 'x');
  const task = (prompt.split('\n').slice(-1)[0] || '').slice(0, 60);
  out({
    type: 'result', subtype: 'success', is_error: false, session_id: process.env.FAKE_SESSION || 'sess-123',
    total_cost_usd: Number(process.env.FAKE_COST ?? 0.05), duration_ms: 1000,
    result: `OVOZ: Vazifangiz tayyor, hisobotni ko'ring.${/TTSFAIL/.test(prompt) ? ' TTSFAIL' : ''}\n${/MEMTEST/.test(prompt) ? 'MEMORY: Egasi minimalizm dizaynini yoqtiradi\n' : ''}${/ASKCALL/.test(prompt) ? 'CALL: Saytning rangi qaysi bo\'lsin, ko\'kmi yoki yashilmi?\n' : ''}Tayyor. gw=${process.env.ANTHROPIC_MODEL || '-'} mode=${mode} denied=${denied} pres=${pres} resume=${resumed} att=${attach} task=${task}\n\n\`\`\`\nFILE: projects/_test/hello.txt\nFILE: projects/_test\nFILE: projects/_test/.env\nFILE: ../bot/bot.js\n\`\`\``,
  });
}

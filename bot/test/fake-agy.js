'use strict';
// Sinov uchun soxta Google Antigravity CLI (`agy -p ... --output-format json`): haqiqiy modelni chaqirmaydi.
// Muhit: FAKE_AGY_LOG (chaqiruvlar jurnali), FAKE_PROJECTS_DIR. Prompt ichida AGYLIMIT bo'lsa: kvota xatosi.
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const prompt = args[args.indexOf('-p') + 1] || '';
if (process.env.FAKE_AGY_LOG) fs.appendFileSync(process.env.FAKE_AGY_LOG, JSON.stringify({ args: args.map((a) => (a === prompt ? '<prompt>' : a)), prompt }) + '\n');

if (/AGYLIMIT/.test(prompt)) {
  process.stdout.write(JSON.stringify({ conversation_id: 'agy-conv-x', status: 'error', response: '', error: 'Quota exceeded for this week (429)' }) + '\n');
  process.exit(1);
}
const projects = process.env.FAKE_PROJECTS_DIR;
if (projects && args.includes('--dangerously-skip-permissions')) {
  fs.mkdirSync(path.join(projects, 'agy-sayt'), { recursive: true });
  fs.writeFileSync(path.join(projects, 'agy-sayt', 'index.html'), '<h1>agy</h1>');
}
setTimeout(() => {
  console.log('[agy] ishga tushdi'); // JSON oldidagi log qatori ham to'g'ri o'qilishi kerak
  console.log(JSON.stringify({
    conversation_id: 'agy-conv-1', status: 'success', num_turns: 3, duration_seconds: 1.2,
    response: 'Sayt tayyor (Antigravity).\nOVOZ: Sayt tayyor.\nFILE: projects/agy-sayt/index.html',
    usage: { input_tokens: 1200, output_tokens: 300, thinking_tokens: 50, cache_read_tokens: 400, total_tokens: 1950 },
  }));
}, 120);

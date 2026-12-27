'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function element(extra = {}) {
  return {
    innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {},
    classList: { contains: () => true, toggle() {}, add() {}, remove() {} },
    addEventListener() {}, querySelectorAll: () => [], setAttribute() {},
    ...extra,
  };
}

const elements = new Map();
const store = new Map();
const context = {
  window: {}, console,
  document: { readyState: 'complete', getElementById: (id) => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); } },
  localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
  requestAnimationFrame: (fn) => { fn(); return 1; },
  escapeHtml: (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c])),
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'agents-dossier.js'), 'utf8'), context);
const D = context.window.AgentsDossier;
assert(D && typeof D.update === 'function' && typeof D._buildModel === 'function');

// 1) Bot ulanmagan: standart jamoa, hech qanday o'ylab topilgan model yo'q
const offline = D._buildModel(null, null);
assert.strictEqual(offline.live, false);
assert.strictEqual(offline.agents.length, 9);
assert(offline.agents.every((a) => a.status === 'idle' && a.runs === 0));
assert(offline.agents.every((a) => !('model' in a)), 'soxta model maydoni yo\'q');
assert.strictEqual(offline.agents.find((a) => a.key === 'kibriddin').name, 'Sardor');

// 2) Jonli snapshot: holat va statistika
const now = Date.now();
const snap = {
  now,
  engine: 'claude',
  agents: [
    { key: 'kibriddin', name: 'Boshliq', role: 'Boshqaruvchi', color: '#6366f1', skills: ['A', 'B', 'C', 'D', 'E', 'F'], model: 'soxta' },
    { key: 'reception', name: 'Zilola', role: 'Qabulxona' },
    { key: 'peter', name: 'Peter', role: 'Arxitektor', color: 'javascript:alert(1)' },
    { key: 'mark', name: 'Mark', role: 'Dizayner' },
    { key: 'tester', name: '<img src=x onerror=alert(1)>', role: 'Tekshiruvchi', motto: '"><script>x</script>' },
    { key: 'jackson', name: 'Jackson', role: 'Koder' },
  ],
  current: { id: 5, text: 'Sayt yasash', steps: [
    { agent: 'mark', desc: 'Dizayn', startedAt: now - 9000, endedAt: now - 5000, status: 'done' },
    { agent: 'tester', desc: 'Sinov', startedAt: now - 5000, endedAt: now - 4000, status: 'error' },
    { agent: 'peter', desc: 'Reja', progress: 'SPEC.md yozyapman', startedAt: now - 3000, status: 'running' },
  ] },
  chat: { id: 9, text: 'salom' },
  queue: [{ id: 6 }, { id: 7 }],
  history: [
    { id: 1, kind: 'task', status: 'done', durationMs: 600000, endedAt: now - 3600000, agentsMs: { peter: 120000, jackson: 300000 } },
    { id: 2, kind: 'task', status: 'error', durationMs: 60000, endedAt: now - 7200000, agentsMs: { jackson: 30000 } },
    { id: 3, kind: 'chat', status: 'done', durationMs: 4000, endedAt: now - 60000 },
  ],
};
const m = D._buildModel(snap, null);
const by = Object.fromEntries(m.agents.map((a) => [a.key, a]));
assert.strictEqual(m.live, true);
assert.strictEqual(m.queue, 2);
assert.strictEqual(m.histTotal, 3);
assert.strictEqual(m.histDone, 2);
assert.strictEqual(m.histFailed, 1);
assert.strictEqual(by.peter.status, 'busy');
assert.strictEqual(by.peter.now, 'SPEC.md yozyapman');
assert.strictEqual(by.mark.status, 'done');
assert.strictEqual(by.tester.status, 'error');
assert.strictEqual(by.kibriddin.status, 'busy', 'faol ishda boshqaruvchi band');
assert.strictEqual(by.reception.status, 'busy', 'suhbat paytida qabulxona band');
assert.strictEqual(by.jackson.status, 'idle');
assert.strictEqual(by.jackson.runs, 2);
assert.strictEqual(by.jackson.ok, 1);
assert.strictEqual(by.jackson.ms, 330000);
assert.strictEqual(by.kibriddin.runs, 2, 'boshqaruvchi: har bir vazifa (chat emas)');
assert.strictEqual(by.reception.runs, 1, 'qabulxona: chat ishlari');
assert.strictEqual(by.peter.color, '#6366f1', 'noto\'g\'ri rang standartga almashadi');
assert(!('model' in by.kibriddin), 'model maydoni ko\'rsatilmaydi');
assert.strictEqual(m.busy, 3);

// 3) Qidiruv, filtr, tartib
assert.deepStrictEqual(D._filterRows(m.agents, { query: 'arxitekt' }).map((a) => a.key), ['peter']);
assert.deepStrictEqual(D._filterRows(m.agents, { filter: 'busy' }).map((a) => a.key).sort(), ['kibriddin', 'peter', 'reception']);
assert(D._filterRows(m.agents, { filter: 'idle' }).every((a) => a.status !== 'busy'));
assert.deepStrictEqual(D._filterRows(m.agents, { sort: 'runs' }).slice(0, 2).map((a) => a.key), ['kibriddin', 'jackson'], 'teng ishda ko\'p vaqt ishlagan oldinda');
assert.strictEqual(D._filterRows(m.agents, { query: 'C' }).some((a) => a.key === 'kibriddin'), true, 'ko\'nikma bo\'yicha qidiruv');

// 4) Formatlar
assert.strictEqual(D._fmtDur(0), '—');
assert.strictEqual(D._fmtDur(30000), '<1 daq');
assert.strictEqual(D._fmtDur(25 * 60000), '25 daq');
assert.strictEqual(D._fmtDur(3 * 3600000), '3.0 soat');
assert.strictEqual(D._fmtAgo(0), '—');
assert.strictEqual(D._fmtAgo(now - 10000, now), 'hozirgina');
assert.strictEqual(D._fmtAgo(now - 5 * 60000, now), '5 daq oldin');
assert.strictEqual(D._fmtAgo(now - 2 * 86400000, now), '2 kun oldin');

// 5) Render: hamma matn escape qilinadi, kesh yoziladi
D.update(snap);
const html = elements.get('agentsDossierGrid').innerHTML;
assert(html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'ism escape qilinadi');
assert(!html.includes('<img src=x'), 'xom HTML yo\'q');
assert(!html.includes('<script>'), 'motto escape qilinadi');
assert(!html.includes('javascript:'), 'rang sanitizatsiya qilinadi');
assert(!/Model:/i.test(html), 'soxta "Model" yozuvi yo\'q');
assert(html.includes('SPEC.md yozyapman'));
assert(html.includes('data-agent-avatar="kibriddin"'), 'SVG avatar fallback markeri bo‘lsin');
assert(html.includes('ad-avatar-orbit'), 'professional avatar orbit qo‘shilsin');
assert(!html.includes('>👔<'), 'agent kartasida emoji avatar qolmasin');
assert.strictEqual(elements.get('agentsCountChip').textContent, '6 ta agent');
assert.strictEqual(elements.get('agentsBusyChip').hidden, false);
assert(elements.get('agentsSummary').innerHTML.includes('2 tayyor · 1 xato'));
const cached = JSON.parse(store.get('mk.agents.v1'));
assert.strictEqual(cached.length, 6);
assert(cached.every((a) => !('model' in a)));

// 6) Kesh: bot o'chganda oxirgi ma'lum jamoa ko'rsatiladi
const fromCache = D._buildModel(null, cached);
assert.strictEqual(fromCache.agents.length, 6);
assert.strictEqual(fromCache.agents[0].name, 'Boshliq');
assert.strictEqual(fromCache.live, false);

// 7) AI bo'lim metadata: karta, qidiruv va summary da ko'rinadi
assert.strictEqual(offline.agents.find((a) => a.key === 'mark').department, 'design');
assert.strictEqual(by.mark.departmentName, 'Dizayn bo’limi');
assert(D._filterRows(m.agents, { query: 'Dizayn' }).some((a) => a.key === 'mark'));
assert(html.includes('Dizayn bo’limi'));
assert(elements.get('agentsSummary').innerHTML.includes('AI bo&#039;limlari'));

console.log('agents-dossier: OK');

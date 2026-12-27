'use strict';
/** AI bo'limlar registry va workflow integratsiyasi: node bot/test/departments-test.js */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-departments-'));
process.env.BOT_DATA_DIR = TMP;

const d = require('../lib/departments');
const workflow = require('../lib/workflow');
const { getResolvedAgents, getAgentSystemPrompt } = require('../lib/agents');

try {
  // Registry: har bir agent bitta whitelisted bo'limga biriktirilgan.
  assert.strictEqual(d.listDepartments().length, 10);
  assert.strictEqual(d.listDepartments({ includeExternal: false }).length, 9);
  assert.strictEqual(d.departmentForAgent('peter').id, 'architecture');
  assert.strictEqual(d.departmentForAgent('akkaunt').id, 'account');
  assert.strictEqual(d.departmentForAgent('not-an-agent'), null);
  assert.deepStrictEqual(d.resolveDepartmentTarget('design'), { department: 'design', agent: 'mark' });
  assert.deepStrictEqual(d.resolveDepartmentTarget('peter'), { department: 'architecture', agent: 'peter' });
  assert.strictEqual(d.resolveDepartmentTarget('all'), null);
  assert.strictEqual(d.resolveDepartmentTarget('../../etc'), null);
  for (const bad of ['__proto__', 'constructor', 'toString']) {
    assert.strictEqual(d.getDepartment(bad), null);
    assert.strictEqual(d.departmentForAgent(bad), null);
    assert.strictEqual(d.resolveDepartmentTarget(bad), null);
  }

  // Katta dasturlash ishi: engineering asosiy, mavjud team bo'yicha bo'limlar saqlanadi.
  const big = workflow.plan({ text: 'Noldan CRM tizimi yarat: login, mijozlar bazasi va hisobotlar' });
  assert.strictEqual(big.department, 'engineering');
  assert.deepStrictEqual(big.departments, ['engineering', 'architecture', 'design', 'quality']);
  assert.deepStrictEqual(big.team, ['peter', 'mark', 'jackson', 'tester'], 'eski team o’zgarmasin');
  const bigPrompt = workflow.flowBlock(big);
  assert(bigPrompt.includes("AI BO'LIMLARI"));
  assert(bigPrompt.includes('Muhendislik bo’limi'));
  assert(bigPrompt.includes('Sifat va xavfsizlik bo’limi'));
  assert(bigPrompt.includes('acceptance') || bigPrompt.includes('qabul mezon'));

  // Explicit bo'lim targeti asosiy bo'limni o'zgartiradi, lekin teamni buzmaydi.
  const design = workflow.plan({ text: 'Noldan CRM tizimi yarat', target: 'design' });
  assert.strictEqual(design.department, 'design');
  assert.strictEqual(design.departmentName, 'Dizayn bo’limi');
  assert(design.departments.includes('design'));
  assert.deepStrictEqual(design.team, big.team);
  const targeted = workflow.plan({ text: 'Sarlavha rangini tuzat', target: 'design' });
  assert.deepStrictEqual(targeted.team, ['mark']);
  assert.match(workflow.flowBlock(targeted), /Tanlangan mutaxassis: `mark`/);
  const unavailable = workflow.plan({ text: 'Sarlavha rangini tuzat', target: 'design', off: ['mark'] });
  assert.deepStrictEqual(unavailable.team, []);
  assert.match(workflow.flowBlock(unavailable), /mutaxassis shu ijroda mavjud emas/);

  // Hisob bo'limi targeti hisob ish oqimiga to'g'ridan-to'g'ri yo'naltiradi.
  const account = workflow.plan({ text: 'hisobni tekshir', target: 'account' });
  assert.strictEqual(account.kind, 'hisob');
  assert.strictEqual(account.department, 'account');
  assert.deepStrictEqual(account.team, ['akkaunt']);

  // Taqdimot media bo'limini yetakchi qiladi.
  const presentation = workflow.plan({ text: 'Loyiha uchun taqdimot tayyorla', presentation: true });
  assert.strictEqual(presentation.department, 'media');
  assert(presentation.departments.includes('media'));
  const smallPresentation = workflow.plan({ text: 'Taqdimot tayyorla', presentation: true });
  const smallPresentationFlow = workflow.flowBlock(smallPresentation);
  assert(smallPresentation.team.includes('abbos-marketing'));
  assert(smallPresentationFlow.includes('abbos-marketing'));
  assert(!smallPresentationFlow.includes('Subagent chaqirma'), 'kichik taqdimotda Abbos chaqirilmasligi kerak');

  // Kichik ishda ortiqcha bo'lim prompti qo'shilmaydi.
  const small = workflow.plan({ text: 'Botdagi matnni tuzat' });
  assert.strictEqual(small.department, 'engineering');
  assert(!workflow.flowBlock(small).includes("AI BO'LIMLARI"));

  // Resolved agent snapshot va tizim prompti bo'lim metadata sini ko'rsatadi.
  const resolved = getResolvedAgents();
  assert.strictEqual(resolved.mark.department, 'design');
  assert.strictEqual(resolved.mark.departmentName, 'Dizayn bo’limi');
  assert.strictEqual(resolved.tester.department, 'quality');
  const prompt = getAgentSystemPrompt('mark');
  assert(prompt.includes('Sening AI bo\'liming'));
  assert(prompt.includes('Dizayn bo’limi'));
  assert(prompt.includes('BO\'LIMLARARASI HAMKORLIK'));

  console.log('departments: OK');
} finally {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* Windows band */ }
}

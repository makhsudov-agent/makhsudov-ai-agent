'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const renderer = path.join(__dirname, 'renderer');
const html = fs.readFileSync(path.join(renderer, 'index.html'), 'utf8');
const office = fs.readFileSync(path.join(renderer, 'office.js'), 'utf8');
const officeCss = fs.readFileSync(path.join(renderer, 'office.css'), 'utf8');
const dossier = fs.readFileSync(path.join(renderer, 'agents-dossier.js'), 'utf8');
const icons = fs.readFileSync(path.join(renderer, 'icons.js'), 'utf8');

assert(html.includes('href="office.css"'), 'office.css renderer ga ulangan bo’lsin');
for (const id of [
  'view-ofis', 'pixViewport', 'pix', 'officeConnectionText', 'officeLastUpdate',
  'officeRoster', 'officeAgent', 'officeStats', 'officePipe', 'officeFeed',
  'btnOfficeDemo', 'btnOfficeSound', 'btnOfficeFull', 'btnSceneIn', 'btnSceneOut', 'btnSceneReset',
  'officeSceneQuality', 'officeSceneFallback', 'officeRosterSearch', 'officeRosterFilter', 'officeRosterCount', 'officeRosterEmpty',
  'officeQuickTask', 'officeQuickTaskTarget', 'officeQuickTaskInput', 'officeQuickTaskSend', 'officeQuickTaskStatus', 'officeQueue', 'officeQueueCount',
]) {
  assert.strictEqual(html.split(`id="${id}"`).length - 1, 1, `${id} bitta va unique bo’lsin`);
}
assert(office.includes("canvas.addEventListener('keydown'"), 'sahna klaviatura boshqaruviga ega bo’lsin');
assert(office.includes("avatarFor(a, 'off-chip-avatar')"), 'roster SVG avatar’dan ishlasin');
assert(office.includes("officeConnectionText"), 'jonli snapshot holati ko’rinsin');
assert(office.includes("aria-pressed"), 'toggle tugmalar accessibility holatini saqlashsin');
assert(office.includes('async function sendOfficeTask'), 'tez topshiri real /api/task helper’iga ega bo’lsin');
assert(office.includes('function renderQueue'), 'real queue renderer mavjud bo’lsin');
assert(office.includes("officeSceneQuality"), 'sahna sifat boshqaruvi ulangan bo’lsin');
assert(office.includes("officeSceneFallback"), '3D fallback holati mavjud bo’lsin');
assert(dossier.includes('data-agent-avatar'), 'dossier avatar markeri bo’lsin');
assert(icons.includes('function hydrateAvatars'), 'umumiy avatar hydration mavjud bo’lsin');
assert(officeCss.includes('@media (max-width: 700px)'), 'mobile layout mavjud bo’lsin');
assert(officeCss.includes('prefers-reduced-motion'), 'reduced-motion qo’ri qo’llansin');
assert(/\.off-chip \.off-chip-copy\s*\{[^}]*grid-column:\s*2/.test(officeCss), 'roster matn grid’da to’g’ri positioned bo’lsin');
assert(/\.off-chip \.off-chip-status\s*\{[^}]*grid-row:\s*1/.test(officeCss), 'status indikator eski grid qoidasi bilan konflikt qilmasin');
assert(officeCss.includes('.off-quick-task-row'), 'tez topshiriq layout’i mavjud bo’lsin');
assert(officeCss.includes('.off-queue-item'), 'queue karta stili mavjud bo’lsin');
assert(officeCss.includes('.office-scene-fallback'), 'sahna fallback stili mavjud bo’lsin');

console.log('office-ui: OK');

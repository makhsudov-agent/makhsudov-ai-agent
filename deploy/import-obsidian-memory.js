'use strict';
/** Eski jarvis_memory.json profilini Obsidian vault'ga imported qiladi; mavjud note'larni overwrite qilmaydi. */
const fs = require('fs');
const path = require('path');

const [source, vault] = process.argv.slice(2);
if (!source || !vault) {
  console.error('Uso: node deploy/import-obsidian-memory.js <jarvis_memory.json> <vault-path>');
  process.exit(2);
}
const data = JSON.parse(fs.readFileSync(source, 'utf8'));
const root = path.join(vault, 'Kibriddin');
fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
for (const dir of ['Ishlar', 'Kunlik', 'Xotira', 'Qongiroqlar']) fs.mkdirSync(path.join(root, dir), { recursive: true });

function writeNew(file, content) {
  if (fs.existsSync(file)) { console.log('SAQLANDI ' + file); return false; }
  fs.writeFileSync(file, content, 'utf8');
  console.log('YARATILDI ' + file);
  return true;
}
const profile = data.userProfile || {};
const profileMd = [
  '---', 'tags: [kibriddin, profil, import]', '---', '',
  '# Egasi profili', '',
  'Manba: `' + path.basename(source) + '`', '',
  ...Object.entries(profile).map(([key, value]) => `## ${key}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`),
].join('\n');
writeNew(path.join(root, 'Profil.md'), profileMd);

const facts = [
  profile.owner ? `Egasi: ${profile.owner}` : '',
  profile.defaultLanguage ? `Asosiy til: ${profile.defaultLanguage}` : '',
  ...(profile.longTermObjectives || []).map((x) => `Uzun muddatli maqsad: ${x}`),
  ...Object.entries(profile.preferences || {}).map(([key, value]) => `Afzallik — ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`),
].filter(Boolean);
const memoryMd = [
  '---', 'tags: [kibriddin, xotira, import]', '---', '',
  '# Kibriddin xotirasi', '',
  'Eski jarvis_memory.json-dan imported qilingan doimiy faktlar.', '',
  ...facts.map((x) => `- ${x}`), '',
].join('\n');
writeNew(path.join(root, 'Xotira', 'Xotira.md'), memoryMd);
writeNew(path.join(root, 'Ishlar', 'Eski-xotira-import.md'), [
  '---', `sana: ${new Date().toISOString().slice(0, 10)}`, 'turi: import', '---', '',
  '# Eski xotira importi', '',
  `Manba: ${path.resolve(source)}`, '',
  "Profil, maqsadlar va afzalliklar `../Profil.md` va `../Xotira/Xotira.md` note'larına imported qilindi.", '',
].join('\n'));

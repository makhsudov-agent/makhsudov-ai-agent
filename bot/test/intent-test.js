'use strict';
// Yagona yo'naltirgich (lib/intent.js) uchun birlik sinovlari: node test/intent-test.js
const assert = require('assert');
const { teamTrigger, detectAccount, route, looksLikeTask } = require('../lib/intent');

const contacts = [{ name: 'Dilnoza', username: 'dil' }, { name: '✨', username: '' }, { name: 'Ali Valiyev', username: 'ali_v' }];
let pass = 0; let fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log(`OK   ${name}`); } catch (e) { fail++; console.log(`XATO ${name}\n       -> ${e.message}`); }
}
const eq = (a, b, m) => assert.deepStrictEqual(a, b, m);

// --- jamoa triggeri ---
t('oxirida: "... Bu senga vazifa, AI agent jamoasi uchun."', () => {
  const r = teamTrigger('Kalkulyator sayt yasab ber, qora rangda. Bu senga vazifa, AI agent jamoasi uchun.');
  eq(r.hit, true); eq(r.text, 'Kalkulyator sayt yasab ber, qora rangda');
});
t('ovoz transkripsiyasi (tinish belgisiz): "... bu senga vazifa ai agent jamoasi uchun"', () => {
  const r = teamTrigger('telegram bot yasab ber bu senga vazifa ai agent jamoasi uchun');
  eq(r.hit, true); eq(r.text, 'telegram bot yasab ber');
});
t('boshida: "Vazifa: logotip chiz"', () => { const r = teamTrigger('Vazifa: logotip chiz'); eq(r.hit, true); eq(r.text, 'logotip chiz'); });
t('boshida: "Jamoaga vazifa: landing sahifa"', () => { const r = teamTrigger('Jamoaga vazifa: landing sahifa'); eq(r.hit, true); eq(r.text, 'landing sahifa'); });
t('"#vazifa portfoliyo sayt" emas, "#vazifa: ..." trigger', () => { eq(teamTrigger('#vazifa: portfoliyo sayt').text, 'portfoliyo sayt'); });
t('oxirida: "..., jamoaga topshir"', () => { const r = teamTrigger('Do\'kon uchun CRM tuz, jamoaga topshir'); eq(r.hit, true); eq(r.text, 'Do\'kon uchun CRM tuz'); });
t('oxirida: "— agentlar jamoasi uchun"', () => { eq(teamTrigger('Narxlar jadvalini excelda tayyorla — agentlar jamoasi uchun').hit, true); });
t('apostrof turlari: "bu senga vazifa" ʻ bilan matnda', () => { eq(teamTrigger('Oʻyin yasab ber. Bu sizga vazifa').text, "O'yin yasab ber"); });
t('savol trigger emas: "Senga vazifa berdimmi?"', () => { eq(teamTrigger('Senga vazifa berdimmi?').hit, false); });
t('savol trigger emas: "Agent jamoasi uchun nima qilsa bo\'ladi?"', () => { eq(teamTrigger("Agent jamoasi uchun nima qilsa bo'ladi?").hit, false); });
t('oddiy gap trigger emas', () => { eq(teamTrigger('dumaloq videoyingiz juda zo\'r ekan 😁😁').hit, false); });
t('"vazifani tushuntir" trigger emas', () => { eq(teamTrigger('Bu vazifani menga tushuntirib ber').hit, false); });

// --- hisob niyati ---
t('"hisobni tekshir" -> check', () => eq(detectAccount('Hisobni tekshir').kind, 'check'));
t('"Menga xabar keldimi?" -> check', () => eq(detectAccount('Menga xabar keldimi?').kind, 'check'));
t('"kim yozdi?" -> check', () => eq(detectAccount('Bugun kim yozdi?').kind, 'check'));
t('"suhbatlarni ko\'rsat" -> dialogs', () => eq(detectAccount("Suhbatlarni ko'rsat").kind, 'dialogs'));
t('"menga qo\'ng\'iroq qil" -> call (egasiga)', () => { const r = detectAccount("Menga qo'ng'iroq qil"); eq(r.kind, 'call'); eq(r.target, undefined); });
t('"Dilnozaga ertaga keling deb yoz" (ma\'lum kontakt) -> send', () => {
  const r = detectAccount('Dilnozaga ertaga soat 10 da keling deb yoz', { contacts }); eq(r.kind, 'send'); eq(r.target, 'Dilnoza'); eq(r.text, 'ertaga soat 10 da keling');
});
t('"@ali_v ga yoz: salom" -> send', () => { const r = detectAccount('@ali_v ga yoz: salom, qalaysan?'); eq(r.kind, 'send'); eq(r.target, '@ali_v'); eq(r.text, 'salom, qalaysan?'); });
t('log #40: "Agent profilidan xabar yuboraman ✨ shunga !" -> hisob (agent rejalaydi)', () => {
  const r = detectAccount('Agent proilidan xabar yuboraman ✨ shunga !', { contacts });
  assert(r && ['agent', 'send'].includes(r.kind), JSON.stringify(r));
});
t('"agent hisobidan ✨ ga yoz: rahmat" -> send', () => { const r = detectAccount('agent hisobidan ✨ ga yoz: rahmat', { contacts }); eq(r.kind, 'send'); eq(r.target, '✨'); eq(r.text, 'rahmat'); });
t('"Dilnoza nima yozdi?" -> read', () => { const r = detectAccount('Dilnoza nima yozdi?', { contacts }); eq(r.kind, 'read'); eq(r.target, 'Dilnoza'); });
t('"hisob uchun: Aliga salom yoz" -> agent (aniq belgi)', () => { const r = detectAccount('hisob uchun: Aliga salom yoz'); eq(r.kind, 'agent'); eq(r.text, 'Aliga salom yoz'); eq(r.explicit, true); });
t('ish buyrug\'i yuborish emas: "saytga yangi bo\'lim yoz"', () => eq(detectAccount("saytga yangi bo'lim yoz", { contacts }), null));
t('ish buyrug\'i yuborish emas: "menga kod yozib ber"', () => eq(detectAccount('menga python kod yozib ber', { contacts }), null));
t('oddiy gap hisob emas', () => eq(detectAccount('dumaloq videoyingiz juda zo\'r ekan 😁😁', { contacts }), null));
t('noma\'lum ism yuborish emas: "Karimga ertaga keling deb yoz"', () => eq(detectAccount('Karimga ertaga keling deb yoz', { contacts }), null));

// --- yo'naltirish ---
t('route: oddiy savol -> chat', () => eq(route('Ertaga ob-havo qanday bo\'ladi?').mode, 'chat'));
t('route: trigger -> team (trigger olib tashlangan)', () => { const r = route('Kalkulyator yasab ber. Bu senga vazifa'); eq(r.mode, 'team'); eq(r.text, 'Kalkulyator yasab ber'); });
t('route: hisob -> account', () => eq(route('hisobni tekshir').mode, 'account'));
t('route: trigger hisobdan ustun', () => eq(route("Hisobni tekshiradigan skript yoz. Bu senga vazifa").mode, 'team'));
t('route: doimiy jamoa rejimi', () => eq(route('Logotip chiz', { sticky: 'team' }).mode, 'team'));
t('route: doimiy hisob rejimi', () => { const r = route('Aliga salom de', { sticky: 'account' }); eq(r.mode, 'account'); eq(r.intent.kind, 'agent'); });
t('route: doimiy jamoa rejimida ham hisob niyati ishlaydi', () => eq(route('xabar keldimi?', { sticky: 'team' }).mode, 'account'));

// --- vazifaga o'xshashlik ---
t('looksLikeTask: "Kalkulyator sayt yasab ber" -> ha', () => eq(looksLikeTask('Kalkulyator sayt yasab ber'), true));
t('looksLikeTask: "Qalaysan?" -> yo\'q', () => eq(looksLikeTask('Qalaysan?'), false));

console.log(`\nNATIJA: ${pass} ta o'tdi, ${fail} ta yiqildi (jami ${pass + fail})`);
if (fail) { console.log('SINOV YIQILDI'); process.exit(1); }

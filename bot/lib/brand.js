'use strict';
/**
 * Mahsulot belgisi. PRODUCT standart platforma nomi; mijoz uni o'rnatishda yoki sozlamalarda o'zgartiradi
 * (settings.platform_name). Asoschi o'zgarmaydi: har bir o'rnatmada kichik «asoschi: Makhsudov» yozuvi qoladi.
 * O'rnatmaning egasi esa «Rahbar» bo'lib o'z ismi bilan ko'rinadi (founder_name / owner_title).
 */
const PRODUCT = 'Makhsudov AI Agent';
const FOUNDER = 'Makhsudov';
const CREDIT = `${PRODUCT} · asoschi: ${FOUNDER}`;
/** Ishlab chiqaruvchining bulut serveri: foydalanish statistikasi va admin dashboard (server/cloud, Cloudflare). */
const CLOUD_URL = 'https://ai-agent.makhsudov-ai-agent-cloud.workers.dev';

/** Joriy platforma nomi (sozlamadan). */
function productName() {
  try { return require('./settings').platformName(); } catch { return PRODUCT; }
}

/** Pastki yozuv: nom o'zgartirilgan bo'lsa ham asoschi ko'rinadi. */
function credit(name = productName()) {
  return name === PRODUCT ? CREDIT : `${name} · ${PRODUCT} asosida · asoschi: ${FOUNDER}`;
}

module.exports = { PRODUCT, FOUNDER, CREDIT, CLOUD_URL, productName, credit };

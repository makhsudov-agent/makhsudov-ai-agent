/** Telefon raqamini strikt tel: hedefiga aylantiradi. Faqat raqam va standart separatorlarga ruxsat. */
function normalizeDialerTarget(value) {
  const compact = String(value ?? '').trim().replace(/[\s().-]/g, '');
  const match = compact.match(/^(\+|00)?(\d{7,15})$/);
  if (!match) return null;
  const prefix = match[1] === '00' ? '+' : (match[1] || '');
  return `tel:${prefix}${match[2]}`;
}

module.exports = { normalizeDialerTarget };

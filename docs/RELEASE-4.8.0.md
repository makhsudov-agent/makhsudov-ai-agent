# Makhsudov AI Agent 4.8.0: yangilanishlar

## Telegram bo'limining yangi ko'rinishi
- **Joylashuv:** chapda papkalar va asboblar paneli, kengligi sudrab o'zgaradigan suhbatlar ro'yxati, suhbatning o'zi. Yuqoridagi ortiqcha qatorlar olib tashlandi, hisob ma'lumoti rasm bosilganda ochiladi.
- **Suhbat:** naqshli fon, dumchali pufaklar, guruhda yozganlarning rasmi, kunlar yopishib turadi, xabar kam bo'lsa pastda turadi.
- **Yozish maydoni:** dumaloq, matn yozilganda mikrofon o'rniga yuborish tugmasi chiqadi.
- **Tez yuborish:** xabar darhol ko'rinadi, navbat bilan ketadi. Ketmasa «Qayta yuborish» va «O'chirish» chiqadi.
- **Tahrirlash** yozish maydonida, **reaksiya** bitta bosishda. Ochilgan suhbat keshdan darhol chiqadi.
- **Tuzatildi:** AI Agentdan qaytganda suhbat sarlavhasida robot rasmi qolib ketardi.

## O'zgargan tartib
Oddiy xabar, fayl, ovozli xabar, stiker, tahrir va reaksiya endi ikkinchi tasdiqsiz ketadi. Avvalgi tartib: Telegram sozlamalari → Chat ko'rinishi → «Yuborishdan oldin tasdiq so'rash».
Tasdiq saqlangan amallar: o'chirish, boshqaga uzatish, qadash, hikoya, kontakt, joylashuv, rejalashtirilgan xabar, so'rovnomani to'xtatish.

## 4.7.0 dan qo'shilganlar (alohida chiqarilmagan)
- **Premium emoji:** xabar va reaksiyada harakatli ko'rinadi. Fayllar keshda turadi, ko'rinmayotgani to'xtaydi.
- **So'rovnoma:** natija ustunlari, bir nechta tanlov, viktorina va izoh, ovoz berganlar ro'yxati, variant qo'shish, muddat va sanoq, yashirin natija, ovozni qaytarib olish.
- **Vazifalar ro'yxati:** yaratish, belgilash, vazifa qo'shish, kim bajargani. Telegram yaratishni Premium hisobga beradi.
- **Statistika:** kanal, guruh va bitta post. Grafikda nuqta ustiga borilsa aniq raqam chiqadi, qatorni o'chirib qo'yish va davrni tanlash mumkin.
- **Rasmdagi matn:** o'ng tugma yoki ko'rish oynasida T. Windows'ning o'zi o'qiydi, rasm hech qayerga yuborilmaydi.
- **Maxfiylik istisnolari:** doim ruxsat va hech qachon ro'yxatlari.
- **Tuzatildi:** yorug' mavzuda bildirishnoma matni ko'rinmasdi.

To'liq solishtirish: [TELEGRAM-AUDIT.md](TELEGRAM-AUDIT.md).

## Sinov
`node app/account-outbox.test.js`, `node app/account-chat.test.js`, `python -m unittest discover -s bot/call -p test_*.py`

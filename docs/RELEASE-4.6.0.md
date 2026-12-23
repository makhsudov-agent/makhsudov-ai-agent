# Makhsudov AI Agent 4.6.0: yangilanishlar

## Telegram bo'limi
- **Media chatning o'zida:** rasm, video, GIF, harakatli stiker, albom, dumaloq video, ovoz, qo'shiq va fayllar. Katta fayllar oqim bilan ochiladi, bir marta yuklangani qayta yuklanmaydi (chegara 3 GB, sozlamada tozalanadi).
- **Ko'rish oynasi:** kattalashtirish, surish, burish, oldingi va keyingi, video tezligi, kichik oyna, to'liq ekran, saqlash, ulashish.
- **Ovoz va qo'shiq pleyeri:** to'lqin ustidan o'tkazish, tezlik, navbat, ro'yxatni yoki bitta qo'shiqni takrorlash, aralash tartib, ovoz balandligi, klaviaturadagi media tugmalari.
- **Ovozli va dumaloq xabar:** jonli to'lqin, pauza va davom, eshitib ko'rish, boshi va oxirini kesish, shaxsiy chatda bir marta ochiladigan qilib yuborish.
- **Fayl yuborish:** sudrab tashlash, buferdan qo'yish, birdan 50 tagacha fayl, albom, tartibni almashtirish, tahrirlash, spoyler, ovozsiz, «Fayl sifatida». 2 GB gacha. Yuborish fonda ketadi: foiz, tezlik, to'xtatish, uzilsa qayta urinish. Oluvchi faylning asl nomini ko'radi.
- **Ulashish:** bir necha suhbat, izoh, muallifni yoki izohni yashirish.
- **Telegram sozlamalari:** profil (rasm bilan), maxfiylik, qurilmalar, bildirishnomalar, xotira, chat ko'rinishi, bloklanganlar.
- **Umumiy qidiruv:** chatlar, xabarlar, media, fayllar, havolalar, musiqa, ovozli.

To'liq solishtirish: [TELEGRAM-AUDIT.md](TELEGRAM-AUDIT.md).

## Yangilanish
- Yangi versiya fonda tekshiriladi, bir bosishda yuklanadi, SHA-256 bilan tekshiriladi, o'rnatiladi va dastur qayta ochiladi.
- 4.0.0 dan yangilanadiganlarda bu xabar chiqmasligi mumkin: ular bir marta qo'lda o'rnatadi.

## Xavfsizlik
- Himoyalangan, muddatli va bir martalik media ko'rsatilmaydi, yuklanmaydi va ulashilmaydi.
- Sozlamani o'zgartirish, yuborish va ulashish faqat tasdiqdan keyin bajariladi. Joriy qurilmani bu yerdan chiqarib bo'lmaydi.

## Sinov
`node app/account-media.test.js`, `node app/account-attach.test.js`, `node app/media-protocol.test.js`, `python -m unittest discover -s bot/call -p test_*.py`

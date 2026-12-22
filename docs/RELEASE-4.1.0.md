# Makhsudov AI Agent 4.1.0: Agent hisobi va qo'ng'iroqlar

## Qo'ng'iroqlar (Agent hisobi ichidan)
- Ovozli va video qo'ng'iroq: ikki tomonlama tasvir, kamera, ekran ulashish, rasm yoki video fayl.
- Kiruvchi qo'ng'iroq oynasi: javob, video bilan javob, agentga topshirish, rad etish; Windows bildirishnomasi.
- Suhbat davomida: mikrofon va ovozni o'chirish, qurilma va sifatni almashtirish (360p, 540p, 720p), shaxsiy izoh, to'liq ekran.
- Suhbatni aloqani uzmasdan agentga topshirish va qaytarib olish.
- Qo'ng'iroqdan oldin kamera va mikrofonni sinash. Qo'ng'iroqlar tarixi, javobsizlar.
- Agent begona odam bilan gaplashganda egasining xotirasi, vazifalari va vositalariga kira olmaydi.
- Batareyada Windows qo'ng'iroqni sekinlashtirmaydi, suhbat paytida kompyuter uxlab qolmaydi (`bot/call/power.py`).

## Agent hisobi
- To'liq profil, umumiy fayllar, o'chirilgan va tahrirlangan xabarlar arxivi, rejalashtirilgan xabarlar.
- Barcha suhbatlardan qidirish, suhbat tahlili, suhbatni HTML / TXT / JSON faylga saqlash, tayyor javoblar.
- AI: kelishuv va vazifalarni ajratish, qoralamani tuzatish, 4 tilga tarjima.
- Yorug' mavzuda ko'rinmay qolgan menyu ikonkalari tuzatildi.

## Sinov
`TEST_ONLY=<qism> node bot/test/run-test.js`, `node bot/test/calls-test.js`, `node app/account-calls.test.js`,
`python -m unittest test_desk test_video test_power test_account_tools` (bot/call ichida),
`python bot/call/test_desk_loopback.py` (ikki tomonlama haqiqiy WebRTC, Telegramsiz; yolg'iz ishga tushiring).

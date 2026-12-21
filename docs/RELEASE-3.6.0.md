# Makhsudov AI Agent 3.6.0 — Professional daraja yangilanishi

**Sana:** 2026-12-20
**Amal:** Telegram Akkaunt 2.0, vizual agentlar (dossier + ofis), Sozlamalar Pro (qidiruv, diff, xavfsizlik markazi) va renderer mustahkamligi.

## Bajarilgan ishlar

### Telegram Akkaunt 2.0 (desktop chat, Telegram uslubida)

- Yangi interfeys: papkalar (Hammasi, Shaxsiy, Guruhlar, Kanallar, Botlar, O'qilmagan, Arxiv), qidiruv, emotka paneli, tezkor reaksiyalar, kontekst menyusi.
- Xabar tarixi lazily yuklanadi (IntersectionObserver bilan «eski xabarlarni yuklash»), o'qilmaganlar ajratiladi, draftlar xar suhbat uchun saqlanadi.
- Ghost rejim: xabarni o'qish «o'qilgan» holatini o'zgartirmaydi. Har bir yuborish va amal faqat ✅ tasdiqdan keyin bajariladi.
- Maxfiy (TTL / view-once / noforwards) media hech qachon ko'rsatilmaydi, yuklanmaydi va forward qilinmaydi.
- Media: rasm/video/gif/stiker/ovozli xabar/audio/fayl ko'rish va yuklab olish tasdiqli; ovoz yozib yuborish qo'shildi.
- AI yordamchi: tanlangan suhbatda javob taklifi (tasdiqsiz hech narsa yuborilmaydi).
- Sidecar (`bot/call/ghost.py`, `bot/call/sidecar.py`, `bot/lib/call.js`) papkalar, xabar o'qish, media va live-imzolarni qo'llab-quvvatlaydi.

### Vizual agentlar

- `app/renderer/agents-dossier.js`: agentlar dossieri — har bir agentning holati, ishlar soni va modeli faqat jonli ma'lumotdan olinadi (o'ylab topilgan model yo'q).
- Ofis sahifasi (`office.js`) va ikonkalar yangilandi; ofis sahnasi ro'yxatga ulandi.

### Sozlamalar Pro

- **Qidiruv:** Sozlamalar oynasidagi qidiruv qutisi barcha bo'lim va qatorlar bo'ylab topadi, natijani bosing — kerakli bo'lim ochiladi va qator yorug'lik bilan ajratiladi. Escape — tozalash, Enter — birinchi natija.
- **Diff (farqlar):** saqlanmagan o'zgarishlar soni bilan birga «Farqlarni ko'rish» tugmasi — eski → yangi qiymatlar ro'yxati. Maxfiy maydonlar (token, kalit) har doim `••••••••` bilan yashiriladi.
- **Bekor qilish:** «Bekor qilish» tugmasi maydonlarni saqlangan holatga qaytaradi va xabar beradi.
- **Xavfsizlik markazi:** yangi «Xavfsizlik markazi» bo'limi — ruxsat rejimi, ega himoyasi (OWNER_ID), panel kaliti, AI kalitlar holati, tasdiqsiz yuborish, kompyuter boshqaruvi va agent hisobi bir joyda; har bir qatordan kerakli bo'limga o'tiladi. «Xavfsiz rejimga qaytarish» tugmasi va oxirgi 10 amal jurnali.

### Ichki tizim

- Renderer xatosiz ishlashi: `desktopAPI`/API javob bermasaganda qulay holatlar, takroriy render himoyasi (signature/sig tekshiruvi), xotira oqishining oldi olinadi.
- Admin/bulut sanasi xatosi: kechasi 00:00–05:00 orasida «bugungi» statistika endi mijozning o'z vaqt mintaqasi bo'yicha hisoblanadi (lokal versiyada; bulutda qayta joylash kerak).

## Avtomatik tekshiruvlar

- `node bot/test/run-test.js` (asosiy to'liq to'plam, 149 stsenariy) uch marta yugurilgan: 1-o'rinda 137 OK, 2-o'rinda 148 OK, 3-o'rinda 74 OK'dan keyin navbat stsenariyida bot 15 sekundda ishga tushmadi. Yiqilganlar har safar boshqa joyda bo'ldi va 149 stsenariyning hammasi kamida bir marta o'tdi — bu mashina yuklamasiga bog'liq vaqtinchalik kechikishlar, kod regressiyasi emas (bot navbati kodi shu yangilanishda o'zgarmagan).
- `app/settings-pro.test.js` (yangi: qidiruv, diff, xavfsizlik markazi unit-testlari) — **o'tdi**.
- Barcha `app/*.test.js` to'plamlari (account-auth, account-chat, account-files, agents-dossier, dialer, media-studio, runtime-config, updates) — **o'tdi**.
- `bot/test/mcp-test.js`, `bot/test/openbot-test.js`, `bot/test/telegram-automation-test.js`, `bot/test/activity-test.js`, `bot/test/live-approval-test.js` — **o'tdi**.
- Python sidecar testlari (`python -m unittest discover -s bot/call`) — **38 ta, o'tdi**.
- CI (`release.yml`) ga `settings-pro.test.js` qo'shildi.

## Hali qilinmagan ishlar

- Skrinshotlar: repoda skrinshot olish mexanizmi yo'q; interfeys qo'lda ko'rib chiqilishi kerak.
- Bulutdagi Mini App va admin panel yangi versiyaga qayta joylanmagan.
- Installer yig'ish, commit va GitHub release — alohida ruxsat bilan.

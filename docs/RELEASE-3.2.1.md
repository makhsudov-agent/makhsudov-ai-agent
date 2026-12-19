# Makhsudov AI Agent 3.2.1 — Bugfix Upgrade

**Sana (UTC):** 2026-12-18  
**Amal:** Lokal xato tuzatish, testlar, Windows build va paketlangan ilova tekshiruvi.

## Bajarilgan ishlar

- Sozlash ustasi va renderer’dagi apostrof sintaksis xatolari tuzatildi; Setup, engine va tools IPC javobi yagona va tushunarli bo‘ldi.
- O‘rnatish va login jarayonlari alohida terminal ochmasdan fon rejimida ishlaydi; natija ichidagi terminalga uzatiladi va rendererga holat xabari yuboriladi.
- Claude login `claude auth login` orqali, Antigravity login `agy login` orqali browser oqimiga o‘tkazildi. Haqiqiy browser authentication foydalanuvchining ishtirokini talab qiladi.
- Telegram Mini App, panel va Virtual Office’da native Fullscreen API chaqiriqlari olib tashlandi; xavfsiz CSS focus rejimlari qo‘shildi.
- Bot restart’da eski PID va lock fayl to‘sig‘i tuzatildi; tashqi bot bostirib o‘chirilmaydi va qayta ishga tushirish kerakligi aniq aytiladi.
- Antigravity’da bo‘sh yo‘l keshlanmaydi; o‘rnatgandan keyin status darhol yangilanishi mumkin.
- Setup save’da ochilmagan qadamlardan eski ism, unvon, jamoa va rejim qiymatlari o‘zgarmaydi.
- Reception modal’dagi `recName` scope xatosi tuzatildi.
- Ichki terminalga dasturni ochishda oldingi server loglari ham yuklanadi.
- Tray external bot holati va renderer’dagi `restarting` holati to‘g‘ri ko‘rsatiladi.
- Mini App’da `ai.chain` massiv bo‘lmasa ham xato bermaydi; bulut assetlari qayta generatsiya qilindi.

## Avtomatik tekshiruvlar

- `BOT_TEST=1 node bot/test/run-test.js` — **146/146**, 0 xato (audit tuzatishlari bilan oxirgi yuritish).
- `node server/cloud/test.js` — **17/17**.
- `node bot/test/jarvis-test.js` — **10/10**.
- JavaScript, panel inline script, JSON va versiyalar sinxronligi — **o‘tdi**.
- Native `requestFullscreen()` / `exitFullscreen()` chaqiriqlari target fayllarda yo‘q.
- Windows NSIS build — **muvaffaqiyatli**.
- Release ZIP sirli fayllar skaneri — **o‘tdi**.
- Paketlangan EXE runtime: Setup read, engine/tools status, noto‘g‘ri o‘rnatish javobi, log yuklanishi va restart UI — **o‘tdi**, renderer exception yo‘q.

> Paket testida Windows `APPDATA` yo‘lini o‘zgartirigini e’tiborga olmadi; test mavjud userData bilan yuritildi. Setup save, Telegram authentication yoki tashqi deployment bajarilmadi.

## Artefaktlar

- `dist/upgrade-3.2.1/Makhsudov-AI-Agent-Setup-3.2.1.exe` — 114 605 110 byte.
- `dist/upgrade-3.2.1/Makhsudov-AI-Agent-3.2.1.zip` — 114 575 360 byte.
- ZIP ichida faqat setup.exe va `O'QING.txt`; tokenlar, `.env`, sessiya va sozlamalar yo‘q.

## Qolgan tashqi bosqichlar

1. Haqiqiy Telegram login, qo‘ng‘iroq va Mini App’ni egasi sinashi.
2. Yangilangan EXE’ni toza Windows profilida o‘rnatib sinash.
3. GitHub release va to‘g‘ri `downloadUrl` / `releasesUrl` manzillarini aniqlash; hozir ular bo‘sh.
4. 24/7 server uchun provider, akkaunt, kredensial va alohida deployment ruxsati kerak. Hech narsa onlayn serverga joylanmadi.

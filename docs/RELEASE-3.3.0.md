# Makhsudov AI Agent 3.3.0 — Update Center

**Sana (UTC):** 2026-12-19  
**Amal:** Lokal update markazi, Telegram update tugmalari, bulut login/XWS himoyasi va Windows release.

## Bajarilgan ishlar

- Update manifesti endi cloud `/api/update/manifest` endpointidan olinadi; EXE ichidagi manifest ishlatilmaydi.
- Desktop update EXE’ni HTTPS orqali yuklab, hajmini va SHA-256 ini tekshiradi; noto‘g‘ri fayl o‘rnatilmaydi.
- `simulate:false` update check’ni bloklamaydi; renderer IPC xatolarida javobsiz qolmaydi.
- Telegramda **Sozlamalar → 🔄 Yangilanishlar** tugmasi, avtomatik yangi versiya xabari va release havolasi qo‘shildi. Update telemetriyadan mustaqil.
- Bulut login poll’i rate-limit va atomar bir martalik sessiya bilan himoyalandi.
- WebSocket chipta fallback kaliti `'hub'` olib tashlandi; secret bo‘lmasa chipta bermaydi.
- Xotira faktlari bir xil timestamp’da ham to‘g‘ri tahrirlanadi.
- Claude winget orqali, Antigravity rasmiy skript bilan foydalanuvchi tanlagan papkaga o‘rnatiladi.
- Paketlangan ikonka fayllari unpack qilindi; botga desktop versiyasi `APP_VERSION` orqali uzatiladi.
- Release workflow’ga `deploy/finalize-release.js` va `update-manifest.json` asset qo‘shildi.

## Avtomatik tekshiruvlar

- `BOT_TEST=1 node bot/test/run-test.js` — **146/146**.
- `node server/cloud/test.js` — **20/20** (ikki marta qayta yuritildi).
- `node bot/test/updater-test.js` — **o‘tdi**.
- `node bot/test/jarvis-test.js` — **10/10**.
- 92 ta JavaScript fayli sintaksis tekshiruvi — **o‘tdi**.
- Windows NSIS build — **muvaffaqiyatli**.
- Release ZIP secret scan va CRC — **o‘tdi**.
- Manba source ZIP secret scan — **273 fayl, o‘tdi**.
- Paketlangan EXE CDP runtime: versionsiya `3.3.0`, `desktopAPI`, update check va xato javobi — **o‘tdi**.

> Paket runtime’da Windows ICO image loader’ining non-fatal warning’i kuzatildi; ilova ochildi va renderer/API testlari o‘tdi.

## Artefaktlar

- `dist/upgrade-3.3.0/Makhsudov-AI-Agent-Setup-3.3.0.exe` — **116 041 650 byte**  
  SHA-256: `85b4de19b57cde6a702be69408ec6a147e0f75d0b45cf501e947b9d2a03d07dc`
- `dist/upgrade-3.3.0/Makhsudov-AI-Agent-3.3.0.zip` — **116 012 059 byte**
- `dist/makhsudov-ai-agent-manba-3.3.0.zip` — **273 faylli manba source ZIP**
- `update-manifest.json` — EXE hash/hajmi va public GitHub release URLs to‘ldirilgan.

## Tashqi bosqichlar

1. **Bajarildi:** GitHub repo — https://github.com/makhsudov-agent/makhsudov-ai-agent ; release — https://github.com/makhsudov-agent/makhsudov-ai-agent/releases/tag/v3.3.0 .
2. **Bajarildi:** Cloudflare worker 3.3.0 assetlari bilan dastlabki deploy; `/health`, `/api/update/manifest` va Mini App live tekshirildi. Yangilangan public manifest keying deploy’da qo‘llaniladi.
3. Oracle Always Free VPS’da `deploy/server-setup.sh` orqali bot/systemd/Caddy o‘rnatish; kompyuter o‘chiq paytda ham bot ishlashi uchun hali user akkaunti/VPS kerak.
4. Cloudflare’ga yangi public manifestni qayta deploy qilish.

GitHub repo va release yaratildi; Oracle akkaunti/VPS hali yaratilmagan. Tokenlar chatga yuborilmaydi.

# Makhsudov AI Agent 3.2.0 — Release Upgrade

**Sana (UTC):** 2026-12-18  
**Amal:** Lokal release upgrade, testlar, Windows build va restart.

## Bajarilgan ishlar

- Paketlangan sidecar uchun `BOT_ENV_FILE`, `BOT_DATA_DIR`, `BOT_LOG_DIR` va `CALL_SESSION` qo‘llab-quvvatlandi.
- Paketlangan build’da `.venv` va `.session` saqlanmasligi hisobga olindi: birinchi ishga tushirishda Python muhiti userData ichidagi runtime papkada yaratiladi.
- Sidecar log, debug, Ghost arxiv sozlamalari va relay fayllari endi mos runtime data papkasida ishlaydi.
- Desktop sidecar launcher va bot guard bir xil runtime yo‘llarini ishlatadi.
- Updater soxta simulyatsiyani olib tashladi: manifest bo‘lmasa aniq xato, faqat HTTPS `.exe` yuklab olinadi va haqiqiy fayl o‘rnatiladi.
- `package.json`, `package-lock.json` va `update-manifest.json` versiyasi `3.2.0` ga sinxronlandi.
- Interfeysdagi qattiq persona matnlari umumiy rol matniga o‘tkazildi; dynamically boshqariladigan ismlar saqlandi.
- `deploy/make-release-zip.js` endi `DIST_DIR` orqali alohida build papkasini qo‘llab-quvvatlaydi.

## Avtomatik tekshiruvlar

- `BOT_TEST=1 node bot/test/run-test.js` — **146/146**.
- `node bot/test/jarvis-test.js` — **10/10**.
- `node bot/test/intent-test.js` — **36/36**.
- Python `test_frames.py`, `test_vad.py`, `test_explain.py` — **o‘tdi**.
- JavaScript, JSON va PowerShell sintaksis tekshiruvlari — **o‘tdi**.
- Windows NSIS build — **muvaffaqiyatli**.
- Release ZIP sirli fayllar skaneri — **o‘tdi**.

## Artefaktlar

- `dist/upgrade-3.2.0/Makhsudov-AI-Agent-Setup-3.2.0.exe`
- `dist/upgrade-3.2.0/Makhsudov-AI-Agent-3.2.0.zip`

Paket tarkibida `.env`, `.session`, `bot/data`, `state.json`, `history.json` va `.venv` topilmadi. Faqat `bot/.env.example` mavjud.

## Restart va lokal health-check

- Desktop va bot yangilangandan keyin qayta ishga tushirildi.
- Panel API: **HTTP 200**.
- Sidecar `/health`: **HTTP 200, `ok:true`, faol qo‘ng‘iroq yo‘q**.
- Joriy rejim: **`toliq`**; bu sozlama o‘zgartirilmadi.

## Qolgan tashqi bosqichlar

1. Egasi ishtirokida haqiqiy Telegram tugmalari va qo‘ng‘iroqni livesinash.
2. Yangilangan EXE’ni toza Windows profilida o‘rnatib, bot/panel/sidecarni livesinash.
3. GitHub release va to‘g‘ri `downloadUrl`/`releasesUrl` manzillarini aniqlash; bu bosqichda hech narsa Joylanmadi.
4. 24/7 server uchun VPS, domain, admin token va alohida deploy ruxsati kerak.

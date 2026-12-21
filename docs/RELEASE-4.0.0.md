# Makhsudov AI Agent 4.0.0 — Stable release

**Sana:** 2026-12-21

**Branch:** `release/4.0.0`

**Amal:** Upgrade Studio, Ikkinchi miya / Obsidian, avtonom setup, adaptiv ish oqimi va renderer/xavfsizlik mustahkamligi.

## Asosiy yangiliklar

### Upgrade Studio (faqat egasi uchun)

- Telegram orqali 6 raqamli owner verification: kod 5 minut amal qiladi, urinishlar soni cheklanadi va sessiya 30 minutdan keyin yakunlanadi.
- Upgrade bo'limi alohida LLM chat bilan ishlaydi; jamoa vazifasi, Telegram account amali yoki kompyuter boshqaruvi Studio chatiga berilmaydi.
- Explicit CLI engine tanlovi va Safe upgrade / full-mode amallar alohida confirm qilinadi.
- MCP, plugin va skill katalogi lokal manbalardan olinadi; `SKILL.md` konteksti alohida boshqariladi.
- Panel, MCP va audit DTO'lari whitelist/owner gate orqali ishlaydi; token, kalit va maxfiy tarix niqoblanadi.

### Ikkinchi miya — Obsidian va lokal xotira

- Kompyuterdagi Obsidian vault'larni avtomatik topish, yangi vault yaratish, Obsidian ro'yxatiga qo'shish va `obsidian://` orqali ochish.
- ChatGPT, Claude va Gemini eksport arxivlaridan lokal import; ZIP arxiv diskka ochilmaydi, streaming va zip-slip/bomba himoyasi bor.
- Lokal FTS indeks va qidiruv, agent xotirasiga bog'lanish, manba va maxfiylik nazorati.
- Import faqat `<vault>/Kibriddin/Miya/` ichiga yoziladi; foydalanuvchi eski yozuvlariga tegilmaydi.
- Kalit, parol va karta raqamlari niqoblanadi; import ma'lumoti bulutga avtomatik yuborilmaydi.

### Avtonom setup va dependency installation

- Setup ustasi dependency'larni navbat bilan tekshiradi, yetishmaganni rasmiy manbadan o'rnatadi va retry/skip/stop მხარდაჭaydi.
- Winget orqali Windows dependency'lari va rasmiy Google/Anthropic installer'lari qo'llaniladi.
- Login URL'lari allowlist orqali cheklangan; token/kalit renderer'ga to'g'ridan-to'g'ri berilmaydi.
- Obsidian vault va MCP ulanishi setup bosqichlarida alohida tekshiriladi.

### Adaptiv ish oqimi va token tejamkorligi

- Vazifa hajmi va turi bo'yicha kichik/orta/katta/account oqimlari tanlanadi.
- `auto`, `tejamkor` va `puxta` ish uslublari mavjud; mayda ish uchun butun jamoa chaqirilmaydi.
- Token va xarajat hisobi jobb history'ga qo'shiladi; Claude capability flags xotiradan qayta ishlatiladi.

### Interfeys va dizayn aktivlari

- Buyruqlar va chat, Ikkinchi miya, Settings Home va Upgrade Studio bo'limlari yangilandi.
- Local MK Emoji shrifti va dizayn/template aktivlari repo'ga qo'shildi.
- App icon candidate'lari release asset emas, dizayn hujjati sifatida saqlanadi.

### Xavfsizlik va release engineering

- Owner gate, CSRF/Host allowlist, secret masking va audit redaction kuchaytirildi.
- NSIS build, ASAR content check, SHA-256/size manifest va ZIP secret scan release workflow'ga ulandi.
- `docs/RELEASE-4.0.0.md` release'ning aniq scope va limitation'larini saqlaydi.

## Tekshiruvlar (2026-12-21)

- Bot test parts, har biri alohida Node process'da: **146/146 passed** (`birlik` 38, `asosiy` 31, `byudjet` 14, `qongiroq` 15, `rejimlar` 20, `ai` 9, `wizard` 5, `xotira` 3, `bulut` 6, `antigravity` 5).
- Release workflow Node matrix (Telegram automation, admin/cloud, app/account/settings/Upgrade Studio, engine/MCP/setup/dialer): **clean, `RELEASE_MATRIX_OK`**.
- Python: **38 tests OK, 3 skipped**.
- `node --check` (53 JS fayli), JSON parse, UTF-16/NUL scan va `git diff --check`: clean.
- Monolithic suite note: bir Windows run’da ikki `waitDone` timeout bo‘ldi; isolated `asosiy` **31/31** va barcha parts clean rerun qilindi. CI release workflow har bir part’ni alohida process’da bajaradi.
- NSIS EXE build: clean. `Makhsudov-AI-Agent-Setup-4.0.0.exe` — 119,635,464 bytes; SHA-256 `64e99f9eaa2ff61f304bd4d25ce6727abeef08b18523b62543507e080d1b427b`.
- ASAR/unpacked: 302 fajl, forbidden files `0`, secret hits `0`; ZIP ichida faqat EXE va `O'QING.txt`, CRC clean.
- Packaged EXE MCP smoke-test: `makhsudov-agent 5.0.0`, exit `0`.
- GitHub Actions release natijasi publish keyin tekshiriladi.

## Ma'lum limitation'lar

- Haqiqiy Telegram account, production Cloudflare/D1 admin paneli va real user account opt-in testlari bu environment'da to'liq tekshirilmagan.
- Telegramning har bir rasmiy funksiyasi Bot API yoki sidecar orqali avtomatik ishlamasligi mumkin; qo'llab-quvvatlanmagan amal aniq xato qaytaradi.
- Bulut admin/Mini App yangi versiyaga alohida deploy qilinishi kerak.
- Dizayn candidate'lari foydalanuvchining tanlashigacha final app icon o'rnini bosmaydi.

# JARVIS v3.0: To'liq Loyiha Auditi va Master Arxitektura Tahlili

Ushbu hujjat **JARVIS v3.0** tizimining texnik auditi, avtonom o'rganish mexanizmlari, 4-qatlamli doimiy xotira, Task State Machine, Model Context Protocol (MCP) va kiberxavfsizlik ruxsatlari haqida to'liq hisobot beradi.

---

## 1. JARVIS v3.0 Bosh Arxitekturasi

Tizim Master System Instructions talablari asosida 100% to'liq modernizatsiya qilindi:

```
👑 Janob Maxsudov (Desktop App / Telegram / Voice / Live Calls)
      │
      ▼
🧠 JARVIS Core (bot/lib/jarvis/)
      ├── 1. Identity & Prompt Doctrine (O'zbek / EN / RU, Zero Hallucination)
      ├── 2. Autonomous Learning Engine (10 bosqichli bilim sikli, 5 toifa)
      ├── 3. 4-Tier Long-Term Memory (User, Project, Knowledge, Interaction)
      ├── 4. Project Workspace Engine (Mustaqil kontekst: SPEC, ARCHITECTURE, ADR)
      ├── 5. Task State Machine (PENDING ➔ PLANNING ➔ IN_PROGRESS ➔ REVIEW ➔ COMPLETED)
      ├── 6. MCP Tool Manager (Model Context Protocol, dynamic schema & execution)
      ├── 7. Security Levels (Level 1: Read, Level 2: Reversible, Level 3: Consequential, Level 4: Destructive)
      ├── 8. Research Engine (Rasmiy hujjatlar, manba tekshiruvi, versiya nazorati)
      └── 9. Retrospective Engine (Avtomatik vazifalar auditi va saboqlar)
      │
      ▼
👥 Ixtisoslashgan Agentlar Jamoasi
      ├── 👔 Sardor (Executive PM)
      ├── 💁‍♀️ Zilola (Front-Desk / Triage)
      ├── 📝 Peter (SPEC & Architecture)
      ├── 🎨 Mark (UI/UX & Fluent Design)
      ├── 💻 Jackson (Fullstack Code & Execution)
      ├── 🧪 Tester (QA & Security Verification)
      ├── 📊 Abbos Marketing (Media & Pitch Deck)
      └── ⚡ Gemini 3.8 Flash (Kognitiv Maslahatchi)
```

---

## 2. Asosiy Yangi Modullar (bot/lib/jarvis/)

1. **`identity.js`**: JARVIS shaxsiyati, ko'p tilli muloqot va Middle+ darajadagi dasturlash talablari.
2. **`learning.js`**: 10 bosqichli bilim sikli. Bilimlar 5 ta aniq toifaga ajratiladi:
   - `VERIFIED_KNOWLEDGE`
   - `EXPERIMENTAL_FINDINGS`
   - `USER_PROVIDED`
   - `UNVERIFIED_ASSUMPTIONS`
   - `OUTDATED_INFO`
3. **`memory.js`**: 4 qatlamli doimiy xotira (Tier A: Profil, Tier B: Loyihalar, Tier C: Texnik bilimlar, Tier D: Muloqotlar).
4. **`workspace.js`**: Har bir loyiha uchun mustaqil Workspace yaratish (`PROJECT.json`, `SPEC.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `DECISIONS.md`, `TASKS.json`). Loyihaga qaytganda kontekst avtomatik tiklanadi.
5. **`state_machine.js`**: Qat'iy holat mashinasi va **Verification Gate** (amalda tekshirilmasdan turib ish muvaffaqiyatli deb e'lon qilinmaydi).
6. **`mcp.js`**: Model Context Protocol asboblar menejeri (File, Windows status, Research, Voice, Telegram).
7. **`security_levels.js`**: 4-darajali ruxsatlar nazorati (Level 1 dan Level 4 gacha) va kiruvchi tashqi ma'lumotlarni sanitizatsiya qilish.
8. **`research.js`**: Rasmiy manbalardan (docs.python.org, nodejs.org, mdn, postgresql.org) avtomatik ma'lumot to'plash va iqtiboslarni tekshirish.
9. **`retrospective.js`**: Har bir vazifa yakunlangach, uning sifatini (Grade A/B/C) baholash va saboqlarni (`lessons learned`) xotiraga kiritish.

---

## 3. Telegram va Web Panel Yangi Buyruqlari

| Buyruq | Vazifasi |
|---|---|
| `/jarvis` | JARVIS v3.0 bosh intellekt holati, xotira, MCP va metrikalar |
| `/memory [so'rov]` | 4-qatlamli doimiy xotiradan semantik qidiruv |
| `/learn <mavzu>` | 10-bosqichli avtonom o'rganish siklini ishga tushirish |
| `/workspace [loyiha]` | Mustaqil loyiha muhiti va hujjatlar (SPEC, ADR, TASKS) |
| `/mcp` | Ulangan MCP asboblari va ularning ruxsat darajalari |
| `/audit` | Kiberxavfsizlik va ruxsatlar auditi jurnali |

---

## 4. Test va Verifikatsiya Natijalari

JARVIS v3.0 ning barcha 10 ta moduli uchun maxsus avtomatlashtirilgan test to'plami (`bot/test/jarvis-test.js`) tuzildi va muvaffaqiyatli o'tkazildi:
- **Jami sinovlar:** 10 ta
- **Muvaffaqiyatli:** 10 ta (100% PASS)
- **Xatolar soni:** 0 ta
- **Tekshirilgan yo'nalishlar:** Shaxsiyat va tillar, Level 1-4 ruxsatlar, 4-qatlamli xotira, 10-bosqichli o'rganish, loyiha workspace va kontekst tiklash, Task State Machine (Verification Gate), MCP asboblar boshqaruvi, rasmiy tadqiqotlar, retrospektiva va umumiy tizim telemetriyasi.

---

## 5. Audit: 2026-12-17 (rahbar, ismlar, kompyuter boshqaruvi)

### Bajarildi va tekshirildi

| Ish | Qayerda | Tekshiruv |
|---|---|---|
| Mijoz «Rahbar» (yoki o'z unvoni) bo'lib o'z ismi bilan ko'rinadi; «ta'sischi» unvoni rad etiladi; mahsulot asoschisi faqat `bot/lib/brand.js` da | settings.js, bot.js, dastur, panel | birlik sinovi + Telegram ssenariysi |
| O'rnatishda har bir agent tushuntiriladi va ismi so'raladi | `bot/setup.js` | qo'lda |
| Ismlarni keyin o'zgartirish: Telegram «👥 Jamoa ismlari», dastur «AI jamoa → Unvoningiz» | bot.js, app/renderer | Telegram ssenariysi |
| Agentlar kompyuterni boshqaradi: skrinshot, sichqoncha, klaviatura, oynalar | `bot/mcp/computer.js`, `bot/tools/desktop.py` | vaqtinchalik oynada: bosish, o'zbek va rus matni, taqiqlangan birikma |
| Kompyuter boshqaruvi tugmasi: Telegram va dastur; dashboarddan o'zgarsa Telegramga xabar | bot.js, control.js | birlik + ssenariy |
| Dasturda «Tokenlar (bugun)» kartasi, qo'llanmada 3 ta yangi bo'lim | index.html, app.js | sahifa tuzilishi tekshirildi |
| Bot o'chib qolsa, ishlayotgan ish «uzildi» bo'lib tarixda qoladi va Telegramga xabar keladi | jobs.js | birlik sinovi |
| Panel «ulanmoqda» da qotib qolmaydi: bot ishlamasa aniq qizil xabar | panel.html | Electron'da sinaldi |

### Qolgan ishlar (muhimlik tartibida)

1. **Agent fayllaridagi eski ism.** `.claude/agents/akkaunt.md`, `kibriddin.md`, `.agents/skills/agents-orchestration/SKILL.md` da «Janob Maxsudov» va «(Igf)» bor. Bu fayllarni o'zgartirish egasining tasdig'ini talab qiladi.
2. **Claude Code yo'riqnomasi (CLAUDE.md).** Claude Code shu papkada ochilganda tizimni tanishi uchun. Tasdiq kerak.
3. **Telegram tugmalarini jonli sinash.** Telegram Web'ga botning egasi akkaunti bilan kirish kerak.
4. **Haqiqiy sinov qo'ng'irog'i.** Egasi ishtirokida.
5. **Qo'ng'iroq xizmati (sidecar) dastur ochilganda o'zi ishga tushmaydi.** Hozir alohida ishga tushiriladi.
6. **Paketlangan .exe:** `.claude` papkasi build fayllariga kirmagan; sidecar `.env` yo'li va `BOT_DATA_DIR` tekshirilmagan.
7. **Tizim tekshiruvi (doctor):** ffmpeg borligini tekshirmaydi.
8. **Yangilash manzili** (`update-manifest.json`) hali mavjud bo'lmagan GitHub repoga qaraydi. Repo (yopiq yoki ochiq) egasi tanlovi.
9. **Kompyuter boshqaruvi:** ekran masshtabi 100% dan katta bo'lganda va 3+ monitorda sinalmagan.
10. **24/7 server** oxirgi bosqich (`docs/SERVER.md` tayyor).

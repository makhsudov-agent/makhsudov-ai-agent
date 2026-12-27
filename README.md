# Makhsudov AI Agent 4.13.0: Avtonom AI Hamkor & Muhandislik Ekotizimi
## Windows Desktop Ilovasi (.exe), Telegram Bot va Ko'p Agentli Tizim

> **4.13.0 Release (2026-12-25):** Instagram Desktop Pro Studio (rasmiy Graph API: Reels, Stories, Carousel, Insights, Publish Studio, moderatsiya va oflayn lokal arxiv), Android · APK tahlili (150 MB limit olib tashlandi, ZIP64 random-access, Android runtime’ga uzatish) va `package.json` build/asarUnpack tuzatishlari. Batafsil: [docs/RELEASE-4.13.0.md](docs/RELEASE-4.13.0.md).

Sizning nazoratingiz ostida ishlaydigan professional avtonom AI dasturlash va muhandislik jamoasi. Tizim Master System Instructions talablari asosida 100% to'liq modernizatsiya qilingan bo'lib, o'zining **10-bosqichli avtonom o'rganish dvigateli**, **4-qatlamli doimiy xotirasi**, **Task State Machine (Verification Gate)** va **Model Context Protocol (MCP)** vositalariga ega.

### 🖥️ Windows Desktop Ilovasi (.exe) Afzalliklari:
1. **Fonda Avtomatik Ishlash**: Ilova ochilishi bilan barcha fon serverlari avtomatik ishga tushadi. Windows PowerShell yoki CMD qora oynalari **mutlaqo ochilmaydi**!
2. **Ichki Terminal (Server Console)**: Serverning barcha stdout/stderr loglari to'g'ridan-to'g'ri ilovaning o'zidagi rangli terminalda jonli oqib turadi.
3. **🎙️ Ovozli Xabarlar Studiyasi (STT / TTS)**: Ilova ichida mikrofondan ovozli xabar yozish, Gemini/Whisper orqali matnga o'girish va ovozli javoblarni tinglash.
4. **📞 Qo'ng'iroq Markazi (Telephony)**: Jonli ovozli audio qo'ng'iroq (Sardor bilan mikrofon orqali real-vaqtda suhbatlashish) va Telegram orqali telefonga qo'ng'iroq yo'llash.
5. **🏢 Virtual Pixel Ofis**: Agentlar stollari, majlis zali, jonli harakatlar va animatsiyalar.
6. **📁 Loyihalar & Sandbox**: Yaratilgan loyihalarni Windows Explorer'da ochish, kodlarni ko'rish va sandbox orqali brauzersiz sinash.
7. **⚙️ Vizual Sozlamalar**: API kalitlar, bot token, Obsidian Vault (Windows papka tanlagich bilan) va AI dvigatellarini 1 marta bosish bilan boshqarish.

## Yuklab olish va o'rnatish

1. **Releases** bo'limidan (yoki Telegramda yuborilgan) **`Makhsudov-AI-Agent-<versiya>.zip`** ni yuklab oling, ZIP'dan chiqaring va ichidagi `Makhsudov-AI-Agent-Setup-<versiya>.exe` ni ishga tushiring.
2. Dastur birinchi ochilganda **Sozlash ustasi** chiqadi: o'z Telegram botingiz, Telegram orqali hisobga kirish, ism va agentlar ismlari, AI dvigateli (Claude, OpenBot agenti yoki tekin Google Antigravity) va o'zingizning AI kalitlaringiz, ovoz, kompyuter boshqaruvi. Har qadamda qisqa qo'llanma bor.
3. Telegramda botingizga yozing yoki botdagi **Boshqaruv** tugmasi bilan Mini App'ni oching. Tamom.

Qisqa qo'llanma: [docs/ORNATISH.md](docs/ORNATISH.md). **Claude'ning tekin tarifida** Claude Code ishlamaydi: unda ustada Google Antigravity'ni ulang (Google akkaunt bilan tekin) yoki «Jamoa» belgili kalitlardan birini qo'ying.

## 🤝 OpenBot bilan

[OpenBot](https://openbot.run) o'rnatilgan bo'lsa, Claude Code shart emas: vazifalarni sizning OpenBot agentingiz o'zingiz ulagan provayder (masalan Claude) bilan bajaradi. Teskari yo'nalishda OpenBot agentlari MCP server orqali botga vazifa beradi, ish holatini kuzatadi va to'xtatadi.

1. OpenBot'ni o'rnating, OpenBot hisobingiz bilan kiring va AI provayderni ulang.
2. Agent chatining yon panelidagi sozlamalarda **Permissions → «Local scripts»** ni yoqing.
3. Sozlash ustasida **OpenBot** (yoki **Avto**) ni tanlang va Telegramda ⚙️ Sozlamalar → 🤖 AI dvigateli → **🤝 OpenBot: agent va sinov** → **🧪 Sinash** (`/openbot`).

Avto rejimda tartib: Claude Code (kirilgan bo'lsa) → OpenBot agenti (Claude yo'q yoki limiti tugasa) → Antigravity / boshqa AI CLI → tekin modellar. To'liq qo'llanma: [docs/OPENBOT.md](docs/OPENBOT.md).

Manba koddan ishlatish (dasturchilar uchun): `ORNATISH.bat`, keyin `MAKHSDUVOV-AGENTS-APP.bat`. Foydalanuvchilarga yuboriladigan ZIP: `npm run build:win`, keyin `npm run release:zip`.

## Yangi (2026-12-18): hisoblar, Mini App va har qanday vazifa

| Imkoniyat | Qanday ishlaydi |
|---|---|
| **Telegram orqali hisob** | Parol yo'q. Dastur bir martalik kalit yaratadi, foydalanuvchining o'z boti **🔑 Kirish** tugmasini yuboradi, bosilganda dastur o'zi kiradi. Mini App ham shu Telegram akkaunt bilan taniydi |
| **Yangi va eski foydalanuvchi** | Yangi foydalanuvchi ism, familiya, murojaat, jamoa va agentlar ismlarini kiritadi. Eski foydalanuvchi yangi kompyuterga kirsa, ismlar, agentlar va xotira o'zi ko'chadi |
| **Mini App** | Bot pastidagi **Boshqaruv** tugmasi. Noutbukda to'liq ekranda, telefonda oddiy ilova kabi. Bo'limlar: Bosh (jonli holat, xarajat), Buyruq (jamoa vazifasi yoki tezkor javob), Xotira, Sozlash. Cloudflare'ning bepul serverida doim ishlaydi |
| **Agent xotirasi** | Faktlar va qoidalar hisobda saqlanadi, har ishda hisobga olinadi va Mini App'da tahrirlanadi. Obsidian shart emas |
| **O'z kalitlari** | Har bir foydalanuvchi o'zi AI kalit oladi (OpenRouter, Z.ai, DeepSeek, Kimi, Groq, Cerebras, Mistral, GitHub Models, SambaNova, NVIDIA, Gemini). Kalitlar faqat foydalanuvchi kompyuterida qoladi |
| **Har qanday vazifa** | Video, ovoz, rasm, Word/PDF/Excel, taqdimot, sayt: skill o'rnatmasdan. Agent Python va ffmpeg bilan o'zi bajaradi va faylni Telegram'ga yuboradi |
| **Kompyuter boshqaruvi** | To'liq rejimda agent ekranni ko'radi va sichqoncha/klaviatura bilan ishlaydi. Dastur Windows bilan birga fonda ishga tushadi |


## Yangi (2026-12-15): uch rejim — 💬 Chatbot · 👥 Jamoa · 📱 Hisob, MCP server

Bot endi har bir xabarni (matn ham, ovoz ham) o'zi to'g'ri joyga yo'naltiradi. Batafsil reja: [docs/TZ.md](docs/TZ.md).

| Rejim | Qachon | Nima bo'ladi |
|---|---|---|
| 💬 **Chatbot** (standart) | Oddiy gap, savol, maslahat | 1–3 soniyada AI javob (Gemini → zaxira zanjiri), suhbat xotirasi bilan (12 juft, 6 soat). Claude limiti sarflanmaydi. Ovozli savolga ovozli javob ham keladi |
| 👥 **Jamoa** | Xabar **oxirida** «bu senga vazifa», «AI agent jamoasi uchun», «jamoaga topshir» yoki **boshida** «Vazifa:» | Trigger so'zlari olib tashlanib, vazifa Sardor → Peter → Mark → Jackson → Tester ga ketadi. Ovozda ham ishlaydi (tasdiqsiz). Faqat «bu senga vazifa» deb alohida yozsangiz, oldingi xabaringiz vazifa bo'ladi |
| 📱 **Hisob** | «hisobni tekshir», «suhbatlarni ko'rsat», «Dilnoza nima yozdi?», «Dilnozaga ertaga keling deb yoz», «menga qo'ng'iroq qil», «hisob uchun: ...» | Agent Telegram hisobi lokal boshqariladi. **Yuborishdan oldin doim karta: ✅ Yubor / ✏️ Tahrirla / ❌ Bekor.** Bir xil ism bo'lsa tanlash tugmalari chiqadi |

### AI bo'limlar tizimi

- **Bo'limlar bo'yicha marshrut:** `core`, `management`, `architecture`, `design`, `engineering`, `quality`, `media`, `cognitive` va `account` bo'limlari bitta registryda (`bot/lib/departments.js`) saqlanadi. Vazifa rejasi asosiy bo'lim va handoff/qabul mezonlarini promptga qo'shadi; eski agent zanjiri va xavfsizlik rejimlari saqlanadi.
- **Panelda boshqarish:** Chat → «Kimga yuboriladi» ro'yxatida AI bo'limlari ham bor. Agentlar dossier kartasida bo'lim nomi ko'rinadi va bo'yicha qidirish ishlaydi. Batafsil: [docs/AI-DEPARTMENTS.md](docs/AI-DEPARTMENTS.md).

- **Maxfiylik:** hisobdagi xabarlar, ismlar va kontaktlar AI provayderga **yuborilmaydi**. AI faqat sizning buyrug'ingizni tahlil qiladi; ismni topish va natijani ko'rsatish kompyuteringizda bajariladi.
- **Aqlli tugmalar:** chatbot javobi ostida «👥 Jamoaga topshir» (katta ishga o'xshasa) va «↩️ Kamola ga yuborish» (agent hisobiga yaqinda yozgan odamga Reply qilmay javob yozgan bo'lsangiz).
- **🧭 Yo'nalish** (⚙️ Sozlamalar): doimiy rejim: 🤖 Avto · 💬 Chatbot · 👥 Jamoa (avvalgidek hammasi jamoaga) · 📱 Hisob. Standart: `.env` da `ROUTE_DEFAULT=auto`. **📋 Holat** hozirgi yo'nalishni ko'rsatadi.
- **🔌 MCP server** (`bot/mcp/server.js`, loyiha ildizida `.mcp.json`; o'rnatilgan dasturda `Makhsudov AI Agent.exe --mcp-server`, Node shart emas): tizim OpenBot, Claude Code, Claude Desktop, Cursor kabi istalgan MCP mijozga 13 ta asbob bilan ochiladi — `hisob_yangi_xabarlar`, `hisob_suhbatlar`, `hisob_chatni_oqi`, `hisob_xabar_yubor` (faqat sizning ✅ tasdig'ingiz bilan), `jamoaga_vazifa`, `ish_holati`, `ishni_toxtat`, `jamoa_holati`, `loyihalar`, `dvigatel_holati`, `xotira_qidir`, `egasiga_xabar`, `tizim_holati`. Sozlamalarni o'zi topadi (manba kod yoki o'rnatilgan dastur papkasi). Har chaqiruv `data/mcp-audit.jsonl` ga yoziladi. Botda: `/mcp`.
- **Xavfsizlik tuzatishlari:** panel endi tokensiz «desktop» sarlavhasini qabul qilmaydi (ilova tokeni bilan ishlaydi); JARVIS fayl asboblari faqat loyiha papkasi ichida, `.env`/sessiya/data ga yo'q; `.gitignore` ga `*.session`, `.env`, `settings.local.json` qo'shildi; dumaloq video izohiga Reply ham agent hisobidan javob bo'lib ketadi.

## Yangi (2026-12-14): tizim holati, kiruvchi xabarlar, agent akkaunti

- **🩺 Tizim holati (panel):** barcha AI kalitlar jonli tekshiriladi (ishlayapti / kvota / kredit yo'q / yaroqsiz / kiritilmagan), qo'ng'iroq va agent akkaunti holati. Terminalda: `node bot/tools/check-keys.js`.
- **📨 Kim yozsa xabar beradi:** botga begona odam yozsa yoki agent Telegram akkauntiga kimdir yozsa, egasiga Telegramda bildirishnoma keladi va panelning «Xabarlar» bo'limida saqlanadi. Begonaga bot hech narsa javob bermaydi va buyruqlari bajarilmaydi. O'chirish: `.env` da `NOTIFY_STRANGERS=0`.
- **👻 Agent akkaunti kuzatuvi (AyuGram uslubida, lokal):** agent akkauntiga kelgan har bir xabar (matn, rasm, video, ovoz, dumaloq video, fayl) bot orqali egasiga yuboriladi, xabarlar o'qilgan deb belgilanmaydi. Bir martalik media ochilmasdan saqlanadi; o'chirilgan xabar (nima yozilgani bilan) va tahrir (oldin → keyin) ham keladi. Akkaunt onlayn ko'rinmaydi. Arxiv faqat shu kompyuterda, OneDrive'dan tashqarida: `%USERPROFILE%\\.makhsudov-agent\\agent-archive` (SQLite + media, 30 kun; boshqa joy: `GHOST_ARCHIVE_DIR`). Sozlamalar: botda `/kuzatuv` yoki .env da `GHOST_*`.
- **↩️ Agent akkauntidan javob berish:** botga kelgan bildirishnomaga **Reply** qilsangiz, javobingiz (matn, rasm, ovoz, fayl) bot orqali emas, **agent akkauntingiz nomidan** o'sha odamga boradi va asl xabariga javob bo'lib ulanadi. Javobingizni tahrirlasangiz, u yerdagi xabar ham tahrirlanadi. Yangi suhbat boshlash: **📱 Hisob → ✍️ Xabar yozish**. **Ovozli javob:** **👻 Kuzatuv** menyusida «Javobni ovozli xabar qilib yuborish» ni yoqsangiz, siz yozgan matn o'zbekcha ovozga (OGG/Opus) aylantirilib, agent akkaunti ovozli xabar sifatida yuboradi. Hammasi "arvoh" rejimida (o'qilgan deb belgilanmaydi, onlayn ko'rinmaydi).
- **📱 Agentga hisobni boshqartirish (xuddi o'zingizdek):** agent (Igf) Telegram hisobini egasi o'zi qilgandek boshqara oladi — xabar kelganini tekshirish, kim yozganini ko'rish, javob yozish, qo'ng'iroq qilish. Hamma amal **agent akkaunti nomidan**, lokal sidecar orqali; xabarlar o'qilgan deb belgilanmaydi.
  - **Tugmalar (botda 📱 Hisob):** 📥 Yangi xabarlar (so'nggi 24 soat) · 💬 Suhbatlar (bosilgan chat o'qiladi) · ✍️ Xabar yozish (kimga → matn → ✅ tasdiq) · 👻 Kuzatuv. Qo'ng'iroq: pastdagi **📞 Qo'ng'iroq**.
  - **Oddiy til:** shunchaki «hisobni tekshir, xabar keldimi?», «menga kim yozdi?», «suhbatlarni ko'rsat» deb yozsangiz ham agent darhol bajaradi (jamoaga og'ir vazifa bo'lib tushmaydi).
  - **Aqlli (AI) rejim:** murakkabroq topshiriqni Kibriddin **`akkaunt`** agentiga topshiradi; u `bot/tools/tg.js` CLI orqali hisobni boshqaradi (`inbox|check|dialogs|read|send|call|hangup|status`).
  - **Dashboard:** panel chatiga ham shu so'rovlarni yozish mumkin; yoki `POST /api/account` (`{action: tekshir|suhbatlar|oqi, peer}`).
  - Maxfiylik: boshqalarning xabarlari faqat egasiga ko'rsatiladi, tashqariga yuborilmaydi; Telegram login kodlari (777000) niqoblanadi.
- **AGENT-AKKAUNTNI-ULASH.bat:** agent akkaunti sessiyasi chiqib ketsa, QR-kod (telefondan skanerlash) yoki telefon raqami + kod bilan qayta ulash. Sidecar endi ulanmagan sessiyada yashirin oynada qotib qolmaydi: egasiga bir marta ogohlantirish yuboradi.
- **BOTNI-FONDA-ISHGA-TUSHIR.bat:** bot va sidecar'ni oynasiz, fonda ishga tushiradi (log: `bot/logs/autostart.log`, endi UTF-8).
- **Miya zanjiri tartibi:** `LLM_CHAIN` da jonli tekshiruvda ishlagan provayderlar birinchi; kredit tugagan (HTTP 402) provayder 1 soat o'tkazib yuboriladi.
- **Avto-tozalash:** umumiy suhbat 12 ta ishdan oshsa keyingi vazifa yangi suhbatdan boshlanadi (xarajat kamayadi). Sozlash: `SESSION_AUTO_RESET=12` (0 = o'chiq).
- **Tuzatildi:** Windows'da bot `claude.cmd` ni ishga tushira olmay, har bir ish 0 soniyada yiqilardi: endi `claude.exe` avtomatik topiladi. Paneldagi qo'ng'iroq tugmasi mavjud bo'lmagan funksiyani chaqirardi: tuzatildi. Bir vaqtda ikki sidecar ishga tushmasligi uchun qulf qo'shildi.
- **Tuzatildi:** Git o'rnatilgach ZIP yaratish buzilardi (Git'ning `tar`i Windows'nikidan oldin kelardi): endi `System32\tar.exe` aniq ishlatiladi.

## Makhsudov Jamoasi (Agentlar & Mutaxassislar)

| Agent | Roli & Mansabi | Yo'nalishi & Mahoratlari | Qachon ishlaydi |
|---|---|---|---|
| 👑 **Rahbar (siz)** | Tizim egasi (unvon sozlanadi: Egasi, Admin, Direktor) | Strategik buyruqlar, tasdiqlash va yakuniy nazorat | Boshqaruv markazida |
| 🧠 **JARVIS** | Oliy Boshqaruvchi & Bosh AI | 10 bosqichli o'rganish, 4-qatlamli xotira, MCP, Clean Code | Har doim |
| 👔 **Sardor** | Bosh Operatsion Boshqaruvchi (PM) | Vazifalarni taqsimlash, zanjirni boshqarish, hisobot berish | Har doim |
| 💁‍♀️ **Zilola** | Tezkor Qabulxona (Reception) | Uzoq navbatsiz, bir zumda javob berish va topshiriqlarni yo'naltirish | Doim aloqada |
| 📝 **Peter** | Bosh Tizim Tahlilchisi & Prompter | G'oyani aniq texnik topshiriqqa (`SPEC.md`) aylantirish | Har bir vazifada |
| 🎨 **Mark** | Bosh Dizayner & Art-Direktor | Ranglar, shriftlar, CSS, UI/UX maket (`DESIGN.md`) | UI/UX bor dasturlarda |
| 💻 **Jackson** | Bosh Full-Stack Koder | Arxitektura, kodlash, refaktoring va dasturni yurgazish | Har bir vazifada |
| 🧪 **Tester** | Kiberxavfsizlik & QA Sinovchi | Avtomatlashgan testlar, regressiya, xatolar tahlili (`VERDICT`) | Jackson'dan keyin |
| 📊 **Abbos Marketing** | Taqdimot & Media Direktori | Pitch-deck, taqdimot (`taqdimot.pptx`), marketing strategiyasi | **Faqat taqdimot so'ralganda** |
| ⚡ **Gemini 3.8 Flash** | Kognitiv AI Maslahatchi | Tezkor tahlil, kod maslahati va arxitektura yechimlari | Boshqaruv panelida |

Agent ta'riflari: [.claude/agents/](.claude/agents/). Yaratilgan dasturlar: `projects/<nom>/`.

## Ko'p-AI Dvigatellari & Avtomatik Failover (GPT, Gemini, OpenRouter, DeepSeek, Groq)

Tizim faqat Claude bilan cheklanib qolmaydi! **Claude limitlari tugaganda** (429 yoki oylik limit) vazifa to'xtab qolmaydi, balki avtomatik quyidagi zaxira AI modellariga o'tadi:
1. **OpenRouter (Bepul / Free modellar):** `qwen/qwen3-coder:free`, `deepseek-r1:free`, `meta-llama/llama-3.3-70b-instruct:free` — mutlaqo bepul yoki o'ta tejamkor.
2. **OmniRoute (Lokal Gateway):** `localhost:20128` orqali GPT Plus va Google AI Pro obunalarini Claude Code protokoli bilan ishlatish.
3. **DeepSeek:** `api.deepseek.com/anthropic` orqali to'g'ridan-to'g'ri DeepSeek Coder V3 / R1.
4. **Groq:** Ultra-tezkor Llama 3.3 70B (soniyasiga 300+ token).
5. **Google Gemini:** Gemini 2.5 Pro / Flash kognitiv tahlili.
6. **OpenAI / Manus:** GPT-4o, o3-mini va Manus agent integratsiyasi.

Boshqaruv: Telegramda **⚙️ Sozlamalar → 🤖 AI dvigateli** (har bir dvigatel tugma) yoki Web Panelning yuqori qismidagi **🤖 AI Dvigatel** tugmasi orqali 1 marta bosish bilan almashtiriladi.

## Tezkor boshlash: manba koddan (dasturchilar uchun)

Oddiy foydalanuvchi uchun setup.exe yetarli (yuqorida). Manba koddan:

1. Repo'ni yuklab oling: `git clone <repo manzili>` yoki GitHub'dan ZIP. Tavsiya: OneDrive'dan tashqaridagi papka (masalan `C:\MakhsudovAgent`).
2. **`ORNATISH.bat`** ni ikki marta bosing. U hammasini tartib bilan qiladi:
   - Node.js 22+, Git, Python 3.12, ffmpeg va Claude Code CLI ni tekshiradi; yo'q bo'lsa ruxsat so'rab winget orqali o'rnatadi;
   - dastur paketlarini (`npm ci`) va ovoz/qo'ng'iroq Python muhitlarini o'rnatadi (versiyalar mahkamlangan);
   - Telegram bot tokeni va egasini sozlaydi, keyin ixtiyoriy: Gemini ovozi, qo'ng'iroq, zaxira AI kalitlari;
   - ish stolida «Makhsudov Agents» yorlig'ini yaratadi.
3. Yorliqni oching yoki `MAKHSDUVOV-AGENTS-APP.bat`. Telegramda botingizni oching va «Start» tugmasini bosing.

Batafsil: [docs/ORNATISH.md](docs/ORNATISH.md). Dastur ichida ham bor: **Sozlamalar → Sozlash qo'llanmasi**.

Faqat **sizning** Telegram akkauntingiz botga buyruq bera oladi; begonalarning xabari jimgina e'tiborsiz qoldiriladi.

## Telegram bot: tugmalar va Mini App

Buyruq yozish umuman shart emas: botni ochganingizda pastda doimiy tugmalar turadi, har bo'lim ichidagi amallar xabar ostidagi tugmalarda (to'liq xarita pastda: «Tugmalar xaritasi»).

| Tugma | Nima qiladi |
|---|---|
| 📊 Dashboard | Bir xabarda butun holat: joriy ish, agentlar, xarajat, tokenlar, natija foizi, so'nggi ishlar. «🔄 Yangilash» joyida yangilaydi. Mini App ulangan bo'lsa, to'liq ekranli dashboard Telegram ichida ochiladi |
| 📋 Holat · 🆕 Yangi suhbat · ⏹ To'xtatish | Tezkor boshqaruv |
| 📁 Loyihalar · 🧠 Xotira | Loyihani bosib davom ettirish; agent xotirasi (qo'shish, qidirish, o'chirish) |
| 📱 Hisob | Agent Telegram hisobi: yangi xabarlar, suhbatlar, xabar yozish, kuzatuv |
| 📞 Qo'ng'iroq | Avval tasdiq so'raydi, keyin agent sizga Telegramda qo'ng'iroq qiladi |
| ⚙️ Sozlamalar · ❓ Yordam | Ruxsat rejimi, yo'nalish, AI dvigateli, ovozli javob, kuzatuv, xarajat, tizim tekshiruvi, asboblar; qisqa yo'riqnoma |

«/» menyusi bo'sh: buyruqlar ro'yxati ko'rinmaydi, hamma amal tugmalarda.

**Telegram Mini App** (dashboard Telegram ichida, to'liq ekranda): kompyuterda `TUNNEL=cloudflared`, serverda `MINIAPP_URL=https://...`. Faqat egasi kira oladi: Telegram imzosi (initData HMAC) tekshiriladi. Batafsil: [docs/MINI-APP.md](docs/MINI-APP.md).

## Vazifa berish: Telegram, dastur yoki Claude Code

Vazifa qayerdan berilsa ham bitta jamoaga tushadi va natija Telegramga keladi:

1. **Telegram bot**: matn, ovozli xabar yoki pastdagi tugmalar.
2. **Dastur (dashboard)**: vazifa maydoni.
3. **Claude Code**: shu papkada `claude` ni oching. `.mcp.json` dagi `makhsudov-agent` serveri ulanadi. «Jamoaga topshir: ...» deb yozsangiz, Claude Code `jamoaga_vazifa` asbobi bilan vazifani agentlarga beradi; holatini `jamoa_holati` ko'rsatadi. Bot ishlab turgan bo'lishi kerak.

## Agentlarga ism qo'yish va kompyuter boshqaruvi

- **Ismlar.** O'rnatishda (`ORNATISH.bat` → sozlash) har bir agent nima qilishi tushuntiriladi va uning ismi so'raladi. Keyin ham o'zgartirish mumkin: Telegramda **⚙️ Sozlamalar → 👥 Jamoa ismlari** yoki dasturda **Sozlamalar → AI jamoa**. Siz **Rahbar** (yoki o'zingiz tanlagan unvon: Egasi, Admin, Direktor) bo'lib o'z ismingiz bilan ko'rinasiz. Mahsulot asoschisi: Makhsudov.
- **Kompyuter boshqaruvi.** Telegramda **⚙️ Sozlamalar → 🖱 Kompyuter boshqaruvi → ▶️ Yoqish**. Shundan keyin to'liq ruxsat rejimidagi jamoa ishlari ekranni ko'radi (skrinshot), sichqoncha va klaviatura bilan dasturlarni boshqaradi: oynani ochish, bosish, yozish (o'zbek va rus harflari ham), tugma birikmalari. Cheklovlar: parol va to'lov oynalariga yozmaydi, `Ctrl+Alt+Del` va `Win+L` taqiqlangan. Sichqonchani ekranning chap yuqori burchagiga olib borsangiz, agent darhol to'xtaydi. Har bir amal `bot/data/computer-audit.jsonl` ga yoziladi. Ishlash uchun `bot/tools/.venv` (pyautogui) kerak, uni `ORNATISH.bat` o'rnatadi.

## Sotish: mijozlar va foydalanish statistikasi

Har bir mijoz o'z nusxasini o'z kompyuterida (yoki o'z serverida) ishlatadi: uning kalitlari, xabarlari va fayllari o'zida qoladi. Siz (sotuvchi) **admin serverda** har bir mijoz qancha token, xarajat, ish va xabar ishlatayotganini ko'rasiz. Har bir o'rnatma bulut admin paneliga **sonlar va vazifa holatlarini** yuboradi; ism va vazifa nomlari foydalanuvchi o'rnatishda tanlasa yuboriladi, `TELEMETRY=0` butunlay o'chiradi. Litsenziya kaliti ixtiyoriy (mijoz nomi bilan ko'rinishi uchun). Admin dashboardda **Hozir va so'nggi vazifalar** lentasi bor: qaysi o'rnatmada qaysi vazifa ketyapti, qaysi agent ishlayapti, natijasi. Batafsil: [docs/SERVER.md](docs/SERVER.md), reja: [docs/UPGRADE-PROMPT.md](docs/UPGRADE-PROMPT.md).

## Serverda 24/7 va boshqa odamga berish

- **Admin panel (bulut, tekin, 24/7):** `https://ai-agent.makhsudov-ai-agent-cloud.workers.dev/admin` (Cloudflare Workers + D1, kod: `server/cloud/`). Har kimning agent dasturi o'z kompyuterida ishlaydi va hisobotni o'zi yuboradi: ro'yxatdan o'tish yoki sozlash shart emas. Nima yuborilishini foydalanuvchi o'rnatishda tanlaydi, `TELEMETRY=0` butunlay o'chiradi. Batafsil: [docs/SERVER.md](docs/SERVER.md).
- **Botni serverda 24/7 (ixtiyoriy):** Oracle Cloud Always Free, Ubuntu. Bitta buyruq: `sudo bash deploy/server-setup.sh`.
- **Boshqa odamga berish:** `node deploy/make-package.js` sirlarsiz zip yaratadi (token, kalit, sessiya, suhbat va loyihalar kirmaydi). Oluvchi o'rnatishda **platforma nomini** o'zi tanlaydi (standart: Makhsudov AI Agent); asoschi qatori qoladi. Batafsil: [docs/BOSHQA-ODAMGA-BERISH.md](docs/BOSHQA-ODAMGA-BERISH.md).

## Vazifa berish usullari

| Usul | Qanday ishlaydi |
|---|---|
| 📝 **Matn** | Oddiy gap chatbotga; jamoaga — oxirida «bu senga vazifa».  2 soniya ichida ketma-ket kelgan bo'laklar (forward qilingan yoki uzun matn) **bitta vazifaga** birlashadi |
| 🎙 **Ovoz** | Voice/audio/video-xabar matnga aylantiriladi va matn kabi yo'naltiriladi: oddiy gap → chatbot, «... bu senga vazifa» → jamoa (tasdiqsiz). 👥 Jamoa doimiy rejimida avvalgidek `✅ Bajar / ✏️ Tahrirla / ❌ Bekor` so'raladi |
| 🖼 **Rasm** | Sarlavhasi vazifa bo'ladi. Rasm `projects/_inbox/` ga saqlanadi va agentlarga beriladi. Sarlavhasiz yuborsangiz, keyingi matn/ovozga biriktiriladi |
| 📎 **Fayl** | txt, md, pdf, csv, json, zip, docx/xlsx/pptx, kod fayllari va rasmlar (≤ 20 MB). `.exe .bat .cmd .ps1 .msi .scr` kabi bajariladigan fayllar **rad etiladi** |

Ish davomida **bitta xabar** tahrirlanib boradi (spam yo'q):

```
🧠 Kibriddin — rejalashtirmoqda
📝 Peter — SPEC yozish ✅ 20 s
💻 Jackson — hello.js yozish ⏳ 8 s
⏱ 00:34 · 🛡 xavfsiz
```

Tugagach: hisobot + tugmalar **📂 Fayllar · 🔁 Davom ettir · 🛠 Tuzat · 🆕 Yangi**. Ishlayotganda: **⏹ To'xtat · 📊 Holat**.

## Tugmalar xaritasi (buyruqsiz boshqaruv)

Botda hech qanday `/buyruq` yozish shart emas va «/» menyusi bo'sh. Pastdagi doimiy tugmalar bo'limni ochadi, bo'lim ichidagi har bir amal xabar ostidagi tugmalarda. Matn kerak bo'lgan amalda (masalan «➕ Fakt qo'shish») bot so'raydi, siz yozasiz yoki ovozli aytasiz; «↩️ Bekor» kutishni bekor qiladi.

| Pastdagi tugma | Ichidagi tugmalar |
|---|---|
| 📊 Dashboard | 🔄 Yangilash · 🖥 To'liq dashboard (Mini App) |
| 📋 Holat | 🔄 Yangilash · 🕒 Navbat · ⏹ To'xtatish · 🧹 Navbatni tozalash |
| 🆕 Yangi suhbat · ⏹ To'xtatish | Bir bosishda bajariladi |
| 📁 Loyihalar | ▶️ har bir loyiha (davom ettirish) · 🕘 Oxirgi natija · 🎤 Taqdimot |
| 🧠 Xotira | ➕ Fakt qo'shish · 📌 Qoida qo'shish · 🔎 Qidirish · 🗑 O'chirish (yozuvlar tugma bo'lib chiqadi) · 🖥 Mini App'da tahrirlash |
| 📱 Hisob | 📥 Yangi xabarlar · 💬 Suhbatlar (bosilsa o'qiladi, ✍️ Javob yozish) · ✍️ Xabar yozish · 👻 Kuzatuv |
| 📞 Qo'ng'iroq | Avval tasdiq so'raydi; qo'ng'iroq paytida 📵 Uzish |
| ⚙️ Sozlamalar | 🔐 Ruxsat rejimi · 🧭 Yo'nalish · 🤖 AI dvigateli (Avto, Claude, OpenBot (🤝 agent va sinov), Antigravity, Zaxira, OpenRouter, DeepSeek, Groq, Gemini, OpenAI) · 🔊 Ovozli javob (Har doim / Ovozli savolga / O'chiq, 🎧 Ovoz tanlash) · 👥 Jamoa ismlari · 🖱 Kompyuter boshqaruvi · 👻 Kuzatuv · 💰 Xarajat (📅 Bugungi hisobot) · 🩺 Tizimni tekshirish (📜 Log, 🔌 MCP, 🖥 Panel) · 🧰 Asboblar |
| ❓ Yordam | Qisqa yo'riqnoma, 🧰 Asboblar, 🩺 Tekshirish |

**🧰 Asboblar:** 🕒 Navbat · 📅 Kunlik hisobot · 📝 Vazifa berish · 👥 Agentlar · 📜 Log · 🔌 MCP server · 🖥 Panel havolasi · 🧠 JARVIS · 🎧 Ovoz namunalari · 💁‍♀️ Reception.

Ish tugagach hisobot ostida: **📂 Fayllar · 🔁 Davom ettir · 🛠 Tuzat · 🆕 Yangi** (xavfsiz rejimda amal rad etilgan bo'lsa, **⚡ To'liq rejim...** ham). Bot o'chib qolib uzilgan ish uchun **▶️ Davom ettirish** yoki **🔁 Qayta topshirish** chiqadi.

Eski `/buyruqlar` (masalan `/holat`, `/model claude`) avtomatlashtirish va testlar uchun yashirin ishlayveradi, lekin menyuda ko'rinmaydi va bot ularni hech qayerda tavsiya qilmaydi.

## Ovozli xabarlar

Ovoz npm paketsiz, to'g'ridan-to'g'ri HTTP orqali matnga aylantiriladi (`bot/lib/stt.js`).

1. [aistudio.google.com/apikey](https://aistudio.google.com/apikey) da bepul Gemini kaliti oling, `SOZLASH-OVOZ.bat` ga kiriting (yoki `bot/.env` ga `GEMINI_API_KEY=...` yozing). Ovozni tushunish ham, gapirish (**Aoede** ovozi) ham Gemini orqali.
2. Botni qayta ishga tushiring va ovozli xabar yuboring.

Groq ovoz uchun ishlatilmaydi: u faqat matnli vazifalarda (miya zanjirida) zaxira.

| Sozlama | Ma'nosi |
|---|---|
| `STT_PROVIDER` | `gemini` (standart) · `openai` (`OPENAI_API_KEY`) · `groq` (qo'lda yozsangiz) · `local` (`WHISPER_BIN`, `WHISPER_MODEL`, ffmpeg kerak) |
| `STT_LANGUAGE` | Standart `uz`. Provayder tilni qabul qilmasa, avtomatik aniqlashga o'tadi |
| `VOICE_CONFIRM` | `ask` (standart): har safar tasdiq so'raydi · `auto`: ishonch ≥ `VOICE_AUTO_CONFIDENCE` (0.85) va matn ≤ 300 belgi bo'lsa darhol bajaradi |

Cheklov: ≤ 20 MB va ≤ 10 daqiqa. Kalit yo'q yoki xizmat ishlamasa, bot yiqilmaydi: "Ovozni matnga aylantira olmadim, matn yozing" deydi.
Ovozdagi matn ham taqdimot kalit so'zlari va boshqa qoidalar bo'yicha oddiy matn kabi ishlanadi.

## Ovozli javob va suhbat (yangi)

- **Ovozli javob (TTS):** bepul `edge-tts` (`uz-UZ-MadinaNeural` ayol, `uz-UZ-SardorNeural` erkak) o'zbekcha nutq yaratadi, bot OGG ovozli xabar yuboradi. Standart: ovozli vazifaga ovozli javob. `/ovoz yoq | ochir | auto`. Kodi `bot/lib/tts.js`, Python paketi `bot/tts/.venv` ichida (loyihaga xos, tizimga tegmaydi). Norasmiy Microsoft kanali: ishlamay qolsa bot jimgina matnga qaytadi.
- **Suhbat agenti** (`.claude/agents/suhbat.md`): yengil, faqat o'qiydi (Read/Glob/Grep). Savolni shunchaki yozing yoki ovozli xabardagi **💬 Savol** tugmasini bosing. Uzoq ish ketayotganda ham darhol javob beradi. Katta ish so'ralsa `TASK:` beradi va bot uni jamoaga (Kibriddinga) topshiradi.
- **STT zanjiri:** `STT_PROVIDER=gemini` (standart; xohlasangiz `gemini,elevenlabs` kabi vergul bilan: birinchisi ishlamasa keyingisi). Eng yaxshisini **o'z audiongizda** tanlash: `node bot/test/stt-bench.js <papka>` (audio + mos `.txt`, WER jadvali).
- **Google AI Pro obunasi** Gemini **API** kvotasini bermaydi; bepul API kaliti alohida: aistudio.google.com/apikey.
- **Kechikish nazorati:** «🆕 Yangi suhbat» taklifi 6+ ish bo'lgan suhbatda chiqadi.

## Obsidian xotirasi

Agentlarning "miyasi" sizning Obsidian vault'ingiz. **`SOZLASH-QONGIROQ.bat`** vault'ni topib ulaydi (`OBSIDIAN_VAULT`).

- **O'qiydi:** vault'dagi hamma yozuvlarni (bot qidirib, mos parchalarni vazifaga «XOTIRA» bloki sifatida beradi; agentlar `Read/Glob/Grep` bilan ham o'qiy oladi). `.obsidian/` (plagin sozlamalari) agentlarga yopiq.
- **Yozadi:** FAQAT bot, FAQAT `<vault>/Kibriddin/` papkasiga: `Ishlar/` (har ish: frontmatter + natija + jamoa + fayllar), `Kunlik/` (kun jamlamasi, wikilinklar), `Xotira/Xotira.md` (doimiy faktlar), `Qongiroqlar/`. Agentlar vault'ga **yoza olmaydi** (haqiqiy `claude` bilan tekshirilgan). Sizning boshqa yozuvlaringiz o'zgarmaydi; sirlar maskalanadi.
- **Telegram:** **🧠 Xotira** tugmasi: ➕ Fakt qo'shish, 📌 Qoida qo'shish, 🔎 Qidirish, 🗑 O'chirish. Agent hisobotda `MEMORY: <fakt>` yozsa, u ham saqlanadi.
- Dataview/Tasks plaginlari bilan mos (frontmatter: sana, holat, xarajat, agentlar...).
- To'liq rejimda (`bypassPermissions`) agentlarning o'zi cheklanmagan: vault'ni himoya qilish uchun taqiq qoidalari u yerda ham qo'yiladi, lekin sandbox emas.

## Pixel ofis

Panelning **Ofis** bo'limida agentlar piksel qahramon bo'lib ko'rinadi (aktivlar: [Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents), MIT, `bot/lib/pixel/NOTICE.md`). Ishlayotgan agent o'z stoliga o'tirib yozadi yoki o'qiydi (kompyuteri yonadi), Kibriddin topshiriq berish uchun agent yoniga boradi, tugatganlar «✓ tayyor» deydi, Abbos dam olganda «z z z», xatoda «❗». Bo'sh agentlar ofisda yuradi.

## Qo'ng'iroq (eksperimental)

**📞 Qo'ng'iroq** tugmasi: agent sizga Telegramda **haqiqiy qo'ng'iroq** qiladi, siz gapirasiz, u o'zbekcha javob beradi (STT → Gemini → o'zbekcha TTS; siz gapirsangiz bot to'xtaydi, «xayr» desangiz tugaydi). Telegram Bot API qo'ng'iroq qila olmagani uchun alohida akkaunt (userbot) va Python sidecar kerak.

**Jonli suhbat (Gemini Live):** qo'ng'iroq endi xuddi Gemini Live rejimidek ishlaydi: ovoz to'xtovsiz oqadi, Gemini (`gemini-3.8-live`, o'zbekchani tushunadi va gapiradi) gapingizni o'zi eshitadi, javob ~1,5-3 soniyada boshlanadi va gapini bo'lsangiz darhol to'xtaydi. Ovoz: tanlangan Gemini ovozi (standart **Aoede**). Gemini kvotasi yoki ulanish muammosi bo'lsa suhbat avtomatik oddiy rejimga (STT → miya → TTS) o'tadi. Sozlamalar: `CALL_LIVE=0` (o'chirish), `CALL_LIVE_MODEL`, `CALL_LIVE_VOICE`, `CALL_LIVE_SILENCE_MS` (gap tugagan deb hisoblash uchun jimlik, standart 800).

**Agent o'zi telefon qiladi:** ish davomida statistika, ma'lumot yoki vazifani aniqlashtirish kerak bo'lsa, Kibriddin hisobotga `CALL: <savol>` yozadi: bot sizga qo'ng'iroq qiladi, savolni ovozda aytadi, javobingizni tinglaydi va uni ishni davom ettirish uchun jamoaga qaytaradi (javob bermasangiz savol matn bo'lib keladi). Siz ham sidecar akkauntiga qo'ng'iroq qilsangiz, u avtomatik javob beradi.

**Tezlik va uzluksizlik (1-bosqich):**
- **Oqimli javob:** oddiy rejimda javob gap-gap qaytadi (`POST /turn/stream`): birinchi (qisqa) gap ovozlanib bo'lishi bilan aytila boshlaydi, qolganlari shu paytda ovozlanadi. Eski `/turn` saqlangan, sidecar eski botga o'zi qaytadi.
- **Ovoz balandligi:** `loudnorm` (har gapga +0,3 s) o'rniga xotirada tekislash (`bot/lib/pcm.js`, nishon `CALL_TTS_LEVEL_DB=-17`, cho'qqi -1 dBFS dan oshmaydi). Haqiqiy Madina ovozida o'lchangan: ffmpeg ~0,45 s → ~0,15 s.
- **Miya:** bitta provayderga `CALL_LLM_TIMEOUT_MS`, sekin bo'lsa `CALL_LLM_HEDGE_MS` dan keyin keyingisi PARALLEL ishga tushadi (birinchi javob yutadi, qolgani bekor qilinadi), umumiy chegara `CALL_LLM_DEADLINE_MS`.
- **STT:** har provayderga `CALL_STT_TIMEOUT_MS`; ketma-ket nosoz provayder (breaker) vaqtincha o'tkazib yuboriladi (kvota 10 daq, kalit/model xatosi 30 daq, tarmoq 30 s dan 5 daq gacha). Jimlik/shovqin nosozlik hisoblanmaydi. Holat `/tekshir` da. Zanjir: `STT_PROVIDER=gemini,elevenlabs`.
- **Live uzluksizligi:** `sessionResumption` + `contextWindowCompression`. `goAway` yoki uzilishda yangi soket dastak bilan ochiladi va suhbat to'xtamaydi (sidecar sezmaydi). Server bu maydonlarni rad etsa, ularsiz qayta uriniladi.
- **TTFA metrikasi:** egasi gapini tugatgandan birinchi javob ovozigacha o'tgan vaqt sidecar'da o'lchanadi (`[tezlik] TTFA ...`), `bot/data/call-metrics.jsonl` ga yoziladi; p50/p95 `/tekshir` da ko'rinadi. Birinchi qo'ng'iroqdan keyin to'ladi.
- Sinovlar: `node bot/test/run-test.js` (STT breaker, miya hedging, Live resumption soxta WebSocket bilan, PCM, metrika, `test_frames.py`).

**Sozlash:** `SOZLASH-QONGIROQ.bat` ni oching. U sizdan so'raydi: Gemini kaliti, Telegram `api_id`/`api_hash`, qo'ng'iroq akkauntining telefoni va kodi, Obsidian vault. Hammasini `bot/.env` ga o'zi saqlaydi, Python paketlarini o'rnatadi, botni **qayta ishga tushiradi** va sidecar'ni yoqadi. Keyin: `QONGIROQ-ISHGA-TUSHIR.bat` (yoki avto-ishga tushirishda o'zi). Batafsil: [bot/call/README.md](bot/call/README.md).

**Holat:** Node ko'prigi, wizard, VAD avtomatik sinovdan o'tgan; sidecar o'rnatilgan py-tgcalls 3.0 manba kodiga moslab yozilgan va `--selftest` bilan API mosligi tasdiqlangan. **Haqiqiy Telegram qo'ng'irog'i va o'zbekcha ovoz sifati sinalmagan** (sizning akkauntlaringizsiz sinab bo'lmaydi).

## Telegram Akkaunt chat (desktop)

Desktop ilovasida **📱 Telegram Akkaunt** bo'limi agent hisobingiz bilan to'liq chat beradi: suhbatlar ro'yxati, xabarlar tarixi, yangi `@username` yoki Telegram ID bilan chat ochish va agent hisobingiz nomidan xabar yuborish. Yuborishdan oldin ilova ichidagi ✅ tasdig'i talab qilinadi; boshqa manbalardan bevosita yuborish taqiqlanadi. **🤖 Agent bilan chat** rejimi esa shu bo'lim ichida AI agent bilan muloqot qilish imkonini beradi.

## Ko'p-AI zaxira: Claude limiti tugasa avtomatik boshqa AI

`SOZLASH-AI.bat` ni oching. Dastur **OmniRoute** (bitta joydan GPT, Gemini va 150+ tekin modelga ulanish, `http://localhost:20128`) kalitini so'raydi, modellar ro'yxatini ko'rsatib **zaxira model/combo** ni tanlatadi (nomni taxmin qilmaymiz: GPT yoki boshqa model nomi ro'yxatdan tanlanadi) va botni qayta ishga tushiradi.

- OmniRoute dashboardida (brauzer) **GPT Plus** va **Google AI Pro** hisobingizni OAuth bilan ulang (Providers), tekin providerlarni yoqing, so'ng **API Keys** dan kalit oling. Bu qadamni faqat siz bajarasiz.
- Ish paytida Claude limiti tugasa (`hit your limit`, 429, overloaded...), bot ishni **avtomatik** shu `claude` jarayoni bilan zaxira modelda qayta ishga tushiradi (`ANTHROPIC_BASE_URL/AUTH_TOKEN/MODEL`), sizga xabar beradi va `GATEWAY_RETRY_MIN` (30 daqiqa) dan keyin Claude'ni yana sinaydi. Qaysi modelga o'tishni OmniRoute combo'si hal qiladi (masalan GPT → Gemini Pro → tekin).
- **⚙️ Sozlamalar → 🤖 AI dvigateli**: 🤖 Avto (standart) · 🧠 Claude (zaxirasiz) · 🔀 Zaxira (doim zaxira) va boshqalar. Panelda «AI rejimi» ko'rinadi.
- **Yengil miya** (suhbat, qo'ng'iroq): ketma-ket sinaladigan zanjir: Gemini → OmniRoute → OpenRouter → Groq → Cerebras → SambaNova → Mistral → GitHub Models → NVIDIA NIM → Hugging Face → Z.ai (GLM) → Cohere → DeepSeek → Kimi → (`LLM_EXTRA`) → lokal Ollama → kalitsiz Pollinations va LLM7 → suhbat agenti. Kaliti borlari ishlaydi; model nomlari ro'yxatdan avtomatik tanlanadi (o'chirilgan nomga bog'lanmaydi). Bepul Gemini kvotasi tugasa ham jim qolmaydi.
- **Tekin kalitlar:** `SOZLASH-AI.bat` har provayder uchun kalit olish manzilini ko'rsatadi (Groq, Cerebras, SambaNova, Mistral, GitHub Models, NVIDIA, Hugging Face, Z.ai, Cohere, OpenRouter bepul; DeepSeek, Kimi arzon). Kalitsiz Pollinations/LLM7 avtomatik ulanadi (`FREE_KEYLESS=0` bilan o'chiriladi); Ollama bo'lsa (`OLLAMA=1`) internetsiz ishlaydi.
- **Agentlar (Claude Code) zaxirasi** ketma-ket backendlar bilan: OmniRoute → OpenRouter → Z.ai (GLM) → DeepSeek → Kimi (kaliti borlari). Biri limit/ulanish xatosi bersa, ish keyingisida qayta ishga tushadi. Eslatma: bepul modellar Claude Code vositalarini Claude kabi ishlata olmasligi mumkin.
- Qo'shimcha provayder: `.env` da `LLM_EXTRA` (har qanday OpenAI-mos xizmat).
- Eslatma: Claude bo'lmagan modellar Claude Code vositalarini ba'zan yomon ishlatadi: zaxira ish hisobotiga shu haqida belgi qo'yiladi.

## Narx nazorati

Uzun suhbat kontekstini Claude keshdan (5 daqiqa) keyin har ishda qayta yozadi: bitta ish $4-6 gacha chiqib ketgan edi. Endi: (1) suhbat jami `SESSION_RESET_USD` ($6) dan oshsa va kesh sovigan bo'lsa **yangi suhbat** boshlanadi (natijalar loyiha fayllarida va Obsidian'da qoladi); (2) oddiy savollar jamoaga emas, arzon suhbat agentiga ketadi (`SMART_ROUTING`; «📝 Vazifa berish» tugmasi majburlaydi); (3) `MAX_BUDGET_USD`/`DAILY_BUDGET_USD` limitlari.

## Ruxsat rejimlari (muhim)

| Rejim | Nima qiladi |
|---|---|
| 🛡 **xavfsiz** (standart) | `acceptEdits` + faqat ro'yxatdagi buyruqlar (`node`, `npm`, `python`, `pip`, `git status/add/commit`, `ls`...). `rm -rf`, `curl`, `bash -c`, `git push`, `npm publish` kabilar va **botning o'z fayllariga (`bot/`, `.claude/`, `.env`) yozish/o'qish rad etiladi**. Tasdiqlovchi yo'q, shuning uchun ro'yxatdan tashqari narsa avtomatik rad etiladi |
| ⚡ **to'liq** | `bypassPermissions`: hamma narsaga avto-ruxsat. Faqat **🔐 Ruxsat rejimi → ⚡ To'liq...** va tasdiq tugmasi bilan yoqiladi va **har safar `FULL_MODE_MINUTES` (60) daqiqadan keyin o'zi xavfsizga qaytadi** |

> **Eski versiyadan farq:** avval agentlar doim "hamma narsaga avto-ruxsat" bilan ishlardi. Endi standart rejim **xavfsiz**. Eski xatti-harakat kerak bo'lsa, **🔐 Ruxsat rejimi → ⚡ To'liq** yoki `.env` da `DEFAULT_MODE=toliq` yozing.

### Xavfsiz rejimning haqiqiy chegarasi (halol)

Real `claude` bilan sinab ko'rilgan: `rm -rf`, `curl`, `bash -c`, `cat bot/...`, `bot/` ga yozish, loyiha tashqarisiga yozish rad etildi; `node`, `npm`, `python` ishladi. Lekin bu **sandbox emas**:

- `node` va `python` ruxsat etilgan, ular ichidan **istalgan ish** (tarmoq, fayl, jarayon) qilish mumkin. Qoidalar tasodifiy zarar va oddiy suiiste'molni kamaytiradi, qasddan aylanib o'tishdan himoya qilmaydi.
- `bot/.env` (token) agent uchun `Read`/`cat` orqali yopiq, lekin `node -e "..."` bilan o'qilishi mumkin. Haqiqiy izolyatsiya uchun alohida Windows foydalanuvchisi, virtual mashina yoki konteyner kerak.
- `npm install` / `pip install` internetdan paket yuklaydi (ta'minot zanjiri xavfi).
- Headless rejimda **PowerShell vositasi o'chirilgan**; faqat Bash (Git Bash) ishlatiladi. `cd papka && yozuvchi_buyruq` birlashmasi rad etilishi mumkin (agentlarga shu haqda aytilgan).
- Telegram akkauntingiz buzilsa, bot orqali kompyuteringizga buyruq berish mumkin bo'ladi: Telegramga ikki bosqichli parol qo'ying.

## Vizual panel

Telegramda **⚙️ Sozlamalar → 🧰 Asboblar → 🖥 Panel havolasi** ni bosing, bot havola yuboradi (`http://127.0.0.1:8787/?t=...`). Panel **faqat shu kompyuterda** ochiladi.

- **Bo'limlar:** Umumiy · Ishlar · Agentlar (samaradorlik) · Xarajat (kunlik va davomiylik grafiklari) · Loyihalar · Xavfsizlik (rejim, audit jurnali) · Log; tarix va audit **CSV** sifatida yuklab olinadi
- **Jamoa ofisi**: har agent kartasi (holat, joriy topshiriq, vaqt, animatsiya), Kibriddin → agent oqimi chiziqlar bilan
- **Joriy ish**: vaqt chizig'i (timeline), vaqt chegarasigacha qolgan vaqt, `To'xtatish` / `Navbatni tozalash` / `Yangi sessiya`
- **Navbat va tarix** (oxirgi 50 ish), **xarajat** (bugun / 7 kun / jami, limit progressi)
- **Loyihalar**: fayl daraxti, `Ochish` (statik preview), `ZIP`
- **Jonli log** (agent bo'yicha filtr, sirlar maskalangan), qorong'i/yorug' rejim, telefonda ham ishlaydi

Xavfsizlik: faqat `127.0.0.1`, Host tekshiruvi, tokenli kirish → HttpOnly/SameSite=Strict cookie (token manzildan olib tashlanadi), POST uchun Origin + `x-panel` (CSRF), loyiha previewlari alohida kalit va `CSP: sandbox` bilan (panelga yetolmaydi). Panel orqali **rejimni o'zgartirib ham, vazifa berib ham bo'lmaydi**. `PANEL_PORT` (8787), `PANEL_ENABLED=0` bilan o'chiriladi.

Pixel Agents (pikselli ofis) ham ishlaydi: Antigravity IDE da shu papkani oching va **Pixel Agents** panelini yoqing, bot sessiyalari avtomatik ko'rinadi.

## Xarajat nazorati

`.env` da: `MAX_BUDGET_USD` (bitta ish uchun, `--max-budget-usd` ga uzatiladi), `DAILY_BUDGET_USD` (kunlik: oshsa yangi ish rad etiladi). **💰 Xarajat** tugmasi va panel hisobot beradi. Claude narx ma'lumotini qaytarmasa (maxsus provayder), hisob 0 bo'lib qoladi.

## Sozlamalar (`bot/.env`)

| Kalit | Standart | Izoh |
|---|---|---|
| `TELEGRAM_BOT_TOKEN`, `OWNER_ID` | | SOZLASH.bat yozadi |
| `DEFAULT_MODE` | `xavfsiz` | `xavfsiz` yoki `toliq` |
| `PERMISSION_MODE` | `bypassPermissions` | "to'liq" rejimda ishlatiladi |
| `FULL_MODE_MINUTES` | `60` | To'liq rejim muddati |
| `JOB_TIMEOUT_MIN` | `90` | Bitta ish chegarasi |
| `MAX_QUEUE` | `5` | Navbat uzunligi |
| `STT_PROVIDER`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `STT_LANGUAGE`, `STT_MODEL`, `VOICE_CONFIRM` | `groq`, `uz`, `ask` | Ovoz |
| `MAX_BUDGET_USD`, `DAILY_BUDGET_USD` | bo'sh | Xarajat limitlari |
| `PANEL_ENABLED`, `PANEL_PORT`, `PANEL_TOKEN` | `1`, `8787`, avto | Panel (token birinchi ishga tushishda yaratiladi) |
| `CLAUDE_MODEL` | bo'sh | Aniq model (bo'sh bo'lsa Claude Code sozlamasi) |

## Fayl tuzilmasi

```
bot/bot.js            kirish nuqtasi: xabarlar, buyruqlar, tugmalar, ovoz, fayllar
bot/lib/config.js     sozlamalar (.env)           bot/lib/telegram.js  Telegram mijozi (429/tarmoq retry)
bot/lib/jobs.js       navbat + claude jarayoni    bot/lib/modes.js     xavfsiz/to'liq rejim qoidalari
bot/lib/stt.js        ovoz -> matn                bot/lib/status.js    jonli holat xabari
bot/lib/panel.js      web-panel serveri           bot/lib/panel.html   panel sahifasi (bitta fayl)
bot/lib/security.js   maskalash, yo'l/fayl nomi   bot/lib/budget.js    xarajat hisobi
bot/lib/logger.js     kunlik log (7 kun)          bot/lib/store.js     atomik JSON
bot/test/             sinovlar                    bot/_backup/         avvalgi versiya nusxasi
```

Log: `bot/logs/bot-YYYY-MM-DD.log` (7 kun, sirlar maskalangan). Ma'lumotlar: `bot/data/` (tarix, xarajat, qulf).

## Jonli Faoliyat Dashboard va Telegram Reliability

Desktop ilovasida **📡 Jonli Faoliyat** bo'limi classmorphism/glassmorphism kartalarda agentning Telegram, qo'ng'iroq va tizim amallarini real-vaqtda ko'rsatadi. U `/api/activity` orqali normalized eventlarni polling qiladi; renderer bevosita network so'rov qilmaydi va panel tokeni ochilmaydi.

- Kiruvchi xabar, chat ochilishi, AI javobi, ✅ tasdiq, yuborilgan xabar, qo'ng'iroq va sidecar holati yagona timeline'da.
- Dedup, rate-limit va uzilishda qolmagan outbox `bot/data/` ichida persistent saqlanadi; restartdan keyin takror javob bermaydi.
- Sidecar uzilganda outbox va chegaralangan backfill orqali tiklanish, FloodWait/privacy xatolarida xavfsiz backoff.
- AI chat konteksti default o'chiq; maxfiy fayllar, tokenlar va session ma'lumotlari activity logga kirmaydi.

```bash
node bot/test/activity-test.js   # activity API, persistent dedup/outbox va proxy testlari
```

## Sinov

```bash
node bot/test/run-test.js        # botning asosiy testlari
node bot/test/departments-test.js # AI bo'limlar registry, marshrut va prompt testi
node app/chat-departments.test.js # Chat'da AI bo'lim targetlarini saqlash testi
node bot/test/intent-test.js     # yo'naltirgich: 36 ta ibora
TEST_ONLY=rejimlar node bot/test/run-test.js   # faqat 3 rejim + MCP
node bot/test/openbot-test.js    # OpenBot: ulanish, agent tanlash, dvigatel tartibi (soxta OpenBot bilan)
node bot/test/mcp-test.js        # MCP server: sozlamalarni topish, 13 asbob, JSON-RPC
```

Soxta Telegram, soxta STT va soxta `claude` bilan ishlaydi: token/kalit kerak emas, haqiqiy `.env`, `projects/` va loglarga tegmaydi (vaqtinchalik papkalar).

## Muammolar

- **Bot javob bermayapti**: oynada xato bormi? `/log` yoki `bot/logs/` ni ko'ring. `409` xatosi bo'lsa, ikkinchi bot nusxasi ishlayapti (bitta nusxa yetarli; ikkinchisi "allaqachon ishlayapti" deb o'zi to'xtaydi).
- **Ovoz ishlamayapti**: **📋 Holat** da "Ovoz: o'chiq (...)" sababini ko'rsatadi (kalit yo'q, noto'g'ri provayder).
- **Panel ochilmayapti**: **🖥 Panel havolasi** tugmasidan yangi havola oling; port band bo'lsa bot keyingisini (8788...) oladi.
- **Qo'ng'iroq «maxfiylik» xatosi** (`UserPrivacyRestricted`): Telegram → Settings → Privacy and Security → Calls → «Always allow» ga qo'ng'iroq akkauntini qo'shing (yoki kontaktga saqlang).
- **Qo'ng'iroq `DH_G_A_HASH_INVALID`**: sabab py-tgcalls oldingi muvaffaqiyatsiz urinishdan eski kalit holatini qoldirishi edi; sidecar endi har urinishdan oldin/keyin tozalaydi. Tashxis: `bot\call\.venv\Scripts\python bot\call\diag_call.py` (sidecar to'xtatilganda).
- **Gemini 429 / «model topilmadi»**: bepul kvota tugagan. Bot avtomatik zaxiraga (OmniRoute/OpenRouter/Groq) o'tadi; **🩺 Tizimni tekshirish** holatni ko'rsatadi.
- **Hook xatosi** (`Git Bash wasn't found`): bot Git'ni o'zi topib agentlarga beradi. Git odatiy bo'lmagan papkada bo'lsa, Windows muhit o'zgaruvchisi yoki bot/.env: `CLAUDE_CODE_GIT_BASH_PATH=C:\Program Files\Git\bin\bash.exe` (o'zingizdagi yo'l).
- **Xavfsiz rejimda agent "rad etildi" deb yozdi**: bu kutilgan holat. Kerak bo'lsa hisobot ostidagi **⚡ To'liq rejim...** tugmasi bilan vaqtincha oching.
- **Eski versiyaga qaytish**: `bot/_backup/` da avvalgi `bot.v1.js` bor.

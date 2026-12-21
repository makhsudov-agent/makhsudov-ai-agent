# O'rnatish va sozlash: qisqa qo'llanma

Windows 10/11 uchun. Taxminan 10 daqiqa.

## 1. Yuklab olish

Dastur bitta ZIP faylda keladi: `Makhsudov-AI-Agent-<versiya>.zip`. Uni Telegramda yuborilgan xabardan yoki GitHub sahifasidagi **Releases** bo'limidan yuklab oling.

1. ZIP faylni o'ng tugma bilan bosing va **Extract All** (Hammasini chiqarish) ni tanlang.
2. Ochilgan papkada ikkita fayl bor: `Makhsudov-AI-Agent-Setup-<versiya>.exe` va `O'QING.txt`.

> Windows «Windows protected your PC» deb ogohlantirsa: **More info → Run anyway**. Dastur hali raqamli imzo sertifikati bilan imzolanmagan, shuning uchun bu ogohlantirish chiqadi.

## 2. O'rnatish

1. `Makhsudov-AI-Agent-Setup-....exe` ni ishga tushiring.
2. Papkani tanlang (odatiy joy yaxshi) va **Install** ni bosing.
3. Oxirida «Run Makhsudov AI Agent» belgilangan bo'ladi: **Finish**.

Ish stolida va Start menyusida **Makhsudov AI Agent** yorlig'i paydo bo'ladi.

## 3. Sozlash ustasi

Dastur birinchi ochilganda **Sozlash ustasi** o'zi chiqadi. Har bir qadamda qisqa qo'llanma bor. Keyinroq qayta ochish: **Sozlamalar → Sozlash ustasi**.

| Qadam | Nima qilasiz |
|---|---|
| 1. Xush kelibsiz | Nima sozlanishini ko'rasiz |
| 2. Telegram bot | O'z botingiz tokeni va Telegram ID'ingiz (pastda batafsil) |
| 3. Hisobga kirish | Botingiz yuborgan **🔑 Kirish** tugmasini bosasiz. Eski foydalanuvchi bo'lsangiz, ismlar, agentlar va xotira o'zi qaytadi |
| 4. Ism va jamoa | Ismingiz, familiyangiz, agentlar sizga qanday murojaat qilishi (Janob, Ustoz) va jamoa nomi |
| 5. Agentlar jamoasi | 7 agentga o'zingiz xohlagan ism qo'yasiz. Agentlar shu ismlar bilan ishlaydi va hisobot beradi |
| 6. AI va kalitlar | Claude, OpenBot yoki Google Antigravity'ni ulaysiz va **o'zingizning** AI kalitlaringizni qo'yasiz |
| 7. Ovoz va tezkor javob | Gemini kaliti: ovozli xabarlar, ovozli javob va qo'ng'iroq uchun |
| 8. Kompyuter va xavfsizlik | Ruxsat rejimi, kompyuterni boshqarish va kerakli vositalar (Git, Python, ffmpeg) |
| 9. Tayyor | Nima tayyor, nima yetishmayotgani ko'rinadi. **Saqlash va ishga tushirish** |

## 4. Telegram bot (2 daqiqa)

Har bir foydalanuvchi o'zining alohida botini ochadi. Agent faqat sizning botingiz orqali ishlaydi.

1. Telegramda **@BotFather** ni oching, `/newbot` yozing, botga nom va `..._bot` bilan tugaydigan manzil bering.
2. BotFather bergan tokenni (`123456789:AA...`) ustadagi «Bot tokeni» maydoniga qo'ying va **Tekshirish** ni bosing.
3. **ID'ni aniqlash** ni bosing va 90 soniya ichida Telegramda botingizni oching, «Start» tugmasini bosing (yoki istalgan xabar yozing). ID o'zi topiladi va bot sizga «✅ Ulandi!» deb yozadi.

Bot faqat sizning buyrug'ingizni bajaradi. Begona odam yozsa, javob olmaydi, sizga esa bildirishnoma keladi.

## 5. Hisob: Telegram orqali kirish

Hisobingiz bu sizning Telegram akkauntingiz. Parol yo'q: kirish har doim o'z botingiz orqali bo'ladi.

- **Dasturda:** ustaning «Hisobga kirish» qadamida **Telegram orqali kirish** ni bosing. Botingiz sizga **🔑 Kirish** tugmasi bilan xabar yuboradi. Tugmani bosing: dastur bir necha soniyada o'zi kiradi. Bu bir martalik kalit, 10 daqiqada eskiradi va boshqa joyda ishlamaydi.
- **Telefonda va noutbukda:** botingiz pastidagi **Boshqaruv** tugmasi Mini App'ni ochadi va sizni o'sha zahoti taniydi.

**Yangi foydalanuvchi** bo'lsangiz, Mini App hisob yaratish formasini ko'rsatadi: ism, familiya, murojaat, jamoa nomi va agentlar ismlari.

**Eski foydalanuvchi** bo'lsangiz (masalan, yangi kompyuterga o'rnatdingiz), hisobingizga kirganingizda ismlar, agentlar ismlari va agent xotirasi yangi kompyuterga o'zi ko'chadi.

## 6. AI dvigateli: qaysi biri sizga mos

Agentlar jamoasi (reja, dizayn, kod, sinov) quyidagilardan biri orqali ishlaydi. **Bittasi yetarli.**

| Sizda nima bor | Nima qilasiz |
|---|---|
| **Claude Pro yoki Max** obunasi | Ustada Claude kartasida **O'rnatish**, keyin **Kirish**. Kirish browser orqali bajariladi; alohida terminal ochilmaydi |
| **OpenBot** ([openbot.run](https://openbot.run)) | OpenBot hisobingiz bilan kiring, AI provayderni (masalan Claude) ulang va agent chatining yon panelidagi sozlamalarda **Permissions → «Local scripts»** ni yoqing. Ustadagi OpenBot kartasida **Tekshirish**. Claude Code o'rnatish shart emas. Batafsil: [OPENBOT.md](OPENBOT.md) |
| **Claude tekin tarifi** yoki Claude yo'q | Claude'ning tekin tarifida Claude Code ishlamaydi. **Google Antigravity** kartasida **O'rnatish**, keyin **Kirish**: brauzerda Google akkauntingiz bilan kiring. Tekin, haftalik limit bilan |
| Bir nechtasi | Rejim **Avto** qolsin: Claude limiti tugasa yoki kirilmagan bo'lsa, ish o'zi OpenBot agentiga (ulangan bo'lsa), keyin Antigravity'ga o'tadi |
| Hech biri | Pastdagi «Jamoa» belgili kalitlardan birini qo'ying (OpenRouter, Z.ai, DeepSeek yoki Kimi): jamoa shu orqali ishlaydi |

Telegramda dvigatelni almashtirish: **⚙️ Sozlamalar → 🤖 AI dvigateli** (Avto, Claude, OpenBot, Antigravity va boshqalar, har biri tugma).

## 7. AI kalitlari: har kim o'zinikini qo'yadi

Dastur hech kimning umumiy tokeni yoki limitidan foydalanmaydi. Har bir foydalanuvchi o'zi kerakli AI saytidan kalit oladi va ustadagi **AI va kalitlar** qadamiga qo'yadi. Har bir kartada **kalit olish** havolasi va **Tekshirish** tugmasi bor.

| Kalit | Nima uchun | Qayerdan | Narxi |
|---|---|---|---|
| Telegram bot tokeni | Bot bilan gaplashish | @BotFather → `/newbot` | Tekin |
| Gemini | Ovozli xabar, ovozli javob, jonli qo'ng'iroq | aistudio.google.com/apikey | Tekin |
| OpenRouter (Jamoa) | Yuzlab model, jamoa uchun zaxira | openrouter.ai/keys | Tekin `:free` modellar bor |
| Z.ai GLM (Jamoa) | Jamoa uchun zaxira | z.ai | Tekin flash modellar |
| DeepSeek (Jamoa) | Arzon va kuchli kod modeli | platform.deepseek.com | Juda arzon |
| Kimi / Moonshot (Jamoa) | Uzun matnlar | platform.moonshot.ai | Arzon |
| Groq | Juda tez javob | console.groq.com/keys | Tekin |
| Cerebras | Tez javob | cloud.cerebras.ai | Tekin |
| Mistral | Tezkor javob | console.mistral.ai | Tekin «Experiment» tarif |
| GitHub Models | Tezkor javob | github.com → Settings → Personal access tokens (Models: read) | Tekin |
| SambaNova | Tezkor javob | cloud.sambanova.ai | Tekin tarif |
| NVIDIA | Tezkor javob | build.nvidia.com | Tekin kreditlar |

«Jamoa» belgili kalitlar agentlar jamoasini (fayl yaratish, kod yozish) ham ishlata oladi. Qolganlari tezkor javob va suhbat uchun. Bir nechta kalit qo'ysangiz, biri limitga yetsa keyingisi o'zi ishlaydi.

Hamma kalit faqat sizning kompyuteringizda saqlanadi (`%APPDATA%\Makhsudov AI Agent\.env`). Ular serverga yoki boshqa joyga yuborilmaydi.

## 8. Mini App: telefon va noutbukdan boshqarish

Botingiz pastidagi **Boshqaruv** tugmasi Mini App'ni ochadi. Noutbuk va kompyuterdagi Telegramda u to'liq ekranda dastur bo'lib ochiladi, telefonda oddiy ilova kabi ishlaydi. Mini App doim ishlab turadigan bepul serverda joylashgan, kompyuteringiz yoqiq bo'lsa buyruqlar shu zahoti bajariladi.

Dastur Windows bilan birga fonda o'zi ishga tushadi, shuning uchun kompyuter yoqilishi bilan agent ishlay boshlaydi. Buni soat yonidagi dastur belgisi menyusidan («Windows bilan birga ishga tushsin») o'chirish mumkin.

| Bo'lim | Nima bor |
|---|---|
| Bosh | Hozir bajarilayotgan ish va qaysi agent ishlayotgani, xarajat, so'nggi ishlar, qo'ng'iroq va rejim tugmalari |
| Buyruq | **Jamoa vazifasi** (fayl, sayt, video, hujjat yaratish) yoki **Tezkor javob** (savol, maslahat) |
| Xotira | Agentga o'zingiz haqingizda faktlar va doimiy qoidalar o'rgatasiz, keraksizini o'chirasiz |
| Sozlash | Ism, familiya, murojaat, jamoa nomi va agentlar ismlari |

## 9. Ishlatish

Telegramda botingizga yozing yoki Mini App'dan buyruq bering:

- Oddiy savol: `Bugun nima qilishim kerak?` (bir zumda javob)
- Vazifa: `Vazifa: kalkulyator sayti yarat` (jamoa bajaradi va tayyor faylni yuboradi)
- Video: rasmlarni yuboring va `Shu rasmlardan 30 soniyalik video yasa` deb yozing. Alohida skill yoki dastur kerak emas: agent Python va ffmpeg bilan o'zi yasaydi
- Hujjatlar: Word, PDF, Excel, taqdimot, jadval
- Ovozli xabar ham bo'ladi: ovozli savolga ovozda javob keladi.

Agent egasi haqida bilganlarini **xotira**da saqlaydi va har bir ishda hisobga oladi. Telegramda **🧠 Xotira** tugmasi bilan ko'rish, qo'shish va o'chirish mumkin, Mini App'da esa tahrirlash va o'chirish mumkin.

## 10. Kompyuterni boshqarish

Ustaning «Kompyuter va xavfsizlik» qadamida **Kompyuterni boshqarish** ni yoqing va rejimni **To'liq** yoki **Doimiy to'liq** qiling. Shunda agent ekranni ko'radi, sichqoncha va klaviatura bilan dasturlarni ochadi va ishlatadi. Parol, to'lov va bank oynalariga agent tegmaydi.

Shu qadamda kerakli vositalar holati ham ko'rinadi: Git, Python va ffmpeg. Yo'qlarini **O'rnatish** tugmasi bilan bir bosishda o'rnatasiz.

## 11. Yangilash

Yangi versiya chiqqanda yangi ZIP'ni yuklab, setup.exe'ni ustiga o'rnating. Sozlamalar, kalitlar, tarix va xotira saqlanib qoladi.

## Muammolar

| Belgi | Yechim |
|---|---|
| Bot javob bermaydi | Dasturda **Sozlamalar → Boshqaruv paneli**: qizil qatorlar nima yetishmayotganini aytadi. Tokenni ustada **Tekshirish** bilan sinang |
| Logda 409 xatosi | Bot ikki joyda ishlayapti. Bittasini yoping |
| «🔑 Kirish» xabari kelmadi | Avval botingizni oching va «Start» ni bosing, keyin ustada **Telegram orqali kirish** ni qayta bosing |
| Mini App «Kompyuteringiz hozir oflayn» deydi | Kompyuterda dastur ochiq va internet bor bo'lishi kerak. Buyruqlar navbatda kutadi va dastur ishga tushganda bajariladi |
| Jamoa ishlamaydi | Ustada AI qadamini oching: Claude «kirilgan», Antigravity «o'rnatilgan» yoki «Jamoa» belgili kalit qo'yilgan bo'lishi kerak |
| «Claude limiti tugadi» | Avto rejimda ish o'zi OpenBot agentiga (ulangan bo'lsa), Antigravity'ga yoki «Jamoa» kalitlariga o'tadi |
| Video yasalmayapti | Ustada «Kompyuter va xavfsizlik» qadamida ffmpeg'ni o'rnating |

---

## Dasturchilar uchun: repo'dan o'rnatish

Manba koddan ishlatmoqchi bo'lsangiz:

```powershell
git clone <repo manzili> C:\MakhsudovAgent
cd C:\MakhsudovAgent
.\ORNATISH.bat
```

`ORNATISH.bat` Node.js 22+, Git, Python 3.12, ffmpeg va Claude Code CLI ni tekshiradi, `npm ci` va Python muhitlarini o'rnatadi, keyin `bot/.env` ni sozlaydi. OneDrive ichidagi papkadan qoching.

setup.exe'ni o'zingiz yig'ish: `npm ci`, keyin `npm run build:win`. Natija: `dist\Makhsudov-AI-Agent-Setup-<versiya>.exe`.

GitHub'da avtomatik: `v3.0.1` kabi teg qo'yib push qilsangiz, `.github/workflows/release.yml` setup.exe'ni yig'ib Releases'ga joylaydi.

Bulut server (Mini App, hisoblar, admin paneli): `server/cloud`. Joylash: `cd server/cloud`, `node build.js`, `npx wrangler deploy`. Cloudflare'ning bepul tarifi taxminan 400 ta doim ulanib turadigan kompyuterni ko'taradi.

Repo'da bo'lmaydigan fayllar: `bot/.env` (tokenlar va kalitlar), `*.session` (agent hisobiga to'liq kirish), `bot/data/` (tarix, xotira, statistika), `projects/`, `server/cloud/.admin-token.txt`.

Sinovlar: `node bot/test/run-test.js`, `cd server/cloud && node build.js && node test.js`.

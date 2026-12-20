# 🤝 Makhsudov AI Agent + OpenBot

OpenBot ([openbot.run](https://openbot.run)) bilan ikki tomonlama ishlash: **vazifalarni sizning OpenBot agentingiz bajaradi** (o'z AI provayderingiz bilan) va **OpenBot agentlaringiz botni boshqara oladi** (MCP server orqali).

| Yo'nalish | Nima beradi | Nima kerak |
|---|---|---|
| Makhsudov AI Agent → OpenBot | Telegram yoki ilovadagi vazifani OpenBot agenti bajaradi. Claude Code o'rnatish va unga alohida kirish shart emas: OpenBot'ga ulangan provayder (masalan Claude) ishlaydi | OpenBot ochiq va agentda «Local scripts» yoqilgan |
| OpenBot → Makhsudov AI Agent | OpenBot agenti bot asboblarini ishlatadi: vazifa topshirish, ish holati, agent Telegram hisobini o'qish, xotira va boshqalar (13 ta asbob) | OpenBot'ga MCP server qo'shilgan |

## Yangi foydalanuvchi: 5 qadam

1. **OpenBot'ni o'rnating:** [openbot.run](https://openbot.run).
2. **OpenBot hisobingiz bilan kiring** va AI provayderni ulang (masalan Claude). Bu provayder sizning hisobingiz va limitingiz bilan ishlaydi.
3. **Agentga ruxsat bering:** ishlatmoqchi bo'lgan OpenBot agenti chatining yon panelidagi sozlamalarda **Permissions → «Local scripts»** ni yoqing. Shundan keyin OpenBot kompyuteringizda ulanish fayllarini yaratadi va bot agentni o'zi topadi: kalit yoki token kiritish shart emas.
4. **Makhsudov AI Agent'ni o'rnating** ([ORNATISH.md](ORNATISH.md)). Sozlash ustasining AI qadamida **OpenBot** ni tanlang (yoki **Avto** ni qoldiring).
5. **Sinab ko'ring** (istalgan biri):
   - Telegramda: ⚙️ Sozlamalar → 🤖 AI dvigateli → **🤝 OpenBot: agent va sinov** → **🧪 Sinash** (yoki `/openbot` deb yozing).
   - Ilovada: Sozlamalar → Avtomatlashtirish va ruxsatlar → **🤝 OpenBot integratsiyasi** → **Sinash**.

   Sinov agentga «faqat OK deb javob ber» topshirig'ini yuboradi: provayderingizdan juda oz sarflanadi.

## Qaysi agent ishlaydi

«Local scripts» bir nechta agentda yoqilgan bo'lsa, bittasini tanlang: Telegram kartasidagi agent tugmasi, ilovadagi **Ishlaydigan OpenBot agenti** ro'yxati yoki `/openbot <ism>`. Tartib: tanlangan agent → `.env` dagi `OPENBOT_AGENT` → yagona agent.

## Dvigatel tartibi

| Tanlov | Kim bajaradi |
|---|---|
| **Avto** (standart) | Claude Code o'rnatilgan va kirilgan bo'lsa: Claude Code. Claude yo'q yoki kirilmagan bo'lsa: OpenBot agenti |
| **Avto**, Claude limiti tugadi | Ish OpenBot agentiga o'tadi. Keyingi ishlar ham `GATEWAY_RETRY_MIN` (standart 30) daqiqa OpenBot'da boshlanadi, keyin Claude qayta sinaladi |
| **🤝 OpenBot** | Faqat OpenBot agenti |

OpenBot ishni **boshlay olmasa** (ilova yopiq, agent topilmadi) yoki **limit/kirish xatosi** bersa, ish keyingi dvigatelga o'tadi: Avto rejimda Antigravity, boshqa AI CLI yoki tekin modellar (qaysi biri sozlangan bo'lsa); «OpenBot» tanlanganda faqat tekin modellar (yoqilgan bo'lsa). Boshqa xatolarda ish **qayta boshlanmaydi**: yarim bajarilgan ish ikki marta qilinmasin.

OpenBot agenti ish davomida sizdan javob yoki tasdiq so'rasa, bot buni Telegramdagi jarayon xabarida yozadi: javobni OpenBot ilovasida bering.

## MCP server: OpenBot agentlari botni boshqarsin

Ilova o'rnatilgan bo'lsa Node shart emas: dastur faylining o'zi MCP server bo'lib ishlaydi.

```
buyruq:      <...>\Makhsudov AI Agent.exe
argumentlar: --mcp-server
```

Aniq yo'lni oling: Telegramda 🧰 Asboblar → 🔌 MCP server (`/mcp`) yoki ilovada **🤝 OpenBot integratsiyasi → Nusxalash** (Claude Desktop / Cursor uchun tayyor JSON).

- **OpenBot:** Marketplace → Apps → MCP server (stdio) qo'shing va qaysi agentlar ishlatishini tanlang. Yoki OpenBot agentingizga yuqoridagi ikki qatorni yuborib «MCP serverni ulab ber» deng.
- **Claude Desktop / Cursor:** nusxalangan JSON ni `mcpServers` ga qo'shing.
- **Manba koddan:** `node bot/mcp/server.js` (loyiha ildizidagi `.mcp.json` Claude Code uchun tayyor).

MCP server sozlamalarni o'zi topadi: `--env-file`/`--data-dir` → `BOT_ENV_FILE` → `bot/.env` (manba kod) → o'rnatilgan dastur papkasi (`%APPDATA%\Makhsudov AI Agent`). Panel kaliti mos kelmasa, boshqa ma'lum `.env` dagi kalitni sinaydi.

| Asbob | Vazifasi |
|---|---|
| `jamoaga_vazifa` | Agent jamoasiga vazifa (kunlik byudjet cheklovi amal qiladi) |
| `ish_holati` | Ish holati id bo'yicha: bosqichlar, loyiha, davomiylik, xarajat |
| `ishni_toxtat` | Ishlayotgan yoki navbatdagi ishni to'xtatadi |
| `jamoa_holati` | Joriy ish, navbat, oxirgi natijalar, bugungi xarajat |
| `loyihalar` | Loyihalar ro'yxati yoki bitta loyihaning fayllari |
| `dvigatel_holati` | Tanlangan AI dvigateli va OpenBot ulanishi |
| `hisob_yangi_xabarlar`, `hisob_suhbatlar`, `hisob_chatni_oqi` | Agent Telegram hisobini o'qish («o'qildi» belgilanmaydi) |
| `hisob_xabar_yubor` | Yuborish **so'rovi**: siz Telegramda ✅ bosmaguncha hech narsa ketmaydi |
| `xotira_qidir` | Obsidian xotirasidan qidiruv |
| `egasiga_xabar` | Sizning Telegramingizga qisqa xabar |
| `tizim_holati` | Bot, panel, agent hisobi, AI zanjiri va OpenBot holati |

Har chaqiruv `data/mcp-audit.jsonl` ga yoziladi (sirlar yashirilib).

## Xavfsizlik

- Bot OpenBot bilan faqat kompyuteringiz ichida (`127.0.0.1`) gaplashadi. OpenBot ulanish kaliti bot loglariga, Telegramga yoki ilova oynasiga chiqmaydi.
- OpenBot agentiga faqat vazifa matni va ishchi papka yo'li boradi. Agent Telegram hisobingizdagi xabarlar OpenBot'ga **yuborilmaydi** (MCP asboblarini o'zingiz ulamaguningizcha).
- OpenBot agentining o'z ruxsatlari (fayllar, buyruqlar, tasdiqlar) OpenBot'da boshqariladi.

## Muammolar

| Belgi | Yechim |
|---|---|
| «OpenBot o'rnatilmagan» | [openbot.run](https://openbot.run) dan o'rnating |
| «O'rnatilgan, lekin ulanmagan» | OpenBot'ni oching va agentda Permissions → «Local scripts» ni yoqing, keyin **Yangilash** |
| «Bir nechta agent: tanlang» | Kartadagi ro'yxatdan agentni tanlang |
| Sinov vaqti tugadi | OpenBot'da agent chatini oching: u tasdiq kutayotgan bo'lishi mumkin |
| MCP: «kalitni qabul qilmadi» | Ilovadagi tayyor sozlamadan foydalaning yoki `--env-file` bilan ilovaning `.env` faylini ko'rsating |
| Boshqa OpenBot profili | `.env` da `OPENBOT_AUTOMATION_DIR` ni o'sha profilning `automation` papkasiga qo'ying |

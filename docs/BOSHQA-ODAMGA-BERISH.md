# Tizimni boshqa odamga berish

Tizimni boshqa odamga ikki yo'l bilan berasiz: paket (zip) yoki GitHub. Ikkala holda ham oluvchi **o'z** bot tokeni, o'z Claude hisobi va o'z sozlamalari bilan ishlaydi. Sizning kalitlaringiz, suhbatlaringiz va loyihalaringiz unga o'tmaydi.

## 1. Paket tayyorlash

Kompyuteringizda (loyiha papkasida):

```powershell
node deploy/make-package.js
```

Natija: `dist\makhsudov-ai-agent-manba-<versiya>.zip`. Paketga kirmaydi:
- `bot/.env` (bot tokeni, kalitlar, PANEL_TOKEN)
- Telegram sessiyalari (`*.session`)
- `bot/data/` (sozlamalar, suhbatlar, xotira, statistika), `bot/logs/`
- `projects/` (agentlar yaratgan loyihalar)
- `node_modules`, Python muhitlari (`.venv`)

Skript har bir faylni sir qoliplariga (bot tokeni, API kalitlari, litsenziya kaliti) tekshiradi. Shubhali qator topilsa, paket yaratilmaydi va qaysi faylda ekanini aytadi.

## 2. Oluvchi nima qiladi

### Windows kompyuterda

1. Zip'ni ochadi, papkada **ORNATISH.bat** ni ikki marta bosadi. U Node.js, Python va kerakli kutubxonalarni o'rnatadi.
2. **SOZLASH.bat**: sozlash bosqichlari:
   - **Platforma nomi** (Enter = Makhsudov AI Agent). Masalan "Aziz AI Agent" deb o'zgartirishi mumkin
   - Rahbar ismi va unvoni (Rahbar, Direktor, Ega...)
   - Har bir agent ismi
   - Telegram bot tokeni (@BotFather) va o'z Telegram ID'si
   - Statistika: ishlab chiqaruvchiga nima ko'rinadi (1 = faqat sonlar, 2 = sonlar va ism, 3 = vazifa nomlari ham, 0 = hech narsa)
3. Claude Code'ga kiradi: dasturda **Sozlash ustasi → AI → Kirish**, so'ng browser'dagi authentication bosqichini tugatasiz.
4. **MAKHSDUVOV-AGENTS-APP.bat**: dastur (Boshqaruv Markazi) ochiladi va bot ishga tushadi.

Platforma nomi keyin ham o'zgaradi: dasturda **Sozlamalar → AI jamoa → Platforma nomi**, yoki Telegramda **Jamoa ismlari** tugmasi.

Asoschi qatori (`asoschi: Makhsudov`) har doim qoladi. Nom o'zgartirilsa, u shunday ko'rinadi: "Aziz AI Agent · Makhsudov AI Agent asosida · asoschi: Makhsudov".

### Linux serverda

```bash
sudo PLATFORM_NAME="Aziz AI Agent" bash deploy/server-setup.sh
```

To'liq tartib: [SERVER.md](SERVER.md).

## 3. Oluvchini admin panelda ko'rish

Hech narsa qilish shart emas. Oluvchi dasturni o'rnatib ishga tushirgan zahoti u admin panelda paydo bo'ladi:
`https://ai-agent.makhsudov-ai-agent-cloud.workers.dev/admin` (kalit: `server/cloud/.admin-token.txt`).

Ko'rasiz: o'rnatma onlaynmi, qaysi platforma nomi bilan ishlayapti, qayerda (mamlakat), hozir vazifa bajaryaptimi, qaysi agent ishlayapti, nechta vazifa tugadi, nechta xato, tokenlar va xarajat. Ism va vazifa nomlari oluvchi o'rnatishda nimani tanlaganiga bog'liq (1, 2, 3 yoki 0). To'liq ro'yxat: [SERVER.md](SERVER.md), "Agent dasturi nima yuboradi".

Ixtiyoriy, sotish uchun: admin panelda **Litsenziya yaratish** → `mk_...` kalitni mijozning `bot/.env` fayliga `LICENSE_KEY=...` qilib yozasiz. Shunda u mijoz nomi bilan ko'rinadi, to'lamasa **To'xtatish** bilan hisobotini bloklaysiz.

Hammaga xabar (masalan "yangi versiya chiqdi") admin paneldagi **Hammaga xabar** maydonidan yuboriladi: har bir foydalanuvchining Telegram botiga bir marta keladi.

## 4. GitHub orqali berish (ixtiyoriy)

Repo **private** bo'lishi tavsiya etiladi. Oluvchini GitHub'da "Collaborator" sifatida qo'shasiz, u `git clone` qiladi va 2-bo'limdagi qadamlarni bajaradi. Yangilanishlar `git pull` bilan keladi.

Pushdan oldin har doim `node deploy/make-package.js` ni ishga tushirib ko'ring: u sir tekshiruvini bajaradi. Xato bermasa, repoda ham sir yo'q.

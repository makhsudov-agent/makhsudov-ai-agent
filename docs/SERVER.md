# Server: admin dashboard va (ixtiyoriy) 24/7 bot

Agent dasturi har kimning **o'z kompyuterida** ishlaydi va Claude bilan o'zi bog'lanadi. Server faqat bitta ish uchun kerak: siz (ishlab chiqaruvchi) dasturni kim va qanday ishlatayotganini ko'rib turasiz.

| Qism | Qayerda | Holat |
|---|---|---|
| **A. Bulut admin server** | Cloudflare Workers (tekin, 24/7) | Ishlayapti: `https://ai-agent.makhsudov-ai-agent-cloud.workers.dev` |
| B. Botni serverda 24/7 ishlatish | O'z Linux serveringiz (Oracle Free) | Ixtiyoriy: kompyuter o'chiq paytda ham bot ishlashi kerak bo'lsa |

## A. Bulut admin server (Cloudflare, tekin)

| Manzil | Kim uchun |
|---|---|
| `https://ai-agent.makhsudov-ai-agent-cloud.workers.dev/admin` | **Faqat siz.** Admin kaliti bilan kirasiz. Kalit: `server/cloud/.admin-token.txt` (faqat shu kompyuterda, git va paketga kirmaydi) |
| `https://ai-agent.makhsudov-ai-agent-cloud.workers.dev` | Hamma agent dasturlari. Hech kim kirmaydi: dastur ishga tushganda hisobotni o'zi yuboradi va admin xabarini o'zi oladi |

Nega Cloudflare: tekin tarifi tijorat (sotish) uchun ham ruxsat beradi, hech qachon "uxlamaydi", ma'lumotlar bazasi (D1) ham tekin. Vercel'ning tekin tarifi faqat shaxsiy, notijorat foydalanish uchun.

### Admin sahifada nima bor

- **Hozir va so'nggi vazifalar:** kimda qaysi vazifa ketyapti, qaysi agent ishlayapti, davomiyligi, narxi, natijasi
- **Foydalanuvchilar va mijozlar:** har bir o'rnatma (ism, platforma nomi, versiya, OS, mamlakat, ish rejimi, oxirgi aloqa), tokenlar va xarajat (bugun / 7 kun / 30 kun), AI provayderlar
- **Hammaga xabar:** yozgan xabaringiz har bir foydalanuvchining Telegram botiga bir marta keladi (masalan "yangi versiya chiqdi")
- **Litsenziya (ixtiyoriy):** mijozga kalit bersangiz, u shu nom bilan ko'rinadi va to'lamasa "To'xtatish" bilan hisobotini bloklaysiz
- **O'chirish:** keraksiz yoki sinov o'rnatmasini statistikasi bilan o'chirasiz

### Agent dasturi nima yuboradi

O'rnatishda (`SOZLASH.bat`) foydalanuvchi o'zi tanlaydi:

| Tanlov | Nima yuboriladi |
|---|---|
| 1 | Faqat sonlar: platforma nomi, versiya, OS, mamlakat, vazifalar soni va holati, tokenlar, xarajat, AI provayderlar |
| 2 (standart) | Sonlar va ism (rahbar ismi, jamoa nomi) |
| 3 | Sonlar, ism va vazifa nomlari (140 belgigacha, kalit va tokenlar o'chirib yuboriladi) |
| 0 | Hech narsa (`TELEMETRY=0`) |

Xabarlar, fayllar, kalitlar, kontaktlar va Telegram ID'lar **hech qachon** yuborilmaydi (`bot/lib/telemetry.js`). Ro'yxatdan o'tish kerak emas: har bir o'rnatma birinchi hisobotda o'zining tasodifiy kaliti bilan keladi (`bot/data/telemetry.json`), keyingi hisobotlar faqat shu kalit bilan qabul qilinadi.

Sizning o'z kompyuteringizdagi dastur "Makhsudov (asosiy)" litsenziyasi bilan, vazifa nomlari bilan, har 15 daqiqada va har vazifa boshida/oxirida hisobot beradi.

### Xavfsizlik

- Admin faqat kalit bilan ochiladi. Noto'g'ri kalit 15 daqiqada 10 marta kiritilsa, o'sha IP bloklanadi. Cookie faqat https orqali, boshqa saytlardan so'rov qabul qilinmaydi.
- Bitta IP dan soatiga 20 tadan ko'p yangi o'rnatma qabul qilinmaydi. Bitta o'rnatma soatiga 240 tadan ko'p hisobot yubora olmaydi.
- Admin kaliti Cloudflare'da maxfiy (secret) saqlanadi, faylda emas.

### Update manifesti

`GET /api/update/manifest` desktop va Telegram bot uchun ochiq, public update ma'lumotlarini qaytaradi.
Manifestda EXE havolasi, hajmi va SHA-256 bo'lishi kerak; EXE ichidagi manifest ishlatilmaydi.
Release build'dan keyin:

```powershell
node deploy/finalize-release.js       # EXE SHA-256 va hajmini update-manifest.json ga yozadi
node server/cloud/build.js            # bulut assetlariga manifestni qo'shadi
node deploy/make-release-zip.js       # DIST_DIR=dist/upgrade-<versiya> bilan lokal release
```

GitHub Actions release workflow'da `update-manifest.json` ham release asset sifatida joylashadi.
Vercel/Netlify statik dashboard uchun mos, lekin Telegram long-polling, Python sidecar va qo'ng'iroq
uchun persistent Linux/VPS kerak bo'ladi.

### Yangilash va boshqarish

Kompyuterda (`server/cloud` papkasida, Cloudflare'ga bir marta kirilgan):

```powershell
npx wrangler deploy                                  # kod o'zgargandan keyin qayta joylash
npx wrangler secret put ADMIN_TOKEN                  # admin kalitini almashtirish
npx wrangler tail                                    # jonli log
node test.js                                         # sinovlar (internetsiz)
```

Boshqa kompyuterdan birinchi marta: `npx wrangler login --scopes account:read user:read workers:write workers_scripts:write d1:write`. Manzildagi `makhsudov-ai-agent-cloud` qismini Cloudflare panelida o'zgartirsa bo'ladi: Workers & Pages → Settings → Subdomain. O'zgartirsangiz, `bot/lib/brand.js` dagi `CLOUD_URL` ni ham yangilang.

Tekin tarif chegaralari (2026): kuniga 100 000 so'rov, baza 5 GB, kuniga 100 000 yozuv. Bitta foydalanuvchi kuniga taxminan 20-100 ta yozuv qiladi: bir necha yuz foydalanuvchigacha yetadi.

## B. Botni o'z serverda 24/7 ishlatish (ixtiyoriy)

Bu faqat kompyuter o'chiq paytda ham bot ishlab turishi kerak bo'lsa kerak. Serverdagi bot ham bulut admin paneliga (A bo'lim) hisobot beradi. Skript serverga o'z admin dashboardini ham o'rnatadi (`https://admin.ai-agent.<IP>.sslip.io`): u faqat o'zingiz mijozlarni o'z serveringizga ulamoqchi bo'lsangiz kerak.

Manzillar: `https://ai-agent.<IP>.sslip.io` (panel), `<IP>` o'rnida serveringiz IP manzili (nuqtalar o'rniga chiziqcha). O'z domeningiz bo'lsa, `DOMAIN=...` bilan o'rnating.

### B1. Bepul server: Oracle Cloud Always Free

Oracle Cloud'ning doimiy bepul tarifi bu tizim uchun eng yaxshi bepul variant. 2026-yildan beri bepul ARM server **2 yadro, 12 GB xotira** (avval 4 yadro / 24 GB edi). Bu bot, agentlar jamoasi va admin uchun yetadi.

1. https://www.oracle.com/cloud/free/ sahifasida hisob oching. Karta so'raladi, lekin bepul resurslar uchun pul yechilmaydi. Hisobni o'zingiz oching: bu ishni men qila olmayman.
2. **Compute → Instances → Create instance**:
   - Image: **Ubuntu 24.04** (yoki 22.04)
   - Shape: **Ampere A1.Flex**, 2 OCPU, 12 GB
   - "Add SSH keys" bo'limida kalitni yuklab oling (yoki o'zingiznikini qo'ying)
   - "Out of capacity" chiqsa: boshqa Availability Domain'ni tanlang yoki bir necha soatdan keyin qayta urining
3. **Networking → Virtual cloud networks → (tarmoq) → Security Lists → Default** ga ikkita Ingress qoidasi qo'shing:
   - Source `0.0.0.0/0`, TCP, port **80**
   - Source `0.0.0.0/0`, TCP, port **443**
4. Serverning **Public IP** manzilini yozib oling.

Muhim: bepul server uzoq vaqt bo'sh tursa, Oracle uni qaytarib olishi mumkin. Bot doim ishlab turgani uchun bu odatda muammo bo'lmaydi.

### B2. O'rnatish (bitta buyruq)

Kompyuterdan serverga ulaning (Windows PowerShell):

```powershell
ssh -i "C:\yuklab-olingan\kalit.key" ubuntu@<IP>
```

Serverda:

```bash
git clone <sizning-repo-manzilingiz> makhsudov-ai-agent
cd makhsudov-ai-agent
sudo bash deploy/server-setup.sh
```

GitHub repo hali bo'lmasa, paketni yuboring: kompyuterda `node deploy/make-package.js` → `dist/makhsudov-ai-agent-manba-<versiya>.zip`, keyin `scp` bilan serverga ko'chirib `unzip` qiling.

Skript o'zi qiladi:
- Node.js 22, Python, ffmpeg, Caddy (https sertifikat), Claude Code ni o'rnatadi
- `mkagent` foydalanuvchisi va `/opt/makhsudov-ai-agent` papkasini yaratadi
- Panel va admin kalitlarini yaratadi, `bot/.env` ni server rejimiga sozlaydi
- Shu serverning boti bulut admin paneliga har 5 daqiqada (va har vazifa boshida/oxirida) hisobot beradi
- Xizmatlar `systemd` da: qulasa 5 soniyada o'zi qayta yonadi, server qayta yuklansa o'zi ishga tushadi
- Kompyuter boshqaruvini o'chiradi (serverda ekran yo'q)

Ixtiyoriy sozlamalar:

```bash
sudo DOMAIN=agent.sizning-domen.uz PLATFORM_NAME="Makhsudov AI Agent" bash deploy/server-setup.sh
sudo WITH_CALL=1 bash deploy/server-setup.sh     # qo'ng'iroq xizmati ham (agent Telegram hisobi kerak)
```

Oxirida skript admin dashboard havolasini chiqaradi. Uni saqlab qo'ying: bu havola parol o'rnida.

### B3. Bir martalik sozlash

1. **Claude'ga kirish** (agentlar jamoasi shu orqali ishlaydi):
   ```bash
   sudo -iu mkagent claude
   ```
   `/login` ni tanlang, chiqqan havolani kompyuteringiz brauzerida oching, kodni qaytarib qo'ying. Keyin `/exit`.
2. **Telegram bot** (token va egasi):
   ```bash
   sudo -iu mkagent bash -c 'cd /opt/makhsudov-ai-agent/bot && node setup.js'
   sudo systemctl enable --now mk-agent-bot
   ```
3. Telegramda botda **⚙️ Sozlamalar → 🧰 Asboblar → 🖥 Panel havolasi** ni bosing: platformaga kirish havolasini oladi.

#### Bitta bot, bitta joy

Telegram bir bot tokeni bilan faqat bitta dasturga xabar beradi. Server ishlay boshlasa, **kompyuterdagi botni o'chiring** (aks holda ikkalasi ham "409 Conflict" xatosi beradi). Ikkalasi ham kerak bo'lsa, serverga @BotFather'dan alohida bot oching.

### B4. O'z serverdagi admin dashboard

`https://admin.ai-agent.<IP>.sslip.io/?t=<ADMIN_TOKEN>` ni oching. Sahifada:

- **Hozir va so'nggi vazifalar**: qaysi o'rnatmada qaysi vazifa ketyapti, qaysi agent ishlayapti, qancha davom etdi, qancha turdi, natija (tayyor / xato / bekor)
- Har bir mijoz va o'rnatma: platforma nomi, ish rejimi, onlayn yoki yo'q, tokenlar va xarajat (bugun / 7 kun / 30 kun), AI provayderlar
- Litsenziyalar: yangi mijoz qo'shish, to'lamaganini to'xtatish

Vazifa **matnlari** faqat o'rnatma egasi ruxsat bergan bo'lsa ko'rinadi (`TELEMETRY_SHARE_TASKS=1`). Sizning o'z serveringizda bu yoqilgan. Mijozlarda standart bo'yicha o'chiq: ularda faqat sonlar va holatlar ko'rinadi, matn o'rnida "matn yashirin (mijoz ruxsat bermagan)" yoziladi. Kalit va tokenlar matndan har doim o'chirib yuboriladi.

#### Mijozning o'rnatmasini o'z serveringizga ulash

Admin sahifasida litsenziya yarating, keyin mijozning `bot/.env` fayliga (mijoz roziligi bilan):

```
TELEMETRY=1
TELEMETRY_URL=https://admin.ai-agent.<IP>.sslip.io
LICENSE_KEY=mk_...
# TELEMETRY_SHARE_NAME=1    # ega ismi va jamoa nomi ham ko'rinsin
# TELEMETRY_SHARE_TASKS=1   # vazifa nomlari ham ko'rinsin (faqat mijoz yozma rozi bo'lsa)
# TELEMETRY_INTERVAL_MIN=360
```

Shartnomada mijozga nima yuborilishini ochiq yozing (`bot/lib/telemetry.js`): sonlar, vazifa holatlari, ixtiyoriy ravishda vazifa nomlari. Xabarlar, fayllar, kontaktlar va Telegram ID'lar hech qachon yuborilmaydi.

### B5. Xavfsizlik

- Panel serverda faqat `PANEL_PUBLIC_URL` dagi **bitta https manzil** orqali ochiladi, faqat Caddy orqali (to'g'ridan-to'g'ri 8787 portga tashqaridan ulanib bo'lmaydi). Boshqa saytlardan kelgan so'rovlar rad etiladi.
- Kirish faqat token bilan. Noto'g'ri token bilan 15 daqiqada 10 marta urinilsa, o'sha IP bloklanadi. Cookie faqat https orqali yuboriladi.
- Agentlar jamoasi serverda `mkagent` foydalanuvchisi huquqi bilan ishlaydi, root emas.
- Bitta serverda bir nechta mijozning botini birga ishlatmang: har bir mijoz o'z nusxasini ishlatadi.

### B6. Kundalik buyruqlar

```bash
systemctl status mk-agent-bot mk-agent-admin caddy   # holat
journalctl -u mk-agent-bot -f                        # bot logi (jonli)
sudo systemctl restart mk-agent-bot                   # qayta ishga tushirish
cd ~/makhsudov-ai-agent && git pull && sudo bash deploy/server-setup.sh   # yangilash
```

Yangilashda `bot/.env`, sozlamalar, suhbatlar, loyihalar va admin ma'lumotlari saqlanib qoladi.

### B7. Boshqa bepul yoki arzon variantlar

| Variant | Narx | Izoh |
|---|---|---|
| Oracle Cloud Always Free (ARM) | Bepul | 2 yadro / 12 GB. Tavsiya etiladi |
| Oracle Cloud Always Free (AMD micro) | Bepul | 1 GB xotira: agentlar jamoasi uchun kam, faqat admin uchun yetadi |
| Hetzner CX22 / CAX11 | ~4-5 € / oy | Ishonchli, karta talab qiladi |
| Google Cloud e2-micro | Bepul | 1 GB xotira: faqat admin uchun |

Render, Railway, Vercel kabi "uxlab qoladigan" bepul xizmatlar mos kelmaydi: bot 24/7 ulanib turishi va Claude Code'ni ishga tushira olishi kerak.

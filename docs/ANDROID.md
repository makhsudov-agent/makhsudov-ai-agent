# Android ilova

Windows dasturi bilan **bir xil server, bir xil hisob, bir xil ma'lumot**. Ilova bulutdagi (Cloudflare) boshqaruvni ochadi,
shuning uchun kompyuter o'chiq bo'lsa ham ilova ishlaydi: oxirgi holat ko'rinadi, buyruqlar navbatda turadi va kompyuter yoqilishi bilan bajariladi.

```
Telefon (APK)  ─┐
                ├──►  Bulut (Cloudflare Workers + D1, 24/7)  ◄──►  Kompyuter (Windows dasturi, botlar, AI kalitlari)
Telegram Mini App┘
```

## Telefonni ulash (bir marta, avtomatik)
1. APK ni o'rnating (Windows `dist\android\Makhsudov-AI-Agent-<versiya>.apk` yoki GitHub release).
2. Ilovani oching: u **o'zi Telegramdagi kirish botini ochadi** (`t.me/<bot>?start=m_...`).
3. Botda ilovadagi 4 belgili kod ko'rinadi. Kod bir xil bo'lsa **«✅ Ha, bu menman»** ni bosing.
4. Ilova o'zi hisobingizga kiradi (Telegram id bo'yicha; shu id egasi bo'lgan kompyuterlar avtomatik ulanadi). Sessiya 1 yil amal qiladi.

Kompyuter o'chiq bo'lsa ham kirish ishlaydi (bot bulutda). Zaxira yo'l: **Sozlash** → **Ulash kodini olish** (kod 10 daqiqa, `ABCDE-FGHJK`) va ilovada «Kod bilan ulash».

### Egasi bir marta qiladi: kirish botini yoqish
Hamma foydalanuvchilar uchun bitta umumiy bot kerak (har kimning o'z boti kompyuterida, bulut ularning tokenini ko'rmaydi).
1. Telegramda @BotFather → `/newbot` → bot yarating (masalan `MakhsudovLoginBot`).
2. `cd server/cloud; npx wrangler secret put LOGIN_BOT_TOKEN` (tokenni shu yerga kiriting, hech qayerga yozmang).
3. `npx wrangler deploy`
4. Webhook'ni bir marta ulang: `POST <bulut>/api/mobile/setup` sarlavha `Authorization: Bearer <ADMIN_TOKEN>`.
5. Tekshiruv: `GET <bulut>/api/mobile/config` → `{"ok":true,"bot":"<bot nomi>"}`.

Bot yoqilmagan bo'lsa ilova «Telegram orqali kirish hali yoqilmagan» deydi va kod bilan ulashni taklif qiladi.
Xavfsizlik: tasdiqlash tugmasi faqat bot chatida, ilovadagi kod bilan solishtiriladi; rad etish tugmasi bor; so'rov 10 daqiqada eskiradi, sessiya bir marta beriladi.

Vazifa telefondan berilsa kompyuterda ham ko'rinadi, kompyuterda berilsa telefonda ham (bitta `commands` navbati va `state`).

## Yangi imkoniyatlar (Android'da)
- Bildirishnoma: ish tugasa/xato bo'lsa (ilova yopiq bo'lsa ham, ~15 daqiqada tekshiradi).
- Boshqa ilovadan «Ulashish» → Makhsudov AI Agent: matn «Buyruq» bo'limiga tushadi.
- Oflayn: internet yo'q bo'lsa oxirgi saqlangan sahifa va holat ko'rinadi.
- `makhsudov://pair?code=ABCDE-FGHJK` havolasi ilovani ochib, kodni o'zi kiritadi.

## Yangilanish (Windows bilan birga)
Windows manifesti (`update-manifest.json`, `/api/update/manifest`) ichida `android` bo'limi bor:
`versionName, versionCode, apkUrl, sha256, size, changelog`. Ilova uni 6 soatda bir tekshiradi (va fon ishchisi ham),
yangi versiya bo'lsa «Yangilash» ni so'raydi, APK'ni yuklaydi, **SHA-256 ni tekshiradi** va Android o'rnatuvchisini ochadi.
Android faqat shu ilovaning imzosi bilan imzolangan APK'ni yangilash sifatida qabul qiladi.

Versiya Windows bilan bir xil: `package.json` `4.2.0` → `versionCode 40200` (major·10000 + minor·100 + patch).

### Reliz tartibi (Windows reliziga qo'shimcha)
```powershell
powershell -File android\build-release.ps1        # APK yig'iladi, imzolanadi, manifestga android bo'limi yoziladi
node server/cloud/build.js                        # manifestni bulut aktiviga qo'shadi
cd server/cloud; npx wrangler deploy              # bulutga chiqaradi (Windows va Android bir manifestdan oladi)
# GitHub release ga dist\android\Makhsudov-AI-Agent-<versiya>.apk ni ham yuklang (apkUrl shu yerga qaraydi)
```
`release.yml` workflow'ida APK'ni ham `files:` ro'yxatiga qo'shsangiz bo'ladi; imzo kaliti GitHub Secrets'da bo'lishi kerak.

## Imzo kaliti (MUHIM)
`D:\android-dev\keys\makhsudov-release.jks` (parol `D:\android-dev\gradle-home\gradle.properties` da). **Repoga qo'shilmaydi.**
Uni yo'qotsangiz, mavjud telefonlardagi ilova yangilanmaydi (qayta o'rnatish kerak bo'ladi). Ikki joyga nusxa saqlang.

## Qurish uchun asboblar
JDK 17, Android SDK (platform 34, build-tools 34.0.0), Gradle 8.10. Hammasi `D:\android-dev` ichida (OneDrive'dan tashqarida).
Build fayllari ham `D:\android-dev\build` ga yoziladi (`mk.buildRoot`).

## Bulut o'zgarishlari
- `POST /api/pair/create` (sessiya bilan): kod yaratadi. `POST /api/pair/redeem {code}`: kodni 1 yillik `mobile` sessiyaga almashtiradi.
- Telegram orqali kirish: `GET /api/mobile/config`, `POST /api/mobile/start`, `GET /api/mobile/poll`, `POST /api/tg/hook` (Telegram webhook), `POST /api/mobile/setup` (admin), `GET /open` (ilovaga qaytish sahifasi).
- Mini App (`/app`) Android qobig'ida ishlaydi (`window.MakhsudovNative` ko'prigi), Telegram'siz.
- Jadval o'zgarmadi (kodlar `logins` jadvalida `bot_id='pair'`), eski dasturlar bilan to'liq mos.

## Cheklov (aniq aytish kerak)
Bulut vazifani **navbatga qo'yadi va holatni ko'rsatadi**, AI ishini esa kompyuterdagi agent bajaradi (kalitlar o'sha yerda).
Kompyuter o'chiq bo'lsa vazifa yoqilguncha kutadi. To'liq 24/7 bajarish uchun agentni doim yoqiq serverda ishga tushiring (`deploy/server-setup.sh`).

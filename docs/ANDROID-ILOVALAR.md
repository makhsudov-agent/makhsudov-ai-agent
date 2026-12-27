# Android ilovalar bo‘limi

## Nimasi tayyor

Agent ichidagi **Android ilovalar** bo‘limi ishga tayyor:

- emulatorga o-install qilingan foydalanuvchi ilovalari ro‘yxati;
- lokal `.apk`, `.apks`, `.xapk` va `.apkm` fayllarni tanlash yoki sudrab tashlash;
- o-install oldin manifest, ikonka, versiyasi, ruxsatlar va moslik tekshiruvi;
- Windows native confirmation bilan APK o-install qilish;
- ilovani agent ichidagi virtual Android ekranida ochish;
- sichqoncha bosish/sudrash, scalroll va klaviatura inputi;
- ilova ma’lumotlari, force-stop, ma’lumotlarni tozalash va o-install qilish.

Bu **Windows’da APK’ni bevosita native ishga tushirish emas**. Ish uchun mahalliy Android SDK va emulator/AVD kerak. Interfeys soxta ekran emas, haqiqiy ADB/scrcpy oqimidan foydalanadi.

## Architektura

```
Renderer (Android ilovalar)
  → trusted IPC (faqat asosiy index.html frame)
  → AndroidRuntimeService
  → ADB / Android emulator
  → scrcpy-server 5.2 (virtual display + H.264 + input)
  → renderer WebCodecs VideoDecoder → canvas
```

Muhim fayllar:

- `app/android-runtime.js` — SDK/AVDni aniqlash, runtime lifecycle, APK install, app manager va ADB amallari.
- `app/android-apk.js` — ZIP/APK manifest, resurslar, ikonka, ABI/API va split paket inspeksiyasi.
- `app/android-stream.js` — scrcpy video/control protocol, parser va input encoding.
- `app/android-h264.js` — scrcpy Annex-B konfiguratsiyasini avcC va video paketlarini AVCC ga aylantirish.
- `app/renderer/android.js` / `android.css` — integrated UI, APK manager, canvas va input.
- `app/main.js` / `app/preload.js` — trusted IPC va native dialogs.

## Foydalanish

1. Yon panelda **Android ilovalar** bo‘limini oching.
2. **Runtime’ni yoqish** tugmasini bosing. Mavjud emulator bo‘lsa qayta ochilmaydi.
3. Chap ro‘yxatdan ilova tanlang va **Ochish** tugmasini bosing.
4. Yangi APK uchun **APK tanlash** dialogini ishlating yoki APK’ni **“APK ni bu yerga tashlang”** zonasiga sudrab tashlang.
5. Manifest tekshirilgandan keyin **O‘tqazish** tugmasini bosing. Native Windows dialogi tasdiqni so‘raydi.
6. Ochilgan canvas’ga bosib klaviaturadan foydalaning. Sichqoncha bosish/sudrash va scalroll ishlaydi. **Orqaga**, **Bosh** va **Yopish** tugmalari bor.

Faqat dasturning o‘zi ochgan emulator chiqishda to‘xtatiladi. Tashqi AVD’ni dasturning o‘zi o‘chirmaydi.

## APK mosligi

| Tur | Holat |
|---|---|
| Yagona `.apk` | Tayyor va Honista bilan real sinovdan o‘tdi |
| `.apks` / `.xapk` / `.apkm` | Parser va runtime ABI tanlovi tayyor; real split paket sinovidan o‘tmagan |
| OBB fayllari | Push kodu tayyor; real OBB sinovidan o‘tmagan |
| ARM64-only APK | x86_64 AVD’dagi `libndk_translation.so` orqali Honista bilan sinovdan o‘tdi |
| x86_64 APK | Runtime ABI ro‘yxatida ustunlik beriladi |
| yangiroq `minSdkVersion` | Inspeksiyada aniq xato bilan rad etiladi |
| ochilmaydigan komponent | Inspeksiyada `starts=false` bilan rad etiladi |

Inspeksiya natijasi `problem` maydonida bo‘lsa o-install tugmasi bloklanadi. Moslik har bir APK uchun kafolat emas: Play Services, apparat, hudud yoki ilova-specific talablar qolgan bo‘lishi mumkin.

## Xavfsizlik

- Android IPC’lari `createTrustedIpcMain` orqali faqat asosiy renderer frame’idan qabul qilinadi.
- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` saqlanib qolgan.
- Install, uninstall va clear-data native confirmation talab qiladi.
- Ruxsatlar avtomatik berilmaydi; native dialogda birinchi 12 ta ruxsat ko‘rsatiladi.
- Lokal fayl yo‘li to‘liq, regular file va ruxsat etilgan kengaytma bo‘lishi kerak; symlink rad etiladi.
- APK ichidagi fayllar vaqtinchalik fayllarga chiqariladi; ichki nom yo‘l sifatida ishlatilmaydi. Hajm limitlari bor.
- Authentication codes, session keys yoki maxfiy ma’lumotlar Android loglariga yozilmaydi.
- scrcpy serverining Apache-2.0 litsenziyasi `app/apk/LICENSE-scrcpy.txt` da saqlanadi.
- `app/apk/**/*` `asarUnpack` ga qo‘shilgan; packaged app’da ADB server fayliga real yo‘l topishi uchun.

## Testlar

Quyidagi komandalar repoda bajarildi:

```bash
node app/android-runtime.test.js
node app/android-stream.test.js
node app/android-h264.test.js
node app/android-ui.test.js
node app/apk-reader.test.js
node app/apk-reader-ui.test.js
node app/ipc-trust.test.js
```

Natija: barcha tekshiruvlar o‘tdi.

Real emulator integration testi:

```bash
ANDROID_INTEGRATION=1 \
ANDROID_TEST_PACKAGE=cc.honista.app \
ANDROID_TEST_APK='C:/Users/Makhsudov/Downloads/Honista_v13.1_x64_.apk' \
node app/android-integration.test.js
```

Natija: `all assertions passed`; API 30, ABI ro‘yxati `x86_64,x86,arm64-v8a,armeabi-v7a,armeabi`, 720×1280 va real video paketlari.

Qo‘shimcha manual tekshiruvlar:

- Honista `cc.honista.app`, versiyasi `426.0.0.37.70`, 163,379,589 bayt APK mk AVD’ga o-install qilindi.
- Honista virtual display’da ochildi; 20 sekundlik sinovda 34 video paketi olindi.
- Real scrcpy H.264 paketi Electron WebCodecs’da dekodlandi: `avc1.42c029`, 11 frame.
- Vaqtinchalik Electron renderer sinovi haqiqiy Honista kartasi → IPC → dekoder → canvas yo‘lini sinovdan o‘tkazdi: `{"ok":true,"title":"Honista","canvas":[720,1280]}`.
- Tasdiq rad etilgan install testi paketni o-install qilmadi.

## Aniq chegara va limitations

- Audio scrcpy konfiguratsiyasida `audio=false`; hozir video + input mavjud, ilova ichidagi audio oqimi yozilmaydi.
- Faqat foydalanuvchi ilovalari (`pm list packages -3`) standart ro‘yxatda ko‘rsatiladi; tizim komponentlari ro‘yxatga kirmaydi.
- Faqat ARM kodi bo‘lgan ilovalar uchun x86_64 emulator’da ARM tarjimoni kerak. Tarjima bo‘lmasa APK rad etiladi.
- Ayrim ilovalar yangiroq Android versiyasi, Google Play Services, kamera/mikrofon apparati yoki haqiqiy qurilma talab qiladi.
- Split APK/OBB yo‘li tayyor bo‘lsa-da, hozircha faqat bitta Honista APK’si haqiqiy qurilmada sinovdan o‘tdi.
- Android calls, Telegram/Instagram integratsiyasi va updater bu ishning doirasidan tashqarida; ular o‘zgartirilmadi.
- Versiya/build/release o‘zgartirilmadi; `package.json` versiyasi hozirgi holaticha qoladi.

## Sinov uchun ishlatilgan runtime

- SDK: `D:/MakhsudovAndroid/sdk`
- AVD: `D:/MakhsudovAndroid/avd/mk`
- Android: 11 / API 30 / x86_64
- Native bridge: `libndk_translation.so`
- ADB private port: `5047`
- Emulator console port: `5640`

## Hizmat holati

Testlardan keyin emulator va private ADB server to‘xtatildi, vaqtinchalik test fayllari o‘chirildi. Honista `mk` AVD ichida saqlanadi; Android bo‘limidagi **Runtime’ni yoqish** tugmasi bilan qaytadan ochish mumkin.

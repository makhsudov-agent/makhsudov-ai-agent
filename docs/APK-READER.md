# Android · APK tahlili — hajm cheklovisiz lokal paket inspektori

## Holat

Ilgari «APK Reader» deb atalgan bo‘lim **Android · APK tahlili** nomi bilan yangilandi (`v2.0`). U **150 MB hajm cheklovisiz** ishlaydi: random-access `fd` ZIP/ZIP64 o‘quvchi va streaming SHA-256 tufayli istalgan hajmdagi `.apk` fayli (200 MB, 500 MB, 2 GB+) butunlay RAM’ga yuklanmasdan tahlil qilinadi.

Ushbu bo‘limning o‘zi faqat o‘qish/inspeksiya qiladi (`apk:*` IPC larida install/run kanallari yo‘q). Faylni haqiqiy Android runtime’ida o‘rnatish va ishlatish uchun yuqori o‘ng burchakdagi **«Android’da o‘rnatish →»** tugmasi **Android** (`#view-android`, haqiqiy SDK/AVD + `scrcpy-server`) bo‘limiga uzatadi.

## Chegaralar

- **Umumiy APK fayl hajmiga cheklov yo‘q** (ZIP64 qo‘llab-quvvatlanadi, maksimal entry soni: **50,000**, markaz katalogi xavfsizlik chegarasi: **128 MB**).
- Alohida preview chegaralari xotira xavfsizligi uchun saqlanadi: Manifest **8 MB**, DEX **32 MB** (jami **64 MB**), `resources.arsc` **16 MB**, matn preview **1 MB**, rasm preview **4 MB**, bayt preview **128 bayt**.
- Imzo strukturasi (`META-INF` v1 va Signing Block v2/v3/v3.1) aniqlanadi, kriptografik tasdiqlash bajarilmaydi.

## Eslatma (WSA / Windows’da APK ishlatish haqida)

Windows operatsion tizimi Android APK binarlarini (`ART/DEX`, `.so` kutubxonalar, Camera/Binder servislari) to‘g‘ridan-to‘g‘ri native bajara olmaydi. Shuning uchun ilova **Android** bo‘limida mahalliy Android SDK/AVD runtime (`D:/MakhsudovAndroid/sdk`, `mk.avd`) va `scrcpy-server` dan foydalanadi.

## Sinovlar

```bash
node app/apk-reader.test.js
node app/apk-reader-ui.test.js
node app/android-ui.test.js
node app/ipc-trust.test.js
```

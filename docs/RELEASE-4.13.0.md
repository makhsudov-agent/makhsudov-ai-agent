# Makhsudov AI Agent 4.13.0 (Release)

Sana: 2026-12-25

## Asosiy yangiliklar

### 1. Instagram Desktop Pro Studio (rasmiy Meta Graph API)
- Keng ekranli kompyuter rejimi (telefon ramkasisiz): profil hero paneli, KPI kartalar, Stories halqalari, qidiruv/filtr/saralash toolbar, Grid/List rejimi va split-pane widescreen modal.
- `IMAGE`, `VIDEO`, `REELS` (`media_product_type`), `CAROUSEL_ALBUM` (prev/next tugmalar, klaviatura `←`/`→`, alohida slayd arxivlash) va faol **Stories** (24 soatlik oynada oflayn arxivga saqlash).
- **Publish Studio:** `IMAGE`, `REELS` (`cover_url`, `thumb_offset`, `share_to_feed`), `STORIES`, `CAROUSEL` (2–10 slayd) va `VIDEO` — container `status_code` avtomatik polling va lokal qoralamalar bilan.
- **Statistika (Insights):** akkaunt (`day`, `week`, `days_28`) va alohida post bo‘yicha ko‘rsatkichlar (`instagram_manage_insights` ruxsati bo‘lsa).
- **Kommentariyalar va moderatsiya:** sahifalash, nested javoblar, yangi kommentariya, `/{comment-id}/replies` javob, yashirish/ko‘rsatish va o‘chirish.
- **Xavfsiz va barqaror lokal arxiv:** `igmedia://` protokoli, oqimli yuklash (500 MB/fayl, 2 GB jami), parallel yozish navbati (unique temp/part), almashtirilgan fayllarni tozalash, SSRF/private-IP va redirect himoyasi, qidiruv/filtr/xotira indikatori, «IG’da tugagan / topilmadi» belgisi, papkada ko‘rsatish va oflayn ko‘rish.
- **Ko‘rinish sozlamalari:** 5 ta rang mavzusi, grid zichligi, izoh/hover statistika ko‘rsatkichlari.
- **Native tasdiqlashlar:** publish, comment, reply, hide/delete va lokal arxivni o‘chirish main-process Windows tasdiq oynasi orqali bajariladi.
- **Halol chegara:** shaxsiy DM inbox, bir martalik xabarlarni chetlab saqlash, ghost read-receipt bypass, boshqalarning o‘chirilgan DM xabarlarini tiklash va Instagram qo‘ng‘iroqlari rasmiy Graph API’da yo‘qligi sababli norasmiy API’siz aniq jadvalda ko‘rsatiladi.

### 2. Android · APK tahlili — 150 MB limit olib tashlandi
- Ilgari «APK Reader» deb atalgan bo‘lim **Android · APK tahlili** deb nomlandi (`v2.0`).
- **150 MB umumiy fayl hajmi limiti butunlay olib tashlandi**: random-access `fd` ZIP/ZIP64 o‘quvchi va streaming SHA-256 orqali istalgan hajmdagi `.apk` fayli (200 MB, 500 MB, 2 GB+) kam RAM bilan tahlil qilinadi.
- **«Android’da o‘rnatish →»** tugmasi orqali tahlil qilingan APK to‘g‘ridan-to‘g‘ri **Android** runtime bo‘limiga (`#view-android`, haqiqiy SDK/AVD + `scrcpy-server`) uzatiladi.

### 3. Paketlash va barqarorlik tuzatishlari
- `package.json` to‘liq tiklandi (`scripts`, `build`, `devDependencies`, `app/apk/**/*` `asarUnpack` ichiga qo‘shildi).
- `android-ui.test.js` va barcha Instagram/APK Reader sinovlari kengaytirilib tekshirildi.

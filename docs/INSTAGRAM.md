# Instagram Desktop Pro Studio — rasmiy Meta Graph API integratsiyasi

Ushbu bo‘lim faqat Meta’ning rasmiy **Instagram API / Graph API / Messaging API**’sidan foydalanadi. Norasmiy (private) Instagram API, scraping, cookie o‘g‘irlash yoki Honista APK ichidagi cheklovni chetlab o‘tuvchi mexanizmlar qo‘shilmagan.

Login Meta’ning rasmiy sahifasida ochiladi; **parol, 2FA yoki access token chatda so‘ralmaydi**. Maxfiy qiymatlar (access token, App Secret) faqat Electron main process orqali lokal `.env` fayliga yoziladi va renderer state’iga yoki logga chiqarilmaydi.

## Ishlaydigan funksiyalar

- **Kompyuter ekraniga mos keng interfeys** (telefon ramkasisiz): yuqori profil paneli (KPI lar bilan), Stories lentasi, qidiruv/filtr/saralash toolbar, Grid/List rejimi va widescreen split-pane modal.
- **Bo‘limlar:** **Lenta**, **Video / Reels**, **Stories**, **Nashr (Publish Studio)**, **Statistika (Insights)**, **Arxiv & Yuklamalar**, **DM & Qo‘ng‘iroqlar** (Honista taqqoslama jadvali va local outbox bilan), **Ko‘rinish** (rang mavzulari, grid zichligi).
- **Profil va media:** profil ma’lumoti, `IMAGE`, `VIDEO`, `REELS` (`media_product_type`), `CAROUSEL_ALBUM` (barcha slaydlar + prev/next + klaviatura ←/→ + har bir slaydni alohida arxivlash).
- **Stories (24 soat):** o‘z akkauntingizdagi faol story’larni ko‘rish va muddati tugamasdan lokal arxivga saqlash.
- **Statistika (Insights):** akkaunt (`day`/`week`/`days_28`) va alohida post bo‘yicha rasmiy ko‘rsatkichlar (`reach`, `views`, `likes`, `comments`, `shares`, `saved`, `total_interactions`, Reels vaqt metrikalari).
- **Kommentariyalar va moderatsiya:** sahifalash, nested javoblar, yangi kommentariya, `/{comment-id}/replies` orqali javob, **yashirish/ko‘rsatish** (`hideComment`) va **o‘chirish** (`deleteComment`).
- **Private Reply (rasmiy Messaging API):** kommentariya yonidagi **«Private reply»** tugmasi orqali `POST /{ig-user-id}/messages` chaqiriladi (`recipient.comment_id` + `message.text`). Bir kommentariyaga faqat bitta javob (lokal outbox orqali oldindan bloklanadi), matn 1000 belgigacha, kommentariya yaratilganidan keyin 7 kun ichida. Yuborilgan javoblar **DM & Qo‘ng‘iroqlar → Private Reply — lokal outbox** ro‘yxatida ko‘rinadi va `DATA_DIR/instagram/messages.json` faylida saqlanadi. Bu umumiy Instagram inbox emas.
- **Nashr (Publish Studio):** ochiq HTTPS URL orqali `IMAGE`, `REELS` (`cover_url`, `thumb_offset`, `share_to_feed`), `STORIES` (rasm/video), `CAROUSEL` (2–10 slayd) va `VIDEO`. Video/Reels/Carousel/video Story uchun container `status_code` avtomatik kutiladi (polling). Shuningdek, **lokal qoralamalar** mavjud.
- **Rasmiy ulanish:** qo‘lda token kiritish yonida **Instagram Business Login** (`instagram_login`) va **Unified Login** (`unified_login`) uchun Meta OAuth oqimi, token muddati ko‘rsatkichi va token yangilash (auto + qo‘lda) mavjud.
- **Xavfsizlik:** barcha so‘rovlar Electron main process’da bajariladi; access token va app secret renderer state’ida saqlanmaydi. Nashr, kommentariya, javob, yashirish, o‘chirish, private reply va lokal arxivni o‘chirish kabi real o‘zgaruvchi amallar main process’dagi native Windows tasdiq oynasi bilan himoyalangan.

## Rasmiy ulanish rejimlari

`INSTAGRAM_AUTH_MODE` qiymati bilan tanlanadi (standart — `manual`):

| Rejim | Kim uchun | Kerakli sozlamalar | API host | Token va yangilash |
| --- | --- | --- | --- | --- |
| `manual` | Mavjud/qo‘lda olingan token bilan ishlash | `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_BUSINESS_ACCOUNT_ID` | `graph.facebook.com` | Qo‘lda almashtiriladi; avtomatik refresh yo‘q |
| `instagram_login` | Instagram Business Login (Facebook Page shart emas) | Instagram App ID/Secret, HTTPS redirect URI, scope’lar | `graph.instagram.com` | Long-lived token 60 kun; auto/refresh mavjud |
| `unified_login` | Unified Login (Facebook Login for Business, biznes portfeli) | Meta App ID/Secret, `config_id`, HTTPS redirect URI | `graph.facebook.com` | Konfiguratsiyaga bog‘liq; BSIT management API orqali yangilanadi |

> `manual` rejimda Instagram Login tokeni ishlamaydi: u `graph.instagram.com` va query’dagi `access_token`ni talab qiladi. Instagram Login tokeni uchun `instagram_login`, Unified Login tokeni uchun `unified_login` rejimini tanlang.

## Meta App tayyorlash (umumiy)

1. [Meta for Developers](https://developers.facebook.com/)’da **Business** turidagi app yarating yoki mavjud biznes app’ni oching. Yangi app’larda **«Manage messaging & content on Instagram»** use case’ini tanlash tavsiya etiladi.
2. **Instagram professional akkaunt** (Business yoki Creator) kerak. Oddiy shaxsiy akkaunt Graph API’da ishlamaydi.
3. **HTTPS OAuth Redirect URI** tayyorlang (siz nazorat qiladigan domen, masalan `https://example.com/instagram/callback`). U App Dashboard’dagi qiymat bilan **aynan bir xil** bo‘lishi kerak (Meta ba’zan oxiriga `/` qo‘shadi — ro‘yxatdagi aniq qiymatni ko‘chiring). Desktop ilova redirect’ni main process’da ushlaydi va lokal callback server ochmaydi; shunga qaramay Meta talab qilganidek manzil HTTPS bo‘lishi shart.
4. App Dashboard’da kerakli mahsulotni qo‘shing: **Instagram** (Instagram Login uchun) yoki **Facebook Login for Business** (Unified Login uchun).
5. Sinov uchun app Development rejimida bo‘lsa, faqat app role’iga ega shaxslar yoki taklif qilingan Instagram testerlar ulanishi mumkin. Boshqa mijozlar uchun Meta **App Review** orqali Advanced Access va app **Live** rejimi talab qiladi.
6. `INSTAGRAM_GRAPH_VERSION` standart qiymati `v22.0`; Meta hujjatlaridagi eng yangi misollar `v27.0` kabi versiyalarda bo‘lishi mumkin. Format `vXX.Y` bo‘lishi shart.

## 1) Instagram Business Login (`instagram_login`)

Bu rejim Instagram professional akkauntni Facebook Page’siz ulash imkonini beradi.

### Meta App Dashboard’da sozlash

1. App Dashboard → **Instagram** → **API setup with Instagram login** bo‘limini oching.
2. **Business login settings** ichidan **Instagram App ID** va **Instagram App Secret**’ni oling. Bu Meta App ID/Secret emas — aynan Instagram ilovasining kalitlari.
3. **OAuth redirect URIs** ro‘yxatiga HTTPS manzilni qo‘shing; u ilovadagi `INSTAGRAM_OAUTH_REDIRECT_URI` bilan aynan mos kelsin.
4. **Permissions** bo‘limida quyidagi scope’lar bo‘lishi kerak (ilova standart bo‘yicha shularni so‘raydi):
   - `instagram_business_basic`
   - `instagram_business_manage_comments`
   - `instagram_business_content_publish`
   - `instagram_business_manage_insights`
   - `instagram_business_manage_messages`
5. `INSTAGRAM_OAUTH_SCOPES` orqali ro‘yxatni o‘zgartirish mumkin (vergul yoki bo‘sh joy bilan ajratilgan, maksimal 15 ta scope).

### Texnik oqim

1. Authorize URL: `https://www.instagram.com/oauth/authorize` (`client_id`, `redirect_uri`, `response_type=code`, `scope`, `state`).
2. Authorization code → short-lived token: `POST https://api.instagram.com/oauth/access_token` (`application/x-www-form-urlencoded`: `client_id`, `client_secret`, `grant_type=authorization_code`, `redirect_uri`, `code`).
3. Short-lived → long-lived (60 kun): `GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=...&access_token=...`.
4. Akkauntni aniqlash: `GET https://graph.instagram.com/{version}/me?fields=user_id,username` (javobdagi `user_id` yoki `id` Business/Creator ID sifatida saqlanadi).
5. API so‘rovlari `https://graph.instagram.com/{version}/...` hostiga, `access_token` query parametri bilan yuboriladi.

### Token muddati va yangilash

- Long-lived token **60 kun** amal qiladi.
- Yangilash shartlari: token kamida **24 soat oldin** olingan bo‘lishi, muddati tugamagan bo‘lishi va `instagram_business_basic` ruxsati saqlangan bo‘lishi kerak. Muddati o‘tgan tokenni yangilab bo‘lmaydi — qayta OAuth qiling.
- Yangilash: `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=...`.

## 2) Unified Login (`unified_login`)

Unified Login Facebook Login for Business asosida ishlaydi va **Business Integration System User Access Token (SUAT)** beradi. Bu token biznes portfeliga tegishli bo‘lib, uni bir nechta Instagram akkaunt uchun ishlatish mumkin.

### Meta App Dashboard’da sozlash

1. App **biznes portfeliga** tegishli bo‘lishi va **Facebook Login for Business**’dan foydalanishi kerak. Aks holda **API setup with Unified login** tab’i ko‘rinmaydi.
2. App Dashboard → **Use cases → Manage messaging & content on Instagram → Customize → API setup with Unified login** bo‘limini oching.
3. **Create new configuration** qiling (yoki mos `Instagram Login Compatible` konfiguratsiyani tanlang):
   - Instagram akkaunt asset’ini qo‘shing;
   - standart konfiguratsiyada `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`, `instagram_content_publish` (va reklama ruxsatlari) bo‘ladi; **Statistika** uchun `instagram_manage_insights` qo‘shing;
   - **token yangilash** uchun `business_management` ruxsatini qo‘shing (Meta hujjatlariga ko‘ra Business Integration System User Access Token Management API shu ruxsatni talab qiladi);
   - **Redirect URL** sifatida HTTPS manzilni saqlang;
   - konfiguratsiya preview’ida **access token type** va **expiration** (muddat) ko‘rsatiladi.
4. Saqlangan konfiguratsiyaning **`config_id`** qiymatini oling (u maxfiy emas).
5. **Meta App ID** va **Meta App Secret**’dan foydalaning — Instagram App ID/Secret emas.
6. Rivojlantirish rejimida o‘z akkauntingiz bilan sinash uchun **Generate access tokens** yoki tester taklifidan foydalanish mumkin. Boshqa mijozlar uchun App Review (Advanced Access) va Live mode kerak.

### Texnik oqim

1. Authorize URL: `https://www.facebook.com/dialog/oauth` (`client_id`, `config_id`, `redirect_uri`, `response_type=code`, `display=popup`, `prompt=login`, `state`).
2. Code → token: `GET https://graph.facebook.com/{version}/oauth/access_token` (`client_id`, `client_secret`, `redirect_uri`, `code`).
3. Biznes va system user ID: `GET /me?fields=client_business_id,id` (`id` — app-scoped system user ID).
4. Instagram akkauntlar: `GET /me/assigned_instagram_accounts?fields=id,username&limit=50`.
5. Akkaunt tanlash: agar avval saqlangan Business/Creator ID ro‘yxatda bo‘lsa o‘sha olinadi, aks holda birinchisi. Bitta token biznes portfelidagi barcha ulangan akkauntlarga amal qiladi; boshqa akkauntga o‘tish uchun uning ID’sini Business/Creator ID maydoniga yozib saqlang.
6. API so‘rovlari `https://graph.facebook.com/{version}/{ig-account-id}/...` ko‘rinishida yuboriladi.

### Token muddati va yangilash

- Token muddati tanlangan konfiguratsiyaga bog‘liq (App Dashboard preview’ida ko‘rinadi). Agar OAuth javobida `expires_in` bo‘lmasa, `INSTAGRAM_TOKEN_EXPIRES_AT` bo‘sh qoladi va avtomatik yangilash ishga tushmaydi (masalan, “never expire” konfiguratsiya).
- Yangilash: `POST https://graph.facebook.com/{version}/{client_business_id}/system_user_access_tokens` query parametrlari bilan:
  - `set_token_expires_in_60_days=true` — yangi token 60 kunlik bo‘lishi uchun;
  - `system_user_id` — `/me` dan olingan app-scoped system user ID;
  - `appsecret_proof` — `HMAC-SHA256(app_secret, access_token)`;
  - `access_token` — mavjud SUAT.
- **Muhim:** `fetch_only=true` yuborilmaydi. Meta hujjatlarida `fetch_only=true` mavjud tokenni faqat o‘qish (read-only) uchun, `set_token_expires_in_60_days=true` esa **yangi token yaratilganda** 60 kunlik muddat berish uchun. Yangilash uchun token yaratilishi kerak, shuning uchun faqat `set_token_expires_in_60_days=true` yuboriladi. Javobda `expires_in` bo‘lmasa, ilova so‘ralgan 60 kunlik muddatni qabul qiladi.
- Token mijoz biznes portfelidan app’ni olib tashlasa yoki akkaunt boshqa portfelga ko‘chsa ishlamay qoladi; bunday holatda qayta urinishni to‘xtatib, foydalanuvchini qayta OAuth qilishga undash kerak.

## 3) Qo‘lda rejim (`manual`)

- Mavjud token formasi saqlanib qolgan: rejim `manual` bo‘lganda `INSTAGRAM_ACCESS_TOKEN` va `INSTAGRAM_BUSINESS_ACCOUNT_ID` qo‘lda kiritiladi.
- API hosti `graph.facebook.com`; token query o‘rniga `Authorization: Bearer` sarlavhasi bilan yuboriladi (`instagram_login` rejimida esa `graph.instagram.com` + `access_token` query).
- Bu rejimda token refresh yo‘q; yangilash uchun yangi token kiritiladi.

## Desktop ilovada ulanish

1. **Instagram → API sozlamalari** bo‘limini oching.
2. **Rasmiy ulanish rejimi**ni tanlang: `Instagram Business Login`, `Unified Login` yoki `Qo‘lda access token`.
3. Kerakli maydonlarni to‘ldiring:
   - **Access token** (maxfiy; OAuth uni avtomatik to‘ldiradi yoki qo‘lda kiritiladi);
   - **Business / Creator ID** (OAuth avtomatik topadi);
   - **App ID**, **App Secret** (maxfiy), **OAuth Redirect URI (HTTPS)**;
   - Unified Login uchun **config_id**;
   - **Graph versiyasi** (standart `v22.0`) va ixtiyoriy **Instagram Login scope’lari**.
4. **«Meta orqali rasmiy ulash»** tugmasi:
   - avval joriy forma qiymatlari `.env` ga saqlanadi (bo‘sh maxfiy maydonlar eski qiymatni saqlaydi);
   - keyin alohida izolyatsiyalangan OAuth oynasida Meta login sahifasi ochiladi;
   - foydalanuvchi login/ruxsatni Meta sahifasida tugatadi (parol/2FA faqat Meta sahifasiga kiritiladi);
   - redirect URL main process’da ushlanadi, `state` CSRF tekshiruvi bajariladi;
   - code → token almashinuvi va akkaunt ma’lumotlarini olish faqat main process’da bo‘ladi;
   - muvaffaqiyatdan keyin token, akkaunt ID, expiry va kerak bo‘lsa `client_business_id`/`system_user_id` `.env` ga yoziladi, renderer’ga faqat rejim, username, akkaunt ID, akkauntlar ro‘yxati va expiry qaytadi;
   - so‘ng `instagram:verify` orqali ulanish jonli tekshiriladi.
5. **«Saqlash va tekshirish»** qo‘lda kiritilgan sozlamalarni saqlaydi va tekshiradi.
6. Token muddati yaqinlashganda **«Tokenni yangilash»** tugmasi (agar `canRefresh` bo‘lsa) yoki main process’dagi avtomatik yangilash ishlaydi.
7. OAuth bekor qilinsa yoki xato bo‘lsa, sozlash oynasi ochiq qoladi va xabar ko‘rsatiladi.

### OAuth xavfsizligi

- OAuth oynasi alohida `BrowserWindow`: `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`, `partition: 'persist:instagram-oauth'`, **preload’siz**.
- Faqat HTTPS navigatsiya/popup’ga ruxsat; boshqa protokol yoki timeout (5 daqiqa) oynani xato bilan yopadi.
- Redirect URL’dan faqat `code`, `state`, `error`/`error_description` o‘qiladi; `state` main process’da yaratilgan 48 hex belgili tasodifiy qiymat bilan solishtiriladi.
- Token, App Secret va `appsecret_proof` renderer’ga qaytmaydi, logga yozilmaydi; `publicError` xato matnlaridan maxfiy qiymatlar va `access_token=`, `client_secret=`, `appsecret_proof=`, `Bearer ...` qismlarini `[redacted]` bilan almashtiradi.
- Renderer forma draftida `type="password"` maydonlar (access token, app secret) saqlanmaydi; OAuth/saqlashdan keyin ular tozalanadi.
- `.env` yozish faqat main process’dagi allowlist tekshiruvi orqali amalga oshiriladi. Bo‘sh maxfiy qiymat eski qiymatni saqlaydi; `INSTAGRAM_TOKEN_EXPIRES_AT` kabi ochiq metadata kalitini bo‘sh qilib tozalash mumkin.

## Muhit o‘zgaruvchilari

| Kalit | Maxfiy? | Tavsif |
| --- | --- | --- |
| `INSTAGRAM_AUTH_MODE` | yo‘q | `manual` (standart), `instagram_login`, `unified_login` |
| `INSTAGRAM_ACCESS_TOKEN` | **ha** | Access token (OAuth avtomatik yozadi yoki qo‘lda kiritiladi) |
| `INSTAGRAM_BUSINESS_ACCOUNT_ID` | yo‘q | Instagram Business/Creator akkaunt ID (eski `INSTAGRAM_USER_ID` ham fallback sifatida o‘qiladi) |
| `INSTAGRAM_APP_ID` | yo‘q | Meta App ID yoki Instagram App ID |
| `INSTAGRAM_APP_SECRET` | **ha** | Meta App Secret yoki Instagram App Secret |
| `INSTAGRAM_OAUTH_REDIRECT_URI` | yo‘q | Meta Dashboard’dagi HTTPS redirect URI bilan aynan mos manzil |
| `INSTAGRAM_CONFIG_ID` | yo‘q | Unified Login (Facebook Login for Business) `config_id` |
| `INSTAGRAM_OAUTH_SCOPES` | yo‘q | Ixtiyoriy: Instagram Login scope’lari (vergul/bo‘sh joy bilan) |
| `INSTAGRAM_GRAPH_VERSION` | yo‘q | Graph API versiyasi, standart `v22.0` |
| `INSTAGRAM_CLIENT_BUSINESS_ID` | yo‘q | Unified Login: mijoz biznes portfeli ID (OAuth avtomatik) |
| `INSTAGRAM_SYSTEM_USER_ID` | yo‘q | Unified Login: app-scoped system user ID (OAuth avtomatik) |
| `INSTAGRAM_TOKEN_EXPIRES_AT` | yo‘q | Token muddati (ISO sana; OAuth/refresh avtomatik) |
| `INSTAGRAM_TOKEN_UPDATED_AT` | yo‘q | Token olingan/yangilangan vaqt (ISO sana; 24 soatlik refresh chegarasi uchun) |

## Avtomatik va qo‘lda token yangilash

- **Avtomatik:** har bir Instagram API amali oldidan main process `maybeRefreshInstagramToken` ni chaqiradi. U quyidagi shartlarda ishlaydi:
  - token mavjud va rejim refresh’ni qo‘llab-quvvatlaydi (`instagram_login` yoki `unified_login` + App Secret + `client_business_id` + `system_user_id`);
  - `INSTAGRAM_TOKEN_EXPIRES_AT` mavjud va muddati **7 kun yoki kamroq** qolgan, lekin hali tugamagan;
  - `INSTAGRAM_TOKEN_UPDATED_AT` bo‘yicha token kamida **24 soat** oldin olingan (agar vaqt yozuvi bo‘lmasa, cheklov qo‘llanmaydi).
- Avtomatik refresh muvaffaqiyatsiz bo‘lsa, xato logga qisqartirilgan/redaksiya qilingan holda yoziladi va asosiy amal eski token bilan davom etadi. Ketma-ket urinishlar orasida **10 daqiqa** kutish (`INSTAGRAM_REFRESH_RETRY_MS`) mavjud.
- **Qo‘lda:** sozlash oynasidagi **«Tokenni yangilash»** tugmasi `instagram:refreshToken` IPC’ni chaqiradi. Muvaffaqiyatli yangilashdan keyin token, expiry va `tokenUpdatedAt` `.env` ga yoziladi.
- `manual` rejimda refresh endpointi chaqirilmaydi va tugma ko‘rinmaydi.
- Refresh muvaffaqiyatli bo‘lsa ham, Instagram Login’da token 24 soatdan oldin bo‘lsa API rad etishi mumkin — bu holatda xato qaytadi va eski token ishlatilishda davom etadi.

## Lokal media arxivi va oflayn ko‘rish

- Media, profil rasmi, carousel slaydi va story’lar faqat foydalanuvchi bosganda oqimli (streaming) diskga yuklanadi. Avtomatik CDN yuklash bajarilmaydi.
- Har bir fayl uchun **500 MB**, jami arxiv uchun **2 GB** xavfsizlik chegarasi bor. Parallel yozuvlar navbatlanadi (unique temp/part fayllari), almashtirilgan eski fayllar tozalanadi.
- **Arxiv** API ulanmasdan ham oflayn ishlaydi: qidiruv, filtr, xotira indikatori, **«IG’da tugagan / topilmadi»** belgisi (o‘z post/story’ingiz keyinchalik o‘chsa yoki 24 soatdan keyin tugasa ham lokal nusxa saqlanadi), papkada ko‘rsatish, yuklab olish va lokal o‘chirish.
- Instagram uchun alohida `igmedia://m/<32-hex-key>` protokoli faqat `DATA_DIR/instagram/archive.json` da ro‘yxatdan o‘tgan fayllarni ochadi.
- SSRF himoyasi: lokal/xususiy IP manzillarga (`localhost`, `127.*`, `10.*`, `172.16-31.*`, `192.168.*`, `::1` va b.) va HTTPS bo‘lmagan redirect’larga yuklash rad etiladi.

## Rasmiy API cheklovi (Honista bilan farq)

- **Umumiy shaxsiy DM inbox/outbox**, **bir martalik xabarlarni chetlab saqlash**, **o‘qilgan belgisini yashirish (ghost mode)**, **boshqalarning o‘chirilgan DM xabarlarini tiklash** va **Instagram audio/video qo‘ng‘iroqlari** uchun bu ilovada funksiya yo‘q. Meta’ning Instagram Messaging API’si professional akkaunt suhbatlari uchun mavjud, ammo u webhook, ruxsatlar va 24 soatlik javob oynasi kabi qoidalar bilan ishlaydi; ushbu desktop ilovada umumiy inbox emas, faqat **Private Reply** oqimi qo‘shilgan.
- **Private Reply** faqat professional akkaunt post/reel/story/live/reklama postiga yozilgan kommentariyaga, kommentariya yaratilganidan keyin **7 kun ichida** va **bitta kommentariyaga bitta marta** yuboriladi. `instagram_business_manage_messages` (Unified Login’da `instagram_manage_messages`) ruxsati kerak. Real vaqtda kommentariya/xabar hodisalarini olish uchun Meta webhook’lari alohida serverda sozlanadi; bu ilova o‘zi webhook server emas.
- **Reels-specific effektlar va audio kutubxonasi** faqat mobil ilovaga xos.
- **Lokal Windows faylini publishing uchun bevosita yuborib bo‘lmaydi** — ochiq HTTPS URL kerak.
- **Stories arxivi** faqat hozir faol (24 soatlik) story’larni olish imkonini beradi; muddati o‘tgan story’ni Instagram’dan qayta yuklab bo‘lmaydi, lekin oldin saqlangan lokal nusxa arxivda qoladi.
- **O‘chirilgan media**: Instagram’dan o‘chirilgan post/media Graph API’da mavjud bo‘lmaydi; faqat avval arxivlangan lokal nusxa qoladi.
- Norasmiy/private Instagram API, cookie/scraping yoki Honista APK ichidagi cheklovni chetlab o‘tuvchi mexanizmlar qo‘shilmagan.

## Nosozliklarni tashxislash

| Muammo | Sabab / yechim |
| --- | --- |
| «OAuth uchun ... rejimini tanlang» | `INSTAGRAM_AUTH_MODE` hali `manual`; sozlashda `instagram_login` yoki `unified_login` ni tanlang |
| `OAuth state mos kelmadi` | Oyna eski sessiya yoki qayta urinish natijasi; qayta urinib ko‘ring |
| Redirect URI xatosi | `INSTAGRAM_OAUTH_REDIRECT_URI` App Dashboard’dagi HTTPS qiymat bilan aynan bir xil emas (oxiridagi `/` ga ham e’tibor bering) |
| Unified Login tab’i yo‘q | App biznes portfeliga tegishli emas yoki Facebook Login for Business’ga o‘tmagan |
| Unified Login’da akkaunt topilmadi | Konfiguratsiyada Instagram akkaunt asset’i ulashilmagan yoki login qilgan foydalanuvchida ruxsat yo‘q |
| `Insufficient permissions` / 403 | Konfiguratsiya/scope’da kerakli ruxsat yo‘q yoki app’da Advanced Access/App Review yo‘q; tashqi mijozlar uchun app Live bo‘lishi kerak |
| Token muddati tugagan | OAuth orqali qayta ulaning; muddati o‘tgan Instagram Login tokenini refresh qilib bo‘lmaydi |
| Unified Login refresh ishlamadi | Konfiguratsiyada `business_management` yo‘q, `client_business_id`/`system_user_id` saqlanmagan yoki token bekor qilingan |
| `Graph versiyasi noto‘g‘ri` | `INSTAGRAM_GRAPH_VERSION` `v22.0` kabi `vXX.Y` formatida bo‘lsin |
| Private reply «allaqachon yuborilgan» | Lokal outbox’da shu kommentariyaga javob bor; Meta ham bitta kommentariyaga bitta private reply ruxsat beradi |
| Avtomatik refresh logda xato | Xato redaksiya qilingan; eski token bilan davom etiladi. 10 daqiqadan keyin qayta urinadi yoki OAuth qayta ulanadi |
| Publish xatosi | Ochiq HTTPS media URL kerak; video/Reels/Carousel container tayyor bo‘lishi kutiladi |

## Sinovlar

```bash
node --check app/instagram-service.js
node --check app/instagram-oauth.js
node --check app/main.js
node --check app/preload.js
node --check app/renderer/instagram.js
node app/instagram-service.test.js
node app/instagram-oauth.test.js
node app/instagram-config.test.js
node app/instagram-renderer.test.js
node app/media-protocol.test.js
node app/env-access.test.js
node app/ipc-trust.test.js
```

Testlar mock `fetch` va fake `BrowserWindow` bilan ishlaydi; real Meta akkaunt, App ID/Secret yoki tarmoq ulanishi talab qilinmaydi. Haqiqiy akkaunt faqat foydalanuvchi Meta App sozlamalarini kiritib OAuth oynasida login qilgandan keyin ulanadi.

# Telegram Live va agent hisobi — upgrade rejasi

Status: Live core, Media Studio, Stories, setup account linking va admin approval implementatsiyasi mock/test darajasida tayyor. Haqiqiy Telegram akkaunti, ishlab chiqarish admin paneli va yangi release opt-in tekshiruvi hali alohida talab qilinadi.  
Maqsad: Makhsudov AI Agent ichidagi Telegram Live bo'limini rasmiy Telegram API va foydalanuvchi real ehtiyojlariga mos, xavfsiz va bosqichma-bosqich professional darajada rivojlantirish.

## Implementatsiya holati (hozirgi o'zgartirish)

- `bot/call/live_actions.py` + sidecar `/live`: allowlist, peer/message validation, relay confinement, scheduled send, text/media/reply, forward/copy, edit/delete, reaction, poll, contact, location, pin/unpin.
- `bot/lib/call.js` + `bot/lib/panel.js`: Node ko'prigi va autentifikatsiya qilingan panel `/api/live` yo'li. Desktop proxy faqat `/api/live` ga ruxsat beradi; `/api/live-request` unga kirmaydi. Desktop confirmation Electron main process'da yaratilgan va runtime data faylida saqlanadigan alohida token bilan tekshiriladi.
- `app/renderer/account-chat.js`: dialog/history, attachment, reply, forward/copy, edit/delete, reaction, poll, contact, location, pin/unpin va scheduled message forms; har bir side effect oldidan ✅ confirmation.
- `app/renderer/media-studio.js`: lokal canvas media editor (rotate/crop/draw/text/blur/emoji), staged preview va release; avtomatik Telegramga nashr etmaydi.
- `bot/call/live_actions.py`: Stories list/views/create/edit/delete/repost/reaction; own-account va privacy/noforwards cheklovlari bilan.
- `app/account-files.js` + Electron IPC: faylni foydalanuvchi tanlagandan keyin faqat `tmp/relay` ga ko'chirish va release qilish; 50 MB limit, symlink/hard-link/realpath cheklari.
- `bot/bot.js` + `bot/lib/live-approval.js` + `shared/live-actions.json`: bir xil action allowlist, metadata-only admin so'rovi, action + payload hash bilan imzolangan bir martalik TTL token. Handler'ni bajarishdan oldin consume atomar bandlaydi; natija faqat bandlangan so'rovga yoziladi. Request/consume/result uchun per-instance rate limit bor. Admin bo'lmasa advanced amal fail-closed.
- Setup QR login: fon/Electron rejimida input va 2FA so'ralmaydi, QR URL/stdout/log'ga chiqarilmaydi.
- Fokusli va to'liq testlar: Python Live actions/Stories/setup, bot rejimlari (149/149), admin/cloud approval, activity/proxy, account-files va Media Studio.

Haqiqiy Telegram akkaunti, QR login va production admin-enabled bot integratsiyasi bu environment'da sinalmagan. Media Studio va Stories kodi mavjud, ammo real account'da har bir raw Telegram method opt-in testdan o'tishi shart; «ishlayapti» deb yolg'on natija berilmaydi. Electron NSIS build va ASAR/unpacked content tekshiruvi o'tdi; yangi versiyali release hali chiqarilmagan.

## 1. Tadqiqot natijalari

### Rasmiy Telegram Bot API

Rasmiy manbalar: https://core.telegram.org/bots/api va https://core.telegram.org/methods

Bot API bot tokeni bilan ishlaydi. U to'liq Telegram official ilovasi emas; botning ruxsati, maxfiylik qoidalari va FloodWait cheklovi bor.

Bot API'da mavjud muhim imkoniyatlar:

- matn, formatlash, reply, quote, inline/reply keyboard;
- `sendPhoto`, `sendVideo`, `sendAnimation`, `sendVoice`, `sendVideoNote`, `sendAudio`, `sendDocument`, `sendSticker`;
- `sendMediaGroup` (album), `sendLocation`, `sendVenue`, `sendContact`, `sendPoll`;
- `forwardMessage`, `forwardMessages`, `copyMessage`, `copyMessages`;
- `editMessageText`, `editMessageCaption`, `editMessageMedia`, `deleteMessage`, `deleteMessages`;
- `setMessageReaction`, `pinChatMessage`, `unpinChatMessage`;
- scheduled messaging va chat/media uchun tegishli parametrlar;
- `postStory`, `repostStory`, `editStory`, `deleteStory` — faqat tegishli **business connection** va story content talablari bilan.

Muhim chegaralar:

- Bot API ixtiyoriy user account-ni to'liq boshqarmaydi; barcha chat, kontakt, story, call va UI funksiyalarini bermaydi.
- Story metodi business connection talab qiladi; oddiy bot tokeni bilan har qanday user story chiqarmaslik kerak.
- Bot API call qilish uchun to'liq user-account call pipeline bermaydi. Hozirgi PyTgCalls sidecar alohida user account orqali ishlaydi.
- Telegram maxfiylik, noforwards, privacy va FloodWait qoidalari aylanib o'tilmasligi kerak.

### MTProto / Telethon / sidecar

Rasmiy MTProto methods: https://core.telegram.org/methods  
Lokal Telethon versiyasi: 1.46.0.

Foydalanuvchi akkaunti uchun MTProto orqali quyidagi imkoniyatlar real API darajasida mavjud:

- dialoglar, message history, media download/upload;
- `messages.sendMedia`, `messages.sendMessage`, `messages.forwardMessages`;
- reply, edit, delete, pin, scheduled send, reactions, polls, contacts, locations;
- `stories.sendStory`, `stories.editStory`, `stories.deleteStories`, `stories.getPeerStories`, `stories.getAllStories`, `stories.getStoriesViews`, `stories.sendReaction`, `stories.startLive` va boshqa raw story methods;
- `phone.*` call methods; jonli call uchun PyTgCalls/FFmpeg integratsiyasi kerak.

Sidecar'da hozir `/send`, `/edit`, `/live`, `/inbox`, `/dialogs`, `/read`, `/call`, `/hangup` yo'llari bor. Yangi funksiyalar shu autentifikatsiya qilingan lokal ko'prik orqali, fail-closed permission modeli bilan qo'shiladi.

### Uchinchi tomon ilovalar

- **Cherrygram** — rasmiy Telegram Android ilovasining norasmiy forki; README va repo asosan UI/customization va fork одржimiga qaraydi. To'g'ridan-to'g'ri kod ko'chirilmaydi.
- **Plus Messenger** — norasmiy Android client; README'da theme, audio sharing va phone-number UI privacy funksiyalari ko'rsatilgan.
- **HelixGram / Mercurygram** — media editor, crop/filter, export, AI compose, chat notes, translation va boshqa power-user funksiyalarini o'z ichiga oladi. Ba'zi funksiyalar maxfiylik/noforwards qoidalarini aylanib o'tishni taklif qiladi; ular bu upgrade'ga kirmaydi.
- **Telegraph, Aka Messenger, Haikugram** — so'rovda sanalgan nomlar bo'yicha aniq, zamonaviy va rasmiy Telegram-client repo/site topilmadi. Haikugram nomiga GitHub'da Telegram client emas, boshqa loyihalar chiqdi. Bu nomlar bo'yicha funksiyalar tahmin qilinmaydi; aniq link olsa, keying bosqichda alohida tekshiriladi.

Xulosa: uchinchi tomon ilovalarning foydali UI/UX va lokal media-editing g'oyalari olinadi, ammo ularning kodi, DRM/noforwards aylanmasi yoki maxfiylik yengilligi ko'chirilmaydi.

## 2. Target arxitektura

### A. Telegram Live

Bitta desktop bo'limda quyidagi bo'limlar:

1. **Chats** — dialog search, history, new chat, attachment, reply, forward/copy, edit/delete, reactions, poll, pin, scheduled message.
2. **Media Studio** — photo/video/voice/audio/document, album, crop, rotate, draw, blur, text, sticker, EXIF/GPS tozalash, lokal preview va confirmation.
3. **Stories** — story list/view, create/edit/delete, repost va views; faqat API va akkaunt ruxsati yetgan actions.
4. **Calls** — mavjud PyTgCalls pipeline, call status, permission va audio controls.
5. **Requests** — admin approval holati va audit.

Har bir destructive yoki tashqi ta'sir done action oldidan explicitly confirmation so'raladi. Message text, media va session faqat localhost sidecar'da qoladi; admin'ga default holda hech qanday xabar yuborilmaydi.

### B. Setup'da agent Telegram hisobi

Sozlash ustasiga quyidagi qadam qo'shiladi:

- «Telegram agent hisobini ulash» — QR/code orqali `setup_call.py` pipeline;
- API ID/hash renderer'ga berilmaydi, faqat lokal main/process va sidecar'da saqlanadi;
- «Tekshirish» tugmasi sidecar health/account identity ni ko'rsatadi;
- «Keyinroq» va «O'chirish/qayta ulash» variantlari bor;
- setup tugashida bot tokeni, owner ID va agent account holati alohida ko'rinadi.

### C. Admin panel va ruxsat so'rovlari

Hozirgi `server/admin` panelining instances, licenses, jobs va telemetry infrastrukturasiga mos:

- yangi `live_requests` ma'lumot modeli: request id, instance/license, action type, sanitized target label, created/expires/status;
- agent account linked status va Live usage counters (faqat sonlar);
- admin panelda pending request, approve/deny, request history;
- admin approval bir marta ishlatiladigan, TTL'li signed token orqali lokal bot'ga qaytadi;
- default fail-closed: admin response bo'lmasa action bajarilmaydi;
- rate limit, request expiry, replay protection, audit log;
- admin'ga message body, media, contacts, API hash, bot token, session yoki raw private chat content yuborilmaydi. Faqat foydalanuvchi rozilik bersa sanitized label va action metadata.

## 3. Bosqichlar

### 0 — Safety foundation

- action allowlist, schema validation, peer/target validation;
- file type/size limits, relay directory confinement;
- per-action confirmation and audit events;
- unit tests for authorization, expiry, replay, file safety.

### 1 — Setup + admin request foundation

- setup wizard account-link step and health check;
- admin request create/poll/approve/deny APIs and panel UI;
- local approval broker with one-time TTL token;
- tests: `node server/admin/test.js`, focused setup/admin tests.

### 2 — Live core chat

**Implementatsiya va mock testlari tugadi:** text/media/reply/forward/copy/edit/delete/reactions/poll/contact/location/pin/unpin/scheduled actions, desktop forms va confirmation.

- text/media/reply/forward/copy/edit/delete/reactions/poll/pin/scheduled actions;
- dialog/history UI improvements and confirmation cards;
- sidecar endpoints and Node bridge methods;
- mocked Telegram/sidecar tests plus real-account opt-in test.

### 3 — Media Studio

**Lokal editor implementatsiyasi mavjud; real account nashr testlari opt-in:**

- local image editor (canvas): crop, rotate, draw, blur, text, sticker;
- video/audio recording and FFmpeg conversion;
- albums and safe attachment upload;
- EXIF/GPS stripping where technically supported;
- preview before sending; no automatic publication.

Hozircha lokal canvas editor tayyor; video/audio recording, albums va EXIF/GPS stripping target bosqichda va ular implementatsiya qilingan deb hisoblanmaydi.

### 4 — Stories

**MTProto sidecar actions implementatsiyasi va mocked testlari mavjud; real account testlari opt-in:**

- distinguish Bot API business stories from MTProto user stories;
- list/view/create/edit/delete/repost/views where permitted;
- explicit story confirmation and privacy checks;
- unsupported cases return clear Uzbek errors, not fake success.

### 5 — Advanced safe features

- live location, contacts, folders/themes, translation and consent-based chat export;
- third-party-inspired UI polish and AI compose assistant;
- call/recording controls only with existing permission model.

### 6 — Verification and release

- focused tests, full bot tests, admin/cloud tests, Python tests;
- Electron build and ASAR content check;
- update manifest, ZIP integrity and remote hash verification;
- release only after all required checks pass.

## 3a. Joriy verifikatsiya natijasi

- `node bot/test/run-test.js` — **149/149**.
- `node server/cloud/test.js` — **22/22**; `node server/admin/live-test.js` — muvaffaqiyatli (rate limit ham tekshirildi).
- Python discovery — **23 test, 3 optional Telethon skip**; sidecar venv'da Live/Stories/setup — **16/16**.
- `npm run build:win` — NSIS build muvaffaqiyatli; ASAR renderer fayllari va unpacked bot/shared fayllari tekshirildi.
- Haqiqiy Telegram akkaunti, production Cloudflare/D1 va GitHub release bu environment'da qilinmadi.

## 4. Non-goals / xavfsizlik

- noforwards, screenshot protection, privacy yoki DRM aylanmasi;
- başqalarning akkaunti yoki roziliksiz automation;
- mass messaging/spam, hidden vault yoki maxfiylik bypass;
- uchinchi tomon proprietary kodini to'g'ridan-to'g'ri nusxalash;
- admin'ga xabar/media/session/API kalitlarini avtomatik yuborish;
- unsupported feature uchun «ishladi» deb yolg'on natija ko'rsatish.

## 5. Qabul mezonlari

Har bir funksiya uchun:

1. rasmiy API yoki sidecar capabilities tekshiriladi;
2. allowlist/confirmation/audit mavjud;
3. mocked test va mumkin bo'lsa real Telegram opt-in testi o'tadi;
4. xatolikda aniq o'zbekcha xabar chiqadi;
5. eski bot, call, voice va account chat funksiyalari buzilmaydi.

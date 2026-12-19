# Telegram qo'ng'irog'i (eksperimental)

**Eng oson yo'l:** ildizdagi **`SOZLASH-QONGIROQ.bat`** ni oching, so'ralganda kalitlarni kiriting. U quyidagi 1-7 qadamlarni o'zi bajaradi (kalitlarni `.env` ga yozadi, paketlarni o'rnatadi, akkauntga kiritadi, botni qayta ishga tushiradi, sidecar'ni yoqadi). Pastdagi qo'lda sozlash faqat muammo bo'lsa kerak.

**Holat: Node tomoni (ko'prik, STT → miya → TTS), wizard va VAD avtomatik sinovdan o'tgan. Python sidecar o'rnatilgan py-tgcalls 3.0.0 manba kodi bo'yicha yozilgan va `--selftest` API mosligini tasdiqlaydi, lekin HAQIQIY Telegram qo'ng'irog'i bilan SINALMAGAN** (men sizning akkauntlaringizsiz sinay olmayman). Birinchi qo'ng'iroqda sozlash kerak bo'lishi mumkin; muammo bo'lsa `bot/logs/sidecar.log` va botdagi «⚙️ Sozlamalar → 🧰 Asboblar → 📜 Log» natijasini yuboring.

## Nima uchun alohida akkaunt kerak
Telegram **Bot API qo'ng'iroq qila olmaydi**. Qo'ng'iroq faqat oddiy foydalanuvchi akkauntidan (MTProto) bo'ladi. Shuning uchun sidecar ALOHIDA bir Telegram akkaunt (ikkinchi raqam) bilan kiradi va **sizga** (OWNER_ID) qo'ng'iroq qiladi.

Xavflar: Telegram avtomatlashtirilgan akkauntlarni cheklashi mumkin (asosiy akkauntingizdan foydalanmang). Sessiya fayli (`kibriddin_call.session`) akkauntga to'liq kirish beradi: hech kimga bermang.

## Sozlash
1. https://my.telegram.org → *API development tools* → `api_id` va `api_hash` oling (qo'ng'iroq akkaunti bilan).
2. `bot/.env` ga yozing:
   ```
   CALL_ENABLED=1
   TG_API_ID=1234567
   TG_API_HASH=abcdef...
   GEMINI_API_KEY=...          # qo'ng'iroq miyasi uchun tavsiya (bepul kalit: aistudio.google.com/apikey)
   ```
   (`CALL_SECRET` bot birinchi ishga tushganda o'zi yaratiladi.)
3. Python paketlari (alohida venv tavsiya etiladi):
   ```
   python -m venv bot\call\.venv
   bot\call\.venv\Scripts\pip install -r bot\call\requirements.txt
   ```
4. Moslik tekshiruvi: `bot\call\.venv\Scripts\python bot\call\sidecar.py --selftest`
5. Bir marta kirish: `bot\call\.venv\Scripts\python bot\call\setup_call.py` (telefon raqami va Telegram kodi)
6. Botni ishga tushiring: bot sidecar'ni o'zi yashirin yoqadi (`bot\call\run-sidecar.ps1`: bitta nusxa, qulasa qayta yoqiladi), har 30 soniyada tekshiradi va «📞 Qo'ng'iroq» bosilganda kerak bo'lsa yoqib, tayyor bo'lishini kutadi. Muammoni ko'rish uchun qo'lda: `bot\call\.venv\Scripts\python bot\call\sidecar.py`
7. Telegramda botdagi **📞 Qo'ng'iroq** tugmasini bosing, qo'ng'iroqni qabul qiling. Tugatish: **📵 Uzish** tugmasi yoki "xayr" deng.

## Qanday ishlaydi
```
siz ──ovoz──> Telegram ──> sidecar (VAD: gap tugadi) ──WAV──> bot ko'prigi (127.0.0.1:8790 /turn)
                                                          STT (groq/gemini/elevenlabs)
                                                          miya (Gemini API yoki suhbat agenti)
                                                          TTS (uz-UZ-Madina/Sardor)
siz <──ovoz── Telegram <── sidecar <──PCM 48 kHz── bot
```
Ko'prik faqat `127.0.0.1` da va `x-call-secret` bilan ishlaydi. Qo'ng'iroq davomiyligi `CALL_MAX_MIN` (15) bilan, gaplar soni `CALL_MAX_TURNS` bilan cheklangan. Suhbatda "jamoaga topshir" degan ish so'ralsa, miya `TASK:` beradi va bot uni Kibriddinga topshiradi.

## Ikki tomonlama qo'ng'iroq
- **Siz agentga qo'ng'iroq qilasiz:** Telegramda sidecar akkauntiga (qo'ng'iroq akkaunti, ikkinchi raqam) qo'ng'iroq qiling. Sidecar egasi (`OWNER_ID`) ni avtomatik oladi, salomlashadi va suhbatlashadi. Boshqalar uchun `GHOST_AUTO_CALL=1` va `GHOST_CALL_MODE=known` (saqlangan kontaktlar) yoki `all` kerak; ruxsat bo'lmasa egasiga sabab xabarlanadi. Bot'ning o'ziga qo'ng'iroq qilib bo'lmaydi (Telegram botlarga qo'ng'iroqni ruxsat etmaydi), shuning uchun akkaunt kerak.
- **Agent sizga qo'ng'iroq qiladi:** ish davomida statistika, ma'lumot yoki vazifani aniqlashtirish kerak bo'lsa, agent hisobot oxiriga `CALL: <savol>` qatorini yozadi. Bot sizga qo'ng'iroq qiladi, salomlashishda savolni o'zi aytadi, javobingizni tinglaydi, minnatdorchilik bildirib xayrlashadi va javobingizni ishni davom ettirish uchun jamoaga qaytaradi. Javob bermasangiz savol Telegramga matn bo'lib keladi. Ketma-ket qo'ng'iroqlar orasi kamida `CALL_REDIAL_MIN` (10) daqiqa. Sinash: botga `/qongiroq Qaysi shaharda yashaysiz?`

## Agent akkountini avtonom boshqarish

- Kiruvchi xabarlar avval egasiga hisobot sifatida boradi. `GHOST_AUTO_REPLY=off` faqat hisobot, `confirm` (standart) AI javobni ✅ tasdiq bilan, `auto` esa shaxsiy chatlarda avtomatik javob yuboradi.
- `auto` rejimida deduplikatsiya va rate-limit bor: bir xil xabar qayta javob bermaydi, bir kontaktga 30 soniya (sozlash mumkin) va jami daqiqada 5 taga limit qo'yiladi.
- `GHOST_AUTO_CALL=1` bo'lmaguncha egasi emas kontaklarga qo'ng'iroq qilinmaydi. `known` rejimida kontaktlar lokal `telegram-automation.json` ro'yxatida bo'lishi kerak; `all` rejimi barcha Telegram ID'lari ga ruxsat beradi.
- `GHOST_AI_CONTEXT=1` bo'lgandagina AI ga so'nggi chat konteksti yuboriladi. Standart o'chiq; xabarlar, kontaktlar va sirlar AIga avtomatik yubormaymiz.
- Telegramda **👻 Kuzatuv** menyusidagi tugmalar `/kuzatuv` orqali `auto_reply`, `auto_call`, `call_mode`, `ai_context` va `voice_reply` ni o'zgartiradi. Ovozli avtomatik javob sidecar'ning təhlükəsiz `tmp/relay` papkasi orqali yuboriladi.

## Qo'ng'iroq ulanmasa (xatolar)
- `UserPrivacyRestricted`: Telegram → Settings → Privacy and Security → **Calls** → «Always allow» ga qo'ng'iroq akkauntini qo'shing (yoki uni kontaktga saqlang). Bu Telegram sozlamasi, kod xatosi emas.
- `DH_G_A_HASH_INVALID`: py-tgcalls oldingi muvaffaqiyatsiz urinishdan eski kalit holatini qoldirar edi (isbotlangan: shunda ntgcalls 32 bayt hash o'rniga 255 bayt qaytaradi). Sidecar endi har urinishdan oldin va keyin holatni tozalaydi.
- `TelegramServerError`: chaqiruv ulanishdan oldin rad etilgan/uzilgan yoki UDP ulanish o'rnatilmagan. Tarmoq/VPN/Firewall'ni tekshiring; internet uzilib-ulansa (WinError 1236) sidecar o'zi qayta ishga tushadi.
- Tashxis: sidecar to'xtatilgan holda `.venv\Scripts\python diag_call.py` (xavfsiz) yoki `--ring` (haqiqiy so'rov, telefon jiringlaydi).

## Ovoz sifati
- Bot ovozi 48 kHz mono PCM → **WAV fayl** → `calls.play(fayl)`: ffmpeg to'g'ri tezlik va kanalga o'tkazadi (avvalgi xom kadr usuli ovozni tez va shovqinli qilgan edi).
- Tabiiy tovush: nutq `highpass + loudnorm` bilan tekislanadi, raqamlar o'zbekcha so'zga aylantiriladi ("25%" → "yigirma besh foiz"), tezlik `CALL_TTS_RATE` (standart `-6%`), uzun javob gaplarga bo'linib parallel ovozlanadi.
- Ovozni tanlang: botda **⚙️ Sozlamalar → 🔊 Ovozli javob → 🎧 Ovoz tanlash** (Madina va Sardor namunasi, tugma bilan tanlanadi).
- Diagnostika: `bot/call/debug/last_reply.wav` (bot nima dedi), `last_heard.wav` (siz nima dedingiz). Sidecar oynasida `[diagnostika] kiruvchi audio: ~16000 Hz` qatori chiqadi.
- Gemini modeli avtomatik tanlanadi (eng tezi, kvotasi borlari): eskirgan model xatosi ("HTTP 500") endi chiqmaydi.

## Kechikish
Gap tugaganidan javob boshlanguncha odatda 5-9 soniya (STT ≈2,5 s + miya ≈2-4 s + ovoz ≈2 s): bepul Gemini tarifi sekinroq. Birinchi gap uzoqroq (model tanlanadi, ovoz xizmati yuklanadi). `GEMINI_API_KEY` yo'q bo'lsa `claude` suhbat agenti ishlatiladi (≈6-10 s qo'shimcha). Bot gapirayotganda gapirsangiz, u to'xtaydi (barge-in).

## Moslashtirish (agar --selftest "MOS EMAS" desa)
Sidecar `py-tgcalls` 3.x API'siga yozilgan: `play(user_id, MediaStream(wav_fayl, ...))` qo'ng'iroqni boshlaydi va keyin bot ovozini uzatadi (`StreamEnded` filtri tugashni bildiradi), `record(user_id, RecordStream(audio=True, ...))` kiruvchi audioni oladi, `filters.stream_frame(Direction.INCOMING, Device.MICROPHONE)` kadrlarni yetkazadi, `leave_call` tugatadi. Boshqa versiyada nomlar o'zgarsa `sidecar.py` ni shunga moslang (manba: `bot/call/.venv/Lib/site-packages/pytgcalls`). Ko'prik (`bot/lib/call.js`) o'zgarmaydi: sidecar `/greet` va `/turn` ga WAV yuborib, PCM oladi, xolos.

## Uzilish va activity kuzatuvi

- `ghost.py` botga yuborilmagan eventlarni lokal `event-outbox.json` ga qo'yadi va 30 soniyada qayta yuboradi.
- Sidecar qayta ulanganda so'nggi shaxsiy matnli xabarlar chegaralangan backfill bilan tiklanadi; backfill avtomatik AI javobi qo'zg'atmaydi.
- `telegram-automation-state.json` dedup, rate-limit va outbox holatini restartdan keyin saqlaydi.
- Desktop'ning **📡 Jonli Faoliyat** bo'limi `/api/activity` orqali Telegram, qo'ng'iroq va sidecar eventlarini glassmorphism timeline'da ko'rsatadi.

## Sinash
- `python bot/call/test_vad.py` (gap aniqlash), `python -m unittest discover -s bot/call -p 'test_*.py'` (barcha Python testlari), `.venv\Scripts\python bot\call\sidecar.py --selftest` (API moslik).
- Haqiqiy qo'ng'iroq: botda **📞 Qo'ng'iroq** → qabul qiling → "Assalomu alaykum..." salomlashishini eshitasiz → gapiring.

## Xavfsizlik eslatmalari
- Sidecar egasi (`OWNER_ID`) ga har doim, boshqa kontaktlarga faqat aniq `auto_call` va `known/all` qoidasi bilan qo'ng'iroq qiladi; ruxsat bo'lmasa fail-closed ishlaydi.
- `.session`, `reply.raw`, `silence.raw` fayllari `.gitignore` da.
- Qo'ng'iroq mazmuni audit jurnaliga faqat boshlanish/tugash/davomiylik sifatida yoziladi (gaplar yozilmaydi).

# TZ — Makhsudov AI Agent: uch rejimli tizim (Chatbot · Jamoa · Hisob)

**Versiya:** 4.0 · **Sana:** 2026-12-15 · **Holat:** ✅ bajarildi (2026-12-15) — 122/122 sinov, JARVIS 10/10, bot jonli ishlayapti
**Manba so'rov:** egasining ovozli topshirig'i → to'ldirilgan shakli: [`docs/PROMPT-TOLIQ.md`](PROMPT-TOLIQ.md)

---

## 1. Maqsad

Bitta Telegram bot ichida **uchta alohida, professional yordamchi**:

| Rejim | Kim | Qachon ishlaydi | Narx |
|---|---|---|---|
| 💬 **Chatbot** (standart) | Tezkor AI suhbatdosh | Har qanday oddiy gap, savol, maslahat | Bepul zanjir (Gemini → zaxira), 1–3 s |
| 👥 **Jamoa** | Claude agentlar jamoasi (Kibriddin → Peter/Mark/Jackson/Tester/Abbos) | Faqat **aniq buyruq** bilan: "bu senga vazifa", "jamoaga vazifa", "agent jamoasi uchun", `vazifa:`, `/vazifa` (matn va ovozda, boshida yoki oxirida) | Claude obunasi |
| 📱 **Hisob** | Agent (Igf) Telegram hisobi operatori | "hisob uchun", `/hisob`, yoki aniq hisob niyati: "xabar keldimi", "falonchiga yoz", "suhbatlarni ko'rsat" | Bepul; hisob ma'lumoti AI'ga yuborilmaydi |

Qo'shimcha: butun tizim auditi, topilgan xatolarni tuzatish, haqiqiy **MCP server** (oddiy MCP'dan kuchliroq: ruxsat, audit jurnali, egasi tasdig'i).

---

## 2. Audit natijalari (2026-12-15)

### 2.1 Nima yaxshi ishlayapti
- Bot, sidecar, panel, qo'ng'iroq (Gemini Live), arvoh kuzatuvi, javob ko'prigi — jonli ishlayapti; 105/105 + 10/10 sinov o'tadi.
- Agent hisobi orqali javob berish faol ishlatilmoqda (loglarda o'nlab muvaffaqiyatli yuborish).
- Sirlar loglarda niqoblanadi; panel CSRF himoyasi bor; sidecar faqat `data/tmp/relay` dagi fayllarni yuboradi.

### 2.2 Topilgan muammolar

| # | Daraja | Muammo | Dalil / joy | Yechim |
|---|---|---|---|---|
| A1 | 🔴 Yuqori | Savol bo'lmagan **har qanday** matn jamoaga vazifa bo'lib ketadi (qimmat, sekin) | Log: #41, #42 "dumaloq videoyingiz juda zo'r ekan" → jamoa ishi, egasi 2 marta bekor qildi. `bot.js` `aggFlush()` | Yagona yo'naltirgich: standart = Chatbot, jamoa faqat trigger bilan |
| A2 | 🔴 Yuqori | Dumaloq video kelganda izoh matni alohida xabar bo'lib ketadi, lekin uning ID si javob xaritasiga yozilmaydi → shu matnga Reply jamoaga ketadi | `lib/telegram.js` `sendMedia()` (sendVideoNote izohi), #41/#42 | Izoh xabari ID sini ham qaytarish va eslab qolish |
| A3 | 🔴 Yuqori | Hisob so'rovi jamoaga ketib $1.175 sarfladi va baribir bajarmadi; agent `.env` ni o'qishga urindi (rad etildi) | Log: #40 "Agent profilidan xabar yuboraman ✨ shunga" | Hisob niyatini aniqlash + alohida, bepul hisob agenti |
| A4 | 🟠 O'rta | Panel `x-desktop-app: 1` sarlavhasi bilan **tokensiz** kirishga ruxsat beradi (lokal har qanday dastur hisob xabarlarini o'qiy oladi) | `lib/panel.js` `authed()` | Desktop ilova allaqachon Bearer token yuboradi → tokensiz yo'lni yopish |
| A5 | 🟠 O'rta | Ovozli xabar har doim "Bajarilsinmi?" deb so'raydi va standart bo'yicha jamoaga ketadi; trigger iborasi tushunilmaydi | `bot.js` `onVoice()` | Ovoz ham yagona yo'naltirgichdan o'tadi |
| A6 | 🟠 O'rta | Chatbot (`suhbat`) har savolga Claude CLI ishga tushiradi: 6–10 s va Claude limiti sarflanadi; suhbat xotirasi yo'q | `submitChat()` | Tezkor LLM zanjiri + saqlanadigan suhbat tarixi |
| A7 | 🟡 Past | JARVIS "MCP", "research", "learning" — lokal JSON, hech qanday AI yoki haqiqiy MCP'ga ulanmagan; `/mcp` soxta vositalarni ko'rsatadi | `lib/jarvis/*.js` | Haqiqiy MCP server (`bot/mcp/server.js`) |
| A8 | 🟡 Past | JARVIS `fs_read_file`/`fs_write_file` vositalarida yo'l cheklovi yo'q (hozir tashqaridan chaqirilmaydi, lekin xavfli) | `lib/jarvis/mcp.js:74-98` | Loyiha papkasi bilan cheklash |
| A9 | 🟡 Past | `.gitignore` faqat bitta sessiya nomini yashiradi; `*.session`, `.claude/settings.local.json`, `bot/_backup/` ochiq | `.gitignore` | Umumiy qoidalar qo'shish |
| A10 | 🟡 Past | Avvalgi `/hisob` niyat aniqlagichi "xabar yubor", "profilidan yoz" kabi yuborish so'rovlarini tushunmaydi | `accountIntent()` | Kengaytirilgan `lib/intent.js` |
| A11 | ⚪ Ma'lumot | Telegram'ga ulanishda vaqtinchalik ENOTFOUND/ECONNRESET — orqaga chekinish (backoff) bilan to'g'ri tiklanmoqda | `logs/autostart.log` | O'zgartirish shart emas |
| A12 | ⚪ Ma'lumot | Electron oynasida `webSecurity: false` (lokal oldindan ko'rish uchun) | `app/main.js:281` | ✅ Tuzatildi (2026-12-15): `webSecurity: true` + `sandbox: true`; qat'iy CSP (`app/renderer/index.html`, `connect-src 'none'`, inline skript yo'q); panel so'rovlari `panel:api` IPC orqali main jarayondan (`app/panel-proxy.js`, yo'llar ro'yxati), token renderer'ga berilmaydi; begona sahifaga o'tish/yangi oyna bloklangan |

---

## 3. Yangi arxitektura

```
Egasi (matn · ovoz · rasm · Reply · tugma)
        │
        ▼
 ┌─────────────────────────── lib/intent.js (yagona yo'naltirgich) ───────────────────────────┐
 │ 1. Reply bildirishnomaga?          → ↩️ Javob ko'prigi (agent hisobidan o'sha odamga)        │
 │ 2. Jamoa triggeri bormi?           → 👥 Jamoa (trigger olib tashlanadi)                      │
 │ 3. Hisob niyati / "hisob uchun"?   → 📱 Hisob agenti                                         │
 │ 4. Doimiy rejim tanlanganmi?       → o'sha rejim                                             │
 │ 5. Qolgan hammasi                  → 💬 Chatbot (+ "👥 Jamoaga topshir" / "↩️ X ga yubor")   │
 └─────────────────────────────────────────────────────────────────────────────────────────────┘
        │                    │                              │
        ▼                    ▼                              ▼
 lib/chatbot.js        lib/jobs.js (Claude)          lib/account-agent.js
 LLM zanjiri + tarix   kibriddin → jamoa             reja (AI faqat buyruqni tushunadi)
                                                     → lokal bajarish (sidecar)
                                                     → yuborish/qo'ng'iroq: ✅ tasdiq tugmasi
                              ▲
                              │ MCP (stdio JSON-RPC 2.0)
                       bot/mcp/server.js  ← Claude agentlari, Claude Desktop
```

### 3.1 Jamoa trigger iboralari
Boshida yoki oxirida (katta-kichik harf, tinish belgisi farqi yo'q): `bu senga vazifa`, `bu sizga vazifa`, `senga vazifa`, `jamoaga vazifa`, `jamoa uchun vazifa`, `agent jamoasi uchun`, `ai agent jamoasi uchun`, `jamoaga topshir`, `vazifa:`, `#vazifa`. Trigger so'zlari matndan olib tashlanadi.

### 3.2 Hisob agenti amallari
| Amal | Misol | Bajarilishi |
|---|---|---|
| Yangi xabarlar | "hisobni tekshir", "xabar keldimi?" | Darhol |
| Suhbatlar | "suhbatlarni ko'rsat" | Darhol |
| Chatni o'qish | "Dilnoza nima yozdi?" | Ism lokal qidiriladi → darhol |
| Yuborish | "Dilnozaga ertaga uchrashamiz deb yoz" | **✅ Yuborish / ❌ Bekor** tugmasi |
| Qo'ng'iroq | "menga qo'ng'iroq qil" | Egasiga qo'ng'iroq (mavjud funksiya) |

**Maxfiylik qoidasi:** hisobdagi xabarlar, ismlar, kontaktlar **hech qachon AI provayderga yuborilmaydi**. AI faqat egasining buyrug'ini (u botga o'zi yozgan matnni) tushunadi va reja beradi; ism qidirish va natijani ko'rsatish lokal bajariladi.

### 3.3 Doimiy rejim
`/yonalish` menyusi: 🤖 Avto (tavsiya) · 💬 Chatbot · 👥 Jamoa · 📱 Hisob. Joriy rejim `/holat` da ko'rinadi.

### 3.4 MCP server
`bot/mcp/server.js` — stdio, JSON-RPC 2.0, MCP `2025-06-18`. Vositalar: `hisob_yangi_xabarlar`, `hisob_suhbatlar`, `hisob_chatni_oqi`, `hisob_xabar_yubor` (faqat egasi tasdiqlagan navbat orqali), `jamoa_holati`, `xotira_qidir`, `tizim_holati`. Har chaqiruv audit jurnaliga yoziladi. `.mcp.json` orqali Claude agentlariga ulanadi.

---

## 4. Ish rejasi (checkbox)

### Bosqich 0 — Tayyorgarlik
- [x] So'rovni to'ldirish (`docs/PROMPT-TOLIQ.md`)
- [x] To'liq audit (2-bo'lim)
- [x] TZ yozish (shu hujjat)

### Bosqich 1 — Tezkor xato tuzatishlar
- [x] A2: dumaloq video izohi ID sini javob xaritasiga yozish
- [x] A4: panelda tokensiz `x-desktop-app` kirishini yopish
- [x] A8: JARVIS fayl vositalarini loyiha papkasi bilan cheklash
- [x] A9: `.gitignore` ni kuchaytirish

### Bosqich 2 — Yagona yo'naltirgich (`lib/intent.js`)
- [x] Jamoa triggerlarini aniqlash va olib tashlash (boshida/oxirida)
- [x] Hisob niyatini aniqlash (tekshir / suhbatlar / o'qi / yubor / qo'ng'iroq)
- [x] Doimiy rejim (`/yonalish`) va `/holat` da ko'rsatish
- [x] Matn, ovoz va panel chati bitta yo'naltirgichdan o'tadi

### Bosqich 3 — Chatbot (`lib/chatbot.js`)
- [x] LLM zanjiri orqali tezkor javob, o'zbekcha persona
- [x] Suhbat tarixi (oxirgi 12 juft, 6 soat jim tursa yangilanadi), `/yangi` bilan tozalash
- [x] "👥 Jamoaga topshir" tugmasi (vazifaga o'xshasa)
- [x] "↩️ X ga yuborish" tugmasi (agent hisobiga 15 daqiqa ichida kimdir yozgan bo'lsa)
- [x] LLM ishlamasa — Claude `suhbat` agentiga zaxira

### Bosqich 4 — Hisob agenti (`lib/account-agent.js`)
- [x] Qoidaviy tezkor tahlil + AI reja (faqat buyruq matni)
- [x] Ismni lokal qidirish (suhbatlar ro'yxatidan)
- [x] Yuborish uchun tasdiq tugmasi, 10 daqiqalik navbat
- [x] Hisob ma'lumotini AI'ga yubormaslik (sinov bilan tasdiqlash)

### Bosqich 5 — MCP server
- [x] `bot/mcp/server.js` (initialize, tools/list, tools/call)
- [x] `.mcp.json` ro'yxatdan o'tkazish
- [x] Audit jurnali va tasdiqlash navbati
- [x] `/mcp` buyrug'i haqiqiy vositalarni ko'rsatadi

### Bosqich 6 — Sinov va ishga tushirish
- [x] Yangi sinovlar: yo'naltirgich, chatbot, hisob agenti, MCP, A2, A4
- [x] Barcha sinovlar yashil
- [x] Bot va sidecar qayta ishga tushirildi, jonli tekshirildi
- [x] README, `/start` yordami va buyruqlar menyusi yangilandi

---

## 5. Qabul mezonlari
1. Oddiy savol → Chatbot javobi, jamoa ishi yaratilmaydi.
2. "… bu senga vazifa" (matn yoki ovoz) → jamoa ishi, trigger so'zlarisiz.
3. "hisobni tekshir" → kiruvchi xabarlar; "X ga … deb yoz" → tasdiq tugmasi, faqat bosilgandan keyin yuboriladi.
4. Dumaloq video izohiga Reply → javob agent hisobidan o'sha odamga boradi.
5. Panel tokensiz so'rovni rad etadi.
6. MCP server `initialize` / `tools/list` / `tools/call` ga to'g'ri javob beradi.
7. Barcha sinovlar o'tadi; jonli bot ishlayapti.

### Natija (qabul mezonlari bo'yicha)
| # | Mezon | Holat | Isbot |
|---|---|---|---|
| 1 | Oddiy savol → chatbot | ✅ | sinov «rejim 💬», jonli: 2 ta haqiqiy javob (cohere 3,3 s) |
| 2 | «… bu senga vazifa» → jamoa (matn va ovoz) | ✅ | sinovlar «rejim 👥» (trigger so'zlari promptga tushmaydi, ovozda tasdiqsiz) |
| 3 | Hisob: tekshir / tasdiq bilan yuborish | ✅ | 5 ta sinov: karta, ✏️, ❌, 2 ta Ali, AI reja — ✅ siz /send yo'q |
| 4 | Dumaloq video izohiga Reply | ✅ | sinov «A2» |
| 5 | Panel tokensiz so'rovni rad etadi | ✅ | sinov «A4» (401) |
| 6 | MCP initialize / tools/list / tools/call | ✅ | sinov + jonli: `jamoa_holati`, `tizim_holati` |
| 7 | Hamma sinov, jonli bot | ✅ | 122/122, JARVIS 10/10, yo'naltirgich 36/36 |

**Jonli tekshiruvda topilgan (kod emas, kalitlar):** Gemini hozir 503 "high demand" (vaqtinchalik); Cerebras, HuggingFace, Moonshot — kredit tugagan (402/429); llm7 — kalit yo'q; Pollinations — model nomi eskirgan; GitHub Models — bo'sh javob. Ishlaydigan: Cohere (3–7 s). Chatbot hedging bilan (2,5 s) avtomatik ishlaydiganiga o'tadi; hammasi yiqilsa Claude suhbat agentiga tushadi.

## 6. Kelajak (bu bosqichda emas)
- Boshqa odamlarga AI ovozi bilan qo'ng'iroq — faqat ochiq oshkor qilish ("men AI yordamchiman") va alohida rozilik sozlamasi bilan.
- Hisob chatlarini AI bilan xulosa qilish — faqat egasi har safar aniq ruxsat bersa.
- ~~Electron'da `webSecurity` ni yoqib, CSP bilan almashtirish.~~ Bajarildi (A12).

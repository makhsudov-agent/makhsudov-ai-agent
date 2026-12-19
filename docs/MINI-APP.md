# Telegram Mini App: dashboard Telegram ichida

Botdagi **📊 Dashboard** tugmasi va chat menyusidagi **Dashboard** tugmasi boshqaruv panelini Telegram ichida, to'liq ekranda ochadi. Unda:

- joriy ish, agentlar qadamlari va taymer, «To'xtatish» tugmasi;
- bugungi va 7 kunlik xarajat, natija foizi, bugungi tokenlar, 14 kunlik xarajat grafigi;
- jamoaga vazifa berish va navbat;
- so'nggi ishlar va loyihalar;
- tizim holati (AI zanjiri, qo'ng'iroq, ovoz, xotira) va jamoa a'zolari;
- tezkor amallar: qo'ng'iroq, yangi suhbat, ruxsat rejimi (har biri tasdiq bilan).

## Ulash

Telegram Mini App faqat **https** manzilda ochiladi. Kompyuterdagi panel esa `127.0.0.1` da. Ikki yo'l bor.

### A. Kompyuterda: cloudflared tunneli (server shart emas)

1. cloudflared ni o'rnating (ORNATISH.bat taklif qiladi): `winget install Cloudflare.cloudflared`
2. `bot/.env` ga yozing: `TUNNEL=cloudflared`
3. Botni qayta yoqing. Logda `Mini App tunneli: https://....trycloudflare.com` chiqadi va bot menyu tugmasini o'zi yangilaydi.

Manzil har ishga tushganda o'zgaradi. Bot buni o'zi kuzatadi, siz hech narsa qilmaysiz. Kompyuter o'chsa, Mini App ham ochilmaydi.

### B. Serverda: doimiy domen

1. Bot serverda ishlaydi (docs/SERVER.md), domen reverse proxy orqali `127.0.0.1:8787` ga ulanadi.
2. `bot/.env`: `MINIAPP_URL=https://agent.sizning-domen.uz`
3. Botni qayta yoqing.

## Xavfsizlik

- Tashqaridan faqat `/app` yo'llari ochiq. Panelning qolgan qismi (API, loglar, loyihalar) faqat shu kompyuterdan: proksi yoki tunnel orqali kelgan so'rov (`cf-*`, `x-forwarded-*` sarlavhalari) 403 bilan rad etiladi.
- `/app` sahifasining o'zida ma'lumot yo'q. Ma'lumot olish uchun Mini App Telegram imzolagan `initData` ni yuboradi. Server uni bot tokeni bilan tekshiradi (HMAC-SHA256, kalit `HMAC("WebAppData", bot_token)`), `auth_date` 24 soatdan eski bo'lmasligi va foydalanuvchi `OWNER_ID` ekanini tekshiradi. Shundan keyingina 12 soatlik sessiya tokeni beriladi.
- Sessiya tokeni `Authorization` sarlavhasida yuboriladi (cookie emas), shuning uchun boshqa sayt uni o'zi yubora olmaydi.
- Amallar ro'yxati qisqa: vazifa, to'xtatish, yangi suhbat, qo'ng'iroq, rejim. Fayl o'qish, terminal yoki kalitlar Mini App'da yo'q.

Fayllar: `bot/lib/miniapp.js` (server qismi), `bot/lib/miniapp/` (sahifa), `bot/lib/tunnel.js` (cloudflared), `bot/lib/menu.js` (tugmalar).

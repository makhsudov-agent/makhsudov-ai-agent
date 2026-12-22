# Telegram multi-account va account izolatsiyasi

## Architettura

- `primary`: eski `CALL_*` sozlamalari va mavjud `bot/call/sidecar.py` orqali ishlaydi. Backward compatibility saqlanadi.
- `acc-*`: har bir additional account uchun alohida Telegram session, sidecar port (`8801–8899`), secret, data dir (`DATA_DIR/accounts/<id>`) va Ghost archive ishlatiladi.
- Registry: `DATA_DIR/telegram-accounts.json`. Electron main process va bot process faylini har so'rovda qayta o'qiydi.
- Renderer faqat `accountId` yuboradi. Session yo'li, sidecar URL, secret yoki API hash renderer'dan qabul qilinmaydi.
- Additional sidecar chat/tools/live/media ishlaydi; PyTgCalls ochmaydi. Non-primary `/call`, `/desk`, `/hangup` rad etiladi.
- Additional Ghost event'lari primary bridge'ga `BRIDGE_SECRET` bilan boradi va `accountId` bilan izolangan automation instance'ga yo'naladi.

## Ishlayotgan funksiyalar

| Soha | additional account’da holat |
|---|---|
| Account switcher va alohida dialogs/messages/drafts | Qo‘shildi |
| QR/session linking (existing API ID/hash bilan) | Qo‘shildi; real Telegram cihaz sinonishi talab qilinadi |
| Matn/media yuborish, reply, edit | Account-scoped routing |
| Forward, copy, delete, reaction | Account-scoped LiveActions |
| Poll, contact, location, invite link, chat admin/ban/pin | Account-scoped LiveActions |
| Stories va story amallari | Account-scoped LiveActions |
| Profil, shared media, archive, edits, scheduled, search, export | Account-scoped AccountTools |
| Global Telegram search | Existing `SearchRequest`, selected account bilan |
| Ghost lokal arxiv va additional event oqimi | Qo‘shildi; additional account’da izolangan |
| Avto-javob rules, blocklist, cooldown/rate limit | Qo‘shildi; additional account’da global auto yo‘q, faqat explicit auto rule |
| Har bir amal oldidan desktop ✅ tasdig‘i | Saqlandi |

## Keyingi bosqich (hozircha tayyor emas)

1. Additional account’larda ovozli/video qo‘ng‘iroqlar (PyTgCalls isolation va account-scoped call events).
2. Additional account’da AI Agent rejimi (hozir primary kontakt/xotira bilan aralashtirmaslik uchun bloklangan).
3. Telegram client-level settings: profil rasmi/username/bio, privacy, active sessions, 2FA, devices, notification va data settings.
4. Botlar, games, stickers, premium, gifts, themes, proxy va boshqa client-level funksiyalar.
5. Real Telegram account/QR, media, call va flood/privacy scenarios bo‘yicha device testlari.

## Tekshiruv

```bash
node bot/test/account-registry-test.js
node bot/test/account-processes-test.js
node bot/test/account-routing-test.js
node bot/test/account-automation-test.js
node bot/test/accounts-panel-test.js
node app/account-manager.test.js
node app/account-switch.test.js
node app/account-kit.test.js
cd bot/call && .venv/Scripts/python.exe -m unittest test_account_sidecar.py test_account_tools.py test_account_contacts.py test_live_parity.py
```

Testlar real Telegram xabari, qo‘ng‘irog‘i yoki sidecar process ochmaydi.

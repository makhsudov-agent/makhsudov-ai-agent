# Makhsudov AI Agent: to'liq upgrade rejasi va promptlar

## Qanday ishlatiladi

1. Bu fayl tizimni sotuvga tayyor holatga olib chiqish rejasi. Birinchi prompt (asosiy) butun ishni tasvirlaydi. Undan keyingi qisqa promptlar har bir qolgan bosqich uchun alohida.
2. Promptni Claude Code'da shu loyiha papkasida ishga tushiring: `claude` → promptni butunligicha qo'ying.
3. Kvadrat qavsdagi joylarni to'ldiring: `[REPO MANZILI]`, `[ADMIN DOMEN]`, `[AGENT DOMEN]`.
4. Har bosqichdan keyin sinovlar yashil bo'lishi shart: `node bot/test/run-test.js`, `node bot/test/jarvis-test.js`, `node server/admin/test.js`, `bot/call/.venv/Scripts/python bot/call/test_frames.py`.
5. Holat: ✅ bajarilgan (2026-12-17), ⏳ qolgan.

| Bosqich | Holat |
|---|---|
| Portativlik auditi (qattiq yo'llar, sirlar, bog'liqliklar) | ✅ |
| Bitta o'rnatuvchi `ORNATISH.bat` / `install.ps1`, mahkamlangan versiyalar, `package-lock.json` | ✅ |
| Telegram: pastki tugmalar, 6 ta buyruq, dashboard kartasi, sozlamalar menyusi, qo'ng'iroq tasdig'i | ✅ |
| Telegram Mini App (to'liq ekran, initData imzosi, cloudflared tunneli) | ✅ |
| Qo'ng'iroq ovozi: uzluksiz oqim, jitter bufer, Gemini Live pass-through | ✅ (jonli sinov: egasi tasdiqlashi kerak) |
| Ega ismi sozlanadi (qattiq «Janob Maxsudov» olib tashlandi: bot va promptlar) | ✅ |
| Dastur ichida sozlash qo'llanmasi | ✅ |
| Foydalanish statistikasi (tokenlar, xarajat, provayderlar), admin server, litsenziyalar | ✅ (server hali joylanmagan) |
| Telegram orqali jonli sinov (har bir tugma, test qo'ng'iroq) | ⏳ |
| Paketlangan .exe tuzatishlari | ⏳ |
| Server 24/7 (admin + ixtiyoriy mijoz VPS) | ⏳ oxirgi |

## 1. Asosiy prompt

```text
ROLE
You are a senior full-stack engineer and release manager working inside this repository
(Electron desktop dashboard in app/, Node Telegram bot in bot/, Python call sidecar in bot/call/,
admin server in server/admin/). You execute end to end without asking for approval on intermediate steps.

GOAL
Ship "Makhsudov Agents" as a product another person can install from GitHub on a clean Windows 10/11 PC
with one installer and get exactly the same working level as the owner's PC: Telegram bot with reply-keyboard
menu and full-screen Mini App dashboard, AI agent team (Claude Code), voice notes, live voice calls through the
agent's Telegram account, settings and setup guides inside the app, and per-customer usage statistics visible
to the seller. The 24/7 server is the LAST step.

INPUTS
- Repository: [REPO MANZILI]
- Admin domain: [ADMIN DOMEN]   - Optional customer bot domain: [AGENT DOMEN]
- Read first: README.md, docs/ORNATISH.md, docs/MINI-APP.md, docs/SERVER.md, bot/.env.example.

RULES / SAFETY
- Never commit or print secrets: bot/.env, *.session, bot/data/, projects/, server/admin/data/. Run
  `git check-ignore` on them before any commit. Never paste tokens into logs, URLs or chat.
- The owner's real bot keeps running: do not restart it or kill its processes unless the owner asks.
  Closing the Electron window kills the bot and any running team job.
- Security invariants that must stay green in tests: foreign web Origin -> 403 on panel POST; panel answers
  only Host 127.0.0.1/localhost; proxied requests (cf-*, x-forwarded-*) reach only /app; Mini App data only
  after Telegram initData HMAC check for OWNER_ID; telemetry is opt-in and sends numbers only.
- Each customer runs an isolated instance (own PC or own VPS). Never host several customers' bots on one
  machine: agents run with broad file/command permissions.
- No invented UI, numbers or features in docs: describe only what the code does.
- Uzbek (Latin) for all user-facing text; English is fine for code comments only where already used.

STEPS
1. Run all test suites; fix anything red before new work.
2. Live Telegram check (owner's Telegram Web in the browser, owner present): /start, every reply-keyboard
   button, Settings submenu and back, Dashboard card + Refresh, call confirm (Cancel), /help. Then one test
   call with the owner's consent; record time-to-first-audio from data/call-metrics.jsonl.
3. Packaged build (electron-builder): include .claude/ agents, make the sidecar read the same .env as the app
   (userData), honor BOT_DATA_DIR in sidecar.py, create venvs on first run instead of shipping them.
4. Replace remaining hardcoded persona text in app/renderer/*.html|js and bot/lib/panel.html with values
   from settings (team_name, founder_name via ownerName()).
5. Job durability: a job killed by process exit must be written to history as "interrupted" on next start
   (today it is lost); store the error reason for failed jobs.
6. GitHub: private repo, README with screenshots, LICENSE, release ZIP. Verify a fresh clone installs with
   ORNATISH.bat on a second PC.
7. Server (last): deploy server/admin per docs/SERVER.md behind Caddy; create licenses; connect the owner's
   own instance with TELEMETRY=1 as the first customer; confirm the row appears in the admin table.

DELIVERABLES
- Green test output for all suites, pasted in the final report.
- Updated docs (ORNATISH.md, MINI-APP.md, SERVER.md) only where behavior changed.
- A short Uzbek report: what changed, what was verified live, what is left.

QA (before saying done)
- Fresh clone in an empty folder + ORNATISH.bat -SkipApp completes without errors.
- `git ls-files | findstr /i ".env .session data/"` shows only .env.example.
- Mini App opens full screen in Telegram and refuses a non-owner account.
- Admin page shows today's tokens for the connected instance.
```

## 2. Qolgan bosqichlar uchun qisqa promptlar

### 2.1 Telegram orqali jonli sinov

```text
Use the owner's Telegram Web in the browser (owner present, already signed in). In the chat with the owner's
bot: send /start and press every reply-keyboard button in order, then open ⚙️ Sozlamalar, press each settings
button and "⬅️ Asosiy menyu". On 📊 Dashboard press 🔄 Yangilash. On 📞 Qo'ng'iroq press "Bekor".
Report a table: button -> reply received (yes/no) -> problem. Do not press "Ha, qo'ng'iroq qil" unless the
owner says so in chat. Do not send messages to anyone except the bot.
```

### 2.2 Paketlangan .exe

```text
Fix the electron-builder package so the installed app works without the source tree:
- add ".claude/**" to build.files; keep venvs out of the package and create them on first run with
  the same requirements.txt files (pinned);
- bot/call/sidecar.py must read the .env path the app passes (BOT_ENV_FILE) and honor BOT_DATA_DIR;
- run `npm run build:win`, install the result on a clean user profile, and verify bot start, panel,
  call sidecar ping and Mini App. Keep CSP and the panel-proxy allowlist unchanged.
```

### 2.3 Server (eng oxirida)

```text
Deploy server/admin/server.js on a Linux VPS per docs/SERVER.md: Node 22, systemd unit with ADMIN_TOKEN,
Caddy reverse proxy for [ADMIN DOMEN]. Create a license for the owner, put TELEMETRY=1, TELEMETRY_URL and
LICENSE_KEY into the owner's bot/.env (owner's consent), restart the bot once when the owner allows, and
confirm the instance appears in the admin table with today's tokens. Back up server/admin/data nightly.
```

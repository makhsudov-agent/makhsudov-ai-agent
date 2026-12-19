# To'ldirilgan topshiriq (auto-prompt)

## Qanday ishlatiladi

Bu fayl egasining ovozdan yozilgan so'rovini to'liq, aniq topshiriqqa aylantirilgan shakli. U ikki joyda ishlatiladi:

1. **Shu loyiha uchun** — Claude Code (Opus) shu topshiriq bo'yicha ishladi; bajarilish holati `docs/TZ.md` dagi checkbox rejada.
2. **Keyinchalik** — xuddi shu ishni boshqa AI agentga (Claude Code, Codex, Cursor) berish kerak bo'lsa, pastdagi `text` blokni butunligicha nusxa qilib qo'ying. Kvadrat qavsdagi joylarni to'ldiring.

To'ldiriladigan joylar: `[LOYIHA PAPKASI]` (standart: `Makhsudov ai agent`), `[EGASI TELEGRAM ID]` (`.env` dagi `OWNER_ID`). Hech qanday sir (token, kalit) promptga yozilmaydi.

Vosita tanlovi: **Claude Code (Opus)** — chunki ish ko'p faylli kod, sinovlar, jonli jarayonlarni qayta ishga tushirish va Windows muhitini talab qiladi.

## Egasining so'rovidan nimalar to'ldirildi

| Egasi aytgan | To'ldirilgan aniqlik |
|---|---|
| "Telegram orqali shunchaki chatbot bo'lib ham ishlasin" | Standart rejim = **Chatbot**: oddiy gap/savolga tez (1–3 s), bepul zanjir (Gemini → zaxira provayderlar) bilan suhbat xotirasi saqlangan holda javob. Jamoa ishga tushmaydi, pul sarflanmaydi. |
| "oxirida bu senga vazifa AI agent jamoasi uchun desam" | **Trigger iboralari** (matn va ovoz transkripsiyasi, boshida yoki oxirida): "bu senga vazifa", "jamoaga vazifa", "agent jamoasi uchun", "vazifa:", `/vazifa`. Trigger so'zlari matndan olib tashlanadi, qolgani jamoaga ketadi. |
| "Telegram hisobi uchun alohida chatbot" | **Akkaunt rejimi**: "hisob uchun", "akkaunt uchun", `/hisob ...` yoki aniq hisob niyati ("xabar keldimi", "falonchiga yoz", "qo'ng'iroq qil"). Oddiy so'rov darhol bajariladi; murakkab so'rov AI-vosita agenti (function calling) orqali bajariladi. Yuborish/qo'ng'iroq oldidan tasdiq tugmasi. |
| "alohida o'zi uchun" | **Doimiy rejim** tanlash: `/rejimlar` menyusi (Chatbot / Jamoa / Hisob). Tanlangan rejimda keyingi xabarlar triggersiz o'sha joyga ketadi. |
| "MCP darajasidan ham kuchli" | Haqiqiy **MCP server** (`bot/mcp/server.js`, stdio, JSON-RPC 2.0): hisob, jamoa, xotira, tizim holati vositalari. Claude agentlari (`--mcp-config`) va Claude Desktop ulay oladi. Ustiga: ruxsat qatlami, audit jurnali, tasdiq oqimi — oddiy MCP'da yo'q. |
| "audit qilib chiq" | Kod, sinovlar, jonli loglar, xavfsizlik, maxfiylik, ishlash tezligi bo'yicha topilmalar ro'yxati `docs/TZ.md` ga. |
| "upgrade'lar qo'sh" | Har bir topilgan kamchilik uchun tuzatish + yangi imkoniyatlar; hammasi avtomatik sinov bilan. |
| "plan tuzib ol, checkbox bilan" | `docs/TZ.md` — checkbox reja, bajarilganlari belgilanadi. |

## Tayyor prompt

```text
ROLE
You are a senior Node.js/Python engineer and AI-agent architect working inside an existing Windows project
"[LOYIHA PAPKASI]" (Telegram bot bot/bot.js on Node 18+ with zero npm deps, Claude Code subagents in .claude/agents/,
a Telethon + py-tgcalls sidecar in bot/call/ on 127.0.0.1:8791, a web panel on 127.0.0.1:8787, an Electron app in app/).
The owner speaks Uzbek; every user-facing text you produce must be in Uzbek (Latin script).

GOAL
Turn the bot into three clearly separated, professional assistants that share one Telegram bot:
  1. CHATBOT (default) — fast conversational AI for everyday questions and talk. No team job, no Claude spend.
  2. TEAM — the Claude Code agent team (kibriddin -> peter/mark/jackson/tester/abbos). Receives a task ONLY when the owner
     explicitly says so: trigger phrases at the start or end of a text or voice message
     ("bu senga vazifa", "jamoaga vazifa", "agent jamoasi uchun", "vazifa:", /vazifa).
  3. ACCOUNT — operator of the owner's agent Telegram account (Igf): check new messages, list chats, read a chat, send a
     message, place a call. Triggered by "hisob uchun"/"akkaunt uchun", /hisob, or clear account intent.
Also: audit the whole system, fix every defect found, add upgrades, expose an MCP server that is stronger than a plain MCP
(permissions, audit log, owner confirmation), and keep a checkbox plan in docs/TZ.md.

INPUTS
- Owner Telegram id: [EGASI TELEGRAM ID] (read from bot/.env OWNER_ID; never print .env values).
- Existing tests: bot/test/run-test.js (must stay green), bot/test/jarvis-test.js.

RULES / SAFETY
- Never print or commit secrets (.env, *.session, panel token). Never send account data to any external server except the
  LLM provider the owner already configured, and only the text needed for the answer.
- The agent account must stay "ghost": never mark messages read, stay offline.
- Sending a message or placing a call from the agent account on a natural-language request requires a one-tap owner
  confirmation button, unless the owner used an explicit command (/yoz, /qongiroq) or replied to a forwarded message.
- Telegram login codes from 777000 are always masked.
- Do not invent features, statistics or UI that do not exist. Do not delete user data.
- Stop only processes you started, by PID.

STEPS
1. Audit: read routing (onMessage, aggFlush, onVoice), jobs, call bridge, sidecar, ghost, panel, config; run all tests;
   read recent logs; list defects with file:line.
2. Write docs/TZ.md: findings + checkbox plan.
3. Implement a single router (lib/intent.js): mode detection (team trigger / account intent / chatbot), trigger-phrase
   stripping, sticky mode per owner. Route text, voice transcripts and panel chat through it.
4. Chatbot engine (lib/chatbot.js): LLM chain with per-owner rolling history (last 12 turns, persisted), Uzbek persona,
   memory context, "👥 Jamoaga topshir" button when the message looks like a task.
5. Account agent (lib/account-agent.js): tool-calling loop over account tools (inbox, dialogs, read, send, call) using an
   LLM with function calling; read-only tools run immediately, send/call return a pending action with confirm buttons.
6. MCP server (bot/mcp/server.js): stdio JSON-RPC 2.0, tools for account, team, memory, status; register in .mcp.json and
   pass to Claude agents.
7. Fix audit defects; add upgrades; update README, HELP and bot command menu.
8. Tests for every new path; run full suite; restart bot and sidecar; verify live.

DELIVERABLES
- docs/TZ.md (checkbox plan, all items ticked when done), docs/PROMPT-TOLIQ.md (this prompt).
- lib/intent.js, lib/chatbot.js, lib/account-agent.js, bot/mcp/server.js, .mcp.json, tests.
- Final report in Uzbek: what was found, what was fixed, what is new, test counts, what the owner should try first.

QA
- [ ] Plain question -> chatbot reply in < 5 s, no team job created.
- [ ] Text/voice ending with "bu senga vazifa" -> team job with the trigger removed.
- [ ] "hisobni tekshir" -> account inbox; "falonchiga salom yoz" -> confirm button, sends only after tap.
- [ ] Sticky mode switch works and is shown in /holat.
- [ ] MCP server answers initialize, tools/list, tools/call.
- [ ] All existing tests + new tests pass; live bot and sidecar restarted and healthy.
```

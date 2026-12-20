'use strict';
// Sinov muhiti: soxta Telegram + soxta STT + soxta claude + vaqtinchalik papkalar. Haqiqiy .env va loyihalarga TEGMAYDI.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { startMock } = require('./mock-telegram');
const { startMockStt } = require('./mock-stt');

const BOT = path.join(__dirname, '..', 'bot.js');
const FAKE = path.join(__dirname, 'fake-claude.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OWNER = 111;
const STRANGER = 222;
const TOKEN = '123456789:TESTtokenAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const PANEL_TOKEN = 'testpaneltoken0123456789abcdef0123456789';
const GROQ_KEY = 'gsk_TESTKEY0123456789abcdefABCDEF';

async function waitFor(fn, what, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn();
    if (v) return v;
    await sleep(60);
  }
  throw new Error('Kutilgan narsa kelmadi: ' + what);
}

async function startScenario({ name = 'sinov', env = {}, stt = true, keepOnFail = true } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `kb-${name}-`));
  const dirs = { projects: path.join(tmp, 'projects'), data: path.join(tmp, 'data'), logs: path.join(tmp, 'logs'), outbox: path.join(tmp, 'outbox') };
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
  const mock = await startMock();
  const sttMock = stt ? await startMockStt() : null;
  const fakeLog = path.join(tmp, 'fake.jsonl');

  const base = { ...process.env };
  for (const k of Object.keys(base)) if (/^(TELEGRAM_|OWNER_ID|GROQ_|OPENAI_|PANEL_|STT_|VOICE_|MAX_|DAILY_|PERMISSION_MODE|DEFAULT_MODE|FULL_|CLAUDE_|AGY_|JOB_|WHISPER_|FFMPEG_|BOT_|FAKE_|STATE_FILE|AGGREGATE_|HEARTBEAT_|RESUME_|TTS_|CHAT_|GATEWAY_|OPENROUTER_|AISHA_|LLM_|SESSION_|SMART_|GEMINI_|CALL_|ANTHROPIC_|CEREBRAS_|SAMBANOVA_|MISTRAL_|GITHUB_MODELS|NVIDIA_|HF_|ZAI_|COHERE_|DEEPSEEK_|MOONSHOT_|OLLAMA|FREE_|VOICE_AOEDE|ROUTE_|CHATBOT|OPENBOT_)/.test(k)) delete base[k];
  const childEnv = {
    ...base,
    // Haqiqiy OpenBot'ga (kompyuterda ochiq bo'lsa) sinov vazifalari ketmasin: ulanish fayllari yo'q papka
    OPENBOT_AUTOMATION_DIR: path.join(tmp, 'openbot-yoq'),
    ELECTRON_RUN_AS_NODE: '1',
    BOT_ENV_FILE: path.join(tmp, 'yoq.env'), BOT_TEST: '1',
    TELEGRAM_BOT_TOKEN: TOKEN, OWNER_ID: String(OWNER), TELEGRAM_API_BASE: mock.url,
    CLAUDE_BIN: process.execPath, CLAUDE_PREFIX_ARGS: JSON.stringify([FAKE]), CLAUDE_READY: '1',
    BOT_PROJECTS_DIR: dirs.projects, BOT_DATA_DIR: dirs.data, BOT_LOG_DIR: dirs.logs, BOT_OUTBOX_DIR: dirs.outbox,
    STATE_FILE: path.join(tmp, 'state.json'), FAKE_PROJECTS_DIR: dirs.projects, FAKE_LOG: fakeLog,
    AGGREGATE_MS: '350', STATUS_EDIT_MS: '0', HEARTBEAT_MS: '3600000',
    PANEL_PORT: String(18700 + Math.floor(Math.random() * 200)), PANEL_TOKEN,
    TTS_CMD: JSON.stringify([process.execPath, path.join(__dirname, 'fake-tts.js')]), FAKE_TTS_LOG: path.join(tmp, 'tts.jsonl'),
    GEMINI_API_BASE: sttMock ? `${sttMock.url}/v1beta` : 'http://127.0.0.1:9/v1beta', ELEVENLABS_API_BASE: sttMock ? `${sttMock.url}/v1` : 'http://127.0.0.1:9/v1',
    FREE_KEYLESS: '0', VOICE_AOEDE: '0', ROUTE_DEFAULT: 'team', // eski sinovlar: matn jamoaga (yangi rejimlar alohida sinovda)
     CALL_LIVE: '0', STT_PROVIDER: 'groq', GROQ_API_KEY: stt ? GROQ_KEY : '', GROQ_API_BASE: sttMock ? `${sttMock.url}/v1` : 'http://127.0.0.1:9/v1',
    ...env,
  };

  const bot = spawn(process.execPath, [BOT], { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let exited = null;
  bot.stdout.on('data', (d) => { out += d; });
  bot.stderr.on('data', (d) => { out += d; });
  bot.on('exit', (code) => { exited = code; });

  const sc = {
    tmp, dirs, mock, sttMock, bot, fakeLog, tokens: { TOKEN, PANEL_TOKEN, GROQ_KEY }, ids: { OWNER, STRANGER },
    get output() { return out; },
    get exitCode() { return exited; },
    sent: () => mock.state.sent,
    texts: (chat = OWNER) => mock.state.sent.filter((m) => m.chat === chat).map((m) => m.text),
    lastMsg: (pred) => [...mock.state.sent].reverse().find(pred),
    ttsCalls: () => (fs.existsSync(path.join(tmp, 'tts.jsonl')) ? fs.readFileSync(path.join(tmp, 'tts.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
    fakeRuns: () => (fs.existsSync(fakeLog) ? fs.readFileSync(fakeLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
    owner: (text, extra) => mock.push(OWNER, text, extra),
    stranger: (text, extra) => mock.push(STRANGER, text, extra),
    press: (data, messageId) => mock.pushCallback(OWNER, data, messageId),
    waitFor,
    waitText: (pred, what, ms) => waitFor(() => sc.sent().find((m) => m.chat === OWNER && pred(m.text)), what, ms),
    waitDone: (n = 1, ms) => waitFor(() => sc.sent().filter((m) => m.chat === OWNER && m.text.startsWith('✅ Tayyor!')).length >= n, `${n}-ish yakuni`, ms),
    async stop(failed = false) {
      try { bot.kill(); } catch { /* o'chgan */ }
      await sleep(250);
      mock.close(); sttMock?.close();
      if (failed && keepOnFail) { console.error(`(sinov papkasi saqlandi: ${tmp})`); return; }
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* band bo'lishi mumkin */ }
    },
  };
  const noOwner = childEnv.OWNER_ID === '0';
  await waitFor(() => sc.texts().some((t) => t.includes('Bot ishga tushdi')) || (noOwner && mock.state.commands) || exited !== null, `${name}: bot ishga tushishi`, 15000);
  if (exited !== null && !sc.texts().some((t) => t.includes('Bot ishga tushdi'))) sc.startFailed = true;
  return sc;
}

module.exports = { startScenario, waitFor, sleep, OWNER, STRANGER, TOKEN, PANEL_TOKEN, GROQ_KEY };

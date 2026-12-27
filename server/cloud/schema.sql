-- Admin server ma'lumotlar bazasi (Cloudflare D1 / SQLite).
-- Qo'llash: npx wrangler d1 execute ai-agent-db --remote --file schema.sql  (qayta qo'llash xavfsiz)

-- Litsenziyalar (ixtiyoriy): o'rnatmani mijoz nomi bilan bog'lash va kerak bo'lsa to'xtatish
CREATE TABLE IF NOT EXISTS licenses (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'standart',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

-- Har bir o'rnatma (bir kompyuterdagi agent dasturi). key_hash: o'rnatma kalitining sha256 (kalitning o'zi saqlanmaydi)
CREATE TABLE IF NOT EXISTS instances (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL,
  license TEXT,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  app TEXT, platform TEXT, node TEXT, owner TEXT, team TEXT, product TEXT, country TEXT,
  since INTEGER,
  providers TEXT,
  activity TEXT,
  hour INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 0
);

-- Kunlik sonlar (180 kun saqlanadi)
CREATE TABLE IF NOT EXISTS days (
  instance_id TEXT NOT NULL,
  date TEXT NOT NULL,
  jobs INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cache_read INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0,
  voice INTEGER NOT NULL DEFAULT 0,
  llm_calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (instance_id, date)
);
CREATE INDEX IF NOT EXISTS days_date ON days (date);

-- Urinishlar cheklovi (admin kirishi, yangi o'rnatmalar)
CREATE TABLE IF NOT EXISTS limits (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  until INTEGER NOT NULL
);

-- Sozlamalar: hammaga xabar (notice)
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- ================================================================ hisoblar (Telegram orqali kirish)
-- Hisob = Telegram foydalanuvchisi. profile: ism, familiya, agent nomlari; memory: agent xotirasi (faktlar, qoidalar).
-- AI kalitlari va bot tokeni bu yerda HECH QACHON saqlanmaydi: ular faqat foydalanuvchi kompyuterida.
CREATE TABLE IF NOT EXISTS accounts (
  tg_id TEXT PRIMARY KEY,
  first_name TEXT, last_name TEXT, username TEXT,
  profile TEXT NOT NULL DEFAULT '{}',
  profile_at INTEGER NOT NULL DEFAULT 0,
  memory TEXT NOT NULL DEFAULT '[]',
  memory_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login INTEGER
);

-- Sessiyalar (dastur va Mini App). token_hash: sha256 (tokenning o'zi saqlanmaydi)
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  tg_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_tg ON sessions (tg_id);

-- Bir martalik kirish kalitlari (10 daqiqa)
CREATE TABLE IF NOT EXISTS logins (
  nonce_hash TEXT PRIMARY KEY,
  bot_id TEXT NOT NULL,
  status TEXT NOT NULL,
  tg_id TEXT,
  session TEXT,
  binding TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- O'rnatma (kompyuterdagi agent) <-> bot <-> hisob; state: Mini App uchun oxirgi holat
CREATE TABLE IF NOT EXISTS links (
  instance_id TEXT PRIMARY KEY,
  bot_id TEXT,
  owner_tg TEXT,
  tg_id TEXT,
  state TEXT,
  state_at INTEGER NOT NULL DEFAULT 0,
  seen_at INTEGER NOT NULL DEFAULT 0,
  ws INTEGER NOT NULL DEFAULT 0,
  watch_until INTEGER NOT NULL DEFAULT 0,
  linked_at INTEGER
);
CREATE INDEX IF NOT EXISTS links_tg ON links (tg_id);

-- Mini App'dan kompyuterdagi agentga buyruqlar navbati (7 kun saqlanadi)
CREATE TABLE IF NOT EXISTS commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id TEXT NOT NULL,
  tg_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'new',
  result TEXT,
  created_at INTEGER NOT NULL,
  done_at INTEGER
);
CREATE INDEX IF NOT EXISTS commands_inst ON commands (instance_id, status);

-- Telegram Live admin approval so'rovlari. Xabar/media/tokenlari saqlanmaydi:
-- payload_hash actionning lokal nusxasini bog'lash uchun, token HMAC bilan beriladi.
CREATE TABLE IF NOT EXISTS live_requests (
  id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  decided_at INTEGER,
  consumed_at INTEGER,
  result TEXT
);
CREATE INDEX IF NOT EXISTS live_requests_inst ON live_requests (instance_id, status);
CREATE INDEX IF NOT EXISTS live_requests_created ON live_requests (created_at);

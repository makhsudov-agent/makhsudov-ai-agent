'use strict';
/* global $, $$, apiCall, showToast, escapeHtml, state, switchView, speakWithTTS, desktopAPI */
/**
 * Boshqaruv markazi: Bosh panel (overview) va Sozlamalar.
 *  - .env sozlamalari: desktopAPI.readEnv/saveEnv (bot qayta yoqilganda kuchga kiradi)
 *  - jonli sozlamalar: panel API (/api/settings, /api/mode, /api/engine, /api/account) — darhol
 *  - agent hisobi kuzatuvi: desktopAPI.readGhost/saveGhost (bot/data/ghost.json) — darhol
 * app.js dagi renderSnapshotData har 3 soniyada onControlSnapshot(s) ni chaqiradi.
 */

const CC = {
  env: {},          // Faqat openqiymat .env maydonlari
  secrets: {},      // Maxfiy kalitlar uchun faqat 'set' / '' presence belgilar
  orig: {},         // data-env maydonlarining yuklangandagi (serializatsiya qilingan) qiymati
  snap: null,       // oxirgi /api/state
  settings: null,   // /api/settings
  ghost: null,
  callStatus: null,
  sec: 'health',
  teamDirty: false,
  keyTest: {},      // env -> 'ok' | 'bad'
  pendingBypass: false,
};

const KEY_FIELDS = [
  { grp: 'telegram', env: 'TELEGRAM_BOT_TOKEN', id: 'setBotToken', label: 'Bot tokeni', hint: '<a data-ext="https://t.me/BotFather">@BotFather</a> bergan token.', secret: true, test: 'telegram', ph: '7123456789:AAH...' },
  { grp: 'telegram', env: 'OWNER_ID', id: 'setOwnerId', label: 'Egasi Telegram ID', hint: 'Faqat shu ID dan kelgan buyruqlar bajariladi. Sozlash ustasidagi «ID\'ni aniqlash» tugmasi o\'zi topadi.', ph: '123456789' },
  { grp: 'account', env: 'TG_API_ID', id: 'setTgApiId', label: 'Telegram API ID', hint: '<a data-ext="https://my.telegram.org">my.telegram.org</a> dagi ilova raqami.', ph: '12345678' },
  { grp: 'account', env: 'TG_API_HASH', id: 'setTgApiHash', label: 'Telegram API hash', hint: 'my.telegram.org dagi maxfiy satr.', secret: true },
  { grp: 'ai-main', env: 'GEMINI_API_KEY', id: 'setGeminiKey', label: 'Google Gemini', hint: 'Ovoz, maslahatchi va jonli qo\'ng\'iroq. Kalit: <a data-ext="https://aistudio.google.com/apikey">aistudio.google.com</a>', secret: true, test: 'gemini', ph: 'AIzaSy...' },
  { grp: 'ai-main', env: 'GROQ_API_KEY', id: 'setGroqKey', label: 'Groq', hint: 'Tezkor chatbot va Whisper. Kalit: <a data-ext="https://console.groq.com/keys">console.groq.com</a>', secret: true, test: 'groq', ph: 'gsk_...' },
  { grp: 'ai-main', env: 'OPENROUTER_API_KEY', id: 'setOpenRouterKey', label: 'OpenRouter', hint: 'Claude limiti tugaganda zaxira modellar. Kalit: <a data-ext="https://openrouter.ai/keys">openrouter.ai</a>', secret: true, test: 'openrouter', ph: 'sk-or-v1-...' },
  { grp: 'ai-main', env: 'DEEPSEEK_API_KEY', id: 'setDeepSeekKey', label: 'DeepSeek', hint: 'Arzon kod modeli. Kalit: <a data-ext="https://platform.deepseek.com">platform.deepseek.com</a>', secret: true, test: 'deepseek', ph: 'sk-...' },
  { grp: 'ai-extra', env: 'CEREBRAS_API_KEY', id: 'setCerebrasKey', label: 'Cerebras', secret: true, test: 'cerebras', ph: 'csk-...' },
  { grp: 'ai-extra', env: 'SAMBANOVA_API_KEY', id: 'setSambanovaKey', label: 'SambaNova', secret: true, test: 'sambanova' },
  { grp: 'ai-extra', env: 'GITHUB_MODELS_TOKEN', id: 'setGithubToken', label: 'GitHub Models', hint: 'Models: read ruxsatli token.', secret: true, test: 'github', ph: 'github_pat_...' },
  { grp: 'ai-extra', env: 'HF_TOKEN', id: 'setHfToken', label: 'Hugging Face', secret: true, test: 'huggingface', ph: 'hf_...' },
  { grp: 'ai-extra', env: 'MOONSHOT_API_KEY', id: 'setMoonshotKey', label: 'Moonshot (Kimi)', secret: true, test: 'moonshot', ph: 'sk-...' },
  { grp: 'ai-extra', env: 'COHERE_API_KEY', id: 'setCohereKey', label: 'Cohere', secret: true, test: 'cohere' },
  { grp: 'voice', env: 'AISHA_API_KEY', id: 'setAishaKey', label: 'Aisha kaliti', hint: 'Milliy «Gulnoza» ovozi uchun.', secret: true },
];
const AI_KEYS = KEY_FIELDS.filter((k) => k.grp === 'ai-main' || k.grp === 'ai-extra');
const SECRET_ENV_KEYS = new Set([...KEY_FIELDS.filter((k) => k.secret).map((k) => k.env), 'PANEL_TOKEN']);
const isSecretEnvKey = (key) => SECRET_ENV_KEYS.has(key);
const isSecretEnvField = (el) => isSecretEnvKey(el?.dataset?.env) || el?.type === 'password';
const envValue = (key) => (key in CC.secrets ? CC.secrets[key] : CC.env[key]);

const usd = (n, d = 2) => `$${(Number(n) || 0).toFixed(d)}`;
const hasVal = (v) => v != null && String(v).trim() !== '';
const fmtTime = (ms) => { if (!ms) return ''; const d = new Date(ms); const p = (x) => String(x).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const fmtDur = (ms) => { const s = Math.max(0, Math.round((ms || 0) / 1000)); if (s < 60) return `${s} s`; const m = Math.round(s / 60); if (m < 60) return `${m} daq`; return `${Math.floor(m / 60)} soat ${m % 60} daq`; };

// =============================================================================
// SOZLAMALAR: tuzilma
// =============================================================================
function buildKeyRows() {
  for (const list of $$('[data-keys]')) {
    const grp = list.getAttribute('data-keys');
    list.innerHTML = KEY_FIELDS.filter((k) => k.grp === grp).map((k) => `
      <div class="cc-row stack" data-key-row="${k.env}">
        <div class="cc-key-head">
          <span class="cc-row-label"><b>${escapeHtml(k.label)}</b>${k.hint ? `<small>${k.hint}</small>` : ''}</span>
          <span class="cc-key-state" data-key-state>Bo'sh</span>
        </div>
        <div class="cc-field">
          <input class="cc-input wide mono" type="${k.secret ? 'password' : 'text'}" id="${k.id}" data-env="${k.env}" placeholder="${escapeHtml(k.ph || '')}" autocomplete="off" spellcheck="false">
          ${k.secret ? `<button class="cc-btn ghost small" data-vis="${k.id}" type="button">Ko'rish</button>` : ''}
          ${k.test ? `<button class="cc-btn small" data-test="${k.test}" data-target="${k.id}" type="button">Tekshirish</button>` : ''}
        </div>
        <div class="cc-key-msg" data-key-msg></div>
      </div>`).join('');
  }
}

function showSection(sec) {
  if (!$(`#sec-${sec}`)) sec = 'health';
  CC.sec = sec;
  $$('.cc-nav-item').forEach((b) => b.classList.toggle('active', b.dataset.sec === sec));
  $$('.cc-sec').forEach((s) => s.classList.toggle('active', s.id === `sec-${sec}`));
  const main = $('#ccMain');
  if (main && main.parentElement) main.closest('.main-viewport')?.scrollTo({ top: 0 });
  if (sec === 'account') { loadGhost(); loadCallStatus(); }
  if (sec === 'team') loadTeam();
  if (sec === 'system') loadAudit();
  if (sec === 'security') loadSecurityAudit();
  if (sec === 'health') { loadGhost(); loadCallStatus().then(renderHealth); }
  if (sec === 'openbot') loadOpenBot(true);
}

// ---------- 🤝 OpenBot integratsiyasi (holat, agent tanlash, sinov, MCP sozlamasi) ----------
const OB = { last: null, loading: false, at: 0, testing: false, connected: null };
async function loadOpenBot(force = false) {
  if (OB.loading || (!force && OB.last && Date.now() - OB.at < 30000)) return;
  OB.loading = true;
  try {
    const r = await apiCall('/api/openbot');
    OB.last = r; OB.at = Date.now();
    renderOpenBot(r);
  } finally { OB.loading = false; }
}
function renderOpenBot(r) {
  const st = $('#ccObStatus');
  if (!st) return;
  const agentRow = $('#ccObAgentRow'); const testRow = $('#ccObTestRow'); const stepsRow = $('#ccObStepsRow'); const sel = $('#ccObAgent');
  if (!r || !('installed' in r)) { st.textContent = `Bot paneli javob bermadi: ${(r && r.error) || 'bot ishlamayapti'}`; return; }
  if (!r.connected) st.textContent = r.installed ? 'OpenBot o\'rnatilgan, lekin ulanmagan: ilova yopiq yoki hech bir agentda «Local scripts» yoqilmagan.' : 'OpenBot o\'rnatilmagan.';
  else if (!r.reachable) st.textContent = r.error || 'OpenBot javob bermadi.';
  else st.textContent = `✅ Ulangan. «Local scripts» yoqilgan agentlar: ${r.agents.length} ta.${r.agent ? ` Ishlaydi: ${r.agent.name}.` : (r.error ? ` ${r.error}` : '')}`;
  if (agentRow) agentRow.hidden = !(r.reachable && r.agents && r.agents.length);
  if (testRow) testRow.hidden = !r.agent;
  if (stepsRow) stepsRow.hidden = !!r.agent;
  if (sel && document.activeElement !== sel) {
    sel.innerHTML = '';
    if (!r.agent) sel.add(new Option('— agentni tanlang —', ''));
    for (const a of r.agents || []) sel.add(new Option(a.name, a.id));
    sel.value = r.agent ? r.agent.id : '';
  }
  const mcp = $('#ccObMcp');
  if (mcp && r.mcp) mcp.textContent = `OpenBot → Marketplace → Apps → MCP server (stdio). Buyruq: ${r.mcp.command} · argumentlar: ${r.mcp.args.join(' ')}`;
}
async function setOpenBotAgent(id) {
  if (!id) return;
  const r = await apiCall('/api/openbot', 'POST', { action: 'select', agent: id });
  if (!r || r.ok === false) showToast(`Saqlanmadi: ${(r && r.error) || 'xato'}`, 'error');
  else showToast(`OpenBot agenti: ${r.agent.name}`, 'success');
  loadOpenBot(true);
}
async function testOpenBot(btn) {
  if (OB.testing) return;
  OB.testing = true;
  const out = $('#ccObTest');
  if (btn) btn.disabled = true;
  if (out) out.textContent = 'Sinov topshirig\'i yuborildi, javob kutilmoqda (bir daqiqagacha)...';
  try {
    const r = await apiCall('/api/openbot', 'POST', { action: 'test' });
    const ok = r && r.ok === true;
    const msg = ok ? `✅ «${r.agent}» ${Math.round((r.ms || 0) / 1000)} soniyada javob berdi: ${String(r.answer || '').slice(0, 120)}`
      : `⚠️ Sinov o'tmadi: ${(r && (r.error || r.status)) || 'javob yo\'q'}`;
    if (out) out.textContent = msg;
    showToast(ok ? 'OpenBot ishlayapti' : 'OpenBot sinovi o\'tmadi', ok ? 'success' : 'error');
  } finally { OB.testing = false; if (btn) btn.disabled = false; }
}
async function copyOpenBotMcp() {
  if (!OB.last || !OB.last.mcp) await loadOpenBot(true);
  const m = OB.last && OB.last.mcp;
  if (!m) return showToast('MCP sozlamasi olinmadi: bot ishlayaptimi?', 'error');
  try { await navigator.clipboard.writeText(m.json); showToast('MCP sozlamasi nusxalandi (Claude Desktop / Cursor / OpenBot uchun).', 'success'); }
  catch { showToast('Nusxalab bo\'lmadi.', 'error'); }
}

/** Boshqa joylardan: switchView('settings') + bo'lim */
function openSettings(sec) {
  switchView('settings');
  showSection(sec || 'health');
}

// ---------- .env maydonlari ----------
function envFields() { return $$('[data-env]'); }
function envRaw(el, vars) {
  // Maxfiy maydonlara saqlanishgan qiymat hech qachon to'ldirilmaydi.
  if (isSecretEnvField(el)) return '';
  const k = el.dataset.env;
  const v = vars[k];
  return v == null || v === '' ? (el.dataset.default ?? '') : String(v);
}
function serialize(el) {
  if (el.type === 'checkbox') return el.checked ? (el.dataset.on ?? '1') : (el.dataset.off ?? '0');
  return String(el.value ?? '').trim();
}
function applyEnvToField(el, vars) {
  const raw = envRaw(el, vars);
  if (el.type === 'checkbox') {
    const on = el.dataset.on ?? '1'; const off = el.dataset.off ?? '0'; const def = el.dataset.default ?? off;
    el.checked = def === on ? raw !== off : raw === on;
  } else if (el.tagName === 'SELECT') {
    if (raw && ![...el.options].some((o) => o.value === raw)) el.add(new Option(raw, raw));
    el.value = raw;
  } else {
    el.value = raw;
  }
  CC.orig[el.dataset.env] = serialize(el);
}

async function loadSettingsFromEnv() {
  if (!window.desktopAPI) return;
  try {
    const res = await desktopAPI.readEnv();
    if (!res || res.error) {
      const error = res?.error || 'Javob kelmadi';
      console.warn('Sozlamalarni o\'qishda xato:', error);
      showToast(`Sozlamalarni o'qib bo'lmadi: ${error}`, 'error');
      return;
    }
    CC.env = res.vars || {};
    CC.secrets = res.secrets || {};
    for (const el of envFields()) applyEnvToField(el, CC.env);
    markDirty();
    renderKeyStates();
    const fm = Number(CC.env.FULL_MODE_MINUTES) || 60;
    $$('[data-full-min]').forEach((e) => { e.textContent = fm; });
    renderHealth();
  } catch (err) {
    console.warn('Sozlamalarni o\'qishda xato:', err);
  }
}

function dirtyMap() {
  const out = {};
  for (const el of envFields()) {
    const k = el.dataset.env; const v = serialize(el);
    if (v !== (CC.orig[k] ?? '')) out[k] = v;
  }
  return out;
}
function markDirty() {
  const d = dirtyMap(); const n = Object.keys(d).length;
  for (const el of envFields()) (el.closest('.cc-row') || el.parentElement).classList.toggle('dirty', el.dataset.env in d);
  const bar = $('#ccSaveBar');
  if (bar) bar.hidden = n === 0;
  const t = $('#ccSaveText');
  if (t) t.textContent = `${n} ta o'zgarish saqlanmagan`;
  renderDiff(d);
}

// ---------- Pro: saqlanmagan o'zgarishlar farqi (diff) ----------
function envLabel(env) {
  const k = KEY_FIELDS.find((f) => f.env === env);
  if (k) return k.label;
  const el = envFields().find((f) => f.dataset.env === env);
  return el?.closest('.cc-row')?.querySelector('.cc-row-label b')?.textContent || env;
}
function diffValue(env, val) {
  const el = envFields().find((f) => f.dataset.env === env);
  const secret = el?.type === 'password' || KEY_FIELDS.find((f) => f.env === env)?.secret;
  if (secret && val) return '••••••••';
  if (!val) return '<i>bo\'sh</i>';
  const s = String(val);
  return escapeHtml(s.length > 60 ? `${s.slice(0, 60)}…` : s);
}
function renderDiff(d) {
  const box = $('#ccDiff');
  if (!box) return;
  const entries = Object.keys(d);
  box.innerHTML = entries.length
    ? entries.map((env) => `<div class="cc-diff-row"><b>${escapeHtml(envLabel(env))}</b><span>${diffValue(env, CC.orig[env] ?? '')} → ${diffValue(env, d[env])}</span></div>`).join('')
    : '<div class="cc-diff-row"><span>Farq yo\'q.</span></div>';
}

function validateEnv(d) {
  for (const el of envFields()) {
    if (!(el.dataset.env in d) || el.type !== 'number') continue;
    const v = Number(el.value); const min = el.min !== '' ? Number(el.min) : -Infinity; const max = el.max !== '' ? Number(el.max) : Infinity;
    if (el.value.trim() === '' || !Number.isFinite(v) || v < min || v > max) {
      el.focus();
      const label = el.closest('.cc-row')?.querySelector('b')?.textContent || el.dataset.env;
      return `«${label}»: ${min} dan ${max} gacha son kiriting.`;
    }
  }
  return null;
}

async function saveEnv({ restart = false } = {}) {
  const d = dirtyMap();
  if (!Object.keys(d).length && !restart) return;
  const err = validateEnv(d);
  if (err) return showToast(err, 'warn');
  if (Object.keys(d).length) {
    let res;
    try { res = await desktopAPI.saveEnv(d); }
    catch (e) { return showToast(`Saqlanmadi: ${e.message}`, 'error'); }
    if (!res || !res.ok) return showToast(`Saqlanmadi: ${res?.error || "Noma'lum xato"}`, 'error');
    if (res.secrets) CC.secrets = { ...CC.secrets, ...res.secrets };
    for (const [key, value] of Object.entries(d)) {
      if (isSecretEnvKey(key)) {
        // Kalitning o'zi renderer xotirasida qolmaydi; faqat presence yangilanadi.
        if (value) CC.secrets[key] = 'set';
        delete CC.keyTest[key];
      } else {
        CC.env[key] = value;
      }
    }
    for (const el of envFields()) {
      const key = el.dataset.env;
      if (isSecretEnvField(el)) {
        el.value = '';
        CC.orig[key] = '';
      } else {
        CC.orig[key] = serialize(el);
      }
    }
    markDirty();
    renderKeyStates();
    renderHealth();
  }
  if (restart) return restartBot();
  showToast(`Saqlandi. Bot qayta yoqilganda kuchga kiradi.`, 'success');
}

async function restartBot() {
  if (CC.snap?.current) {
    const ok = window.confirm(`Hozir ish bajarilmoqda: «${String(CC.snap.current.text || '').slice(0, 80)}». Qayta yoqilsa, u to'xtaydi. Davom etilsinmi?`);
    if (!ok) return;
  }
  showToast('Bot qayta ishga tushirilmoqda...', 'info');
  try {
    const st = await desktopAPI.restartServer();
    if (st?.error) showToast(`Qayta yoqish xatosi: ${st.error}`, 'error');
  } catch (e) { showToast(`Qayta yoqish xatosi: ${e.message}`, 'error'); }
}

// ---------- kalitlar ----------
function renderKeyStates() {
  for (const k of KEY_FIELDS) {
    const row = $(`[data-key-row="${k.env}"]`);
    if (!row) continue;
    const st = row.querySelector('[data-key-state]');
    const saved = hasVal(envValue(k.env));
    const tested = CC.keyTest[k.env];
    if (tested === 'ok') { st.dataset.s = 'ok'; st.textContent = 'Ishlayapti'; }
    else if (tested === 'bad') { st.dataset.s = 'bad'; st.textContent = 'Xato'; }
    else if (saved) { st.dataset.s = 'set'; st.textContent = 'Saqlangan'; }
    else { st.dataset.s = ''; st.textContent = 'Bo\'sh'; }
  }
}

async function testKey(btn) {
  const input = $(`#${btn.dataset.target}`);
  const row = btn.closest('[data-key-row]');
  const msg = row?.querySelector('[data-key-msg]');
  const env = row?.dataset.keyRow;
  const key = input?.value.trim();
  if (!key) return showToast('Avval kalitni kiriting.', 'warn');
  btn.disabled = true; const old = btn.textContent; btn.textContent = 'Tekshirilmoqda';
  if (msg) { msg.dataset.s = ''; msg.textContent = 'Provayderga ulanilmoqda...'; }
  try {
    const res = await desktopAPI.testKey(btn.dataset.test, key);
    CC.keyTest[env] = res && res.ok ? 'ok' : 'bad';
    if (msg) { msg.dataset.s = res && res.ok ? 'ok' : 'bad'; msg.textContent = res && res.ok ? (res.message || 'Kalit ishlayapti.') : (res?.error || 'Ulanib bo\'lmadi.'); }
  } catch (e) {
    CC.keyTest[env] = 'bad';
    if (msg) { msg.dataset.s = 'bad'; msg.textContent = e.message; }
  } finally {
    btn.disabled = false; btn.textContent = old;
    renderKeyStates();
  }
}

// ---------- jonli: rejim, yo'nalish, dvigatel, avto-yuborish ----------
function modeState(s) {
  const auto = s?.settings?.automation || {};
  if (!s) return { key: null };
  if (s.mode === 'full' && auto.permanent_full) return { key: 'bypass', auto };
  if (s.mode === 'full') return { key: 'full', auto, left: s.fullUntil ? s.fullUntil - Date.now() : 0 };
  return { key: 'safe', auto, suspended: !!auto.permanent_full };
}

function renderAutomation(s) {
  const m = modeState(s);
  $$('#ccModeDial .cc-dial-stop').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === m.key)));
  const now = $('#ccModeNow');
  if (now && m.key) {
    if (m.key === 'bypass') now.innerHTML = '<b>Doimiy to\'liq ruxsat yoqilgan.</b> Jamoa agentlari har qanday buyruqni so\'ramasdan bajaradi. Darhol to\'xtatish: Telegramda ⚙️ Sozlamalar → 🔐 Ruxsat rejimi → 🛡 Xavfsiz.';
    else if (m.key === 'full') now.innerHTML = `<b>To'liq rejim, vaqtincha.</b> ${m.left > 0 ? `Yana ${fmtDur(m.left)} dan keyin xavfsizga qaytadi.` : 'Tez orada xavfsizga qaytadi.'}`;
    else if (m.suspended) now.innerHTML = '<b>Xavfsiz.</b> Doimiy to\'liq ruxsat yoqiq, lekin Telegramdan to\'xtatib qo\'yilgan. Davom ettirish uchun «To\'liq, doimiy» ni bosing.';
    else now.innerHTML = '<b>Xavfsiz.</b> Agentlar faqat ruxsat berilgan buyruqlarni ishlatadi.';
  }
  if (window.SettingsHome) window.SettingsHome.sync(s); // yo'nalish, dvigatel, ish uslubi, ovozli javob, token
  $$('[data-auto]').forEach((el) => { if (!el.dataset.busy) el.checked = !!m.auto?.[el.dataset.auto]; });
}

async function refreshSnapshot() {
  const s = await apiCall('/api/state');
  if (s && s.now && typeof renderSnapshotData === 'function') renderSnapshotData(s);
}

async function setPermission(target) {
  const dial = $('#ccModeDial');
  const m = modeState(CC.snap);
  if (target === 'bypass' && !CC.pendingBypass) {
    if (m.key === 'bypass') return;
    $('#ccBypassConfirm').hidden = false;
    $('#ccBypassYes').focus();
    return;
  }
  $('#ccBypassConfirm').hidden = true;
  CC.pendingBypass = false;
  dial?.classList.add('busy');
  try {
    let r;
    if (target === 'bypass') {
      r = await apiCall('/api/settings', 'POST', { automation: { permanent_full: true } });
    } else {
      if (m.auto?.permanent_full) {
        r = await apiCall('/api/settings', 'POST', { automation: { permanent_full: false } });
        if (r && r.ok === false) throw new Error(r.error);
      }
      r = await apiCall('/api/mode', 'POST', { mode: target === 'full' ? 'full' : 'safe' });
    }
    if (r && r.ok === false) throw new Error(r.error || 'so\'rov bajarilmadi');
    showToast(target === 'bypass' ? 'Doimiy to\'liq ruxsat yoqildi. Telegramga xabar yuborildi.' : target === 'full' ? 'To\'liq rejim vaqtincha yoqildi.' : 'Xavfsiz rejim yoqildi.', target === 'safe' ? 'success' : 'warn');
  } catch (e) {
    showToast(`Rejim o'zgarmadi: ${e.message}`, 'error');
  } finally {
    dial?.classList.remove('busy');
    await refreshSnapshot();
  }
}

const AUTO_MSG = {
  account_auto_send: ['Buyruqlaringiz endi tasdiqsiz yuboriladi.', 'Har bir xabar oldidan tasdiq so\'raladi.'],
  computer_control: ['Kompyuter boshqaruvi yoqildi: to\'liq rejimdagi jamoa ishlari ekran, sichqoncha va klaviaturadan foydalanadi.', 'Kompyuter boshqaruvi o\'chirildi.'],
};
async function setAutoSend(el) {
  const key = el.dataset.auto;
  if (!AUTO_MSG[key]) return;
  el.dataset.busy = '1';
  const val = el.checked;
  const r = await apiCall('/api/settings', 'POST', { automation: { [key]: val } });
  delete el.dataset.busy;
  if (r && r.ok === false) { el.checked = !val; return showToast(`Saqlanmadi: ${r.error}`, 'error'); }
  $$(`[data-auto="${key}"]`).forEach((x) => { x.checked = val; });
  showToast(AUTO_MSG[key][val ? 0 : 1], 'success');
  refreshSnapshot();
}

async function setRoute(route) {
  const r = await apiCall('/api/settings', 'POST', { route });
  if (r && r.ok === false) return showToast(`Saqlanmadi: ${r.error}`, 'error');
  showToast('Yo\'nalish saqlandi.', 'success');
  refreshSnapshot();
}

async function setEngine(engine) {
  const r = await apiCall('/api/engine', 'POST', { engine });
  if (r && r.ok === false) { showToast(`Saqlanmadi: ${r.error}`, 'error'); refreshSnapshot(); return; }
  showToast(`AI dvigateli: ${r?.engine || engine}`, 'success');
  refreshSnapshot();
}

// ---------- agent hisobi ----------
async function loadGhost() {
  if (!window.desktopAPI?.readGhost) return;
  const r = await desktopAPI.readGhost();
  if (!r || !r.ok) return;
  CC.ghost = r.settings;
  $$('[data-ghost]').forEach((el) => { el.checked = !!CC.ghost[el.dataset.ghost]; });
  const master = !!CC.ghost.enabled;
  $$('[data-ghost]').forEach((el) => { if (el.dataset.ghost !== 'enabled' && el.dataset.ghost !== 'voice_reply') el.disabled = !master; });
}
async function setGhost(el) {
  const r = await desktopAPI.saveGhost({ [el.dataset.ghost]: el.checked });
  if (!r || !r.ok) { el.checked = !el.checked; return showToast(`Saqlanmadi: ${r?.error || ''}`, 'error'); }
  CC.ghost = r.settings;
  loadGhost();
  showToast('Saqlandi, darhol ishlaydi.', 'success');
}

function updateSidecarStatusChip(r) {
  const el = document.getElementById('sidecarStatusChip');
  if (!el) return;
  const enabled = r?.config?.enabled;
  el.textContent = enabled === false ? 'O\'chiq' : r?.sidecar ? (r?.ok === false ? 'Sozlanmagan' : 'Onlayn') : 'Ulanmagan';
  el.title = r?.sidecarReason || r?.reason || r?.error || '';
}

async function loadCallStatus() {
  const r = await apiCall('/api/call-status');
  CC.callStatus = r && r.ok !== false ? r : { sidecar: null, sidecarReason: r?.error || '' };
  updateSidecarStatusChip(CC.callStatus);
  const line = $('#ccAcctStatus');
  if (line) {
    const st = acctState();
    line.innerHTML = `<span class="pip" data-s="${st.s}"></span><span>${escapeHtml(st.text)}</span>`;
  }
  return CC.callStatus;
}
function acctState() {
  const c = CC.callStatus; const s = CC.snap;
  const enabled = c?.config?.enabled ?? s?.call?.enabled;
  if (enabled === false) return { s: 'warn', short: 'o\'chiq', text: 'Agent hisobi xizmati o\'chiq. Pastdagi «Agent hisobi va qo\'ng\'iroqlar» ni yoqing va botni qayta ishga tushiring.' };
  if (c?.sidecar === true) return { s: 'ok', short: 'onlayn', text: 'Agent hisobi onlayn: xabar yuborish, o\'qish va qo\'ng\'iroqqa tayyor.' };
  if (c?.sidecar === false) return { s: 'bad', short: 'ulanmagan', text: `Agent hisobi ulanmagan: ${c.sidecarReason || 'sidecar javob bermayapti'}. Sozlash ustasi → Agent hisobi orqali qayta ulang.` };
  return { s: '', short: 'tekshirilmoqda', text: 'Hisob holati tekshirilmoqda' };
}

async function accountAction(action, peer) {
  const out = $('#ccAcctOut');
  if (!out) return;
  out.hidden = false;
  out.innerHTML = '<div class="cc-feed-empty">Yuklanmoqda...</div>';
  const r = await apiCall('/api/account', 'POST', { action, peer });
  if (!r || r.ok === false) { out.innerHTML = `<div class="cc-feed-empty">${escapeHtml(r?.error || 'Javob kelmadi')}</div>`; return; }
  if (r.dialogs) {
    out.innerHTML = r.dialogs.length ? r.dialogs.map((d) => `<button class="cc-feed-item" type="button" data-peer="${escapeHtml(String(d.id ?? d.peer ?? d.username ?? d.name))}"><b>${escapeHtml(d.name || d.title || '')}</b><span>${escapeHtml(d.last || d.text || (d.unread ? `${d.unread} ta o'qilmagan` : ''))}</span><time>${d.unread ? `${d.unread} yangi` : ''}</time></button>`).join('') : '<div class="cc-feed-empty">Suhbatlar topilmadi.</div>';
    return;
  }
  const msgs = r.messages || [];
  out.innerHTML = msgs.length ? msgs.map((x) => `<div class="cc-feed-item"><b>${escapeHtml(x.from_name || x.from || (x.out ? 'Agent' : ''))}</b><span>${escapeHtml(x.text || (x.media ? `[${x.media}]` : ''))}</span><time>${x.date ? fmtTime(Number(x.date) * (Number(x.date) < 1e12 ? 1000 : 1)) : ''}</time></div>`).join('') : `<div class="cc-feed-empty">${action === 'tekshir' ? 'So\'nggi 24 soatda yangi xabar yo\'q.' : 'Xabar yo\'q.'}</div>`;
}

// ---------- AI jamoa ----------
const DEPARTMENT_NAMES = {
  jarvis: 'AI yadrosi', kibriddin: 'Boshqaruv bo’limi', reception: 'Qabulxona bo’limi',
  peter: 'Arxitektura bo’limi', mark: 'Dizayn bo’limi', jackson: 'Muhendislik bo’limi',
  tester: 'Sifat va xavfsizlik bo’limi', 'abbos-marketing': 'Media va taqdimot bo’limi', gemini: 'Kognitiv tahlil bo’limi',
};
async function loadTeam(force = false) {
  if (CC.teamDirty && !force) return;
  const s = await apiCall('/api/settings');
  if (!s || s.ok === false) return;
  CC.settings = s;
  $$('[data-team]').forEach((el) => { el.value = s[el.dataset.team] || ''; });
  const box = $('#ccAgents');
  if (box) {
    const agentColor = (value) => /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(value || '')) ? value : '#6366f1';
    const H = window.SettingsHome || { SUB_AGENTS: [], MODELS: [] }; const w = s.work || {};
    const options = (cur) => H.MODELS.map(([v, t]) => `<option value="${v}"${v === (cur || '') ? ' selected' : ''}>${escapeHtml(v ? t : 'Avto')}</option>`).join('');
    box.innerHTML = Object.entries(s.agents || {}).map(([key, a]) => `
      <div class="cc-agent${a.active === false ? ' off' : ''}" data-agent="${escapeHtml(key)}" style="--agent-c:${/^#[0-9a-f]{3,8}$/i.test(a.color || '') ? a.color : 'var(--cc-accent)'}">
        <span class="cc-agent-icon agent-avatar" data-agent-avatar="${escapeHtml(key)}" data-agent="${escapeHtml(key)}" data-name="${escapeHtml(a.name || key)}" data-color="${escapeHtml(agentColor(a.color))}" style="--avatar-c:${escapeHtml(agentColor(a.color))}">${escapeHtml(a.icon || '•')}</span>
        <span class="cc-agent-id"><input class="cc-input" data-f="name" value="${escapeHtml(a.name || '')}" maxlength="40" aria-label="Ism"><small>${escapeHtml([a.departmentName || DEPARTMENT_NAMES[key] || '', a.title || a.role || key].filter(Boolean).join(' · '))}</small></span>
        ${key === 'reception' ? '<span class="cc-agent-model">Tezkor suhbat AI (kalitlar bo\'limida)</span>' : `<select class="cc-select" data-f="model" aria-label="${escapeHtml(a.name || key)} modeli">${options(key === 'kibriddin' ? w.model : (w.models || {})[key])}</select>`}
        ${H.SUB_AGENTS.includes(key) ? `<span class="cc-switch" title="Ishlaydi yoki dam oladi"><input type="checkbox" data-f="active" ${a.active === false ? '' : 'checked'} aria-label="${escapeHtml(a.name || key)} ishlasin"><i></i></span>` : '<span></span>'}
      </div>`).join('');
    window.StudioIcons?.hydrateAvatars?.(box);
  }
  setTeamDirty(false);
}
function setTeamDirty(v) {
  CC.teamDirty = v;
  const t = $('#ccTeamDirty');
  if (t) t.textContent = v ? 'Saqlanmagan o\'zgarishlar bor' : '';
}
async function saveTeam() {
  const cur = CC.settings || {};
  const patch = {};
  $$('[data-team]').forEach((el) => { const v = el.value.trim(); if (v) patch[el.dataset.team] = v; });
  const agents = {}; const was = cur.work || {}; const work = {}; const models = {};
  $$('#ccAgents [data-agent]').forEach((row) => {
    const key = row.dataset.agent; const base = cur.agents?.[key] || {};
    const name = row.querySelector('[data-f="name"]').value.trim() || base.name;
    const sel = row.querySelector('[data-f="model"]'); const sw = row.querySelector('[data-f="active"]');
    const active = sw ? sw.checked : true;
    if (sel && key === 'kibriddin') { if (sel.value !== (was.model || '')) work.model = sel.value; }
    else if (sel && sel.value !== ((was.models || {})[key] || '')) models[key] = sel.value;
    if (name !== base.name || active !== (base.active !== false)) agents[key] = { ...base, name, active };
  });
  if (Object.keys(models).length) work.models = models;
  if (Object.keys(work).length) patch.work = work;
  if (Object.keys(agents).length) patch.agents = agents;
  const r = await apiCall('/api/settings', 'POST', patch);
  if (!r || r.ok === false) return showToast(`Saqlanmadi: ${r?.error || ''}`, 'error');
  setTeamDirty(false);
  await loadTeam(true);
  showToast('Jamoa saqlandi.', 'success');
  refreshSnapshot();
}

// ---------- jurnal ----------
async function loadAudit() {
  const list = $('#ccAuditList');
  if (!list) return;
  const r = await apiCall('/api/audit?n=40');
  const items = Array.isArray(r) ? r.slice().reverse() : [];
  list.innerHTML = items.length ? items.map((e) => `<li><time>${fmtTime(e.t)}</time><span class="t">${escapeHtml(e.type || '')}</span><span class="d" title="${escapeHtml(e.detail || '')}">${escapeHtml(e.detail || '')}</span></li>`).join('') : '<li><span class="d">Jurnal bo\'sh.</span></li>';
}

// ---------- umumiy holat ----------
function healthItems() {
  const s = CC.snap; const v = CC.env;
  const items = [];
  const running = !!state.server?.running;
  items.push({ e: '⚡', c: '#ffd60a', s: running ? 'ok' : 'bad', t: running ? 'Bot ishlayapti' : 'Bot to\'xtagan', d: running ? (state.server.external ? `Fon rejimida, PID ${state.server.pid}` : `PID ${state.server.pid}`) : 'Bot to\'xtagan. Ichki terminaldan ishga tushiring.', go: null, view: 'terminal' });
  items.push({ e: '🤖', c: '#2aabee', s: hasVal(envValue('TELEGRAM_BOT_TOKEN')) && hasVal(v.OWNER_ID) ? 'ok' : 'bad', t: 'Telegram bot ulangan', d: hasVal(envValue('TELEGRAM_BOT_TOKEN')) ? (hasVal(v.OWNER_ID) ? 'Token va egasi ID saqlangan.' : 'Egasi ID kiritilmagan.') : 'Bot tokeni kiritilmagan.', go: 'telegram' });
  const a = acctState();
  items.push({ e: '✈️', c: '#2aabee', s: a.s || 'warn', t: 'Agent hisobi', d: a.text, go: 'account' });
  const keys = AI_KEYS.filter((k) => hasVal(envValue(k.env)));
  const bad = AI_KEYS.filter((k) => CC.keyTest[k.env] === 'bad');
  items.push({ e: '🔑', c: '#ffd60a', s: !keys.length ? 'bad' : bad.length ? 'warn' : 'ok', t: 'AI kalitlari', d: keys.length ? `${keys.length} ta provayder kaliti saqlangan${bad.length ? `, ${bad.length} tasi tekshiruvdan o'tmadi` : ''}.` : 'Hech qanday AI kaliti yo\'q: chatbot va ovoz ishlamaydi.', go: 'models' });
  const m = modeState(s);
  if (m.key) items.push({ e: '🔐', c: '#ff9f0a', s: m.key === 'bypass' ? 'warn' : 'ok', t: 'Ruxsat rejimi', d: m.key === 'bypass' ? 'Doimiy to\'liq ruxsat: agentlar so\'ramasdan bajaradi. Bu sizning tanlovingiz.' : m.key === 'full' ? 'Vaqtincha to\'liq rejim.' : 'Xavfsiz rejim.', go: 'automation' });
  const mem = s?.memory;
  items.push({ e: '🧠', c: '#ff6fae', s: mem?.ok ? 'ok' : 'warn', t: 'Obsidian xotirasi', d: mem?.ok ? `${mem.vault}: ${mem.notes} ta qayd.` : hasVal(v.OBSIDIAN_VAULT) ? (mem?.reason || 'Vault topilmadi.') : 'Ulanmagan. Agentlar o\'tgan ishlarni eslab qolmaydi.', go: 'system' });
  items.push({ e: '🎙️', c: '#ff9f0a', s: s?.voice?.ok ? 'ok' : 'warn', t: 'Ovozni tanish', d: s?.voice?.ok ? `${s.voice.provider} orqali.` : 'Ovozli xabarlar matnga aylanmaydi. Gemini yoki Groq kalitini kiriting.', go: 'voice' });
  return items;
}
function renderHealth() {
  const items = healthItems();
  const list = $('#ccHealthList');
  const rank = { bad: 0, warn: 1, ok: 2 };
  const shown = items.slice().sort((x, y) => (rank[x.s] ?? 1) - (rank[y.s] ?? 1)); // muammolar tepada
  const key = JSON.stringify(shown);
  if (list && list.dataset.key !== key) {
    list.dataset.key = key;
    list.innerHTML = shown.map((i, idx) => `
      <li class="cc-check" data-s="${i.s}" data-health="${idx}" tabindex="0" role="button">
        <span class="mac-tile" data-tile="${i.c}" aria-hidden="true">${i.e}</span>
        <span class="cc-check-text"><b>${escapeHtml(i.t)}</b><span>${escapeHtml(i.d)}</span></span>
        <span class="sh-dot" aria-label="${i.s === 'ok' ? 'joyida' : i.s === 'bad' ? 'muammo' : 'e\'tibor kerak'}">${i.s === 'ok' ? '✓' : i.s === 'bad' ? '×' : '!'}</span>
      </li>`).join('');
    list.querySelectorAll('[data-health]').forEach((b) => {
      b.querySelector('.mac-tile')?.style.setProperty('--tile', shown[Number(b.dataset.health)].c);
      const open = () => { const it = shown[Number(b.dataset.health)]; if (it.go) showSection(it.go); else if (it.view) switchView(it.view); };
      b.addEventListener('click', open);
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
  }
  const okN = items.filter((i) => i.s === 'ok').length; const badN = items.filter((i) => i.s === 'bad').length;
  const num = $('#ccScoreNum'); if (num) num.textContent = `${okN}/${items.length}`;
  const title = $('#ccScoreTitle'); if (title) title.textContent = badN ? `${badN} ta muammo bor` : okN === items.length ? 'Hammasi tayyor' : 'Ishlaydi, lekin e\'tibor kerak';
  if (window.SettingsHome) window.SettingsHome.ring(okN, items.length, badN ? 'bad' : okN === items.length ? 'ok' : 'warn');
  const sub = $('#ccScoreSub'); if (sub) sub.textContent = badN ? 'Pastdagi qizil qatorni bosing: shu joy sozlanmaguncha bot to\'liq ishlamaydi.' : okN === items.length ? 'Bot, Telegram, AI kalitlari va xotira joyida. Quyida hamma asosiy boshqaruv.' : 'Sariq belgilar ixtiyoriy, lekin sozlash tavsiya etiladi.';
  const rail = $('#ccRailSummary'); if (rail) rail.textContent = badN ? `${badN} ta muammo, ${okN} tasi joyida` : `${okN} tadan ${items.length} tasi joyida`;
  // bo'lim nuqtalari
  const pip = (sec, s) => { const p = $(`.cc-nav [data-pip="${sec}"]`); if (p) p.dataset.s = s; };
  const worst = (arr) => arr.includes('bad') ? 'bad' : arr.includes('warn') ? 'warn' : 'ok';
  pip('health', badN ? 'bad' : worst(items.map((i) => i.s)));
  pip('telegram', items[1].s);
  pip('account', items[2].s);
  pip('models', items[3].s);
  const m = modeState(CC.snap); pip('automation', m.key === 'bypass' ? 'bypass' : m.key === 'full' ? 'warn' : 'ok');
  pip('system', items.find((i) => i.go === 'system')?.s || '');
  pip('voice', items.find((i) => i.go === 'voice')?.s || '');
  pip('team', 'ok'); pip('work', 'ok');
  pip('openbot', CC.snap?.openbot ? (CC.snap.openbot.connected || !CC.snap.openbot.installed ? 'ok' : 'warn') : '');
  const secItems = securityItems();
  const secBad = secItems.filter((i) => i.s === 'bad').length;
  pip('security', secBad ? 'bad' : secItems.some((i) => i.s === 'warn') ? 'warn' : 'ok');
}

// =============================================================================
// BOSH PANEL
// =============================================================================
function setText(id, t) { const el = $(id); if (el) el.textContent = t; }
function setPip(id, s) { const el = $(id); if (el) el.dataset.s = s; }

function renderOverview(s) {
  const running = !!state.server?.running;
  const team = s.teamName || 'Jamoa';
  const cur = s.current;
  const queue = Array.isArray(s.queue) ? s.queue : [];
  const m = modeState(s);

  // Sarlavha: hozir nima bo'lyapti
  if (!running) setText('#ovHeadline', 'Bot to\'xtagan');
  else if (cur) {
    const step = (cur.steps || []).find((x) => x.status === 'running');
    const who = step ? (s.agents?.find?.((a) => a.key === step.agent)?.name || step.agent) : team;
    setText('#ovHeadline', `${who} ishlayapti: «${String(cur.text || '').replace(/^\[[^\]]*\]:\s*/, '').slice(0, 70)}${String(cur.text || '').length > 70 ? '…' : ''}»`);
  } else setText('#ovHeadline', queue.length ? `${team}: navbatda ${queue.length} ta ish` : `${team} bo'sh, yangi vazifa kutmoqda`);
  const modeWord = m.key === 'bypass' ? 'doimiy to\'liq ruxsat bilan (so\'rovsiz)' : m.key === 'full' ? `vaqtincha to'liq rejimda${m.left > 0 ? `, yana ${fmtDur(m.left)}` : ''}` : 'xavfsiz rejimda';
  const up = s.startedAt ? fmtDur(Date.now() - s.startedAt) : '';
  setText('#ovSub', running ? `Agentlar ${modeWord} ishlaydi. Suhbat AI: ${s.engine || 'avto'}.${up ? ` Bot ${up} dan beri ishlayapti.` : ''}` : 'Ichki terminal bo\'limidan botni ishga tushiring.');

  // Holat qatori
  setPip('#ovPipBot', running ? 'ok' : 'bad'); setText('#ovValBot', running ? (state.server.external ? 'fon rejimida' : 'ishlayapti') : 'to\'xtagan');
  const tgOk = hasVal(envValue('TELEGRAM_BOT_TOKEN')) && hasVal(CC.env.OWNER_ID);
  setPip('#ovPipTg', tgOk ? 'ok' : 'bad'); setText('#ovValTg', tgOk ? 'ulangan' : 'sozlanmagan');
  const a = acctState(); setPip('#ovPipAcct', a.s); setText('#ovValAcct', a.short);
  const ai = s.ai || {};
  setPip('#ovPipAi', ai.limited || ai.limitUntil ? 'warn' : 'ok'); setText('#ovValAi', s.engine || 'avto');
  setPip('#ovPipMode', m.key === 'bypass' ? 'bypass' : m.key === 'full' ? 'warn' : 'ok');
  setText('#ovValMode', m.key === 'bypass' ? 'doimiy to\'liq' : m.key === 'full' ? 'to\'liq, vaqtincha' : 'xavfsiz');
  const mc = $('#ovCellMode'); if (mc) mc.dataset.s = m.key || '';

  // KPI
  const cost = s.cost || {};
  const daily = Array.isArray(s.daily) ? s.daily : [];
  const yesterday = daily.length >= 2 ? daily[daily.length - 2].cost : null;
  setText('#ovKpiToday', usd(cost.today));
  setText('#ovKpiTodaySub', yesterday != null ? `kecha ${usd(yesterday)}` : '');
  setText('#ovKpiWeek', usd(cost.week));
  setText('#ovKpiWeekSub', `jami ${usd(cost.total)}`);
  const hist = Array.isArray(s.history) ? s.history : [];
  const doneN = hist.filter((h) => h.status === 'done').length;
  setText('#ovKpiJobs', String(Math.max(Number(cost.jobs) || 0, hist.length)));
  setText('#ovKpiJobsSub', hist.length ? `oxirgi ${hist.length} tadan ${doneN} tasi muvaffaqiyatli` : 'hali ish yo\'q');
  const projs = Array.isArray(s.projects) ? s.projects : [];
  setText('#ovKpiProjects', String(projs.length));
  const lastP = projs.slice().sort((x, y) => (y.mtime || 0) - (x.mtime || 0))[0];
  setText('#ovKpiProjectsSub', lastP ? `oxirgisi: ${lastP.name}` : '');

  renderCostChart(daily);
  renderOutcome(hist);
  renderNow(s, cur, queue);
  renderRecent(hist);
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const f of [1, 2, 2.5, 5, 10]) if (f * p >= v) return f * p;
  return 10 * p;
}

let lastChartKey = '';
function renderCostChart(daily) {
  const box = $('#ovCostChart');
  if (!box) return;
  const key = JSON.stringify(daily) + box.clientWidth;
  if (key === lastChartKey) return;
  lastChartKey = key;
  box.innerHTML = '';
  if (!daily.length) { box.innerHTML = '<div class="ov-empty">Hali xarajat yo\'q. Birinchi vazifadan keyin shu yerda ko\'rinadi.</div>'; return; }

  const W = Math.max(320, box.clientWidth || 640); const H = 220;
  const padL = 44; const padR = 8; const padT = 18; const padB = 26;
  const plotW = W - padL - padR; const plotH = H - padT - padB;
  const max = niceMax(Math.max(...daily.map((d) => d.cost || 0)));
  const ticks = 4;
  const stepV = max / ticks; const axisDec = stepV < 1 ? 2 : stepV % 1 ? 1 : 0;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (parent) parent.appendChild(n); return n; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Kunlik AI xarajati, so'nggi ${daily.length} kun` });

  for (let i = 0; i <= ticks; i++) {
    const v = (max / ticks) * i; const y = padT + plotH - (v / max) * plotH;
    el('line', { class: 'grid', x1: padL, x2: W - padR, y1: y, y2: y }, svg);
    const t = el('text', { class: 'axis-t', x: padL - 8, y: y + 4, 'text-anchor': 'end' }, svg);
    t.textContent = `${v.toFixed(axisDec)}`;
  }

  const band = plotW / daily.length;
  const bw = Math.min(24, Math.max(6, band - 2 * Math.max(2, band * 0.18)));
  const r = Math.min(4, bw / 2);
  const tip = document.createElement('div'); tip.className = 'ov-tip'; tip.hidden = true;
  const maxIdx = daily.reduce((bi, d, i, arr) => ((d.cost || 0) > (arr[bi].cost || 0) ? i : bi), 0);
  const fmtDay = (iso) => { const [, mo, da] = String(iso).split('-'); return `${da}.${mo}`; };

  daily.forEach((d, i) => {
    const v = d.cost || 0; const h = Math.max(v > 0 ? 2 : 0, (v / max) * plotH);
    const cx = padL + band * i + band / 2; const x = cx - bw / 2; const y0 = padT + plotH; const y = y0 - h;
    const g = el('g', { class: `ov-bar${i === daily.length - 1 ? ' today' : ''}`, tabindex: '0', role: 'listitem', 'aria-label': `${fmtDay(d.date)}: ${usd(v, 3)}` }, svg);
    el('rect', { class: 'hit', x: padL + band * i, y: padT, width: band, height: plotH }, g);
    if (h > 0) {
      const rr = Math.min(r, h);
      el('path', { class: 'bar-mark', d: `M${x},${y0} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + bw - rr} Q${x + bw},${y} ${x + bw},${y + rr} V${y0} Z` }, g);
    }
    if (i % Math.ceil(daily.length / 7) === 0 || i === daily.length - 1) {
      const t = el('text', { class: 'axis-t', x: cx, y: H - 8, 'text-anchor': 'middle' }, svg);
      t.textContent = i === daily.length - 1 ? 'bugun' : fmtDay(d.date);
    }
    if ((i === maxIdx && v > 0) || (i === daily.length - 1 && v > 0)) {
      const t = el('text', { class: 'val-t', x: cx, y: y - 6, 'text-anchor': 'middle' }, svg);
      t.textContent = usd(v);
    }
    const show = () => {
      tip.innerHTML = `${i === daily.length - 1 ? 'Bugun' : fmtDay(d.date)}: <b>${usd(v, 3)}</b>`;
      tip.style.left = `${(cx / W) * 100}%`; tip.style.top = `${(y / H) * 220}px`; tip.hidden = false;
    };
    g.addEventListener('mouseenter', show); g.addEventListener('focus', show);
    g.addEventListener('mouseleave', () => { tip.hidden = true; }); g.addEventListener('blur', () => { tip.hidden = true; });
  });
  box.appendChild(svg); box.appendChild(tip);
  const total = daily.reduce((a, d) => a + (d.cost || 0), 0);
  setText('#ovCostRange', `so'nggi ${daily.length} kun, jami ${usd(total)}`);
  const tbl = $('#ovCostTable');
  if (tbl) tbl.innerHTML = `<table class="ov-chart-table"><thead><tr><th>Kun</th><th>Xarajat</th></tr></thead><tbody>${daily.slice().reverse().map((d) => `<tr><td>${fmtDay(d.date)}</td><td>${usd(d.cost, 3)}</td></tr>`).join('')}</tbody></table>`;
}

function renderOutcome(hist) {
  const box = $('#ovOutcome');
  if (!box) return;
  if (!hist.length) { box.innerHTML = '<div class="ov-empty">Hali tugagan ish yo\'q.</div>'; return; }
  const c = { done: 0, cancelled: 0, error: 0 };
  for (const h of hist) { if (h.status === 'done') c.done++; else if (h.status === 'cancelled') c.cancelled++; else c.error++; }
  const n = hist.length; const judged = n - c.cancelled;
  const pct = (x) => `${Math.round((x / n) * 100)}%`;
  // Yashil va qizil yonma-yon turmasligi uchun tartib: bajarildi, bekor, xato (rang ko'rlik uchun kulrang ajratadi)
  const parts = [['done', 'Bajarildi', 'var(--ok)', '✓'], ['cancelled', 'Bekor qilindi', 'var(--neutral)', '–'], ['error', 'Xato bilan tugadi', 'var(--bad)', '×']];
  box.innerHTML = `
    <div class="ov-big-rate">${judged ? Math.round((c.done / judged) * 100) : 0}%</div>
    <div class="ov-big-sub">muvaffaqiyat, bekor qilinganlar hisobga olinmaydi</div>
    <div class="ov-seg-bar" role="img" aria-label="${parts.map(([k, l]) => `${l}: ${c[k]}`).join(', ')}">${parts.filter(([k]) => c[k]).map(([k, l]) => `<i class="${k}" style="flex:${c[k]}" title="${l}: ${c[k]} (${pct(c[k])})"></i>`).join('')}</div>
    <ul class="ov-seg-legend">${parts.map(([k, l, col, ic]) => `<li><span class="sw" style="background:${col}" aria-hidden="true"></span><span>${ic} ${l}</span><span class="n">${c[k]}</span><span class="p">${pct(c[k])}</span></li>`).join('')}</ul>`;
  setText('#ovOutcomeRange', `oxirgi ${n} ta ish`);
}

function renderNow(s, cur, queue) {
  const box = $('#ovNow');
  if (!box) return;
  if (!cur) {
    box.innerHTML = `<p class="ov-idle">Hozir ish yo'q. Vazifa berish uchun «Vazifa berish» ni bosing yoki Telegramda «... bu senga vazifa» deb yozing.</p>${queue.length ? `<ol class="ov-queue">${queue.slice(0, 4).map((q) => `<li>${escapeHtml(q.text || '')}</li>`).join('')}</ol>` : ''}`;
    setText('#ovNowMeta', queue.length ? `navbatda ${queue.length}` : '');
    return;
  }
  const steps = cur.steps || [];
  const running = steps.find((x) => x.status === 'running');
  const prog = running?.progress || '';
  box.innerHTML = `
    <div class="ov-now-title">${escapeHtml(String(cur.text || '').replace(/^\[[^\]]*\]:\s*/, '').slice(0, 140))}</div>
    ${prog ? `<div class="ov-now-line">${escapeHtml(prog.slice(-220))}</div>` : ''}
    <div class="ov-now-meta">${steps.length ? `${steps.filter((x) => x.status === 'done').length} / ${steps.length} bosqich` : 'rejalashtirilmoqda'}${cur.startedAt ? `, ${fmtDur(Date.now() - cur.startedAt)}` : ''}${cur.costUsd ? `, ${usd(cur.costUsd, 3)}` : ''}</div>
    ${queue.length ? `<ol class="ov-queue">${queue.slice(0, 3).map((q) => `<li>${escapeHtml(q.text || '')}</li>`).join('')}</ol>` : ''}`;
  setText('#ovNowMeta', `#${cur.id}`);
}

function renderRecent(hist) {
  const list = $('#ovRecent');
  if (!list) return;
  if (!hist.length) { list.innerHTML = '<li class="ov-idle">Hali ish yo\'q.</li>'; return; }
  list.innerHTML = hist.slice(0, 7).map((h) => {
    const st = h.status === 'done' ? 'done' : h.status === 'cancelled' ? 'cancelled' : 'error';
    const ic = st === 'done' ? '✓' : st === 'cancelled' ? '–' : '×';
    const label = st === 'done' ? 'bajarildi' : st === 'cancelled' ? 'bekor qilindi' : 'xato';
    return `<li><span class="st ${st}" title="${label}" aria-label="${label}">${ic}</span><span class="tx" title="${escapeHtml(h.text || '')}">${escapeHtml(String(h.text || '').replace(/^\[[^\]]*\]:\s*/, ''))}</span><span class="mt">${escapeHtml(h.project || '')}</span><span class="mt">${fmtDur(h.durationMs)}</span><span class="mt">${usd(h.costUsd, 3)}</span></li>`;
  }).join('');
}

// =============================================================================
// ULASH
// =============================================================================
function onControlSnapshot(s) {
  CC.snap = s;
  renderAutomation(s);
  renderOverview(s);
  // OpenBot ulanishi o'zgarsa (ilova ochildi/yopildi, «Local scripts» yoqildi) karta o'zi yangilanadi
  const obConn = s && s.openbot ? !!s.openbot.connected : null;
  if (obConn !== OB.connected) { OB.connected = obConn; if (state.activeView === 'settings' && CC.sec === 'openbot') loadOpenBot(true); }
  if (state.activeView === 'settings' && CC.sec === 'health') renderHealth();
  if (state.activeView === 'settings' && CC.sec === 'security') renderSecurity();
  else renderHealthPipsOnly();
}

// ---------- Pro: sozlamalar qidiruvi ----------
let ccSearchIndex = null;
function buildSearchIndex() {
  const idx = [];
  for (const sec of $$('#ccMain .cc-sec')) {
    const secId = sec.id.replace(/^sec-/, '');
    const nav = $(`.cc-nav [data-sec="${secId}"]`);
    const secName = nav ? nav.textContent.trim() : secId;
    idx.push({ sec: secId, secName, el: sec.querySelector('.cc-sec-head'), text: `${secName} ${sec.querySelector('.cc-sec-head p')?.textContent || ''}` });
    sec.querySelectorAll('.cc-row, .cc-check, .cc-dial-stop, .cc-agent, .cc-guide').forEach((el) => {
      const text = el.textContent.replace(/\s+/g, ' ').trim();
      if (text.length > 4) idx.push({ sec: secId, secName, el, text });
    });
  }
  return idx;
}
function runSettingsSearch() {
  const input = $('#ccSearch'); const pop = $('#ccSearchPop');
  if (!input || !pop) return;
  const q = input.value.trim().toLowerCase();
  ccSearchIndex = ccSearchIndex || buildSearchIndex();
  if (!q) { pop.hidden = true; pop.innerHTML = ''; return; }
  const words = q.split(/\s+/);
  const hits = ccSearchIndex.filter((h) => words.every((w) => h.text.toLowerCase().includes(w))).slice(0, 12);
  pop.innerHTML = hits.length
    ? hits.map((h, i) => `<button type="button" data-hit="${i}"><b>${escapeHtml(h.secName)}</b><span>${escapeHtml(h.text.slice(0, 90))}</span></button>`).join('')
    : '<div class="cc-search-empty">Hech narsa topilmadi.</div>';
  pop.hidden = false;
  pop.querySelectorAll('[data-hit]').forEach((b) => b.addEventListener('click', () => {
    gotoSearchHit(hits[Number(b.dataset.hit)]);
    closeSearchPop();
  }));
}
function closeSearchPop() { const pop = $('#ccSearchPop'); if (pop) pop.hidden = true; }
function gotoSearchHit(hit) {
  if (!hit) return;
  showSection(hit.sec);
  if (hit.el) {
    hit.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const row = hit.el.classList?.contains('cc-row') ? hit.el : hit.el.closest?.('.cc-row');
    if (row) { row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1600); }
  }
}
function initSettingsSearch() {
  const input = $('#ccSearch');
  if (!input) return;
  input.addEventListener('focus', () => { ccSearchIndex = buildSearchIndex(); if (input.value.trim()) runSettingsSearch(); });
  input.addEventListener('input', runSettingsSearch);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { input.value = ''; closeSearchPop(); input.blur(); }
    else if (e.key === 'Enter') { e.preventDefault(); $('#ccSearchPop [data-hit]')?.click(); }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.cc-search')) closeSearchPop(); });
}

// ---------- Pro: xavfsizlik markazi ----------
function securityItems() {
  const v = CC.env; const s = CC.snap;
  const m = modeState(s);
  const items = [];
  items.push({ s: m.key === 'bypass' ? 'warn' : 'ok', t: 'Ruxsat rejimi', d: m.key === 'bypass' ? 'Doimiy to\'liq ruxsat: agentlar hamma narsani so\'ramasdan bajaradi.' : m.key === 'full' ? 'Vaqtincha to\'liq rejim: vaqt tugagach xavfsizga qaytadi.' : 'Xavfsiz rejim: faqat ruxsat berilgan buyruqlar bajariladi.', go: 'automation' });
  items.push({ s: hasVal(v.OWNER_ID) ? 'ok' : 'bad', t: 'Ega himoyasi', d: hasVal(v.OWNER_ID) ? 'Faqat sizning Telegram ID\'ingiz botga buyruq beradi.' : 'Egasi Telegram ID kiritilmagan: hozircha himoya yo\'q.', go: 'telegram' });
  items.push({ s: hasVal(envValue('PANEL_TOKEN')) ? 'ok' : 'warn', t: 'Panel himoya kaliti', d: hasVal(envValue('PANEL_TOKEN')) ? 'Lokal panel kalit bilan himoyalangan.' : 'Panel kaliti yo\'q: «Xotira va tizim» bo\'limida yangisini yarating.', go: 'system' });
  const keys = AI_KEYS.filter((k) => hasVal(envValue(k.env)));
  const bad = AI_KEYS.filter((k) => CC.keyTest[k.env] === 'bad');
  items.push({ s: bad.length ? 'warn' : 'ok', t: 'AI kalitlar holati', d: keys.length ? `${keys.length} ta kalit saqlangan${bad.length ? `, ${bad.length} tasi tekshiruvdan o\'tmagan` : ''}.` : 'AI kalit saqlanmagan: AI ishlamaydi, lekin begona qo\'lga tushish xavfi yo\'q.', go: 'models' });
  const auto = s?.settings?.automation || {};
  items.push({ s: auto.account_auto_send ? 'warn' : 'ok', t: 'Tasdiqsiz yuborish', d: auto.account_auto_send ? 'Yoqiq: buyrug\'ingiz tasdiq kartasisiz agent hisobidan ketadi.' : 'O\'chiq: har bir yuborish oldidan tasdiq so\'raladi.', go: 'automation' });
  items.push({ s: auto.computer_control ? 'warn' : 'ok', t: 'Kompyuter boshqaruvi', d: auto.computer_control ? 'Yoqiq: agentlar ekranni ko\'radi, sichqoncha va klaviatura bilan ishlaydi.' : 'O\'chiq: agentlar ekranga tegmaydi.', go: 'automation' });
  const a = acctState();
  items.push({ s: a.s || 'warn', t: 'Agent hisobi ulanishi', d: a.text, go: 'account' });
  return items;
}
function renderSecurity() {
  const items = securityItems();
  const list = $('#ccSecList');
  if (list) {
    list.innerHTML = items.map((i, idx) => `
      <li class="cc-check" data-s="${i.s}">
        <span class="cc-check-icon" aria-hidden="true">${i.s === 'ok' ? '✓' : i.s === 'bad' ? '×' : '!'}</span>
        <span class="cc-check-text"><b>${escapeHtml(i.t)}</b><span>${escapeHtml(i.d)}</span></span>
        <button class="cc-btn small ghost" type="button" data-secgo="${idx}">Ochish</button>
      </li>`).join('');
    list.querySelectorAll('[data-secgo]').forEach((b) => b.addEventListener('click', () => showSection(items[Number(b.dataset.secgo)].go)));
  }
  const okN = items.filter((i) => i.s === 'ok').length; const badN = items.filter((i) => i.s === 'bad').length;
  const num = $('#ccSecScoreNum'); if (num) num.textContent = `${okN}/${items.length}`;
  const title = $('#ccSecScoreTitle'); if (title) title.textContent = badN ? `${badN} ta zaif joy bor` : okN === items.length ? 'Himoya to\'liq' : 'Ishlaydi, lekin e\'tibor kerak';
  const sub = $('#ccSecScoreSub'); if (sub) sub.textContent = badN ? 'Qizil qatorlarni birinchi bo\'lib yopib chiqing.' : 'Sariq qatorlar — tanlovingizga bog\'liq kengaytirilgan ruxsatlar.';
  const pip = $(`.cc-nav [data-pip="security"]`);
  if (pip) pip.dataset.s = badN ? 'bad' : items.some((i) => i.s === 'warn') ? 'warn' : 'ok';
}
async function loadSecurityAudit() {
  const list = $('#ccSecAudit');
  if (!list) return;
  const r = await apiCall('/api/audit?n=10');
  const items = Array.isArray(r) ? r.slice().reverse() : [];
  list.innerHTML = items.length ? items.map((e) => `<li><time>${fmtTime(e.t)}</time><span class="t">${escapeHtml(e.type || '')}</span><span class="d" title="${escapeHtml(e.detail || '')}">${escapeHtml(e.detail || '')}</span></li>`).join('') : '<li><span class="d">Jurnal bo\'sh.</span></li>';
}
let pipsTick = 0;
function renderHealthPipsOnly() { if (++pipsTick % 5 === 1) renderHealth(); }

function initSettingsController() {
  buildKeyRows();

  $$('.cc-nav-item').forEach((b) => b.addEventListener('click', () => showSection(b.dataset.sec)));

  // .env maydonlari: o'zgarish kuzatiladi
  const main = $('#ccMain');
  main?.addEventListener('input', (e) => { if (e.target.matches('[data-env]')) markDirty(); if (e.target.closest('#sec-team')) setTeamDirty(true); });
  main?.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-env]')) markDirty();
    else if (t.matches('[data-auto]')) setAutoSend(t);
    else if (t.matches('[data-ghost]')) setGhost(t);
    else if (t.matches('[data-engine]')) setEngine(t.value);
    else if (t.id === 'ccObAgent') setOpenBotAgent(t.value);
    else if (t.closest('#ccAgents')) { setTeamDirty(true); const row = t.closest('.cc-agent'); if (row && t.dataset.f === 'active') row.classList.toggle('off', !t.checked); }
  });
  main?.addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.ext) { e.preventDefault(); desktopAPI.openExternal(t.dataset.ext); return; }
    if (t.dataset.vis) {
      const inp = $(`#${t.dataset.vis}`); if (!inp) return;
      inp.type = inp.type === 'password' ? 'text' : 'password';
      t.textContent = inp.type === 'password' ? 'Ko\'rish' : 'Yashirish';
      return;
    }
    if (t.dataset.test) return testKey(t);
    if (t.dataset.ob === 'refresh') return loadOpenBot(true);
    if (t.dataset.ob === 'test') return testOpenBot(t);
    if (t.dataset.ob === 'copy-mcp') return copyOpenBotMcp();
    if (t.dataset.mode && t.closest('#ccModeDial')) return setPermission(t.dataset.mode);
    if (t.dataset.route) return setRoute(t.dataset.route);
    if (t.dataset.peer) return accountAction('oqi', t.dataset.peer);
  });

  $('#ccBypassYes')?.addEventListener('click', () => { CC.pendingBypass = true; setPermission('bypass'); });
  $('#ccBypassNo')?.addEventListener('click', () => { $('#ccBypassConfirm').hidden = true; });

  $('#btnSaveAllSettings')?.addEventListener('click', () => saveEnv());
  $('#ccSaveRestart')?.addEventListener('click', () => saveEnv({ restart: true }));
  $('#ccDiffToggle')?.addEventListener('click', () => {
    const box = $('#ccDiff');
    if (!box) return;
    box.hidden = !box.hidden;
    $('#ccDiffToggle')?.setAttribute('aria-expanded', String(!box.hidden));
  });
  $('#ccDiscard')?.addEventListener('click', () => { for (const el of envFields()) applyEnvToField(el, CC.env); markDirty(); showToast('O\'zgarishlar bekor qilindi, maydonlar saqlangan holatga qaytdi.', 'info'); });
  $('#ccSecSafeBtn')?.addEventListener('click', () => setPermission('safe'));
  initSettingsSearch();
  $('#btnReloadSettingsFromDisk')?.addEventListener('click', async () => { await loadSettingsFromEnv(); showToast('.env faylidan qayta o\'qildi.', 'info'); });
  $('#ccRestartBot')?.addEventListener('click', () => restartBot());

  $('#ccAcctInbox')?.addEventListener('click', () => accountAction('tekshir'));
  $('#ccAcctDialogs')?.addEventListener('click', () => accountAction('suhbatlar'));
  $('#ccAcctLink')?.addEventListener('click', () => {
    if (typeof window.openSetupWizard === 'function') window.openSetupWizard('account');
    else showToast('Sozlash ustasi hali yuklanmadi.', 'warn');
  });
  $('#ccAcctChat')?.addEventListener('click', () => switchView('account'));
  $('#ccTeamSave')?.addEventListener('click', () => saveTeam());

  $('#btnBrowseObsidian')?.addEventListener('click', async () => {
    const folder = await desktopAPI.chooseFolder('Obsidian vault papkasini tanlang');
    if (folder) { $('#setObsidianVault').value = folder; markDirty(); }
  });
  $('#btnOpenObsidianExplorer')?.addEventListener('click', () => {
    const p = $('#setObsidianVault')?.value.trim();
    if (!p) return showToast('Avval papkani tanlang.', 'warn');
    desktopAPI.openPath(p);
  });
  $('#btnGenerateNewPanelToken')?.addEventListener('click', () => {
    const a = new Uint8Array(24); crypto.getRandomValues(a);
    $('#setPanelToken').value = [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
    markDirty();
    showToast('Yangi kalit yaratildi. Saqlab, botni qayta yoqing.', 'info');
  });
  $('#btnTestVoiceSettings')?.addEventListener('click', () => {
    const engine = $('#setTtsEngine')?.value || 'edge'; const voice = $('#setTtsVoice')?.value || 'uz-UZ-MadinaNeural';
    if (typeof speakWithTTS === 'function') speakWithTTS('Assalomu alaykum! Tanlangan ovoz shunday eshitiladi.', { voice, engine });
  });

  // Bosh panel: o'tish tugmalari
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (!g || !g.closest('#view-overview')) return;
    if (g.dataset.go === 'settings') openSettings(g.dataset.sec);
    else switchView(g.dataset.go);
  });
  $('#ovCostTableBtn')?.addEventListener('click', (e) => {
    const t = $('#ovCostTable'); t.hidden = !t.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!t.hidden));
    e.currentTarget.textContent = t.hidden ? 'Jadval ko\'rinishi' : 'Jadvalni yopish';
  });
  window.addEventListener('resize', () => { lastChartKey = ''; if (CC.snap) renderCostChart(CC.snap.daily || []); });

  let callStatusRetries = 0;
  const refreshCallStatus = async () => {
    const r = await loadCallStatus();
    if ((!r || r.sidecar === null) && callStatusRetries < 15) {
      callStatusRetries += 1;
      setTimeout(refreshCallStatus, 2000);
    }
  };
  refreshCallStatus();
  setInterval(() => { loadCallStatus(); }, 30000);
}

/* Oldin bosilganda hech narsa qilmaydigan tugmalar */
(() => {
  const on = (id, run) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', async () => { el.disabled = true; try { await run(); } finally { el.disabled = false; } });
  };
  // Qo'ng'iroq bo'limidagi holat yorlig'i (oldin doim "Tekshirilmoqda" bo'lib turardi)
  const chip = updateSidecarStatusChip;
  document.querySelector('.nav-item[data-view="call"]')?.addEventListener('click', async () => chip(await apiCall('/api/call-status')));
  const ping = async () => {
    const r = await apiCall('/api/call-status');
    chip(r);
    if (r && r.sidecar && r.ok !== false) showToast('Qo\'ng\'iroq xizmati onlayn, qo\'ng\'iroqqa tayyor.', 'success');
    else {
      const reason = r?.sidecarReason || r?.reason || r?.error || 'javob yo\'q';
      const prefix = r?.config?.enabled === false ? 'Qo\'ng\'iroq xizmati o\'chiq' : 'Qo\'ng\'iroq xizmati ulanmagan';
      showToast(`${prefix}: ${reason}`, 'error');
    }
  };
  on('btnTriggerTelegramCall', async () => {
    showToast('Qo\'ng\'iroq qilinmoqda, Telegramni kuzating...', 'info');
    const r = await apiCall('/api/call-trigger', 'POST', {});
    if (!r || r.ok === false) showToast(`Qo'ng'iroq qilinmadi: ${r?.error || 'javob yo\'q'}`, 'error');
  });
  $('#phoneDialerNumber')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); $('#btnOpenPhoneDialer')?.click(); }
  });
  on('btnOpenPhoneDialer', async () => {
    const number = $('#phoneDialerNumber')?.value.trim();
    if (!number) return showToast('Telefon raqamini kiriting.', 'warn');
    if (!desktopAPI?.openDialer) return showToast('Dialer funksiyasi yangi versiyada mavjud.', 'warn');
    const r = await desktopAPI.openDialer(number);
    if (!r?.ok) return showToast(`Dialer ochilmadi: ${r?.error || 'noma\'lum xato'}`, 'error');
    showToast('Windows dialer raqam bilan ochildi. Qo\'ng\'iroqni u yerdan tasdiqlang.', 'success');
  });
  on('btnTestSidecarPing', ping);
  on('btnLaunchSidecar', async () => {
    const status = await apiCall('/api/call-status');
    if (status?.config?.enabled === false) return showToast('Avval Sozlamalar → Agent hisobi → Qo\'ng\'iroq xizmatini yoqing.', 'warn');
    const r = await desktopAPI.launchSidecar();
    if (!r?.ok) return showToast(`Ishga tushmadi: ${r?.error || ''}`, 'error');
    showToast('Qo\'ng\'iroq xizmati ishga tushirilmoqda...', 'info');
    await new Promise((done) => setTimeout(done, 6000));
    await ping();
  });
  on('btnExportHistoryCsv', async () => {
    const r = await desktopAPI.exportHistory();
    if (r?.ok) showToast(`Saqlandi: ${r.path}`, 'success');
    else if (!r?.canceled) showToast(`Saqlanmadi: ${r?.error || ''}`, 'error');
  });
})();

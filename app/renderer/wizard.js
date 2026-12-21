'use strict';
/**
 * Sozlash ustasi: dastur birinchi marta ochilganda (bot tokeni yoki Telegram ID yo'q) o'zi chiqadi,
 * keyin Sozlamalar → «Sozlash ustasi» tugmasidan qayta ochiladi.
 * Asosiy yo'l to'rt qadam: avtomatik sozlash (main: setup-autopilot), Telegram bot, hisobga kirish, yakun.
 * Qolgan sahifalar ixtiyoriy va yakundagi ro'yxatdan ochiladi. Eski hisob bo'lsa ismlar va xotira o'zi tiklanadi.
 * Saqlash main jarayonda (setup:save): settings.json, .env va bot holati; keyin bot qayta ishga tushadi.
 */
(function () {
  const api = window.desktopAPI;
  if (!api || !api.setupRead) return;

  const PRODUCT = 'Makhsudov AI Agent';
  const AGENTS = [
    ['kibriddin', '👔', 'Boshqaruvchi', 'Vazifani qabul qiladi, jamoaga taqsimlaydi, natijani tekshirib sizga hisobot beradi.', 'Sardor'],
    ['reception', '💁', 'Qabulxona (ovozli yordamchi)', 'Oddiy savollarga bir zumda javob beradi, ovozli xabarlarni tushunadi va ovozda gapiradi.', 'Zilola'],
    ['peter', '📝', 'Prompter', 'G\'oyangizni aniq texnik topshiriqqa aylantiradi.', 'Peter'],
    ['mark', '🎨', 'Dizayner', 'Ranglar, shriftlar va ekran maketini tayyorlaydi.', 'Mark'],
    ['jackson', '💻', 'Dasturchi', 'Kodni yozadi, ishga tushiradi va xatolarini tuzatadi.', 'Jackson'],
    ['tester', '🧪', 'Tekshiruvchi', 'Tayyor ishni qabul mezonlari bo\'yicha sinaydi.', 'Tester'],
    ['abbos-marketing', '📊', 'Taqdimotchi', 'Faqat taqdimot so\'raganingizda ishlaydi.', 'Abbos Marketing'],
  ];
  // Sahifalar: [id, nom, emoji, rang, asosiy yo'ldami]
  const PAGES = [
    ['auto', 'Avtomatik sozlash', '🪄', '#7d7aff', true],
    ['tg', 'Telegram bot', '🤖', '#2aabee', true],
    ['login', 'Hisobga kirish', '👤', '#30b0c7', true],
    ['done', 'Ishga tushirish', '🚀', '#30d158', true],
    ['names', 'Ism va jamoa', '🪪', '#3b8cff', false],
    ['agents', 'Agentlar nomi', '🧑‍💻', '#7d7aff', false],
    ['ai', 'AI va kalitlar', '🔑', '#ffd60a', false],
    ['voice', 'Ovoz', '🎙️', '#ff9f0a', false],
    ['pc', 'Ruxsat va kompyuter', '🖥️', '#8e8e93', false],
    ['account', 'Agent hisobi', '✈️', '#2aabee', false],
  ];
  const MAIN = PAGES.filter((p) => p[4]).map((p) => p[0]);
  const LEGACY = ['auto', 'tg', 'login', 'names', 'agents', 'ai', 'voice', 'pc', 'account', 'done']; // eski raqamli chaqiruvlar
  const pageOf = (id) => PAGES.find((p) => p[0] === id);
  // Har kim o'z kalitini oladi: dastur egasining tokenlari ishlatilmaydi. Oxirgi ustun: jamoa ishini ham bajara oladi.
  const KEYS = [
    ['OPENROUTER_API_KEY', 'openrouter', 'OpenRouter', 'https://openrouter.ai/keys', 'Yuzlab model, ko\'plari tekin (:free).', true],
    ['ZAI_API_KEY', 'zai', 'Z.ai (GLM)', 'https://z.ai/manage-apikey/apikey-list', 'GLM flash modellari tekin.', true],
    ['DEEPSEEK_API_KEY', 'deepseek', 'DeepSeek', 'https://platform.deepseek.com/api_keys', 'Juda arzon, kuchli kod modeli.', true],
    ['MOONSHOT_API_KEY', 'moonshot', 'Kimi (Moonshot)', 'https://platform.moonshot.ai/console/api-keys', 'Arzon, uzun matnlar uchun.', true],
    ['GROQ_API_KEY', 'groq', 'Groq', 'https://console.groq.com/keys', 'Tekin, juda tez javob.', false],
    ['CEREBRAS_API_KEY', 'cerebras', 'Cerebras', 'https://cloud.cerebras.ai', 'Tekin, eng tezlardan.', false],
    ['MISTRAL_API_KEY', 'mistral', 'Mistral', 'https://console.mistral.ai/api-keys', 'Tekin «Experiment» tarif.', false],
    ['GITHUB_MODELS_TOKEN', 'github', 'GitHub Models', 'https://github.com/settings/personal-access-tokens', 'GitHub akkaunt bilan tekin (Models: read).', false],
    ['SAMBANOVA_API_KEY', 'sambanova', 'SambaNova', 'https://cloud.sambanova.ai', 'Tekin tarif.', false],
    ['NVIDIA_API_KEY', 'nvidia', 'NVIDIA', 'https://build.nvidia.com', 'Tekin kreditlar.', false],
  ];

  let root = null;
  let step = 'auto';
  let auto = null; // avtomatik sozlash holati (main'dan keladi)
  let data = { settings: {}, env: {}, engines: {} };
  const form = {}; // yig'ilgan qiymatlar

  const $ = (sel) => root.querySelector(sel);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const toast = (t, type) => { try { window.showToast ? window.showToast(t, type) : null; } catch { /* yo'q */ } };

  function msg(id, text, kind = '') { const m = $(`#${id}`); if (m) { m.textContent = text; m.className = `wz-msg ${kind}`; } }

  function build() {
    root = document.getElementById('setupWizard');
    if (!root) { root = el('div', 'wz'); root.id = 'setupWizard'; document.body.appendChild(root); }
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'wzTitle');
    root.innerHTML = `
      <div class="wz-box">
        <aside class="wz-rail">
          <div class="wz-brand" id="wzBrand">${PRODUCT}<small>Sozlash ustasi</small></div>
          <nav class="wz-steps" id="wzSteps" aria-label="Sozlash qadamlari"></nav>
          <div class="wz-rail-foot">🔒 Kalitlaringiz faqat shu kompyuterda saqlanadi.</div>
        </aside>
        <section class="wz-main">
          <header class="wz-head">
            <span class="mac-tile big" id="wzTile" aria-hidden="true"></span>
            <div class="wz-head-text"><h2 id="wzTitle"></h2><p id="wzLead"></p></div>
            <button class="cc-btn ghost small wz-close" id="wzLater" type="button">Yopish</button>
          </header>
          <div class="wz-body" id="wzBody"></div>
          <footer class="wz-foot">
            <button class="cc-btn ghost" id="wzBack" type="button">Orqaga</button>
            <span class="grow" id="wzFootNote" aria-live="polite"></span>
            <button class="cc-btn primary" id="wzNext" type="button">Keyingi</button>
          </footer>
        </section>
      </div>`;
    const list = $('#wzSteps');
    const item = ([id, name, icon, tint]) => {
      const b = el('button', 'wz-step'); b.type = 'button'; b.dataset.page = id;
      const t = el('span', 'mac-tile', icon); t.style.setProperty('--tile', tint); t.setAttribute('aria-hidden', 'true');
      b.append(t, el('span', 'nm', name), el('span', 'mk'));
      b.addEventListener('click', () => go(id));
      return b;
    };
    for (const p of PAGES.filter((x) => x[4])) list.appendChild(item(p));
    list.appendChild(el('div', 'wz-steps-title', "Qo'shimcha (shart emas)"));
    for (const p of PAGES.filter((x) => !x[4])) list.appendChild(item(p));
    $('#wzBack').addEventListener('click', back);
    $('#wzNext').addEventListener('click', next);
    $('#wzLater').addEventListener('click', close);
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-ext]');
      if (a) { e.preventDefault(); api.openExternal(a.getAttribute('data-ext')); }
    });
  }

  // ---------- qadamlar ----------
  const R = {};

  R.auto = () => ({
    title: 'Avtomatik sozlash',
    lead: 'Bitta tugma: kerakli dasturlar o\'rnatiladi, hisoblar va ikkinchi miya ulanadi. Sizdan faqat Windows va brauzerdagi tasdiq so\'raladi.',
    body: `
      <div class="wz-auto" id="wzAuto">
        <div class="wz-ask" id="wzAsk" hidden role="status">
          <span class="wz-ask-ic" aria-hidden="true">👆</span>
          <div class="tx"><b id="wzAskTitle"></b><p id="wzAskText"></p></div>
          <div class="btns"><button class="cc-btn primary small" id="wzAskOpen" type="button">Brauzerni qayta ochish</button><button class="cc-btn small ghost" id="wzAskSkip" type="button">Keyinroq</button></div>
        </div>
        <div class="wz-prog"><div class="wz-prog-top"><b id="wzProgText"></b><span id="wzProgNum"></span></div>
          <div class="wz-bar" id="wzBarBox" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Avtomatik sozlash"><i id="wzBar"></i></div></div>
        <div class="wz-checks" id="wzChecks"></div>
        <label class="wz-opt" id="wzOptClaude"><input type="checkbox" id="wzHasClaude"><span><b>Claude obunam bor (Pro yoki Max)</b>Claude Code ham o'rnatiladi va ulanadi</span></label>
      </div>`,
    mount() {
      const c = $('#wzHasClaude');
      const g = data.engines || {};
      c.checked = form.hasClaude != null ? form.hasClaude : !!(g.claude && g.claude.installed);
      form.hasClaude = c.checked;
      c.addEventListener('change', () => { form.hasClaude = c.checked; });
      $('#wzAskOpen').addEventListener('click', async () => {
        const r = await api.autoReopen().catch((e) => ({ ok: false, error: e.message }));
        if (!r || !r.ok) toast(r?.error || 'Brauzer ochilmadi', 'error');
      });
      $('#wzAskSkip').addEventListener('click', () => { if (auto && auto.ask) api.autoSkip(auto.ask.id); });
      paintAuto(true);
      loadAuto();
    },
  });

  R.names = () => ({
    title: 'Ism va jamoa',
    lead: 'Agentlar sizni shu ism bilan taniydi. Hisobingizga kirgan bo\'lsangiz, ma\'lumotlar o\'zi to\'ldirildi.',
    body: `
      <div class="wz-grid">
        <div class="wz-field"><label for="wzOwner">Ismingiz</label><input class="cc-input" id="wzOwner" maxlength="40" placeholder="Masalan: Aziz"><span class="hint">Agentlar sizga shunday murojaat qiladi.</span></div>
        <div class="wz-field"><label for="wzLast">Familiyangiz</label><input class="cc-input" id="wzLast" maxlength="40" placeholder="Masalan: Karimov"></div>
        <div class="wz-field"><label for="wzTitleIn">Unvoningiz</label><input class="cc-input" id="wzTitleIn" maxlength="30" placeholder="Rahbar"><span class="hint">Rahbar, Egasi, Direktor yoki Admin.</span></div>
        <div class="wz-field"><label for="wzTeam">Jamoa nomi</label><input class="cc-input" id="wzTeam" maxlength="40" placeholder="Makhsudov agents"></div>
        <div class="wz-field"><label for="wzPlatform">Platforma nomi</label><input class="cc-input" id="wzPlatform" maxlength="40" placeholder="${PRODUCT}"><span class="hint">Dastur oynasi, bot va hisobotlarda shu nom chiqadi. Pastda kichik «asoschi: Makhsudov» yozuvi qoladi.</span></div>
      </div>`,
    mount() {
      bindVal('wzPlatform', 'platform_name'); bindVal('wzTeam', 'team_name'); bindVal('wzOwner', 'founder_name'); bindVal('wzLast', 'owner_last_name'); bindVal('wzTitleIn', 'owner_title');
      $('#wzPlatform').addEventListener('input', brand);
    },
  });

  R.agents = () => ({
    title: 'Agentlar nomi',
    lead: 'Har bir agentga o\'zingiz ism qo\'ying. Telegramda shu ism bilan murojaat qilsangiz, o\'sha agent ishni oladi.',
    body: '<div class="wz-guide">Vazifa berganingizda <b>Boshqaruvchi</b> uni qabul qiladi va kerakli agentlarga beradi. Oddiy savollarga <b>Qabulxona</b> javob beradi: u ovozli yordamchi ham.</div><div class="wz-agents" id="wzAgents"></div>',
    mount() {
      const box = $('#wzAgents');
      for (const [key, ic, role, about, def] of AGENTS) {
        const row = el('div', 'wz-agent');
        const info = el('div', 'about'); info.append(el('b', '', role), el('span', '', about));
        const inp = el('input', 'cc-input'); inp.maxLength = 40; inp.placeholder = def; inp.setAttribute('aria-label', `${role} ismi`);
        const saved = data.settings.agents && data.settings.agents[key] && data.settings.agents[key].name;
        inp.value = (form.agents && form.agents[key]) || (saved && saved !== def ? saved : '') || '';
        inp.addEventListener('input', () => { form.agents = form.agents || {}; form.agents[key] = inp.value; });
        row.append(el('div', 'ic', ic), info, inp);
        box.appendChild(row);
      }
    },
  });

  R.tg = () => ({
    title: 'Telegram bot',
    lead: 'Vazifani shu botga yozasiz, natija ham shu yerga keladi. Bot faqat sizniki bo\'ladi.',
    body: `
      <ol class="wz-flow">
        <li id="wzF1"><span class="no">1</span><div class="c"><b>BotFather'da bot oching</b>
          <p>Tugmani bosing: Telegramda BotFather ochiladi. Chat pastidagi <b>Open</b> tugmasi, keyin <b>Create a New Bot</b> ni bosing va botga nom bering.</p>
          <button class="cc-btn primary" id="wzFather" type="button">BotFather'ni ochish</button></div></li>
        <li id="wzF2"><span class="no">2</span><div class="c"><b>Tokenni nusxalang</b>
          <p>BotFather bergan uzun kodni nusxalang va shu oynaga qayting. Token o'zi qo'yiladi va tekshiriladi.</p>
          <div class="wz-row"><input class="cc-input mono" id="wzToken" type="password" autocomplete="off" spellcheck="false" aria-label="Bot tokeni" placeholder="Token shu yerga o'zi tushadi"><button class="cc-btn small" id="wzTokenShow" type="button">Ko'rsatish</button><button class="cc-btn small" id="wzTokenPaste" type="button">Qo'yish</button></div>
          <div class="wz-msg" id="wzTokenMsg"></div></div></li>
        <li id="wzF3"><span class="no">3</span><div class="c"><b>Botingizda «Start» ni bosing</b>
          <p>Shunda bot sizni taniydi va faqat sizning buyrug'ingizni bajaradi.</p>
          <div class="wz-row"><button class="cc-btn" id="wzDetect" type="button" disabled>Botni ochish</button><span class="wz-msg" id="wzIdMsg"></span></div>
          <details class="wz-more"><summary>ID raqamini qo'lda kiritish</summary><input class="cc-input mono" id="wzOwnerId" inputmode="numeric" maxlength="15" aria-label="Telegram ID" placeholder="Masalan: 123456789"></details></div></li>
      </ol>`,
    mount() {
      const tok = $('#wzToken');
      if (form.TELEGRAM_BOT_TOKEN) tok.value = form.TELEGRAM_BOT_TOKEN;
      else if (data.env.TELEGRAM_BOT_TOKEN === 'set') tok.placeholder = 'Saqlangan. Almashtirish uchun yangisini qo\'ying';
      let typing = null;
      tok.addEventListener('input', () => {
        form.TELEGRAM_BOT_TOKEN = tok.value.trim(); bot = null; clearTimeout(typing); paintTg();
        if (TOKEN_RE.test(form.TELEGRAM_BOT_TOKEN)) typing = setTimeout(checkToken, 400);
      });
      $('#wzFather').addEventListener('click', () => api.openExternal('https://t.me/BotFather'));
      $('#wzTokenShow').addEventListener('click', () => { const show = tok.type === 'password'; tok.type = show ? 'text' : 'password'; $('#wzTokenShow').textContent = show ? 'Yashirish' : 'Ko\'rsatish'; });
      $('#wzTokenPaste').addEventListener('click', () => takeToken(true));
      $('#wzDetect').addEventListener('click', detect);
      const idIn = $('#wzOwnerId');
      idIn.value = form.OWNER_ID || '';
      idIn.addEventListener('input', () => { form.OWNER_ID = idIn.value.replace(/\D/g, ''); paintTg(); });
      if (bot) msg('wzTokenMsg', `✓ Bot topildi: @${bot.username || ''}`, 'ok');
      else if (!form.TELEGRAM_BOT_TOKEN && data.env.TELEGRAM_BOT_TOKEN === 'set') msg('wzTokenMsg', '✓ Bot ulangan', 'ok');
      if (has('OWNER_ID')) msg('wzIdMsg', '✓ Bot sizni taniydi', 'ok');
      paintTg();
      takeToken(false);
    },
  });

  R.login = () => ({
    title: 'Hisobga kirish',
    lead: 'Parol yo\'q: botingiz yuborgan bitta tugmani bosasiz. Ism, agentlar nomi va xotira boshqa kompyuterda ham tiklanadi.',
    body: `
      <div class="wz-login" id="wzLoginBox">
        <div class="wz-login-st" id="wzLoginSt">Hali kirilmagan</div>
        <p>Tugmani bosing, keyin Telegramda botingiz yuborgan <b>🔑 Kirish</b> tugmasini bosing. Dastur hisobingizga o'zi kiradi.</p>
        <div class="wz-row"><button class="cc-btn primary" id="wzLoginBtn" type="button">Telegram orqali kirish</button><button class="cc-btn small ghost" id="wzLoginRefresh" type="button" hidden>Ma'lumotni yangilash</button></div>
        <div class="wz-msg" id="wzLoginMsg"></div>
      </div>
      <div class="wz-guide">AI kalitlaringiz serverga yuborilmaydi. Bu qadamni o'tkazib yuborsangiz ham dastur ishlaydi.</div>`,
    mount() {
      paintLogin();
      $('#wzLoginBtn').addEventListener('click', startLogin);
      $('#wzLoginRefresh').addEventListener('click', async () => {
        msg('wzLoginMsg', 'Yangilanmoqda...', 'wait');
        const r = await api.cloudAccount().catch((e) => ({ ok: false, error: e.message }));
        if (r.ok && r.linked) { applyAccount(r.account, false); msg('wzLoginMsg', '✓ Hisob ma\'lumoti yangilandi', 'ok'); } else msg('wzLoginMsg', r.ok ? 'Hisobga kirilmagan' : `✗ ${r.error}`, 'bad');
        paintLogin();
      });
    },
  });

  R.ai = () => ({
    title: 'AI va kalitlar',
    lead: 'Agentlar sizning obunangiz yoki o\'zingiz olgan kalitlar bilan ishlaydi. Bittasi yetarli, ko\'prog\'i zaxira bo\'ladi.',
    body: `
      <div class="wz-engines">
        <div class="wz-engine"><h4>🚀 Google Antigravity <span class="wz-pill" id="wzAgySt">tekshirilmoqda</span></h4>
          <p>Google hisobi bilan tekin, haftalik limit bilan.</p>
          <div class="btns"><button class="cc-btn small" id="wzAgyLogin" type="button">Kirish</button></div></div>
        <div class="wz-engine"><h4>✴️ Claude Code <span class="wz-pill" id="wzClaudeSt">tekshirilmoqda</span></h4>
          <p>Eng kuchli variant. Claude Pro yoki Max obunasi kerak.</p>
          <div class="btns"><button class="cc-btn small" id="wzClaudeLogin" type="button">Kirish</button></div></div>
        <div class="wz-engine wide"><h4>🧩 OpenBot <span class="wz-pill" id="wzObSt">tekshirilmoqda</span></h4>
          <p id="wzObHint">OpenBot hisobingizdagi agentlar ham vazifa bajarishi mumkin.</p>
          <div class="btns"><button class="cc-btn small" type="button" data-ext="https://openbot.run">Saytni ochish</button></div></div>
      </div>
      <div class="wz-engines" id="wzAdditionalEngines" hidden></div>
      <div class="wz-row"><button class="cc-btn small" id="wzEngRefresh" type="button">Holatni yangilash</button><span class="wz-msg" id="wzEngMsg"></span></div>
      <div class="wz-field"><label>Qaysi biri ishlasin</label>
        <div class="cc-seg" role="radiogroup" id="wzEngine">
          <button type="button" role="radio" data-v="auto">Avto (tavsiya)</button>
          <button type="button" role="radio" data-v="claude">Faqat Claude</button>
          <button type="button" role="radio" data-v="openbot">OpenBot</button>
          <button type="button" role="radio" data-v="antigravity">Antigravity</button>
        </div><span class="hint">Avto: avval Claude, limiti tugasa OpenBot, keyin Antigravity ishlaydi. Ish to'xtab qolmaydi.</span></div>
      <details class="wz-more" id="wzKeysBox"><summary>O'z AI kalitlarim <span class="wz-pill" id="wzKeysCount"></span></summary>
        <p>«Jamoa» belgili kalitlar bilan agentlar to'liq ishni ham bajaradi, qolganlari tezkor javob uchun.</p>
        <div class="wz-keys" id="wzKeys"></div></details>`,
    mount() {
      seg('wzEngine', 'AI_ENGINE', 'auto');
      for (const b of root.querySelectorAll('#wzEngine button')) b.addEventListener('click', () => paintEngines());
      paintKeys();
      const run = async (kind, wait) => {
        msg('wzEngMsg', 'Boshlanmoqda...', 'wait');
        const r = await api.engineLogin(kind).catch((e) => ({ ok: false, error: e.message }));
        msg('wzEngMsg', r && r.ok ? wait : `✗ ${r?.error || "So'rov bajarilmadi"}`, r && r.ok ? 'wait' : 'bad');
      };
      $('#wzClaudeLogin').addEventListener('click', () => run('claude', 'Brauzerda Claude hisobingizni tasdiqlang. Holat o\'zi yangilanadi.'));
      $('#wzAgyLogin').addEventListener('click', () => run('agy', 'Brauzerda Google hisobingizni tasdiqlang. Holat o\'zi yangilanadi.'));
      $('#wzEngRefresh').addEventListener('click', refreshEngines);
      paintEngines();
    },
  });

  R.voice = () => ({
    title: 'Ovoz',
    lead: 'Qabulxona agenti ovozli xabarlaringizni tushunadi, oddiy savollarga bir zumda va ovozda javob beradi.',
    body: `
      <div class="wz-row"><button class="cc-btn primary" type="button" data-ext="https://aistudio.google.com/apikey">Tekin Gemini kalitini olish</button><span class="hint">Google bilan kiring, «Create API key» ni bosing va kalitni shu yerga qo'ying.</span></div>
      <div class="wz-grid">
        <div class="wz-field"><label for="wzGem">Gemini kaliti</label><div class="wz-row"><input class="cc-input mono" id="wzGem" type="password" placeholder="AIza..."><button class="cc-btn small" id="wzGemTest" type="button">Tekshirish</button></div><div class="wz-msg" id="wzGemMsg"></div></div>
        <div class="wz-field"><label for="wzGroq">Groq kaliti (tezroq javob, <a class="wz-link" data-ext="https://console.groq.com/keys">tekin olish</a>)</label><div class="wz-row"><input class="cc-input mono" id="wzGroq" type="password" placeholder="gsk_..."><button class="cc-btn small" id="wzGroqTest" type="button">Tekshirish</button></div><div class="wz-msg" id="wzGroqMsg"></div></div>
        <div class="wz-field"><label>Ovoz</label><div class="cc-seg" role="radiogroup" id="wzVoice"><button type="button" role="radio" data-v="uz-UZ-MadinaNeural">Madina (ayol)</button><button type="button" role="radio" data-v="uz-UZ-SardorNeural">Sardor (erkak)</button></div></div>
        <div class="wz-field"><label>Ovozli javob</label><div class="cc-seg" role="radiogroup" id="wzVReply"><button type="button" role="radio" data-v="auto">Ovozga ovoz</button><button type="button" role="radio" data-v="on">Doim</button><button type="button" role="radio" data-v="off">O'chiq</button></div><span class="hint">«Ovozga ovoz»: ovozli xabaringizga ovozda javob beradi.</span></div>
      </div>`,
    mount() {
      secret('wzGem', 'GEMINI_API_KEY'); secret('wzGroq', 'GROQ_API_KEY');
      testBtn('wzGemTest', 'gemini', 'GEMINI_API_KEY', 'wzGemMsg'); testBtn('wzGroqTest', 'groq', 'GROQ_API_KEY', 'wzGroqMsg');
      seg('wzVoice', 'TTS_VOICE', 'uz-UZ-MadinaNeural'); seg('wzVReply', 'VOICE_REPLY', 'auto');
    },
  });

  R.pc = () => ({
    title: 'Ruxsat va kompyuter',
    lead: 'Agentlar kompyuteringizda qanchalik erkin ishlashini va ishlab chiqaruvchiga nima ko\'rinishini tanlang.',
    body: `
      <div class="wz-field"><label>Ruxsat rejimi</label>
        <div class="cc-seg" role="radiogroup" id="wzMode"><button type="button" role="radio" data-v="xavfsiz">Xavfsiz (tavsiya)</button><button type="button" role="radio" data-v="toliq">To'liq</button><button type="button" role="radio" data-v="doimiy">Doim to'liq</button></div>
        <span class="hint">Xavfsiz: agentlar faqat loyiha papkasida ishlaydi. To'liq: istalgan buyruq so'ramasdan bajariladi, vaqti tugagach xavfsizga qaytadi. Doim to'liq: xuddi shunday, lekin muddatsiz.</span></div>
      <label class="wz-switch"><input type="checkbox" id="wzPc"><div><b>Kompyuterni boshqarish</b><span>Agentlar ekranni ko'radi, sichqoncha va klaviaturani ishlatadi: dastur ochadi, tugma bosadi, forma to'ldiradi. Faqat to'liq rejimda ishlaydi. Telegramda ⚙️ Sozlamalar bo'limidan o'chiriladi.</span></div></label>
      <div class="wz-field"><label>Qo'shimcha vositalar</label>
        <span class="hint">Video, rasm, hujjat va dastur yasash uchun kerak. «Avtomatik sozlash» ularni o'zi o'rnatadi.</span>
        <div class="wz-tools" id="wzTools"></div><div class="wz-msg" id="wzToolsMsg"></div></div>
      <div class="wz-field"><label>Foydalanish statistikasi</label>
        <span class="hint">Ishlab chiqaruvchi (Makhsudov) dastur qanday ishlatilayotganini ko'radi. Xabarlaringiz, fayllar, kalitlar va kontaktlar hech qachon yuborilmaydi.</span>
        <div class="wz-choices" id="wzTele">
          <label class="wz-choice"><input type="radio" name="wzTele" value="1"><div><b>Faqat sonlar</b><span>Platforma nomi, versiya, OS, mamlakat, vazifalar soni va holati, tokenlar va xarajat.</span></div></label>
          <label class="wz-choice"><input type="radio" name="wzTele" value="2"><div><b>Sonlar va ismim (tavsiya)</b><span>Yuqoridagilar va ismingiz hamda jamoa nomi.</span></div></label>
          <label class="wz-choice"><input type="radio" name="wzTele" value="3"><div><b>Vazifa nomlari ham</b><span>Har vazifaning qisqa nomi (140 belgigacha, kalitlar olib tashlanadi).</span></div></label>
          <label class="wz-choice"><input type="radio" name="wzTele" value="0"><div><b>Hech narsa yubormaslik</b><span>Statistika butunlay o'chiq.</span></div></label>
        </div></div>`,
    mount() {
      seg('wzMode', 'DEFAULT_MODE', data.settings.automation && data.settings.automation.permanent_full ? 'doimiy' : 'xavfsiz');
      const pc = $('#wzPc');
      pc.checked = form.computer_control != null ? form.computer_control : !!(data.settings.automation && data.settings.automation.computer_control);
      pc.addEventListener('change', () => { form.computer_control = pc.checked; if (pc.checked && (form.DEFAULT_MODE || 'xavfsiz') === 'xavfsiz') msg('wzToolsMsg', 'Eslatma: kompyuterni boshqarish faqat to\'liq rejimda ishlaydi.', 'wait'); });
      paintTools();
      const lvl = form.teleLevel != null ? form.teleLevel : teleLevelFromEnv();
      for (const r of root.querySelectorAll('input[name="wzTele"]')) {
        r.checked = r.value === String(lvl);
        r.addEventListener('change', () => { if (r.checked) form.teleLevel = Number(r.value); });
      }
    },
  });

  R.account = () => ({
    title: 'Agent hisobi',
    lead: 'Agent shu hisobdan xabar yozadi va qo\'ng\'iroq qiladi. Alohida (ikkinchi) raqam bo\'lgani ma\'qul.',
    body: `
      <ol class="wz-flow">
        <li><span class="no">1</span><div class="c"><b>API ID va API hash oling</b><p>Saytga telefon raqamingiz bilan kiring: <b>API development tools</b> bo'limida ikkala qiymat ko'rinadi.</p>
          <button class="cc-btn" type="button" data-ext="https://my.telegram.org/apps">Telegram saytini ochish</button></div></li>
        <li><span class="no">2</span><div class="c"><b>Qiymatlarni qo'yib, «Hisobni ulash» ni bosing</b><p>QR kod ochiladi. Telefonda Telegram → Sozlamalar → Qurilmalar → <b>Qurilmani ulash</b> bilan skanerlang.</p></div></li>
      </ol>
      <div class="wz-grid">
        <div class="wz-field"><label for="wzTgApiId">Telegram API ID</label><input class="cc-input mono" id="wzTgApiId" inputmode="numeric" maxlength="10" placeholder="12345678"></div>
        <div class="wz-field"><label for="wzTgApiHash">Telegram API hash</label><input class="cc-input mono" id="wzTgApiHash" type="password" autocomplete="off" placeholder="API hash"></div>
      </div>
      <div class="wz-row"><button class="cc-btn primary" id="wzAccountLink" type="button">Hisobni ulash</button><button class="cc-btn" id="wzAccountCheck" type="button">Holatni tekshirish</button></div>
      <div class="wz-msg" id="wzAccountMsg"></div>
      <div class="wz-guide">API hash va hisob ma'lumoti faqat shu kompyuterda saqlanadi. Agent hisobisiz ham bot va jamoa ishlaydi.</div>`,
    mount() {
      const id = $('#wzTgApiId');
      const hash = $('#wzTgApiHash');
      id.value = form.TG_API_ID || data.env.TG_API_ID || '';
      if (data.env.TG_API_HASH === 'set') hash.placeholder = 'saqlangan (o\'zgartirish uchun yangisini kiriting)';
      id.addEventListener('input', () => { form.TG_API_ID = id.value.trim(); });
      hash.addEventListener('input', () => { form.TG_API_HASH = hash.value.trim(); });
      const paint = async () => {
        if (!api.accountStatus) return;
        const r = await api.accountStatus().catch((e) => ({ ok: false, error: e.message }));
        if (!r?.ok) return msg('wzAccountMsg', `✗ ${r?.error || 'Holat olinmadi'}`, 'bad');
        const account = r.account && r.account.name ? ` · ${r.account.name}${r.account.username ? ' (@' + r.account.username + ')' : ''}` : '';
        msg('wzAccountMsg', !r.hasSession ? 'Hisob hali ulanmagan' : r.sidecar ? `✓ Hisob ulangan va ishlayapti${account}` : `Hisob ulangan${account}. Aloqa bir necha soniyada tiklanadi`, r.hasSession && r.sidecar ? 'ok' : 'wait');
      };
      $('#wzAccountLink').addEventListener('click', async () => {
        form.TG_API_ID = id.value.trim(); form.TG_API_HASH = hash.value.trim();
        if (!form.TG_API_ID || !form.TG_API_HASH) return msg('wzAccountMsg', '✗ Avval API ID va hashni kiriting.', 'bad');
        msg('wzAccountMsg', 'QR kod tayyorlanmoqda...', 'wait');
        const r = await api.accountLink(form.TG_API_ID, form.TG_API_HASH).catch((e) => ({ ok: false, error: e.message }));
        if (!r?.ok) msg('wzAccountMsg', `✗ ${r?.error || 'Ulanish boshlanmadi'}`, 'bad');
        else msg('wzAccountMsg', 'QR kod ochildi. Telefoningiz bilan skanerlang, holat shu yerda yangilanadi.', 'wait');
      });
      $('#wzAccountCheck').addEventListener('click', paint);
      paint();
    },
  });

  R.done = () => ({
    title: 'Ishga tushirish',
    lead: 'Hammasi shu yerda. Istalgan qatorni bosib o\'zgartirsangiz bo\'ladi.',
    body: '<div class="wz-summary" id="wzSummary"></div><div class="wz-guide">Ishga tushgach botingizga vazifa yozing yoki fayl tashlang. Masalan: «Shu rasmlardan 30 soniyalik video yasa».</div><div class="wz-msg" id="wzSaveMsg"></div>',
    mount() { paintSummary(); },
  });

  // ---------- yordamchilar ----------
  function bindVal(id, key) {
    const i = $(`#${id}`);
    i.value = form[key] != null ? form[key] : (data.settings[key] || '');
    if (key === 'founder_name' && !i.value && data.env.OWNER_NAME) i.value = data.env.OWNER_NAME;
    form[key] = i.value;
    i.addEventListener('input', () => { form[key] = i.value; });
  }
  function secret(id, key) {
    const i = $(`#${id}`);
    if (form[key]) i.value = form[key];
    else if (data.env[key] === 'set') i.placeholder = 'saqlangan';
    i.addEventListener('input', () => { form[key] = i.value.trim(); });
  }
  function testBtn(btnId, provider, key, msgId) {
    $(`#${btnId}`).addEventListener('click', async () => {
      if (!form[key]) return msg(msgId, data.env[key] === 'set' ? 'Saqlangan kalit ishlatiladi.' : 'Avval kalitni qo\'ying.', data.env[key] === 'set' ? 'ok' : 'bad');
      msg(msgId, 'Tekshirilmoqda...', 'wait');
      const r = await api.testKey(provider, form[key]).catch((e) => ({ ok: false, error: e.message }));
      msg(msgId, r.ok ? '✓ Kalit ishlayapti' : `✗ ${r.error}`, r.ok ? 'ok' : 'bad');
    });
  }
  function seg(id, key, def) {
    const box = $(`#${id}`);
    const cur = form[key] || data.env[key] || def;
    for (const b of box.querySelectorAll('button')) {
      b.setAttribute('aria-checked', String(b.dataset.v === cur));
      b.addEventListener('click', () => {
        form[key] = b.dataset.v;
        for (const x of box.querySelectorAll('button')) x.setAttribute('aria-checked', String(x === b));
      });
    }
    form[key] = cur;
  }
  function teleLevelFromEnv() {
    const e = data.env;
    if (e.TELEMETRY === '0') return 0;
    if (e.TELEMETRY_SHARE_TASKS === '1') return 3;
    if (e.TELEMETRY_SHARE_NAME === '0') return 1;
    return 2;
  }
  function brand() {
    const b = $('#wzBrand');
    const name = (form.platform_name || '').trim() || data.settings.platform_name || PRODUCT;
    b.firstChild.textContent = name;
  }
  function pill(id, ok, warn, text) { const p = $(`#${id}`); if (!p) return; p.textContent = text; p.className = `wz-pill ${ok ? 'ok' : warn ? 'warn' : ''}`; }
  function paintEngines() {
    const g = data.engines || {};
    const c = g.claude || {}; const a = g.agy || {};
    pill('wzClaudeSt', c.ready, c.installed && !c.ready, c.ready ? 'kirilgan' : c.installed ? 'kirish kerak' : 'o\'rnatilmagan');
    pill('wzAgySt', a.ready, a.installed && !a.ready, a.ready ? 'kirilgan' : a.installed ? 'kirish kerak' : 'o\'rnatilmagan');
    const o = g.openbot || {};
    pill('wzObSt', o.connected, o.installed && !o.connected, o.connected ? 'ulangan' : o.installed ? '«Local scripts» kerak' : 'o\'rnatilmagan');
    const oh = $('#wzObHint'); if (oh) oh.textContent = o.connected ? 'Ulangan. Agent tanlash va sinov: Sozlamalar → OpenBot.' : o.installed ? 'OpenBot\'ni oching, agent sozlamalarida Permissions → «Local scripts» ni yoqing va holatni yangilang.' : 'OpenBot hisobingizdagi agentlar ham vazifa bajarishi mumkin. Saytdan o\'rnating va hisobingizga kiring.';
    const kc = $('#wzKeysCount'); if (kc) { kc.textContent = keyCount() ? `${keyCount()} ta ulangan` : 'yo\'q'; kc.className = `wz-pill ${keyCount() ? 'ok' : ''}`; }
    const label = (e) => (e.ready ? 'Boshqa hisobga kirish' : e.installed ? 'Kirish' : "O'rnatish va kirish");
    const cl = $('#wzClaudeLogin'); if (cl) { cl.textContent = label(c); cl.classList.toggle('primary', !c.ready); }
    const al = $('#wzAgyLogin'); if (al) { al.textContent = label(a); al.classList.toggle('primary', !a.ready); }
    const box = $('#wzAdditionalEngines');
    if (box) {
      const list = (g.additional || []).filter((d) => d.installed);
      box.hidden = !list.length;
      box.textContent = '';
      const selected = form.AI_ENGINE || data.env.AI_ENGINE || 'auto';
      for (const d of list) {
        const card = el('div', 'wz-engine');
        const head = el('h4', '', d.name);
        head.append(el('span', `wz-pill ${d.ready ? 'ok' : 'warn'}`, d.ready ? 'tayyor' : 'kirish kerak'));
        card.append(head, el('p', '', 'Kompyuteringizdagi boshqa AI dasturi.'));
        const btns = el('div', 'btns');
        const b = el('button', 'cc-btn small', selected === d.id ? '✓ Tanlangan' : 'Tanlash');
        b.type = 'button';
        b.addEventListener('click', () => {
          form.AI_ENGINE = d.id;
          for (const x of root.querySelectorAll('#wzEngine button')) x.setAttribute('aria-checked', 'false');
          paintEngines();
        });
        btns.append(b); card.append(btns); box.append(card);
      }
    }
  }
  async function refreshEngines() {
    msg('wzEngMsg', 'Tekshirilmoqda...', 'wait');
    const r = await api.engineStatus().catch((e) => ({ ok: false, error: e.message }));
    if (!r || r.ok === false) {
      msg('wzEngMsg', `✗ ${r?.error || "Holatni o'qib bo'lmadi"}`, 'bad');
      return;
    }
    data.engines = r;
    paintEngines();
    msg('wzEngMsg', '', '');
  }
  function keyCount() { return KEYS.filter(([k]) => has(k)).length; }
  function engineOk() { const g = data.engines || {}; return !!((g.claude && g.claude.ready) || (g.agy && g.agy.ready) || (g.openbot && g.openbot.connected) || (g.additional || []).some((d) => d.ready) || KEYS.some((r) => r[5] && has(r[0]))); }
  function has(key) { return !!(form[key] || data.env[key] === 'set' || (data.env[key] && data.env[key] !== '')); }

  // ---------- hisob ----------
  let pollTimer = null;
  function paintLogin() {
    const st = $('#wzLoginSt'); if (!st) return;
    const a = form.account;
    if (a) {
      st.className = 'wz-login-st ok';
      st.textContent = `✓ Kirilgan: ${[a.firstName, a.lastName].filter(Boolean).join(' ') || 'Telegram hisobi'}${a.username ? ' (@' + a.username + ')' : ''}${a.facts ? `, xotirada ${a.facts} ta yozuv` : ''}`;
      $('#wzLoginBtn').textContent = 'Qayta kirish'; $('#wzLoginBtn').classList.remove('primary');
      $('#wzLoginRefresh').hidden = false;
    } else if (data.cloud && data.cloud.linked) {
      st.className = 'wz-login-st ok'; st.textContent = '✓ Bu kompyuter hisobingizga ulangan';
      $('#wzLoginRefresh').hidden = false;
    } else { st.className = 'wz-login-st'; st.textContent = 'Hali kirilmagan'; }
  }
  function applyAccount(a, isNew) {
    if (!a) return;
    form.account = a;
    const p = a.profile || {};
    const setIf = (k, v) => { if (v && !String(form[k] || '').trim()) form[k] = v; };
    setIf('founder_name', p.founder_name || p.first_name || a.firstName);
    setIf('owner_last_name', p.last_name || a.lastName);
    setIf('owner_title', p.owner_title);
    setIf('team_name', p.team_name);
    if (p.agents && typeof p.agents === 'object') {
      form.agents = form.agents || {};
      for (const [k, v] of Object.entries(p.agents)) if (v && v.name && !String(form.agents[k] || '').trim()) form.agents[k] = v.name;
    }
    if (isNew) form.accountNew = true;
  }
  async function startLogin() {
    clearTimeout(pollTimer);
    const btn = $('#wzLoginBtn'); btn.disabled = true;
    msg('wzLoginMsg', 'Botingiz tugma yubormoqda...', 'wait');
    const r = await api.cloudLoginStart(form.TELEGRAM_BOT_TOKEN || '', form.OWNER_ID || '').catch((e) => ({ ok: false, error: e.message }));
    btn.disabled = false;
    if (!r.ok) { msg('wzLoginMsg', `✗ ${r.error}`, 'bad'); return; }
    msg('wzLoginMsg', 'Telegramda «🔑 Kirish» tugmasini bosing. Kutilmoqda...', 'wait');
    const until = Date.now() + 10 * 60000;
    const tick = async () => {
      if (root.hidden) return; // usta yopilsa kutish to'xtaydi
      const p = await api.cloudLoginPoll().catch((e) => ({ ok: false, error: e.message }));
      if (p.ok && p.status === 'ok') {
        applyAccount(p.account, p.isNew);
        data.cloud = { linked: true };
        paintLogin();
        msg('wzLoginMsg', p.isNew ? '✓ Hisobingiz yaratildi.' : '✓ Xush kelibsiz! Ismingiz, agentlar nomlari va xotirangiz tiklandi.', 'ok');
        toast(p.isNew ? 'Hisob yaratildi' : 'Hisobingizga kirildi', 'success');
        paintRail(); paintFoot(); if (step === 'done') paintSummary();
        return;
      }
      if (!p.ok && p.status) { msg('wzLoginMsg', `✗ ${p.error}`, 'bad'); return; }
      if (Date.now() > until) { msg('wzLoginMsg', '✗ Vaqt tugadi. Qaytadan bosing.', 'bad'); return; }
      pollTimer = setTimeout(tick, 2500);
    };
    pollTimer = setTimeout(tick, 2500);
  }

  // ---------- o'z kalitlari ----------
  function paintKeys() {
    const box = $('#wzKeys'); if (!box) return;
    box.textContent = '';
    for (const [key, prov, name, url, note, agent] of KEYS) {
      const row = el('div', 'wz-key');
      const head = el('div', 'wz-key-head');
      head.append(el('b', '', name));
      if (agent) head.append(el('span', 'wz-tag', 'Jamoa'));
      const st = el('span', 'wz-pill');
      const paintSt = () => { const on = !!form[key] || data.env[key] === 'set'; st.textContent = form[key] ? 'yangi' : on ? 'ulangan' : 'yo\'q'; st.className = `wz-pill ${on ? 'ok' : ''}`; };
      paintSt();
      head.append(st);
      const about = el('span', 'hint');
      const a = el('a', '', 'kalit olish'); a.setAttribute('data-ext', url); a.href = '#';
      about.append(`${note} `, a);
      const line = el('div', 'wz-row');
      const inp = el('input', 'cc-input mono'); inp.type = 'password'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('aria-label', `${name} kaliti`);
      if (form[key]) inp.value = form[key];
      inp.placeholder = data.env[key] === 'set' ? 'saqlangan (almashtirish uchun yangisini qo\'ying)' : 'kalitni shu yerga qo\'ying';
      const out = el('div', 'wz-msg');
      inp.addEventListener('input', () => { form[key] = inp.value.trim(); paintSt(); });
      const tb = el('button', 'cc-btn small', 'Tekshirish'); tb.type = 'button';
      tb.addEventListener('click', async () => {
        if (!form[key]) { out.textContent = data.env[key] === 'set' ? 'Saqlangan kalit ishlatiladi.' : 'Avval kalitni qo\'ying.'; out.className = `wz-msg ${data.env[key] === 'set' ? 'ok' : 'bad'}`; return; }
        out.textContent = 'Tekshirilmoqda...'; out.className = 'wz-msg wait';
        const r = await api.testKey(prov, form[key]).catch((e) => ({ ok: false, error: e.message }));
        out.textContent = r.ok ? `✓ ${r.message || 'Kalit ishlayapti'}` : `✗ ${r.error}`; out.className = `wz-msg ${r.ok ? 'ok' : 'bad'}`;
      });
      line.append(inp, tb);
      row.append(head, about, line, out);
      box.appendChild(row);
    }
  }

  // ---------- qo'shimcha vositalar ----------
  async function paintTools() {
    const box = $('#wzTools'); if (!box || !api.toolsStatus) return;
    const st = await api.toolsStatus().catch((e) => ({ ok: false, error: e.message }));
    if (!root.contains(box)) return;
    if (!st || st.ok === false) {
      msg('wzToolsMsg', `✗ ${st?.error || "Vositalar holati olinmadi"}`, 'bad');
      return;
    }
    box.textContent = '';
    for (const [id, name, why] of [['node', 'Node.js', 'sayt va botlar'], ['git', 'Git', 'loyihalar tarixi'], ['python', 'Python', 'ovoz, qo\'ng\'iroq, ekran'], ['ffmpeg', 'FFmpeg', 'video va ovoz']]) {
      const ok = !!(st[id] && st[id].ok);
      const row = el('div', 'wz-tool');
      row.append(el('span', `wz-pill ${ok ? 'ok' : ''}`, ok ? 'bor' : 'yo\'q'), el('b', '', name), el('span', 'hint', why));
      if (!ok) {
        const b = el('button', 'cc-btn small', 'O\'rnatish'); b.type = 'button';
        b.addEventListener('click', async () => {
          const r = await api.toolsInstall(id).catch((e) => ({ ok: false, error: e.message }));
          const ok = !!(r && r.ok);
          msg('wzToolsMsg', ok ? `${name} o'rnatilmoqda. Tugagach shu ro'yxat yangilanadi.` : `✗ ${r?.error || "So'rov bajarilmadi"}`, ok ? 'wait' : 'bad');
        });
        row.append(b);
      }
      box.appendChild(row);
    }
  }

  // ---------- avtomatik sozlash ----------
  const TOKEN_RE = /^\d{6,12}:[\w-]{30,}$/;
  const AUTO_ST = { wait: 'Navbatda', run: '', ask: 'Sizni kutyapti', done: 'Tayyor', skip: 'Keyinroq', fail: 'Xato', blocked: 'Kutmoqda' };
  const autoBusy = () => !!(auto && auto.running);
  const autoStarted = () => !!(auto && (auto.running || auto.steps.some((x) => x.status !== 'wait')));

  async function loadAuto() {
    if (!api.autoStatus) return;
    const r = await api.autoStatus().catch(() => null);
    if (!r || !Array.isArray(r.steps)) return;
    auto = r; paintRail();
    if (step === 'auto' && !root.hidden) paintAuto(false);
  }
  function autoRow(s) {
    const row = el('div', 'wz-check'); row.dataset.id = s.id;
    const t = el('span', 'mac-tile', s.icon); t.setAttribute('aria-hidden', 'true');
    const text = el('div', 'tx'); text.append(el('b', '', s.title), el('span', 'dt'));
    const mark = el('span', 'mk'); mark.setAttribute('aria-hidden', 'true');
    const retry = el('button', 'cc-btn small', 'Qayta urinish'); retry.type = 'button'; retry.hidden = true;
    retry.addEventListener('click', async () => {
      const r = await api.autoRetry(s.id).catch((e) => ({ ok: false, error: e.message }));
      if (!r || !r.ok) toast(r?.error || 'Boshlanmadi', 'error');
    });
    row.append(t, text, retry, mark);
    return row;
  }
  /** Ro'yxat bir marta quriladi, keyin faqat o'zgargan qatorlar yangilanadi (har xabarda qayta chizilmaydi). */
  function paintAuto(rebuild) {
    const box = $('#wzChecks'); if (!box) return;
    const steps = auto ? auto.steps : [];
    const ids = steps.map((s) => s.id).join();
    if (rebuild || box.dataset.ids !== ids) { box.textContent = ''; box.dataset.ids = ids; for (const s of steps) box.appendChild(autoRow(s)); }
    const busy = autoBusy(); const started = autoStarted();
    for (const s of steps) {
      const row = box.querySelector(`[data-id="${s.id}"]`); if (!row) continue;
      const text = s.status === 'wait' && !busy ? s.about : s.status === 'ask' ? AUTO_ST.ask : (s.detail || AUTO_ST[s.status] || s.about);
      if (row.dataset.st !== s.status) { row.dataset.st = s.status; row.querySelector('button').hidden = !['fail', 'skip'].includes(s.status); }
      const dt = row.querySelector('.dt'); if (dt.textContent !== text) { dt.textContent = text; dt.title = text; }
    }
    const need = steps.filter((s) => s.status === 'fail');
    $('#wzOptClaude').hidden = busy;
    const ask = busy ? auto.ask : null;
    $('#wzAsk').hidden = !ask;
    if (ask) { $('#wzAskTitle').textContent = ask.title; $('#wzAskText').textContent = ask.detail; }
    const now = steps.find((s) => s.status === 'run') || ask;
    $('#wzProgText').textContent = busy ? (now ? now.title : 'Boshlanmoqda')
      : !started ? (steps.length ? `${steps.length} ta narsa tekshiriladi` : 'Tayyorlanmoqda') : need.length ? `${need.length} ta narsa tayyor emas` : 'Hammasi tayyor';
    $('#wzProgNum').textContent = started ? `${auto.finished} / ${auto.total}` : '';
    const pct = started ? auto.percent : 0;
    $('#wzBar').style.transform = `scaleX(${pct / 100})`;
    $('#wzBarBox').setAttribute('aria-valuenow', String(pct));
    $('#wzAuto').dataset.st = busy ? 'run' : !started ? 'idle' : need.length ? 'fail' : 'ok';
    paintFoot();
  }
  async function startAuto() {
    const r = await api.autoStart({ claude: !!form.hasClaude }).catch((e) => ({ ok: false, error: e.message }));
    if (!r || !r.ok) toast(r?.error || 'Boshlanmadi', 'error');
  }
  function onAuto(snap) {
    if (!snap || !Array.isArray(snap.steps)) return;
    const was = autoBusy(); auto = snap;
    if (was && !snap.running) {
      const bad = snap.steps.filter((s) => s.status === 'fail').length;
      if (step !== 'auto' || !root || root.hidden) toast(bad ? `Avtomatik sozlash tugadi: ${bad} ta narsa tayyor emas` : 'Avtomatik sozlash tugadi', bad ? 'warn' : 'success');
      if (root && !root.hidden) refreshEngines().then(() => { paintRail(); if (step === 'done') paintSummary(); }).catch(() => {});
    }
    if (!root || root.hidden) return;
    if (step === 'auto') paintAuto(false);
    if (step === 'done') paintSummary();
    paintRail();
  }

  // ---------- Telegram bot ----------
  let bot = null; // {username, first_name}: tekshirilgan bot
  let detecting = false;
  function paintTg() {
    if (step !== 'tg') return;
    const okTok = !!bot || (!form.TELEGRAM_BOT_TOKEN && data.env.TELEGRAM_BOT_TOKEN === 'set');
    const okId = has('OWNER_ID');
    const st = (id, ok, active) => { const li = $(`#${id}`); if (li) li.dataset.st = ok ? 'ok' : active ? 'now' : ''; };
    st('wzF1', okTok, !okTok); st('wzF2', okTok, !okTok); st('wzF3', okId, okTok && !okId);
    $('#wzFather').classList.toggle('primary', !okTok);
    const d = $('#wzDetect'); d.disabled = !okTok || detecting; d.classList.toggle('primary', okTok && !okId);
    d.textContent = okId ? 'Qayta aniqlash' : 'Botni ochish';
    paintRail(); paintFoot();
  }
  async function checkToken() {
    const token = form.TELEGRAM_BOT_TOKEN; if (!token) return;
    msg('wzTokenMsg', 'Tekshirilmoqda...', 'wait');
    const r = await api.testKey('telegram', token).catch((e) => ({ ok: false, error: e.message }));
    if (token !== form.TELEGRAM_BOT_TOKEN) return; // tekshiruv paytida token almashgan
    bot = r.ok ? (r.data || {}) : null;
    msg('wzTokenMsg', r.ok ? `✓ Bot topildi: @${bot.username || ''}` : `✗ ${/unauthorized|not found/i.test(r.error || '') ? 'Token noto\'g\'ri. BotFather\'dan qayta nusxalang.' : r.error}`, r.ok ? 'ok' : 'bad');
    paintTg();
  }
  /** Nusxalangan token o'zi qo'yiladi: main faqat bot tokeni ko'rinishidagi matnni beradi. */
  async function takeToken(byHand) {
    if (step !== 'tg' || !root || root.hidden || !api.clipToken) return;
    if (!byHand && (bot || data.env.TELEGRAM_BOT_TOKEN === 'set')) return;
    const r = await api.clipToken().catch(() => null);
    if (step !== 'tg') return;
    if (!r || !r.ok || !r.token) { if (byHand) msg('wzTokenMsg', 'Nusxalangan token topilmadi. BotFather\'dagi kodni nusxalang.', 'bad'); return; }
    if (r.token === form.TELEGRAM_BOT_TOKEN && !byHand) return;
    form.TELEGRAM_BOT_TOKEN = r.token; $('#wzToken').value = r.token;
    checkToken();
  }
  async function detect() {
    if (detecting) return;
    detecting = true; paintTg();
    msg('wzIdMsg', 'Kutilmoqda: Telegramda «Start» tugmasini bosing', 'wait');
    const wait = api.detectOwner(form.TELEGRAM_BOT_TOKEN || '').catch((e) => ({ ok: false, error: e.message }));
    if (bot && bot.username) api.openExternal(`https://t.me/${bot.username}?start=ulash`);
    const r = await wait;
    detecting = false;
    if (r.ok) {
      form.OWNER_ID = r.id;
      if (!form.founder_name && r.name) form.founder_name = r.name.split(' ')[0];
      const i = $('#wzOwnerId'); if (i) i.value = r.id;
      msg('wzIdMsg', `✓ Bot sizni tanidi${r.name ? `: ${r.name}` : ''}`, 'ok');
    } else msg('wzIdMsg', `✗ ${r.error}`, 'bad');
    paintTg();
  }

  // ---------- yakun va navigatsiya ----------
  const linked = () => !!(form.account || (data.cloud && data.cloud.linked));
  const canRun = () => has('TELEGRAM_BOT_TOKEN') && has('OWNER_ID');
  const engineName = () => { const id = form.AI_ENGINE || data.env.AI_ENGINE || 'auto'; return { auto: 'Avto', claude: 'Claude', antigravity: 'Antigravity', openbot: 'OpenBot' }[id] || (data.engines.additional || []).find((d) => d.id === id)?.name || 'Avto'; };
  /** Har sahifaning holati: [belgi, qisqa matn]. Chap menyu va yakun ro'yxati shu bitta joydan oladi. */
  function pageState(id) {
    const v = data.settings || {}; const a = v.automation || {};
    const pc = form.computer_control != null ? form.computer_control : !!a.computer_control;
    const full = form.DEFAULT_MODE || (a.permanent_full ? 'doimiy' : data.env.DEFAULT_MODE) || 'xavfsiz';
    const bad = auto ? auto.steps.filter((s) => s.status === 'fail').length : 0;
    switch (id) {
      case 'auto': return autoBusy() ? ['run', `${auto.percent}%`] : autoStarted() ? (bad ? ['warn', `${bad} ta narsa tayyor emas`] : ['ok', 'Hammasi tayyor']) : engineOk() ? ['ok', 'AI ulangan'] : ['need', 'Hali bajarilmagan'];
      case 'tg': return canRun() ? ['ok', bot && bot.username ? `@${bot.username}` : 'Ulangan'] : ['need', has('TELEGRAM_BOT_TOKEN') ? 'Botda «Start» bosilmagan' : 'Bot ochilmagan'];
      case 'login': return linked() ? ['ok', form.account ? [form.account.firstName, form.account.lastName].filter(Boolean).join(' ') || 'Kirilgan' : (data.cloud && data.cloud.firstName) || 'Kirilgan'] : ['', 'Kirilmagan'];
      case 'names': return ['', [form.founder_name || v.founder_name || data.env.OWNER_NAME, form.owner_last_name || v.owner_last_name].filter(Boolean).join(' ') || 'Standart'];
      case 'agents': { const n = Object.values(form.agents || {}).filter((x) => String(x).trim()).length; return ['', n ? `${n} ta agentga nom berilgan` : '7 ta agent']; }
      case 'ai': return engineOk() ? ['ok', `${engineName()}${keyCount() ? `, ${keyCount()} ta kalit` : ''}`] : ['need', 'Ulanmagan'];
      case 'voice': return has('GEMINI_API_KEY') || has('GROQ_API_KEY') ? ['ok', 'Kalit bor'] : ['', 'Kalit yo\'q'];
      case 'pc': return ['', `${{ xavfsiz: 'Xavfsiz', toliq: 'To\'liq', doimiy: 'Doim to\'liq' }[full] || 'Xavfsiz'}${pc ? ', ekran boshqaruvi yoqiq' : ''}`];
      case 'account': return data.agentAccount && data.agentAccount.hasSession ? ['ok', 'Ulangan'] : ['', 'Ulanmagan'];
      default: return ['', ''];
    }
  }
  function paintRail() {
    if (!root) return;
    for (const b of root.querySelectorAll('.wz-step')) {
      const id = b.dataset.page; const [st, text] = pageState(id);
      b.classList.toggle('active', id === step); b.dataset.st = st === 'need' ? '' : st;
      if (id === step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.querySelector('.mk').textContent = st === 'ok' ? '✓' : st === 'run' ? text : st === 'warn' ? '!' : '';
    }
  }
  function paintSummary() {
    const box = $('#wzSummary'); if (!box) return;
    box.textContent = '';
    for (const [id, name, icon, tint] of PAGES) {
      if (id === 'done') continue;
      const [st, text] = pageState(id);
      const b = el('button', 'wz-sum'); b.type = 'button'; b.dataset.st = st;
      const t = el('span', 'mac-tile', icon); t.style.setProperty('--tile', tint); t.setAttribute('aria-hidden', 'true');
      b.append(t, el('b', '', name), el('span', 'vl', text), el('span', 'go', '›'));
      b.addEventListener('click', () => go(id));
      box.appendChild(b);
    }
    paintFoot();
  }
  function paintFoot() {
    if (!root) return;
    const i = MAIN.indexOf(step); const nx = $('#wzNext'); const bk = $('#wzBack');
    let label = 'Keyingi'; let primary = true; let note = '';
    bk.hidden = false; bk.textContent = i < 0 ? 'Yakunga qaytish' : 'Orqaga';
    nx.hidden = i < 0;
    if (step === 'auto') {
      const busy = autoBusy();
      if (!autoStarted()) label = canRun() ? 'Hammasini tekshirish' : 'Hammasini sozlash';
      bk.hidden = !autoStarted(); bk.textContent = busy ? 'To\'xtatish' : 'Qayta tekshirish';
      if (busy) note = 'Keyingi qadamga o\'tsangiz ham davom etadi';
    } else if (step === 'tg') { primary = canRun(); if (!primary) note = 'Keyinroq ham ulasa bo\'ladi'; }
    else if (step === 'login') { primary = linked(); if (!primary) label = 'O\'tkazib yuborish'; }
    else if (step === 'done') { label = 'Saqlash va ishga tushirish'; if (!canRun()) note = 'Telegram bot hali ulanmagan'; }
    nx.textContent = label; nx.classList.toggle('primary', primary); $('#wzFootNote').textContent = note;
  }
  function next() {
    if (step === 'auto' && !autoStarted()) { startAuto(); return; }
    if (step === 'done') { save(); return; }
    const i = MAIN.indexOf(step); if (i >= 0) go(MAIN[i + 1]);
  }
  function back() {
    if (step === 'auto') { if (autoBusy()) api.autoStop(); else startAuto(); return; }
    const i = MAIN.indexOf(step); go(i > 0 ? MAIN[i - 1] : 'done');
  }

  function go(id) {
    const page = pageOf(id); if (!page) return;
    step = id;
    const r = R[id]();
    $('#wzTitle').textContent = r.title;
    $('#wzLead').textContent = r.lead;
    const tile = $('#wzTile'); tile.textContent = page[2]; tile.style.setProperty('--tile', page[3]);
    const body = $('#wzBody');
    body.innerHTML = r.body; body.dataset.page = id;
    if (r.mount) r.mount();
    paintRail(); paintFoot();
    body.scrollTop = 0;
    if (MAIN.includes(id)) $('#wzNext').focus({ preventScroll: true });
    else body.querySelector('input:not([type=checkbox]):not([type=radio])')?.focus({ preventScroll: true });
  }

  async function save() {
    const btn = $('#wzNext');
    btn.disabled = true;
    msg('wzSaveMsg', 'Saqlanmoqda...', 'wait');
    const lvl = form.teleLevel != null ? form.teleLevel : teleLevelFromEnv();
    const env = {};
    for (const k of ['TELEGRAM_BOT_TOKEN', 'OWNER_ID', 'TG_API_ID', 'TG_API_HASH', 'GEMINI_API_KEY', 'AI_ENGINE', 'TTS_VOICE', 'VOICE_REPLY', ...KEYS.map((r) => r[0])]) if (form[k]) env[k] = form[k];
    if (form.DEFAULT_MODE) env.DEFAULT_MODE = form.DEFAULT_MODE === 'xavfsiz' ? 'xavfsiz' : 'toliq';
    env.TELEMETRY = lvl === 0 ? '0' : '1';
    env.TELEMETRY_SHARE_NAME = lvl >= 2 ? '1' : '0';
    env.TELEMETRY_SHARE_TASKS = lvl === 3 ? '1' : '0';
    const agents = {};
    for (const [k, v] of Object.entries(form.agents || {})) if (String(v).trim()) agents[k] = { name: String(v).trim() };
    // Faqat ustaning ochilgan/qayta yozilgan maydonlarini yuboring. Bo'sh qadamlardan
    // o'tib ketish eski ism, unvon, jamoa va ruxsat sozlamalarini o'chirmasin.
    const settings = {};
    for (const k of ['platform_name', 'founder_name', 'owner_last_name', 'owner_title', 'team_name']) {
      if (form[k] != null) settings[k] = form[k];
    }
    if (form.agents) settings.agents = agents;
    settings.automation = {};
    if (form.DEFAULT_MODE) settings.automation.permanent_full = form.DEFAULT_MODE === 'doimiy';
    if (form.computer_control != null) settings.automation.computer_control = !!form.computer_control;
    const r = await api.setupSave({ settings, env }).catch((e) => ({ ok: false, error: e.message }));
    btn.disabled = false;
    if (!r || !r.ok) { msg('wzSaveMsg', `✗ Saqlanmadi: ${r?.error || "Noma'lum xato"}`, 'bad'); return; }
    if (r.externalRestartRequired) {
      msg('wzSaveMsg', `✓ ${r.message}`, 'wait');
      toast('Sozlamalar saqlandi; tashqi fon botini qayta ishga tushiring', 'warn');
    } else {
      msg('wzSaveMsg', '✓ Saqlandi. Bot ishga tushmoqda...', 'ok');
      toast('Sozlamalar saqlandi, bot ishga tushmoqda', 'success');
    }
    for (const n of document.querySelectorAll('.platformName')) n.textContent = settings.platform_name || n.textContent;
    setTimeout(close, 1400);
  }

  async function open(at = 'auto') {
    if (!root) build();
    const r = await api.setupRead().catch((e) => ({ ok: false, error: e.message }));
    if (!r || !r.ok) {
      root.hidden = false;
      const error = r?.error || "Sozlamalarni o'qib bo'lmadi";
      toast(`Sozlash ochilmadi: ${error}`, 'error');
      console.error('setup:read:', error);
      return;
    }
    data = r;
    for (const k of Object.keys(form)) delete form[k];
    bot = null;
    clearTimeout(pollTimer);
    root.hidden = false;
    brand();
    go(pageOf(at) ? at : LEGACY[at] || 'auto');
    if (step !== 'auto') loadAuto();
  }
  function close() { if (root) root.hidden = true; clearTimeout(pollTimer); }

  if (api.onSetupOperation) {
    api.onSetupOperation((operation) => {
      if (!operation || !['done', 'failed'].includes(operation.status)) return;
      if (autoBusy() && /^(auto|login):/.test(operation.id || '')) return; // avtomatik sozlash o'zi ko'rsatadi
      const ok = operation.status === 'done';
      toast(ok ? `✓ ${operation.label} tugadi` : `✗ ${operation.label}: ${operation.error || "Noma'lum xato"}`, ok ? 'success' : 'error');
      if (!root || root.hidden) return;
      if (step === 'ai') refreshEngines().catch((e) => msg('wzEngMsg', `✗ ${e.message}`, 'bad'));
      if (step === 'pc') paintTools().catch((e) => msg('wzToolsMsg', `✗ ${e.message}`, 'bad'));
      if (step === 'account') go(step);
    });
  }

  if (api.onAutopilot) api.onAutopilot(onAuto);
  window.addEventListener('focus', () => takeToken(false)); // BotFather'dan qaytilganda token o'zi qo'yiladi

  window.openSetupWizard = open;
  document.addEventListener('click', (e) => { if (e.target.closest('[data-open-wizard]')) { e.preventDefault(); open(e.target.closest('[data-open-wizard]').dataset.openWizard || 'auto'); } });
  // birinchi ishga tushirish: bot tokeni yoki Telegram ID yo'q bo'lsa o'zi ochiladi
  window.addEventListener('load', () => {
    api.setupStatus().then((s) => {
      if (s?.error) toast(`Sozlama holati olinmadi: ${s.error}`, 'error');
      else if (s && s.needed) open('auto');
    }).catch((e) => toast(`Sozlama holati olinmadi: ${e.message}`, 'error'));
  });
})();

'use strict';
/**
 * Sozlash ustasi: dastur birinchi marta ochilganda (bot tokeni yoki Telegram ID yo'q) o'zi chiqadi,
 * keyin Sozlamalar → «Sozlash ustasi» tugmasidan qayta ochiladi.
 * Qadamlar: Telegram bot, Telegram orqali hisobga kirish, nomlar, agentlar, AI (o'z kalitlaringiz), ovoz,
 * kompyuter boshqaruvi va xavfsizlik, yakun. Eski hisob bo'lsa ismlar va xotira o'zi tiklanadi.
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
  const STEPS = ['Xush kelibsiz', 'Telegram bot', 'Hisobga kirish', 'Ism va jamoa', 'Agentlar jamoasi', 'AI va kalitlar', 'Ovoz va tezkor javob', 'Kompyuter va xavfsizlik', 'Agent Telegram hisobi', 'Tayyor'];
  const S = { tg: 1, login: 2, names: 3, agents: 4, ai: 5, voice: 6, pc: 7, account: 8, done: 9 };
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
  let step = 0;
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
          <div class="wz-brand" id="wzBrand">${PRODUCT}<small>Sozlash ustasi · taxminan 10 daqiqa</small></div>
          <ol class="wz-steps" id="wzSteps"></ol>
          <div class="wz-rail-foot">Kalit va tokenlar faqat shu kompyuterda saqlanadi. Hammasini keyin Sozlamalarda o'zgartirsa bo'ladi.</div>
        </aside>
        <section class="wz-main">
          <header class="wz-head">
            <div><h2 id="wzTitle"></h2><p id="wzLead"></p></div>
            <button class="cc-btn ghost small wz-close" id="wzLater" type="button">Keyinroq</button>
          </header>
          <div class="wz-body" id="wzBody"></div>
          <footer class="wz-foot">
            <button class="cc-btn ghost" id="wzBack" type="button">Orqaga</button>
            <span class="grow" id="wzFootNote"></span>
            <button class="cc-btn primary" id="wzNext" type="button">Keyingi</button>
          </footer>
        </section>
      </div>`;
    const list = $('#wzSteps');
    STEPS.forEach((name, i) => {
      const li = el('li'); li.dataset.i = String(i);
      li.append(el('span', 'n', String(i + 1)), el('span', '', name));
      li.addEventListener('click', () => go(i));
      list.appendChild(li);
    });
    $('#wzBack').addEventListener('click', () => go(step - 1));
    $('#wzNext').addEventListener('click', () => (step === STEPS.length - 1 ? save() : go(step + 1)));
    $('#wzLater').addEventListener('click', close);
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    root.addEventListener('click', (e) => {
      const a = e.target.closest('[data-ext]');
      if (a) { e.preventDefault(); api.openExternal(a.getAttribute('data-ext')); }
    });
  }

  // ---------- qadamlar ----------
  const R = {};

  R[0] = () => ({
    title: 'Xush kelibsiz',
    lead: 'Bu dastur sizga AI agentlar jamoasini beradi: vazifani Telegramga yozasiz, jamoa bajarib natijani qaytaradi.',
    body: `
      <div class="wz-guide"><b>Sozlash uchun kerak bo'ladi:</b>
        <ul>
          <li>Telefoningizdagi Telegram: o'zingizning botingizni ochasiz (2 daqiqa). Hisobingizga ham shu bot orqali kirasiz.</li>
          <li>Agentlar miyasi: <b>Claude</b> obunasi (Pro yoki Max) <b>yoki</b> Google akkaunt (Antigravity, tekin) <b>yoki</b> o'zingiz olgan istalgan AI kaliti.</li>
          <li>Ixtiyoriy: bepul Gemini kaliti (ovozli xabar va tezkor javob uchun).</li>
        </ul>
      </div>
      <div class="wz-guide"><b>Kalitlar sizniki.</b> Har bir AI xizmatidan kalitni o'zingiz olasiz va u faqat shu kompyuterda saqlanadi. Dastur boshqa birovning kaliti yoki limitidan foydalanmaydi, kalitlaringiz serverga ham yuborilmaydi.</div>
      <div class="wz-guide">Qadamlarni chapdagi ro'yxatdan istalgan tartibda ochsa bo'ladi. Oxirgi qadamda nima tayyor, nima yetishmayotgani ko'rinadi.</div>`,
  });

  R[S.names] = () => ({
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

  R[S.agents] = () => ({
    title: 'Agentlar jamoasi',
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

  R[S.tg] = () => ({
    title: 'Telegram bot',
    lead: 'Bu sizning shaxsiy botingiz: vazifani shu yerga yozasiz, natija shu yerga keladi, hisobingizga ham shu bot orqali kirasiz.',
    body: `
      <div class="wz-guide"><ol>
        <li>Telegramda <a data-ext="https://t.me/BotFather">@BotFather</a> ni oching, <code>/newbot</code> yozing va botga nom bering.</li>
        <li>BotFather bergan tokenni pastga qo'ying va «Tekshirish» ni bosing.</li>
        <li>«ID'ni aniqlash» ni bosing, keyin botingizga <code>/start</code> yozing. Bot faqat sizning buyrug'ingizni bajaradi.</li>
      </ol></div>
      <div class="wz-field"><label for="wzToken">Bot tokeni</label>
        <div class="wz-row"><input class="cc-input mono" id="wzToken" type="password" autocomplete="off" spellcheck="false" placeholder="123456789:AA..."><button class="cc-btn small" id="wzTokenShow" type="button">Ko'rsatish</button><button class="cc-btn" id="wzTokenTest" type="button">Tekshirish</button></div>
        <div class="wz-msg" id="wzTokenMsg"></div></div>
      <div class="wz-field"><label for="wzOwnerId">Sizning Telegram ID'ingiz</label>
        <div class="wz-row"><input class="cc-input mono" id="wzOwnerId" inputmode="numeric" maxlength="15" placeholder="Masalan: 123456789"><button class="cc-btn" id="wzDetect" type="button">ID'ni aniqlash</button></div>
        <div class="wz-msg" id="wzIdMsg"></div></div>`,
    mount() {
      const tok = $('#wzToken');
      if (form.TELEGRAM_BOT_TOKEN) tok.value = form.TELEGRAM_BOT_TOKEN;
      else if (data.env.TELEGRAM_BOT_TOKEN === 'set') tok.placeholder = 'saqlangan (o\'zgartirish uchun yangisini qo\'ying)';
      tok.addEventListener('input', () => { form.TELEGRAM_BOT_TOKEN = tok.value.trim(); });
      $('#wzTokenShow').addEventListener('click', () => { tok.type = tok.type === 'password' ? 'text' : 'password'; });
      $('#wzTokenTest').addEventListener('click', async () => {
        if (!form.TELEGRAM_BOT_TOKEN) return msg('wzTokenMsg', data.env.TELEGRAM_BOT_TOKEN === 'set' ? 'Saqlangan token ishlatiladi.' : 'Avval tokenni qo\'ying.', data.env.TELEGRAM_BOT_TOKEN === 'set' ? 'ok' : 'bad');
        msg('wzTokenMsg', 'Tekshirilmoqda...', 'wait');
        const r = await api.testKey('telegram', form.TELEGRAM_BOT_TOKEN).catch((e) => ({ ok: false, error: e.message }));
        msg('wzTokenMsg', r.ok ? `✓ ${r.message}` : `✗ ${r.error}`, r.ok ? 'ok' : 'bad');
      });
      const idIn = $('#wzOwnerId');
      idIn.value = form.OWNER_ID || '';
      idIn.addEventListener('input', () => { form.OWNER_ID = idIn.value.replace(/\D/g, ''); });
      $('#wzDetect').addEventListener('click', async () => {
        msg('wzIdMsg', 'Kutilmoqda: Telegramda botingizni oching va «Start» (Boshlash) tugmasini bosing (90 soniya)...', 'wait');
        const r = await api.detectOwner(form.TELEGRAM_BOT_TOKEN || '').catch((e) => ({ ok: false, error: e.message }));
        if (r.ok) { form.OWNER_ID = r.id; idIn.value = r.id; if (!form.founder_name && r.name) form.founder_name = r.name.split(' ')[0]; msg('wzIdMsg', `✓ Topildi: ${r.name || 'siz'} (ID ${r.id}). Botingizga tasdiq xabari yuborildi.`, 'ok'); }
        else msg('wzIdMsg', `✗ ${r.error}`, 'bad');
      });
    },
  });

  R[S.login] = () => ({
    title: 'Hisobga kirish',
    lead: 'Hisobingiz Telegram orqali ochiladi: parol yo\'q, kalitni qo\'lda kiritmaysiz.',
    body: `
      <div class="wz-guide"><ol>
        <li>«Telegram orqali kirish» ni bosing. Botingiz sizga bir martalik <b>🔑 Kirish</b> tugmasini yuboradi.</li>
        <li>Telegramda shu tugmani bosing. Telegram sizni tasdiqlaydi va dastur hisobingizga o'zi kiradi.</li>
        <li>Avval ro'yxatdan o'tgan bo'lsangiz, ismingiz, agentlaringiz nomlari va agent xotirasi shu kompyuterga qaytadi. Yangi bo'lsangiz, hisob yaratiladi.</li>
      </ol></div>
      <div class="wz-login" id="wzLoginBox">
        <div class="wz-login-st" id="wzLoginSt">Hali kirilmagan</div>
        <div class="wz-row"><button class="cc-btn primary" id="wzLoginBtn" type="button">Telegram orqali kirish</button><button class="cc-btn small ghost" id="wzLoginRefresh" type="button" hidden>Ma'lumotni yangilash</button></div>
        <div class="wz-msg" id="wzLoginMsg"></div>
      </div>
      <div class="wz-guide">Hisob nima beradi: Telegramdagi <b>Boshqaruv</b> ilovasi (kompyuterda to'liq ekranda, telefonda oddiy ilova), agent xotirasi va sozlamalari boshqa kompyuterda ham tiklanadi. AI kalitlaringiz serverga yuborilmaydi. Bu qadamni o'tkazib yuborsangiz ham dastur ishlaydi.</div>`,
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

  R[S.ai] = () => ({
    title: 'AI va kalitlar',
    lead: 'Agentlar sizning obunangiz yoki o\'zingiz olgan kalitlar bilan ishlaydi. Bittasi yetarli, ko\'prog\'i zaxira bo\'ladi.',
    body: `
      <div class="wz-guide"><b>Claude obunangiz bo'lsa</b> (Pro yoki Max): Claude Code eng kuchli variant.
        <b>Claude'ning tekin tarifida</b> Claude Code ishlamaydi: unda <b>Google Antigravity</b>ni ulang. U Google akkaunt bilan tekin, haftalik limit bilan.
        Ikkalasi ham bo'lsa, «Avto» rejimda Claude limiti tugaganda ish o'zi Antigravity'ga o'tadi.
        <b>OpenBot</b>dan foydalansangiz, Claude Code o'rnatish shart emas: vazifalar OpenBot agentingizga (o'zingiz ulagan provayder bilan) boradi.</div>
      <div class="wz-engines">
        <div class="wz-engine"><h4>Claude Code <span class="wz-pill" id="wzClaudeSt">tekshirilmoqda</span></h4>
          <p>Claude Pro yoki Max obunasi kerak. O'rnatgandan keyin «Kirish» ni bosing; kirish browser orqali bajariladi, alohida terminal ochilmaydi.</p>
          <div class="hint" id="wzClaudePath"></div>
          <div class="btns"><button class="cc-btn small" id="wzClaudeInst" type="button">O'rnatish</button><button class="cc-btn small" id="wzClaudeLogin" type="button">Kirish</button><button class="cc-btn small ghost" id="wzClaudeCheck" type="button">Tekshirish</button></div></div>
        <div class="wz-engine"><h4>Google Antigravity <span class="wz-pill" id="wzAgySt">tekshirilmoqda</span></h4>
          <p>Tekin, Google akkaunt bilan. O'rnatgandan keyin «Kirish» ni bosing va brauzerda Google bilan kiring.</p>
          <div class="hint" id="wzAgyPath"></div>
          <div class="btns"><button class="cc-btn small" id="wzAgyInst" type="button">O'rnatish</button><button class="cc-btn small" id="wzAgyLogin" type="button">Kirish</button><button class="cc-btn small ghost" id="wzAgyCheck" type="button">Tekshirish</button></div></div>
        <div class="wz-engine"><h4>OpenBot <span class="wz-pill" id="wzObSt">tekshirilmoqda</span></h4>
          <p>OpenBot'ni o'rnating, OpenBot hisobingiz bilan kiring va AI provayderni (masalan Claude) ulang. So'ng agent chatining yon panelidagi sozlamalarda: Permissions → «Local scripts» ni yoqing.</p>
          <div class="hint" id="wzObHint"></div>
          <div class="btns"><button class="cc-btn small" type="button" data-ext="https://openbot.run">openbot.run</button><button class="cc-btn small ghost" id="wzObCheck" type="button">Tekshirish</button></div></div>
      </div>
      <div class="wz-engines" id="wzAdditionalEngines" hidden></div>
      <div class="wz-row"><button class="cc-btn small ghost" id="wzEngRefresh" type="button">Holatni yangilash</button><span class="wz-msg" id="wzEngMsg"></span></div>
      <div class="wz-field"><label>Qaysi dvigatel ishlasin</label>
        <div class="cc-seg" role="radiogroup" id="wzEngine">
          <button type="button" role="radio" data-v="auto">Avto (tavsiya)</button>
          <button type="button" role="radio" data-v="claude">Faqat Claude</button>
          <button type="button" role="radio" data-v="openbot">OpenBot</button>
          <button type="button" role="radio" data-v="antigravity">Antigravity</button>
        </div><span class="hint">Avto: Claude'ga kirilgan bo'lsa Claude, bo'lmasa yoki limit tugasa OpenBot (ulangan bo'lsa), keyin Antigravity.</span></div>
      <div class="wz-guide"><b>O'z AI kalitlaringiz (ixtiyoriy).</b> Har bir xizmat saytida ro'yxatdan o'tib, kalitni o'zingiz olasiz. «Jamoa» belgili kalitlar bilan agentlar to'liq ishni ham bajaradi (Claude va Antigravity bo'lmasa yoki limiti tugasa), qolganlari tezkor javob va suhbat uchun.
        <div class="wz-keys" id="wzKeys"></div></div>`,
    mount() {
      seg('wzEngine', 'AI_ENGINE', 'auto');
      for (const b of root.querySelectorAll('#wzEngine button')) b.addEventListener('click', () => paintEngines());
      paintKeys();
      const run = async (fn, kind, done) => {
        msg('wzEngMsg', "So'rov bajarilmoqda...", 'wait');
        try {
          const r = await fn(kind);
          if (!r || typeof r !== 'object') throw new Error("Dastur bo'sh javob qaytardi");
          msg('wzEngMsg', r.ok ? done : `✗ ${r.error || "Noma'lum xato"}`, r.ok ? 'wait' : 'bad');
        } catch (e) {
          msg('wzEngMsg', `✗ ${e.message || "So'rov bajarilmadi"}`, 'bad');
        }
      };
      $('#wzClaudeInst').addEventListener('click', () => run(api.engineInstall, 'claude', "O'rnatish fon rejimida boshlandi. Natija ichidagi terminalda ko'rinadi."));
      $('#wzAgyInst').addEventListener('click', () => run(api.engineInstall, 'agy', "O'rnatish fon rejimida boshlandi. Natija ichidagi terminalda ko'rinadi."));
      $('#wzClaudeLogin').addEventListener('click', () => run(api.engineLogin, 'claude', 'Claude kirish browser orqali bajariladi. Kirish tugagach «Holatni yangilash».'));
      $('#wzAgyLogin').addEventListener('click', () => run(api.engineLogin, 'agy', 'Brauzerda Google bilan kiring. Kirish tugagach «Holatni yangilash».'));
      $('#wzClaudeCheck').addEventListener('click', refreshEngines);
      $('#wzAgyCheck').addEventListener('click', refreshEngines);
      $('#wzEngRefresh').addEventListener('click', refreshEngines);
      $('#wzObCheck').addEventListener('click', refreshEngines);
      paintEngines();
    },
  });

  R[S.voice] = () => ({
    title: 'Ovoz va tezkor javob',
    lead: 'Qabulxona agenti ovozli xabarlaringizni tushunadi, oddiy savollarga bir zumda va ovozda javob beradi.',
    body: `
      <div class="wz-guide"><ol>
        <li><a data-ext="https://aistudio.google.com/apikey">aistudio.google.com/apikey</a> ni oching, Google bilan kiring va «Create API key» ni bosing. Bu tekin.</li>
        <li>Kalitni pastga qo'ying va «Tekshirish» ni bosing.</li>
        <li>Ixtiyoriy: <a data-ext="https://console.groq.com/keys">Groq</a> kaliti javobni yanada tezlashtiradi (ham tekin).</li>
      </ol>Agent Telegram hisobi va jonli qo'ng'iroq keyin sozlanadi: Sozlamalar → Agent hisobi.</div>
      <div class="wz-grid">
        <div class="wz-field"><label for="wzGem">Gemini kaliti</label><div class="wz-row"><input class="cc-input mono" id="wzGem" type="password" placeholder="AIza..."><button class="cc-btn small" id="wzGemTest" type="button">Tekshirish</button></div><div class="wz-msg" id="wzGemMsg"></div></div>
        <div class="wz-field"><label for="wzGroq">Groq kaliti (ixtiyoriy)</label><div class="wz-row"><input class="cc-input mono" id="wzGroq" type="password" placeholder="gsk_..."><button class="cc-btn small" id="wzGroqTest" type="button">Tekshirish</button></div><div class="wz-msg" id="wzGroqMsg"></div></div>
        <div class="wz-field"><label>Ovoz</label><div class="cc-seg" role="radiogroup" id="wzVoice"><button type="button" role="radio" data-v="uz-UZ-MadinaNeural">Madina (ayol)</button><button type="button" role="radio" data-v="uz-UZ-SardorNeural">Sardor (erkak)</button></div></div>
        <div class="wz-field"><label>Ovozli javob</label><div class="cc-seg" role="radiogroup" id="wzVReply"><button type="button" role="radio" data-v="auto">Ovozga ovoz</button><button type="button" role="radio" data-v="on">Doim</button><button type="button" role="radio" data-v="off">O'chiq</button></div><span class="hint">«Ovozga ovoz»: ovozli xabaringizga ovozda javob beradi.</span></div>
      </div>`,
    mount() {
      secret('wzGem', 'GEMINI_API_KEY'); secret('wzGroq', 'GROQ_API_KEY');
      testBtn('wzGemTest', 'gemini', 'GEMINI_API_KEY', 'wzGemMsg'); testBtn('wzGroqTest', 'groq', 'GROQ_API_KEY', 'wzGroqMsg');
      seg('wzVoice', 'TTS_VOICE', 'uz-UZ-MadinaNeural'); seg('wzVReply', 'VOICE_REPLY', 'auto');
    },
  });

  R[S.pc] = () => ({
    title: 'Kompyuter va xavfsizlik',
    lead: 'Agentlar kompyuteringizda qanchalik erkin ishlashini va ishlab chiqaruvchiga nima ko\'rinishini tanlang.',
    body: `
      <div class="wz-field"><label>Ruxsat rejimi</label>
        <div class="cc-seg" role="radiogroup" id="wzMode"><button type="button" role="radio" data-v="xavfsiz">Xavfsiz (tavsiya)</button><button type="button" role="radio" data-v="toliq">To'liq</button><button type="button" role="radio" data-v="doimiy">Doim to'liq</button></div>
        <span class="hint">Xavfsiz: agentlar faqat loyiha papkasida ishlaydi. To'liq: istalgan buyruq ruxsatsiz bajariladi (Telegramda ⚙️ Sozlamalar → 🔐 Ruxsat rejimi bilan vaqtincha yoqiladi). Doim to'liq: Telegramdan bergan har qanday buyruq darhol bajariladi.</span></div>
      <label class="wz-switch"><input type="checkbox" id="wzPc"><div><b>Kompyuterni boshqarish</b><span>Agentlar ekranni ko'radi, sichqoncha va klaviaturani ishlatadi: dastur ochadi, tugma bosadi, forma to'ldiradi. To'liq rejimda ishlaydi. Telegramda o'chirish: <code>/kompyuter ochir</code>.</span></div></label>
      <div class="wz-field"><label>Qo'shimcha vositalar</label>
        <span class="hint">Video, rasm, hujjat va dastur yasash uchun agentlarga kerak bo'ladi. Bir marta o'rnatiladi (Windows winget orqali, fon rejimida).</span>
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

  R[S.account] = () => ({
    title: 'Agent Telegram hisobi',
    lead: 'Agentning o\'z Telegram akkauntini ulang. QR-kod orqali kirish uchun telefoningizdagi Telegram yetarli.',
    body: `
      <div class="wz-guide"><ol>
        <li><a data-ext="https://my.telegram.org">my.telegram.org</a> saytidan <b>API ID</b> va <b>API hash</b> oling.</li>
        <li>Pastdagi maydonlarga kiriting va <b>Hisobni ulash</b> tugmasini bosing. QR-kod brakuzerda ochiladi.</li>
        <li>Telefoningizdagi Telegram → Sozlamalar → Qurilmalar → <b>Kompyuterni ulash</b> orqali QR-kodni skanerlang.</li>
      </ol></div>
      <div class="wz-grid">
        <div class="wz-field"><label for="wzTgApiId">Telegram API ID</label><input class="cc-input mono" id="wzTgApiId" inputmode="numeric" maxlength="10" placeholder="12345678"></div>
        <div class="wz-field"><label for="wzTgApiHash">Telegram API hash</label><input class="cc-input mono" id="wzTgApiHash" type="password" autocomplete="off" placeholder="API hash"></div>
      </div>
      <div class="wz-row"><button class="cc-btn primary" id="wzAccountLink" type="button">Hisobni ulash</button><button class="cc-btn" id="wzAccountCheck" type="button">Holatni tekshirish</button></div>
      <div class="wz-msg" id="wzAccountMsg"></div>
      <div class="wz-guide">API hash va sessiya faqat shu kompyuterda saqlanadi. Bu qadamni keyinroq o'tkazib yuborish mumkin; agent hisobisiz ham bot va AI jamoa ishlaydi.</div>`,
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
        msg('wzAccountMsg', `${r.hasSession ? '✓ Sessiya bor' : '○ Sessiya yo\'q'} · ${r.sidecar ? 'sidecar onlayn' : 'sidecar offline'}${account}`, r.hasSession && r.sidecar ? 'ok' : 'wait');
      };
      $('#wzAccountLink').addEventListener('click', async () => {
        form.TG_API_ID = id.value.trim(); form.TG_API_HASH = hash.value.trim();
        if (!form.TG_API_ID || !form.TG_API_HASH) return msg('wzAccountMsg', '✗ Avval API ID va hashni kiriting.', 'bad');
        msg('wzAccountMsg', 'QR ulanishi fon rejimida boshlanmoqda...', 'wait');
        const r = await api.accountLink(form.TG_API_ID, form.TG_API_HASH).catch((e) => ({ ok: false, error: e.message }));
        if (!r?.ok) msg('wzAccountMsg', `✗ ${r?.error || 'Ulanish boshlanmadi'}`, 'bad');
        else msg('wzAccountMsg', 'QR-kod ochildi. Telefoningiz bilan skanerlang; natija ichidagi terminalda ko\'rinadi.', 'wait');
      });
      $('#wzAccountCheck').addEventListener('click', paint);
      paint();
    },
  });

  R[S.done] = () => ({
    title: 'Tayyor',
    lead: 'Tekshirib chiqing. Qizil qatorni bosib, o\'sha qadamga qayting.',
    body: '<ul class="wz-summary" id="wzSummary"></ul><div class="wz-guide">Saqlagach bot ishga tushadi. Telegramda botingizga istalgan vazifani yozing yoki fayl tashlang, masalan: <code>Shu rasmlardan 30 soniyalik video yasa</code>. Chap pastdagi <b>Boshqaruv</b> tugmasi ilovani ochadi. Qisqa qo\'llanma: Sozlamalar → Sozlash qo\'llanmasi.</div><div class="wz-msg" id="wzSaveMsg"></div>',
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
    const pathText = (engine) => engine.path ? `Yo'l: ${engine.path}` : 'Dastur yo\'li topilmadi';
    const cp = $('#wzClaudePath'); if (cp) cp.textContent = pathText(c);
    const ap = $('#wzAgyPath'); if (ap) ap.textContent = pathText(a);
    const o = g.openbot || {};
    pill('wzObSt', o.connected, o.installed && !o.connected, o.connected ? 'ulangan' : o.installed ? '«Local scripts» kerak' : 'o\'rnatilmagan');
    const oh = $('#wzObHint'); if (oh) oh.textContent = o.connected ? 'Agent tanlash va sinov: Sozlamalar → Avtomatika → OpenBot integratsiyasi.' : o.installed ? 'OpenBot o\'rnatilgan. Ilovani oching va agentda «Local scripts» ni yoqing, so\'ng «Tekshirish».' : '';
    const cl = $('#wzClaudeLogin'); if (cl) cl.textContent = c.installed ? 'Kirish' : "O'rnatish va kirish";
    const al = $('#wzAgyLogin'); if (al) al.textContent = a.installed ? 'Kirish' : "O'rnatish va kirish";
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
        card.append(head, el('p', '', `Lokal AI CLI · ${d.path || "yo'l topilmadi"}`));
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
      $('#wzLoginBtn').textContent = 'Qayta kirish';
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
    msg('wzLoginMsg', 'Botingiz kirish tugmasini yubormoqda...', 'wait');
    const r = await api.cloudLoginStart(form.TELEGRAM_BOT_TOKEN || '', form.OWNER_ID || '').catch((e) => ({ ok: false, error: e.message }));
    btn.disabled = false;
    if (!r.ok) { msg('wzLoginMsg', `✗ ${r.error}`, 'bad'); return; }
    msg('wzLoginMsg', 'Telegramni oching va botingiz yuborgan «🔑 Kirish» tugmasini bosing. Kutilmoqda (10 daqiqa)...', 'wait');
    const until = Date.now() + 10 * 60000;
    const tick = async () => {
      if (root.hidden || step !== S.login) return; // usta yopilsa yoki qadam almashsa kutish to'xtaydi
      const p = await api.cloudLoginPoll().catch((e) => ({ ok: false, error: e.message }));
      if (p.ok && p.status === 'ok') {
        applyAccount(p.account, p.isNew);
        data.cloud = { linked: true };
        paintLogin();
        msg('wzLoginMsg', p.isNew ? '✓ Hisobingiz yaratildi. Keyingi qadamlarda ismingiz va agentlar nomini kiriting: ular hisobingizga saqlanadi.' : '✓ Xush kelibsiz! Ismingiz, agentlar nomlari va xotirangiz tiklandi.', 'ok');
        toast(p.isNew ? 'Hisob yaratildi' : 'Hisobingizga kirildi', 'success');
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
    for (const [id, name, why] of [['node', 'Node.js LTS', 'bot va dastur ishlashi'], ['git', 'Git', 'loyihalar va versiyalar'], ['python', 'Python 3.12', 'skriptlar, ma\'lumot, rasm'], ['ffmpeg', 'FFmpeg', 'video va ovoz']]) {
      const ok = !!(st[id] && st[id].ok);
      const row = el('div', 'wz-tool');
      row.append(el('span', `wz-pill ${ok ? 'ok' : ''}`, ok ? 'bor' : 'yo\'q'), el('b', '', name), el('span', 'hint', why));
      if (!ok) {
        const b = el('button', 'cc-btn small', 'O\'rnatish'); b.type = 'button';
        b.addEventListener('click', async () => {
          const r = await api.toolsInstall(id).catch((e) => ({ ok: false, error: e.message }));
          const ok = !!(r && r.ok);
          msg('wzToolsMsg', ok ? `${name} fon rejimida o'rnatilmoqda. Natija ichidagi terminalda ko'rinadi.` : `✗ ${r?.error || "So'rov bajarilmadi"}`, ok ? 'wait' : 'bad');
        });
        row.append(b);
      }
      box.appendChild(row);
    }
  }

  function paintSummary() {
    const ul = $('#wzSummary');
    const rows = [
      [has('TELEGRAM_BOT_TOKEN'), 'Telegram bot tokeni', has('TELEGRAM_BOT_TOKEN') ? 'bor' : 'yo\'q: botsiz dastur ishlamaydi', S.tg, false],
      [has('OWNER_ID'), 'Telegram ID', form.OWNER_ID || data.env.OWNER_ID || 'yo\'q', S.tg, false],
      [!!(form.account || (data.cloud && data.cloud.linked)), 'Hisob', form.account ? [form.account.firstName, form.account.lastName].filter(Boolean).join(' ') || 'kirilgan' : (data.cloud && data.cloud.linked) ? 'ulangan' : 'ixtiyoriy: Telegram orqali kiring', S.login, true],
      [!!(data.agentAccount && data.agentAccount.hasSession), 'Agent Telegram account', data.agentAccount && data.agentAccount.hasSession ? 'ulangan' : 'ixtiyoriy: QR orqali ulash', S.account, true],
      [true, 'Ism va jamoa', [form.founder_name, form.owner_last_name].filter(Boolean).join(' ') || data.settings.founder_name || 'standart', S.names, false],
      [engineOk(), 'AI', engineOk() ? `${({ auto: 'avto', claude: 'faqat Claude', antigravity: 'Antigravity', openbot: 'OpenBot agenti' }[form.AI_ENGINE] || (data.engines.additional || []).find((d) => d.id === form.AI_ENGINE)?.name || 'avto')}${keyCount() ? `, ${keyCount()} ta o'z kalitingiz` : ''}` : 'hali ulanmagan: Claude, OpenBot, Antigravity, boshqa AI CLI yoki o\'z kalitingiz', S.ai, false],
      [has('GEMINI_API_KEY') || has('GROQ_API_KEY'), 'Ovoz va tezkor javob', has('GEMINI_API_KEY') ? 'Gemini kaliti bor' : has('GROQ_API_KEY') ? 'Groq kaliti bor' : 'ixtiyoriy: kalit yo\'q', S.voice, true],
      [true, 'Kompyuter boshqaruvi', (form.computer_control != null ? form.computer_control : !!(data.settings.automation && data.settings.automation.computer_control)) ? 'yoqiq' : 'o\'chiq', S.pc, false],
    ];
    ul.textContent = '';
    for (const [ok, name, val, goTo, optional] of rows) {
      const li = el('li');
      li.append(el('span', `st ${ok ? 'ok' : optional ? 'opt' : 'bad'}`, ok ? '✓' : '!'), el('span', '', name), el('em', '', val));
      if (!ok) { li.style.cursor = 'pointer'; li.addEventListener('click', () => go(goTo)); }
      ul.appendChild(li);
    }
  }

  function go(i) {
    if (i < 0 || i >= STEPS.length) return;
    step = i;
    const r = R[i]();
    $('#wzTitle').textContent = r.title;
    $('#wzLead').textContent = r.lead;
    $('#wzBody').innerHTML = r.body;
    if (r.mount) r.mount();
    root.querySelectorAll('#wzSteps li').forEach((li, k) => { li.classList.toggle('active', k === i); li.classList.toggle('done', k < i); });
    $('#wzBack').disabled = i === 0;
    $('#wzNext').textContent = i === 0 ? 'Boshlash' : i === STEPS.length - 1 ? 'Saqlash va ishga tushirish' : 'Keyingi';
    $('#wzFootNote').textContent = `${i + 1} / ${STEPS.length}`;
    $('#wzBody').scrollTop = 0;
    const first = $('#wzBody').querySelector('input:not([type=checkbox]):not([type=radio])');
    if (first && i > 0) first.focus({ preventScroll: true });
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

  async function open(at = 0) {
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
    clearTimeout(pollTimer);
    root.hidden = false;
    brand();
    go(at);
  }
  function close() { if (root) root.hidden = true; clearTimeout(pollTimer); }

  if (api.onSetupOperation) {
    api.onSetupOperation((operation) => {
      if (!operation || !['done', 'failed'].includes(operation.status)) return;
      const ok = operation.status === 'done';
      toast(ok ? `✓ ${operation.label} tugadi` : `✗ ${operation.label}: ${operation.error || "Noma'lum xato"}`, ok ? 'success' : 'error');
      if (!root || root.hidden) return;
      if (step === S.ai) refreshEngines().catch((e) => msg('wzEngMsg', `✗ ${e.message}`, 'bad'));
      if (step === S.pc) paintTools().catch((e) => msg('wzToolsMsg', `✗ ${e.message}`, 'bad'));
      if (step === S.account) go(step);
    });
  }

  window.openSetupWizard = open;
  document.addEventListener('click', (e) => { if (e.target.closest('[data-open-wizard]')) { e.preventDefault(); open(0); } });
  // birinchi ishga tushirish: bot tokeni yoki Telegram ID yo'q bo'lsa o'zi ochiladi
  window.addEventListener('load', () => {
    api.setupStatus().then((s) => {
      if (s?.error) toast(`Sozlama holati olinmadi: ${s.error}`, 'error');
      else if (s && s.needed) open(0);
    }).catch((e) => toast(`Sozlama holati olinmadi: ${e.message}`, 'error'));
  });
})();

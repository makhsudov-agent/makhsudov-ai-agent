'use strict';
/* global $, $$, CC, apiCall, showToast, escapeHtml, showSection, switchView, refreshSnapshot, restartBot, modeState, fmtDur, usd */
/**
 * Sozlamalar → Boshqaruv paneli va «Ish uslubi va token».
 * Hamma o'zgarish jonli (/api/settings, /api/mode, /api/engine): bot qayta yoqilmaydi, Telegramdagi tugmalar bilan bitta holat.
 * control.js uni SettingsHome.sync(s) bilan har yangi holatda chaqiradi; DOM faqat qiymat o'zgarganda yoziladi.
 */
const SettingsHome = (() => {
  const MODELS = [['', 'Avto (hisob standarti)'], ['haiku', 'Haiku: tez va arzon'], ['sonnet', 'Sonnet: muvozanatli'], ['opus', 'Opus: eng kuchli'], ['gpt-4o-mini', 'GPT-4o mini: OpenAI'], ['gpt-4o', 'GPT-4o: eng kuchli OpenAI']];
  const ENGINES = [['auto', 'Avto (tavsiya)'], ['claude', 'Faqat Claude'], ['openbot', 'OpenBot agenti'], ['antigravity', 'Google Antigravity (tekin)'], ['gateway', 'Shlyuz (OmniRoute)'], ['openrouter', 'OpenRouter'], ['openai', 'OpenAI / ChatGPT'], ['deepseek', 'DeepSeek'], ['groq', 'Groq'], ['gemini', 'Gemini']];
  const SUB_AGENTS = ['peter', 'mark', 'jackson', 'tester', 'abbos-marketing'];
  const WORK_TEXT = {
    auto: 'Vazifa hajmiga qarab jamoa va chuqurlik o\'zi tanlanadi.',
    tejamkor: 'Eng kam token: ko\'p ishni boshqaruvchi yolg\'iz bajaradi.',
    puxta: 'Eng yuqori sifat: dizayn, kod va sinov alohida agentlarda.',
  };
  const ROUTE_TEXT = {
    auto: 'Agent xabarni o\'zi tushunib, kerakli joyga yo\'naltiradi.',
    chat: 'Hamma xabarga tezkor suhbatdosh javob beradi.',
    team: 'Har bir xabar jamoaga vazifa bo\'lib tushadi.',
    account: 'Xabarlar agent hisobidan yuboriladi.',
  };
  const VOICE_TEXT = {
    auto: 'Ovozli xabar yuborsangiz, javob ham ovozda keladi.',
    on: 'Har bir javob ovozda ham keladi.',
    off: 'Javoblar faqat matnda keladi.',
  };
  const FPS_OPTIONS = [['30', '30 FPS'], ['60', '60 FPS'], ['120', '120 FPS (max)']];
  const APPEARANCE_OPTIONS = [['default', 'Standart'], ['macos', 'macOS variant'], ['glass', 'Glassmorphism']];
  let work = {};       // oxirgi ma'lum ish uslubi (tugma bosilishi bilan darhol yangilanadi)
  let lock = 0;        // so'rov ketayotganda eski holat ekranni qaytarib yubormasin
  let barsKey = '';

  const put = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
  const check = (sel, attr, val) => $$(sel).forEach((b) => { const on = String(b.dataset[attr] === val); if (b.getAttribute('aria-checked') !== on) b.setAttribute('aria-checked', on); });
  const short = (n) => { const v = Number(n) || 0; return v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)} mln` : v >= 1e3 ? `${Math.round(v / 1e3)} ming` : String(Math.round(v)); };
  const fill = (sel, opts) => $$(sel).forEach((el) => { if (el.options.length < 2) el.replaceChildren(...opts.map(([v, t]) => new Option(t, v))); });
  const setSelect = (sel, v) => $$(sel).forEach((el) => {
    if (document.activeElement === el || el.value === v) return;
    if (![...el.options].some((o) => o.value === v)) el.add(new Option(v, v));
    el.value = v;
  });

  function paintWork(w) {
    const style = WORK_TEXT[w.style] ? w.style : 'auto';
    check('[data-work-style]', 'workStyle', style);
    $$('[data-work-text]').forEach((e) => put(e, WORK_TEXT[style]));
    $$('[data-work-flag]').forEach((el) => { const v = el.dataset.workFlag === 'clean' ? w.clean !== false : !!w.skills; if (el.checked !== v) el.checked = v; });
    $$('[data-work-flag="skills"]').forEach((el) => { el.disabled = w.clean === false; });
    setSelect('[data-work-model]', w.model || '');
  }

  function paintUsage(s) {
    const days = (s.usage && s.usage.days) || [];
    const tok = (d) => (Number(d.tokensIn) || 0) + (Number(d.tokensOut) || 0);
    const last = days[days.length - 1] || {};
    const jobs = days.reduce((a, d) => a + (Number(d.jobs) || 0), 0); const all = days.reduce((a, d) => a + tok(d), 0);
    put($('#shTokToday'), short(tok(last))); put($('#shTokAll'), short(all));
    put($('#shTokJob'), jobs ? short(all / jobs) : '–');
    put($('#shCostToday'), usd(s.cost && s.cost.today));
    const box = $('#shBars'); const key = days.map((d) => `${tok(d)}:${d.jobs || 0}`).join();
    if (!box || key === barsKey) return;
    barsKey = key;
    const max = Math.max(1, ...days.map(tok));
    if (!all) { box.innerHTML = '<p class="sh-empty">Hali sarf yo\'q. Birinchi vazifadan keyin kunlar shu yerda ko\'rinadi.</p>'; return; }
    box.innerHTML = days.map((d, i) => {
      const [, mo, da] = String(d.date || d.day || '').split('-'); const label = i === days.length - 1 ? 'bugun' : `${Number(da)}.${mo}`;
      return `<span class="sh-bar${i === days.length - 1 ? ' now' : ''}" title="${escapeHtml(`${label}: ${short(tok(d))} token, ${d.jobs || 0} ta ish`)}"><i data-h="${(tok(d) / max).toFixed(3)}"></i><small>${i % 3 === (days.length - 1) % 3 ? escapeHtml(label) : ''}</small></span>`;
    }).join('');
    box.querySelectorAll('[data-h]').forEach((b) => { b.style.transform = `scaleY(${Math.max(Number(b.dataset.h), 0.012)})`; });
  }

  function sync(s) {
    if (!s) return;
    fill('[data-engine]', ENGINES); fill('[data-work-model]', MODELS);
    const m = modeState(s);
    check('[data-perm]', 'perm', m.key);
    put($('#shPermText'), m.key === 'bypass' ? 'Agentlar har qanday buyruqni so\'ramasdan bajaradi, to o\'zingiz o\'chirmaguncha.'
      : m.key === 'full' ? `So'rovsiz ishlaydi${m.left > 0 ? `, yana ${fmtDur(m.left)} dan keyin xavfsizga qaytadi` : ''}.`
        : 'Agentlar faqat ruxsat berilgan buyruqlarni ishlatadi.');
    check('[data-route-seg] [data-route]', 'route', s.route); put($('#shRouteText'), ROUTE_TEXT[s.route] || ROUTE_TEXT.auto);
    const voice = s.voice && s.voice.reply;
    check('[data-voice-reply]', 'voiceReply', voice); put($('#shVoiceText'), s.voice && s.voice.tts === false ? 'Ovoz sozlanmagan: «Batafsil» dan ovoz tanlang.' : VOICE_TEXT[voice] || VOICE_TEXT.auto);
    if (!lock) {
      if (s.engine) setSelect('[data-engine]', s.engine);
      work = (s.settings && s.settings.work) || {}; paintWork(work);
    }
    paintUsage(s);
  }

  async function save(patch, okText) {
    lock += 1;
    const r = await apiCall('/api/settings', 'POST', patch).finally(() => { lock -= 1; });
    if (!r || r.ok === false) showToast(`Saqlanmadi: ${(r && r.error) || 'bot javob bermadi'}`, 'error');
    else if (okText) showToast(okText, 'success');
    refreshSnapshot();
    return r;
  }
  function setWork(patch, okText) { work = { ...work, ...patch }; paintWork(work); return save({ work: patch }, okText); }

  function ring(okN, total, s) {
    const arc = $('#shRingArc'); const box = $('#shRing');
    if (arc) arc.setAttribute('stroke-dasharray', `${total ? Math.round((okN / total) * 100) : 0} 100`);
    if (box) box.dataset.s = s;
  }

  function init() {
    fill('[data-engine]', ENGINES); fill('[data-work-model]', MODELS);
    $$('[data-tile]').forEach((el) => el.style.setProperty('--tile', el.dataset.tile));
    const main = $('#ccMain');
    main?.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      const d = t.dataset;
      if (d.secGo) return showSection(d.secGo);
      if (d.perm) {
        // doimiy to'liq ruxsat: xavfi yozilgan tasdiq oynasi «Ruxsat va avtomatika» da
        if (d.perm === 'bypass' && t.getAttribute('aria-checked') !== 'true') showSection('automation');
        return window.setPermission(d.perm);
      }
      if (d.workStyle) return setWork({ style: d.workStyle }, 'Ish uslubi saqlandi, keyingi vazifadan ishlaydi.');
      if (d.voiceReply) { check('[data-voice-reply]', 'voiceReply', d.voiceReply); return save({ voice_reply: d.voiceReply }, 'Ovozli javob saqlandi.'); }
    });
    main?.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('[data-work-flag]')) setWork({ [t.dataset.workFlag]: t.checked }, 'Saqlandi, keyingi vazifadan ishlaydi.');
      else if (t.matches('[data-work-model]')) setWork({ model: t.value }, t.value ? `Boshqaruvchi modeli: ${t.selectedOptions[0].textContent.split(':')[0]}` : 'Model: hisob standarti.');
    });
    $('#shRestart')?.addEventListener('click', () => restartBot());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  return { sync, ring, MODELS, SUB_AGENTS, short };
})();
window.SettingsHome = SettingsHome;

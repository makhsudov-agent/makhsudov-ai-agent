'use strict';
/**
 * Avtomatik sozlash: «Boshlash» bosilgach hamma narsani navbat bilan o'zi tekshiradi, yetishmaganini o'rnatadi va ulaydi.
 * Foydalanuvchi faqat ikki joyda qatnashadi: Windows ruxsat oynasi («Ha») va brauzerda hisobni tasdiqlash.
 *
 * Bu modul Electron'dan mustaqil: buyruqlar va tekshiruvlar `deps` orqali beriladi, shuning uchun to'liq sinaladi.
 *  - createAutopilot(): bosqichlar navbati (bog'liqlik + yo'lak: bir yo'lakda bir vaqtda bitta ish);
 *  - createSteps(deps): bosqichlarning o'zi.
 */
const path = require('path');

const FINAL = new Set(['done', 'skip', 'fail', 'blocked']);
const OKISH = new Set(['done', 'skip']);

/** O'rnatuvchining raqamli xatosi → oddiy so'zlar. */
function explain(error = '') {
  const s = String(error || '');
  // Winget kodi Windows'da ishorali yoki ishorasiz keladi (masalan 0x8A15010C): ikkalasi bitta raqamga keltiriladi.
  const nums = new Set((s.match(/\d+/g) || []).flatMap((n) => [Number(n) >>> 0, (-Number(n)) >>> 0]));
  const has = (...codes) => codes.some((c) => nums.has(c >>> 0));
  if (has(1602, 1223, 2147943623, 0x8A15010C) || /canceled by the user|cancelled by user/i.test(s)) return 'Windows ruxsat oynasida «Ha» bosilmadi. Qayta urinib, chiqqan oynada «Ha» ni bosing.';
  if (has(1618, 0x8A150102)) return 'Kompyuterda boshqa dastur o\'rnatilmoqda. U tugagach qayta urinib ko\'ring.';
  if (has(112, 0x8A150105) || /not enough (space|disk)|no space left|ENOSPC/i.test(s)) return 'Diskda joy yetmadi. Joy bo\'shatib, qayta urinib ko\'ring.';
  if (has(3010, 1641, 0x8A150109, 0x8A15010A)) return 'O\'rnatish tugashi uchun kompyuterni bir marta qayta yoqish kerak.';
  if (has(0x8A15010F, 1625)) return 'Bu kompyuterda dastur o\'rnatish administrator tomonidan cheklangan.';
  if (has(0x8A150107) || /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|could not be resolved|0x80072ee7|InternetOpenUrl|2147012889/i.test(s)) return 'Internetga ulanib bo\'lmadi. Internetni tekshirib, qayta urinib ko\'ring.';
  if (/allaqachon ishlamoqda/.test(s)) return 'Bu ish boshqa oynada ketmoqda. U tugashini kuting.';
  const code = s.match(/^jarayon kodi (-?\d+)/);
  if (code) return `O'rnatish tugamadi (kod ${code[1]}). Qayta urinib ko'ring. Takrorlansa, kompyuterni qayta yoqing.`;
  return s.slice(0, 220) || 'Noma\'lum xato';
}

function createAutopilot({ steps, emit = () => {}, onFinish = null, now = () => Date.now() }) {
  const defs = new Map(steps.map((s) => [s.id, s]));
  let state = fresh();
  let running = false;
  let stopping = false;
  let options = {};
  let wake = null;
  const skipped = new Set(); // foydalanuvchi «Keyinroq» bosgan bosqichlar
  const active = new Map(); // id -> {lane, abort}

  function fresh() {
    return new Map(steps.map((s) => [s.id, { id: s.id, status: 'wait', detail: '', at: 0 }]));
  }
  function snapshot() {
    const list = steps.filter((s) => !s.hidden || !s.hidden(options)).map((s) => {
      const st = state.get(s.id);
      return { id: s.id, icon: s.icon, title: s.title, about: s.about, optional: !!s.optional, status: st.status, detail: st.detail || '', action: st.action || '' };
    });
    const fin = list.filter((s) => FINAL.has(s.status)).length;
    return {
      running, steps: list, total: list.length, finished: fin,
      percent: list.length ? Math.round((fin / list.length) * 100) : 0,
      ok: list.every((s) => OKISH.has(s.status)),
      failed: list.filter((s) => s.status === 'fail' && !s.optional).length,
      ask: list.find((s) => s.status === 'ask') || null,
    };
  }
  function set(id, patch) {
    const cur = state.get(id);
    if (!cur) return;
    state.set(id, { ...cur, ...patch, at: now() });
    emit(snapshot());
  }
  const visible = (s) => !s.hidden || !s.hidden(options);

  /** Bog'liq bosqich ko'rinmasa yoki yo'q bo'lsa, u to'siq emas. */
  function deps(s) { return (s.after || []).filter((d) => defs.has(d.replace(/\?$/, '')) && visible(defs.get(d.replace(/\?$/, '')))); }

  function ready(s) {
    let blockedBy = '';
    for (const d of deps(s)) {
      const soft = d.endsWith('?'); const id = d.replace(/\?$/, '');
      const st = state.get(id).status;
      if (!FINAL.has(st)) return { go: false };
      if (!soft && !OKISH.has(st)) blockedBy = defs.get(id).title;
    }
    return blockedBy ? { go: false, blockedBy } : { go: true };
  }

  async function runStep(s) {
    const abort = new AbortController();
    active.set(s.id, { lane: s.lane || s.id, abort });
    const ctx = {
      options, signal: abort.signal,
      say: (detail) => { if (!abort.signal.aborted) set(s.id, { status: 'run', detail, action: '' }); },
      ask: (detail, action = '') => { if (!abort.signal.aborted) set(s.id, { status: 'ask', detail, action }); },
    };
    try {
      set(s.id, { status: 'run', detail: 'Tekshirilmoqda', action: '' });
      const have = s.check ? await s.check(ctx) : null;
      if (have && have.ok) { set(s.id, { status: 'done', detail: have.detail || 'Tayyor', action: '' }); return; }
      if (abort.signal.aborted) throw new Error('To\'xtatildi');
      const r = await s.run(ctx);
      if (abort.signal.aborted && !(r && r.ok)) throw new Error('To\'xtatildi');
      if (r && r.ok) set(s.id, { status: r.skipped ? 'skip' : 'done', detail: r.detail || 'Tayyor', action: '' });
      else set(s.id, { status: 'fail', detail: explain(r && r.error), action: '' });
    } catch (e) {
      if (skipped.has(s.id)) set(s.id, { status: 'skip', detail: 'Keyinga qoldirildi', action: '' });
      else set(s.id, { status: 'fail', detail: explain(e && e.message), action: '' });
    } finally {
      skipped.delete(s.id);
      active.delete(s.id);
      if (wake) wake();
    }
  }

  async function loop() {
    while (!stopping) {
      let moved = false;
      const lanes = new Set([...active.values()].map((a) => a.lane));
      for (const s of steps) {
        if (!visible(s) || state.get(s.id).status !== 'wait' || active.has(s.id)) continue;
        const r = ready(s);
        if (r.blockedBy) { set(s.id, { status: 'blocked', detail: `Avval «${r.blockedBy}» tayyor bo'lishi kerak`, action: '' }); moved = true; continue; }
        const lane = s.lane || s.id;
        if (!r.go || lanes.has(lane)) continue;
        lanes.add(lane);
        runStep(s); // kutilmaydi: boshqa yo'lakdagi bosqichlar parallel ketadi
        moved = true;
      }
      if (moved) continue;
      if (!active.size) break;
      await new Promise((resolve) => { wake = resolve; });
      wake = null;
    }
    while (active.size) { await new Promise((resolve) => { wake = resolve; }); wake = null; }
    running = false;
    const snap = snapshot();
    if (!stopping && onFinish) { try { await onFinish(snap); } catch { /* yakuniy qadam xatosi holatni buzmasin */ } }
    stopping = false;
    emit(snapshot());
  }

  return {
    snapshot,
    isRunning: () => running,
    /** Yangidan boshlash: tayyor bosqichlar qayta tekshiriladi va bir zumda «tayyor» bo'ladi. */
    start(opts = {}) {
      if (running) return { ok: false, error: 'Avtomatik sozlash allaqachon ketmoqda' };
      options = { ...opts }; state = fresh(); running = true; stopping = false;
      emit(snapshot());
      loop();
      return { ok: true };
    },
    /** Bitta bosqichni (va u to'sib turganlarini) qayta ishga tushirish. */
    retry(id) {
      if (!defs.has(id)) return { ok: false, error: 'Bosqich topilmadi' };
      if (active.has(id)) return { ok: false, error: 'Bu bosqich hozir ketmoqda' };
      if (stopping) return { ok: false, error: 'To\'xtatilmoqda, bir zumdan keyin urinib ko\'ring' };
      state.set(id, { ...state.get(id), status: 'wait', detail: '', action: '' });
      for (const s of steps) if (state.get(s.id).status === 'blocked') state.set(s.id, { ...state.get(s.id), status: 'wait', detail: '', action: '' });
      if (running) { emit(snapshot()); if (wake) wake(); } else { running = true; emit(snapshot()); loop(); }
      return { ok: true };
    },
    /** Kutilayotgan bosqichni o'tkazib yuborish (masalan, brauzerda kirish keyinga qoldirilsa). */
    skip(id) {
      const a = active.get(id);
      if (a) { skipped.add(id); a.abort.abort(); }
      else if (state.has(id) && !FINAL.has(state.get(id).status)) { set(id, { status: 'skip', detail: 'Keyinga qoldirildi', action: '' }); if (wake) wake(); }
      return { ok: true };
    },
    stop() {
      if (!running) return { ok: true };
      stopping = true;
      for (const a of active.values()) a.abort.abort();
      if (wake) wake();
      return { ok: true };
    },
  };
}

/**
 * Bosqichlar. deps:
 *  tools: {check(id) → {ok}, install(id, signal) → {ok,error}}; agy/claude: {bin(), ready(), install(signal), login({signal,onUrl})};
 *  obsidian: {installed(), install(signal)}; python: {ready(), install(signal)}; mcp: {linked(), link()};
 *  vault: {current(), pick()}
 */
function createSteps(deps) {
  const toolStep = (id, icon, title, about, extra = {}) => ({
    id, icon, title, about, lane: 'winget', ...extra,
    check: async () => { const r = await deps.tools.check(id); return r && r.ok ? { ok: true, detail: 'Kompyuterda bor' } : null; },
    run: async (ctx) => {
      ctx.say('O\'rnatilmoqda. Windows ruxsat so\'rasa, «Ha» ni bosing');
      const r = await deps.tools.install(id, ctx.signal);
      return r.ok ? { ok: true, detail: 'O\'rnatildi' } : r;
    },
  });
  const loginStep = (id, kind, icon, title, about, prompt, extra = {}) => ({
    id, icon, title, about, lane: 'browser', ...extra,
    check: async () => ((await deps[kind].ready()) ? { ok: true, detail: 'Hisobga kirilgan' } : null),
    run: async (ctx) => {
      ctx.ask(prompt, 'browser');
      const r = await deps[kind].login({ signal: ctx.signal });
      return r.ok ? { ok: true, detail: 'Hisobga kirildi' } : r;
    },
  });
  const engineStep = (kind, icon, title, about, extra = {}) => ({
    id: kind, icon, title, about, ...extra,
    check: async () => ((await deps[kind].bin()) ? { ok: true, detail: 'Kompyuterda bor' } : null),
    run: async (ctx) => {
      ctx.say('Rasmiy saytdan yuklab olinmoqda');
      const r = await deps[kind].install(ctx.signal);
      return r.ok ? { ok: true, detail: 'O\'rnatildi' } : r;
    },
  });
  const noClaude = (o) => !o.claude;
  const noObsidian = (o) => o.obsidian === false;
  return [
    engineStep('agy', '🚀', 'Google Antigravity', 'Agentlar miyasi. Google hisobi bilan tekin ishlaydi'),
    loginStep('agyLogin', 'agy', '🔐', 'Google hisobiga kirish', 'Brauzerda bitta tasdiq', 'Brauzer ochildi: Google hisobingizni tanlang va ruxsat berish tugmasini bosing', { after: ['agy'] }),
    toolStep('git', '🌿', 'Git', 'Loyihalar tarixini saqlaydi'),
    toolStep('node', '🟢', 'Node.js', 'Sayt va botlarni ishga tushiradi'),
    toolStep('python', '🐍', 'Python', 'Ovoz, qo\'ng\'iroq va kompyuter boshqaruvi'),
    toolStep('ffmpeg', '🎬', 'FFmpeg', 'Video va ovoz fayllari'),
    engineStep('claude', '✴️', 'Claude Code', 'Claude obunangiz bilan ishlaydi', { lane: 'winget', hidden: noClaude, optional: true }),
    loginStep('claudeLogin', 'claude', '🔑', 'Claude hisobiga kirish', 'Brauzerda bitta tasdiq', 'Brauzer ochildi: Claude hisobingizga kiring va ruxsat berish tugmasini bosing', { after: ['claude', 'agyLogin?'], hidden: noClaude, optional: true }),
    {
      id: 'pyenv', icon: '🎙️', title: 'Ovoz va kompyuter boshqaruvi', about: 'Gapirish va ekranda ishlash uchun kutubxonalar', after: ['python'], optional: true,
      check: async () => ((await deps.python.ready()) ? { ok: true, detail: 'Tayyor' } : null),
      run: async (ctx) => { ctx.say('Kutubxonalar yuklanmoqda (1-5 daqiqa)'); const r = await deps.python.install(ctx.signal); return r.ok ? { ok: true, detail: 'O\'rnatildi' } : r; },
    },
    {
      id: 'mcp', icon: '🤝', title: 'Antigravity bilan hamkorlik', about: 'Antigravity agentingizga vazifa bera oladi va xotirasini ko\'radi', after: ['agy'], optional: true,
      check: async () => ((await deps.mcp.linked()) ? { ok: true, detail: 'Ulangan' } : null),
      run: async (ctx) => { ctx.say('Ulanmoqda'); const r = await deps.mcp.link(); return r.ok ? { ok: true, detail: 'Ulandi' } : r; },
    },
    {
      id: 'obsidian', icon: '💎', title: 'Obsidian', about: 'Ikkinchi miyani ochib ko\'rish uchun', lane: 'winget', hidden: noObsidian, optional: true,
      check: async () => ((await deps.obsidian.installed()) ? { ok: true, detail: 'Kompyuterda bor' } : null),
      run: async (ctx) => { ctx.say('O\'rnatilmoqda'); const r = await deps.obsidian.install(ctx.signal); return r.ok ? { ok: true, detail: 'O\'rnatildi' } : r; },
    },
    {
      id: 'vault', icon: '🧠', title: 'Ikkinchi miya papkasi', about: 'Agent xotirasi shu yerda yoziladi', after: ['obsidian?'],
      check: async () => { const v = await deps.vault.current(); return v ? { ok: true, detail: `Ulangan: ${path.win32.basename(v)}` } : null; },
      run: async () => { const r = await deps.vault.pick(); return r.ok ? { ok: true, detail: `${r.created ? 'Yaratildi' : 'Topildi va ulandi'}: ${path.win32.basename(r.path)}` } : r; },
    },
  ];
}

module.exports = { createAutopilot, createSteps, explain, FINAL };

/* Telegram account automation center: managed auto-reply, rules and blocklist. */
window.AccountAutomation = (() => {
  const K = window.AccountKit;
  const esc = K.esc;
  const ico = K.ico;
  const MODE = { off: 'O‘chirilgan', confirm: 'Tasdiq bilan', auto: 'Avtomatik' };
  let box = null;
  let settings = null;
  let editing = '';

  const api = () => window.desktopAPI;
  const toast = (text, type = 'info') => showToast(text, type);
  const rules = () => Array.isArray(settings?.auto_reply_rules) ? settings.auto_reply_rules : [];
  const blocked = () => Array.isArray(settings?.auto_reply_blocked) ? settings.auto_reply_blocked : [];
  const mode = () => ['off', 'confirm', 'auto'].includes(settings?.auto_reply) ? settings.auto_reply : 'confirm';

  function ruleForm(rule = {}) {
    const current = rule || {};
    return `<div class="ak-form" data-rule-form>
      <label class="ak-field"><span>Telegram ID (ixtiyoriy; bo‘sh qoldirsangiz kalit so‘z umumiy)</span><input data-rule-peer value="${esc(current.peer || '')}" placeholder="Masalan: 123456789" autocomplete="off"></label>
      <label class="ak-field"><span>Kalit so‘zlar (vergul bilan; bo‘sh = shu ID’dagi barcha xabar)</span><input data-rule-keywords value="${esc((current.keywords || []).join(', '))}" placeholder="salom, narx, yordam" autocomplete="off"></label>
      <label class="ak-field"><span>Tayyor javob (bo‘sh qoldirsangiz AI javob tayyorlaydi)</span><textarea data-rule-text rows="2" maxlength="1000" placeholder="Xabar matni...">${esc(current.text || '')}</textarea></label>
      <div class="ak-field"><span>Rejim</span><select data-rule-mode>${['confirm', 'auto', 'off'].map((value) => `<option value="${value}"${(current.mode || 'confirm') === value ? ' selected' : ''}>${MODE[value]}</option>`).join('')}</select></div>
      <label class="ak-row"><input type="checkbox" data-rule-enabled${current.enabled === false ? '' : ' checked'}> Rule faol</label>
      <div class="ak-row"><button type="button" class="tg-btn primary" data-rule-save>${editing ? 'Rule’ni saqlash' : 'Rule qo‘shish'}</button><button type="button" class="tg-btn" data-rule-cancel>Bekor</button></div>
    </div>`;
  }

  function ruleList() {
    const rows = rules();
    if (!rows.length) return K.empty('bolt', 'Hali rule yo‘q. Pastdagi formadan birinchi rule’ni yarating.');
    return `<div class="ak-list">${rows.map((rule) => `<div class="ap-msg">
      <header><b>${rule.peer ? `Telegram ID: ${esc(rule.peer)}` : 'Umumiy kalit so‘z rule’i'}</b><small>${MODE[rule.mode] || MODE.confirm}</small></header>
      <p>${rule.keywords.length ? `Kalit so‘zlar: ${esc(rule.keywords.join(', '))}` : 'Bu ID’dagi barcha xabarlar'}${rule.text ? ` · Tayyor: «${esc(rule.text.slice(0, 180))}»` : ' · AI javobi'}</p>
      <footer><button type="button" class="tg-btn" data-rule-toggle="${esc(rule.id)}">${rule.enabled === false ? 'Yoqish' : 'O‘chirish'}</button><button type="button" class="tg-btn" data-rule-edit="${esc(rule.id)}">Tahrirlash</button><button type="button" class="tg-btn danger" data-rule-delete="${esc(rule.id)}">O‘chirish</button></footer>
    </div>`).join('')}</div>`;
  }

  function paint() {
    if (!box?.open || !settings) return;
    const current = rules().find((rule) => rule.id === editing) || {};
    box.body.innerHTML = `<div class="ak-form">
      <section class="ap-card"><h4>Avtomatik javobning asosiy rejimi</h4><p class="ak-note">O‘chirilgan: hammasi to‘xtatiladi. Tasdiq bilan: har bir javob ✅ tasdig‘idan keyin. Avtomatik: faqat umumiy auto + rule auto rejimida yuboriladi.</p>
        <div class="ak-seg">${['off', 'confirm', 'auto'].map((value) => `<button type="button" data-auto-mode="${value}" class="${mode() === value ? 'on' : ''}">${MODE[value]}</button>`).join('')}</div>
      </section>
      <section class="ap-card"><h4>Tezlik chegarasi</h4><div class="ak-form">
        <label class="ak-field"><span>Bir daqiqada eng ko‘pi bilan</span><input type="number" min="1" max="20" data-max-replies value="${esc(settings.max_replies_minute || 5)}"></label>
        <label class="ak-field"><span>Bir kontaktga kutish vaqti (millisekund)</span><input type="number" min="0" max="300000" step="1000" data-cooldown value="${esc(settings.reply_cooldown_ms ?? 30000)}"></label>
        <div><button type="button" class="tg-btn primary" data-save-limits>Chegaralarni saqlash</button></div>
      </div></section>
      <section class="ap-card"><h4>Qora ro‘yxat</h4><p class="ak-note">Bu ID’larga avtomatizatsiya ishlamaydi. Telegram blokirovkasi emas, faqat agent javobi to‘xtatiladi.</p>
        <div class="ak-row"><input data-block-input inputmode="numeric" placeholder="Telegram ID" autocomplete="off"><button type="button" class="tg-btn" data-block-add>Qo‘shish</button></div>
        ${blocked().length ? `<div class="ak-list">${blocked().map((id) => `<div class="ap-item"><span>${esc(id)}</span><button type="button" class="tg-icon-btn" data-block-remove="${esc(id)}" title="O‘chirish">${ico('x')}</button></div>`).join('')}</div>` : '<p class="ak-note">Qora ro‘yxat bo‘sh.</p>'}
      </section>
      <section class="ap-card"><h4>Rule’lar (${rules().length})</h4><p class="ak-note">Rule umumiy auto rejimida ham confirm/off bo‘lishi mumkin. Tayyor matn bo‘lmasa AI javob tayyorlaydi; hech qanday javob tasdig‘isiz auto rejimga o‘tmaydi.</p>
        ${ruleForm(current)}
        <h5>Saqlangan rule’lar</h5>${ruleList()}
      </section>
    </div>`;
  }

  async function load() {
    if (!api()?.readGhost) return toast('Desktop ghost API mavjud emas.', 'error');
    const r = await api().readGhost();
    if (!r?.ok) return toast(r?.error || 'Avtomatizatsiya sozlamalari yuklanmadi', 'error');
    settings = r.settings || {};
    paint();
  }

  async function save(patch, message = 'Saqlandi') {
    if (!api()?.saveGhost) return toast('Desktop ghost API mavjud emas.', 'error');
    const r = await api().saveGhost(patch);
    if (!r?.ok) { toast(r?.error || 'Saqlanmadi', 'error'); return r; }
    settings = r.settings || settings;
    paint();
    toast(message, 'success');
    return r;
  }

  async function open(forcePrimary = false) {
    const accountId = window.AccountChat?.accountId?.();
    if (!forcePrimary && accountId && accountId !== 'primary') {
      window.AccountManager?.openSettings?.(accountId);
      return null;
    }
    if (box?.open) return box;
    if (!api()?.readGhost || !api()?.saveGhost) return toast('Avtomatizatsiya markazi desktop API talab qiladi.', 'error');
    editing = '';
    box = K.sheet({ title: 'Avtomatik javob markazi', sub: 'Telegram hisobi avtomatizatsiyasi', icon: 'bolt', cls: 'ak-wide', body: K.loading('Sozlamalari yuklanmoqda...') });
    box.on('click', '[data-auto-mode]', async (button) => {
      const next = button.dataset.autoMode;
      if (next === 'auto') {
        const ok = await K.confirm({ title: 'Umumiy auto rejimini yoqing?', text: 'Faqat auto rejimidagi rule kontaktlariga va tezlik/qora ro‘yxat rule’lariga rioya qilib yuboriladi. Xavfli yoki noma’lum kontaktlarga cheksiz xabar ketmaydi.', ok: 'Auto rejimni yoqing', danger: true });
        if (!ok) return;
      }
      await save({ auto_reply: next }, `Avto javob: ${MODE[next]}`);
    });
    box.on('click', '[data-save-limits]', () => save({
      max_replies_minute: Number(box.$('[data-max-replies]')?.value),
      reply_cooldown_ms: Number(box.$('[data-cooldown]')?.value),
    }, 'Tezlik chegarasi saqlandi'));
    box.on('click', '[data-rule-save]', async () => {
      const peer = String(box.$('[data-rule-peer]')?.value || '').trim();
      const keywords = String(box.$('[data-rule-keywords]')?.value || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (peer && !/^\d{5,15}$/.test(peer)) return toast('Telegram ID 5–15 raqam bo‘lsin.', 'warn');
      if (!peer && !keywords.length) return toast('ID yoki kamida bitta kalit so‘z kiriting.', 'warn');
      const wasEditing = !!editing;
      const next = {
        id: editing || `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        peer, keywords,
        text: String(box.$('[data-rule-text]')?.value || '').trim().slice(0, 1000),
        mode: box.$('[data-rule-mode]')?.value || 'confirm',
        enabled: !!box.$('[data-rule-enabled]')?.checked,
      };
      const rows = rules().filter((rule) => rule.id !== editing);
      rows.unshift(next);
      editing = '';
      await save({ auto_reply_rules: rows }, wasEditing ? 'Rule yangilandi' : 'Rule qo‘shildi');
    });
    box.on('click', '[data-rule-cancel]', () => { editing = ''; paint(); });
    box.on('click', '[data-rule-edit]', (button) => { editing = button.dataset.ruleEdit; paint(); box.$('[data-rule-peer]')?.focus?.(); });
    box.on('click', '[data-rule-toggle]', async (button) => {
      const rows = rules().map((rule) => rule.id === button.dataset.ruleToggle ? { ...rule, enabled: rule.enabled === false } : rule);
      await save({ auto_reply_rules: rows }, 'Rule holati o‘zgardi');
    });
    box.on('click', '[data-rule-delete]', async (button) => {
      const ok = await K.confirm({ title: 'Rule o‘chirilsinmi?', text: 'Bu rule bo‘yicha avtomatik javob to‘xtatiladi.', ok: 'O‘chirish', danger: true });
      if (!ok) return;
      await save({ auto_reply_rules: rules().filter((rule) => rule.id !== button.dataset.ruleDelete) }, 'Rule o‘chirildi');
    });
    box.on('click', '[data-block-add]', async () => {
      const input = box.$('[data-block-input]');
      const id = String(input?.value || '').trim();
      if (!/^\d{5,15}$/.test(id)) return toast('To‘g‘ri Telegram ID kiriting.', 'warn');
      if (blocked().includes(id)) return toast('Bu ID qora ro‘yxatda allaqachon bor.', 'info');
      input.value = '';
      await save({ auto_reply_blocked: [...blocked(), id] }, 'Qora ro‘yxat yangilandi');
    });
    box.on('click', '[data-block-remove]', async (button) => {
      await save({ auto_reply_blocked: blocked().filter((id) => id !== button.dataset.blockRemove) }, 'Qora ro‘yxat yangilandi');
    });
    load().catch((error) => toast(error.message || 'Yuklanmadi', 'error'));
    return box;
  }

  function init() {
    const openCenter = () => { open().catch((error) => toast(error.message || 'Oynani ochib bo‘lmadi', 'error')); };
    document.getElementById('btnAccountAutomation')?.addEventListener('click', openCenter);
    document.getElementById('ccAcctAutomation')?.addEventListener('click', openCenter);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  return { open };
})();

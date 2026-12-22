/* Multi-account switcher va trusted lokal account manager. */
(() => {
  const STORAGE_KEY = "telegram.accountId";
  let selected = readSelected();
  let rows = [];

  function readSelected() {
    try { return String(window.localStorage?.getItem(STORAGE_KEY) || "primary"); }
    catch { return "primary"; }
  }
  function saveSelected(id) {
    selected = String(id || "primary");
    try { window.localStorage?.setItem(STORAGE_KEY, selected); } catch { /* xotira bo'lmasa ham ishlayveradi */ }
  }
  const esc = (value) => window.AccountKit?.esc?.(value) || escapeHtml(String(value ?? ""));
  const toast = (text, kind = "info") => { if (typeof showToast === "function") showToast(text, kind); };
  const selectedId = () => selected;
  const accounts = () => rows.slice();

  function renderSwitcher() {
    const select = document.getElementById("accountSwitcher");
    if (!select) return;
    const list = rows.length ? rows : [{ id: "primary", name: "Agent hisobi", primary: true }];
    if (!list.some((row) => row.id === selected)) selected = "primary";
    select.innerHTML = list.map((row) => `<option value="${esc(row.id)}">${esc(row.name || row.id)}${row.primary ? " · asosiy" : ""}${row.hasSession === false ? " · QR kerak" : ""}</option>`).join("");
    select.value = selected;
    select.title = "Telegram account'ni tanlang";
  }

  async function list() {
    const result = await apiCall("/api/accounts", "POST", { action: "list", source: "desktop" });
    if (!result?.ok) {
      toast(result?.error || "Hisoblar ro'yxatini loaded bo'lmadi", "warn");
      return result;
    }
    rows = Array.isArray(result.accounts) ? result.accounts : [];
    if (!rows.some((row) => row.id === selected)) saveSelected("primary");
    renderSwitcher();
    return result;
  }

  function setSelected(id, { refresh = true } = {}) {
    const next = String(id || "primary");
    if (rows.length && !rows.some((row) => row.id === next)) return;
    const changed = selected !== next;
    saveSelected(next);
    renderSwitcher();
    if (changed && refresh) {
      Promise.resolve(window.AccountChat?.switchAccount?.(next)).catch((e) => toast(e.message || "Hisob almashtirilmadi", "error"));
    }
  }

  function rowHtml(row) {
    const state = row.enabled === false ? "O’chirilgan" : row.hasSession ? "Ulangan" : "QR ulash kerak";
    return `<div class="tg-account-row${row.id === selected ? " active" : ""}" data-account-row="${esc(row.id)}">
      <button type="button" class="tg-account-row-main" data-account-select="${esc(row.id)}">
        <span class="tg-account-row-avatar">${esc(Array.from(String(row.name || "T"))[0] || "T")}</span>
        <span><b>${esc(row.name || row.id)}</b><small>${esc(state)}${row.primary ? " · asosiy hisob" : ""}</small></span>
      </button>
      <span class="tg-account-row-actions">
        ${!row.primary && !row.hasSession ? `<button type="button" class="tg-btn small" data-account-link="${esc(row.id)}">QR ulash</button>` : ""}
        <button type="button" class="tg-icon-btn" data-account-settings="${esc(row.id)}" title="Hisob sozlamalari" aria-label="Hisob sozlamalari">${window.AccountKit?.ico?.("settings") || "⚙"}</button>
        ${!row.primary ? `<button type="button" class="tg-icon-btn danger" data-account-remove="${esc(row.id)}" title="Hisobni ro'yxatdan o'chirish" aria-label="O‘chirish">×</button>` : ""}
      </span>
    </div>`;
  }

  function managerBody() {
    return `<p class="tg-account-manager-note">Har bir hisob o'z session, suhbatlar va sozlamalari bilan izolangan. Xabar yuborish har doim tasdiq talab qiladi.</p>
      <div class="tg-account-manager-list">${rows.length ? rows.map(rowHtml).join("") : '<div class="tg-account-manager-empty">Hisob topilmadi</div>'}</div>
      <div class="tg-account-add">
        <label>Yangi Telegram hisobi<input id="accountManagerName" maxlength="80" placeholder="Masalan: Ish akkaunti" autocomplete="off"></label>
        <button type="button" class="tg-btn primary" data-account-create>＋ Yaratish va QR ulash</button>
      </div>`;
  }

  async function linkAccount(id) {
    const api = window.desktopAPI;
    if (!api?.accountLinkAdditional) return toast("Additional account linking API mavjud emas", "error");
    const result = await api.accountLinkAdditional(id);
    if (!result?.ok) toast(result?.error || "QR ulanish boshlanmadi", "error");
    else toast("QR kod ochildi. Telefoningiz bilan skanerlang.", "info");
    return result;
  }

  function ruleHtml(rule = {}) {
    const mode = ["off", "confirm", "auto"].includes(rule.mode) ? rule.mode : "confirm";
    return `<div class="tg-rule-row" data-rule-row>
      <input data-rule-peer maxlength="15" placeholder="Telegram ID (ixtiyoriy)" value="${esc(rule.peer || "")}">
      <input data-rule-keywords maxlength="500" placeholder="Kalit so'zlar, vergul bilan" value="${esc((rule.keywords || []).join(", "))}">
      <input data-rule-text maxlength="1000" placeholder="Javob matni (bo'sh bo'lsa AI)" value="${esc(rule.text || "")}">
      <select data-rule-mode aria-label="Qoida rejimi">
        <option value="off" ${mode === "off" ? "selected" : ""}>O’chirish</option>
        <option value="confirm" ${mode === "confirm" ? "selected" : ""}>Tasdiq</option>
        <option value="auto" ${mode === "auto" ? "selected" : ""}>Avto</option>
      </select>
      <label class="tg-check"><input type="checkbox" data-rule-enabled ${rule.enabled === false ? "" : "checked"}> Faol</label>
      <button type="button" class="tg-icon-btn danger" data-rule-remove title="Qoidaning o‘chirish" aria-label="Qoidaning o‘chirish">×</button>
    </div>`;
  }

  async function openSettings(id) {
    let row = rows.find((item) => item.id === id);
    if (!row) { await list(); row = rows.find((item) => item.id === id); }
    if (row?.primary) { window.AccountAutomation?.open?.(true); return; }
    if (!row || !window.AccountKit?.sheet) return;
    const settings = row.settings || {};
    const rules = Array.isArray(settings.auto_reply_rules) ? settings.auto_reply_rules : [];
    const autoReply = ["off", "confirm", "auto"].includes(settings.auto_reply) ? settings.auto_reply : "confirm";
    const box = window.AccountKit.sheet({
      title: `${row.name} · sozlamalari`, sub: "Faqat shu Telegram account’ga ta’sir qiladi", icon: "settings", cls: "tg-account-settings-sheet",
      body: `<div class="tg-account-settings">
        <label>Hisob nomi<input data-setting-name maxlength="80" value="${esc(row.name)}"></label>
        <div class="tg-settings-grid">
          <label class="tg-check"><input type="checkbox" data-setting-enabled ${row.enabled === false ? "" : "checked"}> Hisob faol</label>
          <label class="tg-check"><input type="checkbox" data-setting-ghost ${row.ghostEnabled ? "checked" : ""}> Ghost kuzatuvi</label>
          <label class="tg-check"><input type="checkbox" data-setting-groups ${settings.groups ? "checked" : ""}> Guruh xabari</label>
          <label class="tg-check"><input type="checkbox" data-setting-ai ${settings.ai_context ? "checked" : ""}> AI konteksti</label>
          <label class="tg-check"><input type="checkbox" data-setting-voice ${settings.voice_reply ? "checked" : ""}> Ovozli javob</label>
        </div>
        <label>Avto-yuborish rejimi
          <select data-setting-auto-reply>
            <option value="off" ${autoReply === "off" ? "selected" : ""}>Faqat hisobot</option>
            <option value="confirm" ${autoReply === "confirm" ? "selected" : ""}>Har bir javob tasdiq bilan</option>
            <option value="auto" ${autoReply === "auto" ? "selected" : ""}>Faqat auto qoida bo'lsa avto</option>
          </select>
        </label>
        <p class="tg-account-manager-note">Additional account’da global auto rejim ishlamaydi: avto javob faqat explicit <b>auto</b> qoidasida, blocklist va rate-limit bilan yuboriladi.</p>
        <div class="tg-settings-grid">
          <label>Mineutda<input type="number" min="1" max="20" data-setting-rate value="${esc(settings.max_replies_minute || 5)}"></label>
          <label>Cooldown (ms)<input type="number" min="0" max="300000" data-setting-cooldown value="${esc(settings.reply_cooldown_ms ?? 30000)}"></label>
        </div>
        <label>Blocklist (Telegram ID, vergul bilan)<input data-setting-blocked maxlength="2000" value="${esc((settings.auto_reply_blocked || []).join(", "))}" placeholder="22222, 33333"></label>
        <div class="tg-rules-head"><b>Avto-javob qoidalari</b><button type="button" class="tg-btn small" data-setting-add-rule>＋ Qoida qo'shish</button></div>
        <div class="tg-rules-list" data-setting-rules>${rules.map(ruleHtml).join("")}</div>
      </div>`,
      foot: `<button type="button" class="tg-btn" data-sheet-close>Bekor</button><button type="button" class="tg-btn primary" data-setting-save>Saqlash</button>`,
    });
    box.on("click", "[data-setting-add-rule]", () => {
      box.body.querySelector("[data-setting-rules]")?.insertAdjacentHTML("beforeend", ruleHtml());
    });
    box.on("click", "[data-rule-remove]", (node) => node.closest("[data-rule-row]")?.remove());
    box.on("click", "[data-setting-save]", async () => {
      const name = box.body.querySelector("[data-setting-name]")?.value || "";
      const enabled = box.body.querySelector("[data-setting-enabled]")?.checked === true;
      const ghostEnabled = box.body.querySelector("[data-setting-ghost]")?.checked === true;
      const ruleRows = [...box.body.querySelectorAll("[data-rule-row]")].map((rule) => ({
        peer: String(rule.querySelector("[data-rule-peer]")?.value || "").trim(),
        keywords: String(rule.querySelector("[data-rule-keywords]")?.value || "").split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean),
        text: String(rule.querySelector("[data-rule-text]")?.value || ""),
        mode: rule.querySelector("[data-rule-mode]")?.value || "confirm",
        enabled: rule.querySelector("[data-rule-enabled]")?.checked !== false,
      })).filter((rule) => rule.peer || rule.keywords.length);
      const settingsPatch = {
        auto_reply: box.body.querySelector("[data-setting-auto-reply]")?.value || "confirm",
        groups: box.body.querySelector("[data-setting-groups]")?.checked === true,
        ai_context: box.body.querySelector("[data-setting-ai]")?.checked === true,
        voice_reply: box.body.querySelector("[data-setting-voice]")?.checked === true,
        max_replies_minute: Number(box.body.querySelector("[data-setting-rate]")?.value || 5),
        reply_cooldown_ms: Number(box.body.querySelector("[data-setting-cooldown]")?.value || 0),
        auto_reply_blocked: String(box.body.querySelector("[data-setting-blocked]")?.value || "").split(/[\s,;]+/).filter(Boolean),
        auto_reply_rules: ruleRows,
      };
      const result = await apiCall("/api/accounts", "POST", { action: "update", accountId: id, name, enabled, ghostEnabled, settings: settingsPatch, source: "desktop" });
      if (!result?.ok) return toast(result?.error || "Sozlama saqlanmadi", "error");
      await list(); box.close(); toast("Hisob sozlamalari saqlandi", "success");
    });
  }

  async function removeAccount(id, box) {
    const row = rows.find((item) => item.id === id);
    if (!row || row.primary || !window.AccountKit?.confirm) return;
    const yes = await window.AccountKit.confirm({
      title: "Hisobni ro'yxatdan o'chirish?", danger: true, ok: "O‘chirish",
      text: `${row.name} ro'yxatdan o’chiriladi. Telegram session va lokal arxiv fayllari o'chirilmaydi.`,
    });
    if (!yes) return;
    const result = await apiCall("/api/accounts", "POST", { action: "remove", accountId: id, confirm: true, source: "desktop" });
    if (!result?.ok) return toast(result?.error || "Hisob o'chirilmadi", "error");
    if (selected === id) setSelected("primary");
    await list();
    if (box?.open) box.body.innerHTML = managerBody();
    toast("Hisob ro'yxatdan o'chirildi; session saqlandi", "success");
  }

  function openManager() {
    if (!window.AccountKit?.sheet) return toast("Account manager API yuklanmadi", "error");
    const box = window.AccountKit.sheet({
      title: "Telegram hisoblari", sub: "Multi-account · izolangan sessiya va sozlamalar", icon: "telegram", cls: "tg-account-manager",
      body: managerBody(),
    });
    const refresh = async () => { await list(); if (box.open) box.body.innerHTML = managerBody(); };
    box.on("click", "[data-account-select]", (node) => { setSelected(node.dataset.accountSelect); box.close(); });
    box.on("click", "[data-account-link]", (node) => linkAccount(node.dataset.accountLink));
    box.on("click", "[data-account-settings]", (node) => openSettings(node.dataset.accountSettings));
    box.on("click", "[data-account-remove]", (node) => removeAccount(node.dataset.accountRemove, box));
    box.on("click", "[data-account-create]", async () => {
      const input = box.body.querySelector("#accountManagerName");
      const name = String(input?.value || "").trim();
      if (!name) { input?.focus(); return toast("Hisob nomini kiriting", "warn"); }
      const result = await apiCall("/api/accounts", "POST", { action: "create", name, source: "desktop" });
      if (!result?.ok) return toast(result?.error || "Hisob yaratilmadi", "error");
      await list(); box.close(); setSelected(result.account.id); toast("Hisob yaratildi. QR ulanish boshlandi.", "info");
      await linkAccount(result.account.id);
    });
    refresh();
  }

  function init() {
    renderSwitcher();
    document.addEventListener("change", (event) => {
      if (event.target?.id === "accountSwitcher") setSelected(event.target.value);
    });
    document.addEventListener("click", (event) => {
      if (event.target.closest?.("#btnAccountManage") || event.target.closest?.("#btnAccountAdd")) openManager();
    });
    window.desktopAPI?.onSetupOperation?.((operation) => {
      if (operation?.id === "account:link" && ["done", "failed"].includes(operation.status)) list();
    });
    list();
  }

  window.AccountManager = { selectedId, setSelected, list, openManager, openSettings, accounts };
  init();
})();

/* Faqat mahalliy belgilar. Matn, profil nomi va media saqlanmaydi. */
window.AccountShelf = (() => {
  const K = window.AccountKit;
  const { ico, esc } = K;
  const chat = () => window.AccountChat;
  const bridge = () => chat().bridge;
  const state = () => bridge().S;
  const el = (id) => document.getElementById(id);
  const key = "shelf.v1";
  const groups = ["Keyinroq", "Ish", "Shaxsiy", "Muhim"];
  const actions = { reply: "Javob berish", bookmark: "Belgi qo‘yish", select: "Tanlash", off: "O‘chiq" };
  let data, owner, favorites, marks;
  function load() {
    owner = chat().accountId();
    const raw = K.store.get(key, {});
    const valid = x => typeof x === "string" && /^(-?\d+|me|@?\w{3,64})$/.test(x);
    data = {
      favorites: Array.isArray(raw.favorites) ? raw.favorites.filter(valid) : [],
      items: Array.isArray(raw.items) ? raw.items.filter(x => valid(x?.peer) && /^[1-9]\d*$/.test(x.id) && groups[x.group]) : [],
      gesture: Object.hasOwn(actions, raw.gesture) ? raw.gesture : "reply",
      private: raw.private === true, compact: raw.compact === true
    };
    refresh();
  }
  function refresh() {
    favorites = new Set(data.favorites);
    marks = new Set(data.items.map(x => x.peer + "/" + x.id));
    const root = el("accountChatLayout");
    root?.classList.toggle("shelf-compact", data.compact);
    const count = el("accountShelfCount");
    if (count) count.textContent = data.items.length || "";
    sync();
  }
  function save(patch) {
    if (owner !== chat().accountId()) return false;
    const next = { ...data, ...patch };
    if (!K.store.set(key, next)) { showToast("Saqlash uchun joy yetarli emas.", "error"); return false; }
    data = next;
    refresh();
    bridge().dialogs({ force: true });
    return true;
  }
  const favorite = peer => !!favorites?.has(String(peer));
  const has = id => !!marks?.has(state().currentPeer + "/" + id);
  function sync() {
    const button = el("btnAccountFavorite");
    if (!button) return;
    const s = state();
    button.hidden = s.mode !== "telegram" || !s.currentPeer;
    const chosen = favorite(s.currentPeer);
    button.setAttribute("aria-pressed", String(chosen));
    button.title = chosen ? "Sevimlilardan olib tashlash" : "Sevimlilarga qo‘shish";
    button.setAttribute("aria-label", button.title);
  }
  function toggleFavorite(peer) {
    const id = String(peer || "");
    if (!id || owner !== chat().accountId()) return;
    save({ favorites: favorite(id) ? data.favorites.filter(x => x !== id) : [id, ...data.favorites] });
  }
  function toggle(message) {
    const s = state();
    const id = String(message?.msg_id ?? message?.id ?? "");
    if (!s.currentPeer || s.mode !== "telegram" || !/^[1-9]\d*$/.test(id) || !s.messages.includes(message) ||
        bridge().isProtected(message) || bridge().dialog()?.noforwards || message.reply_protected) {
      showToast("Bu xabarni belgilab bo‘lmaydi.", "warn"); return;
    }
    const peer = String(s.currentPeer), remove = has(id);
    const items = remove ? data.items.filter(x => x.peer !== peer || x.id !== id)
      : [{ peer, id, group: 0, at: Math.floor(Date.now() / 1000) }, ...data.items];
    if (save({ items })) {
      bridge().render({ force: true, preserveScroll: true });
      showToast(remove ? "Belgi olib tashlandi" : "«Keyinroq» to‘plamiga qo‘shildi", "success");
    }
  }
  function open() {
    if (!state().active || owner !== chat().accountId()) return;
    chat().closePopovers();
    const box = K.sheet({ title: "Tanlanganlar", icon: "bookmark", cls: "shelf-sheet",
      sub: "Faqat shu qurilmada · " + (el("accountIdentityName")?.textContent || "Telegram"),
      body: `<div class="shelf-tabs">${["Belgilar", "Sevimlilar", "Ko‘rinish"].map((t,i) => `<button type="button" data-section="${i}">${t}</button>`).join("")}</div>
        <label class="ak-search">${ico("search")}<input type="search" placeholder="Suhbat bo‘yicha izlash" data-autofocus></label>
        <div class="shelf-groups"></div><div class="shelf-content"></div>` });
    const q = box.$("input"), list = box.$(".shelf-content"), filters = box.$(".shelf-groups");
    let tab = 0, group = -1;
    const nameOf = id => state().dialogs.find(d => String(d.id) === id)?.name || id;
    const options = (entries, value) => Object.entries(entries).map(([k,v]) =>
      `<option value="${k}" ${String(value) === k ? "selected" : ""}>${esc(v)}</option>`).join("");
    function draw() {
      if (!box.open || owner !== chat().accountId()) return;
      box.root.querySelectorAll("[data-section]").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.section === tab)));
      q.parentElement.hidden = tab === 2;
      filters.hidden = tab !== 0;
      filters.innerHTML = ["Barchasi", ...groups].map((v,i) =>
        `<button type="button" data-group="${i-1}" aria-pressed="${group === i-1}">${v}</button>`).join("");
      if (tab === 2) {
        list.innerHTML = `<label>Ikki marta bosish<select data-gesture>${options(actions, data.gesture)}</select></label>
          <label>Ixcham chatlar<input type="checkbox" data-pref="compact" ${data.compact?"checked":""}></label>
          <label>Ro‘yxatda xabar matnini yashirish<input type="checkbox" data-pref="private" ${data.private?"checked":""}></label>
          <button type="button" class="tg-btn" data-theme>${ico("settings")} Rang, fon va shrift</button>`;
        return;
      }
      const rows = tab ? data.favorites.map(peer => ({peer})) : data.items;
      list.innerHTML = rows.map((x,i) => {
        const name = nameOf(x.peer);
        if ((!tab && group >= 0 && x.group !== group) || !(name+" "+x.peer).toLowerCase().includes(q.value.toLowerCase().trim())) return "";
        return `<div class="shelf-entry"><button type="button" data-jump="${i}">${ico(tab ? "user" : "bookmark")}
          <span><b>${esc(name)}</b><small>${tab ? "Suhbatni ochish" : "#"+esc(x.id)+" · "+esc(K.when(x.at))}</small></span></button>
          ${tab ? "" : `<select aria-label="To‘plam" data-move="${i}">${options(groups,x.group)}</select>`}
          <button type="button" class="tg-icon-btn" data-remove="${i}" aria-label="Olib tashlash">${ico("x")}</button></div>`;
      }).join("") || K.empty("bookmark", q.value || (!tab && group >= 0) ? "Mos yozuv topilmadi" : tab ?
        "Suhbat sarlavhasidagi yulduzni bosing." : "Xabarni o‘ng tugma bilan bosib, «Shu qurilmada belgilash»ni tanlang.");
    }
    box.on("click","[data-section]", b => { tab = +b.dataset.section; q.value = ""; draw(); })
      .on("input","input[type=search]", draw)
      .on("click","[data-group]", b => { group = +b.dataset.group; draw(); })
      .on("change","[data-move]", b => { save({ items: data.items.map((x,i) => i === +b.dataset.move ? {...x,group:+b.value} : x) }); draw(); })
      .on("change","[data-pref]", b => { if (!save({[b.dataset.pref]:b.checked})) draw(); })
      .on("change","[data-gesture]", b => { if (!save({gesture:b.value})) draw(); })
      .on("click","[data-theme]", () => { box.close(); window.AccountSettings.open("look"); })
      .on("click","[data-remove]", b => {
        if (tab) toggleFavorite(data.favorites[+b.dataset.remove]);
        else if (save({items:data.items.filter((_,i) => i !== +b.dataset.remove)})) bridge().render({force:true,preserveScroll:true});
        draw();
      })
      .on("click","[data-jump]", b => {
        const i = +b.dataset.jump, x = tab ? {peer:data.favorites[i]} : data.items[i];
        if (!x?.peer || owner !== chat().accountId()) return;
        box.close();
        if (x.id) window.AccountPlus.openAround(x.peer, nameOf(x.peer), x.id);
        else chat().openDialog(x.peer, nameOf(x.peer));
      });
    draw();
  }
  el("btnAccountShelf")?.addEventListener("click", open);
  el("btnAccountFavorite")?.addEventListener("click", () => toggleFavorite(state().currentPeer));
  return { load, sync, has, favorite, toggle, open, gesture: () => data?.gesture, privateList: () => data?.private };
})();

/* Xabarlarni ulashish oynasi: qidiruv, bir nechta suhbat, izoh, muallifni yashirish. Yuborish faqat shu oynadagi tugma bilan. */
window.AccountForward = (() => {
  const K = window.AccountKit;
  const { esc, ico } = K;
  const MAX = 10;
  const norm = (x) => String(x || "").toLowerCase().replace(/[‘’ʻʼ`´]/g, "'");

  function open({ peer, ids, copy = false, note: given = "" }) {
    const S = window.AccountChat.bridge.S, account = window.AccountChat.accountId?.() || "primary";
    const picked = new Map(), chosen = ids.map((id) => S.messages.find((m) => String(m.msg_id ?? m.id) === String(id))).filter(Boolean);
    const withText = chosen.some((m) => m.has_media && m.text);
    const first = chosen[0];
    const note = given || (ids.length > 1 ? `${ids.length} ta xabar` : String(first?.text || first?.media_kind || "Xabar").replace(/\s+/g, " ").slice(0, 90));
    const rows = () => {
      const me = { peer: "me", name: "Saqlangan xabarlar", me: true };
      return [me, ...S.dialogs.filter((d) => !d.archived && d.can_post !== false).map((d) => ({ peer: String(d.id), name: d.name || d.username || String(d.id), sub: d.username ? `@${d.username}` : d.is_bot ? "Bot" : d.is_user ? "Shaxsiy chat" : d.is_group ? "Guruh" : "Kanal" }))];
    };
    const all = rows();
    const box = K.sheet({
      title: copy ? "Nusxasini yuborish" : "Ulashish", sub: note, icon: copy ? "copy" : "forward", cls: "tf-sheet",
      body: `<label class="ak-search">${ico("search")}<input type="search" data-autofocus placeholder="Kimga? Ism yoki @username" aria-label="Suhbat qidirish"></label><div class="tf-picked" hidden></div><div class="tf-list" role="listbox" aria-multiselectable="true" aria-label="Suhbatlar"></div>`,
      foot: `<div class="tf-opts"><label><input type="checkbox" data-o="author"${copy ? " checked" : ""}>Muallifni yashirish</label>${withText ? '<label><input type="checkbox" data-o="caption">Izohsiz</label>' : ""}<label><input type="checkbox" data-o="silent">Ovozsiz</label></div>
        <div class="tf-send"><input type="text" maxlength="1000" placeholder="Izoh qo'shish (ixtiyoriy)" aria-label="Izoh"><button type="button" class="tg-send" data-go disabled title="Yuborish" aria-label="Yuborish">${ico("send")}<em hidden></em></button></div>`,
    });
    let query = "";
    const paint = () => {
      const q = norm(query.replace(/^@/, "")), list = all.filter((d) => !q || norm(d.name).includes(q) || norm(d.sub).includes(q)).slice(0, 80);
      box.$(".tf-list").innerHTML = list.map((d) => `<button type="button" class="tf-row${picked.has(d.peer) ? " on" : ""}" role="option" aria-selected="${picked.has(d.peer)}" data-peer="${esc(d.peer)}"><span class="tf-ava">${d.me ? `<span class="tg-avatar tf-saved">${ico("bookmark")}</span>` : K.avatar(d.peer, d.name)}<i>${ico("check", "sm")}</i></span><span><b>${esc(d.name)}</b><small>${esc(d.me ? "O'zingiz uchun" : d.sub)}</small></span></button>`).join("") || K.empty("search", "Bunday suhbat topilmadi.");
      list.forEach((d) => { if (!d.me) window.AccountChat.wantAvatar?.(d.peer); });
      state();
    };
    const state = () => {
      const chips = box.$(".tf-picked"); chips.hidden = !picked.size;
      chips.innerHTML = [...picked.values()].map((d) => `<button type="button" data-drop="${esc(d.peer)}" title="Olib tashlash">${esc(d.name)}${ico("x", "sm")}</button>`).join("");
      const go = box.$("[data-go]"), n = go.querySelector("em"); go.disabled = !picked.size; n.hidden = !picked.size; n.textContent = picked.size;
    };
    const flip = (id) => {
      if (picked.has(id)) picked.delete(id); else if (picked.size >= MAX) return showToast(`Bir martada ${MAX} tagacha suhbat tanlanadi.`, "warn"); else picked.set(id, all.find((d) => d.peer === id));
      const row = box.$(`.tf-list [data-peer="${CSS.escape(id)}"]`); row?.classList.toggle("on", picked.has(id)); row?.setAttribute("aria-selected", picked.has(id)); state();
    };
    box.on("click", "[data-peer]", (n) => flip(n.dataset.peer)).on("click", "[data-drop]", (n) => flip(n.dataset.drop))
      .on("input", ".ak-search input", (n) => { query = n.value.trim(); paint(); })
      .on("keydown", ".ak-search input", (n, e) => { if (e.key === "Enter") { e.preventDefault(); const f = box.$(".tf-list [data-peer]"); if (f) flip(f.dataset.peer); } })
      .on("click", "[data-go]", send);
    const caption = box.$('[data-o="caption"]'), author = box.$('[data-o="author"]');
    caption?.addEventListener("change", () => { if (caption.checked) { author.checked = true; author.disabled = true; } else author.disabled = false; }); // Telegram qoidasi: izohsiz = muallifsiz

    async function send() {
      const go = box.$("[data-go]"); if (go.disabled) return;
      go.disabled = true; go.classList.add("busy");
      const r = await K.request("/api/account", { action: "tools", tool: "forward_to", peer: String(peer), accountId: account, confirm: true,
        args: { msgIds: ids.map(Number), peers: [...picked.keys()], text: box.$(".tf-send input").value.trim(), silent: box.$('[data-o="silent"]').checked, dropAuthor: author.checked, dropCaptions: !!caption?.checked } });
      go.classList.remove("busy");
      if (!r?.ok) { state(); return showToast(`Yuborilmadi: ${r?.error || "noma'lum xato"}`, "error"); }
      const bad = r.failed || [], sent = [...picked.values()].filter((d) => !bad.some((f) => String(f.peer) === d.peer));
      if (bad.length) { // ketganlari qayta yuborilmasin
        sent.forEach((d) => picked.delete(d.peer)); paint();
        return showToast(`${sent.length} ta suhbatga ketdi, ${bad.length} tasiga ketmadi: ${bad[0].error || "ruxsat yo'q"}`, "warn");
      }
      box.close();
      if (S.selectMode) window.AccountChat.clearSelection();
      const one = sent.length === 1 ? sent[0] : null;
      window.AccountMedia.snack(one ? `Yuborildi: ${one.name}` : `${sent.length} ta suhbatga yuborildi`, one && !one.me && one.peer !== String(S.currentPeer) ? "Ochish" : "", () => window.AccountChat.openDialog(one.peer, one.name));
    }
    paint();
  }
  return { open };
})();

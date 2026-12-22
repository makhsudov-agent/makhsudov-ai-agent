/* Telegram kontaktlari: ro'yxat, qo'shish, eslatma va o'chirish.
   Barcha write amallar K.confirm + AccountKit.tool(..., true) yo'li bilan ishlaydi. */
window.AccountContacts = (() => {
  const K = window.AccountKit;
  const esc = K.esc;
  const toast = (text, type = "info") => showToast(text, type);

  function row(contact) {
    const name = contact.name || contact.first_name || "Noma'lum";
    const phone = contact.phone || "";
    const username = contact.username ? `@${contact.username}` : "";
    return `<div class="ap-msg" data-contact-row="${esc(contact.id)}"><header><b>${esc(name)}</b><time>${esc(username)}</time></header><p>${esc(phone || "Telefon raqami ko'rsatilmagan")}</p><footer><button type="button" class="tg-btn" data-contact-action="note" data-contact-id="${esc(contact.id)}">${K.ico("edit", "sm")}Eslatma</button><button type="button" class="tg-btn danger" data-contact-action="delete" data-contact-id="${esc(contact.id)}">${K.ico("trash", "sm")}O'chirish</button></footer></div>`;
  }

  async function open() {
    const box = K.sheet({
      title: "Telegram kontaktlari",
      sub: "Hisobingizdagi kontaktlar va eslatmalar",
      icon: "users",
      cls: "ak-wide",
      body: `<div class="ak-form"><div class="ak-form-grid"><label>Telefon<input data-contact-field="phone" inputmode="tel" placeholder="+998901234567" autocomplete="off"></label><label>Ism<input data-contact-field="firstName" maxlength="64" autocomplete="off"></label><label>Familiya<input data-contact-field="lastName" maxlength="64" autocomplete="off"></label><label>Eslatma<input data-contact-field="note" maxlength="200" autocomplete="off"></label></div><button type="button" class="tg-btn primary" data-add-contact>${K.ico("plus", "sm")}Kontakt qo'shish</button><p class="ak-text">Qo'shish oldidan aniq tasdiq so'raladi.</p></div><div data-contact-list>${K.loading("Kontaklar yuklanmoqda...")}</div>`,
    });
    const list = box.$("[data-contact-list]");
    let contacts = [];

    function paint() {
      list.innerHTML = contacts.length ? contacts.map(row).join("") : K.empty("users", "Kontaktlar topilmadi.");
    }

    async function load() {
      const result = await K.tool("contacts", "");
      if (!result?.ok) {
        list.innerHTML = K.empty("alert", result?.error || "Kontaklar yuklanmadi", true);
        return;
      }
      contacts = Array.isArray(result.items) ? result.items : [];
      paint();
    }

    async function addContact() {
      const value = (name) => String(box.$(`[data-contact-field="${name}"]`)?.value || "").trim();
      const phone = value("phone");
      const firstName = value("firstName");
      const lastName = value("lastName");
      const note = value("note");
      if (!phone || !firstName) return toast("Telefon raqami va ism kerak.", "warn");
      if (!await K.confirm({ title: "Kontakt qo'shilsinmi?", text: `${firstName} ${lastName} · ${phone}`, ok: "Qo'shish" })) return;
      const result = await K.tool("contact_add", "", { phone, firstName, lastName, note }, true);
      if (!result?.ok) return toast(result?.error || "Kontakt qo'shib bo'lmadi", "error");
      toast("Kontakt qo'shildi", "success");
      box.$("[data-contact-field=note]").value = "";
      await load();
    }

    async function removeContact(contact) {
      if (!await K.confirm({ title: "Kontakt o'chirilsinmi?", text: `${contact.name || contact.first_name || "Kontakt"} Telegram kontaktlar ro'yxatidan o'chiriladi. Suhbat va xabarlar o'chirilmaydi.`, ok: "O'chirish", danger: true })) return;
      const result = await K.tool("contact_delete", String(contact.id), {}, true);
      if (!result?.ok) return toast(result?.error || "Kontakt o'chirilmadi", "error");
      toast("Kontakt o'chirildi", "success");
      await load();
    }

    function editNote(contact) {
      const noteBox = K.sheet({
        title: `Eslatma: ${contact.name || contact.first_name || "Kontakt"}`,
        icon: "edit",
        cls: "ak-confirm",
        body: `<label class="ak-form"><span>Eslatma (bo'sh qoldirsangiz tozalanadi)</span><input data-note-input maxlength="200" value="${esc(contact.note || "")}" data-autofocus></label>`,
        foot: `<button type="button" class="tg-btn" data-note-cancel>Bekor</button><button type="button" class="tg-btn primary" data-note-save>Saqlash</button>`,
      });
      noteBox.on("click", "[data-note-cancel]", () => noteBox.close());
      noteBox.on("click", "[data-note-save]", async () => {
        const note = String(noteBox.$("[data-note-input]")?.value || "");
        noteBox.close();
        if (!await K.confirm({ title: "Eslatma o'zgartirilsinmi?", text: note ? note.slice(0, 200) : "Eslatma tozalanadi.", ok: "Saqlash" })) return;
        const result = await K.tool("contact_note", String(contact.id), { note }, true);
        if (!result?.ok) return toast(result?.error || "Eslatma saqlanmadi", "error");
        contact.note = note;
        toast("Eslatma saqlandi", "success");
        paint();
      });
    }

    box.on("click", "[data-add-contact]", () => { addContact().catch((error) => toast(error.message || "Kontakt qo'shib bo'lmadi", "error")); });
    box.on("click", "[data-contact-action]", (button) => {
      const contact = contacts.find((item) => String(item.id) === String(button.dataset.contactId));
      if (!contact) return;
      if (button.dataset.contactAction === "delete") removeContact(contact).catch((error) => toast(error.message || "Kontakt o'chirilmadi", "error"));
      if (button.dataset.contactAction === "note") editNote(contact);
    });
    box.on("click", "[data-retry]", () => { list.innerHTML = K.loading("Kontaklar yuklanmoqda..."); load(); });
    await load();
    return box;
  }

  if (typeof document !== "undefined") {
    document.getElementById("btnAccountContacts")?.addEventListener("click", () => {
      open().catch((error) => toast(error.message || "Kontaktlar oynasi ochilmadi", "error"));
    });
  }

  return { open };
})();

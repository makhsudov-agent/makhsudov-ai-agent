/* Telegram account linking: only a non-secret 2FA request crosses IPC. */
(function () {
  const api = window.desktopAPI;
  if (!api || !api.onAccount2faRequest) return;

  let modal = null;
  let input = null;
  let status = null;
  let submitButton = null;
  let busy = false;

  function ensureModal() {
    if (modal) return;
    modal = document.createElement('div');
    modal.id = 'account2faModal';
    modal.className = 'account-auth-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="account-auth-card" role="dialog" aria-modal="true" aria-labelledby="account2faTitle">
        <div class="account-auth-heading">
          <div><h3 id="account2faTitle">Telegram 2FA tasdig'i</h3><p>Hisobingizda ikki bosqichli parol yoqilgan.</p></div>
          <button type="button" class="account-auth-close" id="account2faClose" aria-label="Yopish">×</button>
        </div>
        <p class="account-auth-note">Parol faqat Telegram kirish jarayonida ishlatiladi. U logga, diskka yoki dastur holatiga saqlanmaydi.</p>
        <label class="account-auth-label" for="account2faPassword">Ikki bosqichli parol</label>
        <input class="account-auth-input" id="account2faPassword" type="password" autocomplete="off" spellcheck="false" maxlength="1024">
        <p class="account-auth-status" id="account2faStatus" aria-live="polite"></p>
        <div class="account-auth-actions">
          <button type="button" class="btn small gold" id="account2faSubmit">✅ Davom etish</button>
          <button type="button" class="btn small" id="account2faCancel">Bekor qilish</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    input = modal.querySelector('#account2faPassword');
    status = modal.querySelector('#account2faStatus');
    submitButton = modal.querySelector('#account2faSubmit');
    modal.querySelector('#account2faSubmit').addEventListener('click', submit);
    modal.querySelector('#account2faCancel').addEventListener('click', cancel);
    modal.querySelector('#account2faClose').addEventListener('click', cancel);
    modal.addEventListener('click', (event) => { if (event.target === modal) cancel(); });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); submit(); }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && modal && !modal.hidden) cancel();
    });
  }

  function show() {
    ensureModal();
    busy = false;
    if (submitButton) submitButton.disabled = false;
    input.value = '';
    status.textContent = 'Telegram parolini so\'rayapti. Parolni kiriting va Davom etish tugmasini bosing.';
    modal.hidden = false;
    input.focus();
  }

  function hide() {
    if (!modal) return;
    modal.hidden = true;
    input.value = '';
    status.textContent = '';
    busy = false;
    if (submitButton) submitButton.disabled = false;
  }

  async function submit() {
    if (busy || !input) return;
    const password = input.value;
    input.value = '';
    if (!password) {
      status.textContent = 'Parolni kiriting.';
      input.focus();
      return;
    }
    busy = true;
    submitButton.disabled = true;
    status.textContent = 'Parol Telegramga xavfsiz uzatilmoqda...';
    try {
      const result = await api.account2faSubmit(password);
      if (!result || !result.ok) {
        status.textContent = result && result.error ? result.error : 'Parol yuborilmadi. Qayta urinib ko\'ring.';
        input.focus();
      } else {
        status.textContent = 'Parol yuborildi. Telegram javobini kutyapmiz...';
      }
    } catch {
      status.textContent = 'Ulanish uzildi. Qayta urinib ko\'ring.';
      input.focus();
    } finally {
      busy = false;
      submitButton.disabled = false;
    }
  }

  function cancel() {
    if (input) input.value = '';
    hide();
    if (api.account2faCancel) api.account2faCancel().catch(() => {});
  }

  api.onAccount2faRequest(show);
  if (api.onAccount2faClose) api.onAccount2faClose(hide);
})();

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class FakeNode {
  constructor(id) {
    this.id = id;
    this.innerHTML = '';
    this.textContent = '';
    this.className = '';
    this.hidden = false;
    this.listeners = {};
    this.dataset = {};
    this.style = { setProperty() {} };
    this.classList = { add() {} };
  }
  addEventListener(type, fn) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }
  dispatch(type, event) {
    for (const fn of this.listeners[type] || []) fn(event);
  }
}

class FakeFormData {
  constructor(form) {
    this._entries = form && form._values ? Object.entries(form._values) : [];
  }
  entries() { return this._entries[Symbol.iterator](); }
}

function makeConfigForm(values, passwordFields = []) {
  const form = new FakeNode('instagramConfigForm');
  form.dataset.igForm = 'config';
  form._values = { ...values };
  form._passwordNames = new Set(passwordFields);
  form.passwordInputs = passwordFields.map((name) => ({ type: 'password', name, value: values[name] || '' }));
  form.elements = {
    namedItem: (name) => ({
      type: form._passwordNames.has(name) ? 'password' : 'text',
      value: form._values[name] || '',
    }),
  };
  form.querySelectorAll = (selector) => (String(selector).includes('password') ? form.passwordInputs : []);
  form.querySelector = (selector) => {
    if (String(selector).includes('submit')) {
      if (!form._submitButton) form._submitButton = { disabled: false };
      return form._submitButton;
    }
    return null;
  };
  form.closest = (selector) => (String(selector).includes('data-ig-form') ? form : null);
  return form;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 15));

async function main() {
  const nodes = new Map(['view-instagram', 'instagramRoot', 'instagramStatusChip', 'instagramModal', 'instagramRefreshBtn', 'instagramSettingsBtn'].map((id) => [id, new FakeNode(id)]));
  const document = { getElementById: (id) => nodes.get(id) || null, querySelector: () => null };
  let configured = false;
  let profileArchiveCalls = 0;
  let statusCalls = 0;
  let verifyCalls = 0;
  let oauthStartCalls = 0;
  let refreshTokenCalls = 0;
  let messagesCalls = 0;
  const privateReplyCalls = [];
  const saveCalls = [];
  const toasts = [];
  let oauthResponse = { ok: false, canceled: true, error: 'OAuth oynasi yopildi' };
  let verifyResponse = { ok: true, profile: { id: '123', username: 'test' } };
  let messagesResponse = { ok: true, items: [] };

  const configuredStatus = () => ({
    ok: true, configured: true, hasToken: true, hasAccountId: true, accountId: '123',
    authMode: 'manual', graphVersion: 'v22.0', graphVersionValid: true,
    archiveMaxTotalBytes: 2 * 1024 * 1024 * 1024,
  });
  const oauthStatus = () => ({
    ok: true, configured: false, hasToken: true, hasAccountId: true, accountId: '1784',
    hasAppId: true, hasAppSecret: true, hasConfigId: false,
    authMode: 'instagram_login', apiHost: 'graph.instagram.com',
    redirectUri: 'https://app.example/instagram/callback', configId: '',
    scopes: ['instagram_business_basic', 'instagram_business_manage_messages'],
    oauthReady: true, canRefresh: true,
    tokenExpiresAt: '2027-01-10T00:00:00.000Z', tokenUpdatedAt: '2026-12-01T00:00:00.000Z',
    tokenExpired: false, tokenRefreshDue: false,
    graphVersion: 'v22.0', graphVersionValid: true,
    archiveMaxTotalBytes: 2 * 1024 * 1024 * 1024,
  });
  const unconfiguredStatus = () => ({
    ok: true, configured: false, hasToken: false, hasAccountId: false,
    authMode: 'manual', graphVersion: 'v22.0', graphVersionValid: true,
  });
  let statusResponse = unconfiguredStatus();

  const window = {
    addEventListener() {},
    desktopAPI: {
      instagramStatus: async () => {
        statusCalls += 1;
        return statusResponse;
      },
      instagramVerify: async () => {
        verifyCalls += 1;
        return verifyResponse;
      },
      instagramProfile: async () => ({ ok: true, profile: { id: '123', username: 'test', name: 'Test', followers_count: 10, follows_count: 5, media_count: 1 } }),
      instagramMedia: async () => ({ ok: true, data: [{ id: 'm1', media_type: 'CAROUSEL_ALBUM', caption: 'Salom', media_url: 'https://cdn.example/m1.jpg', children: { data: [{ id: 'c1', media_type: 'IMAGE' }, { id: 'c2', media_type: 'IMAGE' }] } }], nextCursor: '' }),
      instagramArchiveList: async () => ({ ok: true, items: [{ id: 'm1', key: 'a'.repeat(32), url: `igmedia://m/${'a'.repeat(32)}`, mime: 'image/jpeg', name: 'm1.jpg', thumbnail: true, mediaType: 'IMAGE', size: 1234 }] }),
      instagramArchiveProfile: async () => { profileArchiveCalls += 1; return { ok: true, item: null }; },
      saveEnv: async (updates) => { saveCalls.push(updates); return { ok: true }; },
      instagramOAuthStart: async () => { oauthStartCalls += 1; return oauthResponse; },
      instagramRefreshToken: async () => {
        refreshTokenCalls += 1;
        return { ok: true, mode: 'instagram_login', tokenExpiresAt: '2027-02-10T00:00:00.000Z' };
      },
      instagramMessages: async () => {
        messagesCalls += 1;
        return messagesResponse;
      },
      instagramPrivateReply: async (id, message, mediaId) => {
        privateReplyCalls.push({ id, message, mediaId });
        return { ok: true, messageId: 'msg-1' };
      },
      openExternal: async () => ({ ok: true }),
    },
  };
  const context = {
    window, document, console, FormData: FakeFormData,
    showToast: (text, type = 'info') => { toasts.push({ text, type }); },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'renderer', 'instagram.js'), 'utf8'), context);
  const view = window.InstagramView;
  assert(view && typeof view.activate === 'function');

  await view.activate();
  const root = nodes.get('instagramRoot');
  assert(root.innerHTML.includes('data-ig-form="config"'), 'sozlash formasi ko‘rinishi kerak');
  assert(root.innerHTML.includes('Saqlangan media'), 'API ulanmasa ham lokal arxiv ko‘rinishi kerak');
  assert(root.innerHTML.includes('name="authMode"'), 'OAuth rejim tanlagichi ko‘rinishi kerak');
  assert(root.innerHTML.includes('data-ig-action="oauth-start"'), 'OAuth tugmasi ko‘rinishi kerak');

  // OAuth rejim holati: host, token muddati, refresh tugmasi va scope'lar
  statusResponse = oauthStatus();
  await view.refresh();
  let html = root.innerHTML;
  assert(html.includes('value="instagram_login" selected'), 'tanlangan OAuth rejimi ko‘rinishi kerak');
  assert(html.includes('data-ig-action="refresh-token"'), 'canRefresh bo‘lsa token yangilash tugmasi kerak');
  assert(html.includes('graph.instagram.com'), 'Instagram Login API host ko‘rinishi kerak');
  assert(html.includes('Token muddati:'), 'token muddati ko‘rinishi kerak');
  assert(html.includes('value="instagram_business_basic,instagram_business_manage_messages"'), 'scope’lar maydonida ko‘rinishi kerak');
  assert(html.includes('pattern="v[0-9]+\\.[0-9]+"'), 'Graph version pattern to‘g‘ri chiqishi kerak');

  // OAuth sozlamalarini saqlash va Meta oynasini ishga tushirish
  const configForm = makeConfigForm({
    authMode: 'instagram_login',
    accessToken: '',
    accountId: '',
    appId: '12345',
    appSecret: 'super-secret-app-value',
    redirectUri: 'https://app.example/instagram/callback',
    configId: '',
    graphVersion: 'v22.0',
    scopes: 'instagram_business_basic',
  }, ['accessToken', 'appSecret']);
  nodes.set('instagramConfigForm', configForm);
  await view.refresh();
  assert.strictEqual(root.innerHTML.includes('super-secret-app-value'), false, 'appSecret renderer HTML/state ichida ko‘rinmasligi kerak');

  oauthResponse = {
    ok: true, mode: 'instagram_login', accountId: '1784', username: 'studio',
    accounts: [{ id: '1784', username: 'studio' }], tokenExpiresAt: '2027-02-01T00:00:00.000Z',
  };
  verifyResponse = { ok: true, profile: { id: '1784', username: 'studio' } };
  const clickTarget = (dataset) => root.dispatch('click', {
    target: { dataset, closest: (selector) => (selector === '[data-ig-action]' ? { dataset } : null) },
    preventDefault() {},
  });
  const clickAction = (action) => clickTarget({ igAction: action });
  clickAction('oauth-start');
  await flush();
  assert.strictEqual(saveCalls.length, 1, 'OAuth oldidan sozlamalar saqlanishi kerak');
  assert.strictEqual(saveCalls[0].INSTAGRAM_AUTH_MODE, 'instagram_login');
  assert.strictEqual(saveCalls[0].INSTAGRAM_APP_ID, '12345');
  assert.strictEqual(saveCalls[0].INSTAGRAM_APP_SECRET, 'super-secret-app-value');
  assert.strictEqual(saveCalls[0].INSTAGRAM_OAUTH_REDIRECT_URI, 'https://app.example/instagram/callback');
  assert.strictEqual(saveCalls[0].INSTAGRAM_OAUTH_SCOPES, 'instagram_business_basic');
  assert.strictEqual('INSTAGRAM_ACCESS_TOKEN' in saveCalls[0], false, 'bo‘sh access token yuborilmasligi kerak');
  assert.strictEqual('INSTAGRAM_CONFIG_ID' in saveCalls[0], false);
  assert.strictEqual(oauthStartCalls, 1);
  assert.strictEqual(verifyCalls, 1, 'OAuth muvaffaqiyatidan keyin ulanish tekshirilishi kerak');
  assert(configForm.passwordInputs.every((input) => input.value === ''), 'maxfiy inputlar tozalanishi kerak');
  assert(root.innerHTML.includes('Meta OAuth (Instagram Login) yakunlandi'), 'OAuth akkaunt topilgach natija ko‘rinishi kerak');
  assert(root.innerHTML.includes('studio'));
  assert.strictEqual(root.innerHTML.includes('super-secret-app-value'), false);
  assert(toasts.some((t) => t.type === 'success' && /Meta OAuth/.test(t.text)));

  // OAuth bekor qilinganda xabar va natija tozalanadi
  oauthResponse = { ok: false, canceled: true, error: 'OAuth oynasi yopildi' };
  clickAction('oauth-start');
  await flush();
  assert.strictEqual(saveCalls.length, 2);
  assert.strictEqual(oauthStartCalls, 2);
  assert(toasts.some((t) => /OAuth bekor qilindi/.test(t.text)));
  assert.strictEqual(root.innerHTML.includes('Meta OAuth (Instagram Login) yakunlandi'), false, 'bekor qilingach eski natija olib tashlanishi kerak');
  assert.strictEqual(root.innerHTML.includes('super-secret-app-value'), false);

  // OAuth xatosi ko'rsatiladi
  oauthResponse = { ok: false, error: 'OAuth state mos kelmadi' };
  clickAction('oauth-start');
  await flush();
  assert.strictEqual(oauthStartCalls, 3);
  assert(root.innerHTML.includes('OAuth state mos kelmadi'), 'OAuth xatosi formada ko‘rinishi kerak');
  assert.strictEqual(root.innerHTML.includes('super-secret-app-value'), false);

  // Token yangilash tugmasi
  const beforeRefreshStatusCalls = statusCalls;
  clickAction('refresh-token');
  await flush();
  assert.strictEqual(refreshTokenCalls, 1, 'refresh-token tugmasi IPC chaqirishi kerak');
  assert(toasts.some((t) => /tokeni yangilandi/.test(t.text)));
  assert(statusCalls > beforeRefreshStatusCalls, 'yangilangach status qayta yuklanishi kerak');

  // Manual rejim saqlash mavjudligicha ishlaydi
  const manualForm = makeConfigForm({
    authMode: 'manual', accessToken: 'manual-token-abc', accountId: '999',
    appId: '', appSecret: '', redirectUri: '', configId: '', graphVersion: 'v22.0', scopes: '',
  }, ['accessToken', 'appSecret']);
  nodes.set('instagramConfigForm', manualForm);
  root.dispatch('submit', { target: manualForm, preventDefault() {} });
  await flush();
  const manualSave = saveCalls[saveCalls.length - 1];
  assert.strictEqual(manualSave.INSTAGRAM_AUTH_MODE, 'manual');
  assert.strictEqual(manualSave.INSTAGRAM_ACCESS_TOKEN, 'manual-token-abc');
  assert.strictEqual(manualSave.INSTAGRAM_BUSINESS_ACCOUNT_ID, '999');
  assert.strictEqual('INSTAGRAM_APP_SECRET' in manualSave, false, 'bo‘sh appSecret eski qiymatni saqlaydi');
  assert(manualForm.passwordInputs.every((input) => input.value === ''));
  assert(toasts.some((t) => /Sozlamalar saqlandi/.test(t.text)));

  // Oddiy ulangan holat va desktop layout saqlanadi
  configured = true;
  statusResponse = configuredStatus();
  await view.refresh();
  assert.strictEqual(profileArchiveCalls, 0, 'refresh avtomatik profil arxivlashi kerak emas');
  html = root.innerHTML;
  assert(html.includes('instagram-hero'), 'profil hero paneli ko‘rinishi kerak');
  assert(html.includes('instagram-media-card'), 'media card ko‘rinishi kerak');
  assert(html.includes('instagram-desktop-columns'), 'Desktop ikki ustunli layout ko‘rinishi kerak');
  assert(html.includes(`igmedia://m/${'a'.repeat(32)}`), 'lokal media URL ko‘rinishi kerak');
  assert(html.includes('Carousel · 2'), 'Carousel slayd soni ko‘rinishi kerak');
  assert(html.includes('Video / Reels'), 'Reels tab ko‘rinishi kerak');
  assert(html.includes('data-tab="stories"'), 'Stories tab ko‘rinishi kerak');
  assert(html.includes('data-tab="publish"'), 'Publish Studio tab ko‘rinishi kerak');
  assert(html.includes('data-tab="insights"'), 'Statistika tab ko‘rinishi kerak');
  assert(html.includes('data-tab="archive"'), 'Arxiv tab ko‘rinishi kerak');
  assert(html.includes('data-tab="appearance"'), 'Ko‘rinish tab ko‘rinishi kerak');

  // Kommentariyadan Private Reply yuborish (native tasdiq main process'da)
  const privateForm = makeConfigForm({ message: 'Maxsus private javob' });
  privateForm.dataset.igForm = 'private-reply';
  privateForm.dataset.id = 'comment-77';
  privateForm.dataset.mediaId = 'm1';
  privateForm.reset = () => {};
  nodes.get('instagramModal').dispatch('submit', { target: privateForm, preventDefault() {} });
  await flush();
  assert.strictEqual(privateReplyCalls.length, 1, 'Private Reply IPC chaqirilishi kerak');
  assert.deepStrictEqual(privateReplyCalls[0], { id: 'comment-77', message: 'Maxsus private javob', mediaId: 'm1' });
  assert(toasts.some((t) => t.type === 'success' && /Private reply yuborildi/.test(t.text)));

  // DM bo'limida lokal private-reply outbox ko'rinadi
  messagesResponse = {
    ok: true,
    items: [{ id: 'msg-1', commentId: 'comment-77', mediaId: 'm1', text: 'Maxsus private javob', sentAt: '2026-12-26T10:00:00.000Z' }],
  };
  clickTarget({ igAction: 'tab', tab: 'messages' });
  await flush();
  assert(messagesCalls >= 1, 'DM tab ochilganda lokal outbox yuklanishi kerak');
  assert(root.innerHTML.includes('Private Reply — lokal outbox'), 'Lokal outbox sarlavhasi ko‘rinishi kerak');
  assert(root.innerHTML.includes('Maxsus private javob'), 'Yuborilgan private reply outbox’da ko‘rinishi kerak');
  assert(root.innerHTML.includes('Shaxsiy Direct Messages (umumiy inbox)'), 'Rasmiy API cheklovi jadvali saqlanishi kerak');

  view.deactivate();
  console.log('instagram-renderer: OK');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

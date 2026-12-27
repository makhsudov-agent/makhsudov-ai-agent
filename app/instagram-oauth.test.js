const assert = require('assert');
const { randomOAuthState, runInstagramOAuthWindow } = require('./instagram-oauth');

function createFakeElectron() {
  const instances = [];
  class FakeWebContents {
    constructor() {
      this.handlers = new Map();
      this.windowOpenHandler = null;
    }
    on(event, fn) {
      if (!this.handlers.has(event)) this.handlers.set(event, []);
      this.handlers.get(event).push(fn);
    }
    emit(event, ...args) {
      for (const fn of this.handlers.get(event) || []) fn(...args);
    }
    setWindowOpenHandler(fn) { this.windowOpenHandler = fn; }
  }
  class FakeBrowserWindow {
    constructor(options) {
      this.options = options;
      this.webContents = new FakeWebContents();
      this.handlers = new Map();
      this.loaded = [];
      this.shown = false;
      this.destroyed = false;
      this.menuBarHidden = false;
      instances.push(this);
    }
    static reset() { instances.length = 0; }
    on(event, fn) {
      if (!this.handlers.has(event)) this.handlers.set(event, []);
      this.handlers.get(event).push(fn);
    }
    once(event, fn) {
      const wrapper = (...args) => {
        const list = this.handlers.get(event) || [];
        const index = list.indexOf(wrapper);
        if (index >= 0) list.splice(index, 1);
        fn(...args);
      };
      this.on(event, wrapper);
    }
    emit(event, ...args) {
      for (const fn of [...(this.handlers.get(event) || [])]) fn(...args);
    }
    loadURL(url) {
      this.loaded.push(String(url));
      return Promise.resolve();
    }
    setMenuBarVisibility(value) { this.menuBarHidden = !value; }
    show() { this.shown = true; }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
  }
  return { FakeBrowserWindow, instances };
}

async function main() {
  const stateA = randomOAuthState();
  const stateB = randomOAuthState();
  assert(/^[0-9a-f]{48}$/.test(stateA), 'state 48 hex belgidan iborat bo‘lishi kerak');
  assert.notStrictEqual(stateA, stateB, 'state har safar yangi bo‘lishi kerak');

  const noWindow = await runInstagramOAuthWindow({
    BrowserWindow: null,
    authorizeUrl: 'https://www.instagram.com/oauth/authorize?client_id=1',
    redirectUri: 'https://app.example/cb',
  });
  assert.strictEqual(noWindow.ok, false);
  assert(/BrowserWindow/.test(noWindow.error));

  // Muvaffaqiyatli redirect: sandbox, state/code, preventDefault, oyna yopiladi
  {
    const electron = createFakeElectron();
    const promise = runInstagramOAuthWindow({
      BrowserWindow: electron.FakeBrowserWindow,
      authorizeUrl: 'https://www.instagram.com/oauth/authorize?client_id=1&state=abc',
      redirectUri: 'https://app.example/instagram/callback',
    });
    assert.strictEqual(electron.instances.length, 1);
    const win = electron.instances[0];
    const prefs = win.options.webPreferences;
    assert.strictEqual(prefs.sandbox, true);
    assert.strictEqual(prefs.contextIsolation, true);
    assert.strictEqual(prefs.nodeIntegration, false);
    assert.strictEqual(prefs.webSecurity, true);
    assert.strictEqual(prefs.allowRunningInsecureContent, false);
    assert.strictEqual('preload' in prefs, false, 'OAuth oynasida preload bo‘lmasligi kerak');
    assert.strictEqual(win.options.show, false);
    assert.strictEqual(win.options.modal, false);
    assert.strictEqual(win.menuBarHidden, true);
    assert.deepStrictEqual(win.loaded, ['https://www.instagram.com/oauth/authorize?client_id=1&state=abc']);
    win.emit('ready-to-show');
    assert.strictEqual(win.shown, true);

    // Boshqa domen redirect'i qabul qilinmaydi
    win.webContents.emit('will-navigate', { preventDefault() {} }, 'https://evil.example/instagram/callback?code=EVIL&state=abc');
    assert.strictEqual(win.destroyed, false);

    let prevented = false;
    win.webContents.emit(
      'will-redirect',
      { preventDefault() { prevented = true; } },
      'https://app.example/instagram/callback/?code=AUTH_CODE_1%23_&state=state-xyz',
    );
    const result = await promise;
    assert.strictEqual(prevented, true);
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.code, 'AUTH_CODE_1');
    assert.strictEqual(result.state, 'state-xyz');
    assert.strictEqual(win.destroyed, true);
  }

  // Foydalanuvchi ruxsat bermadi (access_denied)
  {
    const electron = createFakeElectron();
    const promise = runInstagramOAuthWindow({
      BrowserWindow: electron.FakeBrowserWindow,
      authorizeUrl: 'https://www.facebook.com/dialog/oauth?client_id=1',
      redirectUri: 'https://app.example/cb',
    });
    const win = electron.instances[0];
    let prevented = false;
    win.webContents.emit(
      'will-navigate',
      { preventDefault() { prevented = true; } },
      'https://app.example/cb?error=access_denied&error_description=User+denied&state=s1',
    );
    const result = await promise;
    assert.strictEqual(prevented, true);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.canceled, true);
    assert(/access_denied/.test(result.error));
    assert.strictEqual(win.destroyed, true);
  }

  // Boshqa OAuth xatosi
  {
    const electron = createFakeElectron();
    const promise = runInstagramOAuthWindow({
      BrowserWindow: electron.FakeBrowserWindow,
      authorizeUrl: 'https://www.instagram.com/oauth/authorize?client_id=1',
      redirectUri: 'https://app.example/cb',
    });
    const win = electron.instances[0];
    win.webContents.emit('will-redirect', {}, 'https://app.example/cb?error=invalid_request&error_description=Bad+request&state=s1');
    const result = await promise;
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.canceled, false);
    assert.strictEqual(result.error, 'Bad request');
  }

  // State bo'lsa ham code bo'lmasa xato
  {
    const electron = createFakeElectron();
    const promise = runInstagramOAuthWindow({
      BrowserWindow: electron.FakeBrowserWindow,
      authorizeUrl: 'https://www.instagram.com/oauth/authorize?client_id=1',
      redirectUri: 'https://app.example/cb',
    });
    const win = electron.instances[0];
    win.webContents.emit('will-redirect', {}, 'https://app.example/cb?state=only-state');
    const result = await promise;
    assert.strictEqual(result.ok, false);
    assert(/authorization code/.test(result.error));
  }

  // Popup faqat HTTPS bo'lsa shu oynada ochiladi, qolganlari bloklanadi
  {
    const electron = createFakeElectron();
    const promise = runInstagramOAuthWindow({
      BrowserWindow: electron.FakeBrowserWindow,
      authorizeUrl: 'https://www.instagram.com/oauth/authorize?client_id=1',
      redirectUri: 'https://app.example/cb',
    });
    const win = electron.instances[0];
    const handler = win.webContents.windowOpenHandler;
    assert.strictEqual(typeof handler, 'function');
    assert.deepStrictEqual(handler({ url: 'https://www.facebook.com/login/device-based/regular/login/' }), { action: 'deny' });
    assert.strictEqual(win.loaded[1], 'https://www.facebook.com/login/device-based/regular/login/');
    assert.deepStrictEqual(handler({ url: 'http://insecure.example/login' }), { action: 'deny' });
    assert.strictEqual(win.loaded.length, 2, 'HTTP popup yuklanmasligi kerak');
    assert.deepStrictEqual(handler({ url: 'javascript:alert(1)' }), { action: 'deny' });
    assert.strictEqual(win.loaded.length, 2);
    win.webContents.emit('did-navigate', {}, 'http://insecure.example/');
    const result = await promise;
    assert.strictEqual(result.ok, false);
    assert(/ruxsat etilmagan/.test(result.error));
  }

  // Oyna foydalanuvchi tomonidan yopilishi
  {
    const electron = createFakeElectron();
    const promise = runInstagramOAuthWindow({
      BrowserWindow: electron.FakeBrowserWindow,
      authorizeUrl: 'https://www.instagram.com/oauth/authorize?client_id=1',
      redirectUri: 'https://app.example/cb',
    });
    const win = electron.instances[0];
    win.emit('closed');
    const result = await promise;
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.canceled, true);
  }

  // Parent berilganda modal oyna
  {
    const electron = createFakeElectron();
    const parent = { isDestroyed: () => false };
    const promise = runInstagramOAuthWindow({
      BrowserWindow: electron.FakeBrowserWindow,
      parent,
      authorizeUrl: 'https://www.instagram.com/oauth/authorize?client_id=1',
      redirectUri: 'https://app.example/cb',
    });
    const win = electron.instances[0];
    assert.strictEqual(win.options.parent, parent);
    assert.strictEqual(win.options.modal, true);
    win.emit('closed');
    await promise;
  }

  // Vaqt chegarasi
  {
    const electron = createFakeElectron();
    const keepAlive = setTimeout(() => {}, 1000);
    try {
      const result = await runInstagramOAuthWindow({
        BrowserWindow: electron.FakeBrowserWindow,
        authorizeUrl: 'https://www.instagram.com/oauth/authorize?client_id=1',
        redirectUri: 'https://app.example/cb',
        timeoutMs: 25,
      });
      assert.strictEqual(result.ok, false);
      assert(/vaqti tugadi/.test(result.error));
      assert.strictEqual(electron.instances[0].destroyed, true);
    } finally {
      clearTimeout(keepAlive);
    }
  }

  console.log('instagram-oauth: OK');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });

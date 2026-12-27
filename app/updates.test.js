const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const rendererSource = fs.readFileSync(path.join(__dirname, 'renderer', 'app.js'), 'utf8');
const activityCss = fs.readFileSync(path.join(__dirname, 'renderer', 'activity.css'), 'utf8');

function createRendererHarness() {
  const elements = new Map();
  for (const selector of [
    '#changelogVerChip',
    '#changelogItemsContainer',
    '#updateHeroSubtitle',
  ]) {
    elements.set(selector, { textContent: '', innerHTML: '' });
  }

  const document = {
    querySelector: (selector) => elements.get(selector) || null,
    querySelectorAll: () => [],
    createElement: () => ({}),
  };
  const window = { addEventListener() {}, desktopAPI: {} };
  const context = {
    window,
    document,
    console,
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: () => 1,
    clearTimeout() {},
  };
  vm.createContext(context);
  vm.runInContext(rendererSource, context, { filename: 'app/renderer/app.js' });
  return { context, elements };
}

// The Activity panel must not use an ID selector to override .view-panel's
// default display:none. Otherwise every navigation item is covered by Activity.
assert(!/#view-activity\s*\{[^}]*display\s*:\s*flex/.test(activityCss),
  'Activity base rule must not force display:flex over other views');
assert(/#view-activity\.active\s*\{[^}]*display\s*:\s*flex/.test(activityCss),
  'Activity should be displayed only when its own view is active');

const { context, elements } = createRendererHarness();

context.renderUpdateChangelog({
  hasUpdate: true,
  currentVersion: '3.4.3',
  latestVersion: '9.9.9',
  changelog: ['<img src=x onerror=alert(1)>', 'Yangilik'],
});
assert.strictEqual(elements.get('#changelogVerChip').textContent, 'v9.9.9 Yangiliklari');
const changelogHtml = elements.get('#changelogItemsContainer').innerHTML;
assert(changelogHtml.includes('&lt;img src=x onerror=alert(1)&gt;'),
  'Changelog text must be HTML escaped');
assert(!changelogHtml.includes('<img src=x'), 'Changelog must not inject raw HTML');
assert(changelogHtml.includes('Yangilik'), 'Changelog entries should be rendered');

context.renderUpdateChangelog({ hasUpdate: false, currentVersion: '3.4.3', changelog: [] });
assert(elements.get('#changelogItemsContainer').innerHTML.includes('yangiliklar ro\'yxati berilmagan'),
  'Missing changelog should have an explicit fallback');

context.renderUpdateHero({
  hasUpdate: true,
  currentVersion: '3.4.3',
  latestVersion: '9.9.9',
  releaseName: 'Test release',
  releaseDate: '2026-01-01',
  assetSize: '1 MB',
});
const heroText = elements.get('#updateHeroSubtitle').textContent;
assert(heroText.includes('Joriy versiya: v3.4.3'));
assert(heroText.includes('Yangi versiya: v9.9.9'));
assert(heroText.includes('Chiqqan sana: 2026-01-01'));
assert(heroText.includes('Hajmi: 1 MB'));

let toastCount = 0;
let chimeCount = 0;
let toastAction = null;
let navigationCount = 0;
context.showToast = (text, type, onClick) => {
  toastCount += 1;
  toastAction = onClick;
};
context.playChimeSound = () => { chimeCount += 1; };
context.switchView = (view) => {
  navigationCount += 1;
  vm.runInContext(`state.activeView = ${JSON.stringify(view)}`, context);
};
vm.runInContext("state.activeView = 'overview'", context);
context.notifyUpdate({ hasUpdate: true, latestVersion: '9.9.9' }, false);
assert.strictEqual(toastCount, 1, 'Background checks must notify once per version');
assert.strictEqual(chimeCount, 1, 'Background chime must be deduplicated too');
assert.strictEqual(navigationCount, 1, 'A new update must open the Updates view');
assert.strictEqual(vm.runInContext('state.activeView', context), 'updates');
context.notifyUpdate({ hasUpdate: true, latestVersion: '9.9.9' }, false);
assert.strictEqual(toastCount, 1, 'Duplicate background checks must stay silent');
assert.strictEqual(navigationCount, 1, 'Duplicate background checks must not navigate again');
assert.strictEqual(typeof toastAction, 'function', 'Update toast must have an action');
vm.runInContext("state.activeView = 'overview'", context);
toastAction();
assert.strictEqual(navigationCount, 2, 'Clicking the update toast must open Updates');
assert.strictEqual(vm.runInContext('state.activeView', context), 'updates');
context.notifyUpdate({ hasUpdate: true, latestVersion: '9.9.9' }, true);
assert.strictEqual(toastCount, 2, 'Manual checks may force update feedback');
assert.strictEqual(chimeCount, 2);

// NSIS helper regressions: bo'sh joie'li install yo'li va kutilgan versiyani check qilish.
const helperSource = fs.readFileSync(path.join(root, 'app', 'update-helper.ps1'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'app', 'main.js'), 'utf8');
assert(helperSource.includes('GetFullPath($config.installDir)'), "NSIS install yo'li to'liq Windows path ga normalizatsiya qilinadi");
assert(/' \/D=' \+ \$installDir\s/.test(helperSource) && !helperSource.includes('/D="'), 'NSIS /D tirnoqsiz va oxirida beriladi');
assert(helperSource.indexOf('run-sidecar.ps1') > 0 && helperSource.indexOf('run-sidecar.ps1') < helperSource.indexOf('Process]::Start('), "Eski qo'ng'iroq xizmati o'rnatishdan oldin to'xtatiladi");
assert(helperSource.includes('/currentuser'), "O'rnatish rejimi aniq beriladi");
assert(helperSource.includes('expectedVersion'), 'helper kutilgan update versiyani tekshiradi');
assert(mainSource.includes('expectedVersion: String(pendingUpdate.version'), 'main updater config expectedVersion uzatadi');

// O'rnatishdan oldin hash qayta tekshiriladi, eski versiya taklif qilinmaydi, sinov (soxta) yangilanish yo'q
const apply = mainSource.slice(mainSource.indexOf("trustedIpcMain.handle('updater:apply'"));
assert(apply.indexOf('verifyFileSha256') < apply.indexOf('spawn(') && apply.indexOf('updateBusyReason') < apply.indexOf('stopBotAndWait'));
assert(/isNewerVersion\(manifest\.latestVersion, app\.getVersion\(\)\)/.test(mainSource));
assert(!/simulate/i.test(rendererSource) && !/simulate/i.test(mainSource));
assert(/createUpdateWatch\(/.test(mainSource) && mainSource.includes('updateWatch.start()'));

// Bitta bosish: yuklash -> o'rnatish; band bo'lsa so'raydi; xatoda tugma qaytadi
(async () => {
  const make = () => ({ textContent: '', innerHTML: '', className: '', style: {}, dataset: {}, prepend() {}, setAttribute() {}, appendChild() {}, disabled: false });
  for (const id of ['#btnStartUpdateDownload', '#btnApplyUpdateRestart', '#updateDownloadBox', '#updateProgressLabel', '#updateProgressPercent', '#updateProgressBarFill', '#updateTransferMeta',
    '#updateStateBadge', '#tbUpdateAlertChip', '#tbUpdateVerText', '#navUpdateBadge', '#btnOpenReleasesPage', '#currentVerBadge', '#tbVersion', '#btnCheckUpdatesNow']) elements.set(id, make());
  const $ = (id) => elements.get(id);
  const calls = [];
  const info = { ok: true, hasUpdate: true, updateConfigured: true, currentVersion: '4.5.0', latestVersion: '9.9.9', changelog: ['a'], assetBytes: 10485760 };
  let download = { ok: true }; let applied = { ok: false, busy: true, error: 'Agent vazifa bajarmoqda.' };
  context.desktopAPI = context.window.desktopAPI = {
    checkUpdate: async () => info,
    downloadUpdate: async () => { calls.push('download'); return download; },
    applyUpdate: async (o) => { calls.push(`apply:${o.force}`); return applied; },
  };
  await context.checkUpdatesAndRender(true);
  assert.strictEqual($('#btnStartUpdateDownload').style.display, 'inline-flex');
  assert.strictEqual($('#navUpdateBadge').style.display, 'inline-block');
  assert($('#btnStartUpdateDownload').textContent.includes('v9.9.9'));

  download = { ok: false, error: 'Internet uzildi.' };
  await context.startUpdate();
  assert.deepStrictEqual(calls, ['download']);
  assert.strictEqual($('#btnStartUpdateDownload').style.display, 'inline-flex', 'xatodan keyin tugma qaytadi');
  assert.strictEqual($('#updateProgressLabel').textContent, 'Internet uzildi.');

  download = { ok: true };
  await context.startUpdate();
  assert.deepStrictEqual(calls.slice(1), ['download', 'apply:false'], "bitta bosishda yuklab o'rnatadi");
  assert(/to'xtaydi/.test($('#updateProgressLabel').textContent));
  assert.strictEqual($('#btnApplyUpdateRestart').dataset.force, '1');
  await context.checkUpdatesAndRender(true);
  assert.strictEqual($('#btnStartUpdateDownload').style.display, 'none', 'tayyor paket ustiga ikkinchi tugma chiqmaydi');

  applied = { ok: true, message: "O'rnatilmoqda." };
  await context.installUpdate(true);
  assert.strictEqual(calls.at(-1), 'apply:true');
  await context.startUpdate();
  assert.strictEqual(calls.at(-1), 'apply:true', "o'rnatish ketayotganda ikkinchi marta boshlanmaydi");
  assert(/MB\/s · taxminan 5 soniya/.test(context.updateMeta({ state: 'loading', received: 5242880, total: 10485760, speed: 1048576 })));
  console.log('updates.test.js: all assertions passed');
})().catch((e) => { console.error(e); process.exit(1); });

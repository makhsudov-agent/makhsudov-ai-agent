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
assert(elements.get('#changelogItemsContainer').innerHTML.includes('changelog manbada'),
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
assert(heroText.includes('Test release'));
assert(heroText.includes('Release sanasi: 2026-01-01'));
assert(heroText.includes('Hajmi: 1 MB'));

let toastCount = 0;
let chimeCount = 0;
context.showToast = () => { toastCount += 1; };
context.playChimeSound = () => { chimeCount += 1; };
context.notifyUpdate({ hasUpdate: true, latestVersion: '9.9.9' }, false);
context.notifyUpdate({ hasUpdate: true, latestVersion: '9.9.9' }, false);
assert.strictEqual(toastCount, 1, 'Background checks must notify once per version');
assert.strictEqual(chimeCount, 1, 'Background chime must be deduplicated too');
context.notifyUpdate({ hasUpdate: true, latestVersion: '9.9.9' }, true);
assert.strictEqual(toastCount, 2, 'Manual checks may force update feedback');
assert.strictEqual(chimeCount, 2);

console.log('updates.test.js: all assertions passed');

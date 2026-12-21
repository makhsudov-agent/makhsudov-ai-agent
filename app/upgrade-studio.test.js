const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function element(tag = 'div') {
  const node = {
    tagName: tag.toUpperCase(), children: [], parent: null, textContent: '', innerHTML: '', value: '',
    hidden: false, disabled: false, checked: false, dataset: {}, style: {}, className: '',
    scrollHeight: 0, clientHeight: 0, scrollTop: 0,
    append(...nodes) { for (const n of nodes) { n.parent = node; node.children.push(n); } node.scrollHeight = node.children.length * 100; },
    replaceChildren(...nodes) { node.children = []; node.append(...nodes); },
    querySelector(selector) {
      const cls = selector.startsWith('.') ? selector.slice(1) : '';
      const visit = (n) => {
        if (cls && String(n.className || '').split(/\s+/).includes(cls)) return n;
        for (const child of n.children || []) { const hit = visit(child); if (hit) return hit; }
        return null;
      };
      return visit(node);
    },
    addEventListener() {}, focus() {}, dispatchEvent() {},
    remove() { if (node.parent) node.parent.children = node.parent.children.filter((x) => x !== node); },
    get options() { return node.children; },
  };
  return node;
}
const textOf = (node) => `${node.textContent || ''} ${(node.children || []).map(textOf).join(' ')}`;
const flush = () => new Promise((resolve) => setImmediate(resolve));

async function run() {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    createElement(tag) { return element(tag); },
  };
  let statusResponse = {
    ok: true,
    owner: { configured: true, verified: true },
    engines: [{ id: 'fake', name: 'Fake AI', installed: true, ready: true }, { id: 'missing', name: 'Missing', installed: false, ready: false }],
    providers: [{ name: 'fake-provider', configured: true, skipped: false }],
    capabilities: { mcp: [{ tools: [{ name: 'studio_chat' }] }], plugins: [{ name: 'Demo' }], skills: [{ name: 'demo' }] },
    history: [],
  };
  let chatResponse = { ok: true, reply: 'answer' };
  const requests = [];
  const context = {
    window: {}, document, console, setImmediate, setTimeout, clearTimeout,
    escapeHtml: (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c])),
    showToast() {}, Event: class { constructor(type) { this.type = type; } },
    apiCall: async (endpoint, method = 'GET', body = null) => {
      requests.push({ endpoint, method, body });
      if (endpoint.startsWith('/api/upgrade-studio?') || endpoint === '/api/upgrade-studio') return statusResponse;
      if (endpoint === '/api/upgrade-studio/chat' || endpoint === '/api/upgrade-studio/run') return chatResponse;
      return { ok: true };
    },
  };
  vm.createContext(context);
  const source = fs.readFileSync(path.join(__dirname, 'renderer', 'upgrade-studio.js'), 'utf8');
  vm.runInContext(source, context);
  const studio = context.window.UpgradeStudio;
  assert(studio && typeof studio.send === 'function');
  assert(!source.includes('fetch('), 'renderer fetch ishlatmasligi kerak');
  assert(!source.includes('tools/call'), 'raw MCP tools/call rendererga berilmasligi kerak');
  assert(studio.esc('<script>x</script>').includes('&lt;script&gt;'));

  studio.init();
  await flush(); await flush();
  assert.strictEqual(elements.get('upgradeUnlocked').hidden, false);
  assert.strictEqual(elements.get('navUpgradeBtn').hidden, false);

  const input = elements.get('upgradeInput');
  input.value = '<img src=x onerror=alert(1)>';
  await studio.send();
  const chatRequest = requests.find((r) => r.endpoint === '/api/upgrade-studio/chat');
  assert.strictEqual(chatRequest.body.message, '<img src=x onerror=alert(1)>');
  assert(textOf(elements.get('upgradeChatLog')).includes('<img src=x onerror=alert(1)>'), 'matn textContent sifatida saqlanadi');
  assert(!textOf(elements.get('upgradeChatLog')).includes('<div class="upgrade-message"><img'), 'HTML execute qilinmaydi');

  chatResponse = { ok: true, reply: 'safe upgrade done' };
  elements.get('upgradeEngine').value = 'fake';
  input.value = 'safe upgrade';
  await studio.send(true);
  const safeRun = requests.find((r) => r.endpoint === '/api/upgrade-studio/run');
  assert(safeRun && safeRun.body.confirm === 'upgrade' && safeRun.body.allowEdits === false, 'safe upgrade separately run endpoint');

  chatResponse = { ok: false, error: 'sinov xatosi' };
  input.value = 'draft saqlanishi kerak';
  await studio.send();
  assert.strictEqual(input.value, 'draft saqlanishi kerak', 'xatoda draft qaytishi kerak');

  statusResponse = { ok: true, owner: { configured: true, verified: false }, engines: [], providers: [], capabilities: {}, history: [] };
  await studio.load();
  assert.strictEqual(elements.get('upgradeUnlocked').hidden, true);
  assert.strictEqual(elements.get('upgradeLocked').hidden, false);
  assert.strictEqual(studio.engineReady({ id: 'openbot', connected: true, reachable: true }), true);
  assert.strictEqual(studio.engineReady({ id: 'fake', installed: true, ready: false }), false);

  console.log('upgrade-studio.test.js: all assertions passed');
}
run().catch((error) => { console.error(error.stack || error); process.exit(1); });

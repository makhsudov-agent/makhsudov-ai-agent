const assert = require('assert');
const { isAllowedRoute } = require('./panel-proxy');
const { TOOLS } = require('../bot/mcp/server');

assert.strictEqual(isAllowedRoute('GET', '/api/upgrade-studio'), true);
assert.strictEqual(isAllowedRoute('GET', '/api/upgrade-studio?deep=1'), true);
for (const route of ['owner', 'chat', 'run', 'reset']) {
  assert.strictEqual(isAllowedRoute('POST', `/api/upgrade-studio/${route}`), true, route);
}
assert.strictEqual(isAllowedRoute('POST', '/api/upgrade-studio/chat/../run'), false);
assert.strictEqual(isAllowedRoute('POST', '/api/upgrade-studio/%2e%2e/run'), false);
assert.strictEqual(isAllowedRoute('GET', '/api/jarvis/mcp'), false, 'metadata-only MCP route remains outside desktop proxy');
assert.strictEqual(isAllowedRoute('POST', '/api/mcp/tools/call'), false, 'raw MCP execution is never exposed to renderer');

const names = new Set(TOOLS.map((t) => t.name));
for (const name of ['studio_holatin', 'studio_egani_boshqarish', 'studio_chat', 'studio_upgrade']) assert(names.has(name), name);
const upgrade = TOOLS.find((t) => t.name === 'studio_upgrade');
assert.deepStrictEqual(upgrade.inputSchema.required, ['message', 'engine', 'confirm']);
assert.strictEqual(upgrade.annotations.destructiveHint, true);

console.log('upgrade-studio-api.test.js: route and MCP assertions passed');

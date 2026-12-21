const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  createUpgradeStudio, discoverSkills, discoverPlugins, parseClaudeOutput,
} = require('../lib/upgrade-studio');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mk studio test '));
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(root, '.agents', 'skills', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(root, '.agents', 'skills', 'demo', 'SKILL.md'), '# Demo\n');
  fs.mkdirSync(path.join(root, '.vibe', 'plugins', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(root, '.vibe', 'plugins', 'demo', 'plugin.json'), JSON.stringify({ name: 'Demo Plugin', version: '1.0.0' }));

  const token = '123456789:AAabcdefghijklmnopqrstuvwxyz1234567890';
  const sent = [];
  const logs = [];
  const fetchImpl = async (url, options) => {
    sent.push({ url, body: JSON.parse(options.body) });
    return { ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) };
  };
  let clock = 1000000;
  const cfg = {
    ROOT: root, DATA_DIR: dataDir, PROJECTS_DIR: path.join(root, 'projects'),
    TOKEN: token, OWNER_ID: 42, API_BASE: 'https://api.telegram.org',
    PREFIX_ARGS: [], AGY_PREFIX_ARGS: [], FULL_PERMISSION_MODE: 'bypassPermissions',
    AI_ENGINE_EXTRA: JSON.stringify([{ id: 'fake', name: 'Fake AI', bins: ['fake-ai'] }]),
    AI_ENGINE_FAKE_BIN: process.execPath, AI_ENGINE_FAKE_READY: '1',
    AI_ENGINE_FAKE_ARGS: JSON.stringify(['-e', 'console.log(JSON.stringify({response:"fake:"+process.argv[1]}))', '{prompt}']),
  };
  const llm = {
    chat: async ({ history }) => ({ text: `answer:${history[history.length - 1].text}`, provider: 'fake-llm' }),
    describe: () => [{ name: 'fake-provider', configured: true, skipped: false }],
    available: () => ['fake-provider'],
  };
  const studio = createUpgradeStudio({
    cfg, llm, fetchImpl, now: () => clock,
    log: { info: (x) => logs.push(String(x)), warn: (x) => logs.push(String(x)) },
    getMcpTools: () => [{ name: 'fs_read_file', description: 'read', permissionLevel: 1 }],
  });

  let state = await studio.status();
  assert.strictEqual(state.owner.configured, true);
  assert.strictEqual(state.owner.verified, false);
  assert.deepStrictEqual(state.engines, []);
  assert.deepStrictEqual(state.history, []);
  assert.strictEqual((await studio.chat({ message: 'qulf' })).code, 'owner_required');

  const started = await studio.ownerAction({ action: 'start' });
  assert.strictEqual(started.ok, true);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].body.chat_id, 42);
  const code = sent[0].body.text.match(/Kod: (\d{6})/)[1];
  assert.strictEqual(JSON.stringify(started).includes(code), false);
  assert.strictEqual(logs.join('\n').includes(code), false);

  const wrong = code === '000000' ? '111111' : '000000';
  assert.strictEqual((await studio.ownerAction({ action: 'verify', code: wrong })).ok, false);
  const verified = await studio.ownerAction({ action: 'verify', code });
  assert.strictEqual(verified.ok, true);
  assert.strictEqual(verified.verified, true);

  state = await studio.status();
  assert.strictEqual(state.owner.verified, true);
  assert(state.engines.some((e) => e.id === 'fake' && e.installed && e.ready));
  assert.strictEqual(state.capabilities.skills.some((s) => s.id === 'demo'), true);
  assert.strictEqual(state.capabilities.plugins.some((p) => p.id === 'demo-plugin'), true);
  assert.strictEqual(JSON.stringify(state).includes(token), false);
  assert.strictEqual(JSON.stringify(state).includes(code), false);

  const chat = await studio.chat({ message: 'salom' });
  assert.strictEqual(chat.ok, true);
  assert.strictEqual(chat.reply, 'answer:salom');
  assert.strictEqual((await studio.status()).history.length, 2);

  const cliChat = await studio.chat({ message: 'cli test', engine: 'fake' });
  assert.strictEqual(cliChat.ok, true, cliChat.error);
  assert(cliChat.reply.includes('fake:') && cliChat.reply.includes('cli test'), cliChat.reply);
  assert(cliChat.reply.includes('# Demo'), 'SKILL.md konteksti engine promptiga qo\'shiladi');

  assert.strictEqual((await studio.run({ message: 'o\'zgartir', engine: 'fake' })).code, 'confirmation_required');
  const upgraded = await studio.run({ message: 'o\'zgartir', engine: 'fake', confirm: 'upgrade' });
  assert.strictEqual(upgraded.ok, true, upgraded.error);
  assert(upgraded.reply.includes('fake:') && upgraded.reply.includes('o\'zgartir'), upgraded.reply);

  const secretChat = await studio.chat({ message: `token ${token}` });
  assert.strictEqual(secretChat.ok, true);
  assert.strictEqual(secretChat.reply.includes(token), false, 'AI javobida token maskalanadi');
  assert.strictEqual(JSON.stringify(await studio.status()).includes(token), false, 'chat tarixi DTOda token chiqmaydi');

  assert.deepStrictEqual(discoverSkills(root).map((x) => x.id), ['demo']);
  assert.deepStrictEqual(discoverPlugins(root).map((x) => x.id), ['demo-plugin']);
  const parsed = parseClaudeOutput('{"type":"result","subtype":"success","result":"done"}\n', 0, '');
  assert.strictEqual(parsed.text, 'done');

  await studio.ownerAction({ action: 'lock' });
  state = await studio.status();
  assert.strictEqual(state.owner.verified, false);
  assert.deepStrictEqual(state.history, []);
  assert.deepStrictEqual(state.engines, []);

  await studio.ownerAction({ action: 'start' });
  clock += 5 * 60 * 1000 + 1;
  const expired = await studio.ownerAction({ action: 'verify', code });
  assert.strictEqual(expired.code, 'challenge_expired');

  fs.rmSync(root, { recursive: true, force: true });
  console.log('OK Upgrade Studio owner/chat/engine/capability tests');
}

main().catch((error) => { console.error(error); process.exit(1); });

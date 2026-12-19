'use strict';
const assert = require('assert');
const E = require('../lib/engines');

const results = [];
async function test(name, fn) {
  try { await fn(); results.push([name, true]); console.log('OK   ' + name); }
  catch (e) { results.push([name, false]); console.log('XATO ' + name + '\n     -> ' + e.stack); }
}

(async () => {
  await test('Built-in engine registry va custom engine', () => {
    assert(E.getEngine('codex'));
    assert(E.getEngine('gemini'));
    assert(E.listEngineIds().includes('codex'));
    const cfg = { AI_ENGINE_EXTRA: JSON.stringify([{ id: 'fake', name: 'Fake AI', bins: ['fake-ai'] }]) };
    assert(E.getEngine('fake', cfg));
  });

  await test('Custom binary yo\'li va readiness override', () => {
    const def = E.getEngine('fake', { AI_ENGINE_EXTRA: JSON.stringify([{ id: 'fake', name: 'Fake AI', bins: ['fake-ai'] }]) });
    const cfg = { AI_ENGINE_FAKE_BIN: process.execPath };
    assert.strictEqual(E.findEngineBin(def, cfg), process.execPath);
    assert.strictEqual(E.syncReady(def, cfg), true);
    assert.strictEqual(E.syncReady(def, { ...cfg, AI_ENGINE_FAKE_READY: '0' }), false);
  });

  await test('Default va custom argument shablonlari', () => {
    const def = E.getEngine('codex');
    assert.deepStrictEqual(E.buildArgs(def, { cfg: {}, job: { kind: 'task' }, mode: 'safe', prompt: 'salom' }), ['-p', 'salom']);
    const custom = E.getEngine('fake', { AI_ENGINE_EXTRA: JSON.stringify([{ id: 'fake', name: 'Fake AI', bins: ['fake-ai'] }]) });
    const args = E.buildArgs(custom, { cfg: { AI_ENGINE_FAKE_ARGS: '["--prompt","{prompt}","--json"]' }, job: { kind: 'task' }, mode: 'safe', prompt: 'test' });
    assert.deepStrictEqual(args, ['--prompt', 'test', '--json']);
  });

  await test('Prompt va output parser JSON/plain/error', () => {
    const def = E.getEngine('codex');
    const prompt = E.buildPrompt(def, { root: '/tmp', job: { kind: 'task' }, base: 'BAZA' });
    assert(prompt.includes('OpenAI Codex') && prompt.includes('BAZA'));
    const json = E.toResult(def, JSON.stringify({ response: 'javob', usage: { input_tokens: 3 } }), 0);
    assert.strictEqual(json.is_error, false);
    assert.strictEqual(json.result, 'javob');
    assert.strictEqual(json.usage.input_tokens, 3);
    const plain = E.toResult(def, 'oddiy matn', 0);
    assert.strictEqual(plain.result, 'oddiy matn');
    const bad = E.toResult(def, 'xato', 2);
    assert.strictEqual(bad.is_error, true);
  });

  await test('Avto detekt va keying engine', () => {
    const cfg = {
      AI_ENGINE_EXTRA: JSON.stringify([
        { id: 'fake1', name: 'Fake One', bins: ['fake-one'] },
        { id: 'fake2', name: 'Fake Two', bins: ['fake-two'] },
      ]),
      AI_ENGINE_FAKE1_BIN: process.execPath,
      AI_ENGINE_FAKE2_BIN: process.execPath,
    };
    const list = E.detectEngines(cfg);
    assert(list.some((d) => d.id === 'fake1' && d.ready === true));
    assert(list.some((d) => d.id === 'fake2' && d.ready === true));
    const next = E.nextEngine(cfg, 'fake1');
    assert(next && next.id === 'fake2');
  });

  const failed = results.filter(([, ok]) => !ok);
  console.log(`\nNATIJA: ${results.length - failed.length}/${results.length} o'tdi`);
  if (failed.length) process.exitCode = 1;
})();

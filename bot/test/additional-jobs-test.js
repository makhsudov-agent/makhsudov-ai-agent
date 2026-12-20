'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
// Kompyuterda haqiqiy OpenBot ochiq bo'lsa ham avto rejim sinovlari unga o'tmasin
process.env.OPENBOT_AUTOMATION_DIR = path.join(os.tmpdir(), `mk-test-openbot-yoq-${process.pid}`);
const { Jobs } = require('../lib/jobs');
const E = require('../lib/engines');

function bareJobs(cfg, engine = 'auto') {
  const j = Object.create(Jobs.prototype);
  j.cfg = cfg;
  j.gateway = { engine: () => engine };
  j.guide = null;
  j.emit = () => {};
  j._line = () => {};
  return j;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'additional-jobs-'));
  try {
    const script = path.join(dir, 'fake-engine.js');
    fs.writeFileSync(script, "console.log(JSON.stringify({response:'fake javob',usage:{input_tokens:1}}));");
    const cfg = {
      ROOT: dir,
      AI_ENGINE_EXTRA: JSON.stringify([{ id: 'fake', name: 'Fake AI', bins: ['fake-ai'] }]),
      AI_ENGINE_FAKE_BIN: process.execPath,
      AI_ENGINE_FAKE_ARGS: JSON.stringify([script, '{prompt}']),
      HEARTBEAT_MS: 50,
      RAW_LOG: '',
    };

    const selected = bareJobs(cfg, 'fake')._pickAdditionalEngine({});
    assert(selected && selected.id === 'fake', 'tanlangan custom engine topilmadi');
    const automatic = bareJobs(cfg, 'auto')._pickAdditionalEngine({});
    assert(automatic && automatic.id === 'fake', 'auto rejim custom engine topilmadi');

    const j = bareJobs(cfg, 'fake');
    let captured = null;
    const done = new Promise((resolve) => {
      j._finish = (job, args) => { captured = args; return Promise.resolve().then(resolve); };
    });
    const job = { kind: 'chat', source: 'text', text: 'salom', memory: '', attachments: [], agents: { kibriddin: {} } };
    j._runAdditional(selected, job, 'safe', 5000, () => {});
    await done;
    assert(captured && captured.result, 'engine natijasi olindi');
    assert.strictEqual(captured.result.is_error, false, JSON.stringify(captured));
    assert.strictEqual(captured.result.result, 'fake javob');
    assert.strictEqual(captured.result.engine, 'fake');
    console.log('OK additional engine selection + process + result');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });

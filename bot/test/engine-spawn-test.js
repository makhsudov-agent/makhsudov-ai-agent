const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const A = require('../lib/antigravity');

function runChild(bin, args, input = '') {
  return new Promise((resolve, reject) => {
    const child = A.spawnEngine(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
    child.stdin.end(input);
  });
}

async function testWindowsShims() {
  if (process.platform !== 'win32') return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mk engine spawn '));
  try {
    const script = path.join(root, 'fake engine.js');
    fs.writeFileSync(script, "let input='';process.stdin.on('data',d=>input+=d);process.stdin.on('end',()=>{console.log(JSON.stringify({args:process.argv.slice(2),stdin:input}));process.exit(7)});");
    const args = ['plain', 'two words', 'a&b', 'quote"\'', '%PATH%', '!PATH!', '<x>', '(x)', '', 'end' + path.sep];
    const input = 'hello stdin\n';

    // npm-style .cmd: targetini bevosita Node bilan ochish argumentlarni o'zgartirmaydi.
    const cmd = path.join(root, 'fake engine.cmd');
    fs.writeFileSync(cmd, '@echo off\r\nnode "' + script + '" %*\r\n');
    const cmdResult = await runChild(cmd, args, input);
    assert.strictEqual(cmdResult.code, 7, cmdResult.stderr);
    const cmdJson = JSON.parse(cmdResult.stdout);
    assert.deepStrictEqual(cmdJson.args, args);
    assert.strictEqual(cmdJson.stdin, input);

    // PowerShell shim: JSON splatting, stdin va nonzero exit code.
    const ps1 = path.join(root, 'fake engine.ps1');
    fs.writeFileSync(ps1, "param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Remaining)\n$stdin = [Console]::In.ReadToEnd()\n[PSCustomObject]@{ args = @($Remaining); stdin = $stdin } | ConvertTo-Json -Compress\nexit 7\n");
    const psResult = await runChild(ps1, args, input);
    assert.strictEqual(psResult.code, 7, psResult.stderr);
    const psJson = JSON.parse(psResult.stdout);
    assert.deepStrictEqual(psJson.args, args);
    assert.strictEqual(psJson.stdin, input);

    // Tanib bo'lmagan batch shim ham command in'ektsiyasidan himoyalangan.
    const fallbackCmd = path.join(root, 'unknown.cmd');
    fs.writeFileSync(fallbackCmd, '@echo off\r\necho %*\r\n');
    const marker = path.join(root, 'injected.txt');
    const fallback = await runChild(fallbackCmd, ['safe', '& echo INJECTED > "' + marker + '" &', '%PATH%', '!PATH!']);
    assert.strictEqual(fallback.code, 0, fallback.stderr);
    assert.strictEqual(fs.existsSync(marker), false, 'cmd argumenti boshqa commandga aylanmasligi kerak');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

async function testStatusCommands() {
  if (process.platform !== 'win32') return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mk engine status '));
  const keyNames = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'];
  const savedKeys = {};
  const savedFakeStatus = process.env.FAKE_STATUS_CODE;
  try {
    for (const key of keyNames) { savedKeys[key] = process.env[key]; delete process.env[key]; }
    const script = path.join(root, 'status engine.js');
    fs.writeFileSync(script, "const args=process.argv.slice(2);const ok=(args[0]==='auth'&&args[1]==='status')||(args[0]==='login'&&args.includes('--status')&&!args.includes('--no-browser'));process.exit(ok?Number(process.env.FAKE_STATUS_CODE||0):99);");
    const cmd = path.join(root, 'status engine.cmd');
    fs.writeFileSync(cmd, '@echo off\r\nnode "' + script + '" %*\r\n');
    process.env.FAKE_STATUS_CODE = '0';
    assert.strictEqual(await A.checkClaudeReady({ CLAUDE_BIN: cmd }), true);
    assert.strictEqual(await A.checkAgyReady({ AGY_BIN: cmd }), true);
    process.env.FAKE_STATUS_CODE = '1';
    assert.strictEqual(await A.checkClaudeReady({ CLAUDE_BIN: cmd }), false);
    assert.strictEqual(await A.checkAgyReady({ AGY_BIN: cmd }), false);
  } finally {
    for (const key of keyNames) {
      if (savedKeys[key] === undefined) delete process.env[key]; else process.env[key] = savedKeys[key];
    }
    if (savedFakeStatus === undefined) delete process.env.FAKE_STATUS_CODE; else process.env.FAKE_STATUS_CODE = savedFakeStatus;
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function testDetection() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mk engine detection '));
  try {
    const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
    const claude = path.join(root, exe);
    fs.writeFileSync(claude, 'fake');
    assert.strictEqual(A.findClaude({ CLAUDE_DIR: root }), claude);
    const agyExe = process.platform === 'win32' ? 'agy.exe' : 'agy';
    const agy = path.join(root, agyExe);
    fs.writeFileSync(agy, 'fake');
    assert.strictEqual(A.findAgyBin({ AGY_DIR: root }), agy);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

(async () => {
  testDetection();
  await testWindowsShims();
  await testStatusCommands();
  console.log('OK engine detection/spawn/status tests');
})().catch((error) => { console.error(error); process.exit(1); });

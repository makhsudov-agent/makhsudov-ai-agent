'use strict';
/**
 * JARVIS v3.0 — COMPREHENSIVE TEST SUITE
 * Verifies all 10 core components of the Master System Instructions.
 */

const assert = require('assert');
const path = require('path');
const fs = require('fs');

const {
  JarvisCore,
  getJarvis,
  JARVIS_IDENTITY,
  KNOWLEDGE_CATEGORIES,
  TASK_STATES,
  SECURITY_LEVELS,
} = require('../lib/jarvis');

async function runJarvisTests() {
  console.log('🧪 JARVIS v3.0 Master Verification Suite boshlandi...\n');
  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      passed++;
      console.log(`  ✅ [PASS] ${name}`);
    } catch (err) {
      failed++;
      console.error(`  ❌ [FAIL] ${name}:`, err.message);
    }
  }

  async function asyncTest(name, fn) {
    try {
      await fn();
      passed++;
      console.log(`  ✅ [PASS] ${name}`);
    } catch (err) {
      failed++;
      console.error(`  ❌ [FAIL] ${name}:`, err.message);
    }
  }

  const testDir = path.resolve(__dirname, '../data/test_jarvis');
  fs.mkdirSync(testDir, { recursive: true });

  const jarvis = new JarvisCore({
    dataDir: testDir,
    projectsDir: path.join(testDir, 'projects'),
    log: { info: () => {}, warn: () => {}, error: () => {} },
  });

  // 1. Identity & System Prompts
  test('1. Identity: Shaxsiyat va tillar tekshiruvi', () => {
    assert.strictEqual(jarvis.identity.name, 'JARVIS');
    assert.strictEqual(jarvis.identity.version, '3.0.0');
    assert.strictEqual(jarvis.identity.languages.default, 'uz');
    const uzPrompt = jarvis.getSystemPrompt('uz');
    assert(uzPrompt.includes(require('../lib/settings').ownerName()), 'Prompt egasining ismini o\'z ichiga olishi kerak');
    assert(uzPrompt.includes('Clean Code va SOLID'), 'SOLID tamoyillari bo\'lishi kerak');
  });

  // 2. 4-Level Security
  test('2. Security: Level 1-4 Ruxsatlar va Sanitizatsiya', () => {
    const sec = jarvis.security;
    assert.strictEqual(sec.currentMaxLevel, SECURITY_LEVELS.LEVEL_2_REVERSIBLE);
    assert.strictEqual(sec.isAuthorized(SECURITY_LEVELS.LEVEL_1_READONLY), true);
    assert.strictEqual(sec.isAuthorized(SECURITY_LEVELS.LEVEL_2_REVERSIBLE), true);
    assert.strictEqual(sec.isAuthorized(SECURITY_LEVELS.LEVEL_3_CONSEQUENTIAL), false);

    assert.throws(() => {
      sec.assertAuthorized('Delete DB', SECURITY_LEVELS.LEVEL_4_DESTRUCTIVE);
    }, /XAVFSIZLIK TO'SIG'I/);

    sec.setCurrentMaxLevel(SECURITY_LEVELS.LEVEL_4_DESTRUCTIVE, 'Test ruxsati');
    assert.strictEqual(sec.isAuthorized(SECURITY_LEVELS.LEVEL_4_DESTRUCTIVE), true);

    const clean = sec.sanitizeExternalInput('test\u0000string\u0007');
    assert.strictEqual(clean, 'teststring');
  });

  // 3. 4-Tier Memory System
  test('3. Memory: 4-Qatlamli Xotira va Qidiruv', () => {
    const mem = jarvis.memory;
    // Tier A
    const profile = mem.getUserProfile();
    assert(profile.owner && typeof profile.owner === 'string', 'egasining ismi');

    // Tier B
    mem.setProjectMemory('Kalkulyator', { techStack: ['Node.js', 'HTML5'] });
    const p = mem.getProjectMemory('kalkulyator');
    assert.strictEqual(p.name, 'Kalkulyator');
    mem.recordProjectTask('Kalkulyator', 'Dizayn yaratish', 'COMPLETED');
    assert.strictEqual(p.completedTasks.length, 1);

    // Tier C
    mem.addKnowledge({
      concept: 'SOLID Tamoyillari',
      bestPractice: 'Har bir sinf faqat bitta mas\'uliyatga ega bo\'lishi shart (SRP)',
      explanation: 'Clean architecture asosi',
    });
    const found = mem.searchKnowledge('SOLID');
    assert(found.length > 0);
    assert(found[0].bestPractice.includes('SRP'));

    // Tier D
    const inter = mem.recordInteraction({ instruction: 'Har doim test yozing', decision: 'Qabul qilindi' });
    assert(inter.id.startsWith('inter_'));
  });

  // 4. Autonomous Learning Engine
  await asyncTest('4. Learning: 10-bosqichli avtonom o\'rganish va 5 toifa', async () => {
    const le = jarvis.learning;
    const res = await le.runLearningCycle({
      topic: 'FastAPI Dependency Injection',
      gapDescription: 'DI container arxitekturasini o\'rganish',
      testFn: async () => ({ success: true }),
    });

    assert(res.cycleId.startsWith('learn_'));
    assert.strictEqual(res.category, KNOWLEDGE_CATEGORIES.VERIFIED_KNOWLEDGE);
    assert.strictEqual(res.validated, true);

    const searchRes = le.search('FastAPI');
    assert(searchRes.length > 0);
    assert.strictEqual(searchRes[0].topic, 'FastAPI Dependency Injection');
  });

  // 5. Project Workspace Engine
  test('5. Workspace: Mustaqil loyiha muhiti va kontekst tiklash', () => {
    const ws = jarvis.workspace;
    const init = ws.initWorkspace('AlphaApp', {
      title: 'Alpha App',
      description: 'Avtonom biznes boshqaruv tizimi',
      techStack: ['Python', 'FastAPI', 'PostgreSQL'],
    });

    assert(fs.existsSync(path.join(init.workspaceDir, 'SPEC.md')));
    assert(fs.existsSync(path.join(init.workspaceDir, 'ARCHITECTURE.md')));
    assert(fs.existsSync(path.join(init.workspaceDir, 'DECISIONS.md')));
    assert(fs.existsSync(path.join(init.workspaceDir, 'ROADMAP.md')));
    assert(fs.existsSync(path.join(init.workspaceDir, 'TASKS.json')));

    const context = ws.retrieveContext('AlphaApp');
    assert.strictEqual(context.projectName, 'AlphaApp');
    assert.strictEqual(context.meta.title, 'Alpha App');
    assert(context.meta.techStack.includes('FastAPI'));
  });

  // 6. State Machine & Verification Gate
  await asyncTest('6. StateMachine: PENDING -> PLANNING -> IN_PROGRESS -> REVIEW -> COMPLETED', async () => {
    const sm = jarvis.stateMachine;
    const task = sm.createTask({ title: 'Microservice API yaratish' });
    assert.strictEqual(task.state, TASK_STATES.PENDING);

    sm.transition(task.id, TASK_STATES.PLANNING);
    assert.strictEqual(task.state, TASK_STATES.PLANNING);

    sm.transition(task.id, TASK_STATES.IN_PROGRESS);
    assert.strictEqual(task.state, TASK_STATES.IN_PROGRESS);

    // Verification Gate
    const verifyRes = await sm.verifyTask(task.id, async () => ({ success: true, testsPassed: 10 }));
    assert.strictEqual(verifyRes.success, true);
    assert.strictEqual(task.state, TASK_STATES.COMPLETED);
    assert.strictEqual(task.verificationResult.testsPassed, 10);
  });

  // 7. MCP Manager & Permissions
  await asyncTest('7. MCP Manager: Asboblar va Level nazorati', async () => {
    const mcp = jarvis.mcp;
    const tools = mcp.getToolsList();
    assert(tools.some((t) => t.name === 'fs_read_file'));
    assert(tools.some((t) => t.name === 'windows_status'));

    const res = await mcp.executeTool('windows_status', {}, { caller: 'TestRunner', currentPermissionLevel: 1 });
    assert.strictEqual(res.success, true);
    assert(res.result.platform);

    // Level check
    await assert.rejects(async () => {
      await mcp.executeTool('fs_write_file', { path: 'foo.txt', content: 'bar' }, { caller: 'Guest', currentPermissionLevel: 1 });
    }, /Xavfsizlik chegarasi/);
  });

  // 8. Research Engine
  await asyncTest('8. Research: Rasmiy manbalar va iqtiboslar tekshiruvi', async () => {
    const re = jarvis.research;
    assert.strictEqual(re.isAuthoritative('https://docs.python.org/3/'), true);
    assert.strictEqual(re.isAuthoritative('https://random-unverified-blog.xyz'), false);

    const rep = await re.conductResearch({
      objective: 'PostgreSQL JSONB indexing',
      sources: ['https://www.postgresql.org/docs/current/datatype-json.html'],
    });
    assert.strictEqual(rep.verified, true);
    assert.strictEqual(rep.sources[0].isOfficial, true);
  });

  // 9. Retrospective & Continuous Improvement
  test('9. Retrospective: Vazifa auditi va saboqlar', () => {
    const retro = jarvis.retrospective;
    const evaluation = retro.evaluateTask({
      taskId: 'job_42',
      title: 'Auth modulini refaktoring qilish',
      executionTimeMs: 12000,
      testPassRate: 1.0,
      errorCount: 0,
      lessonsLearned: ['JWT tokenlarni Redis orqali tezkor tekshirish yaxshi natija berdi'],
    });

    assert.strictEqual(evaluation.grade, 'A (Mukammal)');
    assert.strictEqual(evaluation.qualityScore, 100);

    const history = retro.getLessonsHistory(5);
    assert(history.length > 0);
    assert(history[0].lessonsLearned.length > 0);
  });

  // 10. Status & Facade Check
  test('10. JarvisCore: Umumiy tizim holati (Telemetry & Metrics)', () => {
    const st = jarvis.getStatus();
    assert.strictEqual(st.version, '3.0.0');
    assert(st.mcpToolsCount >= 4);
    assert.strictEqual(st.name, 'JARVIS');
  });

  // Clean test dir
  try {
    fs.rmSync(testDir, { recursive: true, force: true });
  } catch {}

  console.log(`\n========================================`);
  console.log(`🏁 TEST YAKUNI: Jami: ${passed + failed} | O'tdi: ${passed} | Xato: ${failed}`);
  console.log(`========================================\n`);

  if (failed > 0) process.exit(1);
}

runJarvisTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});

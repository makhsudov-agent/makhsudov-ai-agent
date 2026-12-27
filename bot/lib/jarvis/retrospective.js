'use strict';
/**
 * JARVIS — CONTINUOUS IMPROVEMENT & RETROSPECTIVE ENGINE
 * Master System Instructions Section 10
 */

const fs = require('fs');
const path = require('path');

class RetrospectiveEngine {
  constructor({ dataDir = path.resolve(__dirname, '../../data'), memorySystem = null, log = console } = {}) {
    this.dataDir = dataDir;
    this.lessonsFile = path.join(this.dataDir, 'lessons_learned.jsonl');
    this.memorySystem = memorySystem;
    this.log = log;
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  evaluateTask({ taskId, title, executionTimeMs, errorCount = 0, testPassRate = 1.0, mistakes = [], lessonsLearned = [] }) {
    let score = 100;
    if (errorCount > 0) score -= Math.min(40, errorCount * 15);
    const assessed = Number.isFinite(testPassRate);
    if (assessed && testPassRate < 1.0) score -= Math.round((1.0 - testPassRate) * 50);

    const evaluation = {
      taskId,
      title,
      timestamp: new Date().toISOString(),
      qualityScore: assessed ? Math.max(0, score) : null,
      grade: !assessed ? 'Tekshiruv tasdiqlanmagan' : score >= 90 ? 'A (Mukammal)' : score >= 75 ? 'B (Yaxshi)' : 'C (Yaxshilash zarur)',
      executionTimeMs,
      mistakes,
      lessonsLearned,
      missingKnowledgeIdentified: mistakes.length > 0,
    };

    try {
      fs.appendFileSync(this.lessonsFile, JSON.stringify(evaluation) + '\n', 'utf8');
    } catch (err) {
      this.log.error?.('RetrospectiveEngine save error:', err.message);
    }

    if (this.memorySystem && lessonsLearned.length > 0) {
      for (const lesson of lessonsLearned) {
        this.memorySystem.addKnowledge({
          concept: `Saboq: ${title}`,
          bestPractice: lesson,
          explanation: `Avtomatlashgan retrospektivadan olingan saboq (${taskId})`,
          source: 'retrospective_audit',
        });
      }
    }

    this.log.info?.(`[JARVIS Retrospective] ${title} · ${evaluation.grade}${assessed ? ` (${evaluation.qualityScore}/100)` : ''}`);
    return evaluation;
  }

  getLessonsHistory(limit = 30) {
    if (!fs.existsSync(this.lessonsFile)) return [];
    try {
      const lines = fs.readFileSync(this.lessonsFile, 'utf8').trim().split('\n');
      return lines.map((l) => JSON.parse(l)).reverse().slice(0, limit);
    } catch {
      return [];
    }
  }
}

module.exports = { RetrospectiveEngine };

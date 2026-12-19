'use strict';
/**
 * JARVIS — 4-TIER LONG-TERM MEMORY SYSTEM
 * Master System Instructions Section 4:
 * 
 * Tier A: User Profile
 * Tier B: Project Memory
 * Tier C: Knowledge Memory
 * Tier D: Interaction Memory
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class LongTermMemorySystem {
  constructor({ dataDir = path.resolve(__dirname, '../../data'), log = console } = {}) {
    this.dataDir = dataDir;
    this.memoryFile = path.join(this.dataDir, 'jarvis_memory.json');
    this.log = log;
    this.state = {
      userProfile: {
        owner: require('../settings').ownerName(),
        defaultLanguage: 'uz',
        supportedLanguages: ['uz', 'en', 'ru'],
        technicalLevel: 'Executive Leader / Lead Architect',
        learningStyle: 'Practical, Clean Code, High-Performance, Zero Slop',
        longTermObjectives: [
          'Full autonomous AI ecosystem development',
          'Production-ready engineering & automated software generation',
          'High efficiency, speed, and continuous intelligence growth',
        ],
        preferences: {
          codeQuality: 'SOLID, Modular, Highly Tested',
          uiStyle: 'Windows 11 Fluent, Mica, Glassmorphism, Micro-animations',
          terminal: 'Embedded, no black cmd windows, real-time streaming',
          securityMode: 'Default Safe (Level 1-2 auto, Level 3-4 explicit)',
        },
      },
      projectMemory: {},
      knowledgeMemory: [],
      interactionMemory: [],
    };
    this.init();
  }

  init() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      if (fs.existsSync(this.memoryFile)) {
        const raw = fs.readFileSync(this.memoryFile, 'utf8');
        const parsed = JSON.parse(raw);
        this.state = {
          userProfile: { ...this.state.userProfile, ...(parsed.userProfile || {}) },
          projectMemory: parsed.projectMemory || {},
          knowledgeMemory: Array.isArray(parsed.knowledgeMemory) ? parsed.knowledgeMemory : [],
          interactionMemory: Array.isArray(parsed.interactionMemory) ? parsed.interactionMemory : [],
        };
      } else {
        this.save();
      }
    } catch (err) {
      this.log.error?.('LongTermMemorySystem init error:', err.message);
    }
  }

  save() {
    try {
      fs.writeFileSync(this.memoryFile, JSON.stringify(this.state, null, 2), 'utf8');
    } catch (err) {
      this.log.error?.('LongTermMemorySystem save error:', err.message);
    }
  }

  generateId(prefix = 'mem') {
    return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  }

  // TIER A: USER PROFILE
  getUserProfile() { return this.state.userProfile; }
  updateUserProfile(updates = {}) {
    this.state.userProfile = { ...this.state.userProfile, ...updates, updatedAt: new Date().toISOString() };
    this.save();
    return this.state.userProfile;
  }

  // TIER B: PROJECT MEMORY
  getProjectMemory(projectName) {
    if (!projectName) return null;
    return this.state.projectMemory[projectName.toLowerCase().trim()] || null;
  }

  listProjects() {
    return Object.keys(this.state.projectMemory).map((key) => {
      const p = this.state.projectMemory[key];
      return {
        key,
        name: p.name || key,
        techStack: p.techStack || [],
        completedTasksCount: (p.completedTasks || []).length,
        pendingTasksCount: (p.pendingTasks || []).length,
        updatedAt: p.updatedAt,
      };
    });
  }

  setProjectMemory(projectName, projectData) {
    const key = projectName.toLowerCase().trim();
    const existing = this.state.projectMemory[key] || {};
    this.state.projectMemory[key] = {
      ...existing,
      ...projectData,
      name: projectData.name || existing.name || projectName,
      updatedAt: new Date().toISOString(),
    };
    this.save();
    return this.state.projectMemory[key];
  }

  recordProjectTask(projectName, task, status = 'COMPLETED') {
    const key = projectName.toLowerCase().trim();
    if (!this.state.projectMemory[key]) {
      this.setProjectMemory(projectName, {
        techStack: [],
        architectureDecisions: [],
        completedTasks: [],
        pendingTasks: [],
        bugsAndSolutions: [],
        createdAt: new Date().toISOString(),
      });
    }
    const proj = this.state.projectMemory[key];
    const entry = { id: this.generateId('task'), task, status, timestamp: new Date().toISOString() };

    if (status === 'COMPLETED') {
      proj.completedTasks = proj.completedTasks || [];
      proj.completedTasks.unshift(entry);
      if (proj.pendingTasks) proj.pendingTasks = proj.pendingTasks.filter((t) => t.task !== task);
    } else {
      proj.pendingTasks = proj.pendingTasks || [];
      proj.pendingTasks.unshift(entry);
    }
    proj.updatedAt = new Date().toISOString();
    this.save();
    return entry;
  }

  recordProjectBugSolution(projectName, bug, solution) {
    const key = projectName.toLowerCase().trim();
    if (!this.state.projectMemory[key]) this.setProjectMemory(projectName, {});
    const proj = this.state.projectMemory[key];
    proj.bugsAndSolutions = proj.bugsAndSolutions || [];
    const entry = { id: this.generateId('bug'), bug, solution, timestamp: new Date().toISOString() };
    proj.bugsAndSolutions.unshift(entry);
    this.save();
    return entry;
  }

  // TIER C: KNOWLEDGE MEMORY
  addKnowledge({ concept, pattern, bestPractice, explanation, source = 'verified' }) {
    const existing = this.state.knowledgeMemory.find(
      (k) => k.concept.toLowerCase().trim() === concept.toLowerCase().trim()
    );
    if (existing) {
      existing.pattern = pattern || existing.pattern;
      existing.bestPractice = bestPractice || existing.bestPractice;
      existing.explanation = explanation || existing.explanation;
      existing.source = source || existing.source;
      existing.updatedAt = new Date().toISOString();
      this.save();
      return existing;
    }

    const item = {
      id: this.generateId('know'),
      concept,
      pattern: pattern || '',
      bestPractice: bestPractice || '',
      explanation: explanation || '',
      source,
      createdAt: new Date().toISOString(),
    };
    this.state.knowledgeMemory.unshift(item);
    if (this.state.knowledgeMemory.length > 500) this.state.knowledgeMemory.pop();
    this.save();
    return item;
  }

  searchKnowledge(query) {
    if (!query) return this.state.knowledgeMemory.slice(0, 15);
    const q = query.toLowerCase().trim();
    return this.state.knowledgeMemory.filter(
      (k) =>
        k.concept.toLowerCase().includes(q) ||
        k.explanation.toLowerCase().includes(q) ||
        k.pattern.toLowerCase().includes(q)
    );
  }

  // TIER D: INTERACTION MEMORY
  recordInteraction({ instruction, decision, unresolved = null, context = '' }) {
    const item = {
      id: this.generateId('inter'),
      instruction: instruction || '',
      decision: decision || '',
      unresolved: unresolved || null,
      context: context || '',
      timestamp: new Date().toISOString(),
    };
    this.state.interactionMemory.unshift(item);
    if (this.state.interactionMemory.length > 300) this.state.interactionMemory.pop();
    this.save();
    return item;
  }

  getUnresolvedInteractions() {
    return this.state.interactionMemory.filter((i) => i.unresolved !== null && i.unresolved !== false);
  }

  deleteMemoryItem(id) {
    const kIdx = this.state.knowledgeMemory.findIndex((k) => k.id === id);
    if (kIdx !== -1) {
      this.state.knowledgeMemory.splice(kIdx, 1);
      this.save();
      return { success: true, tier: 'knowledge' };
    }
    const iIdx = this.state.interactionMemory.findIndex((i) => i.id === id);
    if (iIdx !== -1) {
      this.state.interactionMemory.splice(iIdx, 1);
      this.save();
      return { success: true, tier: 'interaction' };
    }
    return { success: false, reason: 'ID not found' };
  }

  getMemoryStats() {
    return {
      owner: this.state.userProfile.owner,
      projectsCount: Object.keys(this.state.projectMemory).length,
      knowledgeItemsCount: this.state.knowledgeMemory.length,
      interactionsCount: this.state.interactionMemory.length,
      unresolvedCount: this.getUnresolvedInteractions().length,
    };
  }
}

module.exports = {
  LongTermMemorySystem,
};

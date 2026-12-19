'use strict';
/**
 * JARVIS — UNIFIED AUTONOMOUS ENGINE FACADE
 * Master System Instructions v3.0
 */

const { JARVIS_IDENTITY, getSystemPrompt } = require('./identity');
const { AutonomousLearningEngine, KNOWLEDGE_CATEGORIES } = require('./learning');
const { LongTermMemorySystem } = require('./memory');
const { ProjectWorkspaceEngine } = require('./workspace');
const { TaskExecutionStateMachine, TASK_STATES } = require('./state_machine');
const { MCPManager } = require('./mcp');
const { SECURITY_LEVELS, SecurityLevelController } = require('./security_levels');
const { TechnicalResearchEngine } = require('./research');
const { RetrospectiveEngine } = require('./retrospective');

class JarvisCore {
  constructor(options = {}) {
    const dataDir = options.dataDir;
    const projectsDir = options.projectsDir;
    const log = options.log || console;

    this.identity = JARVIS_IDENTITY;
    this.log = log;

    this.security = new SecurityLevelController({
      defaultLevel: options.defaultSecurityLevel || SECURITY_LEVELS.LEVEL_2_REVERSIBLE,
      log,
    });

    this.memory = new LongTermMemorySystem({ dataDir, log });
    this.learning = new AutonomousLearningEngine({ dataDir, log });
    this.workspace = new ProjectWorkspaceEngine({ projectsDir, memorySystem: this.memory, log });
    this.stateMachine = new TaskExecutionStateMachine({ log });
    this.mcp = new MCPManager({ log });
    this.research = new TechnicalResearchEngine({ log });
    this.retrospective = new RetrospectiveEngine({ dataDir, memorySystem: this.memory, log });

    this.log.info?.(`[JARVIS] Tizim yadrosi v${this.identity.version} to'liq ishga tushdi.`);
  }

  getSystemPrompt(language = 'uz') {
    return getSystemPrompt(language);
  }

  getStatus() {
    return {
      version: this.identity.version,
      name: this.identity.name,
      title: this.identity.title,
      securityLevel: this.security.currentMaxLevel,
      memoryStats: this.memory.getMemoryStats(),
      knowledgeCount: this.learning.knowledge.length,
      activeTasks: this.stateMachine.getActiveTasks().length,
      mcpToolsCount: this.mcp.getToolsList().length,
    };
  }
}

let instance = null;
function getJarvis(options = {}) {
  if (!instance) {
    instance = new JarvisCore(options);
  }
  return instance;
}

module.exports = {
  JarvisCore,
  getJarvis,
  JARVIS_IDENTITY,
  KNOWLEDGE_CATEGORIES,
  TASK_STATES,
  SECURITY_LEVELS,
};

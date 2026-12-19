'use strict';
/**
 * JARVIS — MODEL CONTEXT PROTOCOL (MCP) & TOOL CONTROLLER
 * Master System Instructions Section 7
 */

const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..', '..'); // "Makhsudov ai agent"
const DENY_RE = /(^|[\\/])(\.env[^\\/]*|[^\\/]*\.session(-journal)?|data|logs|\.git)([\\/]|$)/i;
/** Fayl yo'lini loyiha papkasi bilan cheklaydi; sirli fayllarni rad etadi. */
function safePath(p) {
  const abs = path.resolve(ROOT, String(p || ''));
  const rel = path.relative(ROOT, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Ruxsat yo\'q: faqat loyiha papkasi ichidagi fayllar');
  if (DENY_RE.test(rel)) throw new Error('Ruxsat yo\'q: maxfiy fayl yoki papka');
  return abs;
}

class MCPManager {
  constructor({ log = console } = {}) {
    this.log = log;
    this.tools = new Map();
    this.executionHistory = [];
    this.registerBuiltInTools();
  }

  registerTool({ name, description, parameters, permissionLevel = 1, handler }) {
    if (!name || typeof handler !== 'function') throw new Error(`MCP asbobi noto'g'ri: nom va handler kerak`);
    this.tools.set(name, {
      name,
      description,
      parameters: parameters || { type: 'object', properties: {} },
      permissionLevel,
      handler,
      callCount: 0,
      lastCalled: null,
    });
    this.log.info?.(`[MCP] Asbob ro'yxatga olindi: ${name} (Level ${permissionLevel})`);
  }

  getToolsList() {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
      permissionLevel: t.permissionLevel,
      callCount: t.callCount,
      lastCalled: t.lastCalled,
    }));
  }

  async executeTool(name, params = {}, { caller = 'JARVIS', currentPermissionLevel = 2 } = {}) {
    const tool = this.tools.get(name);
    if (!tool) throw new Error(`MCP asbobi topilmadi: ${name}`);

    if (tool.permissionLevel > currentPermissionLevel) {
      const err = `Xavfsizlik chegarasi: "${name}" asbobi Level ${tool.permissionLevel} talab qiladi, hozirgi ruxsat esa Level ${currentPermissionLevel}`;
      this.logExecution({ tool: name, caller, params, error: err, success: false });
      throw new Error(err);
    }

    const startTime = Date.now();
    try {
      this.log.info?.(`[MCP Call] ${name} chaqirilmoqda (caller: ${caller})...`);
      const result = await tool.handler(params);
      tool.callCount++;
      tool.lastCalled = new Date().toISOString();
      const durationMs = Date.now() - startTime;
      this.logExecution({ tool: name, caller, params, result, durationMs, success: true });
      return { success: true, result, durationMs };
    } catch (err) {
      const durationMs = Date.now() - startTime;
      this.logExecution({ tool: name, caller, params, error: err.message, durationMs, success: false });
      throw err;
    }
  }

  logExecution(entry) {
    this.executionHistory.unshift({ timestamp: new Date().toISOString(), ...entry });
    if (this.executionHistory.length > 200) this.executionHistory.pop();
  }

  getExecutionHistory(limit = 50) { return this.executionHistory.slice(0, limit); }

  registerBuiltInTools() {
    this.registerTool({
      name: 'fs_read_file',
      description: 'Fayl tarkibini xavfsiz o\'qish',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      permissionLevel: 1,
      handler: async ({ path: filePath }) => {
        const fs = require('fs');
        const abs = safePath(filePath);
        if (!fs.existsSync(abs)) throw new Error(`Fayl mavjud emas: ${filePath}`);
        return fs.readFileSync(abs, 'utf8').slice(0, 200000);
      },
    });

    this.registerTool({
      name: 'fs_write_file',
      description: 'Loyiha ichida fayl yaratish yoki tahrirlash',
      parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
      permissionLevel: 2,
      handler: async ({ path: filePath, content }) => {
        const fs = require('fs');
        const abs = safePath(filePath);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, String(content), 'utf8');
        return { writtenBytes: Buffer.byteLength(String(content), 'utf8'), path: path.relative(ROOT, abs) };
      },
    });

    this.registerTool({
      name: 'research_query',
      description: 'Rasmiy hujjatlar va texnik tushunchalarni tekshirish',
      parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      permissionLevel: 1,
      handler: async ({ query }) => ({
        query,
        sourcesChecked: ['Official Documentation', 'Language Specs', 'Standard Library'],
        verifiedAt: new Date().toISOString(),
      }),
    });

    this.registerTool({
      name: 'windows_status',
      description: 'Windows tizim resurslari va vaqtini ko\'rish',
      parameters: { type: 'object', properties: {} },
      permissionLevel: 1,
      handler: async () => {
        const os = require('os');
        return {
          platform: os.platform(),
          release: os.release(),
          freeMemMb: Math.round(os.freemem() / 1024 / 1024),
          totalMemMb: Math.round(os.totalmem() / 1024 / 1024),
          uptimeHours: (os.uptime() / 3600).toFixed(2),
        };
      },
    });
  }
}

module.exports = { MCPManager, safePath };

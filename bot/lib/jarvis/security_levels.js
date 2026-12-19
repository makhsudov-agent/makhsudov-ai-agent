'use strict';
/**
 * JARVIS — 4-LEVEL SECURITY & PERMISSION ARCHITECTURE
 * Master System Instructions Section 11
 */

const SECURITY_LEVELS = {
  LEVEL_1_READONLY: 1,
  LEVEL_2_REVERSIBLE: 2,
  LEVEL_3_CONSEQUENTIAL: 3,
  LEVEL_4_DESTRUCTIVE: 4,
};

class SecurityLevelController {
  constructor({ defaultLevel = SECURITY_LEVELS.LEVEL_2_REVERSIBLE, log = console } = {}) {
    this.currentMaxLevel = defaultLevel;
    this.log = log;
    this.auditLog = [];
  }

  setCurrentMaxLevel(level, reason = '') {
    if (!Object.values(SECURITY_LEVELS).includes(level)) {
      throw new Error(`Noto'g'ri xavfsizlik darajasi: ${level}`);
    }
    const prev = this.currentMaxLevel;
    this.currentMaxLevel = level;
    this.log.info?.(`[Security] Ruxsat darajasi o'zgartirildi: Level ${prev} -> Level ${level}. Sabab: ${reason}`);
    this.audit({ action: 'SET_SECURITY_LEVEL', prev, next: level, reason });
  }

  isAuthorized(requiredLevel) {
    return requiredLevel <= this.currentMaxLevel;
  }

  assertAuthorized(actionName, requiredLevel) {
    if (!this.isAuthorized(requiredLevel)) {
      const msg = `[XAVFSIZLIK TO'SIG'I] "${actionName}" amali Level ${requiredLevel} talab qiladi, hozirgi ruxsat esa Level ${this.currentMaxLevel}. Egasining tasdig'i zarur.`;
      this.audit({ action: actionName, requiredLevel, currentLevel: this.currentMaxLevel, authorized: false });
      throw new Error(msg);
    }
    this.audit({ action: actionName, requiredLevel, currentLevel: this.currentMaxLevel, authorized: true });
    return true;
  }

  audit(entry) {
    this.auditLog.unshift({ timestamp: new Date().toISOString(), ...entry });
    if (this.auditLog.length > 500) this.auditLog.pop();
  }

  getAuditLog(limit = 50) {
    return this.auditLog.slice(0, limit);
  }

  sanitizeExternalInput(input) {
    if (typeof input !== 'string') return input;
    return input.replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F\u007F-\u009F]/g, '').trim();
  }
}

module.exports = {
  SECURITY_LEVELS,
  SecurityLevelController,
};

'use strict';
/**
 * JARVIS — TASK STATE MACHINE & EXECUTION CONTROLLER
 * Master System Instructions Section 6
 * PENDING ➔ PLANNING ➔ IN_PROGRESS ➔ REVIEW ➔ COMPLETED
 */

const crypto = require('crypto');

const TASK_STATES = {
  PENDING: 'PENDING',
  PLANNING: 'PLANNING',
  IN_PROGRESS: 'IN_PROGRESS',
  REVIEW: 'REVIEW',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
};

const ALLOWED_TRANSITIONS = {
  [TASK_STATES.PENDING]: [TASK_STATES.PLANNING, TASK_STATES.FAILED],
  [TASK_STATES.PLANNING]: [TASK_STATES.IN_PROGRESS, TASK_STATES.FAILED],
  [TASK_STATES.IN_PROGRESS]: [TASK_STATES.REVIEW, TASK_STATES.FAILED],
  [TASK_STATES.REVIEW]: [TASK_STATES.COMPLETED, TASK_STATES.IN_PROGRESS, TASK_STATES.FAILED],
  [TASK_STATES.COMPLETED]: [],
  [TASK_STATES.FAILED]: [TASK_STATES.PENDING, TASK_STATES.PLANNING],
};

class TaskExecutionStateMachine {
  constructor({ log = console } = {}) {
    this.log = log;
    this.activeTasks = new Map();
  }

  createTask({ title, description, project = null, metadata = {} }) {
    const taskId = 'task_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
    const task = {
      id: taskId,
      title,
      description,
      project,
      state: TASK_STATES.PENDING,
      history: [{ state: TASK_STATES.PENDING, timestamp: new Date().toISOString(), note: 'Vazifa yaratildi' }],
      subtasks: [],
      error: null,
      verificationResult: null,
      recoveryAttempts: 0,
      maxRetries: 3,
      metadata,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.activeTasks.set(taskId, task);
    return task;
  }

  getTask(taskId) { return this.activeTasks.get(taskId) || null; }

  transition(taskId, nextState, note = '') {
    const task = this.getTask(taskId);
    if (!task) throw new Error(`Vazifa topilmadi: ${taskId}`);

    const allowed = ALLOWED_TRANSITIONS[task.state] || [];
    if (!allowed.includes(nextState)) {
      throw new Error(`Ruxsat etilmagan holat o'tishi: ${task.state} -> ${nextState}`);
    }

    task.state = nextState;
    task.updatedAt = new Date().toISOString();
    task.history.push({ state: nextState, timestamp: task.updatedAt, note });
    this.log.info?.(`[JARVIS StateMachine] Vazifa [${taskId}] holati: ${nextState} (${note})`);
    return task;
  }

  setSubtasks(taskId, subtasks = []) {
    const task = this.getTask(taskId);
    if (!task) return null;
    task.subtasks = subtasks.map((st, i) => ({
      id: `${taskId}_sub_${i + 1}`,
      title: st.title || st,
      state: TASK_STATES.PENDING,
      assignedAgent: st.agent || null,
    }));
    return task.subtasks;
  }

  async verifyTask(taskId, verifyFn) {
    const task = this.getTask(taskId);
    if (!task) throw new Error(`Vazifa topilmadi: ${taskId}`);

    this.transition(taskId, TASK_STATES.REVIEW, 'Tekshirish (Review) bosqichi boshlandi');

    try {
      let isVerified = false;
      let details = null;

      if (typeof verifyFn === 'function') {
        const res = await verifyFn(task);
        if (typeof res === 'boolean') {
          isVerified = res;
          details = { success: res };
        } else if (res && typeof res === 'object') {
          isVerified = !!res.success;
          details = res;
        }
      } else {
        isVerified = true;
        details = { success: true, note: 'Standart deklarativ tekshiruv' };
      }

      task.verificationResult = details;

      if (isVerified) {
        this.transition(taskId, TASK_STATES.COMPLETED, 'Tekshiruv muvaffaqiyatli o\'tdi (VERIFIED)');
        return { success: true, task };
      } else {
        task.error = details?.error || 'Verifikatsiyadan o\'tmadi';
        if (task.recoveryAttempts < task.maxRetries) {
          task.recoveryAttempts++;
          this.transition(taskId, TASK_STATES.IN_PROGRESS, `Qayta tuzatish (${task.recoveryAttempts}/${task.maxRetries})`);
          return { success: false, retry: true, task };
        } else {
          this.transition(taskId, TASK_STATES.FAILED, `Verifikatsiya qoniqarsiz va limit tugadi: ${task.error}`);
          return { success: false, retry: false, task };
        }
      }
    } catch (err) {
      task.error = err.message;
      this.transition(taskId, TASK_STATES.FAILED, `Xatolik: ${err.message}`);
      return { success: false, error: err.message, task };
    }
  }

  getActiveTasks() {
    return Array.from(this.activeTasks.values()).filter(
      (t) => t.state !== TASK_STATES.COMPLETED && t.state !== TASK_STATES.FAILED
    );
  }
}

module.exports = {
  TaskExecutionStateMachine,
  TASK_STATES,
};

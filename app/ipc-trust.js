'use strict';

/**
 * Wrap every renderer IPC handler with the same sender/frame policy.
 * Individual handlers may keep their own checks as defence in depth.
 */
function createTrustedIpcMain(ipcMain, isTrustedSender) {
  if (!ipcMain || typeof ipcMain.handle !== 'function') throw new Error('ipcMain.handle kerak');
  if (typeof isTrustedSender !== 'function') throw new Error('isTrustedSender funksiya kerak');
  return {
    handle(name, handler) {
      if (typeof handler !== 'function') throw new Error(`IPC handler funksiya emas: ${name}`);
      ipcMain.handle(name, (event, ...args) => {
        if (!isTrustedSender(event)) return { ok: false, error: "Ruxsat yo'q" };
        return handler(event, ...args);
      });
    },
  };
}

module.exports = { createTrustedIpcMain };

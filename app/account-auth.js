'use strict';

// This is a public protocol marker, never a credential. Python emits it only
// after Telethon reports SessionPasswordNeededError.
const ACCOUNT_2FA_SIGNAL = '__MAKHSUDOV_TELEGRAM_2FA_REQUIRED__';
const MAX_ACCOUNT_2FA_PASSWORD_LENGTH = 1024;

/**
 * Parse only the public 2FA marker from a child-process output stream.
 * Other output is deliberately discarded rather than retained or logged.
 */
function createAccount2faSignalParser(onRequest) {
  let tail = '';
  return (chunk) => {
    const combined = tail + String(chunk ?? '');
    if (combined.includes(ACCOUNT_2FA_SIGNAL)) {
      tail = '';
      if (typeof onRequest === 'function') onRequest();
      return;
    }
    // Keep only enough bytes to recognize a marker split across chunks.
    tail = combined.slice(-(ACCOUNT_2FA_SIGNAL.length - 1));
  };
}

/** Validate without trimming: spaces can be part of a Telegram password. */
function normalizeAccount2faPassword(value) {
  if (typeof value !== 'string') throw new Error('2FA paroli matn shaklida bo\'lishi kerak');
  if (!value || value.length > MAX_ACCOUNT_2FA_PASSWORD_LENGTH || /[\r\n\0]/.test(value)) {
    throw new Error('2FA paroli noto\'g\'ri formatda');
  }
  return value;
}

module.exports = {
  ACCOUNT_2FA_SIGNAL,
  MAX_ACCOUNT_2FA_PASSWORD_LENGTH,
  createAccount2faSignalParser,
  normalizeAccount2faPassword,
};

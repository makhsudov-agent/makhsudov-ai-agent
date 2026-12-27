
/** Redact credentials and account paths before they reach a log file. */
const MARKERS = [
  'api_hash', 'api-hash', 'apiHash', 'call_secret', 'call-secret',
  'bridge_secret', 'bridge-secret', 'password', 'passwd', 'authorization',
  'access_token', 'access-token', 'call_session', 'call-session', 'session',
  'otp', 'verification code', 'bearer ', 'basic ', 'token', 'secret',
];

function createRedactor(secrets = [], options = {}) {
  const values = [...new Set((Array.isArray(secrets) ? secrets : [secrets])
    .map((value) => String(value || '').trim())
    .filter((value) => value.length >= 4)
    .sort((a, b) => b.length - a.length))];

  const redactText = (input) => {
    let text = String(input ?? '');
    for (const value of values) text = text.split(value).join('[REDACTED]');
    text = text
      .replace(/__MAKHSUDOV_TELEGRAM_2FA_REQUIRED__/g, '[2FA]')
      .replace(/((?:api[_-]?hash|apiHash|call[_-]?secret|bridge[_-]?secret|password|authorization|access[_-]?token|call_session|session(?:[_-]?(?:path|file))?)\s*["']?\s*[:=]\s*["']?)[^\s,"'}]+/gi, '$1[REDACTED]')
      .replace(/(\b(?:otp|verification\s+code)\b\s*[:=]\s*)\d{4,10}/gi, '$1[REDACTED]');
    return text.slice(0, 12000);
  };

  // The default API is deliberately stateless for existing callers. Process
  // output uses streaming mode so a credential split across two chunks is
  // redacted as one credential instead of leaking its two halves.
  if (!options.streaming) {
    const redact = (input) => redactText(input);
    redact.flush = () => '';
    return redact;
  }

  let pending = '';
  const holdback = (text) => {
    let keep = 0;
    // Do not emit the value part of a sensitive assignment yet: the next
    // chunk may complete it (password=abc + def).
    const assignment = /(?:api[_-]?hash|apiHash|call[_-]?secret|bridge[_-]?secret|password|passwd|authorization|access[_-]?token|call_session|session(?:[_-]?(?:path|file))?|otp|verification\s+code)\s*["']?\s*[:=]\s*["']?[^\s,"'}]*$/i.exec(text);
    if (assignment) keep = Math.max(keep, text.length - assignment.index);

    const lower = text.toLowerCase();
    const fullValueAtEnd = values.some((value) => text.endsWith(value));
    if (!fullValueAtEnd) {
      for (const value of values) {
        const needle = value.toLowerCase();
        const max = Math.min(needle.length - 1, lower.length);
        for (let length = 1; length <= max; length += 1) {
          if (lower.endsWith(needle.slice(0, length))) keep = Math.max(keep, length);
        }
      }
    }
    for (const marker of MARKERS) {
      const needle = marker.toLowerCase();
      const max = Math.min(needle.length - 1, lower.length);
      for (let length = 1; length <= max; length += 1) {
        if (lower.endsWith(needle.slice(0, length))) keep = Math.max(keep, length);
      }
    }
    return keep;
  };

  const redact = (input) => {
    pending += String(input ?? '');
    const keep = holdback(pending);
    const cut = Math.max(0, pending.length - keep);
    const output = redactText(pending.slice(0, cut));
    pending = pending.slice(cut);
    return output;
  };
  redact.flush = () => {
    const output = redactText(pending);
    pending = '';
    return output;
  };
  return redact;
}

module.exports = { createRedactor };

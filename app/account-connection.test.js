const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function element() {
  return {
    textContent: '', innerHTML: '', value: '', hidden: false, style: {}, dataset: {}, attributes: {}, listeners: {},
    scrollHeight: 0, clientHeight: 0, scrollTop: 0, parentElement: null,
    classList: { toggle() {}, add() {}, remove() {} },
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    setAttribute(key, value) { this.attributes[key] = String(value); },
    appendChild() {}, pause() {}, scrollIntoView() {}, scrollTo() {}, focus() {}, select() {},
  };
}

function harness({ accountStatus, apiCall }) {
  const elements = new Map();
  const documentListeners = new Map();
  const intervals = new Map();
  let nextInterval = 1;
  const document = {
    activeElement: null,
    hidden: false,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    addEventListener(type, fn) {
      if (!documentListeners.has(type)) documentListeners.set(type, []);
      documentListeners.get(type).push(fn);
    },
  };
  const window = { desktopAPI: { accountStatus } };
  const context = {
    window, document, console,
    escapeHtml: (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    apiCall, showToast() {}, setTimeout, clearTimeout,
    setInterval: (fn, ms) => { const id = nextInterval++; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (id) => intervals.delete(id),
    URL, Blob, FileReader: function () {}, MediaRecorder: function () {},
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'renderer', 'account-chat.js'), 'utf8'), context);
  return { chat: window.AccountChat, elements, document, documentListeners, intervals };
}

const readyStatus = { ok: true, hasSession: true, sidecar: true, account: { name: 'Smoke', username: 'smoke' } };
const dialog = { id: 123, name: 'Ali', username: 'ali', unread: 0, last: 'salom', date: 1700000000 };
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function outOfOrderStatusAndDialogs() {
  let resolveStatus;
  let resolveDialogs;
  const statusPromise = new Promise((resolve) => { resolveStatus = resolve; });
  const dialogsPromise = new Promise((resolve) => { resolveDialogs = resolve; });
  const h = harness({
    accountStatus: () => statusPromise,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return dialogsPromise;
      if (body?.action === 'read') return { ok: true, messages: [] };
      return { ok: false, error: 'unexpected' };
    },
  });
  const activating = h.chat.activate();
  resolveDialogs({ ok: true, dialogs: [dialog] });
  await tick();
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'dialogs success can render while status is pending');
  resolveStatus({ ok: true, hasSession: false, sidecar: true, account: { name: 'Smoke', username: 'smoke' } });
  await activating;
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Ulanmagan', 'explicit missing session is offline even with sidecar health');
  assert(h.elements.get('accountIdentityMeta').textContent.includes('Hisob hali ulanmagan'), 'missing session identity is coherent');
  h.chat.deactivate();

  let resolveStatus2;
  let resolveDialogs2;
  const status2 = new Promise((resolve) => { resolveStatus2 = resolve; });
  const dialogs2 = new Promise((resolve) => { resolveDialogs2 = resolve; });
  const second = harness({
    accountStatus: () => status2,
    apiCall: async (_endpoint, _method, body) => body?.action === 'dialogs' ? dialogs2 : { ok: true, messages: [] },
  });
  const activating2 = second.chat.activate();
  resolveStatus2(readyStatus);
  await tick();
  resolveDialogs2({ ok: false, error: 'ECONNREFUSED', kind: 'offline' });
  await activating2;
  assert.strictEqual(second.elements.get('accountConnectionChip').textContent, 'Ulanmagan', 'late dialog transport failure cannot be overwritten by earlier status success');
  second.chat.deactivate();
}

async function apiErrorsAreNotGlobalOffline() {
  let readResult = { ok: true, messages: [] };
  const sendResult = { ok: false, error: 'FloodWait: try later', kind: 'flood' };
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'send') return sendResult;
      if (body?.action === 'read') return readResult;
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  readResult = { ok: false, error: 'Peer blocked', kind: 'privacy' };
  await h.chat.openDialog(123, 'Ali');
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'privacy error is not a transport offline');
  assert.notStrictEqual(h.elements.get('navAccountBadge').style.display, 'none', 'privacy error does not hide unread badge');
  readResult = { ok: false, error: 'ECONNREFUSED', kind: 'offline' };
  await h.chat.openDialog(123, 'Ali');
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Ulanmagan', 'transport error still produces offline');

  readResult = { ok: true, messages: [] };
  await h.chat.openDialog(123, 'Ali');
  h.elements.get('accountMessageInput').value = 'salom';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'flood response from confirmed send is not global offline');
  h.chat.deactivate();
}

async function altArrowIsHandledOnce() {
  let reads = 0;
  const secondDialog = { ...dialog, id: 456, name: 'Vali', username: 'vali', date: 1699999999 };
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog, secondDialog] };
      if (body?.action === 'read') { reads += 1; return { ok: true, messages: [] }; }
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  for (const id of ['accountLiveModal', 'accountMediaModal', 'mediaStudioModal', 'account2faModal']) h.document.getElementById(id).hidden = true;
  const list = h.elements.get('accountDialogList');
  const items = [dialog, secondDialog].map((d) => {
    const item = element();
    item.dataset = { peer: String(d.id), name: d.name };
    item.focus = () => { h.document.activeElement = item; };
    return item;
  });
  list.querySelectorAll = () => items;
  h.document.activeElement = items[0];
  const event = { key: 'ArrowDown', altKey: true, target: { closest: () => null }, preventDefault() {}, stopPropagation() { this.stopped = true; } };
  for (const fn of list.listeners.keydown || []) fn(event);
  assert(!event.stopped, 'modified arrow bubbles to the document handler');
  for (const fn of h.documentListeners.get('keydown') || []) fn(event);
  await tick();
  assert.strictEqual(reads, 2, 'Alt+Arrow opens exactly one additional dialog');
  h.chat.deactivate();
}

async function sameSourcePollRace() {
  const other = { ...dialog, id: 456, name: 'Vali', username: 'vali', date: 1699999999 };
  let deferRead = false;
  let resolveOldRead;
  const first = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog, other] };
      if (body?.action === 'read' && String(body?.peer) === '123' && deferRead) {
        return new Promise((resolve) => { resolveOldRead = resolve; });
      }
      if (body?.action === 'read') return { ok: true, messages: [{ msg_id: Number(body.peer) === 123 ? 1 : 2, out: false, from_name: 'Ali', date: 1700000000, text: 'ok', has_media: false }] };
      return { ok: false, error: 'unexpected' };
    },
  });
  await first.chat.activate();
  deferRead = true;
  const oldPoll = first.chat.refreshLive();
  await tick();
  await first.chat.openDialog(456, 'Vali');
  assert.strictEqual(first.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'new peer B is online before old A response');
  resolveOldRead({ ok: false, error: 'ECONNREFUSED', kind: 'offline' });
  await oldPoll;
  assert.strictEqual(first.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'stale peer A failure cannot offline peer B');
  first.chat.deactivate();

  let deferDialogs = false;
  let resolveOldDialogs;
  const second = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs' && deferDialogs) return new Promise((resolve) => { resolveOldDialogs = resolve; });
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      return { ok: false, error: 'unexpected' };
    },
  });
  await second.chat.activate();
  deferDialogs = true;
  const oldDialogPoll = second.chat.refreshLive();
  await tick();
  deferDialogs = false;
  await second.chat.loadDialogs();
  assert.strictEqual(second.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'new dialogs request is online');
  resolveOldDialogs({ ok: false, error: 'ECONNREFUSED', kind: 'offline' });
  await oldDialogPoll;
  assert.strictEqual(second.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'stale dialogs failure cannot overwrite newer dialogs success');
  second.chat.deactivate();
}

async function staleSendDoesNotClearNewDraft() {
  const other = { ...dialog, id: 456, name: 'Vali', username: 'vali', date: 1699999999 };
  let resolveSend;
  const sendPromise = new Promise((resolve) => { resolveSend = resolve; });
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog, other] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send') return sendPromise;
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  const input = h.elements.get('accountMessageInput');
  input.value = 'draft A';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  const confirmingA = (async () => {
    for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  })();
  await tick();
  await h.chat.openDialog(456, 'Vali');
  input.value = 'draft B';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  resolveSend({ ok: true, id: 99 });
  await confirmingA;
  assert.strictEqual(input.value, 'draft B', 'stale A send success does not erase draft B');
  assert.strictEqual(h.elements.get('accountSendConfirm').hidden, false, 'stale A success does not hide newer B confirmation');
  for (const fn of h.elements.get('btnAccountCancelSend').listeners.click || []) await fn();
  h.chat.deactivate();
}

async function olderInvalidatesPoll() {
  const initialRows = Array.from({ length: 60 }, (_, index) => ({
    msg_id: 100 + index, out: false, from_name: 'Ali', date: 1700000000 + index, text: `message ${index}`, has_media: false,
  }));
  let deferPoll = false;
  let resolvePoll;
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read' && body?.beforeId) return { ok: true, messages: [{ msg_id: 99, out: false, from_name: 'Ali', date: 1699999999, text: 'older', has_media: false }] };
      if (body?.action === 'read' && deferPoll) return new Promise((resolve) => { resolvePoll = resolve; });
      if (body?.action === 'read') return { ok: true, messages: initialRows };
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  deferPoll = true;
  const oldPoll = h.chat.refreshLive();
  await tick();
  await h.chat.loadOlder();
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'newer loadOlder succeeds');
  resolvePoll({ ok: false, error: 'ECONNREFUSED', kind: 'offline' });
  await oldPoll;
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'stale poll cannot overwrite newer loadOlder');
  h.chat.deactivate();
}

async function staleSendFailureAfterRefresh() {
  let resolveSend;
  const sendPromise = new Promise((resolve) => { resolveSend = resolve; });
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send') return sendPromise;
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  h.elements.get('accountMessageInput').value = 'salom';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  const confirming = (async () => {
    for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  })();
  await tick();
  await h.chat.refreshLive();
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'newer refresh succeeds');
  resolveSend({ ok: false, error: 'ECONNREFUSED', kind: 'offline' });
  await confirming;
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'stale send failure cannot overwrite newer refresh');
  for (const fn of h.elements.get('btnAccountCancelSend').listeners.click || []) await fn();
  h.chat.deactivate();
}

async function replacedConfirmationOwnsFailure() {
  let resolveFirst;
  const firstPromise = new Promise((resolve) => { resolveFirst = resolve; });
  let sends = 0;
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send') { sends += 1; return sends === 1 ? firstPromise : { ok: true, id: 2 }; }
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  const input = h.elements.get('accountMessageInput');
  input.value = 'first';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  const confirming = (async () => {
    for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  })();
  await tick();
  input.value = 'second';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  resolveFirst({ ok: false, error: 'ECONNREFUSED', kind: 'offline' });
  await confirming;
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'replaced confirmation failure is not current');
  assert.strictEqual(h.elements.get('accountSendConfirm').hidden, false, 'replacement confirmation remains open');
  for (const fn of h.elements.get('btnAccountCancelSend').listeners.click || []) await fn();
  h.chat.deactivate();
}

async function liveActionRestoresConnection() {
  const row = { msg_id: 1, out: false, from_name: 'Ali', date: 1700000000, text: 'salom', has_media: false };
  let readResult = { ok: true, messages: [row] };
  let liveCalls = 0;
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (endpoint, _method, body) => {
      if (endpoint === '/api/live') { liveCalls += 1; return { ok: true }; }
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return readResult;
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  readResult = { ok: false, error: 'ECONNREFUSED', kind: 'offline' };
  await h.chat.openDialog(123, 'Ali');
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Ulanmagan', 'test starts offline');
  readResult = { ok: true, messages: [row] };
  const reaction = { dataset: { react: '👍', msgId: '1' } };
  const target = { closest: (selector) => selector === '[data-react]' ? reaction : null };
  for (const fn of h.elements.get('accountMessages').listeners.click || []) fn({ target });
  for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  assert.strictEqual(liveCalls, 1, 'reaction live action was confirmed');
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Onlayn · Live', 'successful non-message action restores connectivity');
  h.chat.deactivate();
}

async function scheduleChangeCancelsConfirmation() {
  let sendCalls = 0;
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send' || _endpoint === '/api/live') { sendCalls += 1; return { ok: true }; }
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  h.elements.get('accountMessageInput').value = 'hello';
  h.elements.get('accountScheduleInput').value = '2099-01-01T10:00';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  assert.strictEqual(h.elements.get('accountSendConfirm').hidden, false, 'schedule confirmation opened');
  h.elements.get('accountScheduleInput').value = '2100-01-01T10:00';
  for (const fn of h.elements.get('accountScheduleInput').listeners.change || []) await fn({});
  assert.strictEqual(h.elements.get('accountSendConfirm').hidden, true, 'schedule change invalidates old confirmation');
  for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  assert.strictEqual(sendCalls, 0, 'old schedule is never sent');
  h.chat.deactivate();
}

async function canceledConfirmationStillCleansSentText() {
  let resolveSend;
  const sendPromise = new Promise((resolve) => { resolveSend = resolve; });
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send') return sendPromise;
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  const input = h.elements.get('accountMessageInput');
  input.value = 'hello';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  const confirming = (async () => {
    for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  })();
  await tick();
  for (const fn of h.elements.get('btnAccountCancelSend').listeners.click || []) await fn();
  resolveSend({ ok: true, id: 1 });
  await confirming;
  assert.strictEqual(input.value, '', 'successful already-confirmed send cleans its own text after UI cancel');
  h.chat.deactivate();
}

async function modeSwitchInvalidatesPendingSend() {
  let resolveSend;
  const sendPromise = new Promise((resolve) => { resolveSend = resolve; });
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send') return sendPromise;
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  const input = h.elements.get('accountMessageInput');
  input.value = 'hello';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  const confirming = (async () => {
    for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  })();
  await tick();
  h.chat.setMode('agent');
  assert.strictEqual(input.value, '', 'mode switch isolates Telegram draft');
  input.value = 'separate AI draft';
  resolveSend({ ok: true, id: 1 });
  await confirming;
  assert.strictEqual(input.value, 'separate AI draft', 'late Telegram result must not erase AI draft');
  assert(input.placeholder.includes('AI agent'), 'stale send does not switch back to Telegram');
  h.chat.deactivate();
}

async function samePeerOpenInvalidatesConfirmation() {
  let sendCalls = 0;
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send') { sendCalls += 1; return { ok: true }; }
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  h.elements.get('accountMessageInput').value = 'hello';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  await h.chat.openDialog(123, 'Ali');
  assert.strictEqual(h.elements.get('accountSendConfirm').hidden, true, 'same-peer openDialog invalidates confirmation');
  for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  assert.strictEqual(sendCalls, 0, 'invalidated confirmation cannot send');
  h.chat.deactivate();
}

async function samePeerReloadKeepsOwnSendCleanup() {
  let resolveSend;
  const sendPromise = new Promise((resolve) => { resolveSend = resolve; });
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send') return sendPromise;
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  const input = h.elements.get('accountMessageInput');
  input.value = 'hello';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  const confirming = (async () => {
    for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  })();
  await tick();
  await h.chat.openDialog(123, 'Ali');
  resolveSend({ ok: true, id: 1 });
  await confirming;
  assert.strictEqual(input.value, '', 'same-peer reload preserves own successful send cleanup');
  h.chat.deactivate();
}

async function canceledConfirmationFailureMarksOffline() {
  let resolveSend;
  const sendPromise = new Promise((resolve) => { resolveSend = resolve; });
  const h = harness({
    accountStatus: async () => readyStatus,
    apiCall: async (_endpoint, _method, body) => {
      if (body?.action === 'dialogs') return { ok: true, dialogs: [dialog] };
      if (body?.action === 'read') return { ok: true, messages: [] };
      if (body?.action === 'send') return sendPromise;
      return { ok: false, error: 'unexpected' };
    },
  });
  await h.chat.activate();
  h.elements.get('accountMessageInput').value = 'hello';
  for (const fn of h.elements.get('btnAccountSend').listeners.click || []) await fn();
  const confirming = (async () => {
    for (const fn of h.elements.get('btnAccountConfirmSend').listeners.click || []) await fn();
  })();
  await tick();
  for (const fn of h.elements.get('btnAccountCancelSend').listeners.click || []) await fn();
  resolveSend({ ok: false, error: 'ECONNREFUSED', kind: 'offline' });
  await confirming;
  assert.strictEqual(h.elements.get('accountConnectionChip').textContent, 'Ulanmagan', 'canceled in-flight transport failure still marks offline');
  h.chat.deactivate();
}

async function run() {
  await canceledConfirmationFailureMarksOffline();
  await modeSwitchInvalidatesPendingSend();
  await samePeerOpenInvalidatesConfirmation();
  await samePeerReloadKeepsOwnSendCleanup();
  await liveActionRestoresConnection();
  await scheduleChangeCancelsConfirmation();
  await canceledConfirmationStillCleansSentText();
  await replacedConfirmationOwnsFailure();
  await olderInvalidatesPoll();
  await staleSendFailureAfterRefresh();
  await staleSendDoesNotClearNewDraft();
  await sameSourcePollRace();
  await outOfOrderStatusAndDialogs();
  await apiErrorsAreNotGlobalOffline();
  await altArrowIsHandledOnce();
  const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
  assert(!html.includes('id="accountSyncStatus" role="status"'), 'frequent sync timestamp is not a live region');
  console.log('account-connection.test.js: all assertions passed');
}

run().catch((error) => { console.error(error.stack || error); process.exit(1); });

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, 'renderer', 'account-recorder.js'), 'utf8');
const chat = fs.readFileSync(path.join(__dirname, 'renderer', 'account-chat.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'renderer', 'index.html'), 'utf8');
for (const api of ['getUserMedia', 'MediaRecorder', '.pause()', '.resume()', 'createMediaStreamSource', 'getByteTimeDomainData', 'accountStageAudio', 'attachmentCleared', 'URL.createObjectURL']) {
  assert(source.includes(api), `recorder missing real API: ${api}`);
}
assert(source.includes('function transcribe()'), 'explicit STT action missing');
const startBody = source.slice(source.indexOf('async function start('), source.indexOf('function finish('));
assert(!startBody.includes("/api/stt"), 'recording must not automatically send audio to STT');
assert(chat.includes('recorder()?.attachmentCleared?.()'), 'attachment cleanup must reset recorder state');
assert(!chat.includes('el("btnAccountVoice")?.addEventListener("click"'), 'voice click must not be bound twice');
assert(html.includes('id="btnAccountRound"'), 'round video record button missing');
const mediaAt = html.indexOf('src="account-media.js"');
const viewerAt = html.indexOf('src="account-viewer.js"');
const recorderAt = html.indexOf('src="account-recorder.js"');
const chatAt = html.indexOf('src="account-chat.js"');
assert(mediaAt > 0 && viewerAt > mediaAt && recorderAt > viewerAt && chatAt > recorderAt, 'media/viewer/recorder scripts must load before chat');
assert(html.includes('account-media.css'), 'media/viewer styles missing');
console.log('account-recorder: all assertions passed');

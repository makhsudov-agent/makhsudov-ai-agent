'use strict';
// Soxta edge-tts: haqiqiy tarmoqsiz 1 soniyalik jim mp3 yaratadi. Chaqiruvlarni FAKE_TTS_LOG ga yozadi.
const fs = require('fs');
const { execFileSync } = require('child_process');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
const out = val('--write-media');
const file = val('--file');
const text = file ? fs.readFileSync(file, 'utf8') : '';
if (process.env.FAKE_TTS_LOG) fs.appendFileSync(process.env.FAKE_TTS_LOG, JSON.stringify({ voice: val('--voice'), rate: a.find((x) => x.startsWith('--rate')), text }) + '\n');
if (/TTSFAIL/.test(text)) { console.error('403 Invalid response status'); process.exit(1); }
execFileSync(process.env.FFMPEG_BIN || 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '1', '-q:a', '9', out]);

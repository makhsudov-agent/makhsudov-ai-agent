'use strict';
/**
 * Mini App uchun https tunnel (server bo'lmaganda).
 *
 * Telegram Mini App faqat https manzilda ochiladi, panel esa kompyuterda 127.0.0.1 da. TUNNEL=cloudflared bo'lsa,
 * Cloudflare'ning bepul "quick tunnel"i panelni vaqtinchalik https://xxxx.trycloudflare.com manzilga chiqaradi.
 * Tashqaridan faqat /app yo'llari ochiq (lib/panel.js boshqa hamma narsani 127.0.0.1 dan boshqa host uchun yopadi),
 * ma'lumot esa Telegram imzosi bilan faqat egasiga beriladi (lib/miniapp.js).
 * Manzil har ishga tushganda o'zgaradi: bot menyu tugmasini o'zi yangilaydi. Doimiy manzil uchun: MINIAPP_URL (server).
 */
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

// tasodifiy nomli quick tunnel manzili; api.trycloudflare.com (xizmatning o'zi) va boshqa domenga ulanganlar hisobga olinmaydi
const URL_RE = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com(?![a-z0-9.-])/i;

/** cloudflared qayerda: CLOUDFLARED_BIN, PATH, odatiy o'rnatish joylari. Topilmasa ''. */
function findCloudflared(cfg = {}) {
  if (cfg.CLOUDFLARED_BIN && fs.existsSync(cfg.CLOUDFLARED_BIN)) return cfg.CLOUDFLARED_BIN;
  const exe = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['cloudflared'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && fs.existsSync(first)) return first;
  } catch { /* PATH da yo'q */ }
  const env = process.env;
  const cands = process.platform === 'win32'
    ? [path.join(env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', exe), path.join(env.ProgramFiles || 'C:\\Program Files', 'cloudflared', exe),
      path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared', exe)]
    : ['/usr/local/bin/cloudflared', '/usr/bin/cloudflared'];
  return cands.find((p) => p && fs.existsSync(p)) || '';
}

/** Matndan trycloudflare manzilini ajratadi (cloudflared uni log qatorida chiqaradi). */
function parseUrl(text) {
  const m = URL_RE.exec(String(text || ''));
  return m ? m[0] : '';
}

/**
 * Tunnelni ishga tushiradi va qulasa qayta yoqadi. onUrl(url) har yangi manzilda chaqiriladi.
 * { stop(), url() } qaytaradi.
 */
function startTunnel({ bin, port, log = console, onUrl = () => {}, spawnImpl = spawn }) {
  let child = null; let stopped = false; let current = ''; let backoff = 5000; let timer = null;

  function run() {
    if (stopped) return;
    const startedAt = Date.now();
    child = spawnImpl(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const onData = (d) => {
      const u = parseUrl(d.toString());
      if (u && u !== current) {
        current = u;
        log.info?.(`Mini App tunneli: ${u}`);
        try { onUrl(u); } catch (e) { log.warn?.('tunnel onUrl xatosi:', e.message); }
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', (e) => log.warn?.('cloudflared ishga tushmadi:', e.message));
    child.on('exit', (code) => {
      child = null;
      if (stopped) return;
      current = '';
      if (Date.now() - startedAt > 120000) backoff = 5000; // uzoq ishlagan bo'lsa, tez qayta urinamiz
      log.warn?.(`Mini App tunneli to'xtadi (kod ${code}); ${Math.round(backoff / 1000)} s dan keyin qayta ulanadi`);
      timer = setTimeout(run, backoff);
      backoff = Math.min(backoff * 2, 120000);
    });
  }
  run();
  return {
    url: () => current,
    stop() {
      stopped = true; clearTimeout(timer);
      if (child) { try { child.kill(); } catch { /* allaqachon yopilgan */ } }
    },
  };
}

module.exports = { findCloudflared, parseUrl, startTunnel };

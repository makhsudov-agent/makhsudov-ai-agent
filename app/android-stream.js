'use strict';
/**
 * Ochilgan ilova oynasi: tasvir oqimi va sichqoncha/klaviatura (Elektronsiz sinaladi).
 * Telefon ichida scrcpy-server 5.2 (Apache 2.0, app/apk/) ishlaydi. Protokol versiyaga bog'liq:
 * server fayli almashsa, VERSION va shu fayl birga yangilanadi.
 */
const net = require('net');
const crypto = require('crypto');

const VERSION = '5.2';
const REMOTE = '/data/local/tmp/makhsudov-server.jar';
const CODEC_H264 = 0x68323634;
const MAX_PACKET = 32 * 1024 * 1024;
const MAX_TEXT = 300;      // INJECT_TEXT chegarasi (server)
const MAX_CLIP = 200000;

/** Bo'laklab kelgan baytlardan butun paketlarni yig'adi. */
class Reader {
  constructor() { this.parts = []; this.size = 0; }
  push(chunk) { this.parts.push(chunk); this.size += chunk.length; }
  /** Boshidan n bayt ko'rsatadi, lekin olib tashlamaydi. */
  peek(n) {
    if (this.size < n) return null;
    if (this.parts[0].length < n) this.parts = [Buffer.concat(this.parts, this.size)];
    return this.parts[0].subarray(0, n);
  }
  take(n) {
    if (n === 0) return Buffer.alloc(0);
    const head = this.peek(n); if (!head) return null;
    const rest = this.parts[0].subarray(n);
    if (rest.length) this.parts[0] = rest; else this.parts.shift();
    this.size -= n; return head;
  }
}

/** Tasvir oqimi: 4 bayt kodek raqami, keyin 12 baytlik sarlavhali paketlar. */
function videoParser({ onSize, onPacket, dummy = true }) {
  const r = new Reader(); let state = dummy ? 'dummy' : 'codec', head = null;
  return (chunk) => {
    r.push(chunk);
    for (;;) {
      if (state === 'dummy') { if (!r.take(1)) return; state = 'codec'; }
      else if (state === 'codec') {
        const b = r.take(4); if (!b) return;
        if (b.readUInt32BE(0) !== CODEC_H264) throw new Error('Tasvir oqimi ochilmadi');
        state = 'head';
      } else if (state === 'head') {
        const b = r.take(12); if (!b) return;
        if (b[0] & 0x80) { onSize(b.readUInt32BE(4), b.readUInt32BE(8)); continue; }
        head = { config: !!(b[0] & 0x40), key: !!(b[0] & 0x20), pts: (b.readUInt32BE(0) & 0x1fffffff) * 2 ** 32 + b.readUInt32BE(4), size: b.readUInt32BE(8) };
        if (head.size > MAX_PACKET) throw new Error('Tasvir oqimi buzildi');
        state = 'body';
      } else {
        const b = r.take(head.size); if (!b) return;
        onPacket({ config: head.config, key: head.key, pts: head.pts, data: b }); state = 'head';
      }
    }
  };
}

/** Telefondan keladigan xabarlar: bizga faqat almashish xotirasi (clipboard) kerak. */
function deviceParser(onClip) {
  const r = new Reader();
  return (chunk) => {
    r.push(chunk);
    for (;;) {
      const t = r.peek(1); if (!t) return;
      if (t[0] === 0) {
        const h = r.peek(5); if (!h) return;
        const n = h.readUInt32BE(1); if (n > MAX_PACKET) throw new Error('Javob buzildi');
        if (r.size < 5 + n) return;
        onClip(r.take(5 + n).subarray(5).toString('utf8'));
      } else if (t[0] === 1) { if (!r.take(9)) return; }
      else if (t[0] === 2) { const h = r.peek(5); if (!h) return; if (!r.take(5 + h.readUInt16BE(3))) return; }
      else throw new Error('Javob buzildi');
    }
  };
}

const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };
const int = (v, lo, hi) => Math.round(num(v, lo, hi));
/** UTF-8 da belgini o'rtasidan kesmaydi. */
function cut(text, max) { let b = Buffer.from(String(text), 'utf8'); if (b.length <= max) return b; let n = max; while (n > 0 && (b[n] & 0xc0) === 0x80) n--; return b.subarray(0, n); }
function place(b, at, m, size) { b.writeInt32BE(int(m.x, 0, size.width - 1), at); b.writeInt32BE(int(m.y, 0, size.height - 1), at + 4); b.writeUInt16BE(size.width, at + 8); b.writeUInt16BE(size.height, at + 10); }

const TOUCH = { down: 0, up: 1, move: 2 };
/** Oynadan kelgan harakatni protokol baytlariga aylantiradi. Noma'lum harakat: null. */
function encode(m, size) {
  if (!m || typeof m !== 'object') return null;
  switch (m.type) {
    case 'touch': {
      if (!(m.action in TOUCH) || !size?.width) return null;
      const b = Buffer.alloc(32); b[0] = 2; b[1] = TOUCH[m.action];
      b.writeBigInt64BE(-2n, 2); // barmoq (POINTER_ID_GENERIC_FINGER)
      place(b, 10, m, size); b.writeUInt16BE(m.action === 'up' ? 0 : 0xffff, 22); return b;
    }
    case 'scroll': {
      if (!size?.width) return null;
      const b = Buffer.alloc(21); b[0] = 3; place(b, 1, m, size);
      const f = (v) => Math.min(0x7fff, Math.round(num(v, -16, 16) / 16 * 0x8000));
      b.writeInt16BE(f(m.h), 13); b.writeInt16BE(f(m.v), 15); return b;
    }
    case 'key': {
      const b = Buffer.alloc(14); b[0] = 0; b[1] = m.action === 'up' ? 1 : 0;
      const code = int(m.code, 0, 400); if (!code) return null;
      b.writeUInt32BE(code, 2); b.writeUInt32BE(int(m.repeat, 0, 1000), 6); b.writeUInt32BE(int(m.meta, 0, 0x7fffffff), 10); return b;
    }
    case 'text': {
      if (typeof m.text !== 'string' || !m.text) return null;
      // Telefon klaviaturasida yo'q harflar (kirill, oʻ, emoji) qo'yish orqali kiritiladi
      if (!/^[\x20-\x7e\n]*$/.test(m.text) || m.text.length > MAX_TEXT) return encode({ type: 'paste', text: m.text });
      const t = cut(m.text, MAX_TEXT), b = Buffer.alloc(5 + t.length); b[0] = 1; b.writeUInt32BE(t.length, 1); t.copy(b, 5); return b;
    }
    case 'paste': {
      if (typeof m.text !== 'string' || !m.text) return null;
      const t = cut(m.text, MAX_CLIP), b = Buffer.alloc(14 + t.length); b[0] = 9; b[9] = 1; b.writeUInt32BE(t.length, 10); t.copy(b, 14); return b;
    }
    case 'copy': return Buffer.from([8, m.cut ? 2 : 1]);
    case 'back': return Buffer.from([4, 0, 4, 1]);
    case 'app': { const t = cut(m.name, 255), b = Buffer.alloc(2 + t.length); b[0] = 16; b[1] = t.length; t.copy(b, 2); return b; }
    case 'refresh': return Buffer.from([17]);
    case 'resize': { const b = Buffer.alloc(5); b[0] = 21; b.writeUInt16BE(even(m.width), 1); b.writeUInt16BE(even(m.height), 3); return b; }
    default: return null;
  }
}
/** Kodek o'lchami 16 ga karrali bo'lsa, tasvir chetida ortiqcha chiziq chiqmaydi. */
const even = (v) => Math.max(320, Math.min(1920, Math.round(Number(v) / 16) * 16 || 320));

const ears = (sock) => { sock.setNoDelay(true); return sock; };
function dial(port, host = '127.0.0.1') {
  return new Promise((resolve, reject) => { const s = net.connect({ port, host }, () => { s.off('error', reject); resolve(ears(s)); }); s.once('error', reject); });
}
/** Server hali tinglamayotgan bo'lsa adb ulanishni darrov yopadi. Birinchi bayt kelgandagina ulanish haqiqiy. */
async function dialFirst(port, alive, tries = 120, pause = 250) {
  for (let i = 0; i < tries; i++) {
    if (!alive()) throw new Error('Ilova oynasi ochilmadi');
    const s = await dial(port).catch(() => null);
    if (s) {
      const first = await new Promise((done) => {
        const off = (v) => { clearTimeout(t); s.off('data', data); s.off('close', bad); s.off('error', bad); done(v); };
        const data = (b) => { s.pause(); off(b); }, bad = () => off(null), t = setTimeout(bad, 4000);
        s.on('data', data); s.on('close', bad); s.on('error', bad);
      });
      if (first) return { sock: s, first };
      s.destroy();
    }
    await new Promise((r) => setTimeout(r, pause));
  }
  throw new Error('Ilova oynasi javob bermadi');
}

/**
 * Ilova uchun alohida ko'rinmas ekran ochadi va ilovani shu ekranda yurgizadi.
 * adb: { run(args), spawn(args) }. Qaytaradi: { send, resize, close }.
 */
async function openStream({ adb, server, pkg, width, height, dpi, fps = 30, bitRate = 4000000, onSize = () => {}, onPacket = () => {}, onClip = () => {}, onEnd = () => {}, log = () => {} }) {
  const scid = crypto.randomInt(1, 0x7fffffff).toString(16).padStart(8, '0');
  const st = { size: { width: 0, height: 0 }, closed: false, video: null, control: null, port: 0 };
  await adb.run(['push', server, REMOTE]);
  const out = await adb.run(['forward', 'tcp:0', `localabstract:scrcpy_${scid}`]);
  st.port = Number(String(out).trim()); if (!st.port) throw new Error('Ulanish ochilmadi');
  const proc = adb.spawn(['shell', `CLASSPATH=${REMOTE}`, 'app_process', '/', 'com.genymobile.scrcpy.Server', VERSION, `scid=${scid}`, 'log_level=info',
    'tunnel_forward=true', 'audio=false', 'control=true', 'send_device_meta=false', 'clipboard_autosync=true', 'cleanup=true', 'power_on=true',
    `new_display=${even(width)}x${even(height)}/${int(dpi, 120, 480)}`, 'flex_display=true', 'vd_system_decorations=false', 'vd_destroy_content=true', 'display_ime_policy=hide',
    `max_fps=${fps}`, `video_bit_rate=${bitRate}`, 'video_codec=h264']);
  let alive = true;
  const close = (why = '') => {
    if (st.closed) return; st.closed = true;
    st.video?.destroy(); st.control?.destroy();
    adb.run(['forward', '--remove', `tcp:${st.port}`]).catch(() => {});
    setTimeout(() => { if (alive) proc.kill(); }, 1500).unref?.();
    onEnd(why);
  };
  proc.stdout?.on('data', (b) => log(String(b).trim())); proc.stderr?.on('data', (b) => log(String(b).trim()));
  proc.on('error', () => { alive = false; close('xato'); });
  proc.on('exit', () => { alive = false; close('tugadi'); });
  try {
    const { sock, first } = await dialFirst(st.port, () => alive && !st.closed);
    st.video = sock;
    const feed = videoParser({ onSize: (w, h) => { st.size = { width: w, height: h }; onSize(w, h); }, onPacket });
    const eat = (b) => { try { feed(b); } catch (e) { log(e.message); close('xato'); } };
    sock.on('close', () => close('uzildi')); sock.on('error', () => close('uzildi'));
    st.control = await dial(st.port);
    const clip = deviceParser(onClip);
    st.control.on('data', (b) => { try { clip(b); } catch (e) { log(e.message); close('xato'); } });
    st.control.on('error', () => close('uzildi')); st.control.on('close', () => close('uzildi'));
    eat(first); sock.on('data', eat); sock.resume();
  } catch (e) { close('xato'); throw e; }
  const send = (m) => { if (st.closed) return false; const b = encode(m, st.size); if (!b) return false; st.control.write(b); return true; };
  send({ type: 'app', name: pkg });
  return { send, close: () => close(''), get size() { return st.size; }, get closed() { return st.closed; } };
}

module.exports = { VERSION, openStream, encode, videoParser, deviceParser, even, cut };

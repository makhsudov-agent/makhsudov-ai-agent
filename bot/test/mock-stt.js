'use strict';
// Soxta STT serveri (Groq/OpenAI mos): POST /v1/audio/transcriptions
const http = require('http');

function startMockStt() {
  const st = { mode: 'ok', text: 'kalkulyator veb-sayt yarat', requests: [], fail: {} };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('latin1');
      const field = (n) => (body.match(new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`)) || [])[1];
      const send0 = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.method === 'GET' && req.url.split('?')[0].endsWith('/models')) { // Gemini kalit tekshiruvi (wizard)
        st.requests.push({ provider: 'gemini-models', key: req.headers['x-goog-api-key'] });
        // eskirgan (2.5), lite va TTS modellar ham ro'yxatda: resolver faqat yangi "flash" ni tanlashi kerak
        const gm = (name) => ({ name: `models/${name}`, supportedGenerationMethods: ['generateContent'] });
        const models = [gm('gemini-2.5-flash'), gm('gemini-3.8-flash-lite'), gm('gemini-3.8-flash'), gm('gemini-3.8-flash-tts'), gm('gemini-3.1-flash-tts-preview'), { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] }];
        const k = req.headers['x-goog-api-key'];
        return (k === (st.validKey || 'AIzaVALIDKEY0123456789abcdefghijklmnopq') || /TEST/.test(k || '')) ? send0(200, { models }) : send0(400, { error: { message: 'API key not valid' } });
      }
      if (req.url.includes(':generateContent') && body.includes('responseModalities')) { // Gemini TTS
        st.requests.push({ provider: 'gemini-tts', url: req.url, body });
        if (st.fail.geminiTts) return send0(500, { error: { message: 'tts down' } });
        const pcm = Buffer.alloc(24000 * 2 * 0.4); // 0,4 s jimlik, 24 kHz mono
        return send0(200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16;codec=pcm;rate=24000', data: pcm.toString('base64') } }] } }] });
      }
      if (req.url.includes('/api/v1/tts/post')) { // Aisha
        st.requests.push({ provider: 'aisha', key: req.headers['x-api-key'] });
        if (st.fail.aisha) return send0(402, { detail: 'balans' });
        return send0(201, { audio_path: '/media/tts_audios/x.wav' });
      }
      if (req.url.startsWith('/media/tts_audios/')) {
        const pcm = Buffer.alloc(16000 * 2 * 0.3);
        const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
        res.writeHead(200, { 'content-type': 'audio/wav' }); return res.end(Buffer.concat([h, pcm]));
      }
      if (req.url.includes(':generateContent')) { // Gemini
        if ((st.retired || ['gemini-2.5-flash']).some((m) => req.url.includes(`/${m}:`))) {
          st.requests.push({ provider: 'gemini-gone', url: req.url });
          return send0(404, { error: { message: 'This model models/gemini-2.5-flash is no longer available to new users.' } });
        }
        if ((st.quotaOut || []).some((m) => req.url.includes(`/${m}:`))) {
          st.requests.push({ provider: 'gemini-quota', url: req.url });
          return send0(429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.' } });
        }
        if (body.includes('probe:')) { // model tanlash uchun kichik sinov so'rovi
          st.requests.push({ provider: 'gemini-probe', url: req.url });
          return send0(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
        }
        const isChat = body.includes('systemInstruction');
        st.requests.push({ provider: 'gemini', url: req.url, key: req.headers['x-goog-api-key'], hasAudio: body.includes('inline_data'), isChat, body: isChat ? body : undefined });
        if (st.fail.gemini) return send0(500, { error: { message: 'gemini down' } });
        return send0(200, { candidates: [{ content: { parts: [{ text: isChat ? (st.chatReply || 'Salom, eshitaman.') : st.text }] } }] });
      }
      if (req.url.endsWith('/speech-to-text')) { // ElevenLabs
        st.requests.push({ provider: 'elevenlabs', key: req.headers['xi-api-key'] });
        if (st.fail.elevenlabs) return send0(401, { detail: { message: `invalid key ${req.headers['xi-api-key']}` } });
        return send0(200, { text: st.text, language_code: 'uzb', language_probability: 0.97 });
      }
      const entry = {
        provider: 'groq', url: req.url, auth: req.headers.authorization, model: field('model'), language: field('language'),
        format: field('response_format'), fileName: (body.match(/name="file"; filename="([^"]+)"/) || [])[1], size: body.length,
      };
      st.requests.push(entry);
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (st.fail.groq) return send(500, { error: { message: 'groq down' } });
      if (st.mode === 'fail500') return send(500, { error: { message: 'internal error' } });
      if (st.mode === 'fail-echo-key') return send(401, { error: { message: `Invalid API key provided: ${req.headers.authorization}` } });
      if (st.mode === 'lang400' && entry.language) return send(400, { error: { message: 'language uz is not supported for this model' } });
      if (st.mode === 'empty') return send(200, { text: '   ', segments: [] });
      const lp = st.mode === 'lowconf' ? -1.3 : -0.05;
      return send(200, { text: st.text, language: entry.language || 'uz', segments: [{ avg_logprob: lp, no_speech_prob: 0.01 }] });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    resolve({ port, url: `http://127.0.0.1:${port}`, state: st, close: () => { server.closeAllConnections?.(); server.close(); } });
  }));
}

module.exports = { startMockStt };

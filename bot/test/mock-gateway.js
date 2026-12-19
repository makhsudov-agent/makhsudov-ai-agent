'use strict';
// Soxta OmniRoute / OpenAI-mos shlyuz: GET /v1/models, POST /v1/chat/completions, POST /v1/messages (Anthropic)
const http = require('http');

function startMockGateway({ key = 'gw-TESTKEY0123456789abcdef' } = {}) {
  const st = { key, requests: [], failChat: 0, models: ['combo/kibriddin', 'auto', 'glm/glm-5.2'] };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString();
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const auth = req.headers.authorization || '';
      st.requests.push({ method: req.method, url: req.url, auth, body });
      if (auth !== `Bearer ${st.key}`) return send(401, { error: { message: 'invalid api key' } });
      if (req.method === 'GET' && req.url.startsWith('/v1/models')) return send(200, { data: st.models.map((id) => ({ id })) });
      if (req.url.startsWith('/v1/chat/completions')) {
        if (st.failChat > 0) { st.failChat--; return send(429, { error: { message: 'rate limited' } }); }
        let m = {}; try { m = JSON.parse(body); } catch { /* bo'sh */ }
        return send(200, { choices: [{ message: { content: `Shlyuz javobi (${m.model}).` } }] });
      }
      return send(404, { error: { message: 'yo\'q' } });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    resolve({ port, url: `http://127.0.0.1:${port}`, state: st, close: () => { server.closeAllConnections?.(); server.close(); } });
  }));
}

module.exports = { startMockGateway };

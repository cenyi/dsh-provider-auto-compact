// Loopback reverse proxy for providers that only accept the official Codex
// client. It rewrites exactly one header — User-Agent — and forwards the
// caller's Authorization header untouched, so no key is ever read, stored, or
// logged here. Only the two fixed targets below are reachable.
import http from 'node:http';
import https from 'node:https';

export const PROXY_TARGETS = Object.freeze({
  keyruo: 'https://api.keyruo.com',
  xingchiapi: 'https://api.xingchiapi.com',
});

const CLIENT_UA = 'codex_cli_rs/0.180.0';

export function startProxy({ port = 18787, targets = PROXY_TARGETS } = {}) {
  const server = http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad request path' }));
      return;
    }
    const segment = url.pathname.split('/')[1] ?? '';
    const base = targets[segment];
    if (!base) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: `unknown provider "${segment}"` }));
      return;
    }
    const upstreamPath = url.pathname.slice(segment.length + 1) + url.search;
    const headers = { ...req.headers, host: new URL(base).host, 'user-agent': CLIENT_UA };
    const upstream = https.request(base + upstreamPath, { method: req.method, headers }, response => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    });
    upstream.on('error', error => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: error.message }));
    });
    req.on('aborted', () => upstream.destroy());
    req.pipe(upstream);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve({
        port: server.address().port,
        close: () => new Promise(done => server.close(() => done())),
      });
    });
  });
}

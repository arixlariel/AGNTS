#!/usr/bin/env node
// Agent Canvas — servidor local (sin dependencias). Solo escucha en 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createConfig } from './lib/config.mjs';
import { createSnapshot } from './lib/snapshot.mjs';
import { handleLayout } from './lib/layout.mjs';
import { createHitlQueue } from './lib/hitl.mjs';
import { createApiDispatcher } from './lib/api.mjs';
import { readJsonBody } from './lib/storage.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, 'public');
const args = new Set(process.argv.slice(2));
const PORT = Number(process.env.PORT) || 4747;
const forceDemo = args.has('--demo');
const config = createConfig(ROOT);

const MIME = { '.mjs': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json']);
const staticCache = new Map(); // file -> { etag, raw, gz }

let last = null, lastJson = '', lastSig = '', lastGz = null;
const clients = new Set();
const hitl = createHitlQueue({ onChange: () => refresh() });
const snapshot = createSnapshot({ root: ROOT, config, forceDemo, hitl });
const dispatchApi = createApiDispatcher({
  root: ROOT,
  config,
  getState: () => last || snapshot(),
  onMutate: () => refresh(),
});

function broadcast(chunk) {
  for (const c of clients) {
    try { c.write(chunk); } catch { clients.delete(c); }
  }
}

function refresh() {
  try {
    last = snapshot();
    const { now: _now, ...deterministic } = last;
    const sig = JSON.stringify(deterministic);
    if (sig !== lastSig) {
      lastSig = sig;
      lastJson = JSON.stringify(last);
      lastGz = null;
      broadcast(`data: ${lastJson}\n\n`);
    }
  } catch (e) { console.error('snapshot error', e); }
}
setInterval(refresh, 2000).unref();
setInterval(() => { if (clients.size) broadcast(': keepalive\n\n'); }, 25_000).unref();
refresh();

const HOST_OK = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
const wantsGzip = (req) => /\bgzip\b/i.test(req.headers['accept-encoding'] || '');

const server = http.createServer((req, res) => {
  if (!HOST_OK.test(req.headers.host || '')) { res.writeHead(403); return res.end('forbidden'); }
  const url = new URL(req.url, 'http://x');
  const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  if (handleLayout(req, res, url, ROOT)) return;

  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${lastJson}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/api/state') {
    const hdr = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    if (wantsGzip(req) && lastJson.length > 2048) {
      if (!lastGz) lastGz = zlib.gzipSync(lastJson, { level: 1 });
      res.writeHead(200, { ...hdr, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
      return res.end(lastGz);
    }
    res.writeHead(200, hdr);
    return res.end(lastJson);
  }
  if (url.pathname === '/api/session') {
    const out = dispatchApi({ route: req.url, method: req.method });
    return json(out.status, out.data);
  }
  if (url.pathname === '/api/activity') {
    dispatchApi({ route: req.url, method: req.method })
      .then((out) => json(out.status, out.data))
      .catch((e) => json(500, { error: e.message }));
    return;
  }
  if (url.pathname === '/api/config') {
    if (req.method === 'GET') { const out = dispatchApi({ route: req.url, method: 'GET' }); return json(out.status, out.data); }
    if (req.method === 'POST' && req.headers['x-agent-canvas'] === '1') {
      readJsonBody(req, 10_000)
        .then((b) => { const out = dispatchApi({ route: req.url, method: 'POST', body: b }); json(out.status, out.data); })
        .catch((e) => json(e.status || 400, { error: e.message }));
      return;
    }
    return json(405, { error: 'método no permitido' });
  }
  if (url.pathname === '/api/open-editor' || url.pathname === '/api/claims/release') {
    if (req.method !== 'POST' || req.headers['x-agent-canvas'] !== '1') return json(405, { error: 'método no permitido' });
    readJsonBody(req, 8_000)
      .then((b) => { const out = dispatchApi({ route: req.url, method: 'POST', body: b }); json(out.status, out.data); })
      .catch((e) => json(e.status || 400, { error: e.message }));
    return;
  }
  if (url.pathname === '/api/hooks/claude') {
    if (req.method !== 'POST') return json(405, { error: 'método no permitido' });
    readJsonBody(req, 64_000).then((payload) => {
      const { entry, promise } = hitl.enqueueClaudeHook(payload);
      req.on('close', () => { if (!res.writableEnded) hitl.cancel(entry.id); });
      promise.then((body) => { if (!res.writableEnded) json(200, body); });
    }).catch((e) => json(e.status || 400, { error: e.message }));
    return;
  }
  if (url.pathname === '/api/hitl/resolve') {
    if (req.method !== 'POST' || req.headers['x-agent-canvas'] !== '1') return json(405, { error: 'método no permitido' });
    readJsonBody(req, 8_000).then((b) => {
      const out = hitl.resolve(b.id, { decision: b.decision, reason: b.reason });
      if (!out) return json(404, { error: 'petición no encontrada o expirada' });
      if (out.error) return json(400, out);
      return json(200, out);
    }).catch((e) => json(e.status || 400, { error: e.message }));
    return;
  }

  let p; try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('bad request'); }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUB, p));
  const rel = path.relative(PUB, file);
  let st;
  try { st = !rel.startsWith('..') && !path.isAbsolute(rel) ? fs.statSync(file) : null; } catch { st = null; }
  if (!st || st.isDirectory()) { res.writeHead(404); return res.end('not found'); }

  const etag = `"${st.mtimeMs.toString(36)}-${st.size.toString(36)}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return res.end(); }

  const ext = path.extname(file);
  const ctype = MIME[ext] || 'application/octet-stream';
  let entry = staticCache.get(file);
  if (!entry || entry.etag !== etag) {
    const raw = fs.readFileSync(file);
    entry = { etag, raw, gz: COMPRESSIBLE.has(ext) && raw.length > 1024 ? zlib.gzipSync(raw, { level: 3 }) : null };
    staticCache.set(file, entry);
  }
  if (entry.gz && wantsGzip(req)) {
    res.writeHead(200, { 'Content-Type': ctype, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', ETag: etag, 'Cache-Control': 'no-cache' });
    return res.end(entry.gz);
  }
  res.writeHead(200, { 'Content-Type': ctype, ETag: etag, 'Cache-Control': 'no-cache' });
  res.end(entry.raw);
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `\n  El puerto ${PORT} ya está en uso. Cierra la otra instancia o usa otro: PORT=4748 node server.mjs\n` : `\n  No se pudo iniciar el servidor: ${e.message}\n`);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  const u = `http://127.0.0.1:${PORT}`;
  console.log(`\n  ✦ Agent Canvas  →  ${u}${forceDemo ? '   (modo demo)' : ''}\n`);
  if (args.has('--open')) {
    const [cmd, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', u]] : process.platform === 'darwin' ? ['open', [u]] : ['xdg-open', [u]];
    const c = spawn(cmd, a, { stdio: 'ignore', detached: true, windowsHide: true }); c.on('error', () => console.log(`  Abre ${u} en tu navegador`)); c.unref();
  }
});

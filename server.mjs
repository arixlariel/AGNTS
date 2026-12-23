#!/usr/bin/env node
// Standalone Ferrofluid Monolith server — zero dependencies, isolated on port 4794.
// Bridges live read/action endpoints to Agent Canvas (127.0.0.1:4747) without modifying Agent Canvas.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 4794;
const UPSTREAM = new URL(process.env.AGENT_CANVAS_URL || 'http://127.0.0.1:4747');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const HOST_OK = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

const IMPORT_MAP = `<script type="importmap">${JSON.stringify({ imports: {
  three: '/vendor/three/build/three.webgpu.js',
  'three/webgpu': '/vendor/three/build/three.webgpu.js',
  'three/tsl': '/vendor/three/build/three.tsl.js',
  'three/addons/': '/vendor/three/examples/jsm/',
} })}</script>`;

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, maxBytes = 16_000) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > maxBytes) {
        req.destroy();
        reject(new Error('payload too large'));
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

async function proxyJson(req, res, upstreamPath, { method = 'GET', requireHeader = false } = {}) {
  if (requireHeader && req.headers['x-monolith-ui'] !== '1') {
    return sendJson(res, 405, { error: 'missing x-monolith-ui header' });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const headers = { 'x-agent-canvas': '1' };
    let body;
    if (method === 'POST') {
      body = await readBody(req);
      headers['content-type'] = 'application/json';
    }
    const r = await fetch(`${UPSTREAM.origin}${upstreamPath}`, { method, headers, body, signal: ctrl.signal });
    clearTimeout(timer);
    const text = await r.text();
    res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(text);
  } catch (err) {
    clearTimeout(timer);
    sendJson(res, 502, { offline: true, upstream: UPSTREAM.origin, reason: err?.message || 'unreachable' });
  }
}

function proxySSE(req, res) {
  const upReq = http.request(
    {
      hostname: UPSTREAM.hostname,
      port: Number(UPSTREAM.port) || 4747,
      path: '/events',
      method: 'GET',
      headers: { Accept: 'text/event-stream', Host: UPSTREAM.host },
    },
    (upRes) => {
      if (upRes.statusCode !== 200) {
        upRes.resume();
        if (!res.headersSent) sendJson(res, 502, { offline: true, status: upRes.statusCode });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      upRes.pipe(res);
      upRes.on('end', () => { if (!res.writableEnded) res.end(); });
    },
  );
  upReq.on('error', () => {
    if (!res.headersSent) sendJson(res, 502, { offline: true, upstream: UPSTREAM.origin });
    else if (!res.writableEnded) res.end();
  });
  req.on('close', () => upReq.destroy());
  upReq.end();
}

const server = http.createServer((req, res) => {
  if (!HOST_OK.test(req.headers.host || '')) {
    res.writeHead(403);
    return res.end('forbidden');
  }
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, port: PORT, upstream: UPSTREAM.origin });
  }
  if (url.pathname === '/events') {
    return proxySSE(req, res);
  }
  if (url.pathname === '/api/live' || url.pathname === '/api/state') {
    return void proxyJson(req, res, '/api/state');
  }
  if (url.pathname === '/api/session') {
    const id = url.searchParams.get('id') || '';
    if (!id) return sendJson(res, 400, { error: 'missing id' });
    return void proxyJson(req, res, `/api/session?id=${encodeURIComponent(id)}`);
  }
  if (url.pathname === '/api/open-editor' && req.method === 'POST') {
    return void proxyJson(req, res, '/api/open-editor', { method: 'POST', requireHeader: true });
  }
  if (url.pathname === '/api/hitl/resolve' && req.method === 'POST') {
    return void proxyJson(req, res, '/api/hitl/resolve', { method: 'POST', requireHeader: true });
  }
  if (url.pathname === '/api/claims/release' && req.method === 'POST') {
    return void proxyJson(req, res, '/api/claims/release', { method: 'POST', requireHeader: true });
  }

  // three.js is served from node_modules; the import map is injected so index.html stays plain.
  if (url.pathname.startsWith('/vendor/three/')) {
    const root = path.join(ROOT, 'node_modules', 'three');
    const file = path.normalize(path.join(root, url.pathname.slice('/vendor/three/'.length)));
    if (!file.startsWith(root + path.sep) || !file.endsWith('.js') || !fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'max-age=3600' });
    return fs.createReadStream(file).pipe(res);
  }

  if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }

  let p;
  try {
    p = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    return res.end('bad request');
  }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUB, p));
  const rel = path.relative(PUB, file);
  if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    return res.end('not found');
  }
  if (path.extname(file) === '.html') {
    const html = fs.readFileSync(file, 'utf8').replace('<head>', `<head>\n  ${IMPORT_MAP}`);
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
    return res.end(html);
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} already in use.` : e.message);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  ◈ SYNAPSE // MONOLITH OS (Live Bridge -> ${UPSTREAM.origin}) -> http://127.0.0.1:${PORT}\n`);
});

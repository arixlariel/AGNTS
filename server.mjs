#!/usr/bin/env node
// Agent Canvas — servidor local (sin dependencias). Solo escucha en 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { collectClaude, collectCodex, collectAntigravity } from './lib/collectors.mjs';
import { createDemo } from './lib/demo.mjs';
import { createProjectResolver } from './lib/projects.mjs';
import { createSignals } from './lib/signals.mjs';
import { createConfig } from './lib/config.mjs';
import { createCompaction } from './lib/compaction.mjs';
import { createNotifier, send as sendNotification } from './lib/notify.mjs';
import { collectLocal } from './lib/local.mjs';
import { handleLayout } from './lib/layout.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, 'public');
const args = new Set(process.argv.slice(2));
const PORT = Number(process.env.PORT) || 4747;
const forceDemo = args.has('--demo');
const demo = createDemo();
const resolveProjects = createProjectResolver(ROOT);
const config = createConfig(ROOT);
const addSignals = createSignals(config);
const addCompaction = createCompaction();
const notifier = createNotifier(config);

const MIME = { '.mjs': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };

function snapshot() {
  const now = Date.now();
  const sources = [], sessions = [];
  for (const [id, label, fn] of [['claude', 'Claude Code', collectClaude], ['codex', 'Codex', collectCodex], ['antigravity', 'Antigravity', collectAntigravity], ['local', 'IAs locales', collectLocal]]) {
    try {
      const r = fn(now);
      sources.push({ id, label, found: r.found, count: r.sessions.length, error: r.error });
      sessions.push(...r.sessions);
    } catch (e) { sources.push({ id, label, found: false, count: 0, error: String(e.message || e) }); }
  }
  let isDemo = forceDemo;
  if (!forceDemo && !sessions.length) isDemo = true;
  const out = isDemo ? addCompaction(demo(now)) : addSignals(addCompaction(resolveProjects(sessions.map(({ _pending, _open, ...s }) => s), now)), now);
  out.sort((a, b) => b.lastActive - a.lastActive);
  return { now, demo: isDemo, sources: isDemo && forceDemo ? sources.map((s) => ({ ...s, found: true, count: out.filter((o) => o.tool === s.id).length })) : sources, sessions: out };
}

let last = null, lastJson = '';
const clients = new Set();
function refresh() {
  try {
    last = snapshot();
    notifier(last);
    const j = JSON.stringify(last);
    if (j !== lastJson) { lastJson = j; for (const c of clients) c.write(`data: ${j}\n\n`); }
  } catch (e) { console.error('snapshot error', e); }
}
setInterval(refresh, 2000);
refresh();

const HOST_OK = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
const server = http.createServer((req, res) => {
  if (!HOST_OK.test(req.headers.host || '')) { res.writeHead(403); return res.end('forbidden'); } // frena DNS rebinding en cualquier ruta
  const url = new URL(req.url, 'http://x');
  if (handleLayout(req, res, url, ROOT)) return;
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${lastJson}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/api/state') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(lastJson); }
  if (url.pathname === '/api/config') {
    // Solo desde esta misma página: exige Host local y una cabecera propia (un sitio externo no puede enviarla sin permiso CORS).
    const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
    if (req.method === 'GET') return json(200, { ...config.get(), platform: process.platform });
    if (req.method === 'POST' && req.headers['x-agent-canvas'] === '1') {
      let body = ''; req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
      req.on('end', () => { try { json(200, { ...config.set(JSON.parse(body || '{}')), platform: process.platform }); } catch { json(400, { error: 'JSON no válido' }); } });
      return;
    }
    return json(405, { error: 'método no permitido' });
  }
  if (url.pathname === '/api/notify-test' && req.method === 'POST' && req.headers['x-agent-canvas'] === '1') {
    sendNotification('Agent Canvas', 'Las notificaciones funcionan').then((r) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ...r, platform: process.platform })); });
    return;
  }
  let p; try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('bad request'); }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUB, p));
  const rel = path.relative(PUB, file);
  if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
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

#!/usr/bin/env node
// Agent Canvas: servidor local sin dependencias. Solo escucha en 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createApi } from './lib/api.mjs';
import { createConfig } from './lib/config.mjs';
import { createHitlQueue } from './lib/hitl.mjs';
import { createSnapshot } from './lib/snapshot.mjs';
import { dataDir, readJsonBody } from './lib/storage.mjs';
import { SEC, stat } from './lib/util.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(ROOT, 'public'), DIR = dataDir(ROOT);
const args = new Set(process.argv.slice(2)), forceDemo = args.has('--demo');
const PORT = Number(process.env.PORT || 4747);
const EVERY = 2 * SEC;
const MAX_LAG = 8 << 20; // una pestaña que no lee lo que se le manda no puede acumularlo sin fin

/* ───────── estado ───────── */
const config = createConfig(DIR), hitl = createHitlQueue({ onChange: () => refresh() });
const snapshot = createSnapshot({ dir: DIR, config, forceDemo, hitl });
const clients = new Set();
let state, json, sig, readAt = 0;

function refresh() {
  try {
    readAt = Date.now();
    const next = snapshot(readAt), { now, ...rest } = next, nextSig = JSON.stringify(rest);
    if (nextSig === sig) return;
    state = next; sig = nextSig; json = JSON.stringify(next);
    for (const c of clients) if (c.writableLength > MAX_LAG) c.destroy(); else c.write(`data: ${json}\n\n`);
  } catch (e) { console.error('No se pudo leer el estado:', e); }
}
/** Sin nadie mirando no se lee nada: se pone al día al preguntar. */
const fresh = () => { if (Date.now() - readAt > EVERY) refresh(); };
setInterval(() => { if (clients.size) refresh(); }, EVERY).unref();
setInterval(() => { for (const c of clients) c.write(': sigo aquí\n\n'); }, 25 * SEC).unref();
refresh();

const api = createApi({ dir: DIR, config, hitl, getState: () => { fresh(); return state; }, onChange: refresh });

/* ───────── peticiones ───────── */
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin',
  // los editores lo abren en un marco propio; ninguna web puede hacerlo
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self' vscode-webview: vscode-file:",
};
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };

function send(req, res, status, type, body, headers = {}) {
  const zip = body.length > 1400 && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store', ...headers, ...(zip && { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }) });
  res.end(zip ? zlib.gzipSync(body, { level: 1 }) : body);
}
const sendJson = (req, res, { status, data }) => send(req, res, status, 'application/json', JSON.stringify(data));

const isData = (pathname) => pathname === '/events' || pathname.startsWith('/api/');
/** Una web abierta en el navegador también alcanza 127.0.0.1: solo se atiende a esta página y a programas de esta máquina. */
function isForeign({ headers }, pathname) {
  const { host = '', origin } = headers, site = headers['sec-fetch-site'];
  const visit = headers['sec-fetch-mode'] === 'navigate' && !isData(pathname); // un enlace puede traer hasta aquí, pero no pedir datos
  return !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || (origin && origin !== `http://${host}`) || (site && !visit && !/^(same-origin|none)$/.test(site));
}

function openStream(req, res) {
  fresh();
  if (!json) return send(req, res, 503, 'text/plain; charset=utf-8', 'Sin datos todavía'); // la página lo vuelve a intentar
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  res.write(`data: ${json}\n\n`);
  clients.add(res);
  res.on('close', () => clients.delete(res));
}

/** El hook PermissionRequest de Claude Code se queda esperando hasta que alguien decide. */
async function claudeHook(req, res) {
  const asked = await readJsonBody(req, 256_000);
  if (!clients.size) return sendJson(req, res, { status: 200, data: {} }); // sin ninguna página abierta no hay quien conteste: que pregunte ya en su ventana
  const { id, answer } = hitl.ask(asked);
  res.on('close', () => hitl.cancel(id));
  const data = await answer;
  if (!res.destroyed) sendJson(req, res, { status: 200, data });
}

function sendFile(req, res, pathname) {
  const [, name, ext] = pathname.match(/^\/([\w-]+)\.(html|js|css)$/) || (pathname === '/' ? [0, 'index', 'html'] : []);
  const file = name && path.join(PUB, `${name}.${ext}`), st = file && stat(file);
  if (!st) return send(req, res, 404, 'text/plain; charset=utf-8', 'No existe');
  const headers = { ETag: `"${st.mtimeMs.toString(36)}-${st.size.toString(36)}"`, 'Cache-Control': 'no-cache' };
  if (req.headers['if-none-match'] === headers.ETag) return res.writeHead(304, headers).end();
  send(req, res, 200, TYPES[ext], fs.readFileSync(file), headers);
}

async function handle(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (isForeign(req, pathname)) return send(req, res, 403, 'text/plain; charset=utf-8', 'Solo desde esta máquina');
  if (pathname === '/events') return openStream(req, res);
  if (pathname === '/api/hooks/claude' && req.method === 'POST') return claudeHook(req, res);
  if (!isData(pathname)) return sendFile(req, res, pathname);
  if (req.method === 'GET') return sendJson(req, res, api({ route: req.url }));
  // esta cabecera obliga al navegador a pedir permiso antes de mandar nada desde otra web
  if (req.headers['x-agent-canvas'] !== '1') return sendJson(req, res, { status: 405, data: { error: 'método no permitido' } });
  sendJson(req, res, api({ route: req.url, method: req.method, body: await readJsonBody(req, 512 * 1024) }));
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
    const bad = e instanceof URIError || e.code === 'ERR_INVALID_URL';
    if (!bad && !e.status) console.error(req.method, req.url, e);
    sendJson(req, res, { status: bad ? 400 : e.status || 500, data: { error: bad ? 'dirección no válida' : e.status ? e.message : 'no se pudo completar' } });
  });
});
const stop = (why) => { console.error(`\n  ${why}\n`); process.exit(1); };
server.on('error', (e) => stop(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está en uso. Cierra la otra instancia o usa otro: PORT=4748 node server.mjs` : `No se pudo iniciar el servidor: ${e.message}`));
if (!(Number.isInteger(PORT) && PORT > 0 && PORT < 65_536)) stop(`PORT=${process.env.PORT} no es un puerto válido`);
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`\n  ✦ Agent Canvas  →  ${url}${forceDemo ? '   (modo demo)' : ''}\n`);
  if (!args.has('--open')) return;
  const [cmd, ...rest] = { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] || ['xdg-open', url];
  spawn(cmd, rest, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => console.log(`  Abre ${url} en tu navegador`)).unref();
});

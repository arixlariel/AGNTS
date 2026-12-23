#!/usr/bin/env node
// Agent Embryo: a local page over Agent Canvas. Serves the atlas and forwards the few calls it needs.
// Listens on 127.0.0.1 only, keeps nothing and never writes to Agent Canvas.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { canvasDir, findCanvas } from './canvas.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 4796), demo = process.argv.includes('--demo');
const canvas = demo ? { url: 'http://127.0.0.1:1' } : await findCanvas();
const UPSTREAM = new URL(canvas.url);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
/** Words, colours and tool names are Agent Canvas's: its copies are served when it is next door, ours otherwise. */
const SHARED = new Set(['palette.js', 'status.js', 'format.js', 'tools.js', 'away.js']);
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
};
const zipped = new Map(); // file -> { tag, body }

function send(req, res, status, type, body, headers = {}) {
  let out = body;
  const zip = body.length > 1200 && !type.startsWith('image/webp') && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (zip) out = zlib.gzipSync(body, { level: 6 });
  res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Content-Length': out.length, 'Cache-Control': 'no-store', ...headers, ...(zip && { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }) });
  res.end(req.method === 'HEAD' ? undefined : out);
}
const sendText = (req, res, status, text) => send(req, res, status, TYPES['.txt'], Buffer.from(text));
const sendJson = (req, res, status, data) => send(req, res, status, TYPES['.json'], Buffer.from(JSON.stringify(data)));

/** Any site open in the browser can reach 127.0.0.1: only this page and programs on this machine get an answer. */
function isForeign({ headers }, pathname) {
  const { host = '', origin } = headers, site = headers['sec-fetch-site'];
  const data = pathname === '/events' || pathname.startsWith('/api/');
  const visit = headers['sec-fetch-mode'] === 'navigate' && !data;
  return !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || Boolean(origin && origin !== `http://${host}`) || Boolean(site && !visit && !/^(same-origin|none)$/.test(site));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 4096) throw Object.assign(new Error('demasiado grande'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function forward(req, res, to) {
  const body = req.method === 'POST' ? await readBody(req) : undefined;
  try {
    const r = await fetch(new URL(to, UPSTREAM), { method: req.method, body, signal: AbortSignal.timeout(10_000), headers: { 'x-agent-canvas': '1', ...(body && { 'content-type': 'application/json' }) } });
    send(req, res, r.status, TYPES['.json'], Buffer.from(await r.arrayBuffer()));
  } catch { sendJson(req, res, 502, { offline: true, error: 'Agent Canvas no responde' }); }
}

function stream(req, res) {
  const up = http.get(new URL('/events', UPSTREAM), { headers: { accept: 'text/event-stream' } }, (from) => {
    if (from.statusCode !== 200) { from.resume(); return sendJson(req, res, 502, { offline: true }); }
    res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    from.pipe(res);
    from.on('error', () => res.destroy());
  });
  up.on('error', () => (res.headersSent ? res.destroy() : sendJson(req, res, 502, { offline: true })));
  res.on('close', () => up.destroy());
}

function sendFile(req, res, pathname) {
  let file = path.resolve(PUB, pathname === '/' ? 'index.html' : `.${pathname}`);
  const type = TYPES[path.extname(file)];
  if (!type || !file.startsWith(PUB + path.sep)) return sendText(req, res, 404, 'No existe');
  const name = path.basename(file);
  if (path.dirname(file) === path.join(PUB, 'canvas') && SHARED.has(name)) {
    const theirs = path.join(canvasDir(), 'public', name);
    if (fs.existsSync(theirs)) file = theirs;
  }
  const st = fs.statSync(file, { throwIfNoEntry: false });
  if (!st?.isFile()) return sendText(req, res, 404, 'No existe');
  const tag = `"${st.mtimeMs.toString(36)}-${st.size.toString(36)}"`, headers = { ETag: tag, 'Cache-Control': 'no-cache' };
  if (req.headers['if-none-match'] === tag) return res.writeHead(304, { ...HEADERS, ...headers }).end();
  send(req, res, 200, type, fs.readFileSync(file), headers);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), pathname = decodeURIComponent(url.pathname);
  if (pathname.includes('\0')) return sendText(req, res, 400, 'Petición no válida');
  if (isForeign(req, pathname)) return sendText(req, res, 403, 'Solo desde esta máquina');
  if (pathname === '/api/open-editor' || pathname === '/api/claims/release') {
    // the custom header forces a preflight, so no other site can open the editor or drop a claim
    if (req.method !== 'POST' || req.headers['x-embryo'] !== '1') return sendJson(req, res, 405, { error: 'método no permitido' });
    return forward(req, res, pathname);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(req, res, 405, { error: 'método no permitido' });
  if (pathname === '/events') return stream(req, res);
  if (pathname === '/api/state' || pathname === '/api/config') return forward(req, res, pathname);
  if (pathname === '/api/activity') return forward(req, res, `${pathname}?q=${encodeURIComponent((url.searchParams.get('q') || '').slice(0, 200))}`);
  if (pathname === '/api/session') return forward(req, res, `${pathname}?id=${encodeURIComponent((url.searchParams.get('id') || '').slice(0, 300))}`);
  if (demo && pathname === '/' && !url.search) { res.writeHead(302, { ...HEADERS, Location: '/?demo=1' }); return res.end(); }
  sendFile(req, res, pathname);
}

export const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
    const status = e instanceof URIError || e.code === 'ERR_INVALID_URL' ? 400 : e.status || 500;
    if (status === 500) console.error(req.method, req.url, e);
    sendJson(req, res, status, { error: status === 500 ? 'no se pudo completar' : 'petición no válida' });
  });
});
const stop = (why) => { console.error(why); process.exit(1); };
if (!(Number.isInteger(PORT) && PORT >= 0 && PORT < 65_536)) stop(`PORT=${process.env.PORT} no es un puerto válido`);
server.on('error', (e) => stop(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está en uso: PORT=4797 npm start` : e.message));
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Agent Embryo  →  http://127.0.0.1:${server.address().port}${demo ? '  (demo)' : `  (Agent Canvas: ${UPSTREAM.origin}${canvas.note ? `, ${canvas.note}` : ''})`}`);
});

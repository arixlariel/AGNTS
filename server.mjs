#!/usr/bin/env node
// Ferrofluid office: a local page over Agent Canvas. Serves the 3D app and forwards the few calls it needs.
// Listens on 127.0.0.1 only and never modifies Agent Canvas.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { findAgentCanvas } from './agent-canvas.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, 'public');
const THREE = path.join(ROOT, 'node_modules', 'three');
const PORT = Number(process.env.PORT || 4794);
const canvas = await findAgentCanvas();
const UPSTREAM = new URL(canvas.url);
if (canvas.note) console.log(`Agent Canvas: ${canvas.note}`);
const MAX_BODY = 16_000;

const TYPES = { '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const IMPORT_MAP = JSON.stringify({ imports: {
  three: '/vendor/three/build/three.webgpu.js',
  'three/webgpu': '/vendor/three/build/three.webgpu.js',
  'three/tsl': '/vendor/three/build/three.tsl.js',
  'three/addons/': '/vendor/three/examples/jsm/',
} });
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy': `default-src 'none'; script-src 'self' 'sha256-${createHash('sha256').update(IMPORT_MAP).digest('base64')}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
};

function send(res, status, type, body, cache = 'no-store') {
  res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Cache-Control': cache });
  res.end(body);
}
const sendJson = (res, status, data) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(data));
const sendText = (res, status, text) => send(res, status, 'text/plain; charset=utf-8', text);

/** Any site open in the browser can reach 127.0.0.1: only this page and programs on this machine get an answer. */
function isForeign({ headers }, pathname) {
  const { host = '', origin } = headers, site = headers['sec-fetch-site'];
  const data = pathname === '/events' || pathname.startsWith('/api/');
  const visit = headers['sec-fetch-mode'] === 'navigate' && !data; // a link may open the page, not ask for data
  return !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || (origin && origin !== `http://${host}`) || (site && !visit && !/^(same-origin|none)$/.test(site));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('payload too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function forward(req, res, upstreamPath) {
  const post = req.method === 'POST';
  // the custom header forces a preflight, so no other site can make the editor open
  if (post && req.headers['x-monolith-ui'] !== '1') return sendJson(res, 405, { error: 'missing x-monolith-ui header' });
  const body = post ? await readBody(req) : undefined;
  try {
    const r = await fetch(new URL(upstreamPath, UPSTREAM), {
      method: req.method, body, signal: AbortSignal.timeout(10_000),
      headers: { 'x-agent-canvas': '1', ...(post && { 'content-type': 'application/json' }) },
    });
    send(res, r.status, 'application/json; charset=utf-8', await r.text());
  } catch (e) {
    sendJson(res, 502, { offline: true, error: 'Agent Canvas is not answering', reason: e.name });
  }
}

// The page's log covers 24 hours; Agent Canvas hands that out one conversation at a time (its last 100 actions each).
async function history(res) {
  const get = async (p) => {
    const r = await fetch(new URL(p, UPSTREAM), { headers: { 'x-agent-canvas': '1' }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };
  try {
    const { sessions = [] } = await get('/api/state'), since = Date.now() - 86_400_000, events = [];
    const recent = sessions.filter((s) => s.lastActive >= since).slice(0, 150);
    for (let i = 0; i < recent.length; i += 8) {
      await Promise.all(recent.slice(i, i + 8).map(async ({ id }) => {
        const detail = await get(`/api/session?id=${encodeURIComponent(id)}`).catch(() => null);
        for (const e of detail?.events || []) if (e.t >= since && e.text) events.push({ id, t: e.t, kind: e.kind, text: e.text });
      }));
    }
    sendJson(res, 200, { events: events.sort((a, b) => a.t - b.t).slice(-3000) });
  } catch (e) {
    sendJson(res, 502, { offline: true, error: 'Agent Canvas is not answering', reason: e.name });
  }
}

function stream(req, res) {
  const up = http.get(new URL('/events', UPSTREAM), { headers: { accept: 'text/event-stream' } }, (from) => {
    if (from.statusCode !== 200) { from.resume(); return sendJson(res, 502, { offline: true, status: from.statusCode }); }
    res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    from.pipe(res);
    from.on('error', () => res.destroy());
  });
  up.on('error', () => (res.headersSent ? res.destroy() : sendJson(res, 502, { offline: true })));
  res.on('close', () => up.destroy());
}

function sendFile(res, pathname) {
  const vendor = pathname.startsWith('/vendor/three/');
  const root = vendor ? THREE : PUB;
  const rel = vendor ? pathname.slice('/vendor/three/'.length) : pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.resolve(root, rel);
  const type = TYPES[path.extname(file)];
  if (!type || !file.startsWith(root + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return sendText(res, 404, 'not found');
  let body = fs.readFileSync(file);
  if (type === TYPES['.html']) body = body.toString().replace('<head>', `<head>\n  <script type="importmap">${IMPORT_MAP}</script>`);
  send(res, 200, type, body, vendor ? 'max-age=3600' : 'no-cache');
}

// changes whenever a file of the page does: an open tab reloads itself on it
function version() {
  const files = fs.readdirSync(PUB, { recursive: true });
  return `${files.length}:${Math.max(...files.map((f) => fs.statSync(path.join(PUB, f), { throwIfNoEntry: false })?.mtimeMs || 0))}`;
}

const POSTS = new Set(['/api/open-editor']);
// read as they are: live state, the saved map of projects and the thresholds Agent Canvas is using
const READS = new Set(['/api/state', '/api/layout', '/api/config']);

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const pathname = decodeURIComponent(url.pathname);
  if (isForeign(req, pathname)) return sendText(res, 403, 'forbidden');
  if (POSTS.has(pathname)) return req.method === 'POST' ? forward(req, res, pathname) : sendJson(res, 405, { error: 'method not allowed' });
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'method not allowed' });
  if (pathname === '/events') return stream(req, res);
  if (READS.has(pathname)) return forward(req, res, pathname);
  if (pathname === '/api/version') return send(res, 200, 'text/plain; charset=utf-8', version(), 'no-store');
  if (pathname === '/api/history') return history(res);
  if (pathname === '/api/activity') return forward(req, res, `/api/activity?q=${encodeURIComponent((url.searchParams.get('q') || '').slice(0, 200))}`);
  if (pathname === '/api/session') return forward(req, res, `/api/session?id=${encodeURIComponent(url.searchParams.get('id') || '')}`);
  if (pathname === '/favicon.ico') { res.writeHead(204, HEADERS); return res.end(); }
  if (pathname.includes('\0')) return sendText(res, 400, 'bad request');
  sendFile(res, pathname);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
    const status = e instanceof URIError || e.code === 'ERR_INVALID_URL' ? 400 : e.status || 500;
    if (status === 500) console.error(req.method, req.url, e);
    sendJson(res, status, { error: status === 413 ? 'payload too large' : status === 400 ? 'bad request' : 'could not complete' });
  });
});
const stop = (why) => { console.error(why); process.exit(1); };
if (!(Number.isInteger(PORT) && PORT >= 0 && PORT < 65_536)) stop(`PORT=${process.env.PORT} is not a valid port`);
server.on('error', (e) => stop(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use.` : e.message));
server.listen(PORT, '127.0.0.1', () => console.log(`Ferrofluid office -> http://127.0.0.1:${server.address().port}  (Agent Canvas: ${UPSTREAM.origin})`));

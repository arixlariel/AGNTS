#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { APPS, createServer } from './http.mjs';
import { createApi } from './lib/api.mjs';
import { createConfig } from './lib/config.mjs';
import { createSnapshot } from './lib/snapshot.mjs';
import { dataDir } from './lib/storage.mjs';
import { SEC } from './lib/util.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), DIR = dataDir(path.join(ROOT, 'data'));
const args = process.argv.slice(2), forceDemo = args.includes('--demo');
const stop = (why) => { console.error(`\n  ${why}\n`); process.exit(1); };
const named = args.filter((a) => !a.startsWith('--')), ids = named.length ? named : Object.keys(APPS);
for (const id of ids) if (!Object.hasOwn(APPS, id)) stop(`There is no "${id}" view. Available: ${Object.keys(APPS).join(', ')}`);
if (process.env.PORT !== undefined && ids.length > 1) stop('PORT only works when starting one view: node backend/server.mjs canvas');
const portOf = (id) => Number(process.env.PORT ?? APPS[id].port);
for (const id of ids) if (!(Number.isInteger(portOf(id)) && portOf(id) >= 0 && portOf(id) < 65_536)) stop(`PORT=${process.env.PORT} is not a valid port`);

const EVERY = 2 * SEC;
const MAX_LAG = 8 << 20;

const config = createConfig(DIR), snapshot = createSnapshot({ dir: DIR, config, forceDemo });
const clients = new Set();
let state, json, sig, readAt = 0;

function refresh() {
  try {
    readAt = Date.now();
    const next = snapshot(readAt), { now, ...rest } = next, nextSig = JSON.stringify(rest);
    if (nextSig === sig) return;
    state = next; sig = nextSig; json = JSON.stringify(next);
    for (const c of clients) if (c.writableLength > MAX_LAG) c.destroy(); else c.write(`data: ${json}\n\n`);
  } catch (e) { console.error('Could not read the state:', e); }
}
const fresh = () => { if (Date.now() - readAt > EVERY) refresh(); };
setInterval(() => { if (clients.size) refresh(); }, EVERY).unref();
setInterval(() => { for (const c of clients) c.write(': keep-alive\n\n'); }, 25 * SEC).unref();
refresh();

const api = createApi({ dir: DIR, config, getState: () => { fresh(); return state; }, onChange: refresh });
function stream(res, headers) {
  fresh();
  if (!json) return res.writeHead(503, headers).end();
  res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  res.write(`data: ${json}\n\n`);
  clients.add(res);
  res.on('close', () => clients.delete(res));
}

function open(url) {
  const [cmd, ...rest] = { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] || ['xdg-open', url];
  spawn(cmd, rest, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => console.log(`  Open ${url} in your browser`)).unref();
}
for (const id of ids) {
  const server = createServer(id, { api, stream }), port = portOf(id);
  server.on('error', (e) => stop(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Close the other instance or use another: PORT=4790 node backend/server.mjs ${id}` : `Could not start the server: ${e.message}`));
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}`;
    console.log(`  ✦ ${APPS[id].name}  →  ${url}${forceDemo ? '   (demo mode)' : ''}`);
    if (args.includes('--open')) open(url);
  });
}

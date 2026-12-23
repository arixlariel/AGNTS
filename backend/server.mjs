#!/usr/bin/env node
// Arranca las vistas sobre una sola lectura de datos: `node backend/server.mjs [canvas|ferrofluid|origami…] [--demo] [--open]`.
// Sin nombres arrancan las tres. Solo escuchan en 127.0.0.1.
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
for (const id of ids) if (!Object.hasOwn(APPS, id)) stop(`No hay ninguna vista «${id}». Las que hay: ${Object.keys(APPS).join(', ')}`);
if (process.env.PORT !== undefined && ids.length > 1) stop('PORT solo vale al arrancar una vista: node backend/server.mjs canvas');
const portOf = (id) => Number(process.env.PORT ?? APPS[id].port);
for (const id of ids) if (!(Number.isInteger(portOf(id)) && portOf(id) >= 0 && portOf(id) < 65_536)) stop(`PORT=${process.env.PORT} no es un puerto válido`);

const EVERY = 2 * SEC;
const MAX_LAG = 8 << 20; // una pestaña que no lee lo que se le manda no puede acumularlo sin fin

/* ───────── estado, común a todas ───────── */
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
  } catch (e) { console.error('No se pudo leer el estado:', e); }
}
/** Sin nadie mirando no se lee nada: se pone al día al preguntar. */
const fresh = () => { if (Date.now() - readAt > EVERY) refresh(); };
setInterval(() => { if (clients.size) refresh(); }, EVERY).unref();
setInterval(() => { for (const c of clients) c.write(': sigo aquí\n\n'); }, 25 * SEC).unref();
refresh();

const api = createApi({ dir: DIR, config, getState: () => { fresh(); return state; }, onChange: refresh });
function stream(res, headers) {
  fresh();
  if (!json) return res.writeHead(503, headers).end(); // la página lo vuelve a intentar
  res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  res.write(`data: ${json}\n\n`);
  clients.add(res);
  res.on('close', () => clients.delete(res));
}

/* ───────── una puerta por vista ───────── */
function open(url) {
  const [cmd, ...rest] = { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] || ['xdg-open', url];
  spawn(cmd, rest, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => console.log(`  Abre ${url} en tu navegador`)).unref();
}
for (const id of ids) {
  const server = createServer(id, { api, stream }), port = portOf(id);
  server.on('error', (e) => stop(e.code === 'EADDRINUSE' ? `El puerto ${port} ya está en uso. Cierra la otra instancia o usa otro: PORT=4790 node backend/server.mjs ${id}` : `No se pudo iniciar el servidor: ${e.message}`));
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}`;
    console.log(`  ✦ ${APPS[id].name}  →  ${url}${forceDemo ? '   (modo demo)' : ''}`);
    if (args.includes('--open')) open(url);
  });
}

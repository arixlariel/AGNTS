// Disposición del lienzo (posición de cada cluster) guardada en el servidor.
import path from 'node:path';
import { readJsonCached, writeJsonAtomic, readJsonBody } from './storage.mjs';

const NAME = 'canvas.layout.json', MAX = 512 * 1024;

export function readLayout(dir) {
  const o = readJsonCached(path.join(dir, NAME), () => ({}));
  return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
}

function clean(o) {
  const out = {}; let n = 0;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  for (const [k, v] of Object.entries(o)) {
    if (++n > 5000) break;
    if (typeof k === 'string' && k.length < 600 && Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Math.abs(v[0]) < 1e6 && Math.abs(v[1]) < 1e6) {
      out[k] = [Math.round(v[0] * 10) / 10, Math.round(v[1] * 10) / 10];
    }
  }
  return out;
}

export function writeLayout(dir, value) {
  const o = clean(value); if (!o) return null;
  if (!Object.keys(o).some((k) => k.startsWith('pos2:'))) {
    const prev = readLayout(dir);
    for (const [k, v] of Object.entries(prev)) if (k.startsWith('pos2:')) o[k] = v;
  }
  writeJsonAtomic(path.join(dir, NAME), o, false);
  return Object.keys(o).length;
}

export function handleLayout(req, res, url, dir) {
  if (url.pathname !== '/api/layout') return false;
  const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) { send(403, { error: 'host no permitido' }); return true; }
  if (req.method === 'GET') { send(200, readLayout(dir)); return true; }
  if (req.method === 'POST' || req.method === 'PUT') {
    const org = req.headers.origin; let same = !org;
    if (org) { try { same = new URL(org).host === req.headers.host; } catch { same = false; } }
    if (!same) { send(403, { error: 'origen no permitido' }); return true; }
    readJsonBody(req, MAX)
      .then((o) => {
        const n = writeLayout(dir, o);
        if (n === null) return send(400, { error: 'formato no válido' });
        send(200, { ok: true, n });
      })
      .catch((e) => send(e.status || 400, { error: e.message || 'formato no válido' }));
    return true;
  }
  send(405, { error: 'método no permitido' }); return true;
}

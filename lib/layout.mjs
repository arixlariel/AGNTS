// Disposición del lienzo (posición de cada cluster) guardada en el servidor, para que sea la misma en cualquier vista que hable con él.
// Uso en server.mjs, al principio del manejador de peticiones:  if (handleLayout(req, res, url, DIR)) return;   (DIR = carpeta donde vive canvas.config.json)
import fs from 'node:fs';
import path from 'node:path';

const NAME = 'canvas.layout.json', MAX = 256 * 1024;

export function readLayout(dir) { try { const o = JSON.parse(fs.readFileSync(path.join(dir, NAME), 'utf8')); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }

function clean(o) {
  const out = {}; let n = 0;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  for (const [k, v] of Object.entries(o)) {
    if (++n > 2000) break;
    if (typeof k === 'string' && k.length < 600 && Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Math.abs(v[0]) < 1e6 && Math.abs(v[1]) < 1e6) out[k] = [Math.round(v[0] * 10) / 10, Math.round(v[1] * 10) / 10];
  }
  return out;
}

export function handleLayout(req, res, url, dir) {
  if (url.pathname !== '/api/layout') return false;
  const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  // solo con Host local (igual que /api/config): una web externa no puede llegar aquí haciendo apuntar su dominio a 127.0.0.1
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) { send(403, { error: 'host no permitido' }); return true; }
  if (req.method === 'GET') { send(200, readLayout(dir)); return true; }
  if (req.method === 'POST' || req.method === 'PUT') {
    // solo desde la propia página (mismo origen); un Origin ilegible (p. ej. "null") se rechaza sin romper el servidor
    const org = req.headers.origin; let same = !org;
    if (org) { try { same = new URL(org).host === req.headers.host; } catch { same = false; } }
    if (!same) { send(403, { error: 'origen no permitido' }); return true; }
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX) { send(413, { error: 'demasiado grande' }); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (size > MAX) return;
      let o; try { o = clean(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { o = null; }
      if (!o) return send(400, { error: 'formato no válido' });
      try { const f = path.join(dir, NAME), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o)); fs.renameSync(tmp, f); send(200, { ok: true, n: Object.keys(o).length }); } catch { send(500, { error: 'no se pudo guardar' }); }
    });
    return true;
  }
  send(405, { error: 'método no permitido' }); return true;
}

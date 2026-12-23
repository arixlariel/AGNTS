// Archivos propios y ajenos: lectura con caché, que solo se repite si han cambiado, y escritura de una sola vez.
import fs from 'node:fs';
import path from 'node:path';

/** Dónde se guardan ajustes, disposición y reservas: junto al programa, o en AGENT_CANVAS_DATA si se indica. */
export function dataDir(root) {
  const dir = process.env.AGENT_CANVAS_DATA ? path.resolve(process.env.AGENT_CANVAS_DATA) : root;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const cache = new Map(); // archivo -> { sig, data }
const sigOf = (st) => `${st.mtimeMs}:${st.size}`;

/** Lo que `parse` saque del archivo, o `fallback` si no existe o no se entiende. */
export function readCached(file, fallback, parse) {
  try {
    const sig = sigOf(fs.statSync(file)), hit = cache.get(file);
    if (hit?.sig === sig) return hit.data;
    let data = fallback;
    try { data = parse(fs.readFileSync(file, 'utf8')); } catch { /* a medio escribir o dañado: vale lo de por defecto hasta que cambie */ }
    cache.set(file, { sig, data });
    return data;
  } catch {
    cache.delete(file);
    return fallback;
  }
}
/** Igual, de un JSON con la forma esperada: un objeto, o una lista si `fallback` lo es. */
export const readJsonCached = (file, fallback = {}, pick = (x) => x) => readCached(file, fallback, (text) => {
  const v = JSON.parse(text);
  return v && typeof v === 'object' && Array.isArray(v) === Array.isArray(fallback) ? pick(v) : fallback;
});

export function writeJsonAtomic(file, data, pretty = false, mode = 0o666) {
  const text = pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, text, { mode });
    fs.renameSync(tmp, file);
  } catch {
    try { fs.unlinkSync(tmp); } catch {}
    fs.writeFileSync(file, text, { mode });
  }
  try { cache.set(file, { sig: sigOf(fs.statSync(file)), data }); } catch { cache.delete(file); }
}

export function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [], fail = (status, message) => reject(Object.assign(new Error(message), { status }));
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= maxBytes) chunks.push(c); else fail(413, 'petición demasiado grande'); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { fail(400, 'JSON no válido'); } });
    req.on('error', reject);
  });
}

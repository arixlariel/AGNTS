import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;

export function readTail(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    let s = buf.toString('utf8');
    if (size > len) s = s.slice(s.indexOf('\n') + 1); // descarta línea cortada
    return s;
  } finally { fs.closeSync(fd); }
}

export function readHead(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.toString('utf8', 0, n);
  } finally { fs.closeSync(fd); }
}

export function parseLines(text) {
  const out = [];
  for (const l of text.split('\n')) {
    if (!l || l[0] !== '{') continue;
    try { out.push(JSON.parse(l)); } catch { /* línea parcial */ }
  }
  return out;
}

export function walk(dir, { maxDepth = 3, test, minMtime = 0 } = {}, depth = 0, out = []) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < maxDepth) walk(p, { maxDepth, test, minMtime }, depth + 1, out); }
    else if (e.isFile() && (!test || test(e.name))) {
      try { const st = fs.statSync(p); if (st.mtimeMs >= minMtime) out.push({ file: p, mtime: st.mtimeMs, size: st.size }); } catch {}
    }
  }
  return out;
}

export const clip = (s, n = 90) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

/** Nombre de carpeta válido para rutas POSIX y Windows (separadores / y \), venga de donde venga la sesión. */
export const base = (p) => {
  if (!p) return '';
  const s = String(p).replace(/[\\/]+$/, '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i >= 0 ? s.slice(i + 1) : s;
};

/** file:///C:/x, file:///home/x, file://host/share -> ruta nativa. Si no es URI, devuelve la ruta tal cual. */
export function fromFileUri(u) {
  const s = String(u || '');
  if (!/^file:/i.test(s)) return s;
  try { return fileURLToPath(s); } catch {
    try { return decodeURIComponent(s.replace(/^file:\/\/(\/(?=[A-Za-z]:))?/i, '')); } catch { return s.replace(/^file:\/\//i, ''); }
  }
}

/** Sistemas de archivos que ignoran mayúsculas por defecto (Windows, macOS). */
export const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';
export const pathKey = (p) => (CASE_INSENSITIVE ? String(p).toLowerCase() : String(p));

export const HOME = os.homedir();
export const dirIfExists = (p) => { try { return p && fs.statSync(p).isDirectory() ? p : null; } catch { return null; } };

/** Estado visual a partir de la antigüedad de la actividad. */
export function stateFromAge(age, hot) {
  if (hot) return 'working';
  if (age < 12 * SEC) return 'working';
  if (age < 12 * MIN) return 'idle';
  return 'away';
}

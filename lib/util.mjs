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
    const buf = Buffer.allocUnsafe(len);
    fs.readSync(fd, buf, 0, len, size - len);
    let s = buf.toString('utf8');
    if (size > len) {
      const nl = s.indexOf('\n');
      s = nl >= 0 ? s.slice(nl + 1) : '';
    }
    return s;
  } finally { fs.closeSync(fd); }
}

export function readHead(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const len = Math.min(size, bytes);
    const buf = Buffer.allocUnsafe(len);
    const n = fs.readSync(fd, buf, 0, len, 0);
    return buf.toString('utf8', 0, n);
  } finally { fs.closeSync(fd); }
}

export function readHeadTail(file, headBytes, tailBytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    if (size <= headBytes + tailBytes) {
      const buf = Buffer.allocUnsafe(size);
      const n = fs.readSync(fd, buf, 0, size, 0);
      const text = buf.toString('utf8', 0, n);
      return { head: text, tail: text, single: true };
    }
    const hBuf = Buffer.allocUnsafe(headBytes);
    const hLen = fs.readSync(fd, hBuf, 0, headBytes, 0);
    const tBuf = Buffer.allocUnsafe(tailBytes);
    const tLen = fs.readSync(fd, tBuf, 0, tailBytes, size - tailBytes);
    let tail = tBuf.toString('utf8', 0, tLen);
    const nl = tail.indexOf('\n');
    tail = nl >= 0 ? tail.slice(nl + 1) : '';
    return { head: hBuf.toString('utf8', 0, hLen), tail, single: false };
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

export const normDir = (p) => {
  const s = fromFileUri(String(p || '')).trim();
  if (!s) return '';
  return s.length > 1 && !/^[A-Za-z]:[\\/]?$/.test(s) ? s.replace(/[\\/]+$/, '') : s;
};
export const isVirtualCwd = (p) => /^local:(ias|apis)$/.test(String(p || ''));
export const isCodexScratchDir = (p) => /[\\/]documents[\\/]codex[\\/]\d{4}-\d{2}-\d{2}(?:[\\/]|$)/i.test(normDir(p));
export const isScratchDir = (p, home = os.homedir()) => {
  const d = normDir(p);
  if (!d) return false;
  if (isCodexScratchDir(d)) return true;
  const h = normDir(home);
  if (h) {
    const dk = pathKey(d), hk = pathKey(h);
    if (dk.startsWith(hk + '/') || dk.startsWith(hk + '\\')) return false;
  }
  if (/^(\/private)?\/tmp(?:\/|$)/i.test(d)) return true;
  if (/^\/var\/folders\//i.test(d)) return true;
  if (/[\\/]appdata[\\/]local[\\/]temp(?:[\\/]|$)/i.test(d)) return true;
  return false;
};
export function isHomeDir(p, home = os.homedir(), env = process.env) {
  const target = normDir(p);
  if (!target) return false;
  const homes = [home, env.USERPROFILE].map(normDir).filter(Boolean);
  const tk = pathKey(target);
  if (homes.some((h) => pathKey(h) === tk)) return true;
  try {
    const rt = pathKey(normDir((fs.realpathSync.native || fs.realpathSync)(target)));
    return homes.some((h) => { try { return pathKey(normDir((fs.realpathSync.native || fs.realpathSync)(h))) === rt; } catch { return pathKey(h) === rt; } });
  } catch { return false; }
}
export function isValidProjectSession(s, home = os.homedir(), env = process.env) {
  if (!s || !s.cwd || !s.project) return false;
  if (isVirtualCwd(s.cwd)) return true;
  return !isHomeDir(s.cwd, home, env) && !isScratchDir(s.cwd, home);
}

/** Estado visual a partir de la antigüedad de la actividad. */
export function stateFromAge(age, hot) {
  if (hot) return 'working';
  if (age < 12 * SEC) return 'working';
  if (age < 12 * MIN) return 'idle';
  return 'away';
}

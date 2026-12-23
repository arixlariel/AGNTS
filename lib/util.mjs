// Piezas comunes del servidor: tiempo, textos y rutas de Windows, macOS y Linux.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const HOME = os.homedir();

const CONTROL = '\\x00-\\x1f\\x7f-\\x9f', BLANKS = new RegExp(`[\\s${CONTROL}]+`, 'g'), ODD_PATH = new RegExp(`[${CONTROL}]`);
/** En una sola línea y sin códigos de control: en una terminal podrían cambiar lo que se ve o escribir en el portapapeles. */
export const oneLine = (s) => String(s ?? '').replace(BLANKS, ' ').trim();
/** Una línea de `n` caracteres como mucho. De un texto enorme se copia solo el principio: un trozo suyo lo mantendría entero en memoria. */
export function clip(s, n = 90) {
  s = String(s ?? '');
  const lim = n * 4 + 256, cut = s.length > lim;
  if (cut) s = Buffer.from(s.slice(0, lim)).toString();
  s = oneLine(s);
  return s.length > n || cut ? s.slice(0, n - 1) + '…' : s;
}

/** Último tramo de una ruta POSIX o Windows, venga de donde venga la sesión. */
export const base = (p) => {
  const s = String(p || '').replace(/[\\/]+$/, '');
  return s.slice(Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')) + 1);
};

/** file:///C:/x, file:///home/x, file://host/share -> ruta nativa. Si no es URI, devuelve la ruta tal cual. */
export function fromFileUri(u) {
  const s = String(u || '');
  if (!/^file:/i.test(s)) return s;
  try { return fileURLToPath(s); } catch {
    try { return decodeURIComponent(s.replace(/^file:\/\/(\/(?=[A-Za-z]:))?/i, '')); } catch { return s.replace(/^file:\/\//i, ''); }
  }
}

export const stat = (p) => { try { return fs.statSync(p); } catch { return null; } };
export const realpath = (p) => fs.realpathSync.native(p);

// Windows y macOS no distinguen mayúsculas en las rutas; Linux sí
const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';
export const pathKey = (p) => (CASE_INSENSITIVE ? String(p).toLowerCase() : String(p));
/** Clave de la carpeta de verdad, aunque se llegue por un enlace. */
const realKey = (p) => { try { return pathKey(normDir(realpath(p))); } catch { return pathKey(p); } };

export const normDir = (p) => {
  const s = fromFileUri(String(p || '')).trim();
  return s.length > 1 && !/^[A-Za-z]:[\\/]?$/.test(s) ? s.replace(/[\\/]+$/, '') : s;
};

/** Carpetas donde una herramienta puede guardar lo suyo: la de su variable de entorno, ~/.nombre y la de XDG, sin repetir. */
export function toolDirs(name, envVar, { home = HOME, env = process.env } = {}) {
  const dirs = [env[envVar], path.join(home, `.${name}`), path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), name)].filter(Boolean);
  return [...new Map(dirs.reverse().map((d) => [realKey(d), d])).values()].reverse();
}

export const isVirtualCwd = (p) => /^local:(ias|apis)$/.test(String(p || ''));
export const isCodexScratchDir = (p) => /[\\/]documents[\\/]codex[\\/]\d{4}-\d{2}-\d{2}(?:[\\/]|$)/i.test(normDir(p));
export function isScratchDir(p, home = HOME) {
  const d = normDir(p), h = normDir(home);
  if (!d) return false;
  if (isCodexScratchDir(d)) return true;
  if (h && /^[\\/]/.test(pathKey(d).slice(pathKey(h).length)) && pathKey(d).startsWith(pathKey(h))) return false;
  return /^(\/private)?\/tmp(?:\/|$)|^\/var\/folders\/|[\\/]appdata[\\/]local[\\/]temp(?:[\\/]|$)/i.test(d);
}
export function isHomeDir(p, home = HOME, env = process.env) {
  const d = normDir(p);
  if (!d) return false;
  const homes = [home, env.USERPROFILE].map(normDir).filter(Boolean);
  return homes.some((h) => pathKey(h) === pathKey(d)) || homes.some((h) => realKey(h) === realKey(d));
}
/** ¿Es una carpeta de proyecto? Fuera quedan las conversaciones sueltas: las de la carpeta personal y las temporales. */
export const isProjectDir = (cwd, home = HOME, env = process.env) => typeof cwd === 'string' && cwd.length < 4096 && !ODD_PATH.test(cwd) && Boolean(base(cwd)) && !isHomeDir(cwd, home, env) && !isScratchDir(cwd, home);

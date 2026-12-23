// Disposición del lienzo (posición, tamaño y estilo de cada proyecto), para que sea la misma en todos los navegadores.
import path from 'node:path';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';

const fileOf = (dir) => path.join(dir, 'canvas.layout.json');
const KEY = /^(pos2|rt5|item5|species6|style1):/;
const valid = ([k, v]) => KEY.test(k) && k.length < 600 && Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n) && Math.abs(n) < 1e6);

export function readLayout(dir) {
  const o = readJsonCached(fileOf(dir));
  return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
}

/** Cuántos valores se guardan, o null si no es una disposición. */
export function writeLayout(dir, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(valid).slice(0, 5000);
  // una vista que aún no ha colocado nada no puede borrar las posiciones de las demás
  if (!entries.some(([k]) => k.startsWith('pos2:'))) entries.push(...Object.entries(readLayout(dir)).filter(([k]) => k.startsWith('pos2:')));
  writeJsonAtomic(fileOf(dir), Object.fromEntries(entries.map(([k, v]) => [k, v.map((n) => Math.round(n * 10) / 10)])));
  return entries.length;
}

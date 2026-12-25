import path from 'node:path';
import { pathKey } from './util.mjs';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';

const KEY = /^(pos2|rt5|style1|item5|meadow1|species6|origami1):/, MAX = 5000;
const valid = (k, v) => KEY.test(k) && k.length < 600 && Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n) && Math.abs(n) < 1e6);
const fileOf = (dir) => path.join(dir, 'canvas.layout.json');

export const readLayout = (dir) => readJsonCached(fileOf(dir), {}, (o) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => valid(k, v))));

export function patchLayout(dir, changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return null;
  const all = new Map(Object.entries(readLayout(dir)));
  let n = 0;
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) n += all.delete(k);
    else if (valid(k, v) && (all.has(k) || all.size < MAX)) { all.set(k, v.map((x) => Math.round(x * 10) / 10)); n++; }
  }
  if (n) writeJsonAtomic(fileOf(dir), Object.fromEntries(all));
  return n;
}

export function moveLayout(dir, from, to) {
  const all = readLayout(dir), old = pathKey(`dir:${from}`), changes = {};
  for (const [k, v] of Object.entries(all)) {
    const i = k.indexOf(':') + 1, next = `${k.slice(0, i)}dir:${to}`;
    if (pathKey(k.slice(i)) === old && k !== next && !all[next]) { changes[next] = v; changes[k] = null; }
  }
  if (Object.keys(changes).length) patchLayout(dir, changes);
}

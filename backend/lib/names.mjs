import path from 'node:path';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';
import { HOME, clip } from './util.mjs';

const FILE = process.env.AGENT_NAMES || path.join(HOME, '.agents', 'names.json');
const read = () => readJsonCached(FILE, {}, (o) => (o.names && typeof o.names === 'object' ? o : {})).names || {};

export const isRaw = (title) => !title || /^[a-záéíóúñ¿¡<[/@#-]/.test(title) || /[….]$/.test(title) || /^(Open|Generate|Visit|Navigate|Inspect|Perform) /.test(title);

export function titleOf(id, title) {
  const names = read(), saved = Object.hasOwn(names, id) ? names[id] : null;
  return typeof saved?.name === 'string' && saved.name.trim() && (isRaw(title) || saved.from === title) ? saved.name : title;
}

export function setName(id, name, from, now = Date.now()) {
  const text = clip(name, 80);
  if (!text) return { ok: false, error: 'falta el nombre' };
  writeJsonAtomic(FILE, { version: 1, names: { ...read(), [id]: { name: text, from, source: 'agent', at: now } } }, true, 0o600);
  return { ok: true, id, name: text };
}

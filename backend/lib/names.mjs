// Nombres de una línea para las conversaciones cuyo título es solo lo primero que se escribió. Los pone un agente, que es quien las entiende,
// y quedan en ~/.agents/names.json, fuera de cualquier proyecto: lo leen y lo escriben también las otras aplicaciones Agent.
import path from 'node:path';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';
import { HOME, clip } from './util.mjs';

const FILE = process.env.AGENT_NAMES || path.join(HOME, '.agents', 'names.json');
const read = () => readJsonCached(FILE, {}, (o) => (o.names && typeof o.names === 'object' ? o : {})).names || {};

/** Un título que nadie eligió: un mensaje cortado o escrito de pasada, un encargo a un ayudante o un número de serie. */
export const isRaw = (title) => !title || /^[a-záéíóúñ¿¡<[/@#-]/.test(title) || /[….]$/.test(title) || /^(Open|Generate|Visit|Navigate|Inspect|Perform) /.test(title);

/** El nombre guardado si el título es de esos. Si después alguien le puso uno de verdad, manda el suyo. */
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

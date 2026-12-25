import { SEC } from './util.mjs';

const EVERY = 4 * SEC;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function normalizeLocalUrl(raw, fallback) {
  const s = String(raw || '').trim() || fallback, whole = /^https?:\/\//i.test(s);
  try {
    const u = new URL(whole ? s : `http://${s}`);
    if (!whole && !/:\d+(\/|$)/.test(s)) u.port = new URL(fallback).port;
    if (/^(0\.0\.0\.0|\[::\])$/.test(u.hostname)) u.hostname = '127.0.0.1';
    return /^https?:$/.test(u.protocol) && LOOPBACK.has(u.hostname) ? u.origin : null;
  } catch { return null; }
}
export const localUrls = (env = process.env) => ({
  ollama: normalizeLocalUrl(env.OLLAMA_HOST, 'http://127.0.0.1:11434'),
  lmstudio: normalizeLocalUrl(env.LM_STUDIO_URL || env.LMSTUDIO_HOST, 'http://127.0.0.1:1234'),
});
const SERVERS = {
  ollama: { label: 'Ollama', path: '/api/ps', models: (j) => (j.models || []).map((m) => m.name || m.model) },
  lmstudio: { label: 'LM Studio', path: '/api/v0/models', models: (j) => (j.data || []).filter((m) => m.state === 'loaded').map((m) => m.id) },
};

let list = [], asked = 0;
const since = new Map();
async function poll(now) {
  const urls = localUrls(), out = [];
  await Promise.all(Object.entries(SERVERS).map(async ([id, server]) => {
    if (!urls[id]) return;
    try {
      const r = await fetch(urls[id] + server.path, { signal: AbortSignal.timeout(700), redirect: 'error' });
      for (const model of r.ok ? server.models(await r.json()) : []) out.push({ id: `local:${id}:${model}`, title: `${server.label} · ${model}`, model });
    } catch { }
  }));
  for (const id of since.keys()) if (!out.some((m) => m.id === id)) since.delete(id);
  list = out.sort((a, b) => (a.id < b.id ? -1 : 1)).map((m) => {
    if (!since.has(m.id)) since.set(m.id, now);
    return { ...m, kind: 'local', tool: 'local', project: 'Local', cwd: 'local:ias', state: 'working', steps: 0, events: [], firstActive: since.get(m.id), lastActive: since.get(m.id) };
  });
}
export function localModels(now = Date.now()) {
  if (now - asked > EVERY) { asked = now; poll(now); }
  return list;
}

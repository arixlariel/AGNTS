// Modelos locales (Ollama, LM Studio): consulta sus servidores locales en segundo plano. Solo loopback.
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function normalizeLocalUrl(raw, fallback) {
  const s = String(raw || '').trim();
  const cand = s ? (/^https?:\/\//i.test(s) ? s : `http://${s}`) : fallback;
  try {
    const u = new URL(cand);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !LOOPBACK.has(u.hostname.toLowerCase())) return null;
    return u.origin;
  } catch { return null; }
}

function sourcesFromEnv(env = process.env) {
  const ollama = normalizeLocalUrl(env.OLLAMA_HOST, 'http://127.0.0.1:11434');
  const lm = normalizeLocalUrl(env.LM_STUDIO_URL || env.LMSTUDIO_HOST, 'http://127.0.0.1:1234');
  const out = [];
  if (ollama) out.push({ id: 'ollama', label: 'Ollama', url: `${ollama}/api/ps`, pick: (j) => (j.models || []).map((m) => ({ name: m.name || m.model, size: m.size_vram || m.size })) });
  if (lm) out.push({ id: 'lmstudio', label: 'LM Studio', url: `${lm}/api/v0/models`, pick: (j) => (j.data || []).filter((m) => m.state === 'loaded').map((m) => ({ name: m.id, size: 0 })) });
  return out;
}

let cache = [], busy = false, timer = null;
async function poll() {
  if (busy) return; busy = true; const out = [], now = Date.now();
  for (const src of sourcesFromEnv()) {
    try {
      const r = await fetch(src.url, { signal: AbortSignal.timeout(700) }); if (!r.ok) continue;
      for (const m of src.pick(await r.json())) out.push({ id: `local:${src.id}:${m.name}`, kind: 'local', tool: 'local', title: `${src.label} · ${m.name}`, project: 'Local', cwd: 'local:ias', model: m.name, ctx: null, steps: 0, events: [], pulses: [], activity: 'Modelo cargado', lastActive: now, state: 'working' });
    } catch { /* no está corriendo */ }
  }
  cache = out; busy = false;
}
function ensurePolling() {
  if (timer) return;
  poll();
  timer = setInterval(poll, 4000);
  if (timer.unref) timer.unref();
}
export const collectLocal = () => { ensurePolling(); return { found: true, sessions: cache }; };

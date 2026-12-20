// Modelos locales (Ollama, LM Studio): consulta sus servidores locales en segundo plano. Solo 127.0.0.1.
const SRC = [
  { id: 'ollama', label: 'Ollama', url: 'http://127.0.0.1:11434/api/ps', pick: (j) => (j.models || []).map((m) => ({ name: m.name || m.model, size: m.size_vram || m.size })) },
  { id: 'lmstudio', label: 'LM Studio', url: 'http://127.0.0.1:1234/api/v0/models', pick: (j) => (j.data || []).filter((m) => m.state === 'loaded').map((m) => ({ name: m.id, size: 0 })) },
];
let cache = [], busy = false;
async function poll() {
  if (busy) return; busy = true; const out = [], now = Date.now();
  for (const src of SRC) {
    try {
      const r = await fetch(src.url, { signal: AbortSignal.timeout(700) }); if (!r.ok) continue;
      for (const m of src.pick(await r.json())) out.push({ id: `local:${src.id}:${m.name}`, kind: 'local', tool: 'local', title: `${src.label} · ${m.name}`, project: 'IAs locales', cwd: 'local:ias', model: m.name, ctx: null, steps: 0, events: [], pulses: [], activity: 'Modelo cargado', lastActive: now, state: 'working' });
    } catch { /* no está corriendo */ }
  }
  cache = out; busy = false;
}
setInterval(poll, 4000); poll();
export const collectLocal = () => ({ found: true, sessions: cache });

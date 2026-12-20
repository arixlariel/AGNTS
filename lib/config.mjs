// Ajustes del usuario (umbrales de contexto y notificaciones). Se guardan en canvas.config.json.
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULTS = {
  contextWarn: 0.8,      // aviso, como % del camino hacia la compactación real de cada conversación
  notifyContext: 0.9,    // notificación de escritorio, mismo criterio
  notify: { on: false, waiting: true, quota: true, error: true, context: true },
};
const clamp = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);

export function normalize(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const warn = clamp(r.contextWarn ?? r.contextDanger, 0.3, 0.99, DEFAULTS.contextWarn);
  const n = r.notify && typeof r.notify === 'object' ? r.notify : {};
  const notify = {};
  for (const k of Object.keys(DEFAULTS.notify)) notify[k] = typeof n[k] === 'boolean' ? n[k] : DEFAULTS.notify[k];
  return { contextWarn: warn, notifyContext: clamp(r.notifyContext, 0.3, 1, DEFAULTS.notifyContext), notify };
}

export function createConfig(root) {
  const file = path.join(root, 'canvas.config.json');
  let cache = null, at = 0;
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  return {
    get(now = Date.now()) { if (!cache || now - at > 2000) { cache = normalize(read()); at = now; } return cache; },
    set(patch) {
      const cur = read();
      const next = normalize({ ...cur, ...patch, notify: { ...(cur.notify || {}), ...(patch.notify || {}) } });
      // conserva claves ajenas del archivo (p. ej. otras opciones) y escribe de forma atómica
      const out = { ...cur, ...next }; delete out.contextDanger; delete out.contextCompact;
      const text = JSON.stringify(out, null, 2), tmp = file + '.tmp';
      try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); } catch { try { fs.unlinkSync(tmp); } catch {} fs.writeFileSync(file, text); } // en Windows rename puede dar EPERM
      cache = next; at = Date.now(); return next;
    },
  };
}

// Disposición del lienzo: sitio, radio y estilo de cada proyecto, y sitio y flor de cada agente.
// La guarda el servidor (canvas.layout.json), para que sea la misma en cualquier navegador; aquí queda una copia por si no responde.
import { STYLE_PREFIX } from './cluster-layout.js';

const COPY = 'agentCanvas.pos';
const PREFIX = { pos: 'pos2:', radius: 'rt5:', style: STYLE_PREFIX, lt: 'item5:', lg: 'meadow1:', species: 'species6:' };
const UNIT = { lt: 1000, lg: 1000 };  // los sitios de los agentes van en milésimas de radio
const MAX = 4000;                     // a partir de aquí se olvidan los de agentes que ya no están
const WAIT = 1200;                    // ms entre guardados
const PATIENCE = 4000;                // lo que se espera al servidor antes de seguir sin él

// un tamaño sin lóbulos no tiene silueta: lo dejaba así una versión antigua, y no vale
const usable = (kind, v) => finite(v) && !(kind === 'radius' && v[1] < 1);
const finite = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
const localCopy = () => { try { return JSON.parse(localStorage.getItem(COPY)) || {}; } catch { return {}; } };

export function createStore() {
  let all = {}, online = false, last = 0;
  const used = new Set(), changed = new Map(); // changed: lo que falta por enviar; null, olvidarlo
  const saved = fetch('/api/layout', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const ready = Promise.race([saved, new Promise((r) => setTimeout(r, PATIENCE, null))])
    .then((o) => { online = Boolean(o) && typeof o === 'object'; all = online ? o : localCopy(); });

  return {
    /** Se cumple cuando se sabe lo guardado. Hasta entonces no se coloca nada, así que nada salta de sitio al abrir. */
    ready,
    get all() { return all; },
    get(kind, id) {
      const key = PREFIX[kind] + id, v = all[key];
      used.add(key);
      return usable(kind, v) ? v.map((n) => n / (UNIT[kind] ?? 1)) : null;
    },
    set(kind, id, pair) {
      const key = PREFIX[kind] + id, v = pair.map((n) => Math.round(n * (UNIT[kind] ?? 1) * 10) / 10), old = all[key];
      used.add(key);
      if (finite(old) && old[0] === v[0] && old[1] === v[1]) return;
      all[key] = v;
      changed.set(key, v);
    },
    /** Un proyecto cambió de ruta: lo suyo sigue con la nueva. En el servidor ya está hecho. */
    rename(from, to) {
      for (const p of [PREFIX.pos, PREFIX.radius, PREFIX.style]) {
        if (all[p + from]) all[p + to] ??= all[p + from];
        delete all[p + from]; changed.delete(p + from); used.delete(p + from);
      }
    },
    /** Guarda lo que haya cambiado, como mucho una vez cada WAIT ms. Al servidor solo van los cambios: puede haber más vistas abiertas. */
    flush(now = Infinity) {
      if (!changed.size || now - last < WAIT) return;
      last = Math.min(now, performance.now());
      const keys = Object.keys(all);
      if (keys.length > MAX) for (const k of keys.filter((q) => !used.has(q)).slice(0, keys.length - MAX)) { delete all[k]; changed.set(k, null); }
      try { localStorage.setItem(COPY, JSON.stringify(all)); } catch { /* sin sitio o sin permiso: ya está en el servidor */ }
      const sent = [...changed], body = JSON.stringify(Object.fromEntries(sent));
      changed.clear();
      if (online) fetch('/api/layout', { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Agent-Canvas': '1' }, body, keepalive: body.length < 60_000 })
        .catch(() => { for (const [k, v] of sent) if (!changed.has(k)) changed.set(k, v); }); // el servidor se está reiniciando: irá con lo siguiente
    },
  };
}

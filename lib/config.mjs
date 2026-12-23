// Ajustes del usuario (umbral de contexto y editor). Se guardan en canvas.config.json.
import path from 'node:path';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';

export const DEFAULTS = {
  contextWarnTokens: 125_000,
  editor: 'auto',
};
const EDITORS = new Set(['auto', 'code', 'cursor', 'antigravity', 'system']);
const LEGACY_KEYS = ['contextWarn', 'contextDanger', 'contextCompact', 'notify', 'notifyContext'];
const clamp = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);

export function normalize(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const tokens = Math.round(clamp(r.contextWarnTokens, 10_000, 2_000_000, DEFAULTS.contextWarnTokens));
  const ed = String(r.editor || DEFAULTS.editor).toLowerCase();
  return { contextWarnTokens: tokens, editor: EDITORS.has(ed) ? ed : DEFAULTS.editor };
}

export function createConfig(root) {
  const file = path.join(root, 'canvas.config.json');
  return {
    get() { return normalize(readJsonCached(file, () => ({}))); },
    set(patch) {
      const cur = readJsonCached(file, () => ({}));
      const next = normalize({ ...cur, ...patch });
      const out = { ...cur, ...next };
      for (const k of LEGACY_KEYS) delete out[k];
      writeJsonAtomic(file, out, true);
      return next;
    },
  };
}

// Ajustes del usuario: umbral del aviso de contexto y editor preferido. Se guardan en canvas.config.json.
import path from 'node:path';
import { DEFAULT_CONTEXT_WARN_TOKENS } from '../../shared/status.js';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';

const EDITORS = new Set(['auto', 'code', 'cursor', 'antigravity', 'system']);

function normalize(raw) {
  const tokens = Number(raw?.contextWarnTokens), editor = String(raw?.editor).toLowerCase();
  return {
    contextWarnTokens: tokens ? Math.round(Math.min(2_000_000, Math.max(10_000, tokens))) : DEFAULT_CONTEXT_WARN_TOKENS,
    editor: EDITORS.has(editor) ? editor : 'auto',
  };
}

export function createConfig(root) {
  const file = path.join(root, 'canvas.config.json');
  const get = () => normalize(readJsonCached(file));
  return {
    get,
    set(patch) {
      const next = normalize({ ...get(), ...patch });
      writeJsonAtomic(file, next, true);
      return next;
    },
  };
}

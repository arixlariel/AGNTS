// Paletas de estado, fases, herramientas y formateo compartidos en public/.
export const PAPER = '#e9e8e3';
export const PHASES = ['Tinta', 'Arrecife', 'Jardín', 'Sistema solar'];
export const PHASE_COLORS = ['#6e573e', '#1a6888', '#52874c', '#c29032'];
export const PHASE_SHORT = ['Tin', 'Arr', 'Jar', 'Sol'];

// Status-only pigments calibrated per style for contrast & legibility (never varied by harness/tool).
export const COLORS = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#86b27a', ocre: '#ffc800', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#f4f6fa' };
export const COLOR_NAMES = { indigo: 'Celeste', bermellon: 'Bermellón', siena: 'Siena', salvia: 'Salvia', ocre: 'Ocre', violeta: 'Azul', garanza: 'Garanza', plomo: 'Plomo' };
export const REEF_COLOR = { indigo: '#38ccff', bermellon: '#ff4236', siena: '#6c717a', salvia: '#74d68c', ocre: '#ffd43b', violeta: '#6478ff', garanza: '#ff4eb8', plomo: '#eef4ff' };
export const GARDEN_COLOR = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#32c48c', ocre: '#f5be00', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#eef2f7' };
export const SOLAR_COLOR = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#63ab72', ocre: '#f5be00', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#e6ecf3' };
export const PULSE = new Set(['bermellon', 'ocre', 'siena', 'violeta', 'garanza', 'plomo']);
export const STATUS_COLOR = { waiting: 'bermellon', error: 'siena', loop: 'siena', collision: 'siena', done: 'salvia', shipped: 'ocre', build: 'ocre', deploy: 'ocre', context: 'violeta', quota: 'garanza', debug: 'plomo', security: 'plomo', seo: 'plomo' };
export const KIND_COLOR = { waiting: '#ff0800', quota: '#ff0f99', error: '#2e3033', loop: '#2e3033', collision: '#2e3033', compact: '#0000ff', context: '#0000ff', working: '#00b8ff', done: '#86b27a' };
export const INK_STYLE = {
  siena:     { col: '#2e3033', innerCol: '#222426', lineCol: '#141517', washMul: 0.9, innerMul: 0.88, lineMul: 0.9, lwMul: 0.95, dotMul: 0.88 },
  indigo:    { col: '#00b8ff', innerCol: '#00a1f0', lineCol: '#0082d1', washMul: 1.26, innerMul: 1.26, lineMul: 1.37, lwMul: 1.0, dotMul: 1.05 },
  bermellon: { col: '#ff0800', innerCol: '#e00000', lineCol: '#bd0000', washMul: 1.0, innerMul: 1.0, lineMul: 1.02, lwMul: 0.98, dotMul: 1.0 },
  salvia:    { col: '#63ab72', innerCol: '#529a62', lineCol: '#3f834f', washMul: 1.2, innerMul: 1.18, lineMul: 1.26, lwMul: 0.98, dotMul: 1.0 },
  ocre:      { col: '#f2ba12', innerCol: '#e6a806', lineCol: '#d18e00', washMul: 1.34, innerMul: 1.3, lineMul: 1.48, lwMul: 1.02, dotMul: 1.1 },
  violeta:   { col: '#0000ff', innerCol: '#0000d9', lineCol: '#0000a8', washMul: 0.96, innerMul: 0.96, lineMul: 1.0, lwMul: 0.96, dotMul: 0.94 },
  garanza:   { col: '#ff0f99', innerCol: '#f20089', lineCol: '#d40074', washMul: 0.94, innerMul: 0.92, lineMul: 0.94, lwMul: 0.96, dotMul: 0.92 },
  plomo:     { col: '#e6ecf3', innerCol: '#c6d0dc', lineCol: '#68768a', blend: 'source-over', washMul: 1.75, innerMul: 1.25, lineMul: 1.75, lwMul: 1.06, dotMul: 1.2 },
};

export const TOOLS = {
  claude: { name: 'Claude Code', c1: '#a9b1d6' },
  codex: { name: 'Codex', c1: '#a9b1d6' },
  antigravity: { name: 'Antigravity', c1: '#a9b1d6' },
  local: { name: 'Local', c1: '#a9b1d6' },
};
export const ORDER = ['claude', 'codex', 'antigravity', 'local'];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
export const fmtTok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n || 0));
export const ago = (ms, now = Date.now()) => {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 45) return 'ahora';
  if (s < 3600) return Math.round(s / 60) + 'm';
  if (s < 86400) return Math.round(s / 3600) + 'h';
  return Math.round(s / 86400) + 'd';
};

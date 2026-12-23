// Colores de estado y nombres de editores. Sin DOM.
// El color de un agente depende solo de su estado: nunca de la herramienta con la que trabaja.
export const PAPER = '#e9e8e3';
export const TOOL_NAME = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', local: 'Local' };

export const REEF_COLOR = { indigo: '#38ccff', bermellon: '#ff4236', siena: '#6c717a', salvia: '#74d68c', ocre: '#ffd43b', violeta: '#6478ff', garanza: '#ff4eb8', plomo: '#eef4ff' };
export const GARDEN_COLOR = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#32c48c', ocre: '#f5be00', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#eef2f7' };
export const SOLAR_COLOR = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#63ab72', ocre: '#f5be00', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#e6ecf3' };
// Cuánto pesa la pintura de los agentes y la de las manchas
export const ITEM_OPACITY = 1.15;
export const STAIN_OPACITY = 1.05;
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
// El color de cada estado en Tinta; los otros tres estilos tienen el suyo arriba
export const COLORS = Object.fromEntries(Object.entries(INK_STYLE).map(([cn, st]) => [cn, st.col]));
// Marcas de la barra de contexto: tonos que no usa ningún estado, para que nunca se confundan con ella
export const MARKS = { warn: '#a8562a', compact: '#8a35b8' };

export const STATUS_COLOR = { waiting: 'bermellon', quota: 'garanza', error: 'siena', loop: 'siena', collision: 'siena', context: 'violeta', debug: 'plomo', security: 'plomo', seo: 'plomo', shipped: 'ocre', build: 'ocre', deploy: 'ocre' };
// Del más al menos urgente. Solo avisan los tres primeros: son los que están parados esperándote
export const COLOR_PRIORITY = ['bermellon', 'garanza', 'siena', 'violeta', 'plomo', 'ocre', 'indigo', 'salvia'];
export const ALERT_COLORS = COLOR_PRIORITY.slice(0, 3);
export const isAlertStatus = (status) => ALERT_COLORS.includes(STATUS_COLOR[status]);
export const pigmentOf = (s) => STATUS_COLOR[s.status] || (s.state === 'working' ? 'indigo' : 'salvia');
/** De más a menos urgente y, a igualdad, lo más reciente. */
export const bySalience = (a, b) => COLOR_PRIORITY.indexOf(pigmentOf(a)) - COLOR_PRIORITY.indexOf(pigmentOf(b)) || (b.lastActive || 0) - (a.lastActive || 0);
// Al pasar a uno de estos colores cae una gota sobre el agente
export const PULSE = new Set(['bermellon', 'ocre', 'siena', 'violeta', 'garanza', 'plomo']);

export const PAPER = '#e9e8e3';
export const TOOL_NAME = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', local: 'Local' };

export const REEF_COLOR = { indigo: '#38ccff', vermilion: '#ff4236', sienna: '#6c717a', sage: '#74d68c', ochre: '#ffd43b', violet: '#6478ff', madder: '#ff4eb8', lead: '#eef4ff' };
export const GARDEN_COLOR = { indigo: '#00b8ff', vermilion: '#ff0800', sienna: '#2e3033', sage: '#32c48c', ochre: '#f5be00', violet: '#0000ff', madder: '#ff0f99', lead: '#eef2f7' };
export const SOLAR_COLOR = { indigo: '#00b8ff', vermilion: '#ff0800', sienna: '#2e3033', sage: '#63ab72', ochre: '#f5be00', violet: '#0000ff', madder: '#ff0f99', lead: '#e6ecf3' };
export const ITEM_OPACITY = 1.15;
export const STAIN_OPACITY = 1.05;
export const INK_STYLE = {
  sienna:     { col: '#2e3033', innerCol: '#222426', lineCol: '#141517', washMul: 0.9, innerMul: 0.88, lineMul: 0.9, lwMul: 0.95, dotMul: 0.88 },
  indigo:    { col: '#00b8ff', innerCol: '#00a1f0', lineCol: '#0082d1', washMul: 1.26, innerMul: 1.26, lineMul: 1.37, lwMul: 1.0, dotMul: 1.05 },
  vermilion: { col: '#ff0800', innerCol: '#e00000', lineCol: '#bd0000', washMul: 1.0, innerMul: 1.0, lineMul: 1.02, lwMul: 0.98, dotMul: 1.0 },
  sage:    { col: '#63ab72', innerCol: '#529a62', lineCol: '#3f834f', washMul: 1.2, innerMul: 1.18, lineMul: 1.26, lwMul: 0.98, dotMul: 1.0 },
  ochre:      { col: '#f2ba12', innerCol: '#e6a806', lineCol: '#d18e00', washMul: 1.34, innerMul: 1.3, lineMul: 1.48, lwMul: 1.02, dotMul: 1.1 },
  violet:   { col: '#0000ff', innerCol: '#0000d9', lineCol: '#0000a8', washMul: 0.96, innerMul: 0.96, lineMul: 1.0, lwMul: 0.96, dotMul: 0.94 },
  madder:   { col: '#ff0f99', innerCol: '#f20089', lineCol: '#d40074', washMul: 0.94, innerMul: 0.92, lineMul: 0.94, lwMul: 0.96, dotMul: 0.92 },
  lead:     { col: '#e6ecf3', innerCol: '#c6d0dc', lineCol: '#68768a', blend: 'source-over', washMul: 1.75, innerMul: 1.25, lineMul: 1.75, lwMul: 1.06, dotMul: 1.2 },
};
export const COLORS = Object.fromEntries(Object.entries(INK_STYLE).map(([cn, st]) => [cn, st.col]));
export const MARKS = { warn: '#a8562a', compact: '#8a35b8' };

export const STATUS_COLOR = { waiting: 'vermilion', quota: 'madder', error: 'sienna', loop: 'sienna', collision: 'sienna', context: 'violet', debug: 'lead', security: 'lead', seo: 'lead', shipped: 'ochre', build: 'ochre', deploy: 'ochre' };
export const COLOR_PRIORITY = ['vermilion', 'madder', 'sienna', 'violet', 'lead', 'ochre', 'indigo', 'sage'];
export const ALERT_COLORS = COLOR_PRIORITY.slice(0, 3);
export const isAlertStatus = (status) => ALERT_COLORS.includes(STATUS_COLOR[status]);
export const pigmentOf = (s) => STATUS_COLOR[s.status] || (s.state === 'working' ? 'indigo' : 'sage');
export const bySalience = (a, b) => COLOR_PRIORITY.indexOf(pigmentOf(a)) - COLOR_PRIORITY.indexOf(pigmentOf(b)) || (b.lastActive || 0) - (a.lastActive || 0);
export const PULSE = new Set(['vermilion', 'ochre', 'sienna', 'violet', 'madder', 'lead']);

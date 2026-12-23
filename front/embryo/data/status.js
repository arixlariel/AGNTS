// What an agent's status looks like here. The meaning, the colours and the words are Agent Canvas's own modules.
import { ALERT_COLORS, COLOR_PRIORITY, REEF_COLOR, STATUS_COLOR, TOOL_NAME } from '../../../shared/palette.js';
import { statusPhrase } from '../../../shared/status.js';

export { statusPhrase, TOOL_NAME };

export const pigmentOf = (s) => STATUS_COLOR[s.status] || (s.state === 'working' ? 'indigo' : 'salvia');
export const colorOf = (s) => REEF_COLOR[pigmentOf(s)];
export const isAlert = (s) => ALERT_COLORS.includes(pigmentOf(s));
/** Which piece of the concept holds an agent: the brass lantern, the violet storm or a jellyfish. */
export function artOf(s) {
  const p = pigmentOf(s);
  return ALERT_COLORS.includes(p) ? 'brass' : p === 'violeta' ? 'volt' : p === 'ocre' ? 'amber' : 'teal';
}
export const bySalience = (a, b) => COLOR_PRIORITY.indexOf(pigmentOf(a)) - COLOR_PRIORITY.indexOf(pigmentOf(b)) || (b.lastActive || 0) - (a.lastActive || 0);

const CODE = { bermellon: 'WARN_CORAL', garanza: 'LIMIT_ROSE', siena: 'FAULT_BASALT', violeta: 'DEEP_CONTEXT', plomo: 'CHECK_PEARL', ocre: 'SHIP_AMBER', indigo: 'LIVE_AQUA', salvia: 'DONE_KELP' };
export const codeOf = (s) => CODE[pigmentOf(s)];
/** 'Arregla el menú' → 'ARREGLA_EL_MENÚ', cut at a word. */
export function slug(text, max = 22) {
  const words = String(text || '').normalize('NFC').toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let out = '';
  for (const w of words) { if (out && out.length + w.length + 1 > max) break; out = out ? `${out}_${w}` : w; }
  return out.slice(0, max) || 'SIN_NOMBRE';
}
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

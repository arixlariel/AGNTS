// Usage and limits per harness: the exact tokens each one has spent, and its limits only when it reports them
// (Claude and Antigravity only do when one runs out).
import { t } from '../core/i18n.js';
import { state, on } from '../core/store.js';
import { h, panel, fmtTokens } from './dom.js';

// neutral until nearly spent: status colours are only for agents, pink meaning "at the limit" in both places
const hue = (p) => (p >= 90 ? '#ff4eb8' : '#e8e9eb');
const left = (at, now = Date.now()) => {
  const min = Math.round((at - now) / 60_000);
  const hours = Math.floor(min / 60);
  return !(min > 0) ? '' : min < 60 ? `${min}m` : hours < 48 ? `${hours}h${min % 60 ? ` ${min % 60}m` : ''}` : `${Math.round(hours / 24)}d`;
};

const percent = (q) => Math.max(0, Math.min(100, Math.round(q.pct)));
/** A tool's real usage quotas in words, one per window it reports. */
export const quotaLines = (x) => [[x?.quota5h, '5 h'], [x?.quotaWeek, t('Week', 'Semana')]].filter(([q]) => q)
  .map(([q, label]) => `${label} ${percent(q)}%${left(q.resetsAt) ? ` · ${t('Resets in', 'Vuelve en')} ${left(q.resetsAt)}` : ''}`);

function limit(label, q) {
  const pct = percent(q);
  const reset = left(q.resetsAt);
  const bar = h('u');
  bar.style.width = `${pct}%`;
  bar.style.background = hue(pct);
  return h('div', { class: 'limit' }, h('span', {}, label), h('i', {}, bar), h('b', {}, `${pct}%${reset ? ` · ${t('Resets in', 'Vuelve en')} ${reset}` : ''}`));
}

export function createReservoirs() {
  const body = h('div', { class: 'body' });
  const el = panel('reservoirs', t('QUOTAS', 'CUOTAS'), null, body);
  let last = '';
  on('change', () => {
    const list = state.harnesses.filter((x) => x.active !== false);
    const sig = JSON.stringify([list, Math.floor(Date.now() / 60_000)]);
    if (sig === last) return;
    last = sig;
    body.replaceChildren(...list.map((x) => {
      const spent = [x.tokens5h != null && `${fmtTokens(x.tokens5h)} ${t('in 5 h', 'en 5 h')}`, x.tokens7d != null && `${fmtTokens(x.tokens7d)} ${t('in 7 d', 'en 7 d')}`].filter(Boolean).join(' · ');
      const limits = [x.quota5h && limit('5 h', x.quota5h), x.quotaWeek && limit(t('Week', 'Semana'), x.quotaWeek)].filter(Boolean);
      return h('div', { class: 'harness' },
        h('div', { class: 'line' }, h('strong', {}, x.label || x.id), h('span', {}, spent || t('no usage reported', 'sin consumo informado'))),
        ...limits);
    }));
  });
  return el;
}

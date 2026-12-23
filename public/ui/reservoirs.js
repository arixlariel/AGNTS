// Usage and limits per harness: the exact tokens each one has spent, and its limits only when it reports them
// (Claude and Antigravity only do when one runs out).
import { t } from '../core/i18n.js';
import { state, on } from '../core/store.js';
import { h, panel, fmtTokens } from './dom.js';

// neutral until nearly spent: status colours are only for agents, pink meaning "at the limit" in both places
const hue = (p) => (p >= 90 ? '#ff4eb8' : '#e8e9eb');
const left = (at, now = Date.now()) => {
  const min = Math.round((at - now) / 60_000);
  return !(min > 0) ? '' : min < 60 ? `${min}m` : min < 2880 ? `${Math.round(min / 60)}h` : `${Math.round(min / 1440)}d`;
};

function limit(label, q) {
  const pct = Math.max(0, Math.min(100, Math.round(q.pct)));
  // a window that reset with nothing reported since is assumed empty, not measured
  const assumed = pct === 0 && q.resetsAt == null, reset = left(q.resetsAt);
  const bar = h('u');
  bar.style.width = `${pct}%`;
  bar.style.background = hue(pct);
  return h('div', { class: 'limit' }, h('span', {}, label), h('i', {}, bar), h('b', {}, `${assumed ? '≈' : ''}${pct}%${reset ? ` · ${t('resets in', 'vuelve en')} ${reset}` : ''}`));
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
      const limits = [x.quota5h && limit('5 h', x.quota5h), x.quotaWeek && limit(t('week', 'semana'), x.quotaWeek)].filter(Boolean);
      return h('div', { class: 'harness' },
        h('div', { class: 'line' }, h('strong', {}, x.label || x.id), h('span', {}, spent || t('no usage reported', 'sin consumo informado'))),
        ...limits);
    }));
    body.title = t('Tokens as Agent Canvas counts them: cache reads left out', 'Tokens como los cuenta Agent Canvas: sin las lecturas de caché');
  });
  return el;
}

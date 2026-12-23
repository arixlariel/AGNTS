import { t } from '../core/i18n.js';
import { state, on, select, ALERT_KINDS } from '../core/store.js';
import { kindName } from '../core/i18n.js';
import { statusText } from '../core/status.js';
import { h, panel, color, kindOf, fmtAgo, fmtTokens, ctxRatio, MOD_K } from './dom.js';

const FILTERS = { ALL: () => true, ACTIVE: (x) => x.state === 'working', ATTN: (x) => ALERT_KINDS.includes(kindOf(x)) };
const FILTER_NAMES = { ALL: t('ALL', 'TODOS'), ACTIVE: t('ACTIVE', 'ACTIVOS'), ATTN: t('ATTN', 'AVISOS') };
// the order of Agent Canvas's list: alerts by urgency, then who is working, then the rest, newest first
const rank = (x) => { const k = ALERT_KINDS.indexOf(kindOf(x)); return k >= 0 ? k : x.state === 'working' ? 8 : 9; };
const byRank = (a, b) => rank(a) - rank(b) || (b.lastActive || 0) - (a.lastActive || 0);

export function createQueue() {
  let filter = 'ALL', only = null; // `only` narrows the list to one colour, asked for by a top counter
  const rows = new Map();
  const ul = h('ul', { class: 'q-list' });
  const empty = h('li', { class: 'empty' }, t('NO AGENTS IN VIEW', 'NINGÚN AGENTE QUE MOSTRAR'));
  const more = h('li', { class: 'empty' });
  const tabs = h('div', { class: 'filters' }, Object.keys(FILTERS).map((k) => h('button', { type: 'button', 'aria-pressed': String(k === filter), onclick: () => show(k) }, FILTER_NAMES[k])));
  const narrow = h('button', { class: 'only', type: 'button', title: t('Show the whole list again', 'Volver a la lista entera'), onclick: () => show('ALL') });
  narrow.hidden = true;
  const el = panel('queue', t('AGENTS', 'AGENTES'), tabs, narrow, ul);
  function show(k, kind = null) {
    filter = k; only = kind;
    Object.keys(FILTERS).forEach((name, i) => tabs.children[i].setAttribute('aria-pressed', String(name === k)));
    narrow.hidden = !kind;
    if (kind) { narrow.textContent = `${t('ONLY', 'SOLO')} ${kindName(kind).toUpperCase()} ✕`; narrow.style.setProperty('--c', color(kind)); }
    ul.scrollTop = 0;
    render();
  }

  function make(id) {
    const t = h('span', { class: 't' }), sub = h('span', { class: 's' }), age = h('div'), used = h('u');
    const btn = h('button', { class: 'q', type: 'button', onclick: () => select({ type: 'session', id }) }, h('i'), h('div', { style: 'min-width:0' }, t, sub), h('div', { class: 'r' }, age, h('div', { class: 'bar' }, used)));
    return { li: h('li', {}, btn), btn, t, sub, age, used };
  }
  function render() {
    const alerts = state.sessions.filter(FILTERS.ATTN).length;
    tabs.children[2].textContent = alerts ? `${FILTER_NAMES.ATTN} ${alerts}` : FILTER_NAMES.ATTN;
    const all = state.sessions.filter(only ? (x) => kindOf(x) === only : FILTERS[filter]).sort(byRank), shown = all.slice(0, 80);
    const ids = new Set(shown.map((x) => x.id));
    for (const [id, r] of rows) if (!ids.has(id)) { r.li.remove(); rows.delete(id); }
    shown.forEach((x, i) => {
      let r = rows.get(x.id);
      if (!r) { r = make(x.id); rows.set(x.id, r); }
      r.btn.style.setProperty('--c', color(kindOf(x)));
      r.btn.classList.toggle('sel', state.selection?.type === 'session' && state.selection.id === x.id);
      r.t.textContent = x.title || x.id;
      r.sub.textContent = `${x.project || '—'} · ${x.tool || t('agent', 'agente')} · ${statusText(x)}`;
      r.age.textContent = `${fmtAgo(x.lastActive)} · ctx ${fmtTokens(x.ctx?.used)}`;
      r.btn.title = `${x.title || x.id}\n${t('Last activity', 'Última actividad')}: ${fmtAgo(x.lastActive)}\n${t('Context in use now', 'Contexto ocupado ahora')}: ${fmtTokens(x.ctx?.used)}${x.ctx?.max ? ` ${t('of', 'de')} ${fmtTokens(x.ctx.max)}` : ''}`;
      r.used.style.width = `${ctxRatio(x) * 100}%`;
      if (ul.children[i] !== r.li) ul.insertBefore(r.li, ul.children[i] || null);
    });
    if (!shown.length) ul.append(empty); else empty.remove();
    more.textContent = t(`+${all.length - shown.length} MORE · ${MOD_K}`, `+${all.length - shown.length} MÁS · ${MOD_K}`);
    if (all.length > shown.length) ul.append(more); else more.remove();
  }
  on('view', (v) => show(v.filter, v.kind));
  on('change', render);
  on('select', render);
  on('tick', render);
  on('event', (e) => {
    const r = rows.get(e.session?.id);
    if (r && e.type !== 'activity') { r.btn.classList.remove('flash'); void r.btn.offsetWidth; r.btn.classList.add('flash'); }
  });
  return el;
}

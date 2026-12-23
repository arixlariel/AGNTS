import { t } from '../core/i18n.js';
import { state, on, select, bySalience } from '../core/store.js';
import { statusText } from '../core/status.js';
import { h, panel, color, kindOf, fmtAgo, fmtTokens, ctxRatio } from './dom.js';

const FILTERS = { ALL: () => true, ACTIVE: (x) => x.state === 'working', ATTN: (x) => ['waiting', 'fault', 'context'].includes(kindOf(x)) };
const FILTER_NAMES = { ALL: t('ALL', 'TODOS'), ACTIVE: t('ACTIVE', 'ACTIVOS'), ATTN: t('ATTN', 'AVISOS') };

export function createQueue() {
  let filter = 'ALL';
  const rows = new Map();
  const ul = h('ul', { class: 'q-list' });
  const empty = h('li', { class: 'empty' }, t('NO AGENTS IN VIEW', 'NINGÚN AGENTE QUE MOSTRAR'));
  const more = h('li', { class: 'empty' });
  const tabs = h('div', { class: 'filters' }, Object.keys(FILTERS).map((k) => h('button', { type: 'button', 'aria-pressed': String(k === filter), onclick: () => { filter = k; [...tabs.children].forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === FILTER_NAMES[k]))); render(); } }, FILTER_NAMES[k])));
  const el = panel('queue', t('AGENTS', 'AGENTES'), tabs, ul);

  function make(id) {
    const t = h('span', { class: 't' }), sub = h('span', { class: 's' }), age = h('div'), used = h('u');
    const btn = h('button', { class: 'q', type: 'button', onclick: () => select({ type: 'session', id }) }, h('i'), h('div', { style: 'min-width:0' }, t, sub), h('div', { class: 'r' }, age, h('div', { class: 'bar' }, used)));
    return { li: h('li', {}, btn), btn, t, sub, age, used };
  }
  function render() {
    const all = state.sessions.filter(FILTERS[filter]).sort(bySalience), shown = all.slice(0, 80);
    const ids = new Set(shown.map((x) => x.id));
    for (const [id, r] of rows) if (!ids.has(id)) { r.li.remove(); rows.delete(id); }
    shown.forEach((x, i) => {
      let r = rows.get(x.id);
      if (!r) { r = make(x.id); rows.set(x.id, r); }
      r.btn.style.setProperty('--c', color(kindOf(x)));
      r.btn.classList.toggle('sel', state.selection?.type === 'session' && state.selection.id === x.id);
      r.t.textContent = x.title || x.id;
      r.sub.textContent = `${x.project || '—'} · ${x.tool || t('agent', 'agente')} · ${statusText(x)}`;
      r.age.textContent = `${fmtAgo(x.lastActive)} · ${fmtTokens(x.ctx?.used)}`;
      r.used.style.width = `${ctxRatio(x) * 100}%`;
      if (ul.children[i] !== r.li) ul.insertBefore(r.li, ul.children[i] || null);
    });
    if (!shown.length) ul.append(empty); else empty.remove();
    more.textContent = t(`+${all.length - shown.length} MORE · ⌘K TO FIND THEM`, `+${all.length - shown.length} MÁS · BÚSCALOS CON ⌘K`);
    if (all.length > shown.length) ul.append(more); else more.remove();
  }
  on('change', render);
  on('select', render);
  on('tick', render);
  on('event', (e) => {
    const r = rows.get(e.session?.id);
    if (r && e.type !== 'activity') { r.btn.classList.remove('flash'); void r.btn.offsetWidth; r.btn.classList.add('flash'); }
  });
  return el;
}

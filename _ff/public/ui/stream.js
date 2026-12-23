// Everything the agents did in the last 24 hours, newest at the bottom. A row that records a state (an error, a
// limit, a question, a change) keeps that state's colour; the rest wear the agent's current colour.
import { t, kindName } from '../core/i18n.js';
import { on, state, select, findSession } from '../core/store.js';
import { fetchHistory } from '../core/source.js';
import { describe } from '../core/status.js';
import { h, panel, color, kindOf } from './dom.js';

const DAY = 86_400_000, MAX = 3000;
const RECORDED = { err: 'fault', quota: 'quota', ask: 'waiting' };

export function createStream() {
  const ol = h('ol', { 'aria-live': 'off', tabindex: '0' });
  const meta = h('b');
  const back = h('button', { class: 'back', type: 'button', onclick: () => { ol.scrollTop = ol.scrollHeight; } }, t('↓ Back to the start', '↓ Volver al principio'));
  back.hidden = true;
  const el = panel('stream', t('LOG', 'REGISTRO'), meta, ol, back);
  const atStart = () => ol.scrollHeight - ol.scrollTop - ol.clientHeight < 24;
  ol.addEventListener('scroll', () => { back.hidden = atStart(); });
  const seen = new Set();
  let asked = false, epoch = 0;

  const paint = (li) => { const x = findSession(li.dataset.id); li.style.setProperty('--c', color(li.dataset.kind || (x ? kindOf(x) : 'done'))); };
  function row({ t: at, id, tag, text, state: recorded }) {
    const li = h('li', { 'data-id': id, title: `${tag} · ${text}`, onclick: () => findSession(id) && select({ type: 'session', id }) },
      h('time', {}, new Date(at).toTimeString().slice(0, 8)), h('em', {}, tag), text);
    li.dataset.t = at;
    if (recorded) li.dataset.kind = recorded;
    paint(li);
    return li;
  }
  // rows are kept in time order, and the view follows the newest only if it was already there
  function add(entries) {
    const bottom = atStart();
    for (const e of entries.sort((a, b) => a.t - b.t)) {
      if (seen.has(e.key) || !e.text || e.t < Date.now() - DAY) continue;
      seen.add(e.key);
      let after = ol.lastElementChild;
      while (after && Number(after.dataset.t) > e.t) after = after.previousElementSibling;
      if (after) after.after(row(e)); else ol.prepend(row(e));
    }
    while (ol.children.length > MAX || (ol.firstElementChild && Number(ol.firstElementChild.dataset.t) < Date.now() - DAY)) ol.firstElementChild.remove();
    if (bottom) ol.scrollTop = ol.scrollHeight;
  }
  const entry = (x, e) => ({ key: `${x.id}|${e.t}|${e.kind}`, t: e.t, id: x.id, tag: x.project || '', text: e.text && describe(e, Boolean(x.parentId)), state: RECORDED[e.kind] });

  on('event', (e) => {
    if (e.type === 'activity') return;
    const x = e.session, now = Date.now();
    const tag = e.type === 'exit' ? t('GONE', 'SALE') : e.type === 'spawn' ? t('SPAWN', 'NUEVO') : e.type === 'compact' ? t('CONTEXT SHRANK', 'CONTEXTO REDUCIDO') : kindName(e.kind).toUpperCase();
    add([{ key: `${x.id}|${now}|${e.type}`, t: now, id: x.id, tag, text: `${x.project} · ${x.title || x.id}`, state: e.kind }]);
  });
  on('change', async () => {
    meta.textContent = state.mode === 'demo' ? 'SIM' : state.online ? t('LAST 24 H', 'ÚLTIMAS 24 H') : t('OFFLINE', 'SIN CONEXIÓN');
    add(state.sessions.flatMap((x) => (x.events || []).map((e) => entry(x, e))));
    ol.querySelectorAll('li').forEach(paint);
    if (asked || state.mode !== 'live' || !state.sessions.length) return;
    asked = true;
    const mine = epoch, past = await fetchHistory();
    if (mine !== epoch) return;
    if (!past) { asked = false; return; }
    add(past.flatMap((e) => { const x = findSession(e.id); return x ? [entry(x, e)] : []; }));
    ol.scrollTop = ol.scrollHeight;
  });
  // after losing Agent Canvas, what happened meanwhile is asked for again
  on('resync', () => { asked = false; });
  on('mode', () => { ol.replaceChildren(); seen.clear(); asked = false; epoch++; });
  return el;
}

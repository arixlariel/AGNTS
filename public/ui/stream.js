import { t, kindName } from '../core/i18n.js';
import { on, state } from '../core/store.js';
import { h, panel, color, kindOf } from './dom.js';

export function createStream() {
  const ol = h('ol', { 'aria-live': 'off' });
  const meta = h('b');
  const el = panel('stream', t('EXECUTION STREAM', 'REGISTRO EN DIRECTO'), meta, ol);
  const last = new Map();
  // stamped with when it happened, not when the page learned of it
  function push(kind, tag, text, t = Date.now()) {
    ol.append(h('li', { style: `--c:${color(kind)}` }, h('time', {}, new Date(t).toTimeString().slice(0, 8)), h('em', {}, tag), text));
    while (ol.children.length > 30) ol.firstChild.remove();
  }
  on('event', (e) => {
    const x = e.session;
    if (e.type === 'exit') { last.delete(e.id); return push('idle', t('GONE', 'SALE'), `${x.project} · ${x.title || e.id}`); }
    if (e.type === 'activity') {
      const line = x.events?.at(-1)?.text;
      if (line && last.get(x.id) !== line) { last.set(x.id, line); push(e.kind, x.project || '', line, x.events.at(-1).t); }
      return;
    }
    push(e.kind, e.type === 'spawn' ? t('SPAWN', 'NUEVO') : e.type === 'compact' ? t('CONTEXT SHRANK', 'CONTEXTO REDUCIDO') : kindName(e.kind).toUpperCase(), `${x.project} · ${x.title || x.id}`);
  });
  on('change', () => {
    meta.textContent = state.mode === 'demo' ? 'SIM' : state.online ? t('LIVE', 'EN VIVO') : t('OFFLINE', 'SIN CONEXIÓN');
    if (!ol.children.length) state.sessions.slice(0, 24).reverse().forEach((x) => push(kindOf(x), x.project || '', x.events?.at(-1)?.text || x.title || '', x.events?.at(-1)?.t || x.lastActive));
  });
  on('mode', () => { ol.replaceChildren(); last.clear(); });
  return el;
}

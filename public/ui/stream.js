import { on, state } from '../core/store.js';
import { h, panel, color, kindOf } from './dom.js';

export function createStream() {
  const ol = h('ol', { 'aria-live': 'off' });
  const meta = h('b');
  const el = panel('stream', 'EXECUTION STREAM', meta, ol);
  const last = new Map();
  function push(kind, tag, text) {
    ol.append(h('li', { style: `--c:${color(kind)}` }, h('time', {}, new Date().toTimeString().slice(0, 8)), h('em', {}, tag), text));
    while (ol.children.length > 14) ol.firstChild.remove();
  }
  on('event', (e) => {
    const x = e.session;
    if (e.type === 'exit') return push('idle', 'EXIT', e.id);
    if (e.type === 'activity') {
      const line = x.events?.at(-1)?.text;
      if (line && last.get(x.id) !== line) { last.set(x.id, line); push(e.kind, x.project || '', line); }
      return;
    }
    push(e.kind, e.type === 'spawn' ? 'SPAWN' : e.kind.toUpperCase(), `${x.project} · ${x.title || x.id}`);
  });
  on('change', () => {
    meta.textContent = state.mode === 'demo' ? 'SIM' : state.online ? 'SSE' : 'OFFLINE';
    if (!ol.children.length) state.sessions.slice(0, 8).forEach((x) => push(kindOf(x), x.project || '', x.events?.at(-1)?.text || x.title || ''));
  });
  on('mode', () => { ol.replaceChildren(); last.clear(); });
  return el;
}

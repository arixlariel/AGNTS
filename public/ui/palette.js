// ⌘K command palette: jump to any basin or agent, run any view action.
import { t, kindName } from '../core/i18n.js';
import { state, select, pulse } from '../core/store.js';
import { h } from './dom.js';

export function createPalette(actions) {
  const input = h('input', { type: 'text', placeholder: t('Jump to agent, basin or command…', 'Ir a un agente, proyecto u orden…'), 'aria-label': t('Command search', 'Buscador de órdenes'), autocomplete: 'off', spellcheck: 'false' });
  const ul = h('ul', { role: 'listbox' });
  const root = h('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Command palette', 'Paleta de órdenes') }, h('div', { class: 'panel box' }, input, ul));
  root.hidden = true;
  document.body.append(root);
  let items = [], cursor = 0, back = null;

  const entries = () => [
    ...actions.map(([label, run]) => ({ label, tag: t('COMMAND', 'ORDEN'), run })),
    { label: t('Magnetic pulse on all basins', 'Pulso magnético en todos los proyectos'), tag: t('COMMAND', 'ORDEN'), run: () => pulse() },
    ...state.projects.map((p) => ({ label: p.name, tag: `${t('BASIN', 'PROYECTO')} · ${kindName(p.kind)}`, run: () => select({ type: 'project', id: p.name }) })),
    ...state.sessions.map((x) => ({ label: x.title || x.id, tag: `${x.project} · ${x.tool}`, run: () => select({ type: 'session', id: x.id }) })),
  ];
  function render() {
    const q = input.value.trim().toLowerCase();
    items = entries().filter((e) => !q || `${e.label} ${e.tag}`.toLowerCase().includes(q)).slice(0, 30);
    cursor = Math.min(cursor, Math.max(0, items.length - 1));
    ul.replaceChildren(...items.map((e, i) => h('li', { role: 'option', 'aria-selected': String(i === cursor) }, h('button', { type: 'button', tabindex: -1, onclick: () => go(i) }, h('span', {}, e.label), h('small', {}, e.tag.toUpperCase())))));
    ul.children[cursor]?.scrollIntoView({ block: 'nearest' });
  }
  const close = () => { root.hidden = true; back?.focus?.(); };
  function go(i) { const e = items[i]; close(); e?.run(); }
  function open() { back = document.activeElement; root.hidden = false; input.value = ''; cursor = 0; render(); input.focus(); }
  input.addEventListener('input', () => { cursor = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') cursor = Math.min(items.length - 1, cursor + 1);
    else if (e.key === 'ArrowUp') cursor = Math.max(0, cursor - 1);
    else if (e.key === 'Enter') { e.preventDefault(); return go(cursor); }
    else if (e.key === 'Escape') { e.stopPropagation(); return close(); }
    else if (e.key === 'Tab') return e.preventDefault();
    else return;
    e.preventDefault(); render();
  });
  root.addEventListener('pointerdown', (e) => { if (e.target === root) close(); });
  return { open, close, get isOpen() { return !root.hidden; } };
}

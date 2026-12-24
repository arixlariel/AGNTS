// ⌘K / Ctrl K or «/»: find a project, an agent or what it did in the last 24 hours.
import { statusPhrase } from '../../../shared/status.js';
import { config, searchActivity } from './source.js';
import { h } from './dom.js';

export const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Agents whose name, project or branch has every word, then those whose activity does. */
export function matches(sessions, q, hits = {}) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  const named = sessions.filter((s) => { const text = plain(`${s.title} ${s.project} ${s.branch || ''}`); return words.every((w) => text.includes(w)); });
  const seen = new Set(named.map((s) => s.id));
  return [...named, ...sessions.filter((s) => hits[s.id] && !seen.has(s.id))].slice(0, 40);
}

export function createSearch(dialog, { sessions, demo, onPick, colorOf }) {
  const input = dialog.querySelector('input'), list = dialog.querySelector('.results');
  let hits = {}, at = 0, timer, turn = 0;
  function paint() {
    const found = matches(sessions(), input.value, hits);
    at = Math.max(0, Math.min(at, found.length - 1));
    list.replaceChildren(...(found.length ? found.map((s, i) => h('button', { type: 'button', role: 'option', id: `found-${i}`, 'aria-selected': String(i === at), class: 'row', style: { '--tone': colorOf(s) }, onclick: () => pick(s.id) },
      h('i'), h('span', {}, h('b', {}, s.title || 'Sin título'), h('small', {}, `${s.project}, ${hits[s.id]?.text || statusPhrase(s, config).text}`)))) : [h('p', { class: 'note' }, 'Ningún agente')]));
    input.setAttribute('aria-activedescendant', found.length ? `found-${at}` : '');
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }
  const pick = (id) => { dialog.close(); onPick(id); };
  input.addEventListener('input', () => {
    at = 0; hits = {}; paint();
    clearTimeout(timer);
    const q = input.value.trim(), mine = ++turn;
    if (q && !demo) timer = setTimeout(() => searchActivity(q).then((r) => { if (mine === turn) { hits = r; paint(); } }, () => {}), 180);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at += e.key === 'ArrowDown' ? 1 : -1; paint(); }
    if (e.key === 'Enter') { e.preventDefault(); const s = matches(sessions(), input.value, hits)[at]; if (s) pick(s.id); }
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  return { open() { if (dialog.open) return; input.value = ''; hits = {}; at = 0; dialog.showModal(); paint(); input.focus(); } };
}

// The radial menu: a compass in the lower left corner that fans its actions out on a quarter circle. Key I.
import { h } from './dom.js';

export function createRadial(root, actions) {
  const toggle = h('button', { type: 'button', class: 'compass', 'aria-label': 'Menú radial', 'aria-expanded': 'false', onclick: () => set(!open()) },
    h('svg', { viewBox: '-20 -20 40 40', 'aria-hidden': 'true' }, h('circle', { r: 17 }), h('circle', { r: 3 }), h('path', { d: 'M0-13L3-4L0-6L-3-4ZM0 13L3 4L0 6L-3 4ZM-13 0L-4-3L-6 0L-4 3ZM13 0L4-3L6 0L4 3Z' })));
  const items = actions.map(([label, run], i) => {
    const angle = (i / Math.max(1, actions.length - 1)) * Math.PI / 2;
    return h('button', { type: 'button', class: 'spoke', style: { '--x': `${(Math.sin(angle) * 132).toFixed(1)}px`, '--y': `${(-Math.cos(angle) * 156).toFixed(1)}px`, '--n': String(i) }, onclick: () => { set(false); run(); } }, label);
  });
  const ring = h('div', { class: 'spokes', role: 'menu', hidden: true }, items);
  const open = () => !ring.hidden;
  function set(on) { ring.hidden = !on; toggle.setAttribute('aria-expanded', String(on)); if (on) items[0].focus({ preventScroll: true }); }
  root.replaceChildren(ring, toggle);
  addEventListener('pointerdown', (e) => { if (open() && !root.contains(e.target)) set(false); });
  return { toggle: () => set(!open()), close: () => (open() ? (set(false), true) : false) };
}

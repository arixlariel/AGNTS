// Resting projects leave the reefs and circle a pearl in open water: a small solar system you can open.
import { slug } from '../data/status.js';
import { h } from './dom.js';

const RINGS = [{ r: 34, n: 4, s: 46 }, { r: 58, n: 8, s: 70 }, { r: 84, n: 14, s: 104 }];

export function orrery(resting, { onProject, onAll }) {
  let at = 0;
  const orbits = RINGS.map(({ r, n, s }, ring) => {
    const here = resting.slice(at, at + n); at += here.length;
    return here.length > 0 && h('div', { class: 'orbit', style: { '--r': `${r}px`, '--s': `${s}s` } }, here.map((p, i) => h('button', { type: 'button', class: 'planet', 'aria-label': `${p.name}, en reposo`, style: { '--a': `${(((i / here.length) * 100 + ring * 13) % 100).toFixed(1)}%` }, onclick: () => onProject(p) }, h('i'), h('span', {}, slug(p.name, 14)))));
  });
  return h('div', { class: 'orrery' }, orbits,
    h('button', { type: 'button', class: 'pearl', 'aria-label': `Proyectos en reposo: ${resting.length}`, onclick: onAll }),
    h('span', { class: 'name' }, 'ORBIT // EN_REPOSO'));
}

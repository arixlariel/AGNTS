// Rotary field controls: drag vertically, wheel or arrow keys.
import { t } from '../core/i18n.js';
import { state, on, setKnob } from '../core/store.js';
import { h, s, panel } from './dom.js';

const DEFS = [['flux', t('SPIKES', 'PÚAS'), 0, 1.6, t('Height of the ferrofluid spikes · double click resets', 'Altura de las púas del ferrofluido · doble clic para volver a 1')], ['tension', t('ROUNDNESS', 'REDONDEZ'), 0.4, 1.6, t('From needle spikes to rounded mounds · double click resets', 'De púas afiladas a montículos redondos · doble clic para volver a 1')], ['dispersion', t('RAINBOW', 'IRISADO'), 0, 1.8, t('Rainbow sheen on the floating spheres · double click resets', 'Brillo de arcoíris en las esferas flotantes · doble clic para volver a 1')]];
const arc = (from, to, r = 27) => {
  const p = (a) => `${33 + r * Math.sin(a)} ${33 - r * Math.cos(a)}`;
  return `M ${p(from)} A ${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`;
};
const A0 = -2.4, A1 = 2.4;

export function createDials() {
  const grid = h('div', { class: 'dials' });
  for (const [key, label, min, max, hint] of DEFS) {
    const svg = s('svg', { viewBox: '0 0 66 66' });
    for (let i = 0; i <= 24; i++) {
      const a = A0 + (A1 - A0) * (i / 24);
      svg.append(s('line', { x1: 33 + 30 * Math.sin(a), y1: 33 - 30 * Math.cos(a), x2: 33 + 32.5 * Math.sin(a), y2: 33 - 32.5 * Math.cos(a), stroke: '#6a6d74' }));
    }
    const defs = s('defs'), grad = s('radialGradient', { id: `knob-${key}`, cx: '35%', cy: '28%', r: '80%' });
    for (const [o, c] of [['0', '#f4f7ff'], ['0.28', '#7d879c'], ['0.6', '#1b1f2a'], ['1', '#05060a']]) grad.append(s('stop', { offset: o, 'stop-color': c }));
    defs.append(grad);
    const track = s('path', { d: arc(A0, A1), stroke: 'rgba(190,205,235,.14)', 'stroke-width': 3, fill: 'none' });
    const fill = s('path', { stroke: '#e8e9eb', 'stroke-width': 3, fill: 'none' });
    const cap = s('circle', { cx: 33, cy: 33, r: 21, fill: `url(#knob-${key})`, stroke: 'rgba(255,255,255,.25)' });
    const needle = s('line', { x1: 33, y1: 20, x2: 33, y2: 13, stroke: '#fff', 'stroke-width': 2, 'stroke-linecap': 'round' });
    svg.append(defs, track, fill, cap, needle);
    const val = h('strong');
    const el = h('div', { class: 'dial', title: hint, tabindex: 0, role: 'slider', 'aria-label': label, 'aria-valuemin': min, 'aria-valuemax': max }, svg, val, h('span', {}, label));
    const set = (v) => setKnob(key, Math.round(Math.min(max, Math.max(min, v)) * 100) / 100);
    const paint = () => {
      const v = state.knobs[key], a = A0 + (A1 - A0) * ((v - min) / (max - min));
      fill.setAttribute('d', arc(A0, Math.max(A0 + 0.01, a)));
      needle.setAttribute('transform', `rotate(${(a * 180) / Math.PI} 33 33)`);
      val.textContent = v.toFixed(2);
      el.setAttribute('aria-valuenow', v);
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      const y = e.clientY, v0 = state.knobs[key];
      el.onpointermove = (m) => set(v0 + ((y - m.clientY) / 150) * (max - min));
      el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; };
    });
    el.addEventListener('wheel', (e) => { e.preventDefault(); set(state.knobs[key] - Math.sign(e.deltaY) * 0.04); }, { passive: false });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
      if (d) { e.preventDefault(); set(state.knobs[key] + d); }
    });
    el.addEventListener('dblclick', () => set(1));
    on('knob', (k) => { if (k.name === key) paint(); });
    paint();
    grid.append(el);
  }
  return panel('field', t('MAGNETIC FIELD', 'CAMPO MAGNÉTICO'), null, grid, h('p', { class: 'note' }, t('Looks only: the data does not change', 'Solo cambian el aspecto, no los datos')));
}

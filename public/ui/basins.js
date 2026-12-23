// Project cards: each one is a tiny magnetised pool whose spike field follows its agents.
import { t } from '../core/i18n.js';
import { state, on, select } from '../core/store.js';
import { h, panel, color, fit, hash } from './dom.js';
import { needs } from './labels.js';

export function createBasins(anim) {
  const list = h('div', { class: 'basin-list' });
  const meta = h('b');
  const el = panel('basins', t('BASINS', 'PROYECTOS'), meta, list);
  const cards = new Map();

  function make(name) {
    const canvas = h('canvas');
    const n = h('span', { class: 'n' }, name), m = h('span', { class: 'm' });
    const btn = h('button', { class: 'basin', type: 'button', onclick: () => select(state.selection?.id === name ? null : { type: 'project', id: name }) }, canvas, n, m);
    // damped springs: one per spike
    return { btn, canvas, m, y: new Float32Array(23), v: new Float32Array(23), seed: hash(name), kick: 0 };
  }
  function render() {
    const names = new Set(state.projects.map((p) => p.name));
    for (const [k, c] of cards) if (!names.has(k)) { c.btn.remove(); cards.delete(k); }
    for (const p of state.projects) {
      let c = cards.get(p.name);
      if (!c) { c = make(p.name); cards.set(p.name, c); list.append(c.btn); }
      c.p = p;
      c.btn.style.setProperty('--c', color(p.kind));
      c.btn.classList.toggle('sel', state.selection?.type === 'project' && state.selection.id === p.name);
      // the card is narrow: with an alert on it, the bare ratio is enough
      c.m.textContent = p.counts.waiting || p.counts.fault ? needs(p).replace(/ (WORKING|ACTIVOS)$/, '') : needs(p);
      c.btn.title = `${p.name} · ${needs(p)}`;
    }
    meta.textContent = `${state.projects.length}`;
  }
  on('change', render);
  on('select', render);
  on('event', (e) => { const c = cards.get(e.session?.project); if (c) c.kick = 1; });
  on('pulse', ({ project }) => cards.forEach((c, k) => { if (!project || k === project) c.kick = 1.4; }));

  anim((dt, t) => {
    for (const c of cards.values()) {
      const f = fit(c.canvas);
      if (!f || !c.p) continue;
      const { ctx, w, h: ht } = f, n = c.y.length;
      const amp = (13 + Math.min(c.p.working, 4) * 6 + (c.p.kind === 'fault' ? 9 : 0)) * state.knobs.flux + c.kick * 13;
      c.kick *= Math.exp(-dt * 2.2);
      for (let i = 0; i < n; i++) {
        const d = (i - (n - 1) / 2) / (n / 2.6);
        const jitter = 0.75 + 0.25 * Math.sin(t * (2 + c.p.working) + i * 1.7 + c.seed * 9);
        const target = Math.min(44, amp) * Math.exp(-d * d * 0.8) * jitter * (i % 2 ? 1 : 0.18);
        c.v[i] += ((target - c.y[i]) * 140 * state.knobs.tension - c.v[i] * 11) * dt;
        c.y[i] += c.v[i] * dt;
      }
      const base = ht - 9, step = w / (n - 1);
      ctx.beginPath(); ctx.moveTo(0, ht); ctx.lineTo(0, base);
      for (let i = 0; i < n; i++) {
        const x = i * step, y = base - Math.max(0, c.y[i]);
        ctx.quadraticCurveTo(x - step * 0.12, base - Math.max(0, c.y[i]) * 0.12, x, y);
        ctx.quadraticCurveTo(x + step * 0.12, base - Math.max(0, c.y[i]) * 0.12, x + step / 2, base);
      }
      ctx.lineTo(w, ht); ctx.closePath();
      const col = color(c.p.kind);
      const g = ctx.createLinearGradient(0, base - 30, 0, ht);
      g.addColorStop(0, col); g.addColorStop(0.35, '#1a1e2a'); g.addColorStop(1, '#030305');
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = col; ctx.globalAlpha = 0.55; ctx.lineWidth = 0.8; ctx.stroke(); ctx.globalAlpha = 1;
    }
  });
  return el;
}

// Human approval chamber: a decision needs a deliberate press-and-hold.
import { state, on, select } from '../core/store.js';
import { resolveHitl } from '../core/source.js';
import { h, panel, fit, color } from './dom.js';

const HOLD_MS = 900;

function holdButton(label, c, done) {
  const fill = h('u');
  const btn = h('button', { class: 'hold', type: 'button', style: `--c:${c}` }, fill, h('span', {}, label));
  let raf = 0, t0 = 0, fired = false;
  const reset = () => { cancelAnimationFrame(raf); raf = 0; btn.style.setProperty('--p', 0); };
  const step = () => {
    const p = Math.min(1, (performance.now() - t0) / HOLD_MS);
    btn.style.setProperty('--p', p);
    if (p >= 1) { fired = true; reset(); done(); return; }
    raf = requestAnimationFrame(step);
  };
  const start = () => { if (raf || fired) return; t0 = performance.now(); raf = requestAnimationFrame(step); };
  const end = () => { fired = false; reset(); };
  btn.addEventListener('pointerdown', start);
  ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((e) => btn.addEventListener(e, end));
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) start(); } });
  btn.addEventListener('keyup', end);
  return btn;
}

export function createChamber(anim) {
  const body = h('div', { class: 'body' });
  const meta = h('b');
  const el = panel('chamber', 'APPROVAL CHAMBER', meta, body);
  const seal = h('canvas');
  let shownKey = null;

  function render() {
    const first = state.hitl[0];
    el.classList.toggle('hot', !!first);
    meta.textContent = first ? `${state.hitl.length} PENDING` : 'SEALED';
    const key = first ? `${first.id}` : 'none';
    if (key === shownKey) return; // never rebuild under a finger that is holding
    shownKey = key;
    if (!first) { body.replaceChildren(h('div', { class: 'seal' }, seal, h('div', {}, 'CONTAINMENT NOMINAL', h('br'), 'no decision required'))); return; }
    body.replaceChildren(h('div', { class: 'req' },
      h('button', { class: 'who', type: 'button', onclick: () => select({ type: 'session', id: first.sessionId }) }, `${first.project} wants ${first.toolName || 'a tool'} ↗`),
      // the whole request, verbatim: nobody should approve what they cannot read
      h('pre', { tabindex: '0' }, first.summary || '(the harness sent no details)'),
      first.missing ? h('div', { class: 'hint warn' }, `${first.missing} more characters not shown. Review it in Claude Code.`) : null,
      h('div', { class: 'decide' },
        holdButton('ALLOW', '#63f2a8', () => resolveHitl(first.id, 'allow')),
        holdButton('DENY', '#ff2448', () => resolveHitl(first.id, 'deny'))),
      h('div', { class: 'hint' }, 'PRESS AND HOLD TO DECIDE')));
  }
  on('change', render);
  render();

  anim((dt, t) => {
    if (!seal.isConnected) return;
    const f = fit(seal);
    if (!f) return;
    const { ctx, w } = f, c = w / 2;
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        const rad = 9 + r * 7 + Math.sin(a * (5 + r) + t * (1.2 + r * 0.5)) * 1.3;
        ctx[i ? 'lineTo' : 'moveTo'](c + Math.cos(a) * rad, c + Math.sin(a) * rad);
      }
      ctx.strokeStyle = color(r === 0 ? 'working' : 'idle'); ctx.globalAlpha = 0.8 - r * 0.22; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  return el;
}

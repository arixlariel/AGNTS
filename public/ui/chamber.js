// Human approval chamber: a decision needs a deliberate press-and-hold.
import { t } from '../core/i18n.js';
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
    // a button that was rebuilt or locked under the finger decides nothing
    if (!btn.isConnected || btn.disabled) return reset();
    const p = Math.min(1, (performance.now() - t0) / HOLD_MS);
    btn.style.setProperty('--p', p);
    if (p >= 1) { fired = true; reset(); done(); return; }
    raf = requestAnimationFrame(step);
  };
  const start = () => { if (raf || fired || btn.disabled) return; t0 = performance.now(); raf = requestAnimationFrame(step); };
  const end = () => { fired = false; reset(); };
  btn.addEventListener('pointerdown', start);
  ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((e) => btn.addEventListener(e, end));
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) start(); } });
  btn.addEventListener('keyup', end);
  return btn;
}

export function createChamber(anim) {
  // the server says when Claude Code's permission hook points at another Agent Canvas
  const elsewhere = Boolean(document.querySelector('meta[name="approvals"][content="elsewhere"]'));
  const body = h('div', { class: 'body' });
  const meta = h('b');
  const el = panel('chamber', t('APPROVAL CHAMBER', 'APROBACIONES'), meta, body);
  const seal = h('canvas');
  let shownKey = null, index = 0;

  function render() {
    const n = state.hitl.length, offline = state.mode === 'live' && !state.online;
    index = n ? index % n : 0;
    const req = state.hitl[index];
    el.classList.toggle('hot', !!req);
    meta.textContent = offline ? t('UNKNOWN', 'SIN DATOS') : n ? `${n} ${t('PENDING', n > 1 ? 'PENDIENTES' : 'PENDIENTE')}` : t('NONE', 'NINGUNA');
    const away = elsewhere && state.mode === 'live';
    const key = `${away}|${req?.id}|${index}|${n}|${offline}`;
    if (key === shownKey) return; // never rebuild under a finger that is holding
    shownKey = key;
    if (!req) {
      body.replaceChildren(h('div', { class: 'seal' }, seal, h('div', {}, offline ? t('NO CONTACT WITH AGENT CANVAS', 'SIN CONTACTO CON AGENT CANVAS') : away ? t('APPROVALS DO NOT ARRIVE HERE', 'AQUÍ NO LLEGAN APROBACIONES') : t('NO REQUESTS', 'SIN PETICIONES'), h('br'), offline ? t('start it to see requests', 'arráncalo para ver las peticiones') : away ? t('Claude Code asks the Agent Canvas on 4747', 'Claude Code avisa al Agent Canvas del 4747') : t('nothing to decide', 'no hay nada que decidir'))));
      return;
    }
    const text = req.summary || t('(the harness sent no details)', '(el harness no envió detalles)');
    const pre = h('pre', { tabindex: '0' }, text), more = h('div', { class: 'hint warn' });
    const allow = holdButton(t('ALLOW', 'PERMITIR'), '#63f2a8', () => resolveHitl(req.id, 'allow'));
    const deny = holdButton(t('DENY', 'DENEGAR'), '#ff2448', () => resolveHitl(req.id, 'deny'));
    // nobody approves what they have not seen: ALLOW unlocks once the end of the request has been on screen
    let seen = false;
    const check = () => {
      seen ||= pre.clientHeight > 0 && pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 2;
      allow.disabled = offline || !seen;
      more.textContent = seen ? '' : t(`SCROLL TO THE END TO ALLOW · ${text.split('\n').length} LINES`, `BAJA HASTA EL FINAL PARA PERMITIR · ${text.split('\n').length} LÍNEAS`);
    };
    pre.addEventListener('scroll', check);
    deny.disabled = offline;
    body.replaceChildren(h('div', { class: 'req' },
      h('button', { class: 'who', type: 'button', onclick: () => select({ type: 'session', id: req.sessionId }) }, t(`${req.project} wants ${req.toolName || 'a tool'} ↗`, `${req.project} pide usar ${req.toolName || 'una herramienta'} ↗`)),
      req.title ? h('div', { class: 'where' }, req.title) : null,
      req.cwd ? h('div', { class: 'where' }, t(`in ${req.cwd}`, `en ${req.cwd}`)) : null,
      pre, more,
      req.missing ? h('div', { class: 'hint warn' }, t(`${req.missing} more characters not shown. Review it in Claude Code.`, `Faltan ${req.missing} caracteres por mostrar. Revísalo en Claude Code.`)) : null,
      h('div', { class: 'decide' }, allow, deny),
      h('div', { class: 'hint' }, offline ? t('NO CONTACT WITH AGENT CANVAS', 'SIN CONTACTO CON AGENT CANVAS') : t('PRESS AND HOLD · UNANSWERED, CLAUDE CODE ASKS IN ITS OWN WINDOW', 'MANTÉN PULSADO · SI NO RESPONDES, CLAUDE CODE PREGUNTA EN SU VENTANA')),
      n > 1 ? h('button', { class: 'chip', type: 'button', onclick: () => { index++; render(); } }, t(`NEXT REQUEST (${index + 1} OF ${n})`, `SIGUIENTE PETICIÓN (${index + 1} DE ${n})`)) : null));
    check();
    requestAnimationFrame(check);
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

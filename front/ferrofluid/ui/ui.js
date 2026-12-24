// HUD entry point. createUI(stage) builds every DOM section around #stage.
import { t as tr } from '../core/i18n.js';
import { state, on, emit, select, pulse, toast, bySalience, recall, keep, ALERT_KINDS } from '../core/store.js';
import { statusText } from '../core/status.js';
import { h, color, kindOf, fmtTokens, reduced, MOD_K } from './dom.js';
import { createQueue } from './queue.js';
import { createDials } from './dials.js';
import { createReservoirs } from './reservoirs.js';
import { createConstellation } from './constellation.js';
import { createProjects } from './projects.js';
import { createLogo } from './logo.js';
import { createStream } from './stream.js';
import { createLabels } from './labels.js';
import { createInspector } from './inspector.js';
import { createPalette } from './palette.js';

export function createUI(stage) {
  const app = document.getElementById('app');
  const host = document.getElementById('stage');
  const painters = [];
  const anim = (fn) => painters.push(fn);

  // --- top bar
  const logo = createLogo(() => cinema());

  // every counter opens what it counts; its colour is the same one the agent wears everywhere
  const view = (filter, kind = null) => () => { emit('view', { filter, kind }); if (matchMedia('(max-width:860px)').matches) app.classList.add('drawers'); };
  const tokens = () => { const n = state.harnesses.filter((x) => x.tokens7d != null); return n.length ? fmtTokens(n.reduce((a, x) => a + x.tokens7d, 0)) : '--'; };
  const toQuotas = () => { const q = document.querySelector('.reservoirs'); q.scrollIntoView({ block: 'nearest' }); q.classList.remove('flash'); void q.offsetWidth; q.classList.add('flash'); };
  const count = (k) => state.sessions.filter((x) => kindOf(x) === k).length;
  const one = (n, many, single) => (n === 1 ? single : many);
  const statDefs = [
    [(n) => tr(one(n, 'AGENTS', 'AGENT'), one(n, 'AGENTES', 'AGENTE')), null, () => state.sessions.length, view('ALL')],
    [(n) => tr('WORKING', one(n, 'ACTIVOS', 'ACTIVO')), 'working', () => state.sessions.filter((x) => x.state === 'working').length, view('ACTIVE')],
    [() => tr('CONTEXT', 'CONTEXTO'), 'context', () => count('context'), view('ALL', 'context')],
    [(n) => tr('WAITING', one(n, 'ESPERAN', 'ESPERA')), 'waiting', () => count('waiting'), view('ATTN', 'waiting')],
    [() => tr('QUOTA', 'CUOTA'), 'quota', () => count('quota'), view('ATTN', 'quota')],
    [(n) => tr(one(n, 'ERRORS', 'ERROR'), one(n, 'ERRORES', 'ERROR')), 'fault', () => count('fault'), view('ATTN', 'fault')],
    [() => tr('TOKENS 7D', 'TOKENS 7D'), null, tokens, toQuotas],
  ];
  const stats = statDefs.map(([label, kind, get, open]) => {
    const v = h('strong', {}, '0'), name = h('span');
    const box = h('button', { class: 'stat', type: 'button', onclick: open }, v, name);
    if (kind) box.style.setProperty('--c', color(kind));
    // room for the longest number and word it can show, so the bar never moves when they change
    const chars = Math.max(label(1).length, label(2).length);
    name.style.minWidth = `calc(${chars}ch + ${chars / 10}em)`;
    v.style.minWidth = get === tokens ? '6ch' : '3ch';
    return { box, v, name, label, get };
  });

  const clock = h('span'), sub = h('small');
  const srcPip = h('span', { class: 'pip' }), srcText = h('span');
  // only said when what is on screen is not your live data
  const source = h('span', { class: 'chip', role: 'status' }, srcPip, srcText);
  // cinema: the side panels slide away and the stage takes their room. The 3D canvas is rendered window-wide
  // meanwhile, so nothing is reallocated while it moves
  let narrowing = 0;
  const cinema = (on = !app.classList.contains('cinema')) => {
    if (on === app.classList.contains('cinema')) return;
    clearTimeout(narrowing);
    stage.setWide(true);
    app.classList.toggle('cinema', on);
    logo.setAttribute('aria-pressed', String(on));
    keep('cinema', on);
    if (!on) narrowing = setTimeout(() => stage.setWide(false), reduced ? 0 : 700);
  };
  const resetView = () => { stage.resetCamera(); map.fitAll(); };
  const nextAlert = () => {
    const list = state.sessions.filter((x) => ALERT_KINDS.includes(kindOf(x))).sort(bySalience);
    if (!list.length) return toast(tr('NO ALERTS', 'SIN AVISOS'));
    const i = list.findIndex((x) => x.id === state.selection?.id);
    select({ type: 'session', id: list[(i + 1) % list.length].id });
  };
  const palette = createPalette();

  const top = h('header', { class: 'panel top' },
    h('div', { class: 'brand' }, logo, h('div', {}, h('h1', {}, 'AGENT FERROFLUID'), h('p', {}, tr('AGENT MONITOR', 'MONITOR DE AGENTES')))),
    h('div', { class: 'stats' }, stats.map((x) => x.box)),
    h('div', { class: 'tools' }, h('div', { class: 'clock' }, clock, sub), source,
      h('button', { class: 'chip opt', type: 'button', onclick: () => palette.open() }, MOD_K),
      h('button', { class: 'chip only-narrow', type: 'button', onclick: () => app.classList.toggle('drawers') }, tr('PANELS', 'PANELES'))));

  const map = createConstellation(anim);
  stage.map = map;
  const left = h('aside', { class: 'rail left', 'aria-label': tr('Projects, quotas and agents', 'Proyectos, cuotas y agentes') }, createProjects(anim), createReservoirs(), createQueue());
  const right = h('aside', { class: 'rail right', 'aria-label': tr('Log, map and magnetic field', 'Registro, mapa y campo magnético') }, createStream(), map.el, createDials());
  app.prepend(top, left);
  app.append(right);

  // --- stage overlays
  // the plotting marks of the concept: a compass that really shows where the camera looks from
  const compass = h('div', { class: 'compass', 'aria-hidden': 'true' }, h('i'), h('b', {}, 'N'));
  const toastEl = h('div', { class: 'toast off', role: 'status', 'aria-live': 'polite' });
  host.append(...['tl', 'tr', 'bl', 'br'].map((c) => h('i', { class: `corner ${c}` })), compass, toastEl, h('div', { class: 'keys' }, tr(`${MOD_K} SEARCH · WASD TURN · SPACE PULSE · N NEXT ALERT · R RESET`, `${MOD_K} BUSCAR · WASD GIRAR · ESPACIO PULSO · N AVISO · R RECOLOCAR`)));
  createInspector(anim, host);
  const labels = createLabels(stage, host);

  let toastTimer = 0;
  on('toast', (msg) => {
    toastEl.textContent = msg; toastEl.classList.remove('off');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.add('off'), 2600);
  });

  // after a minute without news it says how old what is on screen is
  const offlineText = () => {
    const min = state.heard ? Math.floor((Date.now() - state.heard) / 60_000) : 0;
    return min ? tr(`OFFLINE · ${min}m OLD`, `SIN CONEXIÓN · DATOS DE HACE ${min}m`) : tr('OFFLINE', 'SIN CONEXIÓN');
  };
  on('tick', () => { if (!state.online) refreshTop(); });
  function refreshTop() {
    for (const x of stats) {
      const got = x.get(), val = String(got);
      x.name.textContent = x.label(got);
      if (x.v.textContent !== val) { x.v.textContent = val; x.box.classList.remove('bump'); void x.box.offsetWidth; x.box.classList.add('bump'); }
    }
    const demo = state.mode === 'demo';
    // an Agent Canvas with nothing to read serves sample data: say so rather than call it live
    const sample = !demo && state.online && state.snapshot?.demo;
    source.hidden = !demo && state.online && !sample;
    srcText.textContent = demo ? 'DEMO' : !state.online ? offlineText() : tr('SAMPLE DATA', 'DATOS DE MUESTRA');
    srcPip.style.setProperty('--c', demo ? '#38ccff' : !state.online ? '#ff4236' : '#ffd43b');
    // the alert count, on the browser tab, as Agent Canvas does
    const alerts = state.sessions.filter((x) => ALERT_KINDS.includes(kindOf(x))).length;
    document.title = `${alerts ? `(${alerts}) ` : ''}Agent Ferrofluid`;
  }
  on('change', refreshTop);
  on('mode', refreshTop);
  on('event', (e) => {
    if (e.type !== 'spawn' && e.type !== 'status') return;
    if (ALERT_KINDS.includes(e.kind)) toast(`${e.session.project} · ${statusText(e.session)}`);
  });
  refreshTop();

  const tick = () => {
    const d = new Date();
    clock.textContent = d.toTimeString().slice(0, 8);
    sub.textContent = stage.fps ? `${Math.round(stage.fps)} FPS` : '';
  };
  tick();
  setInterval(tick, 500);

  // --- input. WASD turns the room and the arrows move the constellation
  const PAN = { w: [0, 1], a: [1, 0], s: [0, -1], d: [-1, 0], arrowup: [0, 1], arrowleft: [1, 0], arrowdown: [0, -1], arrowright: [-1, 0] };
  const held = new Set();
  anim((dt) => {
    let ax = 0, ay = 0, mx = 0, my = 0;
    for (const k of held) {
      if (k.startsWith('arrow')) { mx += PAN[k][0]; my += PAN[k][1]; }
      else { ax += PAN[k][0]; ay += PAN[k][1]; }
    }
    map.drive(Math.sign(mx), Math.sign(my), dt);
    if (ax || ay) stage.turn(Math.sign(ax) * dt * 1.8, Math.sign(ay) * dt * 1.4);
  });
  addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
  addEventListener('blur', () => held.clear());
  addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && key === 'k') { e.preventDefault(); return palette.isOpen ? palette.close() : palette.open(); }
    if (e.metaKey || e.ctrlKey || e.altKey) return held.clear();
    if (palette.isOpen || e.defaultPrevented || e.target.matches?.('input,textarea,[role="slider"]')) return;
    const onButton = e.target.closest?.('button');
    if (PAN[key]) { e.preventDefault(); held.add(key); }
    else if (key === 'escape') { if (state.selection) select(null); else cinema(false); app.classList.remove('drawers'); }
    // Enter closes in and Backspace pulls back, as on the canvas; over a button, Enter presses it
    else if (key === 'backspace' || (key === 'enter' && !onButton && !e.target.closest?.('a'))) { e.preventDefault(); stage.zoom(key === 'enter' ? 1 / 1.5 : 1.5); }
    else if (key === ' ' && !onButton) { e.preventDefault(); pulse(state.selection?.type === 'project' ? state.selection.id : null); }
    else if (e.repeat) return;
    else if (key === '/') { e.preventDefault(); palette.open(); }
    else if (key === 'f') cinema();
    else if (key === 'r') resetView();
    else if (key === 'n') nextAlert();
  });
  // --- frame loop: DOM canvases on their own rAF, labels in step with the 3D frame
  let last = performance.now(), t = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    // with reduced motion the panels repaint four times a second, at the true elapsed time
    if (reduced && now - last < 250) return;
    const dt = Math.min(reduced ? 0.3 : 0.05, (now - last) / 1000);
    last = now; t += dt;
    for (const paint of painters) paint(dt, t);
  }
  requestAnimationFrame(loop);
  // back as it was left, without playing the move again
  if (recall('cinema') === true) {
    app.classList.add('still');
    cinema(true);
    requestAnimationFrame(() => requestAnimationFrame(() => app.classList.remove('still')));
  }
  stage.onFrame((dt) => { labels(dt); compass.firstChild.style.rotate = `${(-stage.azimuth * 180) / Math.PI}deg`; });
  // ages ("12s", "3m") move on even when nothing else does
  setInterval(() => emit('tick'), 15_000);
}

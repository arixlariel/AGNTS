// HUD entry point. createUI(stage) builds every DOM section around #stage.
import { t as tr } from '../core/i18n.js';
import { state, on, emit, select, pulse, toast, bySalience } from '../core/store.js';
import { statusText } from '../core/status.js';
import { setMode } from '../core/source.js';
import { h, panel, color, kindOf, fit, fmtTokens, reduced } from './dom.js';
import { createBasins } from './basins.js';
import { createQueue } from './queue.js';
import { createDials } from './dials.js';
import { createChamber } from './chamber.js';
import { createReservoirs } from './reservoirs.js';
import { createConstellation } from './constellation.js';
import { createSeismograph } from './seismograph.js';
import { createStream } from './stream.js';
import { createLabels } from './labels.js';
import { createInspector } from './inspector.js';
import { createAudio } from './audio.js';
import { createPalette } from './palette.js';

export function createUI(stage) {
  const app = document.getElementById('app');
  const host = document.getElementById('stage');
  const painters = [];
  const anim = (fn) => painters.push(fn);
  const toggleSound = createAudio();

  // --- top bar
  const logo = h('canvas', { 'aria-hidden': 'true' });
  let energy = 0;
  anim((dt, t) => {
    const f = fit(logo);
    if (!f) return;
    const { ctx, w } = f, c = w / 2;
    energy = Math.max(0, energy - dt * 1.6);
    const busy = state.sessions.filter((x) => x.state === 'working').length;
    ctx.beginPath();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const spike = i % 6 === 0 ? 4 + Math.min(busy, 8) * 0.5 + energy * 5 + Math.sin(t * 3 + i) * 1.5 : 0;
      const r = 10 + spike + Math.sin(a * 3 - t * 2) * 0.7;
      ctx[i ? 'lineTo' : 'moveTo'](c + Math.cos(a + t * 0.3) * r, c + Math.sin(a + t * 0.3) * r);
    }
    const g = ctx.createRadialGradient(c - 5, c - 6, 1, c, c, 20);
    g.addColorStop(0, '#fff'); g.addColorStop(0.3, '#6b748c'); g.addColorStop(0.75, '#0a0c12'); g.addColorStop(1, '#8b97b5');
    ctx.fillStyle = g; ctx.fill();
  });

  const statDefs = [[tr('AGENTS', 'AGENTES'), null, () => state.sessions.length], [tr('WORKING', 'ACTIVOS'), 'working', () => state.sessions.filter((x) => x.state === 'working').length], [tr('CONTEXT', 'CONTEXTO'), 'context', () => count('context')], [tr('WAITING', 'ESPERAN'), 'waiting', () => count('waiting')], [tr('FAULTS', 'FALLOS'), 'fault', () => count('fault')], [tr('TOKENS 7D', 'TOKENS 7D'), null, () => { const n = state.harnesses.filter((x) => x.tokens7d != null); return n.length ? fmtTokens(n.reduce((a, x) => a + x.tokens7d, 0)) : '--'; }]];
  const count = (k) => state.sessions.filter((x) => kindOf(x) === k).length;
  const stats = statDefs.map(([label, kind, get]) => {
    const v = h('strong', {}, '0');
    const box = h('div', { class: 'stat' }, v, h('span', {}, label));
    return { box, v, kind, get };
  });

  const clock = h('span'), sub = h('small');
  const srcPip = h('span', { class: 'pip' }), srcText = h('span');
  const source = h('button', { class: 'chip', type: 'button', title: tr('Switch live Agent Canvas / demo', 'Cambiar entre Agent Canvas en vivo y demo'), onclick: () => setMode(state.mode === 'live' ? 'demo' : 'live') }, srcPip, srcText);
  const cinemaBtn = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false', title: tr('Cinema mode (M)', 'Modo cine (M)'), onclick: () => cinema() }, tr('CINEMA', 'CINE'));
  const soundBtn = h('button', { class: 'chip opt', type: 'button', 'aria-pressed': 'false', title: tr('Sonification (S)', 'Sonido (S)'), onclick: () => sound() }, tr('SOUND', 'SONIDO'));
  const cinema = () => cinemaBtn.setAttribute('aria-pressed', String(app.classList.toggle('cinema')));
  const sound = () => soundBtn.setAttribute('aria-pressed', String(toggleSound()));
  const resetView = () => stage.resetCamera();
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
  const nextAlert = () => {
    const list = state.sessions.filter((x) => ['waiting', 'fault', 'context'].includes(kindOf(x))).sort(bySalience);
    if (!list.length) return toast(tr('NO ALERTS', 'SIN AVISOS'));
    const i = list.findIndex((x) => x.id === state.selection?.id);
    select({ type: 'session', id: list[(i + 1) % list.length].id });
  };
  const palette = createPalette([[tr('Cinema mode', 'Modo cine'), cinema], [tr('Toggle sound', 'Activar o quitar sonido'), sound], [tr('Reset camera', 'Recolocar la cámara'), resetView], [tr('Jump to next alert', 'Ir al siguiente aviso'), nextAlert], [tr('Switch live / demo data', 'Cambiar entre datos reales y demo'), () => source.click()], [tr('Fullscreen', 'Pantalla completa'), fullscreen]]);

  const top = h('header', { class: 'panel top' },
    h('div', { class: 'brand' }, logo, h('div', {}, h('h1', {}, 'SYNAPSE'), h('p', {}, tr('MONOLITH · FERROFLUID AGENT OFFICE', 'MONOLITH · OFICINA DE AGENTES EN FERROFLUIDO')))),
    h('div', { class: 'stats' }, stats.map((x) => x.box)),
    h('div', { class: 'tools' }, h('div', { class: 'clock' }, clock, sub), source, soundBtn, cinemaBtn,
      h('button', { class: 'chip opt', type: 'button', onclick: () => palette.open() }, '⌘K'),
      h('button', { class: 'chip only-narrow', type: 'button', onclick: () => app.classList.toggle('drawers') }, tr('PANELS', 'PANELES'))));

  const left = h('aside', { class: 'rail left', 'aria-label': tr('Basins and agents', 'Proyectos y agentes') }, createBasins(anim), createQueue(), createDials());
  const right = h('aside', { class: 'rail right', 'aria-label': tr('Approvals, quotas and topology', 'Aprobaciones, cuotas y mapa') }, createChamber(anim), createReservoirs(anim), createConstellation(anim));
  const dock = h('div', { class: 'dock' }, createSeismograph(anim), createStream());
  app.prepend(top, left);
  app.append(right, dock);

  // --- stage overlays
  const alarm = h('div', { class: 'alarm' });
  const toastEl = h('div', { class: 'toast off', role: 'status', 'aria-live': 'polite' });
  host.append(...['tl', 'tr', 'bl', 'br'].map((c) => h('i', { class: `corner ${c}` })), alarm, toastEl, h('div', { class: 'keys' }, tr('⌘K COMMAND · SPACE PULSE · N NEXT ALERT · R RESET · M CINEMA · S SOUND', '⌘K BUSCAR · ESPACIO PULSO · N SIGUIENTE AVISO · R RECOLOCAR · M CINE · S SONIDO')));
  createInspector(anim, host);
  const labels = createLabels(stage, host);

  let toastTimer = 0;
  on('toast', (msg) => {
    toastEl.textContent = msg; toastEl.classList.remove('off');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.add('off'), 2600);
  });

  function refreshTop() {
    for (const x of stats) {
      const val = String(x.get());
      if (x.v.textContent !== val) { x.v.textContent = val; x.box.classList.remove('bump'); void x.box.offsetWidth; x.box.classList.add('bump'); }
      x.box.style.setProperty('--c', x.kind && val !== '0' ? color(x.kind) : '#eef2fb');
    }
    const demo = state.mode === 'demo';
    // an Agent Canvas with nothing to read serves sample data: say so rather than call it live
    const sample = !demo && state.online && state.snapshot?.demo;
    srcText.textContent = demo ? 'DEMO' : !state.online ? tr('OFFLINE', 'SIN CONEXIÓN') : sample ? tr('SAMPLE DATA', 'DATOS DE MUESTRA') : tr('LIVE', 'EN VIVO');
    srcPip.style.setProperty('--c', demo ? '#58e1ff' : !state.online ? '#ff2448' : sample ? '#ffc04d' : '#63f2a8');
    // the whole office only breathes for what happened today; older alerts stay in the counters and lists
    const fresh = (k) => state.sessions.some((x) => kindOf(x) === k && Date.now() - (x.lastActive || 0) < 86_400_000);
    const attention = state.hitl.length || fresh('waiting') ? 'waiting' : fresh('fault') ? 'fault' : null;
    alarm.classList.toggle('on', !!attention);
    if (attention) alarm.style.setProperty('--c', color(attention));
    document.title = `${state.hitl.length ? `(${state.hitl.length}) ` : ''}SYNAPSE // MONOLITH`;
  }
  on('change', refreshTop);
  on('mode', refreshTop);
  on('event', (e) => {
    energy = Math.min(1.5, energy + (e.type === 'activity' ? 0.35 : 1));
    if (e.type !== 'spawn' && e.type !== 'status') return;
    if (e.kind === 'waiting' || e.kind === 'fault') toast(`${e.session.project} · ${statusText(e.session)}`);
  });
  refreshTop();

  const tick = () => {
    const d = new Date();
    clock.textContent = d.toTimeString().slice(0, 8);
    sub.textContent = `${stage.fps ? `${Math.round(stage.fps)} FPS · ` : ''}${d.toISOString().slice(11, 16)} UTC`;
  };
  tick();
  setInterval(tick, 500);

  // --- input
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return palette.isOpen ? palette.close() : palette.open(); }
    if (e.metaKey || e.ctrlKey || e.altKey || palette.isOpen || e.target.matches?.('input,textarea')) return;
    if (e.key === 'Escape') { select(null); app.classList.remove('drawers'); }
    else if (e.key === ' ' && !e.target.closest?.('button,[role="slider"]')) { e.preventDefault(); pulse(state.selection?.type === 'project' ? state.selection.id : null); }
    else if (e.key === 'm') cinema();
    else if (e.key === 's') sound();
    else if (e.key === 'r') resetView();
    else if (e.key === 'n') nextAlert();
  });
  // specular light that follows the pointer across the glass panels
  addEventListener('pointermove', (e) => {
    const p = e.target.closest?.('.panel');
    if (!p) return;
    const r = p.getBoundingClientRect();
    p.style.setProperty('--mx', `${e.clientX - r.left}px`);
    p.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });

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
  stage.onFrame((dt) => labels(dt));
  // ages ("12s", "3m") move on even when nothing else does
  setInterval(() => emit('tick'), 15_000);
}

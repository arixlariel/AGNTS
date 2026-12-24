// Wires data → places → stage, and the captions, panel, search and keys around it.
import { GARDEN_COLOR, pigmentOf } from '../../shared/palette.js';
import { createAway } from './ui/away.js';
import { h } from './ui/dom.js';
import { createPanel } from './ui/panel.js';
import { createSearch } from './ui/search.js';
import { connect } from './ui/source.js';
import { DEMO_PLACES, demoSnapshot } from './data/demo.js';
import { arrange, isAlert, isResting, keyOf, projects, seatsOf } from './data/world.js';
import { attach, DOWN, RIGHT } from './engine/camera.js';
import { createStage } from './engine/stage.js';
import { drawLabels } from './ui/labels.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search), demo = params.get('demo') === '1';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = $('sheet'), colorOf = (s) => GARDEN_COLOR[pigmentOf(s)];
let stage, labels, sessions = [], harnesses = [], claims = [], places = {}, drawnAs = '', online = true, dirty = true, busyUntil = 0, alertAt = 0, latest = null;

const wake = () => { busyUntil = performance.now() + 700; dirty = true; };
const panel = createPanel($('panel'), { onPick: (id) => pickAgent(id), onClose: wake, claims: () => claims, colorOf });
const away = createAway($('away'), { sessions: () => sessions, onPick: (id) => pickAgent(id), colorOf });
const search = createSearch($('search'), { sessions: () => sessions, demo, onPick: (id) => pickAgent(id), colorOf });

const clusterOf = (key) => stage.clusters.find((c) => c.project.key === key);
/** Puts a point of the floor in the middle of what the side panel leaves free. */
function reveal(x, z, distance) {
  const { cam } = stage;
  cam.to(x, z, distance);
  const box = $('panel').getBoundingClientRect(), middle = [cam.vw / 2, cam.vh / 2];
  if (box.width) cam.pan(middle, cam.vw < 700 ? [middle[0], box.top / 2] : [box.left / 2, middle[1]]);
  wake();
}
const closeUp = () => Math.min(stage.cam.fitD, innerWidth < innerHeight ? 100 : 62);
const listOf = (list, filter, project) => panel.show({ list, filter, project }, sessions, demo);
function openProject(key) {
  const c = clusterOf(key);
  if (!c) return;
  listOf(c.project.name, (s) => keyOf(s) === key, key);
  reveal(c.origin[0], c.origin[2], closeUp());
}
function pickAgent(id) {
  const s = sessions.find((x) => x.id === id);
  if (!s) return;
  const c = clusterOf(keyOf(s)), spot = c?.spot(id);
  panel.show({ agent: id }, sessions, demo);
  // an agent without a desk of its own is still in its cluster
  if (spot) reveal(spot[0], spot[2], Math.min(stage.cam.td, 54)); else if (c) reveal(c.origin[0], c.origin[2], closeUp());
}

const quotas = () => panel.show({ quotas: true }, sessions, demo, harnesses);
function counters() {
  const alerts = sessions.filter(isAlert), working = sessions.filter((s) => s.state === 'working');
  const button = (label, onclick, extra = {}) => h('button', { type: 'button', onclick, ...extra }, label);
  const count = (label, list, filter) => button([h('b', {}, String(list.length)), ` ${label}`], () => listOf(label[0].toUpperCase() + label.slice(1), filter), label === 'avisos' && list.length ? { class: 'hot', style: { '--tone': colorOf(list[0]) } } : {});
  const n = stage.clusters.filter((c) => !c.resting).length, resting = new Set(stage.clusters.filter((c) => c.resting).map((c) => c.project.key));
  $('counters').replaceChildren(...(online
    ? [button(`${n} ${n === 1 ? 'clúster' : 'clústeres'} en línea`, () => { stage.cam.goHome(); wake(); }), count('agentes', sessions, () => true), count('activos', working, (s) => s.state === 'working'), count('avisos', alerts, isAlert)]
    : [h('span', { class: 'offline' }, 'Sin conexión')]));
  $('tools').replaceChildren(button('Buscar', () => search.open()), ...(resting.size ? [button('En reposo', () => listOf('En reposo', (s) => resting.has(keyOf(s))))] : []), button('Reservas', () => panel.show({ claims: true }, sessions, demo)), button('Cuota', quotas), button('Ver todo', () => { stage.cam.goHome(); wake(); }));
  document.title = `${alerts.length ? `(${alerts.length}) ` : ''}Agent Origami`;
  // a screen reader is told only when who waits changes
  const waiting = alerts.map((s) => `${s.title || 'Sin título'}, ${s.project}: te espera`);
  if (waiting.join('\n') !== [...$('a11y').children].map((li) => li.textContent).join('\n')) $('a11y').replaceChildren(...waiting.map((text) => h('li', {}, text)));
  $('empty').hidden = !online || sessions.length > 0;
}

function layout() {
  const now = Date.now(), all = projects(sessions), { places: at, changes } = arrange(all, demo ? { ...DEMO_PLACES, ...places } : places);
  if (Object.keys(changes).length) {
    Object.assign(places, changes);
    if (!demo) fetch('/api/layout', { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-agent-canvas': '1' }, body: JSON.stringify(changes) }).catch(() => {});
  }
  stage.setWorld(all.map((project) => ({ project, place: at.get(project.key), seats: seatsOf(project, now), resting: isResting(project.agents, now) })));
  stage.refit();
  labels = drawLabels($('labels'), stage, { onProject: openProject, onAgent: pickAgent });
  wake();
}

function show() {
  sessions = Array.isArray(latest.sessions) ? latest.sessions.filter((s) => s?.id) : [];
  harnesses = latest.harnesses || [];
  claims = Array.isArray(latest.claims) ? latest.claims : [];
  // the clusters are folded again only when something they show has changed
  const shows = JSON.stringify(sessions.map((s) => [s.id, s.status, s.state, s.project, s.cwd, s.title, s.archived, s.parentId]));
  if (shows !== drawnAs) {
    const first = !drawnAs;
    drawnAs = shows;
    layout(); counters();
    if (first) stage.cam.goHome(true);
  }
  if (panel.open) panel.show(panel.open, sessions, demo, harnesses);
  away.update();
}

const keys = new Set();
addEventListener('keydown', (e) => {
  if (!stage) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); search.open(); return; }
  if ($('search').open || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === '/') { e.preventDefault(); search.open(); }
  else if (k === 'escape') { if (!e.repeat && !panel.close() && !away.close()) stage.cam.goHome(); }
  else if (k === 'f') stage.cam.goHome();
  else if (k === 'n') { const list = sessions.filter(isAlert); if (list.length) pickAgent(list[alertAt++ % list.length].id); }
  else if (k === '+' || k === '=') stage.cam.zoomAt(1.25);
  else if (k === '-') stage.cam.zoomAt(0.8);
  else if (/^(w|a|s|d|arrowup|arrowdown|arrowleft|arrowright)$/.test(k) && !e.target.closest('.body')) { e.preventDefault(); keys.add(k); }
  else if (k === 'tab') document.body.classList.add('keys');
  wake();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
addEventListener('pointerdown', () => document.body.classList.remove('keys'));

function steer(dt) {
  const x = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
  const y = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
  if (!x && !y) return;
  const step = stage.cam.td * 0.3 * dt;
  stage.cam.to(stage.cam.tx + (x * RIGHT[0] + y * DOWN[0]) * step, stage.cam.tz + (x * RIGHT[1] + y * DOWN[1]) * step);
  wake();
}

const stats = { frames: 0, cpu: 0 };
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  // 60 fps while something is being moved, 30 at rest, nothing while the tab is hidden
  const busy = now < busyUntil || keys.size > 0;
  const refining = stage.refining;
  if (!dirty && !busy && !refining && now - last < 32) return;
  if (still && !dirty && !busy && !refining) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const started = performance.now();
  steer(dt);
  const moving = stage.cam.step(dt);
  stage.draw(now / 1000);
  labels?.follow();
  dirty = moving;
  stats.cpu += (performance.now() - started - stats.cpu) * 0.05; stats.frames++;
}

const resize = () => { stage.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, 1.6)); wake(); };

async function start() {
  try { stage = await createStage(canvas, { still, forceWebGL: params.has('gl'), photoCanvas: $('photo') }); }
  catch (e) { console.error(e); $('nogl').hidden = false; return; }
  resize();
  // a graphics card that is reset takes the picture with it: reload, but not in a loop
  stage.onLost(() => { const last = Number(sessionStorage.getItem('origami:lost') || 0); if (Date.now() - last > 60_000) { sessionStorage.setItem('origami:lost', String(Date.now())); location.reload(); } else $('nogl').hidden = false; });
  if (!demo) places = await fetch('/api/layout', { cache: 'no-store' }).then((r) => r.json()).then((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('origami1:'))), () => ({}));
  attach(canvas, stage.cam, {
    onMove: wake,
    onHover: (px, py) => {
      const found = stage.hit(px, py), s = found?.id && sessions.find((x) => x.id === found.id);
      canvas.classList.toggle('over', Boolean(found));
      labels?.hover(s || null); dirty = true;
    },
    onTap: (px, py) => { const found = stage.hit(px, py); if (found?.id) pickAgent(found.id); else if (found) openProject(found.key); else panel.close(); },
  });
  addEventListener('resize', () => { const home = stage.cam.td >= stage.cam.fitD - 0.5; resize(); if (home) stage.cam.goHome(true); });
  connect({
    demo: demo && demoSnapshot,
    onData: (snap) => { latest = snap; show(); requestAnimationFrame(() => document.body.classList.add('ready')); },
    onLink: (up) => { if (up !== online) { online = up; counters(); } },
  });
  if (!demo) away.start();
  requestAnimationFrame(frame);
  // what the tests measure
  window.origami = { stage, stats, wake };
}
start();

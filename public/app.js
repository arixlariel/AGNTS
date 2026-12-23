// Wires data → model → scene → renderer, and the frame, callouts, panel, search and keys around it.
import { DEMO_PLACES } from './data/demo.js';
import { colorOf, isAlert } from './data/status.js';
import { connect } from './data/source.js';
import { isResting, keyOf, placeProjects, projectsOf, tileOffset } from './data/world.js';
import { loadModels } from './render/models.js';
import { createRenderer } from './render/render.js';
import { attach, createCamera } from './scene/camera.js';
import { H, W } from './scene/concept.js';
import { buildScene, CENTERS, hit } from './scene/scene.js';
import { createAway } from './ui/away.js';
import { h } from './ui/dom.js';
import { orrery } from './ui/orrery.js';
import { createRadial } from './ui/radial.js';
import { drawCallouts, drawFrame } from './ui/hud.js';
import { createPanel } from './ui/panel.js';
import { createSearch } from './ui/search.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search), concept = params.get('concept') === '1', demo = concept || params.get('demo') === '1';
const still = concept || matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = $('sea'), camera = createCamera(), STORE = 'embryo.places';
let renderer, latest = null, drawnAs = '', claims = [], resting = [], harnesses = [], sessions = [], scene = { reefs: [], tiles: [0], tall: false }, follow = null, hover = null, online = true, dpr = 1, dirty = true, busyUntil = 0, alertAt = 0;

const saved = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
const wake = () => { busyUntil = performance.now() + 700; dirty = true; };
const byId = (id) => scene.reefs.flatMap((r) => r.capsules).find((c) => c.agent.id === id);

const panel = createPanel($('panel'), { onPick: (id) => pickAgent(id), onClose: wake, claims: () => claims });
const away = createAway($('away'), { sessions: () => sessions, onPick: (id) => pickAgent(id) });
const search = createSearch($('search'), { sessions: () => sessions, demo, onPick: (id) => pickAgent(id) });

function focusReef(reef) {
  camera.to(CENTERS[reef.island][0] + reef.shift[0], CENTERS[reef.island][1] + reef.shift[1], scene.tall ? 1.5 : 1.9);
  wake();
}
function openReef(reef) {
  focusReef(reef);
  panel.show({ list: reef.project.name, project: reef.project.key, filter: (s) => keyOf(s) === reef.project.key }, sessions, demo);
}
function pickAgent(id) {
  const s = sessions.find((x) => x.id === id);
  if (!s) return;
  const capsule = byId(id), reef = scene.reefs.find((r) => r.project.key === keyOf(s));
  // an agent without a capsule of its own is still on its reef
  if (capsule) camera.to((capsule.a[0] + capsule.b[0]) / 2, (capsule.a[1] + capsule.b[1]) / 2, Math.max(camera.tz, scene.tall ? 1.7 : 1.9));
  else if (reef) focusReef(reef);
  wake();
  panel.show({ agent: id }, sessions, demo);
}

const openResting = () => { const keys = new Set(resting.map((p) => p.key)); panel.show({ list: 'En reposo', filter: (s) => keys.has(keyOf(s)) }, sessions, demo); };
const openList = (list, filter) => panel.show({ list, filter }, sessions, demo);
const radial = createRadial($('radial'), [
  ['Buscar', () => search.open()], ['Avisos', () => openList('Avisos', isAlert)], ['Reservas', () => panel.show({ claims: true }, sessions, demo)],
  ['Cuota', () => panel.show({ quotas: true }, sessions, demo, harnesses)], ['En reposo', openResting], ['Ver todo', () => camera.goHome()],
]);

function counters() {
  const alerts = sessions.filter(isAlert), working = sessions.filter((s) => s.state === 'working');
  const item = (label, list, filter) => h('button', { type: 'button', class: label === 'AVISOS' && list.length ? 'hot' : null, style: list.length && label === 'AVISOS' ? { '--tone': colorOf(list[0]) } : {}, onclick: () => panel.show({ list: label[0] + label.slice(1).toLowerCase(), filter }, sessions, demo) }, label, h('b', {}, String(list.length).padStart(3, '0')));
  $('counters').replaceChildren(...(online ? [item('AGENTES', sessions, () => true), item('ACTIVOS', working, (s) => s.state === 'working'), item('AVISOS', alerts, isAlert), h('button', { type: 'button', onclick: () => panel.show({ quotas: true }, sessions, demo, harnesses) }, 'CUOTA')] : [h('span', { class: 'offline' }, 'SIN CONEXIÓN CON AGENT CANVAS')]));
  document.title = `${alerts.length ? `(${alerts.length}) ` : ''}Agent Embryo`;
  $('a11y').replaceChildren(...alerts.map((s) => h('li', {}, `${s.title}, ${s.project}: te espera`)));
}

function layout() {
  const tall = innerWidth / innerHeight < 0.8;
  // resting projects give up their reef but keep their place for when they wake
  const all = projectsOf(sessions), now = Date.now(), projects = all.filter((p) => !isResting(p.agents, now));
  resting = all.filter((p) => isResting(p.agents, now)).sort((a, b) => b.lastActive - a.lastActive);
  const before = demo ? DEMO_PLACES : saved(), places = placeProjects(projects, before);
  if (!demo && projects.length) { try { localStorage.setItem(STORE, JSON.stringify({ ...before, ...places })); } catch { /* private window */ } }
  scene = buildScene(projects, places, Date.now(), tall);
  const offsets = scene.tiles.map(tileOffset);
  const home = tall ? [392, -500, 952, 1280] : [0, 0, W, H];
  const bounds = tall
    ? [Math.min(392, ...scene.reefs.map((r) => CENTERS[r.island][0] + r.shift[0] - 280)), Math.min(-500, ...scene.reefs.map((r) => CENTERS[r.island][1] + r.shift[1] - 250)), Math.max(952, ...scene.reefs.map((r) => CENTERS[r.island][0] + r.shift[0] + 280)), Math.max(1240, ...scene.reefs.map((r) => CENTERS[r.island][1] + r.shift[1] + 250))]
    : [Math.min(...offsets.map((o) => o[0])), Math.min(...offsets.map((o) => o[1])), Math.max(...offsets.map((o) => o[0] + W)), Math.max(...offsets.map((o) => o[1] + H))];
  camera.frame(innerWidth, innerHeight, home, bounds);
  // the orrery sits in the open water under the first four reefs
  const extra = resting.length ? [{ x: W / 2, y: tall ? 1190 : 668, el: orrery(resting, { onProject: (p) => panel.show({ list: p.name, project: p.key, filter: (s) => keyOf(s) === p.key }, sessions, demo), onAll: openResting }) }] : [];
  follow = drawCallouts($('callouts'), scene, { concept, onReef: openReef, onAgent: (c) => pickAgent(c.agent.id), extra });
  hover = null; dirty = true;
}

function resize() {
  // past 1.5 the extra pixels cost far more than they show
  dpr = Math.min(devicePixelRatio || 1, 1.5);
  renderer.resize(innerWidth, innerHeight, dpr);
  drawFrame($('frame'), innerWidth, innerHeight);
  const k = Math.min(innerWidth / W, innerHeight / H);
  document.documentElement.style.setProperty('--k', k);
  const was = scene.tall;
  layout();
  if (was !== scene.tall) camera.goHome(true); else camera.to(camera.tx, camera.ty, camera.tz, true);
  wake();
}

const keys = new Set();
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); search.open(); return; }
  if ($('search').open || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === '/') { e.preventDefault(); search.open(); }
  else if (k === 'escape') { if (!e.repeat && !radial.close() && !panel.close() && !away.close()) camera.goHome(); }
  else if (k === 'i') radial.toggle();
  else if (k === 'f') camera.goHome();
  else if (k === 'n') { const list = sessions.filter(isAlert); if (list.length) pickAgent(list[alertAt++ % list.length].id); }
  else if (k === '+' || k === '=') camera.zoomAt(1.25);
  else if (k === '-') camera.zoomAt(0.8);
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
  if (x || y) { camera.pan(-x * 700 * dt, -y * 700 * dt); wake(); }
}

const stats = { frames: 0, cpu: 0, sprites: 0 };
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  // 60 fps while something is being moved, 30 at rest, nothing while the tab is hidden
  const busy = now < busyUntil || keys.size > 0;
  if (!dirty && !busy && now - last < 32) return;
  if (still && !dirty && !busy) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const started = performance.now();
  steer(dt);
  const moving = camera.step(dt);
  stats.sprites = renderer.draw(scene, { x: camera.x, y: camera.y, s: camera.fit * camera.zoom * dpr }, still ? 0 : now / 1000, still ? 0 : 1, hover);
  follow?.(camera);
  dirty = moving;
  stats.cpu += (performance.now() - started - stats.cpu) * 0.05; stats.frames++;
}

/** A snapshot arrived. */
function show() {
  const snap = latest;
  sessions = Array.isArray(snap.sessions) ? snap.sessions.filter((s) => s?.id) : [];
  harnesses = snap.harnesses || [];
  claims = Array.isArray(snap.claims) ? snap.claims : [];
  // the scene is rebuilt only when something it shows has changed
  const shows = JSON.stringify(sessions.map((s) => [s.id, s.status, s.state, s.project, s.cwd, s.title, s.archived]));
  if (shows !== drawnAs) {
    drawnAs = shows;
    const first = !scene.reefs.length, at = [camera.tx, camera.ty, camera.tz];
    layout(); counters();
    if (first) camera.goHome(true); else camera.to(...at);
  }
  if (panel.open) panel.show(panel.open, sessions, demo, harnesses);
  away.update();
}
async function start() {
  document.body.classList.toggle('concept', concept);
  try { renderer = createRenderer(canvas); } catch (e) { console.error(e); $('nogl').hidden = false; return; }
  // the reefs are modelled here, in workers: a rough version at once, the fine one as it arrives
  loadModels((id, level, built) => { renderer.setModel(id, level, built); dirty = true; if (renderer.ready) document.body.classList.add('loaded'); })
    .then(() => document.body.classList.add('built'), (e) => console.error(e));
  attach(canvas, camera, {
    onMove: wake,
    onHover: (px, py) => { const found = hit(scene, ...camera.toWorld(px, py)); if (found?.capsule !== hover?.capsule || found?.reef !== hover?.reef) { hover = found; canvas.style.cursor = found ? 'pointer' : 'grab'; dirty = true; } },
    onTap: (px, py) => { const found = hit(scene, ...camera.toWorld(px, py)); if (found?.capsule) pickAgent(found.capsule.agent.id); else if (found) openReef(found.reef); else panel.close(); },
  });
  addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); location.reload(); });
  resize();
  camera.goHome(true);
  connect({
    demo,
    onData: (snap) => {
      latest = snap;
      show();
      document.body.classList.add('ready');
      wake();
    },
    onLink: (up) => { if (up !== online) { online = up; drawnAs = ''; counters(); } },
  });
  if (!demo) away.start();
  requestAnimationFrame(frame);
  // what the tests measure
  window.embryo = { camera, stats, get scene() { return scene; }, wake };
}
start();

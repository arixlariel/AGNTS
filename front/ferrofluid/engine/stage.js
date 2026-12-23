// The 3D observatory: four pools in a studio, the floating molecule of agents, camera and reactions to store events.
import * as THREE from 'three/webgpu';
import {
  interleavedGradientNoise, convertToTexture, pass, renderOutput, screenCoordinate, screenUV, smoothstep, time, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { buildEnvironment, buildLights, buildRoom, buildSlab, reach, POOLS } from './studio.js';
import { Vessel } from './vessel.js';
import { createCluster, MAX_BLOBS, MAX_LINKS } from './mercury.js';
import { createParticles } from './particles.js';
import * as store from '../core/store.js';
import { contextFill } from '../core/status.js';

const HOME = { az: 0, el: 0.4, dist: 11.7, target: new THREE.Vector3(0, 0.42, 0.25) };
// the camera goes all the way round and over the top, and stops where the table does: it never looks from below
const LOW = 0.07, HIGH = Math.PI - LOW, NEAR = 3.6, FAR = 14;
// where each agent floats in the molecule, and which of them a filament joins
const SEATS = [[-0.85, 2.25, 0.2], [-2.35, 1.4, 0.55], [0.15, 1.6, -0.9], [0.2, 0.95, 0.65], [1.75, 2.05, 0.15], [-1.35, 0.95, -0.75], [1.35, 1.05, -0.8], [0.75, 2.6, -0.45], [-2.15, 2.4, -0.55]].map((p) => new THREE.Vector3(...p));
const LINKS = [[0, 1], [0, 3], [0, 2], [3, 4], [2, 4], [5, 1], [6, 4], [7, 0], [8, 0]];
// label of each pool: the point on its rim it names, and where the text sits from there (in pixels), front, left, right, back
const CALLOUTS = [
  { rim: [-0.65, 0.65], dx: -170, dy: 34, tone: 'paper' },
  { rim: [-0.75, -0.5], dx: -74, dy: -118, tone: 'ink' },
  { rim: [0.6, -0.55], dx: 0, dy: -84, tone: 'paper' },
  { rim: [0.75, -0.45], dx: 56, dy: -44, tone: 'paper' },
];

const DAY = 86_400_000;
// A sphere is someone in the room: busy, waiting on you, broken, or seen in the last day. The rest are in the lists.
const inRoom = (s) => store.ALERT_KINDS.includes(store.sessionKind(s)) || s.state === 'working' || Date.now() - (s.lastActive || 0) < DAY;
const PLACE = { working: 0, check: 0, ship: 0, done: 1, context: 1, fault: 2, quota: 2, waiting: 3 };
// which projects get a pool: alerts, then whoever is busy
const URGENCY = { waiting: 8, quota: 7, fault: 6, check: 5, ship: 4, working: 3, context: 2, done: 1 };

export async function createStage(canvas) {
  // with reduced motion nothing drifts, bobs or ripples on its own; only real events move
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', forceWebGL: new URLSearchParams(location.search).has('gl') });
  await renderer.init();
  // full retina resolution, and some supersampling on ordinary screens; lowered in the loop if the machine cannot keep up
  const best = Math.min(2, Math.max(1.5, devicePixelRatio || 1));
  let ratio = best;
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  
  const scene = new THREE.Scene();
  const envTex = buildEnvironment(renderer);
  scene.environment = envTex;
  scene.environmentIntensity = 0.8;
  buildRoom(scene);
  buildSlab(scene);
  buildLights(scene);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

  // ---- pools, molecule, beads ------------------------------------------------------------------
  const uPrism = uniform(1);
  const slots = POOLS.map((p, i) => {
    const vessel = new Vessel();
    vessel.group.position.set(p.x, 0, p.z);
    scene.add(vessel.group);
    const slot = { i, ...p, r: vessel.radius, vessel, project: null };
    vessel.hit.userData.slot = slot;
    return slot;
  });
  const molecule = createCluster(envTex, new THREE.Vector3(-0.2, 1.75, 0), new THREE.Vector3(2.9, 1.35, 1.5), uPrism);
  scene.add(molecule.mesh);
  const agents = new Map(); // id -> floating sphere
  const fx = createParticles(scene, envTex);

  // Four pools, any number of projects: the most urgent and most recent get one, and so does whatever is selected.
  // what is happening today comes before an alert nobody has touched in days
  const today = (p) => Date.now() - p.lastActive < DAY;
  const rank = (a, b) => (today(b) - today(a)) || (URGENCY[b.kind] - URGENCY[a.kind]) || (b.lastActive - a.lastActive);
  function assign() {
    const present = new Map(store.state.projects.map((p) => [p.name, p]));
    const sel = store.state.selection;
    const wanted = sel?.type === 'project' ? sel.id : sel ? store.findSession(sel.id)?.project : null;
    const top = [...present.values()].sort((a, b) => (b.name === wanted) - (a.name === wanted) || rank(a, b)).slice(0, slots.length);
    const keep = new Set(top.map((p) => p.name));
    for (const s of slots) {
      if (!s.project) continue;
      if (keep.has(s.project.name)) s.project = present.get(s.project.name);
      else s.project = null;
    }
    const shown = new Set(slots.map((s) => s.project?.name));
    for (const p of top) {
      if (shown.has(p.name)) continue;
      // the concept's arrangement when there is room: busy in front, calm on the left, broken on the right
      const slot = [PLACE[p.kind], 0, 1, 2, 3].map((i) => slots[i]).find((s) => s && !s.project);
      slot.project = p;
    }
    for (const s of slots) s.vessel.setKind(s.project ? s.project.kind : 'done');
    seat();
  }
  // One molecule for the whole office: the most urgent agents in the room, plus the selected one. Choosing a pool moves
  // only the camera: taking the other projects' spheres away made them sink through the table and come up again.
  function seat() {
    const sel = store.state.selection;
    const picked = sel?.type === 'session' ? sel.id : null;
    const room = store.state.sessions.filter((x) => x.id === picked || inRoom(x))
      .sort((a, b) => (b.id === picked) - (a.id === picked) || store.bySalience(a, b));
    const list = room.slice(0, MAX_BLOBS);
    // one large context always gets a sphere: the largest one is the iridescent sphere
    const filling = room.find((x) => store.sessionKind(x) === 'context');
    if (filling && !list.includes(filling)) list[list.length - 1] = filling;
    const ids = new Set(list.map((x) => x.id));
    for (const [id, a] of agents) if (!ids.has(id)) a.leaving = true;
    for (const session of list) {
      const kind = store.sessionKind(session);
      let a = agents.get(session.id);
      if (!a) {
        const used = new Set([...agents.values()].map((v) => v.seat));
        // waiting agents take the right-hand seat of the concept, filling ones the prism seat
        const wish = kind === 'waiting' ? 4 : kind === 'context' ? 0 : -1;
        let n = wish >= 0 && !used.has(wish) ? wish : 0;
        while (used.has(n)) n++;
        if (n >= MAX_BLOBS) { // one still merging away gives up its seat
          const [gone, old] = [...agents].find(([, v]) => v.leaving) || [];
          if (!old) continue;
          agents.delete(gone); n = old.seat;
        }
        a = { seat: n, grow: 0, radius: 0, pos: SEATS[n].clone().setY(SEATS[n].y - 1.2), vel: new THREE.Vector3(), seed: n * 2.399, drip: 1 + Math.random() * 2 };
        agents.set(session.id, a);
      }
      a.leaving = false;
      a.session = session;
      a.kind = kind;
    }
  }
  store.on('change', assign);
  store.on('mode', () => { slots.forEach((s) => { s.project = null; }); agents.clear(); });
  if (store.state.snapshot) assign();

  const poolOf = (session) => slots.find((s) => s.project?.name === session?.project) || null;
  function dripFrom(agent, count = 1) {
    const slot = poolOf(agent.session);
    if (!slot) return;
    // beads leave the sphere and fly to the pool of its project
    for (let i = 0; i < count; i++) fx.drop(agent.pos, slot, i * 0.07);
  }
  store.on('event', (ev) => {
    const agent = ev.session && agents.get(ev.session.id);
    const slot = ev.session && poolOf(ev.session);
    if (ev.type === 'activity') { if (agent) dripFrom(agent, 2); return; }
    if (ev.type === 'spawn') { if (agent) dripFrom(agent, 5); slot?.vessel.ferro.kick(0.9); }
    if (ev.type === 'compact') { // the sphere collapses into its pool and reforms smaller
      if (agent) { dripFrom(agent, 14); agent.grow = 0.25; }
      slot?.vessel.ferro.splash(0, 0, 3);
    }
    if (ev.type === 'status') {
      if (agent) dripFrom(agent, 8);
      slot?.vessel.ferro.kick(1.2);
      slot?.vessel.ferro.splash(0, 0, 4);
    }
  });
  store.on('pulse', ({ project }) => {
    for (const s of slots) if (!project || s.project?.name === project) { s.vessel.ferro.kick(1.2); s.vessel.ferro.splash(0, 0, 4); }
    for (const a of agents.values()) if (!project || a.session.project === project) a.vel.y += 1.4;
  });

  // ---- camera -----------------------------------------------------------------------------------
  const cam = { az: HOME.az - 0.5, el: 0.6, dist: FAR, target: HOME.target.clone() };
  const goal = { az: HOME.az, el: HOME.el, dist: HOME.dist, target: HOME.target.clone() };
  let idleFor = 0;
  const TURN = Math.PI * 2;
  // turning back goes the short way, however many laps have been made
  const nearest = (angle, to) => to + Math.round((angle - to) / TURN) * TURN;
  function focus(sel) {
    const agent = sel?.type === 'session' ? agents.get(sel.id) : null;
    const slot = sel?.type === 'project' ? slots.find((s) => s.project?.name === sel.id) : sel ? poolOf(store.findSession(sel.id)) : null;
    if (!agent && !slot) { goal.target.copy(HOME.target); goal.dist = HOME.dist; goal.el = HOME.el; goal.az = nearest(cam.az, HOME.az); return; }
    if (agent) goal.target.copy(SEATS[agent.seat]);
    else goal.target.set(slot.x, 0.25, slot.z);
    goal.dist = agent ? 8.4 : 7.4;
    goal.el = agent ? 0.3 : 0.55;
    goal.az = nearest(cam.az, THREE.MathUtils.clamp(goal.target.x * 0.12, -0.45, 0.45));
  }
  const turn = (az, el) => { idleFor = 0; goal.az += az; goal.el = THREE.MathUtils.clamp(goal.el + el, LOW, HIGH); };
  const zoomBy = (factor) => { idleFor = 0; goal.dist = THREE.MathUtils.clamp(goal.dist * factor, NEAR, FAR); };
  // an agent that has left is not a subject to frame
  const selected = () => {
    const s = store.state.selection;
    return s && (s.type === 'session' ? store.findSession(s.id) : store.findProject(s.id)) ? s : null;
  };
  store.on('select', () => { assign(); focus(selected()); });
  const resetCamera = () => store.select(null);

  // ---- pointer: orbit, magnet, picking --------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2(9, 9);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.03);
  const onPlane = new THREE.Vector3();
  let drag = null, hover = null;
  const setNdc = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  function pick() {
    ray.setFromCamera(ndc, camera);
    let best = null, bestD = Infinity;
    for (const [id, a] of agents) {
      const depth = a.pos.distanceTo(ray.ray.origin);
      if (ray.ray.distanceToPoint(a.pos) < a.radius * 1.2 && depth < bestD) { bestD = depth; best = { type: 'session', id }; }
    }
    if (best) return best;
    const hit = ray.intersectObjects(slots.map((s) => s.vessel.hit), false)[0];
    const p = hit?.object.userData.slot.project;
    return p ? { type: 'project', id: p.name } : null;
  }
  function fluidAt() {
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(plane, onPlane)) return null;
    for (const s of slots) {
      const x = (onPlane.x - s.x) / s.r, z = (onPlane.z - s.z) / s.r;
      if (x * x + z * z < 0.98) return { slot: s, x, z };
    }
    return null;
  }
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    setNdc(e);
    idleFor = 0;
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.moved || Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        drag.x = e.clientX; drag.y = e.clientY;
        turn(-dx * 0.006, dy * 0.005);
      }
    }
    const f = fluidAt();
    if (hover && hover !== f?.slot) hover.vessel.ferro.magnet.target = 0;
    hover = f?.slot || null;
    if (f) {
      const m = f.slot.vessel.ferro.magnet;
      m.x = f.x; m.z = f.z; m.target = 1;
    }
    canvas.style.cursor = drag?.moved ? 'grabbing' : pick() ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', () => { if (hover) hover.vessel.ferro.magnet.target = 0; hover = null; });
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) {
      setNdc(e);
      const f = fluidAt();
      if (f) f.slot.vessel.ferro.splash(f.x, f.z, 2.6);
      store.select(pick());
    }
    drag = null;
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.001)); }, { passive: false });
  canvas.addEventListener('dblclick', resetCamera);

  // ---- post -------------------------------------------------------------------------------------
  const post = new THREE.RenderPipeline(renderer);
  post.outputColorTransform = false;
  const scenePass = pass(scene, camera, { samples: 4 });
  const graded = convertToTexture(smaa(renderOutput(scenePass.getTextureNode())));
  const fromCentre = screenUV.sub(0.5);
  // colour fringes only when the prism knob asks for them: at rest every edge stays crisp
  const spread = fromCentre.mul(fromCentre.dot(fromCentre)).mul(uPrism.sub(1).max(0).mul(0.006));
  const rgb = vec3(graded.sample(screenUV.sub(spread)).r, graded.sample(screenUV).g, graded.sample(screenUV.add(spread)).b);
  const vignette = smoothstep(1.15, 0.35, fromCentre.mul(vec2(1.0, 1.1)).length()).mul(0.2).add(0.8);
  const grain = interleavedGradientNoise(screenCoordinate.add(time.fract().mul(1000))).sub(0.5).mul(0.014);
  // the concept is nearly monochrome: keep the colour for what matters
  const mono = rgb.dot(vec3(0.2126, 0.7152, 0.0722));
  post.outputNode = vec4(vec3(mono).mix(rgb, 0.88).mul(vignette).add(grain), 1);

  // ---- resize + loop ----------------------------------------------------------------------------
  // (w, h) is the visible stage, (cw, ch) what is rendered. In cinema mode the canvas is the whole window and
  // the stage is a window onto it, so the stage can change size every frame without reallocating anything.
  let lens = 30, w = 1, h = 1, cw = 1, ch = 1, ox = 0, oy = 0, shift = 0, wide = false;
  const host = canvas.parentElement;
  function measure() {
    const r = host.getBoundingClientRect();
    w = Math.max(1, Math.floor(r.width)); h = Math.max(1, Math.floor(r.height));
    ox = wide ? r.left : 0; oy = wide ? r.top : 0;
    canvas.style.cssText = wide ? `left:${-ox}px;top:${-oy}px;width:${cw}px;height:${ch}px` : '';
    camera.aspect = w / h;
    // keep the whole slab in frame on narrow screens
    lens = camera.fov = THREE.MathUtils.clamp(2 * Math.atan(Math.tan((30 * Math.PI) / 360) * Math.max(1, 1.45 / camera.aspect)) * (180 / Math.PI), 30, 72);
  }
  function resize(force = false) {
    const r = host.getBoundingClientRect();
    const nw = Math.max(1, Math.floor(wide ? innerWidth : r.width)), nh = Math.max(1, Math.floor(wide ? innerHeight : r.height));
    if (!force && nw === cw && nh === ch) return;
    cw = nw; ch = nh;
    renderer.setSize(cw, ch, false);
    measure();
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(() => resize()).observe(host);
  addEventListener('resize', () => resize());
  resize();

  function sharpen(step) {
    slow = 0; quick = 0;
    ratio = Math.min(best, Math.max(1, ratio + step));
    renderer.setPixelRatio(ratio); resize(true);
  }
  const frameFns = new Set();
  const stats = (window.__stats = { fps: 0, webgpu: !!renderer.backend.isWebGPUBackend });
  let last = performance.now(), t = 0, frames = 0, acc = 0, slow = 0, quick = 0, before = 0, settled = false;
  const v = new THREE.Vector3();
  const toScreen = (x, y, z) => {
    v.set(x, y, z).project(camera);
    const px = (v.x * 0.5 + 0.5) * cw - ox, py = (-v.y * 0.5 + 0.5) * ch - oy;
    return { x: px, y: py, visible: v.z < 1 && px > 0 && px < w && py > 0 && py < h };
  };
  const api = {
    fps: 60,
    azimuth: 0,
    resetCamera,
    turn,
    /** Where the camera is, for the tests. */
    eye: () => camera.position.toArray(),
    up: () => new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).toArray(),
    /** Render the whole window (for cinema mode) or just the stage. */
    setWide: (on) => { wide = on; resize(true); },
    onFrame: (fn) => { frameFns.add(fn); return () => frameFns.delete(fn); },
    /** One callout per occupied pool: the point it names (x, y) and where its text goes (lx, ly). */
    anchors() {
      return slots.filter((s) => s.project).map((s) => {
        const c = CALLOUTS[s.i];
        const p = toScreen(s.x + c.rim[0] * s.r, 0.03, s.z + c.rim[1] * s.r);
        const k = Math.min(1, w / 1000);
        const mid = toScreen(s.x, 0, s.z);
        return { name: s.project.name, kind: s.project.kind, ...p, cx: mid.x, cy: mid.y, lx: p.x + c.dx * k, ly: p.y + c.dy * k, tone: c.tone };
      });
    },
    /** Spheres that wait for a person, for the targeting reticle. */
    marks() {
      const unit = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
      return [...agents].filter(([, a]) => !a.leaving && a.kind === 'waiting').sort((p, q) => store.bySalience(p[1].session, q[1].session)).map(([id, a]) => (
        { id, title: a.session.title || id, ...toScreen(a.pos.x, a.pos.y, a.pos.z), r: (a.radius * unit) / a.pos.distanceTo(camera.position) }
      ));
    },
  };

  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const spin = new THREE.Quaternion(), AXIS = new THREE.Vector3(0, 0, 1);
  let roll = 0;
  const tmp = new THREE.Vector3();
  function updateMolecule(dt) {
    const sel = selected();
    molecule.blobs.forEach((b) => b.set(0, -50, 0, 0));
    const at = [];
    // only one is iridescent, like the concept: among real agents a large context is common
    const fullest = [...agents.values()].filter((a) => a.kind === 'context' && !a.leaving).sort((a, b) => (b.session.ctx?.used || 0) - (a.session.ctx?.used || 0))[0];
    for (const [id, a] of agents) {
      const i = a.seat;
      tmp.copy(SEATS[i]);
      const busy = calm ? 0 : a.session.state === 'working' ? 0.09 : a.kind === 'waiting' ? 0 : 0.035;
      tmp.x += Math.sin(t * 0.7 + a.seed) * busy;
      tmp.y += Math.sin(t * 1.1 + a.seed * 2) * busy;
      if (a.kind === 'fault' && !calm) { tmp.x += Math.sin(t * 17 + a.seed) * 0.03; tmp.y += Math.cos(t * 21 + a.seed) * 0.03; }
      if (a.leaving) tmp.y -= 1.2;
      // damped spring so the spheres wobble into place
      a.vel.addScaledVector(tmp.sub(a.pos), 9 * dt).multiplyScalar(Math.exp(-3.4 * dt));
      a.pos.addScaledVector(a.vel, dt);
      a.grow += ((a.leaving ? 0 : 1) - a.grow) * (1 - Math.exp(-2.5 * dt));
      if (a.leaving && a.grow < 0.04) { agents.delete(id); continue; }
      const used = contextFill(a.session)?.ratio ?? 0.3;
      const picked = sel?.type === 'session' && sel.id === id;
      // finished more than an hour ago: smaller, so the ones at work stand out
      const resting = a.session.state !== 'working' && a.kind !== 'waiting' && Date.now() - (a.session.lastActive || 0) > DAY / 24;
      a.radius = (0.23 + used * 0.13) * (resting ? 0.72 : 1) * a.grow * (picked ? 1.2 + Math.sin(t * 5) * 0.03 : 1);
      // something just happened: the sphere swells for a moment
      const beat = a.session.state === 'working' ? 1 + 0.07 * Math.max(0, 1 - (Date.now() - (a.session.lastActive || 0)) / 1500) : 1;
      molecule.blobs[i].set(a.pos.x, a.pos.y, a.pos.z, a.radius * beat);
      // spheres stay clean; only a broken one grows thorns
      const bristle = a.kind === 'fault' ? 0.3 : 0;
      a.bristle = (a.bristle || 0) + (bristle - (a.bristle || 0)) * (1 - Math.exp(-4 * dt));
      molecule.spikes[i] = a.bristle * a.radius;
      molecule.film[i] = a === fullest ? 1 : 0;
      molecule.tints[i].set(store.KIND_COLOR[a.kind]);
      at[i] = a;
      a.drip -= dt;
      if (a.session.state === 'working' && a.drip <= 0) { a.drip = 1.4 + Math.random() * 2.6; dripFrom(a); }
    }
    let n = 0;
    for (const [p, q] of LINKS) {
      const a = at[p], b = at[q];
      if (!a || !b || n >= MAX_LINKS) continue;
      molecule.ends[n * 2].set(a.pos.x, a.pos.y, a.pos.z, 0);
      molecule.ends[n * 2 + 1].set(b.pos.x, b.pos.y, b.pos.z, 0);
      n++;
    }
    molecule.links.value = n;
    molecule.fit();
    molecule.mesh.visible = agents.size > 0;
  }

  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now; t += dt; acc += dt; frames++; idleFor += dt;
    if (acc > 0.5) {
      api.fps = Math.round(frames / acc); acc = 0; frames = 0;
      const counts = !document.hidden && t > 6 && !settled;
      slow = counts && api.fps < 50 ? slow + 1 : 0;
      quick = counts && api.fps >= 58 ? quick + 1 : 0;
      // a lower resolution that buys nothing (a capped frame rate) is undone for good
      if (slow >= 8 && before && api.fps < before * 1.1) { settled = true; sharpen(0.25); }
      else if (slow >= 8 && ratio > 1) { before = api.fps; sharpen(-0.25); }
      else if (quick >= 40 && ratio < best) { before = 0; sharpen(0.25); }
    }

    const sel = selected();
    uPrism.value = store.state.knobs.dispersion;
    const k = 1 - Math.exp(-3.2 * dt);
    cam.az += (goal.az - cam.az) * k;
    cam.el += (goal.el - cam.el) * k;
    cam.dist += (goal.dist - cam.dist) * k;
    cam.target.lerp(goal.target, k);
    const drift = calm ? 0 : Math.min(1, Math.max(0, idleFor - 3) / 4);
    const az = cam.az + Math.sin(t * 0.09) * 0.07 * drift;
    const el = THREE.MathUtils.clamp(cam.el + Math.sin(t * 0.063) * 0.03 * drift + Math.max(0, 1 - camera.aspect) * 0.9, LOW, HIGH);
    // an orientation rather than a "look at", so going over the top is continuous
    camera.quaternion.setFromEuler(euler.set(-el, az, 0));
    // past the top the picture turns half round, so the floor stays at the bottom
    const over = el > Math.PI / 2;
    roll += ((over ? Math.PI : 0) - roll) * k;
    camera.quaternion.multiply(spin.setFromAxisAngle(AXIS, roll));
    camera.position.set(0, 0, 1).applyQuaternion(camera.quaternion);
    // never through a wall or the ceiling: the camera comes closer instead
    const near = Math.min(cam.dist, reach(cam.target, camera.position));
    camera.position.multiplyScalar(near).add(cam.target);
    api.azimuth = az + roll;
    // the inspector sheet covers the right side of the stage: slide the framing so the subject stays clear of it
    shift += ((sel && w > 820 ? 180 : 0) - shift) * k;
    if (wide) measure();
    // where a wall holds the camera closer than asked, a wider lens keeps the same things in frame
    camera.fov = Math.min(Math.max(lens, 60), (360 / Math.PI) * Math.atan(Math.tan((lens * Math.PI) / 360) * (cam.dist / near)));
    if (wide) { camera.setViewOffset(w, h, shift - ox, -oy, cw, ch); }
    else if (shift > 0.5) camera.setViewOffset(w, h, shift, 0, w, h);
    else { camera.clearViewOffset(); camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();

    for (const s of slots) {
      const f = s.vessel.ferro;
      f.gain = store.state.knobs.flux;
      f.tension = store.state.knobs.tension;
      s.vessel.update(dt, calm ? 0 : t);
      if (!calm && Math.random() < dt * 0.25) f.splash(Math.random() * 1.2 - 0.6, Math.random() * 1.2 - 0.6, 0.4);
    }
    molecule.clock.value = calm ? 0 : t;
    updateMolecule(dt);
    fx.update(dt);
    for (const fn of frameFns) fn(dt, t);
    stats.fps = api.fps;
    post.render();
  });

  return api;
}

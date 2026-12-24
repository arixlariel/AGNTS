// The workshop: a dish per project on benches that come in as they are needed, a molecule of agents over each dish,
// the camera, the pointer and the reactions to what the store reports.
import * as store from '../../core/store.js';
import { contextFill, KIND_COLOR } from '../../core/status.js';
import { FerroSim } from '../sim.js';
import { createRenderer } from './renderer.js';
import { LIMITS } from './liquid.js';
import { ROOM, TOP, TABLES, SEATS, MAX_POOLS, POOL_R, assignSeats, tablesFor, reachIn } from './layout.js';

// the calm surface of the liquid in its dish
const SURF = TOP + 0.01;
// the camera goes all the way round and over the top, and never looks from below
const LOW = 0.07, HIGH = Math.PI - LOW, NEAR = 0.55, REST_AZ = 0.5, REST_EL = 0.56;
const FOV = 40, TAU = Math.PI * 2;
// where the spheres of one project float over its dish: the first is the one the others hang from
const PERCH = [[0, 0.3, 0], [-0.12, 0.225, 0.055], [0.125, 0.24, -0.025], [0.025, 0.39, -0.06], [-0.09, 0.365, -0.025], [0.068, 0.205, 0.1]];
const DAY = 86_400_000;
const URGENCY = { waiting: 8, quota: 7, fault: 6, check: 5, ship: 4, working: 3, context: 2, done: 1 };
// A sphere is someone in the room: busy, waiting on you, broken, or seen in the last day. The rest are in the lists.
const inRoom = (s) => store.ALERT_KINDS.includes(store.sessionKind(s)) || s.state === 'working' || Date.now() - (s.lastActive || 0) < DAY;
const linear = (hex) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const COLOR = Object.fromEntries(Object.entries(KIND_COLOR).map(([k, hex]) => [k, linear(hex)]));
// how strongly each state shines by itself: the ones that need someone, most
const SHINE = { waiting: 0.32, fault: 0.3, quota: 0.26, check: 0.16, ship: 0.16, working: 0.14, context: 0.12, done: 0.015 };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export async function createStage(canvas) {
  const renderer = await createRenderer(canvas);
  if (!renderer) return null;
  // with reduced motion nothing drifts, bobs or ripples on its own; only real events move
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- pools ------------------------------------------------------------------------------------
  const pools = new Map(); // key of the project -> pool
  // places remembered by the browser belong to this room, not to the one before it
  const SEAT_KEY = 'bench-seats';
  let kept = store.recall(SEAT_KEY) || {};
  let benches = tablesFor([]);
  const keyOf = (p) => p.cwd || p.name;
  const today = (p) => Date.now() - p.lastActive < DAY;
  const rank = (a, b) => (today(b) - today(a)) || (URGENCY[b.kind] - URGENCY[a.kind]) || (b.lastActive - a.lastActive);

  function assign() {
    const sel = store.state.selection;
    const wanted = sel?.type === 'project' ? sel.id : sel ? store.findSession(sel.id)?.project : null;
    const list = [...store.state.projects].sort((a, b) => (b.name === wanted) - (a.name === wanted) || rank(a, b)).slice(0, MAX_POOLS);
    // the oldest places are handed out first, so a project keeps its own for as long as it is on the table
    const keys = list.map(keyOf);
    const seats = assignSeats([...keys.filter((k) => k in kept), ...keys.filter((k) => !(k in kept))], kept);
    const live = new Set(keys);
    for (const [key, pool] of pools) if (!live.has(key) || pool.seat !== seats[key]) pools.delete(key);
    for (const p of list) {
      const key = keyOf(p);
      if (!(key in seats)) continue;
      let pool = pools.get(key);
      if (!pool) {
        const seat = seats[key];
        const sim = new FerroSim();
        pool = { key, seat, ...SEATS[seat], sim, open: store.state.snapshot ? 0.02 : 1, stale: 0 };
        pools.set(key, pool);
      }
      pool.project = p;
      pool.sim.setKind(p.kind);
    }
    // one place per project, remembered in this browser; those that are away keep theirs while there is room
    if (list.length) {
      const next = { ...seats };
      const taken = new Set(Object.values(next));
      for (const [k, n] of Object.entries(kept)) if (!(k in next) && !taken.has(n)) { next[k] = n; taken.add(n); }
      if (JSON.stringify(next) !== JSON.stringify(kept)) { kept = next; if (store.state.mode === 'live') store.keep(SEAT_KEY, kept); }
    }
    benches = tablesFor([...pools.values()].map((p) => p.seat));
    seat();
  }

  // ---- molecules ---------------------------------------------------------------------------------
  const agents = new Map(); // session id -> floating sphere
  const poolOf = (session) => [...pools.values()].find((p) => p.project.name === session?.project) || null;
  function seat() {
    const sel = store.state.selection;
    const picked = sel?.type === 'session' ? sel.id : null;
    const seen = new Set();
    let total = 0;
    const ordered = [...pools.values()].sort((a, b) => rank(a.project, b.project));
    for (const pool of ordered) {
      const members = store.state.sessions.filter((x) => x.project === pool.project.name && (x.id === picked || inRoom(x)))
        .sort((a, b) => (b.id === picked) - (a.id === picked) || store.bySalience(a, b)).slice(0, Math.min(PERCH.length, LIMITS.blobs - total));
      // the parent of the others goes on top
      members.sort((a, b) => members.some((x) => x.parentId === b.id) - members.some((x) => x.parentId === a.id));
      total += members.length;
      for (const session of members) {
        seen.add(session.id);
        let a = agents.get(session.id);
        if (a && a.pool !== pool) { agents.delete(session.id); a = null; }
        if (!a) {
          const used = new Set([...agents.values()].filter((v) => v.pool === pool).map((v) => v.perch));
          let n = 0;
          while (used.has(n) && n < PERCH.length - 1) n++;
          a = { pool, perch: n, grow: 0, radius: 0, vel: [0, 0, 0], seed: agents.size * 2.399 + n, drip: 1 + Math.random() * 2 };
          a.pos = perchOf(a);
          a.pos[1] -= 0.16;
          agents.set(session.id, a);
        }
        a.leaving = false;
        a.session = session;
        a.kind = store.sessionKind(session);
      }
    }
    for (const [id, a] of agents) if (!seen.has(id)) a.leaving = true;
  }
  function perchOf(a) {
    const [x, y, z] = PERCH[a.perch];
    return [a.pool.x + x, TOP + y, a.pool.z + z];
  }

  store.on('change', assign);
  store.on('mode', () => { pools.clear(); agents.clear(); kept = store.state.mode === 'live' ? store.recall(SEAT_KEY) || {} : {}; });
  if (store.state.snapshot) assign();

  // ---- drops of liquid ----------------------------------------------------------------------------
  const drops = [];
  function drop(from, pool, delay = 0, over) {
    if (drops.length >= LIMITS.drops) drops.shift();
    drops.push({ p: over?.p ?? [from[0], from[1] - 0.015, from[2]], v: over?.v ?? [(Math.random() - 0.5) * 0.07, -0.02, (Math.random() - 0.5) * 0.07], life: over?.life ?? 3, delay, pool, r: over?.r ?? 0.0036 * (0.7 + Math.random() * 0.8), crown: !!over });
  }
  function stepDrops(dt) {
    for (let i = drops.length - 1; i >= 0; i--) {
      const b = drops[i];
      if (b.delay > 0) { b.delay -= dt; continue; }
      b.life -= dt;
      b.v[1] -= 0.75 * dt;
      for (let k = 0; k < 3; k++) b.p[k] += b.v[k] * dt;
      const x = (b.p[0] - b.pool.x) / POOL_R, z = (b.p[2] - b.pool.z) / POOL_R;
      const inside = x * x + z * z < 0.95;
      const landed = b.v[1] < 0 && b.p[1] < (inside ? SURF + 0.008 : TOP);
      if (landed && inside && !b.crown) {
        b.pool.sim.splash(x, z, 300 * b.r);
        for (let k = 0; k < 4; k++) {
          const a = Math.random() * TAU;
          drop(b.p, b.pool, 0, { p: [b.p[0], b.p[1] + 0.004, b.p[2]], v: [Math.cos(a) * 0.07, 0.12 + Math.random() * 0.1, Math.sin(a) * 0.07], life: 1.2, r: 0.0011 + Math.random() * 0.001 });
        }
      }
      if (landed || b.life <= 0) drops.splice(i, 1);
    }
  }
  function dripFrom(agent, count = 1) {
    for (let i = 0; i < count; i++) drop(agent.pos, agent.pool, i * 0.07);
  }
  store.on('event', (ev) => {
    const agent = ev.session && agents.get(ev.session.id);
    const pool = ev.session && poolOf(ev.session);
    if (ev.type === 'activity') { if (agent) dripFrom(agent, 2); return; }
    if (ev.type === 'spawn') { if (agent) dripFrom(agent, 5); pool?.sim.kick(0.9); }
    if (ev.type === 'compact') { // the sphere collapses into its pool and reforms smaller
      if (agent) { dripFrom(agent, 14); agent.grow = 0.25; }
      pool?.sim.splash(0, 0, 3);
    }
    if (ev.type === 'status') {
      if (agent) dripFrom(agent, 8);
      pool?.sim.kick(1.2);
      pool?.sim.splash(0, 0, 4);
    }
  });
  store.on('pulse', ({ project }) => {
    for (const p of pools.values()) if (!project || p.project.name === project) { p.sim.kick(1.2); p.sim.splash(0, 0, 4); }
    for (const a of agents.values()) if (!project || a.session.project === project) a.vel[1] += 0.28;
  });

  // ---- camera -----------------------------------------------------------------------------------
  // Where the camera rests: far enough to hold every bench that has a dish, seen from the side the window is not on.
  let framed = null;
  function home() {
    const used = [...pools.values()].map((p) => p.seat);
    const key = `${benches.join()}|${used.length}|${Math.round((w / h) * 50)}`;
    if (framed?.key === key) return framed;
    const points = [];
    for (const n of benches) {
      const [x, z] = TABLES[n];
      // one bench with a few dishes: the dishes are the subject, not the ends of the bench
      const reach = benches.length > 1 || used.length > 3 ? 1.12 : 0.62;
      for (const dx of [-reach, reach]) points.push([x + dx, TOP, z - 0.55], [x + dx, TOP, z + 0.55]);
      points.push([x, TOP + 0.44, z]);
    }
    const lo = [0, 1, 2].map((i) => Math.min(...points.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...points.map((p) => p[i])));
    const target = [(lo[0] + hi[0]) / 2, TOP + 0.08, (lo[2] + hi[2]) / 2];
    const el = clamp(REST_EL + (benches.length - 1) * 0.05, REST_EL, 0.78), az = REST_AZ;
    const tan = Math.tan((lens * Math.PI) / 360), aspect = w / h;
    const back = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
    const right = [Math.cos(az), 0, -Math.sin(az)], up = [-Math.sin(az) * Math.sin(el), Math.cos(el), -Math.cos(az) * Math.sin(el)];
    const fits = (dist) => points.every((q) => {
      const rel = sub(q, target), depth = dist - dot(rel, back);
      return depth > 0.3 && Math.abs(dot(rel, right)) < depth * tan * aspect * 0.86 && Math.abs(dot(rel, up)) < depth * tan * 0.82;
    });
    let near = 1.3, far = 12;
    for (let i = 0; i < 24; i++) { const mid = (near + far) / 2; if (fits(mid)) far = mid; else near = mid; }
    return (framed = { key, az, el, dist: far, target });
  }
  const farthest = () => Math.max(4, home().dist * 1.35);
  // it opens from across the room and closes in: the way in
  const cam = { az: -0.55, el: 0.72, dist: 5.2, target: [0, TOP, 0] };
  const goal = { az: REST_AZ, el: REST_EL, dist: 2.6, target: [0, TOP + 0.08, 0], free: true };
  let idleFor = 0;
  const nearest = (angle, to) => to + Math.round((angle - to) / TAU) * TAU;
  function focus(sel) {
    const agent = sel?.type === 'session' ? agents.get(sel.id) : null;
    const pool = sel?.type === 'project' ? [...pools.values()].find((p) => p.project.name === sel.id) : sel ? poolOf(store.findSession(sel.id)) : null;
    goal.free = !agent && !pool;
    if (goal.free) { const rest = home(); Object.assign(goal, { key: rest.key, target: [...rest.target], dist: rest.dist, el: rest.el, az: nearest(cam.az, rest.az) }); return; }
    goal.target = agent ? perchOf(agent) : [pool.x, TOP + 0.09, pool.z];
    goal.dist = agent ? 0.95 : 1.15;
    goal.el = agent ? 0.28 : 0.5;
    goal.az = nearest(cam.az, REST_AZ * 0.7);
  }
  const turn = (az, el) => { idleFor = 0; goal.az += az; goal.el = clamp(goal.el + el, LOW, HIGH); };
  const zoomBy = (factor) => { idleFor = 0; goal.dist = clamp(goal.dist * factor, NEAR, farthest()); };
  // an agent that has left is not a subject to frame
  const selected = () => {
    const s = store.state.selection;
    return s && (s.type === 'session' ? store.findSession(s.id) : store.findProject(s.id)) ? s : null;
  };
  store.on('select', () => { assign(); focus(selected()); });
  const resetCamera = () => store.select(null);

  // the view of this frame: where the camera is and how a pixel of the canvas maps to a ray
  const view = { pos: [0, 2, 3], fwd: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0], map: [2, -1, -2, 1], still: false };
  // (w, h) is the visible stage, (cw, ch) what is rendered. In cinema mode the canvas is the whole window and
  // the stage is a window onto it, so the stage can change size every frame without reallocating anything.
  let w = 1, h = 1, cw = 1, ch = 1, ox = 0, oy = 0, shift = 0, pushed = 0, push = 0, wide = false, lens = FOV, roll = 0;

  /** From a point of the room to pixels of the stage. */
  function toScreen(x, y, z) {
    const d = sub([x, y, z], view.pos), depth = dot(d, view.fwd);
    const nx = dot(d, view.right) / dot(view.right, view.right) / depth, ny = dot(d, view.up) / dot(view.up, view.up) / depth;
    const px = ((nx - view.map[1]) / view.map[0]) * cw - ox, py = ((ny - view.map[3]) / view.map[2]) * ch - oy;
    return { x: px, y: py, depth, visible: depth > 0.1 && px > 0 && px < w && py > 0 && py < h };
  }

  // ---- pointer: orbit, magnet, picking --------------------------------------------------------------
  let pointer = null, drag = null, hover = null;
  function ray() {
    const u = pointer[0] / cw, v = pointer[1] / ch;
    const nx = u * view.map[0] + view.map[1], ny = v * view.map[2] + view.map[3];
    const d = [0, 1, 2].map((i) => view.fwd[i] + view.right[i] * nx + view.up[i] * ny);
    const len = Math.hypot(...d);
    return d.map((c) => c / len);
  }
  const setPointer = (e) => { const r = canvas.getBoundingClientRect(); pointer = [((e.clientX - r.left) / r.width) * cw, ((e.clientY - r.top) / r.height) * ch]; };
  function fluidAt() {
    const d = ray();
    if (Math.abs(d[1]) < 1e-5) return null;
    const t = (SURF + 0.02 - view.pos[1]) / d[1];
    if (t <= 0) return null;
    const px = view.pos[0] + d[0] * t, pz = view.pos[2] + d[2] * t;
    for (const pool of pools.values()) {
      const x = (px - pool.x) / POOL_R, z = (pz - pool.z) / POOL_R;
      if (x * x + z * z < 1.2) return { pool, x, z };
    }
    return null;
  }
  function pick() {
    const d = ray();
    let best = null, bestD = Infinity;
    for (const [id, a] of agents) {
      const rel = sub(a.pos, view.pos), along = dot(rel, d);
      const off = Math.hypot(...sub(rel, d.map((c) => c * along)));
      if (along > 0 && off < Math.max(0.028, a.radius * 1.3) && along < bestD) { bestD = along; best = { type: 'session', id }; }
    }
    if (best) return best;
    const f = fluidAt();
    return f ? { type: 'project', id: f.pool.project.name } : null;
  }
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    setPointer(e);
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
    if (hover && hover !== f?.pool) hover.sim.magnet.target = 0;
    hover = f?.pool || null;
    if (f) Object.assign(f.pool.sim.magnet, { x: f.x, z: f.z, target: 1 });
    canvas.style.cursor = drag?.moved ? 'grabbing' : pick() ? 'pointer' : 'grab';
  });
  const letGo = () => { if (hover) hover.sim.magnet.target = 0; hover = null; };
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', letGo);
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) {
      setPointer(e);
      const f = fluidAt();
      if (f) f.pool.sim.splash(f.x, f.z, 2.6);
      store.select(pick());
    }
    drag = null;
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); idleFor = 0; zoomBy(Math.exp(e.deltaY * 0.001)); }, { passive: false });
  canvas.addEventListener('dblclick', resetCamera);

  // ---- size ---------------------------------------------------------------------------------------
  const host = canvas.parentElement;
  const best = Math.min(2, devicePixelRatio || 1);
  // how many pixels are traced per CSS pixel; the loop moves it to keep the frame rate
  let scale = Math.min(1.35, best);
  function measure() {
    const r = host.getBoundingClientRect();
    w = Math.max(1, Math.floor(r.width)); h = Math.max(1, Math.floor(r.height));
    ox = wide ? r.left : 0; oy = wide ? r.top : 0;
    canvas.style.cssText = wide ? `left:${-ox}px;top:${-oy}px;width:${cw}px;height:${ch}px` : '';
    // keep the whole table in frame on narrow screens
    lens = clamp(2 * Math.atan(Math.tan((FOV * Math.PI) / 360) * Math.max(1, 1.2 / (w / h))) * (180 / Math.PI), FOV, 70);
  }
  function resize() {
    const r = host.getBoundingClientRect();
    cw = Math.max(1, Math.floor(wide ? innerWidth : r.width));
    ch = Math.max(1, Math.floor(wide ? innerHeight : r.height));
    measure();
  }
  new ResizeObserver(resize).observe(host);
  addEventListener('resize', resize);
  resize();

  // ---- the frame ----------------------------------------------------------------------------------
  const frameFns = new Set();
  const stats = (window.__stats = { fps: 0, baked: true, scale, pools: 0, benches: 1, errors: renderer.errors });
  let last = performance.now(), t = 0, frames = 0, acc = 0, slow = 0, quick = 0, count = 0;

  function moleculeScene(dt) {
    const sel = selected();
    const blobs = [], links = [], index = new Map(), groups = new Map();
    // only one is iridescent: among real agents a large context is common
    const fullest = [...agents.values()].filter((a) => a.kind === 'context' && !a.leaving).sort((a, b) => (b.session.ctx?.used || 0) - (a.session.ctx?.used || 0))[0];
    for (const [id, a] of agents) {
      const target = perchOf(a);
      const busy = calm ? 0 : a.session.state === 'working' ? 0.014 : a.kind === 'waiting' ? 0 : 0.005;
      target[0] += Math.sin(t * 0.7 + a.seed) * busy;
      target[1] += Math.sin(t * 1.1 + a.seed * 2) * busy;
      if (a.kind === 'fault' && !calm) { target[0] += Math.sin(t * 17 + a.seed) * 0.004; target[1] += Math.cos(t * 21 + a.seed) * 0.004; }
      if (a.leaving) target[1] -= 0.16;
      // damped spring so the spheres wobble into place
      const damp = Math.exp(-3.4 * dt);
      for (let k = 0; k < 3; k++) { a.vel[k] = (a.vel[k] + (target[k] - a.pos[k]) * 9 * dt) * damp; a.pos[k] += a.vel[k] * dt; }
      a.grow += ((a.leaving ? 0 : 1) - a.grow) * (1 - Math.exp(-2.5 * dt));
      if (a.leaving && a.grow < 0.04) { agents.delete(id); continue; }
      const used = contextFill(a.session)?.ratio ?? 0.3;
      const picked = sel?.type === 'session' && sel.id === id;
      // finished more than an hour ago: smaller, so the ones at work stand out
      const resting = a.session.state !== 'working' && a.kind !== 'waiting' && Date.now() - (a.session.lastActive || 0) > DAY / 24;
      const base = (0.18 + used * 0.12) * (a.perch ? 0.84 : 1.14) * 0.17;
      a.radius = base * (resting ? 0.74 : 1) * a.grow * (picked ? 1.22 + Math.sin(t * 5) * 0.03 : 1);
      // something just happened: the sphere swells for a moment
      const beat = a.session.state === 'working' ? 1 + 0.07 * Math.max(0, 1 - (Date.now() - (a.session.lastActive || 0)) / 1500) : 1;
      a.drawn = a.radius * beat;
      // spheres stay clean; only a broken one grows thorns
      a.bristle = (a.bristle || 0) + ((a.kind === 'fault' ? 0.3 : 0) - (a.bristle || 0)) * (1 - Math.exp(-4 * dt));
      if (!groups.has(a.pool)) groups.set(a.pool, []);
      groups.get(a.pool).push([id, a]);
      a.drip -= dt;
      if (a.session.state === 'working' && a.drip <= 0) { a.drip = 1.4 + Math.random() * 2.6; dripFrom(a); }
    }
    for (const [, members] of groups) {
      const first = blobs.length;
      members.sort((p, q) => p[1].perch - q[1].perch);
      for (const [id, a] of members) {
        if (blobs.length >= LIMITS.blobs) break;
        index.set(id, blobs.length);
        const light = renderer.light(a.pool.seat).map((v) => v * 1.25);
        blobs.push({ x: a.pos[0], y: a.pos[1], z: a.pos[2], r: a.drawn, tint: COLOR[a.kind], film: a === fullest ? 1 : 0, spike: a.bristle * a.radius, glow: SHINE[a.kind] * 0.6, light });
      }
      if (blobs.length === first) continue;
      // a filament from each to the one that sent it, or to the one on top
      for (const [id, a] of members.slice(1)) {
        const from = index.get(a.session.parentId), to = index.get(id);
        if (to === undefined || links.length >= LIMITS.links) continue;
        links.push([from !== undefined && from >= first ? from : first, to]);
      }
    }
    return { blobs, links };
  }

  function poolScene(dt) {
    const out = [], dirty = [];
    const knobs = store.state.knobs;
    for (const pool of pools.values()) {
      const s = pool.sim;
      s.tension = knobs.tension;
      pool.open += (1 - pool.open) * (1 - Math.exp(-2.5 * dt));
      if (pool.open > 0.999) pool.open = 1;
      s.gain = knobs.flux;
      s.advance(dt, calm ? 0 : t);
      if (!calm && Math.random() < dt * 0.25) s.splash(Math.random() * 1.2 - 0.6, Math.random() * 1.2 - 0.6, 0.4);
      // a calm mirror barely changes: bake it a few times a second instead of every frame
      const restless = s.kind !== 'done' || s.boost > 0.05 || s.magnet.k > 0.02;
      if (restless || (count + pool.seat) % 4 === 0 || !pool.baked) { dirty.push({ seat: pool.seat, sim: s }); pool.baked = true; }
      const metal = s.kind === 'done' ? 1 : 0;
      const tint = COLOR[s.kind];
      pool.tint ||= [...tint];
      pool.metal ??= metal;
      const k = 1 - Math.exp(-2.6 * dt);
      for (let i = 0; i < 3; i++) pool.tint[i] += (tint[i] - pool.tint[i]) * k;
      pool.metal += (metal - pool.metal) * k;
      const picked = store.state.selection?.type === 'project' && store.state.selection.id === pool.project.name;
      out.push({
        seat: pool.seat, x: pool.x, y: SURF - 0.004, z: pool.z, r: POOL_R * Math.max(0.05, pool.open),
        liquid: pool.tint, metal: pool.metal,
        glow: pool.tint.map((v) => v * SHINE[s.kind] * (picked || pool === hover ? 2.4 : 1) + (picked || pool === hover ? 0.02 : 0)),
        rough: clamp(s.p.rough, 0.05, 0.11),
      });
    }
    return { pools: out, dirty };
  }

  function moveCamera(dt) {
    const sel = selected();
    if (goal.free && !sel) {
      // the table grew or the window changed shape: move to the new resting framing, unless it was moved by hand
      const rest = home();
      if (rest.key !== goal.key) Object.assign(goal, { key: rest.key, target: [...rest.target], dist: rest.dist, el: rest.el, az: nearest(cam.az, rest.az) });
    }
    // the way in is taken slowly enough to be seen; with reduced motion there is no way in
    const k = calm ? 1 : 1 - Math.exp(-(t < 3.5 ? 1.25 : 3.2) * dt);
    push += (pushed - push) * (calm ? 1 : 1 - Math.exp(-2.2 * dt));
    const dist = cam.dist * (1 - 0.17 * push);
    const before = [...view.pos, ...view.right, ...view.up, ...view.map];
    cam.az += (goal.az - cam.az) * k;
    cam.el += (goal.el - cam.el) * k;
    cam.dist += (goal.dist - cam.dist) * k;
    cam.target = cam.target.map((v, i) => v + (goal.target[i] - v) * k);
    const aspect = w / h;
    const el = clamp(cam.el + Math.max(0, 1 - aspect) * 0.5, LOW, HIGH);
    // past the top the picture turns half round, so the floor stays at the bottom
    roll += ((el > Math.PI / 2 ? Math.PI : 0) - roll) * k;
    const ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(el), se = Math.sin(el);
    // an orientation rather than a "look at", so going over the top is continuous
    const back = [sa * ce, se, ca * ce];
    const r0 = [ca, 0, -sa], u0 = [-sa * se, ce, -ca * se];
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const right = r0.map((v, i) => v * cr + u0[i] * sr), up = u0.map((v, i) => v * cr - r0[i] * sr);
    // never through a wall or the ceiling: the camera comes closer instead
    const at = { x: cam.target[0], y: cam.target[1], z: cam.target[2] };
    const near = Math.min(dist, reachIn(at, { x: back[0], y: back[1], z: back[2] }));
    view.pos = cam.target.map((v, i) => v + back[i] * near);
    // where a wall holds the camera closer than asked, a wider lens keeps the same things in frame
    const fov = Math.min(Math.max(lens, 80), (360 / Math.PI) * Math.atan(Math.tan((lens * Math.PI) / 360) * (dist / near)));
    const tan = Math.tan((fov * Math.PI) / 360);
    view.fwd = back.map((v) => -v);
    view.right = right.map((v) => v * tan * aspect);
    view.up = up.map((v) => v * tan);
    // the inspector sheet covers the right side of the stage: slide the framing so the subject stays clear of it
    shift += ((sel && w > 560 ? Math.min(180, w * 0.25) : 0) - shift) * k;
    if (Math.abs(shift) < 0.3) shift = 0;
    if (wide) measure();
    view.map = [(2 * cw) / w, (2 * (shift - ox)) / w - 1, (-2 * ch) / h, 1 + (2 * oy) / h];
    const after = [...view.pos, ...view.right, ...view.up, ...view.map];
    const moved = after.reduce((s, v, i) => s + Math.abs(v - before[i]), 0);
    view.still = moved < 4e-4;
    return { azimuth: cam.az + roll };
  }

  const api = {
    fps: 60,
    azimuth: 0,
    baked: true,
    resetCamera,
    turn,
    /** Where the camera is, for the tests. */
    eye: () => [...view.pos],
    up: () => { const len = Math.hypot(...view.up); return view.up.map((v) => v / len); },
    room: () => ROOM,
    benches: () => [...benches],
    /** Render the whole window (for cinema mode) or just the stage. */
    setWide: (on) => { wide = on; resize(); },
    /** Cinema closes in on the benches; leaving it pulls back out. */
    cinema: (on) => { pushed = on ? 1 : 0; idleFor = 0; },
    onFrame: (fn) => { frameFns.add(fn); return () => frameFns.delete(fn); },
    /** Callouts: what needs you or is busy, and what is looked at. The rest keep quiet until the pointer is on them. */
    anchors() {
      const sel = store.state.selection;
      const picked = sel?.type === 'project' ? sel.id : sel ? store.findSession(sel.id)?.project : null;
      const all = [...pools.values()];
      const score = (p) => (p.project.name === picked) * 100 + (p === hover) * 50 + URGENCY[p.project.kind] + today(p.project) * 8;
      const named = all.length <= 4 ? all : all.filter((p) => p.project.name === picked || p === hover || (today(p.project) && p.project.kind !== 'done') || p.project.working)
        .sort((a, b) => score(b) - score(a)).slice(0, 6);
      return named.map((pool) => {
        const mid = toScreen(pool.x, TOP, pool.z);
        // the rim point and the text go away from the middle of the picture
        const sx = mid.x < w / 2 ? -1 : 1, sy = mid.y < h * 0.55 ? -1 : 1;
        const p = toScreen(pool.x + 0.66 * POOL_R * sx, SURF + 0.01, pool.z + 0.66 * POOL_R * (sy > 0 ? 0.75 : -0.75));
        const k = Math.min(1, w / 1000);
        return { name: pool.project.name, kind: pool.project.kind, x: p.x, y: p.y, visible: p.visible, cx: mid.x, cy: mid.y, lx: p.x + (sx < 0 ? -170 : 50) * k, ly: p.y + (sy < 0 ? -90 : 34) * k, tone: 'paper' };
      });
    },
    /** Spheres that wait for a person, for the targeting reticle. */
    marks() {
      const unit = h / (2 * Math.hypot(...view.up));
      return [...agents].filter(([, a]) => !a.leaving && a.kind === 'waiting').sort((p, q) => store.bySalience(p[1].session, q[1].session)).map(([id, a]) => {
        const s = toScreen(...a.pos);
        return { id, title: a.session.title || id, ...s, r: (a.radius * unit) / Math.max(0.1, s.depth) };
      });
    },
  };

  let dead = false;
  renderer.lost.then((e) => { dead = true; store.toast(e.message); setTimeout(() => location.reload(), 1500); });

  function loop(now) {
    if (dead) return;
    requestAnimationFrame(loop);
    // 60 while someone is looking at it move, 30 at rest
    const busy = idleFor < 6 || !view.still;
    if (now - last < (busy ? 1000 / 62 : 1000 / 31)) return;
    const dt = clamp((now - last) / 1000, 0.001, 0.05);
    last = now; t += dt; acc += (now - (loop.at ?? now - 16)) / 1000; loop.at = now; frames++; idleFor += dt; count++;

    const { azimuth } = moveCamera(dt);
    api.azimuth = azimuth;
    const { pools: poolList, dirty } = poolScene(dt);
    stepDrops(dt);
    const molecule = moleculeScene(dt);
    const d = Math.min(2, devicePixelRatio || 1);
    // never more than about three million pixels drawn, however big the window
    const s = Math.min(scale, Math.sqrt(3.4e6 / (cw * ch)));
    const tanY = Math.hypot(...view.up), tanX = Math.hypot(...view.right);
    const [mx, ox0, my, oy0] = view.map;
    renderer.render({
      ...molecule, pools: poolList, dirty, tables: benches, time: calm ? 0 : t,
      drops: drops.filter((b) => b.delay <= 0).map((b) => ({ p: b.p, r: b.r, tint: b.pool.tint || COLOR.done, light: renderer.light(b.pool.seat) })),
    }, {
      pos: view.pos, fwd: view.fwd, up: view.up.map((v) => v / tanY),
      frustum: [ox0 * tanX, (ox0 + mx) * tanX, oy0 * tanY, (oy0 + my) * tanY],
    }, Math.max(64, Math.round(cw * s)), Math.max(64, Math.round(ch * s)), Math.round(cw * d), Math.round(ch * d));
    for (const fn of frameFns) fn(dt, t);

    if (acc > 0.75) {
      api.fps = Math.round(frames / acc); acc = 0; frames = 0;
      if (!document.hidden && t > 3 && busy) {
        // only below 30 frames a second is detail given up; with room to spare it comes back
        slow = api.fps < 29 ? slow + 1 : 0;
        quick = api.fps > 55 ? quick + 1 : 0;
        if (slow >= 2 && scale > 0.7) { scale = Math.max(0.7, scale - 0.15); slow = 0; }
        else if (quick >= 8 && scale < best) { scale = Math.min(best, scale + 0.15); quick = 0; }
      }
      Object.assign(stats, { fps: api.fps, scale: s, pools: pools.size, benches: benches.length });
    }
  }
  requestAnimationFrame(loop);
  return api;
}

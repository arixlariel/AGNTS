// The life of the little town, with no DOM and no three.js: a street plan with places to come from and go to,
// traffic that keeps to its lane, gives way and stops at the lights, and people who only ever appear out of a door,
// a car or a bus, and leave the same way. Nothing is created or destroyed on the road.

const LANE = 0.36, WALK = 0.92, BOX = 0.78, BAY = 1.75, STEP = 0.05;
export const STREET = { lane: LANE, walk: WALK, box: BOX, bay: BAY };

export const KINDS = {
  sedan: { length: 0.66, speed: 1.5, colours: ['#c8553d', '#4c86a8', '#f1ece0', '#6f8f6a', '#3f4750', '#b7b2a6'] },
  hatch: { length: 0.54, speed: 1.45, colours: ['#e98a5a', '#7aa6a0', '#e5d6a8', '#8a5a7c', '#d9624a'] },
  taxi: { length: 0.66, speed: 1.55, colours: ['#f0b429'] },
  van: { length: 0.82, speed: 1.25, colours: ['#f1ece0', '#4c86a8', '#8d8a7c'] },
  truck: { length: 1.2, speed: 1.05, colours: ['#c8553d', '#3d6c8f', '#4f7a5c'] },
  bus: { length: 1.55, speed: 1.1, colours: ['#d9624a', '#2f8f83'] },
  rubbish: { length: 1.0, speed: 0.9, colours: ['#5f8a55'] },
  repair: { length: 0.82, speed: 1.6, colours: ['#f0a020'] },
  post: { length: 0.4, speed: 1.4, colours: ['#e5c02f'] },
  scooter: { length: 0.38, speed: 1.35, colours: ['#4c86a8', '#c8553d', '#6f8f6a'] },
  bike: { length: 0.36, speed: 0.75, colours: ['#c8553d', '#3f3d38', '#2f8f83'] },
};
const PRIVATE = ['sedan', 'hatch', 'sedan', 'taxi', 'hatch', 'sedan', 'bike', 'scooter', 'sedan', 'van'];
export const COATS = ['#c8553d', '#3d6c8f', '#d8a23a', '#4f7a5c', '#8a5a7c', '#e8e2d4', '#44423e'];

export function seeded(seed) { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** The driver's right-hand side when heading along `d` (x, z seen from above). */
const rightOf = (d) => [-d[1], d[0]];

/** Streets round every cell, and everything that stands beside them. */
export function createPlan(slabs, spacing, seed = 7) {
  const rnd = seeded(seed), nodes = new Map(), edges = [], seen = new Map();
  const cells = new Map(slabs.map(([x, z, half], k) => [`${Math.round(x / spacing)},${Math.round(z / spacing)}`, { x, z, half, k }]));
  const node = (i, j) => {
    const id = `${i},${j}`;
    if (!nodes.has(id)) nodes.set(id, { id, at: [(i + 0.5) * spacing, (j + 0.5) * spacing], arms: new Map(), offset: (((i * 5 + j * 3) % 4) + 4) % 4 * 3 });
    return nodes.get(id);
  };
  const join = (a, b) => {
    const id = `${a.id}|${b.id}`;
    if (seen.has(id)) return;
    const dir = sub(b.at, a.at).map((v) => Math.sign(v)), edge = { id, a, b, dir, length: spacing };
    seen.set(id, edge); edges.push(edge);
    a.arms.set(dir.join(), { to: b, edge }); b.arms.set(dir.map((v) => -v || 0).join(), { to: a, edge });
  };
  for (const key of cells.keys()) {
    const [i, j] = key.split(',').map(Number);
    join(node(i - 1, j - 1), node(i, j - 1)); join(node(i - 1, j), node(i, j));
    join(node(i - 1, j - 1), node(i - 1, j)); join(node(i, j - 1), node(i, j));
  }

  // the two sides of every street: a project's block, or the town's edge
  const sides = [];
  for (const edge of edges) for (const side of [1, -1]) {
    const n = rightOf(edge.dir).map((v) => v * side), mid = add(add(edge.a.at, edge.dir, spacing / 2), n, spacing / 2);
    sides.push({ edge, side, n, cell: cells.get(`${Math.round(mid[0] / spacing)},${Math.round(mid[1] / spacing)}`) || null });
  }
  const point = (edge, t, n, off) => add(add(edge.a.at, edge.dir, t), n, off);
  const bays = [], doors = [], benches = [], stops = [], houses = [];
  const bay = (s, t, tag, extra) => bays.push({ id: bays.length, edge: s.edge, t, n: s.n, at: point(s.edge, t, s.n, BAY), tag, cluster: s.cell?.k ?? -1, taken: null, ...extra });
  const door = (s, t, off, tag) => doors.push({ id: doors.length, edge: s.edge, t, n: s.n, at: point(s.edge, t, s.n, off), tag, cluster: s.cell?.k ?? -1 });
  const bench = (s, t) => benches.push({ edge: s.edge, t, n: s.n, at: point(s.edge, t, s.n, 1.3), taken: false });
  const outer = sides.filter((s) => !s.cell);
  // the depot takes one outer side, away from the camera when there is one
  const depot = [...outer].sort((a, b) => a.n[0] + a.n[1] - (b.n[0] + b.n[1]))[0];
  let warehouse = null;
  for (const s of sides) {
    const mid = spacing / 2;
    if (s.cell) {
      for (let k = 0; k < 4; k++) bay(s, mid - 3.6 + k * 0.56, 'block');
      door(s, mid, spacing / 2 - s.cell.half - 0.02, 'block');
      bench(s, mid + 1.5); bench(s, mid - 5.2);
    } else if (s === depot) {
      for (let k = 0; k < 5; k++) bay(s, mid - 3 + k * 0.9, 'depot');
      warehouse = { at: point(s.edge, mid - 1.2, s.n, 3.6), n: s.n, dir: s.edge.dir };
      door(s, mid + 2.2, 2.6, 'depot');
    } else {
      for (let k = 0; k < 3; k++) bay(s, mid - 1 + k * 0.56, 'town');
      for (let t = 2.1; t < spacing - 1.9; t += 1.45) {
        if (t > mid - 2 && t < mid + 1) continue;
        if (Math.abs(t - (mid + 3.4)) < 0.9) continue;
        const h = { at: point(s.edge, t, s.n, 2.55), n: s.n, w: 0.62 + rnd() * 0.4, d: 0.5 + rnd() * 0.25, h: 0.34 + rnd() * 0.46, seed: Math.floor(rnd() * 1e6) };
        houses.push(h);
        door(s, t, 2.55 - h.d / 2, 'home');
      }
    }
  }
  // bus stops: every other outer side, and one on each block
  outer.filter((s) => s !== depot).forEach((s, i) => { if (i % 2 === 0) stops.push({ edge: s.edge, t: spacing / 2 + 3.4, n: s.n, side: s.side, at: point(s.edge, spacing / 2 + 3.4, s.n, 1.2), waiting: [] }); });
  sides.filter((s) => s.cell && s.n[0] + s.n[1] < 0).forEach((s, i) => { if (i % 2 === 0) stops.push({ edge: s.edge, t: spacing / 2 + 3.4, n: s.n, side: s.side, at: point(s.edge, spacing / 2 + 3.4, s.n, 1.2), waiting: [] }); });

  return { spacing, nodes, edges, bays, doors, benches, stops, houses, warehouse, signals: [...nodes.values()].filter((n) => n.arms.size >= 3) };
}

/** What the lights of a junction show to traffic running along an axis (0 = x, 1 = z). */
export function light(node, axis, time) {
  if (node.arms.size < 3) return 'green';
  const t = (time + node.offset) % 12, own = axis === 0 ? t : (t + 6) % 12;
  return own < 4.6 ? 'green' : own < 5.4 ? 'yellow' : 'red';
}
const crossable = (node, axis, time) => node.arms.size < 3 || (time + node.offset + (axis === 0 ? 6 : 0)) % 12 < 2;

function bezier(a, c, b, out, extra) {
  const n = Math.max(4, Math.ceil((gap(a, c) + gap(c, b)) / 0.14));
  for (let i = 1; i <= n; i++) {
    const u = i / n, v = 1 - u;
    out.push({ p: [v * v * a[0] + 2 * v * u * c[0] + u * u * b[0], v * v * a[1] + 2 * v * u * c[1] + u * u * b[1]], ...extra });
  }
}

/** Where on a street a given direction of travel is, `t` measured from the edge's first end. */
const laneAt = (edge, t, dir) => add(add(edge.a.at, edge.dir, t), rightOf(dir), LANE);
const along = (edge, dir) => (dir[0] === edge.dir[0] && dir[1] === edge.dir[1] ? 1 : -1);

/** The junctions between leaving `edge` heading `dir` and arriving on `goal`, never turning back. */
function route(edge, dir, goal, goalT, fromT) {
  const forward = along(edge, dir);
  if (goal === edge && (goalT - fromT) * forward > 1.2) return { legs: [], dir };
  const start = forward > 0 ? edge.b : edge.a;
  const queue = [{ node: start, heading: dir, cost: forward > 0 ? edge.length - fromT : fromT, legs: [] }], best = new Map();
  while (queue.length) {
    let k = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].cost < queue[k].cost) k = i;
    const at = queue.splice(k, 1)[0];
    if (at.done) return at;
    const key = `${at.node.id} ${at.heading}`;
    if (best.has(key)) continue;
    best.set(key, true);
    for (const [name, arm] of at.node.arms) {
      const out = name.split(',').map(Number);
      if (out[0] === -at.heading[0] && out[1] === -at.heading[1]) continue;
      const legs = [...at.legs, { node: at.node, into: at.heading, out, edge: arm.edge }];
      if (arm.edge === goal) queue.push({ done: true, legs, dir: out, cost: at.cost + (along(goal, out) > 0 ? goalT : goal.length - goalT) });
      queue.push({ node: arm.to, heading: out, cost: at.cost + arm.edge.length + (name === at.heading.join() ? 0 : 0.6), legs });
    }
  }
  return null;
}

/** A drive as one polyline: out of where it is, through the junctions, into where it goes. */
function drivePath(from, to, goal) {
  const points = [], junctions = [];
  const lead = 0.75;
  let edge = from.edge, dir = from.dir, t = from.t;
  const plan = route(edge, dir, goal.edge, goal.t, t);
  if (!plan) return null;
  if (from.bay) {
    // back out of the space into the lane, ending behind it and facing the way it will go
    const exit = t - along(edge, dir) * lead, q = laneAt(edge, exit, dir);
    points.push({ p: from.bay.at, reverse: true });
    bezier(from.bay.at, laneAt(edge, t, dir), q, points, { reverse: true });
    t = exit;
  } else points.push({ p: from.at });
  for (const leg of plan.legs) {
    const enter = add(add(leg.node.at, leg.into, -BOX), rightOf(leg.into), LANE), leave = add(add(leg.node.at, leg.out, BOX), rightOf(leg.out), LANE);
    bezier(points.at(-1).p, [(points.at(-1).p[0] + enter[0]) / 2, (points.at(-1).p[1] + enter[1]) / 2], enter, points);
    const straight = leg.into[0] === leg.out[0] && leg.into[1] === leg.out[1];
    const corner = straight ? [(enter[0] + leave[0]) / 2, (enter[1] + leave[1]) / 2] : (leg.into[0] ? [leave[0], enter[1]] : [enter[0], leave[1]]);
    const junction = { node: leg.node, axis: leg.into[0] ? 0 : 1, into: leg.into, out: leg.out, turn: straight ? 'on' : (rightOf(leg.into)[0] === leg.out[0] && rightOf(leg.into)[1] === leg.out[1] ? 'right' : 'left'), at: points.length - 1 };
    bezier(enter, corner, leave, points);
    junction.to = points.length - 1;
    junctions.push(junction);
    edge = leg.edge; dir = leg.out; t = along(edge, dir) > 0 ? BOX : edge.length - BOX;
  }
  if (goal.bay) {
    const turnIn = laneAt(goal.edge, goal.t - along(goal.edge, plan.dir) * lead, plan.dir);
    bezier(points.at(-1).p, [(points.at(-1).p[0] + turnIn[0]) / 2, (points.at(-1).p[1] + turnIn[1]) / 2], turnIn, points);
    bezier(turnIn, laneAt(goal.edge, goal.t, plan.dir), goal.bay.at, points);
  } else {
    const end = laneAt(goal.edge, goal.t, plan.dir);
    bezier(points.at(-1).p, [(points.at(-1).p[0] + end[0]) / 2, (points.at(-1).p[1] + end[1]) / 2], end, points);
  }
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + gap(points[i - 1].p, points[i].p));
  return { points, s, total: s.at(-1), junctions: junctions.map((j) => ({ ...j, s: s[j.at], end: s[j.to] })), dir: plan.dir };
}

export function createCity(slabs, spacing, { seed = 131, activity = [] } = {}) {
  const plan = createPlan(slabs, spacing, seed), rnd = seeded(seed + 1);
  const vehicles = [], people = [], crossing = new Map(), held = new Map();
  let time = 0, needs = activity, next = 0;
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const heading = (bay) => bay.n.slice(); // nose in
  const vehicle = (kind, extra) => {
    const v = { id: next++, kind, ...KINDS[kind], colour: pick(KINDS[kind].colours), at: [0, 0], heading: [1, 0], v: 0, s: 0, path: null, bay: null, wait: 0, stuck: 0, state: 'parked', reversing: false, rider: false, beacon: false, load: 0, ...extra };
    vehicles.push(v);
    return v;
  };
  const park = (v, bay) => { v.bay = bay; bay.taken = v.id; v.at = bay.at.slice(); v.heading = heading(bay); v.state = 'parked'; v.path = null; v.v = 0; v.reversing = false; v.rider = false; };

  const free = (tags) => plan.bays.filter((b) => b.taken === null && tags.includes(b.tag));
  const spaces = plan.bays.filter((b) => b.tag !== 'depot');
  const fleet = Math.min(96, Math.round(spaces.length * 0.45));
  for (let i = 0; i < fleet; i++) {
    const open = free(['block', 'town']);
    if (!open.length) break;
    park(vehicle(PRIVATE[i % PRIVATE.length], { use: 'private', wait: rnd() * 30 }), pick(open));
  }
  for (const [kind, use] of [['truck', 'freight'], ['truck', 'freight'], ['repair', 'repair'], ['post', 'post']]) {
    const open = free(['depot'])[0] || free(['town'])[0];
    if (open) park(vehicle(kind, { use, home: open, wait: rnd() * 6 }), open);
  }
  // buses and the dustcart never park: they go round from stop to stop
  const onStreet = (v, edge, t, dir) => { Object.assign(v, { edge, t, dir, at: laneAt(edge, t, dir), heading: dir.slice(), state: 'stopped', wait: rnd() * 3, rider: true }); };
  const buses = Math.min(4, Math.max(1, Math.ceil(slabs.length / 4)), plan.stops.length);
  for (let i = 0; i < buses; i++) {
    const stop = plan.stops[Math.floor((i * plan.stops.length) / buses)], dir = stop.side > 0 ? stop.edge.dir : stop.edge.dir.map((v) => -v || 0);
    onStreet(vehicle('bus', { use: 'bus', aboard: [], stop }), stop.edge, stop.t, dir);
  }
  onStreet(vehicle('rubbish', { use: 'round' }), plan.edges[0], spacing * 0.3, plan.edges[0].dir);

  // ---------- people ----------
  const corner = (node, sx, sz) => ({ key: `${node.id}:${sx}${sz}`, at: [node.at[0] + sx * WALK, node.at[1] + sz * WALK], node, sx, sz });
  const nearSidewalk = (place) => add(add(place.edge.a.at, place.edge.dir, place.t), place.n, WALK);
  const ends = (place) => [[place.edge.a, 1], [place.edge.b, -1]].map(([node, k]) => {
    const at = add(add(node.at, place.edge.dir, k * WALK), place.n, WALK);
    return corner(node, Math.sign(at[0] - node.at[0]), Math.sign(at[1] - node.at[1]));
  });
  /** Corner to corner round the blocks; a step across a street remembers which one. */
  function steps(c) {
    const out = [];
    const { node, sx, sz } = c;
    out.push({ to: corner(node, -sx, sz), axis: node.arms.has(`0,${sz}`) ? 1 : null, arm: `0,${sz}`, cost: WALK * 2 });
    out.push({ to: corner(node, sx, -sz), axis: node.arms.has(`${sx},0`) ? 0 : null, arm: `${sx},0`, cost: WALK * 2 });
    for (const [arm, dir] of [[`${sx},0`, [sx, 0]], [`0,${sz}`, [0, sz]]]) {
      const street = node.arms.get(arm);
      if (street) out.push({ to: corner(street.to, dir[0] ? -sx : sx, dir[1] ? -sz : sz), axis: null, cost: spacing - WALK * 2 });
    }
    return out;
  }
  function walkPath(a, b) {
    const from = nearSidewalk(a), to = nearSidewalk(b);
    const path = [{ p: a.at }, { p: from }];
    if (!(a.edge === b.edge && a.n[0] === b.n[0] && a.n[1] === b.n[1])) {
      const goals = new Map(ends(b).map((c) => [c.key, gap(c.at, to)]));
      const queue = ends(a).map((c) => ({ c, cost: gap(c.at, from), path: [{ p: c.at }] })), seen = new Set();
      let found = null;
      while (queue.length && !found) {
        let k = 0;
        for (let i = 1; i < queue.length; i++) if (queue[i].cost < queue[k].cost) k = i;
        const at = queue.splice(k, 1)[0];
        if (at.done) { found = at; break; }
        if (seen.has(at.c.key)) continue;
        seen.add(at.c.key);
        if (goals.has(at.c.key)) queue.push({ done: true, c: at.c, cost: at.cost + goals.get(at.c.key), path: at.path });
        for (const s of steps(at.c)) queue.push({ c: s.to, cost: at.cost + s.cost, path: [...at.path, { p: s.to.at, cross: s.axis === null ? null : { node: at.c.node, axis: s.axis, arm: s.arm } }] });
      }
      if (!found) return null;
      path.push(...found.path);
    }
    path.push({ p: to }, { p: b.at });
    return path;
  }
  function walker(from, to, then, look) {
    const path = walkPath(from, to);
    if (!path) { then?.(null); return null; }
    const p = { id: next++, coat: look || pick(COATS), at: path[0].p.slice(), heading: [1, 0], path, leg: 1, speed: 0.42 + rnd() * 0.18, state: 'walking', then, stride: rnd() * 6, dog: rnd() < 0.1, waited: 0 };
    people.push(p);
    return p;
  }
  const leave = (p) => { const i = people.indexOf(p); if (i >= 0) people.splice(i, 1); };
  const doorNear = (place, far = false) => {
    const list = plan.doors.filter((d) => (needs[d.cluster]?.resting ? false : true));
    const sorted = (list.length ? list : plan.doors).map((d) => [gap(d.at, place.at) + rnd() * 4, d]).sort((a, b) => a[0] - b[0]);
    return far ? pick(sorted.slice(Math.floor(sorted.length / 2)))[1] : sorted[Math.floor(rnd() * Math.min(3, sorted.length))][1];
  };
  /** Somebody with no car: a stroll to a bench, a call on a neighbour, or a bus ride. */
  function errand() {
    const from = pick(plan.doors), roll = rnd();
    if (roll < 0.3) {
      const seat = pick(plan.benches.filter((b) => !b.taken));
      if (!seat) return;
      seat.taken = true;
      walker(from, seat, (p) => { if (!p) { seat.taken = false; return; } p.state = 'sitting'; p.wait = 8 + rnd() * 20; p.at = seat.at.slice(); p.heading = seat.n.map((v) => -v); p.then = () => { seat.taken = false; const home = doorNear(seat); walker(seat, home, leave, p.coat); leave(p); }; });
    } else if (roll < 0.62 && plan.stops.length > 1) {
      const stop = plan.stops[Math.floor(rnd() * plan.stops.length)];
      if (stop.waiting.length > 3) return;
      walker(from, stop, (p) => { if (!p) return; p.state = 'waiting-bus'; p.at = add(stop.at, stop.edge.dir, (stop.waiting.length - 1.5) * 0.17); p.heading = stop.n.map((v) => -v); p.stop = stop; stop.waiting.push(p); });
    } else walker(from, doorNear(from, true), leave);
  }

  // ---------- where vehicles go ----------
  const weight = (bay) => {
    if (bay.tag === 'town') return 1;
    const c = needs[bay.cluster];
    return !c || c.resting ? 0 : 1 + Math.min(6, c.working * 2);
  };
  function somewhere(v) {
    const open = free(['block', 'town']).filter((b) => b.edge !== v.bay?.edge && weight(b) > 0);
    let r = rnd() * open.reduce((n, b) => n + weight(b), 0);
    return open.find((b) => (r -= weight(b)) <= 0) || null;
  }
  const merge = (bay, dir) => laneAt(bay.edge, bay.t - along(bay.edge, dir) * 0.75, dir);
  const clearNear = (v, point, radius) => !vehicles.some((o) => o !== v && o.state !== 'parked' && gap(o.at, point) < radius);
  function setOff(v, bay) {
    const ways = [v.bay.edge.dir, v.bay.edge.dir.map((x) => -x || 0)]
      .map((dir) => drivePath({ bay: v.bay, edge: v.bay.edge, t: v.bay.t, dir }, null, { bay, edge: bay.edge, t: bay.t }))
      .filter(Boolean).sort((a, b) => a.total - b.total);
    if (!ways.length) return false;
    v.goal = bay; bay.taken = v.id; if (v.bay !== bay && v.bay.taken === v.id) v.bay.taken = null; v.path = ways[0]; v.s = 0; v.junction = 0; v.state = 'leaving'; v.reversing = true;
    return true;
  }
  function arrive(v) {
    const bay = v.goal;
    park(v, bay);
    if (v.use === 'private') {
      v.wait = 12 + rnd() * 40;
      walker(bayPlace(bay), doorNear(bayPlace(bay)), leave, v.driver);
    } else if (v.use === 'freight') v.wait = bay === v.home ? 6 + rnd() * 12 : 14;
    else v.wait = bay === v.home ? 4 : 6;
    v.load = v.use === 'freight' && bay !== v.home ? 1 : 0;
  }
  const bayPlace = (bay) => ({ edge: bay.edge, t: bay.t + 0.24, n: bay.n, at: add(bay.at, bay.edge.dir, 0.24) });

  function decide(v) {
    if (v.use === 'private') {
      const bay = somewhere(v);
      if (!bay) { v.wait = 5; return; }
      // a driver comes out of a door, walks to the car and gets in
      v.state = 'boarding'; v.goal = bay; bay.taken = v.id;
      const driver = walker(doorNear(bayPlace(v.bay)), bayPlace(v.bay), (p) => { if (p) { v.driver = p.coat; leave(p); } v.state = 'ready'; });
      if (!driver) v.state = 'ready';
    } else if (v.use === 'freight') {
      const busy = needs.map((c, k) => (c?.working ? k : -1)).filter((k) => k >= 0);
      const target = v.bay !== v.home ? v.home : pick(free(['block']).filter((b) => busy.includes(b.cluster)));
      if (target && clearNear(v, merge(v.bay, v.bay.edge.dir), 1.6)) { if (!setOff(v, target)) v.wait = 4; } else v.wait = 2;
    } else {
      const flag = v.use === 'repair' ? 'error' : 'waiting';
      const called = needs.map((c, k) => (c?.[flag] ? k : -1)).filter((k) => k >= 0);
      const there = v.bay !== v.home && called.includes(v.bay.cluster);
      const target = there ? null : called.length ? free(['block']).find((b) => called.includes(b.cluster)) : v.bay !== v.home ? v.home : null;
      if (target && clearNear(v, merge(v.bay, v.bay.edge.dir), 1.6)) { if (!setOff(v, target)) v.wait = 4; } else v.wait = 1.5;
      v.beacon = v.use === 'repair' && there;
    }
  }

  /** A bus or the dustcart chooses its next call and drives there from where it stands. */
  function nextCall(v) {
    let goal = null;
    if (v.use === 'bus') {
      const i = plan.stops.indexOf(v.stop);
      for (let k = 1; k <= plan.stops.length && !goal; k++) { const s = plan.stops[(i + k) % plan.stops.length]; if (s.edge !== v.edge) goal = s; }
    }
    if (!goal) { const e = pick(plan.edges.filter((x) => x !== v.edge)); goal = { edge: e, t: spacing * (0.3 + rnd() * 0.4) }; }
    const path = drivePath({ edge: v.edge, t: v.t, dir: v.dir, at: v.at }, null, goal);
    if (!path) { v.wait = 3; return; }
    v.path = path; v.s = 0; v.junction = 0; v.state = 'driving'; v.goal = goal;
  }
  function call(v) {
    const goal = v.goal;
    Object.assign(v, { edge: goal.edge, t: goal.t, dir: v.path.dir, state: 'stopped', path: null, v: 0, wait: v.use === 'bus' ? 3.5 : 4 });
    if (v.use !== 'bus') return;
    v.stop = goal.waiting ? goal : v.stop;
    if (!goal.waiting) return;
    for (const rider of v.aboard.splice(0, Math.ceil(v.aboard.length / 2))) walker(goal, doorNear(goal), leave, rider);
    for (const p of goal.waiting.splice(0)) { if (v.aboard.length < 12) v.aboard.push(p.coat); leave(p); }
  }

  // ---------- moving ----------
  function sample(v) {
    const { points, s } = v.path;
    let i = v.i && v.i < s.length && s[v.i - 1] <= v.s ? v.i : 1;
    while (i < s.length - 1 && s[i] < v.s) i++;
    v.i = i;
    const a = points[i - 1], b = points[i], span = s[i] - s[i - 1], u = span > 0 ? Math.max(0, Math.min(1, (v.s - s[i - 1]) / span)) : 1;
    v.at = [a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u];
    v.reversing = Boolean(b.reverse);
    if (span > 1e-4) {
      const k = (b.reverse ? -1 : 1) / span, want = [(b.p[0] - a.p[0]) * k, (b.p[1] - a.p[1]) * k];
      const mixed = [v.heading[0] + (want[0] - v.heading[0]) * 0.35, v.heading[1] + (want[1] - v.heading[1]) * 0.35], n = Math.hypot(...mixed);
      v.heading = n > 0.2 ? [mixed[0] / n, mixed[1] / n] : want;
    }
  }
  function mayEnter(v, j) {
    for (const [id, o] of held.get(j.node) || []) {
      if (id === v.id) continue;
      const same = o.into[0] === j.into[0] && o.into[1] === j.into[1], facing = o.into[0] === -j.into[0] && o.into[1] === -j.into[1];
      if (!same && !(facing && o.turn !== 'left' && j.turn !== 'left')) return false;
    }
    // people on the crossing it goes in or out through
    for (const arm of [j.into.map((x) => -x || 0).join(), j.out.join()]) if (crossing.get(`${j.node.id} ${arm}`)) return false;
    // no stopping in the box: the way out has to be free
    const out = add(add(j.node.at, j.out, BOX + 0.35), rightOf(j.out), LANE);
    return !vehicles.some((o) => o !== v && o.state !== 'parked' && o.v < 0.2 && gap(o.at, out) < (v.length + o.length) / 2 && o.heading[0] * j.out[0] + o.heading[1] * j.out[1] > 0.5);
  }
  function room(v) {
    let free = v.path.total - v.s;
    const ignore = v.stuck > 14;
    if (!v.reversing && !ignore) {
      for (const o of vehicles) {
        if (o === v || o.state === 'parked' || o.state === 'boarding' || o.state === 'ready') continue;
        const rx = o.at[0] - v.at[0], rz = o.at[1] - v.at[1], ahead = rx * v.heading[0] + rz * v.heading[1];
        if (ahead <= 0 || ahead > 3.2) continue;
        const side = Math.abs(rx * v.heading[1] - rz * v.heading[0]), facing = o.heading[0] * v.heading[0] + o.heading[1] * v.heading[1];
        if (side < 0.3 && facing > 0.2) free = Math.min(free, ahead - (v.length + o.length) / 2 - 0.14);
      }
    }
    const j = v.path.junctions[v.junction];
    if (j) {
      const line = j.s - v.length / 2 - 0.05 - v.s, mine = held.get(j.node)?.has(v.id);
      if (!mine && line < 1.6) {
        const colour = light(j.node, j.axis, time), go = colour === 'green' || (colour === 'yellow' && line < 0.2);
        v.atRed = !go;
        if ((go && mayEnter(v, j)) || v.stuck > 20) {
          if (line < 0.35) { if (!held.has(j.node)) held.set(j.node, new Map()); held.get(j.node).set(v.id, j); }
        } else free = Math.min(free, line);
      } else if (!mine) free = Math.min(free, line);
      if (v.s > j.end + v.length / 2) { held.get(j.node)?.delete(v.id); v.junction++; }
    }
    return Math.max(0, free);
  }
  function drive(v, dt) {
    const free = room(v);
    const bend = v.path.junctions[v.junction], turning = bend && bend.turn !== 'on' && v.s > bend.s - 0.6;
    const top = v.reversing ? 0.45 : v.speed * (turning ? 0.55 : 1);
    const want = Math.min(top, Math.sqrt(2 * 2.2 * free));
    v.v = want < v.v ? Math.max(want, v.v - 5 * dt) : Math.min(want, v.v + 1.3 * dt);
    const stepped = Math.min(v.v * dt, free);
    v.s += stepped;
    // waiting at a red light is not being stuck
    if (stepped >= 0.002) { v.stuck = 0; v.atRed = false; } else if (!v.atRed) v.stuck += dt;
    const reversed = v.reversing;
    sample(v);
    if (reversed && !v.reversing) v.v = 0;
    if (v.path.total - v.s < 0.01) {
      const j = v.path.junctions[v.junction];
      if (j) held.get(j.node)?.delete(v.id);
      if (v.state === 'leaving') arrive(v); else call(v);
    } else if (v.state === 'leaving') v.rider = true;
  }

  function walk(p, dt) {
    const target = p.path[p.leg];
    if (target.cross && !p.on) {
      const { node, axis, arm } = target.cross;
      const coming = vehicles.some((o) => o.state !== 'parked' && o.v > 0.3 && gap(o.at, [(p.at[0] + target.p[0]) / 2, (p.at[1] + target.p[1]) / 2]) < 1.5);
      if ((!crossable(node, axis, time) || held.get(node)?.size || (node.arms.size < 3 && coming)) && p.waited < 30) { p.waited += dt; p.pausing = true; return; }
      p.on = `${node.id} ${arm}`; crossing.set(p.on, (crossing.get(p.on) || 0) + 1);
    }
    p.pausing = false;
    const d = sub(target.p, p.at), left = Math.hypot(...d), step = p.speed * dt * (p.on ? 1.35 : 1);
    if (left > 1e-4) p.heading = [d[0] / left, d[1] / left];
    p.stride += step * 22;
    if (left > step) { p.at = add(p.at, p.heading, step); return; }
    p.at = target.p.slice(); p.leg++; p.waited = 0;
    if (p.on) { crossing.set(p.on, crossing.get(p.on) - 1); p.on = null; }
    if (p.leg >= p.path.length) { p.state = 'there'; const then = p.then; p.then = null; if (then) then(p); else leave(p); }
  }

  const crowd = Math.min(70, 14 + slabs.length * 10);
  let errandClock = 0;
  function tick(dt) {
    time += dt;
    errandClock -= dt;
    if (errandClock <= 0 && people.length < crowd) { errand(); errandClock = 0.5 + rnd(); }
    for (const p of [...people]) {
      if (p.state === 'walking') walk(p, dt);
      else if (p.state === 'sitting' && (p.wait -= dt) <= 0) { const then = p.then; p.then = null; then?.(p); }
    }
    for (const v of vehicles) {
      if (v.state === 'leaving' || v.state === 'driving') drive(v, dt);
      else if (v.state === 'ready') { if (clearNear(v, merge(v.bay, v.bay.edge.dir), 1.4)) { if (!setOff(v, v.goal)) { v.goal.taken = null; v.state = 'parked'; v.wait = 5; } } }
      else if ((v.state === 'parked' || v.state === 'stopped') && (v.wait -= dt) <= 0) {
        if (v.state === 'stopped') nextCall(v); else decide(v);
      }
    }
  }

  return {
    plan, vehicles, people,
    get time() { return time; },
    setActivity(list) { needs = list; },
    step(dt) { for (let left = Math.min(dt, 0.5); left > 1e-6; left -= STEP) tick(Math.min(STEP, left)); },
  };
}

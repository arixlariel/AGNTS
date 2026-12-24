// One cluster per project: a floating slab of concrete and paper, its architecture and a desk for every agent on it.
import * as THREE from 'three/webgpu';
import { GARDEN_COLOR, pigmentOf } from '../../../shared/palette.js';
import { FLOOR, FLOOR_SPAN } from '../data/look.js';
import { figureOf, isAlert } from '../data/world.js';
import { decorate, garden, heights } from './detail.js';
import { Bag, beetle, crane, crumple, envelope, crownCube, foldedCube, foldedRoof, lantern, plane, stairs, star, fence } from './kit.js';

export const HALF = 5.4;

const Y0 = -1.35; // the underside of a slab
/** A piece of the slab itself: from x0..x1, z0..z1, from the underside up to `top`. */
const plot = (bag, material, x0, x1, z0, z1, top = 0) => bag.block(material, x1 - x0 - 0.05, top - Y0, z1 - z0 - 0.05, [(x0 + x1) / 2, Y0, (z0 + z1) / 2], { bevel: 0.09, worn: material.name?.startsWith('concrete') ? 0.022 : 0.006 });

const SEATS = [
  // core: the paper floor in front of the folded cube
  [[1.9, 0, 2.2], [3.9, 0, 1], [0, 0, 3.6], [3.5, 0, 3.5], [-2.2, 0, 0.7], [1.9, 0, 0], [1.8, 0, 3.9], [-4.2, 0, 0.2]],
  // office: the floor in front, two under the pavilion
  [[0.1, 0, 3.2], [2.4, 0, 3.4], [1.6, 0.6, -2.7], [3.6, 0.6, -2.7], [-4.1, 0, 3.9], [0.3, 0, 0.8], [2.4, 0, 1.3], [4.4, 0, 3.6]],
  // stacked blocks
  [[-0.9, 0, 1.9], [1.5, 0, 2.3], [4.1, 0, 2.2], [-0.8, 0, 4], [1.7, 0, 4.2], [4.1, 0, 4.1], [-3.9, 0.8, 3.9], [4.2, 1.2, -3.8]],
];

/** An inverted U of concrete, a bench by the foot of the folded cube. */
function bench(bag, m, x, z, along) {
  const [w, d] = along === 'x' ? [2.3, 0.9] : [0.9, 2.3];
  bag.block(m.concrete, w, 0.28, d, [x, 0.72, z], { bevel: 0.04 });
  for (const k of [-1, 1]) bag.block(m.concrete, along === 'x' ? 0.3 : w, 0.74, along === 'x' ? d : 0.3, [x + (along === 'x' ? k * (w / 2 - 0.15) : 0), 0, z + (along === 'x' ? 0 : k * (d / 2 - 0.15))], { bevel: 0.03 });
}
/** Two copper pipes that leave a wall level and turn down into the floor. */
function pipes(bag, m, from, to, floor, gap = [0, 0, 0.42], r = 0.13) {
  for (const k of [0, 1]) {
    const o = gap.map((v) => v * k), [x0, y0, z0] = from.map((v, i) => v + o[i]), [x1, , z1] = to.map((v, i) => v + o[i]);
    bag.tube(m.copper, [[x0, y0, z0], [x1 - (x1 - x0) * 0.16, y0, z1 - (z1 - z0) * 0.16], [x1, y0 - 0.3, z1], [x1, floor, z1]], r);
    bag.add(m.copper, new THREE.CylinderGeometry(r * 1.5, r * 1.5, 0.1, 12), { at: [x1, floor + 0.05, z1] });
  }
}
/** A warm light left on inside something. */
const window_ = (bag, m, w, h, at, turn = 0) => bag.add(m.glow, new THREE.PlaneGeometry(w, h), { at, turn, keepUV: true });

/** Each architecture: its plot of slab, its landmark, its fence, and where its lamps and sparks are. */
const BUILD = [
  function core(bag, m) {
    plot(bag, m.slab, -5.4, 1.4, -5.4, 1.4); plot(bag, m.slab, -1.4, 5.4, 1.4, 5.4); plot(bag, m.slab, 1.4, 5.4, -1.4, 1.4);
    plot(bag, m.concrete, -5.4, -1.4, 1.4, 5.4, 0.55); plot(bag, m.concrete, 1.4, 5.4, -5.4, -1.4, 0.55);
    const s = 1.65, at = [-2, s + 0.02, -2];
    bag.add(m.paper, crownCube(s), { at });
    bag.add(m.glow, new THREE.BoxGeometry(s * 0.9, s * 0.9, s * 0.9), { at: [at[0], at[1] - 0.05, at[2]], keepUV: true });
    bench(bag, m, 0.35, -2.2, 'z'); bench(bag, m, -2.2, 0.35, 'x');
    lantern(bag, m, [-3.5, 0.55, 3.3]); lantern(bag, m, [3.3, 0.55, -3.5]);
    pipes(bag, m, [-0.45, 2.45, -2.7], [2.1, 0, -2.7], 0.55);
    pipes(bag, m, [-2.55, 0.9, 2.2], [-2.55, 0, 3], 0.55, [0.45, 0, 0], 0.11);
    stairs(bag, m.concrete, [3.5, 0, 0.1], [3.5, 0.55, -1.4], 1.8, 3);
    bag.add(m.paper, crane(), { at: [0.2, 0, 1.9], turn: 2.5, size: 2 });
    fence(bag, m, [[-0.9, 0, 4.95], [1.4, 0, 4.95], [3.4, 0, 4.95], [4.95, 0, 4.95], [4.95, 0, 2.6], [4.95, 0, 0.3]]);
    fence(bag, m, [[-4.95, 0.55, 1.9], [-4.95, 0.55, 4.95]]);
    return { bulbs: [[-3.5, 1.9, 3.3], [3.3, 1.9, -3.5]], sparks: [2.1, 1.2, -2.3] };
  },
  function office(bag, m) {
    plot(bag, m.concrete, -5.4, 5.4, -1, 5.4); plot(bag, m.concreteDark, -5.4, -1, -5.4, -1);
    plot(bag, m.concrete, -1, 5.4, -5.4, -1, 0.6);
    bag.block(m.concrete, 3.7, 0.7, 3.6, [-3.45, 0, -0.1], { bevel: 0.06 });
    bag.block(m.concreteDark, 1.8, 2.3, 1.9, [-4.35, 0, -4.2]);
    // an open room of creased paper: two walls and a roof, its front open to the floor
    const room = foldedCube(1.3, 0.13, [0, 2, 3, 5]);
    bag.add(m.paper, room, { at: [-3.6, 2.02, -0.1] });
    for (const z of [-0.5, 0.5]) { bag.block(m.wood, 0.8, 0.09, 0.55, [-3.6, 1.2, z - 0.1], { bevel: 0.02 }); bag.block(m.wood, 0.7, 0.5, 0.45, [-3.6, 0.7, z - 0.1], { bevel: 0.03 }); }
    bag.add(m.bulb, new THREE.SphereGeometry(0.16, 14, 10), { at: [-4.2, 2.5, -0.5] });
    // the pavilion: four posts under a creased roof
    for (const x of [0.5, 4.7]) for (const z of [-4.5, -1.5]) bag.block(m.wood, 0.17, 1.75, 0.17, [x, 0.6, z], { bevel: 0.03 });
    bag.add(m.paper, foldedRoof(2.45, 1.9, 0.75), { at: [2.6, 2.35, -3] });
    for (const z of [-4.5, -1.5]) bag.block(m.wood, 4.35, 0.12, 0.12, [2.6, 2.23, z], { bevel: 0.02 });
    stairs(bag, m.concrete, [-3.4, 0, 3.2], [-3.4, 0.7, 1.7], 2, 4);
    stairs(bag, m.concrete, [4.3, 0, 0], [4.3, 0.6, -1], 1.7, 3);
    for (const [x, y, z] of [[-1.25, 0.7, 1.1], [5.0, 0.6, -1.5]]) {
      bag.add(m.wood, new THREE.CylinderGeometry(0.24, 0.28, 0.18, 14), { at: [x, y + 0.09, z] });
      bag.add(m.bulb, new THREE.SphereGeometry(0.21, 16, 12), { at: [x, y + 0.45, z], size: [1, 1.3, 1] });
    }
    pipes(bag, m, [-2.2, 1.15, -0.2], [-2.2, 0, 2.15], 0, [0.3, 0, 0], 0.11);
    pipes(bag, m, [0.6, 1.2, -2], [0.6, 0, -0.65], 0, [0.3, 0, 0], 0.11);
    bag.block(m.concrete, 1.5, 0.55, 1.4, [4.6, 0, 1.9]);
    bag.add(m.paperShade, crumple(0.5, seeded(5)), { at: [4.6, 0.98, 1.9] });
    fence(bag, m, [[-1.6, 0, 4.95], [1.2, 0, 4.95], [3.3, 0, 4.95], [4.95, 0, 4.95], [4.95, 0, 2.9]]);
    return { bulbs: [[-1.25, 1.2, 1.1], [5, 1.1, -1.5]], sparks: [4.9, 1.3, -1] };
  },
  function stacked(bag, m) {
    plot(bag, m.slab, -2.2, 5.4, -1.2, 5.4); plot(bag, m.slab, -5.4, 1.8, -5.4, -1.2); plot(bag, m.slab, -2.8, -2.2, -1.2, 0.8);
    plot(bag, m.concrete, -5.4, -2.2, 0.8, 5.4, 0.8); plot(bag, m.concreteDark, -5.4, -2.8, -2.2, 0.8, 2.2);
    plot(bag, m.concreteDark, -5.4, -2.8, -5.4, -2.2, 0); plot(bag, m.concrete, 1.8, 5.4, -5.4, -1.2, 1.2);
    bag.block(m.slab, 4.4, 1.6, 3.6, [-0.5, 0, -3.1], { bevel: 0.05 });
    bag.block(m.paperShade, 2.9, 1.35, 2.5, [-0.8, 1.6, -3.4], { bevel: 0.04 });
    // the top cube, with a lit alcove where a crane waits
    bag.block(m.slab, 1.95, 0.3, 2, [-1.25, 2.95, -3.5], { bevel: 0.03 });
    bag.block(m.slab, 0.55, 1.1, 2, [-1.95, 3.25, -3.5], { bevel: 0.03 });
    bag.block(m.slab, 1.4, 1.1, 0.55, [-0.98, 3.25, -4.23], { bevel: 0.03 });
    bag.block(m.slab, 1.95, 0.3, 2, [-1.25, 4.35, -3.5], { bevel: 0.03 });
    window_(bag, m, 1.3, 1.05, [-0.97, 3.79, -3.93]);
    bag.add(m.paper, crane(), { at: [-0.8, 3.22, -3.15], turn: 1.2, size: 0.9 });
    // the portico, with its columns and a light behind them
    bag.block(m.slab, 0.45, 1.05, 1.5, [-2.3, 0, -0.6], { bevel: 0.03 });
    bag.block(m.slab, 0.45, 1.05, 1.5, [-0.1, 0, -0.6], { bevel: 0.03 });
    bag.block(m.slab, 2.65, 0.36, 1.5, [-1.2, 1.05, -0.6], { bevel: 0.03 });
    window_(bag, m, 1.75, 1.05, [-1.2, 0.53, -1.28]);
    for (let i = 0; i < 4; i++) bag.rod(m.wood, [-1.84 + i * 0.43, 0, -0.35], [-1.84 + i * 0.43, 1.05, -0.35], 0.095, 12);
    // an annex under a little creased roof
    bag.block(m.paperShade, 1.6, 1.05, 1.9, [1, 0, -0.3], { bevel: 0.03 });
    bag.add(m.paper, foldedRoof(1, 1.12, 0.42), { at: [1, 1.05, -0.3] });
    stairs(bag, m.concrete, [3.7, 0, 0.9], [3.7, 1.2, -1.2], 2.1, 6);
    beetle(bag, m.paperShade, [-1.2, 4.65, -3.5], 0.6, 1.35);
    beetle(bag, m.paperShade, [-3.8, 0.8, 1.9], -0.4, 1.35);
    pipes(bag, m, [0.65, 2.5, -3.1], [2.4, 0, -3.1], 1.2, [0, 0, 0.45], 0.12);
    bag.tube(m.copper, [[0.2, 0.55, 0.75], [1.7, 0.55, 0.85], [2.15, 0.55, 0.45], [2.15, 0, 0.35]], 0.1);
    fence(bag, m, [[-4.95, 0.8, 1.4], [-4.95, 0.8, 3.2], [-4.95, 0.8, 4.95], [-2.6, 0.8, 4.95]]);
    fence(bag, m, [[-1.4, 0, 4.95], [1, 0, 4.95], [3, 0, 4.95], [4.95, 0, 4.95]]);
    return { bulbs: [[-1.2, 0.8, -0.9], [-0.97, 3.8, -3.6]], sparks: [4.4, 1.3, -2] };
  },
];

/** A fixed sequence of numbers, so every fold comes out the same wherever it is built. */
function seeded(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }

/** Stands in for the materials where only their names are wanted. */
export const names = () => { const made = {}; return new Proxy({}, { get: (_, name) => (made[name] ??= { name }) }); };

/** The still part of a cluster: what is folded once, lit in Blender and shared by every project of its kind. */
export function architecture(m, variant) {
  const bag = new Bag(), made = BUILD[variant](bag, m);
  return { ...made, group: bag.build() };
}

const folded = new Map(), fields = new Map();
/** The same still part, built once per kind and dressed for a project: with its lightmaps, lamps on or off. */
function dressed(m, variant, lit) {
  if (!folded.has(variant)) folded.set(variant, architecture(names(), variant));
  const made = folded.get(variant), set = m.arch(variant, lit), group = new THREE.Group();
  for (const { geometry, material } of made.group.children) {
    const corners = set.uv[material.name];
    if (corners && !geometry.attributes.uv1 && corners.length === geometry.attributes.position.count * 2) geometry.setAttribute('uv1', new THREE.BufferAttribute(corners, 2, true));
    const mesh = new THREE.Mesh(geometry, set[material.name]);
    geometry.userData.shared = true;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const shade = m.shade(variant);
  if (shade) {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_SPAN, FLOOR_SPAN).rotateX(-Math.PI / 2), shade);
    sheet.position.y = FLOOR + 0.02;
    group.add(sheet);
  }
  return { ...made, group };
}

const GROWN = 1.16;
/** A desk, its stool, the sheet on the floor dyed with the agent's colour and the figure that stands for it. */
function station(into, m, s, at, rnd) {
  // folded at the origin, then grown a little and set in its place
  const bag = new Bag(), [x, y, z] = [0, 0, 0];
  const place = (v) => v.map((n, i) => n * GROWN + at[i]);
  const done_ = (live) => {
    for (const [material, list] of bag.parts) for (const g of list) { g.scale(GROWN, GROWN, GROWN).translate(...at); if (!into.parts.has(material)) into.parts.set(material, []); into.parts.get(material).push(g); }
    return live && { ...live, at: place(live.at) };
  };
  const pigment = pigmentOf(s), color = GARDEN_COLOR[pigment], done = pigment === 'salvia';
  const dyed = m.dye(color, done ? 0.55 : 0.92), turn = -0.12 + rnd() * 0.24;
  bag.block(m.dye(color, done ? 0.4 : 0.75), 1.7, 0.05, 1.5, [x, y, z], { turn: turn + 0.08, bevel: 0.01 });
  bag.block(m.wood, 1.25, 0.1, 0.85, [x, y + 0.62, z], { turn, bevel: 0.03 });
  for (const dx of [-0.5, 0.5]) for (const dz of [-0.32, 0.32]) { const c = Math.cos(turn), q = Math.sin(turn); bag.block(m.wood, 0.08, 0.62, 0.08, [x + dx * c + dz * q, y, z - dx * q + dz * c], { turn, bevel: 0.01 }); }
  bag.block(m.wood, 0.42, 0.34, 0.42, [x - 0.15, y, z + 0.82], { turn, bevel: 0.05 });
  bag.block(m.wood, 0.42, 0.5, 0.07, [x - 0.15, y + 0.34, z + 1], { turn, bevel: 0.02 });
  bag.block(m.paper, 0.34, 0.025, 0.44, [x - 0.3, y + 0.72, z + 0.1], { turn: turn - 0.3, bevel: 0.005 });
  const top = [x + 0.12, y + 0.72, z - 0.06];
  if (s.state === 'working') { bag.rod(m.brass, [x - 0.5, y + 0.72, z - 0.28], [x - 0.42, y + 1.18, z - 0.2], 0.028); bag.add(m.bulb, new THREE.SphereGeometry(0.11, 10, 8), { at: [x - 0.4, y + 1.22, z - 0.18] }); }
  const figure = figureOf(s);
  if (figure === 'crane') return done_({ live: 'crane', at: top, material: dyed });
  if (figure === 'envelope') {
    bag.add(dyed, envelope(), { at: [top[0], top[1] + 0.05, top[2]], turn: turn + 0.2 });
    bag.add(m.wax, new THREE.CylinderGeometry(0.15, 0.16, 0.07, 14), { at: [top[0], top[1] + 0.12, top[2]] });
    return done_({ live: 'flag', at: [top[0], top[1] + 0.85, top[2]], material: dyed });
  }
  if (figure === 'crumple') bag.add(dyed, crumple(0.36, rnd), { at: [top[0], top[1] + 0.3, top[2]] });
  else if (figure === 'star') bag.add(dyed, star(0.24, 2.4), { at: [top[0], top[1] + 0.5, top[2]], turn: 0.5 });
  else if (figure === 'beetle') beetle(bag, dyed, top, 0.7, 0.85);
  else if (figure === 'plane') return done_({ live: 'dart', at: [top[0], top[1] + 0.5, top[2]], material: dyed });
  else bag.add(dyed, foldedCube(0.24, 0.24), { at: [top[0], top[1] + 0.25, top[2]], turn: 0.6 });
  return done_(null);
}

/**
 * Everything one project shows, around its own origin. `lively` are the pieces that move, `picks` invisible boxes to click and
 * `spots` where its labels are pinned.
 */
export function buildCluster(m, { seats, minis }, { variant, resting, working, detail = true }) {
  const group = new THREE.Group(), bag = new Bag(), lively = [], picks = [], spots = new Map();
  const rnd = seeded(11 + variant * 97);
  const pick = (w, h, d, at, data) => { const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m.hidden); box.position.set(at[0], at[1] + h / 2, at[2]); box.userData = data; group.add(box); picks.push(box); };
  /* only sparks move: what sits on a desk rests, as in a photograph */
  const set = (kind, geometry, material, at, phase) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(...at); mesh.castShadow = true; group.add(mesh); return mesh; };
  const move = (kind, geometry, material, at, phase) => { const mesh = set(kind, geometry, material, at, phase); mesh.userData.live = true; lively.push({ kind, mesh, at, phase }); return mesh; };

  if (resting) {
    // folded away: a closed parcel tied with its thread
    bag.block(m.concrete, 7, 1.1, 7, [0, -1.1, 0], { bevel: 0.1 });
    bag.add(m.paperShade, foldedCube(1.35, 0.08), { at: [0, 1.36, 0], turn: 0.4 });
    bag.add(m.thread, new THREE.TorusGeometry(1.92, 0.045, 6, 4), { at: [0, 1.36, 0], tilt: [Math.PI / 2, 0], turn: 0.4 + Math.PI / 4 });
    group.add(bag.build());
    if (detail) group.add(garden(m, 41 + variant));
    pick(7, 3, 7, [0, -0.5, 0], { resting: true });
    spots.set('name', [2.6, -0.4, 2.6]);
    return { group, lively, picks, spots, half: 3.5 };
  }

  const { group: built, bulbs, sparks } = dressed(m, variant, working > 0);
  group.add(built);
  const places = SEATS[variant];
  if (detail) {
    if (!fields.has(variant)) { const still = folded.get(variant).group; fields.set(variant, [heights(still), heights(still, (name) => name === 'slab' || name.startsWith('concrete'))]); }
    group.add(decorate(m, ...fields.get(variant), places, 211 + variant * 61));
  }
  seats.forEach((s, i) => {
    const at = places[i], live = station(bag, m, s, at, rnd);
    if (live?.live === 'crane') { const bird = set('crane', crane(), live.material, live.at); bird.scale.setScalar(0.79); bird.rotation.y = -0.6 + rnd() * 0.5; }
    if (live?.live === 'dart') { const dart = set('dart', plane(), live.material, live.at); dart.scale.setScalar(0.72); dart.rotation.set(0, i * 2.3, 0.18); }
    if (live?.live === 'flag') set('flag', new THREE.OctahedronGeometry(0.26).scale(1, 1.5, 1), m.wax, live.at);
    pick(1.7, 1.7, 1.7, [at[0], at[1], at[2] + 0.15], { id: s.id });
    spots.set(s.id, [at[0], at[1] + 1.5, at[2]]);
  });
  const beside = new Map();
  for (const { agent, seat } of minis) {
    const n = beside.get(seat) || 0; beside.set(seat, n + 1);
    const p = places[seat], at = [p[0] + 0.95 - (n % 2) * 1.9, p[1], p[2] - 0.55 + Math.floor(n / 2) * 0.6];
    bag.add(m.dye(GARDEN_COLOR[pigmentOf(agent)], 0.8), crane(), { at, turn: rnd() * 6.3, size: 0.42 });
    pick(0.8, 0.9, 0.8, at, { id: agent.id });
    spots.set(agent.id, [at[0], at[1] + 0.6, at[2]]);
  }
  if (seats.some((s) => pigmentOf(s) === 'siena')) for (let i = 0; i < 26; i++) move('spark', new THREE.OctahedronGeometry(0.045 + rnd() * 0.05), m.spark, sparks, rnd() * 10).userData.dir = [rnd() - 0.5, rnd(), rnd() - 0.5];
  group.add(bag.build());
  // the whole slab is the project itself
  pick(HALF * 2, 1.4, HALF * 2, [0, -1.35, 0], {});
  spots.set('name', [HALF - 0.3, -0.7, HALF * 0.15]);
  spots.set('corner', [HALF, 0.3, -HALF]);
  return { group, lively, picks, spots, bulbs, half: HALF, alerts: seats.filter(isAlert) };
}

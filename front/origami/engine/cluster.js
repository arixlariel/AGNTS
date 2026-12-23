// One cluster per project: a floating slab of concrete and paper, its architecture and a desk for every agent on it.
import * as THREE from 'three/webgpu';
import { GARDEN_COLOR, pigmentOf } from '../../../shared/palette.js';
import { figureOf, isAlert } from '../data/world.js';
import { Bag, beetle, crane, crumple, envelope, fence, foldedCube, lantern, plane, stairs, star } from './kit.js';

export const HALF = 5.4;
const TOP = 0; // the walking surface of the slab

/** The slab, split in tiles of two materials as on the concept, floating a little over the sheet. */
function slab(bag, m, variant) {
  const tiles = [
    [[-5.4, -2.2, 'concrete'], [-2.2, 2.8, 'slab'], [2.8, 5.4, 'concrete']],
    [[-5.4, 0.4, 'concrete'], [0.4, 5.4, 'concreteDark']],
    [[-5.4, 1.8, 'slab'], [1.8, 5.4, 'concrete']],
  ][variant];
  for (const [from, to, material] of tiles) bag.block(m[material], to - from - 0.06, 1.35, HALF * 2, [(from + to) / 2, TOP - 1.35, 0], { bevel: 0.1 });
}

const SEATS = [
  // core: along the front floor and the wings
  [[-1.6, 0, 2.6], [1.8, 0, 3.4], [-3.4, 0, 3.8], [3.7, 0, 1.5], [-3.8, 0, 1.2], [1.2, 0, 0.9], [3.8, 0, 4.1], [-0.4, 0, 4.4]],
  // office: two under the pavilion, the rest on the floor in front
  [[-0.2, 0, 3], [1.6, 0.9, -2.6], [3.7, 0.9, -2], [3.2, 0, 3.4], [-2.6, 0, 3.8], [1.6, 0, 1], [1.2, 0, 4.4], [4.1, 0, 1]],
  // stacked blocks
  [[-3.4, 0, 3], [-1, 0, 3.9], [1.3, 0, 3.6], [-3.9, 0, 0.4], [-4, 0, -2.6], [-1.3, 0, 1.6], [3.4, 1.4, 3], [1.4, 0, 1.7]],
];

/** Each architecture builds its landmark and says where its lantern bulbs and sparks are. */
const BUILD = [
  function core(bag, m, lit, size) {
    for (const s of [-1, 1]) {
      bag.block(m.concrete, 2.5, 1.25, 4.6, [s * 4.1, 0, -2.6]);
      lantern(bag, m, [s * 4.1, 1.25, -1.5], lit, 1);
    }
    bag.block(m.concreteDark, 4.6, 0.9, 4, [0, 0, -2.6]);
    bag.block(m.concreteDark, 1.3, 1.5, 1.2, [-2.2, 0, -0.9]);
    bag.block(m.concrete, 1.3, 1.1, 1.2, [2.2, 0, -0.9]);
    const s = 1.55 * size;
    bag.add(m.paper, foldedCube(s), { at: [0, 0.9 + s, -2.6] });
    bag.add(m.paper, star(0.5 * size, 2.3), { at: [0, 0.9 + s * 2 + 0.55, -2.6], turn: 0.6 });
    for (const dz of [0, 0.5]) bag.tube(m.copper, [[s, 2.9, -2.4 + dz], [3, 2.9, -2.4 + dz], [3, 2.9, -0.4 + dz], [3, 0.1, -0.4 + dz]], 0.13);
    stairs(bag, m.concrete, [3.7, 0, 1], [3.7, 1.25, -0.3], 1.6, 5);
    return { bulbs: [[-4.1, 2.4, -1.5], [4.1, 2.4, -1.5]], sparks: [3, 2.9, -0.4] };
  },
  function office(bag, m, lit, size) {
    bag.block(m.concrete, 5.2, 0.9, 4.8, [2.6, 0, -2.6]);
    bag.block(m.concreteDark, 2.6, 2.8, 2.2, [-0.9, 0, -4.1]);
    const s = 1.45 * size;
    bag.add(m.paper, foldedCube(s, 0.2), { at: [-3.3, s + 0.06, -0.6], turn: 0.12 });
    bag.block(m.concreteDark, 2.4, 0.5, 2.4, [-3.3, 0, -3.3]);
    bag.add(m.paper, foldedCube(0.8, 0.22), { at: [-3.3, 1.3, -3.3], turn: 0.5 });
    // the pavilion: four posts under a folded roof
    for (const x of [0.5, 4.8]) for (const z of [-4.3, -0.8]) bag.block(m.wood, 0.17, 2.55, 0.17, [x, 0.9, z], { bevel: 0.03 });
    const roof = new THREE.ConeGeometry(3.5, 1.15, 4, 1).rotateY(Math.PI / 4);
    bag.add(m.paper, roof, { at: [2.65, 4, -2.55], size: [1, 1, 0.85] });
    bag.add(m.paper, star(0.22, 2), { at: [2.65, 4.75, -2.55] });
    stairs(bag, m.concrete, [-1.4, 0, 1.9], [0.4, 0.9, -0.2], 1.7, 5);
    for (const [x, z] of [[0.9, -0.7], [4.7, 0.2]]) { bag.rod(m.wood, [x, 0.9, z], [x, 1.5, z], 0.05); bag.add(lit ? m.bulb : m.lanternOff, new THREE.SphereGeometry(0.2, 12, 8), { at: [x, 1.66, z] }); }
    bag.tube(m.copper, [[-0.9, 2.2, -2.9], [-0.9, 2.2, -1.9], [-0.9, 0.1, -1.9]], 0.12);
    return { bulbs: [[0.9, 1.7, -0.7], [4.7, 1.7, 0.2]], sparks: [4.9, 1.2, -0.3] };
  },
  function stacked(bag, m, lit, size) {
    bag.block(m.concrete, 3.6, 1.4, 6.2, [3.6, 0, 2.2]);
    stairs(bag, m.concreteDark, [3.9, 1.4, 1.2], [3.9, 3, -1.6], 2.2, 7);
    bag.block(m.concreteDark, 2, 3.4, 2.4, [-4.2, 0, -4.2].map((v, i) => (i === 0 ? -2.6 : v)));
    bag.block(m.paper, 4.4 * size, 2.2, 4, [0.6, 0, -2.8]);
    bag.block(m.paperShade, 2.6, 1.3, 2.6, [1.7, 2.2, -3]);
    bag.block(m.paper, 3, 1.5, 2.2, [-0.6, 2.2, -3.4]);
    bag.block(m.paper, 2.2, 1.1, 2, [-0.9, 3.7, -3.4]);
    bag.block(m.paper, 1.4, 1.4, 2.4, [-1.5, 0, 0.1]);
    bag.block(m.paperShade, 2.4, 0.5, 1.6, [1, 0, -0.1]);
    for (let i = 0; i < 4; i++) bag.block(m.wood, 0.17, 1.6, 0.17, [0 + i * 0.45, 0.5, -0.72], { bevel: 0.03 });
    beetle(bag, m.paperShade, [-1, 4.8, -3.3], 0.6, 1.3);
    beetle(bag, m.paperShade, [-2.8, 0, 1.6], -0.4, 1.1);
    for (const dx of [0, 0.4]) bag.tube(m.copper, [[2.8, 3.1, -3 + dx], [3.4 + dx, 3.1, -3 + dx], [3.4 + dx, 1.4, -1.5]], 0.11);
    bag.tube(m.copper, [[-1.5, 0.9, 1.3], [0.4, 0.9, 1.3], [0.4, 0.1, 1.3]], 0.11);
    if (lit) bag.add(m.bulb, new THREE.BoxGeometry(0.5, 0.7, 0.06), { at: [0.9, 1.1, -0.79] });
    return { bulbs: [[0.9, 1.3, -0.3]], sparks: [4.6, 1.9, 0.6] };
  },
];

/** A desk, its stool, the sheet on the floor dyed with the agent's colour and the figure that stands for it. */
function station(bag, m, s, at, rnd) {
  const [x, y, z] = at, pigment = pigmentOf(s), color = GARDEN_COLOR[pigment], done = pigment === 'salvia';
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
  if (figure === 'crane') return { live: 'crane', at: top, material: dyed };
  if (figure === 'envelope') {
    bag.add(dyed, envelope(), { at: [top[0], top[1] + 0.05, top[2]], turn: turn + 0.2 });
    bag.add(m.wax, new THREE.CylinderGeometry(0.15, 0.16, 0.07, 14), { at: [top[0], top[1] + 0.12, top[2]] });
    return { live: 'flag', at: [top[0], top[1] + 0.85, top[2]], material: dyed };
  }
  if (figure === 'crumple') bag.add(dyed, crumple(0.36, rnd), { at: [top[0], top[1] + 0.3, top[2]] });
  else if (figure === 'star') bag.add(dyed, star(0.24, 2.4), { at: [top[0], top[1] + 0.5, top[2]], turn: 0.5 });
  else if (figure === 'beetle') beetle(bag, dyed, top, 0.7, 0.85);
  else if (figure === 'plane') return { live: 'dart', at: [top[0], top[1] + 0.5, top[2]], material: dyed };
  else bag.add(dyed, foldedCube(0.24, 0.24), { at: [top[0], top[1] + 0.25, top[2]], turn: 0.6 });
  return null;
}

/**
 * Everything one project shows, around its own origin. `lively` are the pieces that move, `picks` invisible boxes to click and
 * `spots` where its labels are pinned.
 */
export function buildCluster(m, { seats, minis }, { variant, resting, working, agents }) {
  const group = new THREE.Group(), bag = new Bag(), lively = [], picks = [], spots = new Map();
  let seed = 11 + variant * 97;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const pick = (w, h, d, at, data) => { const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m.hidden); box.position.set(at[0], at[1] + h / 2, at[2]); box.userData = data; group.add(box); picks.push(box); };
  const move = (kind, geometry, material, at, phase) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(...at); mesh.castShadow = true; group.add(mesh); lively.push({ kind, mesh, at, phase }); return mesh; };

  if (resting) {
    // folded away: a closed parcel tied with its thread
    bag.block(m.concrete, 7, 1.1, 7, [0, -1.1, 0], { bevel: 0.1 });
    bag.add(m.paperShade, foldedCube(1.35, 0.08), { at: [0, 1.36, 0], turn: 0.4 });
    bag.add(m.thread, new THREE.TorusGeometry(1.92, 0.045, 6, 4), { at: [0, 1.36, 0], tilt: [Math.PI / 2, 0], turn: 0.4 + Math.PI / 4 });
    group.add(bag.build());
    pick(7, 3, 7, [0, -0.5, 0], { resting: true });
    spots.set('name', [2.6, -0.4, 2.6]);
    return { group, lively, picks, spots, half: 3.5 };
  }

  slab(bag, m, variant);
  const size = Math.min(1.25, 0.92 + agents * 0.025);
  const { bulbs, sparks } = BUILD[variant](bag, m, working > 0, size);
  const corner = HALF - 0.45;
  fence(bag, m, [[-corner, 0, 2.6], [-corner, 0, corner], [-1.8, 0, corner], [1.8, 0, corner]].concat(variant === 2 ? [] : [[corner, 0, corner], [corner, 0, 2.6]]));
  if (variant === 0) bag.add(m.paper, crane(), { at: [0.1, 0, 2.2], turn: 2.3, size: 2 });

  const places = SEATS[variant];
  seats.forEach((s, i) => {
    const at = places[i], live = station(bag, m, s, at, rnd);
    if (live?.live === 'crane') move('crane', crane(), live.material, live.at, i * 1.7).scale.setScalar(0.68);
    if (live?.live === 'dart') move('dart', plane(), live.material, live.at, i * 2.3).scale.setScalar(0.62);
    if (live?.live === 'flag') move('flag', new THREE.OctahedronGeometry(0.26).scale(1, 1.5, 1), m.wax, live.at, i);
    pick(1.8, 1.9, 1.8, [at[0], at[1], at[2] + 0.15], { id: s.id });
    spots.set(s.id, [at[0], at[1] + 1.3, at[2]]);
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

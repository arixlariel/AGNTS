// The small life of the model, as in a town seen from far above: people, trees, windows, lamps, roof clutter on each
// cluster, and a paper town with its streets on the table below. None of it is baked: it only has to be folded once.
import * as THREE from 'three/webgpu';
import { FLOOR } from '../data/look.js';
import { Bag } from './kit.js';

const CELL = 0.12, REACH = 5.4, N = Math.round((REACH * 2) / CELL);
const box = new THREE.BoxGeometry(1, 1, 1);
const cone = (sides) => new THREE.ConeGeometry(1, 1, sides);
const drum = (sides) => new THREE.CylinderGeometry(1, 1, 1, sides);
const SHAPES = { cone4: cone(4), cone6: cone(6), cone9: cone(9), drum6: drum(6), drum10: drum(10), ball: new THREE.IcosahedronGeometry(1, 0), round: new THREE.IcosahedronGeometry(1, 1) };

const GREENS = ['#7f9a62', '#97ad6f', '#66825a', '#b3bd7a'];
const COATS = ['#c8553d', '#3d6c8f', '#d8a23a', '#4f7a5c', '#8a5a7c', '#e8e2d4', '#44423e'];
const ROOFS = ['#b9573f', '#c9764a', '#5c7183', '#8d8a7c', '#cfa24c'];
const WALLS = ['#f1ece0', '#e9dfc9', '#dcd8cf', '#efe3d3'];

/** A fixed sequence of numbers, so the same town comes out every time. */
export function seeded(seed) { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];

/** The little things, each standing on `at`. `k` scales a thing as a whole. */
function kit(bag, m) {
  const paint = (hex, rough) => m.toy(hex, rough);
  const put = (material, shape, at, size, turn = 0, tilt) => bag.add(material, shape, { at, size, turn, tilt });
  const block = (material, w, h, d, at, turn = 0) => put(material, box, [at[0], at[1] + h / 2, at[2]], [w, h, d], turn);
  const things = {
    paint, put, block,
    person(at, rnd, k = 1) {
      const [x, y, z] = at, turn = rnd() * 6.3, c = Math.cos(turn), s = Math.sin(turn), coat = paint(pick(rnd, COATS));
      for (const side of [-1, 1]) block(paint('#4a4640'), 0.05 * k, 0.15 * k, 0.06 * k, [x + side * 0.04 * k * c, y, z - side * 0.04 * k * s], turn);
      put(coat, SHAPES.cone6, [x, y + 0.29 * k, z], [0.11 * k, 0.3 * k, 0.085 * k], turn);
      put(paint('#e3bd97'), SHAPES.ball, [x, y + 0.46 * k, z], [0.062 * k, 0.066 * k, 0.062 * k], turn);
    },
    pine(at, rnd, k = 1) {
      const [x, y, z] = at, green = paint(pick(rnd, GREENS)), turn = rnd() * 6.3;
      put(paint('#8a6a47'), SHAPES.drum6, [x, y + 0.09 * k, z], [0.035 * k, 0.18 * k, 0.035 * k]);
      for (let i = 0; i < 3; i++) put(green, SHAPES.cone6, [x, y + (0.28 + i * 0.16) * k, z], [(0.25 - i * 0.06) * k, 0.3 * k, (0.25 - i * 0.06) * k], turn + i * 0.5);
    },
    tree(at, rnd, k = 1) {
      const [x, y, z] = at, green = paint(pick(rnd, GREENS));
      put(paint('#8a6a47'), SHAPES.drum6, [x, y + 0.17 * k, z], [0.035 * k, 0.34 * k, 0.035 * k]);
      for (let i = 0; i < 4; i++) put(green, SHAPES.ball, [x + (rnd() - 0.5) * 0.24 * k, y + (0.42 + rnd() * 0.16) * k, z + (rnd() - 0.5) * 0.24 * k], [0.15 * k, 0.14 * k, 0.15 * k], rnd() * 6.3, [rnd(), rnd()]);
    },
    pot(at, rnd) {
      const [x, y, z] = at;
      put(paint('#b9674a'), SHAPES.drum6, [x, y + 0.07, z], [0.09, 0.14, 0.09]);
      for (let i = 0; i < 3; i++) put(paint(pick(rnd, GREENS)), SHAPES.ball, [x + (rnd() - 0.5) * 0.1, y + 0.2 + rnd() * 0.05, z + (rnd() - 0.5) * 0.1], [0.085, 0.1, 0.085], rnd() * 6, [rnd(), rnd()]);
    },
    lampPost(at, lit) {
      const [x, y, z] = at, iron = paint('#3f3d38', 0.5);
      put(iron, SHAPES.drum6, [x, y + 0.35, z], [0.022, 0.7, 0.022]);
      block(iron, 0.13, 0.025, 0.13, [x, y + 0.79, z]);
      put(lit ? m.bulb : paint('#ece4cf'), SHAPES.ball, [x, y + 0.74, z], [0.062, 0.062, 0.062]);
    },
    crates(at, rnd) {
      const [x, y, z] = at, turn = rnd() * 1.5, card = paint(pick(rnd, ['#c7a377', '#b99467', '#d6b98d']));
      block(card, 0.24, 0.19, 0.22, [x, y, z], turn);
      block(card, 0.18, 0.15, 0.17, [x + 0.19, y, z + 0.05], turn + 0.4);
      if (rnd() > 0.4) block(card, 0.16, 0.13, 0.16, [x + 0.02, y + 0.19, z], turn - 0.3);
    },
    books(at, rnd) {
      let h = at[1];
      for (let i = 0; i < 3 + rnd() * 4; i++) { block(paint(pick(rnd, COATS)), 0.22 - rnd() * 0.04, 0.035, 0.16 - rnd() * 0.02, [at[0], h, at[2]], rnd() * 0.5); h += 0.036; }
    },
    seat(at, rnd) {
      const [x, y, z] = at, turn = Math.floor(rnd() * 4) * 1.5708, c = Math.cos(turn), s = Math.sin(turn), wood = paint('#a98357', 0.6);
      block(wood, 0.5, 0.04, 0.17, [x, y + 0.14, z], turn);
      block(wood, 0.5, 0.16, 0.03, [x - 0.09 * s, y + 0.18, z - 0.09 * c], turn);
      for (const side of [-1, 1]) block(paint('#3f3d38'), 0.035, 0.14, 0.15, [x + side * 0.2 * c, y, z - side * 0.2 * s], turn);
    },
    umbrella(at, rnd) {
      const [x, y, z] = at;
      put(paint('#8a8377'), SHAPES.drum6, [x, y + 0.27, z], [0.015, 0.54, 0.015]);
      put(paint(pick(rnd, ['#d9624a', '#e5b23f', '#4c86a8', '#f1ece0'])), SHAPES.cone9, [x, y + 0.56, z], [0.34, 0.14, 0.34], rnd());
      put(paint('#f1ece0'), SHAPES.drum10, [x, y + 0.25, z], [0.15, 0.022, 0.15]);
      for (let i = 0; i < 2; i++) { const a = rnd() * 6.3; block(paint('#a98357'), 0.09, 0.13, 0.09, [x + Math.cos(a) * 0.26, y, z + Math.sin(a) * 0.26], a); }
    },
    vent(at, rnd) {
      const [x, y, z] = at, metal = paint('#b9b9b4', 0.45), turn = Math.floor(rnd() * 2) * 1.5708;
      block(metal, 0.3, 0.17, 0.22, [x, y, z], turn);
      put(paint('#55544f', 0.5), SHAPES.drum10, [x, y + 0.18, z], [0.075, 0.025, 0.075]);
    },
    tank(at, rnd) {
      const [x, y, z] = at;
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) block(paint('#6d665a'), 0.025, 0.2, 0.025, [x + dx * 0.11, y, z + dz * 0.11]);
      put(paint(pick(rnd, ['#a9744c', '#c9c4b8'])), SHAPES.drum10, [x, y + 0.36, z], [0.17, 0.32, 0.17]);
      put(paint('#77736a'), SHAPES.cone9, [x, y + 0.57, z], [0.19, 0.11, 0.19]);
    },
    antenna(at, rnd) {
      const [x, y, z] = at, iron = paint('#55544f', 0.5), h = 0.45 + rnd() * 0.45;
      put(iron, SHAPES.drum6, [x, y + h / 2, z], [0.012, h, 0.012]);
      for (let i = 0; i < 3; i++) block(iron, 0.22 - i * 0.05, 0.012, 0.012, [x, y + h - 0.04 - i * 0.08, z], 0.8);
      put(paint('#c8553d'), SHAPES.ball, [x, y + h, z], [0.028, 0.028, 0.028]);
    },
    panels(at) {
      const [x, y, z] = at;
      for (let i = 0; i < 2; i++) {
        put(paint('#33475f', 0.22), box, [x + (i - 0.5) * 0.27, y + 0.1, z], [0.24, 0.018, 0.34], 0, [0.5, 0]);
        block(paint('#8a8a84'), 0.025, 0.09, 0.025, [x + (i - 0.5) * 0.27, y, z - 0.06]);
      }
    },
    tuft(at, rnd) {
      for (let i = 0; i < 4; i++) put(paint(pick(rnd, GREENS)), SHAPES.cone4, [at[0] + (rnd() - 0.5) * 0.14, at[1] + 0.045, at[2] + (rnd() - 0.5) * 0.14], [0.022, 0.09 + rnd() * 0.05, 0.022], rnd() * 6);
      if (rnd() > 0.6) put(paint(pick(rnd, ['#e8d25a', '#e98a9a', '#f4f1ea'])), SHAPES.ball, [at[0], at[1] + 0.1, at[2]], [0.028, 0.022, 0.028]);
    },
  };
  return things;
}

/** The highest surface of the still pieces over each small square of a slab. */
export function heights(group, only = () => true) {
  const h = new Float32Array(N * N).fill(-9);
  for (const mesh of group.children) {
    if (!mesh.isMesh || !only(mesh.material.name || '')) continue;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry, p = g.attributes.position.array;
    for (let t = 0; t < p.length; t += 9) {
      const ax = p[t], ay = p[t + 1], az = p[t + 2], bx = p[t + 3] - ax, by = p[t + 4] - ay, bz = p[t + 5] - az, cx = p[t + 6] - ax, cy = p[t + 7] - ay, cz = p[t + 8] - az;
      const det = bx * cz - cx * bz;
      if (Math.abs(det) < 1e-9) continue;
      const lo = (v) => Math.max(0, Math.floor((v + REACH) / CELL)), hi = (v) => Math.min(N - 1, Math.floor((v + REACH) / CELL));
      for (let j = lo(az + Math.min(0, bz, cz)); j <= hi(az + Math.max(0, bz, cz)); j++) {
        for (let i = lo(ax + Math.min(0, bx, cx)); i <= hi(ax + Math.max(0, bx, cx)); i++) {
          const x = (i + 0.5) * CELL - REACH - ax, z = (j + 0.5) * CELL - REACH - az;
          const u = (x * cz - cx * z) / det, v = (bx * z - x * bz) / det;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const y = ay + u * by + v * cy;
          if (y > h[j * N + i]) h[j * N + i] = y;
        }
      }
    }
  }
  return h;
}

/** Fills the free room of one cluster. `seats` are the places desks may take: nothing is put there. */
/** `built` is the same field over the masonry alone: only those walls have windows. */
export function decorate(m, field, built, seats, seed) {
  const bag = new Bag(), things = kit(bag, m), rnd = seeded(seed), taken = [];
  const height = (x, z) => { const i = Math.floor((x + REACH) / CELL), j = Math.floor((z + REACH) / CELL); return i < 0 || j < 0 || i >= N || j >= N ? -9 : field[j * N + i]; };
  /** The floor under a circle, if it is level and nothing is there yet. */
  const room = (x, z, r) => {
    const y = height(x, z);
    if (y < -0.1) return null;
    for (let a = 0; a < 8; a++) if (Math.abs(height(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r) - y) > 0.03) return null;
    if (seats.some(([sx, sy, sz]) => Math.abs(sy - y) < 0.4 && Math.abs(x - sx) < 1.25 + r && z - sz > -1.2 - r && z - sz < 2.3 + r)) return null;
    if (taken.some(([tx, tz, tr]) => Math.hypot(x - tx, z - tz) < r + tr)) return null;
    return y;
  };
  const scatter = (count, r, make, where = () => true) => {
    for (let n = 0, tries = 0; n < count && tries < count * 40; tries++) {
      const x = (rnd() - 0.5) * (REACH * 2 - 0.5), z = (rnd() - 0.5) * (REACH * 2 - 0.5), y = room(x, z, r);
      if (y === null || !where(y)) continue;
      taken.push([x, z, r]); make([x, y, z]); n++;
    }
  };
  const floor = (y) => y < 0.15, up = (y) => y >= 0.4;
  scatter(2, 0.36, (at) => things.umbrella(at, rnd), floor);
  scatter(3, 0.24, (at) => things.tank(at, rnd), up);
  scatter(3, 0.24, (at) => things.panels(at), up);
  scatter(7, 0.22, (at) => things.vent(at, rnd), up);
  scatter(4, 0.14, (at) => things.antenna(at, rnd), up);
  scatter(4, 0.28, (at) => things.pine(at, rnd, 0.9 + rnd() * 0.5));
  scatter(4, 0.28, (at) => things.tree(at, rnd, 0.9 + rnd() * 0.4));
  scatter(4, 0.3, (at) => things.seat(at, rnd), floor);
  scatter(4, 0.3, (at) => things.crates(at, rnd));
  scatter(3, 0.14, (at) => things.books(at, rnd));
  scatter(4, 0.12, (at) => things.lampPost(at, rnd() > 0.45), floor);
  scatter(9, 0.14, (at) => things.pot(at, rnd));
  scatter(15, 0.14, (at) => things.person(at, rnd, 0.95 + rnd() * 0.15));
  // flagstones over what is left of the floor, and grass in the joints
  const stone = [things.paint('#d9d3c6'), things.paint('#cfc9bb'), things.paint('#e3ded2')];
  for (let x = -REACH + 0.4; x < REACH - 0.3; x += 0.42) for (let z = -REACH + 0.4; z < REACH - 0.3; z += 0.42) {
    const y = height(x, z);
    if (y < -0.1 || y > 0.15 || rnd() < 0.22) continue;
    if ([[0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]].some(([a, b]) => Math.abs(height(x + a, z + b) - y) > 0.02)) continue;
    things.block(pick(rnd, stone), 0.33 + rnd() * 0.04, 0.016, 0.33 + rnd() * 0.04, [x, y, z], (rnd() - 0.5) * 0.08);
  }
  scatter(42, 0.07, (at) => things.tuft(at, rnd));
  // windows along every wall that faces the eye (towards +x and +z)
  const frame = things.paint('#6f685c', 0.6), dark = things.paint('#3d4650', 0.15);
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    for (let line = 0; line < N; line++) for (let k = 2; k < N - 2; k += 6) {
      const i = dx ? line : k, j = dx ? k : line, here = field[j * N + i];
      if (here < -0.1 || Math.abs(built[j * N + i] - here) > 0.02) continue;
      const beyond = i + dx < N && j + dz < N ? field[(j + dz) * N + i + dx] : -9;
      const foot = Math.max(beyond, -1.3);
      if (here - foot < 0.42) continue;
      const x = (i + 0.5) * CELL - REACH + dx * (CELL / 2 + 0.012), z = (j + 0.5) * CELL - REACH + dz * (CELL / 2 + 0.012);
      // the wall goes on to both sides
      if (Math.abs(height(x - dx * CELL + dz * 0.14, z - dz * CELL + dx * 0.14) - here) > 0.08 || Math.abs(height(x - dx * CELL - dz * 0.14, z - dz * CELL - dx * 0.14) - here) > 0.08) continue;
      for (let y = here - 0.4; y > foot + 0.1; y -= 0.42) {
        const lit = rnd() < 0.3;
        if (rnd() < 0.22) continue;
        bag.add(frame, box, { at: [x, y + 0.08, z], size: dx ? [0.016, 0.2, 0.17] : [0.17, 0.2, 0.016] });
        bag.add(lit ? m.glow : dark, box, { at: [x + dx * 0.008, y + 0.08, z + dz * 0.008], size: dx ? [0.016, 0.15, 0.12] : [0.12, 0.15, 0.016] });
      }
    }
  }
  return bag.build();
}

/**
 * The town on the table, under and around the floating slabs: streets along the lines between cells, houses, trees,
 * people and parked paper cars. `slabs` are [x, z, half] of every cluster.
 */
export function town(m, slabs, spacing, seed) {
  const bag = new Bag(), things = kit(bag, m), rnd = seeded(seed), y = FLOOR;
  const cells = slabs.map(([x, z]) => [Math.round(x / spacing), Math.round(z / spacing)]);
  const xs = cells.map((c) => c[0]), zs = cells.map((c) => c[1]);
  const half = spacing / 2, x0 = Math.min(...xs) * spacing - half, x1 = Math.max(...xs) * spacing + half, z0 = Math.min(...zs) * spacing - half, z1 = Math.max(...zs) * spacing + half;
  const near = (x, z, margin) => cells.some(([cx, cz]) => Math.abs(x - cx * spacing) <= half + margin && Math.abs(z - cz * spacing) <= half + margin);
  const under = (x, z, r) => slabs.some(([sx, sz, h]) => Math.abs(x - sx) < h + r && Math.abs(z - sz) < h + r);
  const road = m.toy('#b9b4a8', 0.85), line = m.toy('#f3efe4'), walk = m.toy('#dcd6c8');
  const streets = [];
  const paved = new Set();
  for (const [cx, cz] of cells) for (const [axis, at, from] of [['x', cx - 0.5, cz], ['x', cx + 0.5, cz], ['z', cz - 0.5, cx], ['z', cz + 0.5, cx]]) {
    const key = `${axis} ${at} ${from}`;
    if (paved.has(key)) continue;
    paved.add(key);
    const along = from * spacing, across = at * spacing, flip = axis === 'x';
    streets.push([flip, across, along]);
    const place = (a, b) => (flip ? [a, y, b] : [b, y, a]);
    things.block(road, flip ? 1.5 : spacing + 1.5, 0.012, flip ? spacing + 1.5 : 1.5, place(across, along));
    for (const side of [-1, 1]) things.block(walk, flip ? 0.34 : spacing - 1.5, 0.045, flip ? spacing - 1.5 : 0.34, place(across + side * 0.92, along));
    for (let s = -spacing / 2 + 1.2; s < spacing / 2 - 1; s += 0.7) things.block(line, flip ? 0.05 : 0.32, 0.004, flip ? 0.32 : 0.05, [...place(across, along + s)].map((v, i) => (i === 1 ? v + 0.012 : v)));
    for (let s = -spacing / 2 + 1.6; s < spacing / 2 - 1.4; s += 1.15) {
      for (const side of [-1, 1]) {
        const [x, , z] = place(across + side * 1.28, along + s + (rnd() - 0.5) * 0.4);
        const roll = rnd();
        if (roll < 0.34) things.tree([x, y, z], rnd, 0.8 + rnd() * 0.4);
        else if (roll < 0.46) things.pine([x, y, z], rnd, 0.8 + rnd() * 0.3);
        else if (roll < 0.58) things.lampPost([x, y, z], rnd() > 0.5);
        else if (roll < 0.66) things.seat([x, y, z], rnd);
        if (rnd() < 0.3) { const [px, , pz] = place(across + side * 0.92, along + s + 0.5); things.person([px, y + 0.045, pz], rnd, 0.9); }
      }
      if (rnd() < 0.14) car(things, place(across + (rnd() < 0.5 ? -0.62 : 0.62), along + s), flip ? 1.5708 : 0, rnd);
    }
  }
  // houses and gardens wherever no slab and no street is, fewer the further out
  for (let x = x0 - 6; x <= x1 + 6; x += 1.55) for (let z = z0 - 6; z <= z1 + 6; z += 1.55) {
    const px = x + (rnd() - 0.5) * 0.4, pz = z + (rnd() - 0.5) * 0.4;
    const inside = near(px, pz, 0), edge = !inside && near(px, pz, 6);
    if (!inside && !edge) continue;
    if (streets.some(([flip, across, along]) => Math.abs((flip ? px : pz) - across) < 1.85 && Math.abs((flip ? pz : px) - along) < spacing / 2 + 1.8)) continue;
    if (under(px, pz, 0.9) || rnd() < (inside ? 0.16 : 0.62)) continue;
    if (rnd() < 0.72) house(things, m, [px, y, pz], rnd);
    else { for (let i = 0; i < 3; i++) (rnd() < 0.5 ? things.tree : things.pine)([px + (rnd() - 0.5), y, pz + (rnd() - 0.5)], rnd, 0.7 + rnd() * 0.5); things.tuft([px, y, pz + 0.3], rnd); }
  }
  return bag.build();
}

function car(things, at, turn, rnd) {
  const [x, y, z] = at, c = Math.cos(turn), s = Math.sin(turn), body = things.paint(pick(rnd, ['#c8553d', '#e5b23f', '#4c86a8', '#f1ece0', '#6f8f6a']), 0.35);
  things.block(body, 0.66, 0.14, 0.32, [x, y + 0.07, z], turn);
  things.block(body, 0.34, 0.13, 0.29, [x - 0.04 * c, y + 0.21, z + 0.04 * s], turn);
  things.block(things.paint('#3d4650', 0.12), 0.35, 0.075, 0.3, [x - 0.04 * c, y + 0.235, z + 0.04 * s], turn);
  for (const a of [-0.21, 0.21]) for (const b of [-0.15, 0.15]) things.put(things.paint('#2f2d2a', 0.7), SHAPES.drum10, [x + a * c + b * s, y + 0.065, z - a * s + b * c], [0.065, 0.05, 0.065], turn, [1.5708, 0]);
}

function house(things, m, at, rnd) {
  const [x, y, z] = at, turn = Math.floor(rnd() * 4) * 1.5708, c = Math.cos(turn), s = Math.sin(turn);
  const w = 0.6 + rnd() * 0.45, d = 0.5 + rnd() * 0.3, h = 0.3 + rnd() * 0.5;
  things.block(things.paint(pick(rnd, WALLS)), w, h, d, at, turn);
  const roof = things.paint(pick(rnd, ROOFS));
  if (rnd() < 0.7) things.put(roof, SHAPES.cone4, [x, y + h + 0.13, z], [w * 0.76, 0.27, d * 0.76], turn, undefined);
  else { things.block(roof, w + 0.06, 0.05, d + 0.06, [x, y + h, z], turn); things.vent([x, y + h + 0.05, z], rnd); }
  things.block(things.paint('#8a6a47'), 0.1, 0.17, 0.012, [x + s * (d / 2), y, z + c * (d / 2)], turn);
  for (const k of [-1, 1]) for (let level = 0.14; level < h - 0.1; level += 0.24) {
    const pane = rnd() < 0.3 ? m.glow : things.paint('#3d4650', 0.15);
    things.block(pane, 0.1, 0.11, 0.012, [x + k * w * 0.29 * c + s * (d / 2), y + level, z - k * w * 0.29 * s + c * (d / 2)], turn);
    things.block(pane, 0.012, 0.11, 0.1, [x + c * (k * w / 2), y + level, z - s * (k * w / 2)], turn);
  }
}

/** A merged piece that will move, one mesh per colour. */
function mover(build) {
  const bag = new Bag();
  build(bag);
  const group = bag.build();
  group.traverse((o) => { if (o.isMesh) o.userData.live = true; });
  return group;
}

/**
 * What goes up and down the streets: cars that keep to their lane and people on the pavements. Returns one entry per
 * thing: its mesh, the two ends of its way, how fast it goes and where it starts.
 */
export function traffic(m, slabs, spacing, seed) {
  const rnd = seeded(seed), y = FLOOR, half = spacing / 2, out = [];
  // a way along every unbroken run of street: cars do not cross the bare table
  const lines = new Map();
  for (const [sx, sz] of slabs) {
    const cx = Math.round(sx / spacing), cz = Math.round(sz / spacing);
    for (const [axis, at, from] of [['x', cx - 0.5, cz], ['x', cx + 0.5, cz], ['z', cz - 0.5, cx], ['z', cz + 0.5, cx]]) {
      if (!lines.has(`${axis} ${at}`)) lines.set(`${axis} ${at}`, new Set());
      lines.get(`${axis} ${at}`).add(from);
    }
  }
  const ways = [];
  for (const [key, cellsAlong] of lines) {
    const [axis, at] = key.split(' '), across = Number(at) * spacing, sorted = [...cellsAlong].sort((a, b) => a - b);
    for (let i = 0, start = 0; i < sorted.length; i++) {
      if (sorted[i + 1] === sorted[i] + 1) continue;
      const a = sorted[start] * spacing - half, b = sorted[i] * spacing + half;
      ways.push(axis === 'x' ? [[across, a], [across, b]] : [[a, across], [b, across]]);
      start = i + 1;
    }
  }
  const dark = m.toy('#35322e', 0.6);
  for (const [a, b] of ways) {
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz), side = [-dz / length, dx / length];
    const lane = (k) => [[a[0] + side[0] * k, a[1] + side[1] * k], [b[0] + side[0] * k, b[1] + side[1] * k]];
    for (let i = 0; i < Math.min(4, Math.round(length / 11)); i++) {
      const forth = i % 2 === 0, [from, to] = lane(forth ? 0.36 : -0.36);
      const body = m.toy(pick(rnd, ['#c8553d', '#e5b23f', '#4c86a8', '#f1ece0', '#6f8f6a']), 0.35);
      const mesh = mover((bag) => {
        bag.add(body, box, { at: [0, 0.14, 0], size: [0.66, 0.14, 0.32] });
        bag.add(body, box, { at: [-0.04, 0.275, 0], size: [0.34, 0.13, 0.29] });
        bag.add(dark, box, { at: [-0.04, 0.28, 0], size: [0.35, 0.07, 0.3] });
        for (const p of [-0.21, 0.21]) for (const q of [-0.15, 0.15]) bag.add(dark, SHAPES.drum10, { at: [p, 0.065, q], size: [0.065, 0.05, 0.065], tilt: [Math.PI / 2, 0] });
        // its own small shadow, cast away from the sun
        bag.add(m.toy('#6f6a61', 1), box, { at: [0.11, 0.016, -0.05], size: [0.74, 0.004, 0.36] });
      });
      out.push({ kind: 'drive', mesh, from: forth ? from : to, to: forth ? to : from, y, speed: (1.1 + rnd() * 0.7) / length, phase: rnd() });
    }
    for (let i = 0; i < Math.min(5, Math.round(length / 8)); i++) {
      const [from, to] = lane((rnd() < 0.5 ? 1 : -1) * 0.92), coat = m.toy(pick(rnd, COATS)), skin = m.toy('#e3bd97');
      const mesh = mover((bag) => {
        bag.add(coat, SHAPES.cone6, { at: [0, 0.27, 0], size: [0.1, 0.32, 0.08] });
        bag.add(dark, box, { at: [0, 0.07, 0], size: [0.08, 0.14, 0.06] });
        bag.add(skin, SHAPES.ball, { at: [0, 0.45, 0], size: 0.062 });
      });
      out.push({ kind: 'walk', mesh, from, to, y: y + 0.045, speed: (0.25 + rnd() * 0.15) / length, phase: rnd() });
    }
  }
  return out;
}

/** A project at rest: a quiet square of trees and benches around its folded parcel. */
export function garden(m, seed) {
  const bag = new Bag(), things = kit(bag, m), rnd = seeded(seed);
  for (let i = 0; i < 28; i++) {
    // round the edge, where the parcel leaves room
    const side = i % 4, along = (rnd() - 0.5) * 6, out = 2.45 + rnd() * 0.65;
    const at = [side < 2 ? along : (side === 2 ? out : -out), 0, side < 2 ? (side ? out : -out) : along], roll = rnd();
    if (roll < 0.3) things.pine(at, rnd, 0.9 + rnd() * 0.5);
    else if (roll < 0.55) things.tree(at, rnd, 0.9 + rnd() * 0.4);
    else if (roll < 0.66) things.seat(at, rnd);
    else if (roll < 0.74) things.lampPost(at, false);
    else things.tuft(at, rnd);
  }
  return bag.build();
}

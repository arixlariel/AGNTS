// The pieces clusters are folded and built from. Everything static goes into a Bag, merged into one mesh per material.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Flat triangles from [[a, b, c], …]. */
export function facets(tris) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3));
  g.computeVertexNormals();
  return boxUV(g);
}
/** Texture coordinates laid over each face by its own direction, so the grain has one size everywhere. */
function boxUV(g, scale = 0.28) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Chips and unevenness, as cast concrete has at its edges. Corners that share a place move together. */
function wear(g, amount, seed) {
  const p = g.attributes.position, wave = (x, y, z, k) => Math.sin(x * 5.3 * k + y * 3.1 + seed) * Math.sin(y * 4.7 * k + z * 2.9 + seed * 1.7) * Math.sin(z * 5.9 * k + x * 2.3 + seed * 0.6);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x + amount * (wave(x, y, z, 1) + 0.6 * wave(y, z, x, 2.7)), y + amount * (wave(z, x, y, 1.3) + 0.6 * wave(x, z, y, 3.1)), z + amount * (wave(y, x, z, 0.9) + 0.6 * wave(z, y, x, 2.3)));
  }
  g.computeVertexNormals();
}

export class Bag {
  constructor() { this.parts = new Map(); }
  add(material, geometry, { at = [0, 0, 0], turn = 0, tilt, size, keepUV = false } = {}) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (size) g.scale(...(Array.isArray(size) ? size : [size, size, size]));
    if (tilt) { g.rotateX(tilt[0]); g.rotateZ(tilt[1]); }
    g.rotateY(turn); g.translate(...at);
    if (!keepUV) boxUV(g);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.clearGroups();
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(g);
  }
  /** A block with softened edges standing on `at`. */
  block(material, w, h, d, at, { turn = 0, bevel = 0.07, tilt, worn = 0 } = {}) {
    const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(bevel, w / 3, h / 3, d / 3));
    if (worn) wear(g, worn, at[0] * 7.3 + at[2] * 3.1);
    this.add(material, g, { at: [at[0], at[1] + h / 2, at[2]], turn, tilt });
  }
  rod(material, a, b, r, sides = 8) {
    const from = V(...a), dir = V(...b).sub(from), len = dir.length();
    const g = new THREE.CylinderGeometry(r, r, len, sides);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
    this.add(material, g, { at: a });
  }
  tube(material, points, r) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => V(...p)), false, 'catmullrom', 0.12);
    this.add(material, new THREE.TubeGeometry(curve, points.length * 10, r, 8), {});
  }
  build({ cast = true, receive = true } = {}) {
    const group = new THREE.Group();
    for (const [material, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      mesh.castShadow = cast; mesh.receiveShadow = receive;
      group.add(mesh);
      list.forEach((g) => g.dispose());
    }
    this.parts.clear();
    return group;
  }
}

/** A cube folded from one sheet: every face creased into a star. */
export function foldedCube(s, depth = 0.34, sides = [0, 1, 2, 3, 4, 5]) {
  const tris = [];
  const faces = [[V(1, 0, 0), V(0, 0, -1), V(0, 1, 0)], [V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)], [V(0, 1, 0), V(1, 0, 0), V(0, 0, -1)], [V(0, -1, 0), V(1, 0, 0), V(0, 0, 1)], [V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)], [V(0, 0, -1), V(-1, 0, 0), V(0, 1, 0)]];
  for (const [n, u, v] of sides.map((i) => faces[i])) {
    const at = (a, b, out) => n.clone().multiplyScalar(s * (1 + out)).addScaledVector(u, a * s).addScaledVector(v, b * s).toArray();
    const ring = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([a, b]) => at(a, b, a && b ? 0 : -depth * 0.8));
    const centre = at(0, 0, depth);
    ring.forEach((p, i) => tris.push([centre, p, ring[(i + 1) % 8]]));
  }
  return facets(tris);
}

/**
 * The landmark of a core cluster: a cube of half side `s` with sharp edges, every face folded inwards in a pinwheel and,
 * on the four sides and the top, one flap left open so that the lamp inside shows.
 */
export function crownCube(s) {
  const tris = [];
  const faces = [[V(1, 0, 0), V(0, 0, -1), V(0, 1, 0)], [V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)], [V(0, 1, 0), V(1, 0, 0), V(0, 0, -1)], [V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)], [V(0, 0, -1), V(-1, 0, 0), V(0, 1, 0)], [V(0, -1, 0), V(1, 0, 0), V(0, 0, 1)]];
  faces.forEach(([n, u, v], side) => {
    const at = (a, b, out = 0) => n.clone().multiplyScalar(s * (1 + out)).addScaledVector(u, a * s).addScaledVector(v, b * s).toArray();
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]], centre = at(0, 0, 0.02);
    corners.forEach(([ax, ay], i) => {
      const [bx, by] = corners[(i + 1) % 4], a = at(ax, ay), b = at(bx, by), m = at((ax + bx) / 2, (ay + by) / 2);
      // the crease of each quarter is pressed in, off to one side, which turns the four into a pinwheel
      const fold = at((ax * 0.3 + bx * 0.7) * 0.55, (ay * 0.3 + by * 0.7) * 0.55, -0.2);
      tris.push([a, m, fold], [m, b, fold], [b, centre, fold]);
      if (side === 5 || i !== 1) tris.push([centre, a, fold]);
    });
  });
  return facets(tris);
}

/** A low roof creased into eight slopes, `w` by `d` from the middle and `h` high, on a thin rim. */
export function foldedRoof(w, d, h) {
  const top = [0, h, 0], rim = [[w, 0, 0], [w, 0.08, -d], [0, 0, -d], [-w, 0.08, -d], [-w, 0, 0], [-w, 0.08, d], [0, 0, d], [w, 0.08, d]];
  return facets(rim.flatMap((p, i) => { const q = rim[(i + 1) % 8], low = (v) => [v[0], v[1] - 0.09, v[2]]; return [[top, p, q], [p, low(p), low(q)], [p, low(q), q]]; }));
}

/** A spiky star: an octahedron with a point raised on every face. */
export function star(r, spike = 1.9) {
  const tip = [V(1, 0, 0), V(-1, 0, 0), V(0, 1, 0), V(0, -1, 0), V(0, 0, 1), V(0, 0, -1)].map((v) => v.multiplyScalar(r));
  const tris = [];
  for (const x of [0, 1]) for (const y of [2, 3]) for (const z of [4, 5]) {
    let [a, b, c] = [tip[x], tip[y], tip[z]];
    const mid = a.clone().add(b).add(c).divideScalar(3);
    if (b.clone().sub(a).cross(c.clone().sub(a)).dot(mid) < 0) [b, c] = [c, b];
    const peak = mid.multiplyScalar(spike).toArray();
    for (const [p, q] of [[a, b], [b, c], [c, a]]) tris.push([p.toArray(), q.toArray(), peak]);
  }
  return facets(tris);
}

/** An origami crane, about 1.6 across, looking along +x. */
export function crane() {
  const F = [0.28, 0.3, 0], B = [-0.28, 0.3, 0], L = [0, 0.3, 0.17], R = [0, 0.3, -0.17], T = [0, 0.48, 0], D = [0, 0.08, 0];
  const body = [[F, T, L], [L, T, B], [B, T, R], [R, T, F], [F, L, D], [L, B, D], [B, R, D], [R, F, D]];
  const wing = (s) => [[[0.22, 0.36, 0.06 * s], [-0.22, 0.36, 0.06 * s], [-0.06, 0.72, 0.9 * s]], [[0.22, 0.36, 0.06 * s], [-0.06, 0.72, 0.9 * s], [0.16, 0.56, 0.5 * s]]];
  const neck = [[F, [0.14, 0.38, 0.06], [0.72, 0.82, 0]], [[0.14, 0.38, -0.06], F, [0.72, 0.82, 0]], [[0.72, 0.82, 0], [0.62, 0.74, 0], [0.92, 0.7, 0]]];
  const tail = [[B, [-0.14, 0.38, -0.06], [-0.84, 0.84, 0]], [[-0.14, 0.38, 0.06], B, [-0.84, 0.84, 0]]];
  return facets([...body, ...wing(1), ...wing(-1), ...neck, ...tail]);
}

/** A paper dart pointing along +x. */
export function plane() {
  const nose = [0.9, 0, 0], l = [-0.6, 0.12, 0.62], r = [-0.6, 0.12, -0.62], keel = [-0.55, -0.22, 0], back = [-0.45, 0.06, 0];
  return facets([[nose, l, back], [nose, back, r], [nose, back, keel], [l, [-0.5, 0.05, 0.3], nose], [r, nose, [-0.5, 0.05, -0.3]]]);
}

export function envelope() {
  const g = new THREE.BoxGeometry(0.92, 0.07, 0.62).toNonIndexed(); // the flap is loose triangles
  const flap = facets([[[-0.46, 0.04, -0.31], [0, 0.075, 0.04], [0.46, 0.04, -0.31]]]);
  return mergeGeometries([g, flap]);
}
export function crumple(r, rnd) {
  const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position, moved = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join();
    if (!moved.has(key)) moved.set(key, 0.68 + rnd() * 0.55);
    const k = moved.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

export function beetle(bag, paper, at, turn = 0, size = 1) {
  const part = new Bag();
  part.add(paper, new THREE.OctahedronGeometry(0.34), { at: [0, 0.22, 0], size: [1.35, 0.6, 1] });
  part.add(paper, new THREE.OctahedronGeometry(0.17), { at: [0.52, 0.2, 0] });
  for (const s of [-1, 1]) for (const x of [-0.25, 0.08, 0.34]) { part.rod(paper, [x, 0.2, s * 0.22], [x + (x - 0.05) * 0.5, 0.28, s * 0.5], 0.025, 4); part.rod(paper, [x + (x - 0.05) * 0.5, 0.28, s * 0.5], [x + (x - 0.05) * 0.8, 0.02, s * 0.62], 0.02, 4); }
  for (const [material, list] of part.parts) for (const g of list) { bag.add(material, g, { at, turn, size }); g.dispose(); }
}

/** A wax seal lying flat, with a folded sprig pressed in it. */
export function seal(wax) {
  const bag = new Bag(), lip = new THREE.CylinderGeometry(1, 1.08, 0.24, 64), p = lip.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + Math.sin(a * 5) * 0.035 + Math.sin(a * 11) * 0.025; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  bag.add(wax, lip, { at: [0, 0.12, 0] });
  bag.add(wax, new THREE.TorusGeometry(0.68, 0.09, 12, 64), { at: [0, 0.25, 0], tilt: [Math.PI / 2, 0] });
  bag.rod(wax, [-0.05, 0.28, 0.45], [0.05, 0.28, -0.35], 0.055);
  for (const [z, s] of [[0.1, 1], [0.1, -1], [-0.2, 1], [-0.2, -1]]) bag.add(wax, new THREE.OctahedronGeometry(0.2), { at: [s * 0.19, 0.27, z], turn: s * 0.9, size: [1.35, 0.35, 0.55] });
  return bag.build();
}

/** A shoji lantern: washi inside a frame of thin slats, on four short legs. */
export function lantern(bag, m, at, size = 1) {
  const [x, y, z] = at, w = 1.2 * size, h = 1.6 * size, foot = 0.26 * size, half = w / 2;
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) bag.block(m.wood, 0.11 * size, h + foot + 0.04, 0.11 * size, [x + dx * half, y, z + dz * half], { bevel: 0.02 });
  bag.add(m.lantern, new THREE.BoxGeometry(w - 0.08, h - 0.04, w - 0.08), { at: [x, y + foot + h / 2, z], keepUV: true });
  for (const k of [-1, 1]) for (const level of [foot, foot + h - 0.08]) { bag.block(m.wood, w, 0.09, 0.09, [x, y + level, z + k * half], { bevel: 0.015 }); bag.block(m.wood, 0.09, 0.09, w, [x + k * half, y + level, z], { bevel: 0.015 }); }
  for (const k of [-1, 1]) {
    for (const t of [-0.17, 0.17]) { bag.block(m.wood, 0.035, h - 0.1, 0.035, [x + t * w, y + foot, z + k * (half - 0.025)], { bevel: 0.005 }); bag.block(m.wood, 0.035, h - 0.1, 0.035, [x + k * (half - 0.025), y + foot, z + t * w], { bevel: 0.005 }); }
    for (const t of [0.34, 0.66]) { bag.block(m.wood, w - 0.1, 0.035, 0.035, [x, y + foot + t * h, z + k * (half - 0.025)], { bevel: 0.005 }); bag.block(m.wood, 0.035, 0.035, w - 0.1, [x + k * (half - 0.025), y + foot + t * h, z], { bevel: 0.005 }); }
  }
}

/** Brass posts with a red thread sagging from one to the next. */
export function fence(bag, m, points, { height = 0.85, sag = 0.14 } = {}) {
  for (const [x, y, z] of points) {
    bag.rod(m.brass, [x, y, z], [x, y + height, z], 0.075, 10);
    bag.add(m.brass, new THREE.CylinderGeometry(0.095, 0.095, 0.13, 12), { at: [x, y + height + 0.05, z] });
    bag.add(m.thread, new THREE.CylinderGeometry(0.092, 0.092, 0.09, 12), { at: [x, y + height - 0.07, z] });
  }
  for (let i = 1; i < points.length; i++) thread(bag, m, [points[i - 1][0], points[i - 1][1] + height, points[i - 1][2]], [points[i][0], points[i][1] + height, points[i][2]], sag);
}
export function thread(bag, m, a, b, sag, r = 0.028) {
  const steps = 8, pts = Array.from({ length: steps + 1 }, (_, i) => { const t = i / steps; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * sag, a[2] + (b[2] - a[2]) * t]; });
  bag.tube(m.thread, pts, r);
}

export function stairs(bag, material, from, to, width, n = 6) {
  const dx = to[0] - from[0], dz = to[2] - from[2], rise = (to[1] - from[1]) / n, len = Math.hypot(dx, dz), turn = Math.atan2(dx, dz);
  for (let i = 0; i < n; i++) bag.block(material, width, rise * (i + 1), len / n + 0.02, [from[0] + (dx * (i + 0.5)) / n, from[1], from[2] + (dz * (i + 0.5)) / n], { turn, bevel: 0.03, worn: 0.008 });
}

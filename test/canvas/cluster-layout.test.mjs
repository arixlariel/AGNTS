import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLUSTER_GAP, STAIN_HALF_FACTOR, ABS_MIN_ZOOM, MAX_ZOOM, STYLE_PREFIX, CLUSTER_TONE_SHIFT_MAX,
  placeNewCluster, resolveOverlaps, compactClusters, computeBounds, computeCanvasBounds, computeFitZoom, computeFrame, computeReach, clampCameraViewport, flightPath,
  buildSilhouetteProfile, computeLabelAnchor, resolveLabelCollisions, assignClusterStyles, clusterToneShift, isResting,
} from '../../front/canvas/cluster-layout.js';
import { SIL_SIZE } from '../../front/canvas/item-layout.js';
import { rngf } from '../../front/canvas/math-art.js';
import { blobMask } from './masks.mjs';

const cluster = (key, R, x = 0, y = 0, extra = {}) => ({ key: `dir:/${key}`, Rt: R, R, x, y, tx: x, ty: y, placed: true, anchored: true, ...extra });
const place = (c, others) => {
  const [x, y] = placeNewCluster(c, others);
  return Object.assign(c, { x, y, tx: x, ty: y, placed: true });
};
// Comprobación aparte del solucionador: dos manchas nunca se acercan a menos de CLUSTER_GAP
const assertApart = (clusters, msg = '') => {
  for (let i = 0; i < clusters.length; i++) for (let j = i + 1; j < clusters.length; j++) {
    const a = clusters[i], b = clusters[j], d = Math.hypot(b.tx - a.tx, b.ty - a.ty) - (a.Rt + b.Rt) * STAIN_HALF_FACTOR;
    assert.ok(d >= CLUSTER_GAP - 0.5, `${msg} ${a.key} y ${b.key} quedan a ${d.toFixed(1)}`);
  }
};

test('placeNewCluster coloca proyectos de tamaños variados sin que se pisen', () => {
  const placed = [];
  for (const [i, R] of [420, 380, 650, 420, 900, 420, 520, 380, 760, 420, 610, 480].entries()) placed.push(place(cluster(`p/${i}`, R), placed));
  assertApart(placed);
});

test('resolveOverlaps separa proyectos superpuestos, incluso en el mismo punto', () => {
  const list = [cluster('a', 500), cluster('b', 450, 40, 20), cluster('c', 420)];
  assert.equal(resolveOverlaps(list), true);
  assertApart(list);
  assert.equal(resolveOverlaps(list), false, 'lo ya separado no se mueve');
});

test('cuando un proyecto crece empuja a los vecinos y apenas se mueve él', () => {
  const list = [];
  for (let i = 0; i < 5; i++) list.push(place(cluster(`g/${i}`, 420), list));
  const before = list[0].tx;
  list[0].Rt = 1400;
  resolveOverlaps(list);
  assertApart(list);
  assert.ok(Math.abs(list[0].tx - before) < 1000);
});

test('compactClusters acerca los proyectos aislados sin pisar a nadie ni mover el núcleo', () => {
  const list = [
    cluster('tools', 1986, 1024.2, 340.2), cluster('flags', 1015, -554.8, -4183.7), cluster('bue', 1003, -3852.7, -49.3),
    cluster('desactiva', 1047, -2871.3, 3214.5), cluster('forest', 2069, -5918.9, -4557.7),
    cluster('portfolio', 2885, 6540.8, -7241.8), cluster('canvas', 4112, 3132.6, 11713.5),
  ];
  const core = list.slice(0, 5).map((c) => [c.tx, c.ty]);
  assert.equal(compactClusters(list), true);
  assertApart(list);
  assert.deepEqual(list.slice(0, 5).map((c) => [c.tx, c.ty]), core);
  for (const a of list.slice(5)) {
    const gap = Math.min(...list.filter((b) => b !== a).map((b) => Math.hypot(b.tx - a.tx, b.ty - a.ty) - (a.Rt + b.Rt) * STAIN_HALF_FACTOR));
    assert.ok(gap <= CLUSTER_GAP + 2, `${a.key} sigue a ${gap.toFixed(1)} de su vecino`);
  }
  assert.equal(compactClusters(list), false, 'la segunda vez no cambia nada');
});

test('la colocación no depende del orden en que llegan los proyectos', () => {
  const make = () => [cluster('core', 800), cluster('nuevo', 500, 4500, 200, { anchored: false }), cluster('grande', 2600, -7500, 5000, { anchored: false })];
  const a = make(), b = make().reverse();
  compactClusters(a); compactClusters(b);
  assertApart(a);
  assert.deepEqual([a[0].tx, a[0].ty], [0, 0]);
  const byKey = (list) => list.map((c) => [c.key, c.tx, c.ty]).sort();
  assert.deepEqual(byKey(a), byKey(b));
});

test('muchos proyectos se reparten en las dos direcciones, nunca en fila', () => {
  const list = [
    cluster('tools', 1767, 159.8, -784.1), cluster('flags', 837, 4147.6, 456.2), cluster('bue', 828, -4676, 1083.3), cluster('desactiva', 806, -2740, 2926),
    cluster('forest', 2369, -6253, -4376.1), cluster('portfolio', 2644, 6325.7, -6470), cluster('canvas', 4759, 3183.9, 9387),
  ];
  const added = [];
  for (let i = 1; i <= 25; i++) {
    added.push(place(cluster(`nuevo-${i}`, i === 17 ? 4200 : 480, 0, 0, { anchored: false, placed: false }), list));
    list.push(added.at(-1));
    resolveOverlaps(list); compactClusters(list);
  }
  assertApart(list);
  const ys = added.slice(14).map((c) => c.ty);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 3000, 'los últimos también se reparten en vertical');
  assert.ok(ys.every((y) => Math.abs(y) >= 1), 'ninguno cae en la fila y=0');
});

test('los proyectos nuevos rodean lo que ya hay, aunque esté lejos del origen', () => {
  const list = [cluster('portfolio', 6197, 20053.9, -42438.5), cluster('forest', 5515, 5421.2, -31459.5), cluster('canvas', 9473, 26624.9, -18868.5), cluster('tools', 5635, 412.7, -3589.9), cluster('flags', 4152, -4293.8, -18158.4)];
  const size = ([x0, y0, x1, y1]) => [x1 - x0, y1 - y0], before = computeBounds(list, true), midY = (before[1] + before[3]) / 2;
  const added = [];
  for (const [i, R] of [993, 915, 988, 881, 3151, 2295, 2329].entries()) {
    added.push(place(cluster(`n${i}`, R, 0, 0, { anchored: false, placed: false }), list));
    list.push(added.at(-1));
    resolveOverlaps(list); compactClusters(list);
  }
  assertApart(list);
  assert.ok(added.some((c) => c.ty < midY) && added.some((c) => c.ty > midY), 'hay nuevos por encima y por debajo del centro');
  const [w0, h0] = size(before), [w1, h1] = size(computeBounds(list, true));
  assert.ok(w1 <= w0 * 1.15 && h1 <= h0 * 1.15, 'el lienzo crece solo lo necesario');
});

// Siluetas de verdad: una con un lóbulo muy alto, otra ancha y otra que cuelga
const OUTLINES = [{ minX: -1.2, maxX: 1.23, minTopY: -1.38, maxBotY: 1.07 }, { minX: -1.37, maxX: 1.24, minTopY: -1.07, maxBotY: 1.2 }, { minX: -0.87, maxX: 1.09, minTopY: -0.98, maxBotY: 1.38 }];

test('los límites y el encuadre dejan el mismo aire arriba y abajo, y a los lados, sea como sea la mancha', () => {
  for (const profile of OUTLINES) {
    const c = cluster('a', 600, -500, -300, { R: 420, profile }), name = 0.262 * 600; // lo más alto que se pone el nombre
    const seen = [-500 + profile.minX * 600, -300 + profile.minTopY * 600 - name, -500 + profile.maxX * 600, -300 + profile.maxBotY * 600];
    for (const [what, [x0, y0, x1, y1]] of [['límites', computeBounds([c], true)], ['encuadre', computeFrame(c)]]) {
      const air = [seen[0] - x0, seen[1] - y0, x1 - seen[2], y1 - seen[3]];
      assert.ok(air.every((v) => v > 20), `${what}: se ve entero, con su nombre`);
      assert.ok(Math.max(...air) - Math.min(...air) < 6, `${what}: aire desigual ${air.map(Math.round)}`);
    }
  }
  assert.deepEqual(computeBounds([]), [-300, -200, 300, 200], 'sin proyectos también hay lienzo');
});

test('de cerca, cualquier proyecto se puede llevar al centro arrastrando, también el que está más arriba', () => {
  const list = [cluster('arriba', 4946, 0, -14000, { profile: OUTLINES[0] }), cluster('grande', 9160, 2000, 9000, { profile: OUTLINES[1] }), cluster('lado', 3000, -16000, 2000, { profile: OUTLINES[2] })];
  const { panBounds: pan, minZoom } = computeCanvasBounds(computeBounds(list, true), 1400, 685), reach = computeReach(list);
  for (const c of list) {
    const [x0, y0, x1, y1] = computeFrame(c), at = [(x0 + x1) / 2, (y0 + y1) / 2];
    assert.deepEqual(clampCameraViewport(...at, pan, 1400, 685, minZoom * 2, reach), at, c.key);
  }
});

test('clampCameraViewport llega a los bordes de cerca y se queda en el centro de lejos', () => {
  const wb = [-1000, -800, 1000, 1200];
  assert.deepEqual(clampCameraViewport(2000, 2000, wb, 1000, 600, 1), [500, 900]);
  assert.deepEqual(clampCameraViewport(-2000, -2000, wb, 1000, 600, 1), [-500, -500]);
  for (const v of [[900, -900], [5000, 5000], [-5000, -5000]]) assert.deepEqual(clampCameraViewport(...v, wb, 1000, 600, 0.2), [0, 200]);
});

// Las cuatro reglas de la cámara: al alejar del todo se ve todo y nada más, sin deriva; de cerca se llega a esos mismos 4 bordes; y cualquier proyecto se centra exacto
function assertCamera(list, vw, vh, name) {
  const world = computeBounds(list, true), { panBounds: pan, minZoom } = computeCanvasBounds(world, vw, vh);
  const eps = 1e-6 * Math.max(1, ...pan.map(Math.abs)), near = (v, to, msg) => assert.ok(Math.abs(v - to) < eps, `${name}: ${msg} (${v} y ${to})`);
  assert.ok(minZoom >= ABS_MIN_ZOOM && minZoom <= MAX_ZOOM && pan.every(Number.isFinite), `${name}: límites finitos`);
  assert.equal(minZoom, computeFitZoom(world, vw, vh), `${name}: ni un poco más lejos de lo necesario`);
  if (minZoom > ABS_MIN_ZOOM) assert.ok(pan[0] <= world[0] + eps && pan[1] <= world[1] + eps && pan[2] >= world[2] - eps && pan[3] >= world[3] - eps, `${name}: se ve todo`);
  const mid = [(pan[0] + pan[2]) / 2, (pan[1] + pan[3]) / 2];
  for (const reach of [null, computeReach(list), computeReach(list, [world[0], world[1]])]) clampCameraViewport(1e9, -1e9, pan, vw, vh, minZoom, reach).forEach((v, i) => near(v, mid[i], 'sin deriva al alejar del todo'));
  for (const mult of [1.5, 3, 8]) {
    const z = minZoom * mult, hw = vw / (2 * z), hh = vh / (2 * z);
    const a = clampCameraViewport(-1e9, -1e9, pan, vw, vh, z), b = clampCameraViewport(1e9, 1e9, pan, vw, vh, z);
    [a[0] - hw, a[1] - hh, b[0] + hw, b[1] + hh].forEach((v, i) => near(v, pan[i], `borde ${i} a ${mult}x`));
  }
  for (const c of list) {
    const cb = computeFrame(c), z = computeFitZoom(cb, vw, vh), at = [(cb[0] + cb[2]) / 2, (cb[1] + cb[3]) / 2];
    if (z < minZoom * 1.5) continue; // cuando casi se ve todo, manda la vista general
    clampCameraViewport(...at, pan, vw, vh, z, computeReach(list)).forEach((v, i) => near(v, at[i], `${c.key} no se puede centrar`));
  }
}

test('la cámara: mismos 4 bordes con cualquier zoom, sin lienzo de sobra y cada proyecto centrable', () => {
  assertCamera([cluster('forest', 2369, -6253, -4376), cluster('portfolio', 2644, 6326, -6470), cluster('canvas', 5747, 3786, 10370)], 1150, 730, 'real');
  const r = rngf(7);
  for (let k = 0; k < 400; k++) {
    const list = Array.from({ length: 1 + Math.floor(r.R() * 14) }, (_, i) => cluster(`r${i}`, r.U(120, 6000), r.U(-9000, 9000), r.U(-9000, 9000)));
    resolveOverlaps(list);
    for (const c of list) { c.x = c.tx; c.y = c.ty; }
    assertCamera(list, r.U(260, 3800), r.U(260, 2100), `al azar ${k}`);
  }
});

test('lo centrado a propósito deja de contar poco a poco al alejar, sin saltos', () => {
  const pan = [-1000, -600, 1000, 600], aim = [-1000, -600];
  let last = null;
  for (let z = 1; z >= 0.5; z -= 0.005) { // a 0.5 se ve todo
    const [x] = clampCameraViewport(...aim, pan, 1000, 600, z, [...aim, ...aim]);
    if (last !== null) assert.ok(Math.abs(x - last) * z < 25, `salto a zoom ${z.toFixed(3)}`);
    last = x;
  }
  assert.ok(Math.abs(last) < 15, 'al alejar del todo queda en el centro');
});

test('flightPath empieza y acaba donde debe, avanza sin saltos y se aleja si el viaje es largo', () => {
  const r = rngf(11), vw = 1300;
  for (let k = 0; k < 300; k++) {
    const from = [r.U(-9e3, 9e3), r.U(-9e3, 9e3), 10 ** r.U(-1.5, 0.4)], to = k % 9 ? [r.U(-9e3, 9e3), r.U(-9e3, 9e3), 10 ** r.U(-1.5, 0.4)] : [...from];
    const { at, length } = flightPath(from, to, vw), size = Math.max(1, ...from.map(Math.abs), ...to.map(Math.abs));
    assert.ok(Number.isFinite(length) && length >= 0);
    for (const [p, end] of [[0, from], [1, to]]) at(p).forEach((v, i) => assert.ok(Math.abs(v - end[i]) < 1e-6 * size, `vuelo ${k}, extremo ${p}`));
    let prev = at(0);
    for (let p = 0.01; p <= 1.0001; p += 0.01) {
      const now = at(Math.min(1, p));
      assert.ok(now.every(Number.isFinite) && now[2] > 0);
      assert.ok(Math.hypot(now[0] - prev[0], now[1] - prev[1]) * now[2] < vw * (0.03 + length * 0.04), `vuelo ${k}: salto en ${p.toFixed(2)}`);
      prev = now;
    }
  }
  assert.ok(flightPath([0, 0, 0.5], [2e4, 0, 0.5], vw).at(0.5)[2] < 0.1, 'de lejos, se aleja para enseñar el camino');
  assert.equal(flightPath([0, 0, 0.5], [300, 0, 0.5], vw).at(0.5)[2], 0.5, 'de cerca, no');
});

test('computeLabelAnchor pega el nombre al borde real de la mancha con cualquier zoom', () => {
  const profile = buildSilhouetteProfile(blobMask(128, [[0.35, 0.25, 0.55, 0.6]]), 128, SIL_SIZE, 96), R = 600;
  assert.ok(profile.minTopY > -0.42 && profile.minTopY < -0.28, `borde superior ${profile.minTopY}`);
  assert.ok(profile.upperX > 0.15, 'el nombre se va hacia el lóbulo');
  for (const zoom of [0.15, 0.35, 0.8, 1.5, 2.5]) {
    const fs = Math.max(13 / zoom, Math.min(R * 0.21, 46 / zoom));
    const { lx, ly, edgeYNorm } = computeLabelAnchor({ profile, cx: 100, cy: 200, R, labelW: fs * 3.4, fs, zoom });
    const gap = (200 + edgeYNorm * R - (ly + fs * 0.5)) * zoom;
    assert.ok(Math.abs(lx - (100 + profile.upperX * R)) < 1e-6);
    assert.ok(gap >= 1 && gap <= 24, `zoom ${zoom}: ${gap.toFixed(1)} px hasta la mancha`);
  }
});

test('resolveLabelCollisions separa los nombres que chocan y no toca los demás', () => {
  const labels = [{ lx: 100, ly: 200, labelW: 240, fs: 24 }, { lx: 120, ly: 205, labelW: 220, fs: 24 }, { lx: 900, ly: 200, labelW: 180, fs: 24 }];
  resolveLabelCollisions(labels, 1);
  assert.equal(labels[2].ly, 200);
  assert.equal(labels[1].ly, 205, 'el de abajo sigue pegado a su mancha');
  assert.ok(labels[1].ly - labels[0].ly >= 24 * 1.12, 'el de arriba sube lo justo');
});

test('los estilos se reparten por orden de creación y se conservan', () => {
  const list = [['d', 400], ['a', 100], ['c', 300], ['b', 200], ['e', 500]].map(([k, firstSeen]) => ({ key: `dir:/${k}`, firstSeen }));
  assert.equal(assignClusterStyles(list), true);
  const styles = (l) => Object.fromEntries(l.map((c) => [c.key.slice(5), [c.style, c.styleSeq]]));
  assert.deepEqual(styles(list), { a: [0, 0], b: [1, 1], c: [2, 2], d: [0, 3], e: [1, 4] });
  // Al recargar mandan los guardados, y los nuevos siguen el turno aunque falte alguno de los viejos
  const saved = { [`${STYLE_PREFIX}dir:/b`]: [1, 1], [`${STYLE_PREFIX}dir:/d`]: [3, 5] };
  const next = [{ key: 'dir:/b', firstSeen: 200 }, { key: 'dir:/f', firstSeen: 600 }, { key: 'dir:/d', firstSeen: 400 }];
  assert.equal(assignClusterStyles(next, saved), true);
  assert.deepEqual(styles(next), { b: [1, 1], d: [2, 5], f: [0, 6] }, 'quien nació en Solar pasa al estilo de su turno');
  assert.equal(assignClusterStyles(next, saved), false, 'nada nuevo que guardar');
});

test('un proyecto descansa si está archivado o si nadie trabaja en él desde hace más de siete días', () => {
  const NOW = 1_800_000_000_000, D = 86_400_000, s = (days, more = {}) => ({ kind: 'agent', state: 'idle', lastActive: NOW - days * D, ...more });
  const rests = (...list) => isResting(list, NOW);
  assert.equal(rests(s(7)), false, 'a los siete días justos, todavía no');
  assert.equal(rests(s(7.01), s(40)), true);
  assert.equal(rests(s(40), s(6.9)), false, 'basta con que uno haya trabajado');
  assert.equal(rests(s(40), s(6, { kind: 'thread', parentId: 'x' })), false, 'también cuentan los subagentes');
  assert.equal(rests(s(40, { state: 'working' })), false, 'en cuanto alguien trabaja, despierta');
  assert.equal(rests(s(1, { archived: true }), s(1, { kind: 'thread', parentId: 'x' })), true, 'archivado: el subagente va con su conversación');
  assert.equal(rests(s(1, { archived: true }), s(1)), false);
  assert.equal(rests({ kind: 'local', state: 'idle', lastActive: 0 }), false, 'los modelos locales y las API no descansan');
  assert.equal(rests(), false);
});

test('clusterToneShift es fijo por proyecto, queda en ±5 % y va en los dos sentidos', () => {
  const keys = Array.from({ length: 40 }, (_, i) => `dir:/proyecto-${i}`), shifts = keys.map(clusterToneShift);
  assert.deepEqual(shifts, keys.map(clusterToneShift));
  assert.ok(shifts.every((v) => Math.abs(v) <= CLUSTER_TONE_SHIFT_MAX) && CLUSTER_TONE_SHIFT_MAX === 0.05);
  assert.ok(shifts.some((v) => v < -0.01) && shifts.some((v) => v > 0.01));
  assert.ok(new Set(shifts.map((v) => v.toFixed(4))).size > 10);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLUSTER_GAP, STAIN_HALF_FACTOR, LABEL_TOP_FACTOR, ABS_MIN_ZOOM, MAX_ZOOM, STYLE_PREFIX, CLUSTER_TONE_SHIFT_MAX,
  placeNewCluster, resolveOverlaps, compactClusters, computeBounds, computeCanvasBounds, computeFitZoom, clampCameraViewport,
  buildSilhouetteProfile, computeLabelAnchor, resolveLabelCollisions, assignClusterStyles, clusterToneShift,
} from '../public/cluster-layout.js';
import { SIL_SIZE } from '../public/item-layout.js';
import { rngf } from '../public/math-art.js';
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

test('computeBounds abarca cada mancha con su nombre', () => {
  const list = [cluster('a', 600, -500, -300, { R: 420 }), cluster('b', 420, 800, 400)];
  const [x0, y0, x1, y1] = computeBounds(list, true);
  assert.ok(x0 <= -500 - 600 * STAIN_HALF_FACTOR);
  assert.ok(y0 <= -300 - 600 * LABEL_TOP_FACTOR);
  assert.ok(x1 >= 800 + 420 * STAIN_HALF_FACTOR);
  assert.ok(y1 >= 400 + 420 * STAIN_HALF_FACTOR);
  assert.deepEqual(computeBounds([]), [-300, -200, 300, 200], 'sin proyectos también hay lienzo');
});

test('clampCameraViewport llega a los bordes de cerca y se queda en el centro de lejos', () => {
  const wb = [-1000, -800, 1000, 1200];
  assert.deepEqual(clampCameraViewport(2000, 2000, wb, 1000, 600, 1), [500, 900]);
  assert.deepEqual(clampCameraViewport(-2000, -2000, wb, 1000, 600, 1), [-500, -500]);
  for (const v of [[900, -900], [5000, 5000], [-5000, -5000]]) assert.deepEqual(clampCameraViewport(...v, wb, 1000, 600, 0.2), [0, 200]);
});

// Las tres reglas de la cámara: al máximo alejamiento no se deriva, de cerca se llega a esos mismos 4 bordes y cualquier proyecto se puede centrar
function assertCamera(list, vw, vh, name, focus = false) {
  const { panBounds: pan, minZoom } = computeCanvasBounds(list, computeBounds(list), vw, vh);
  const eps = 1e-6 * Math.max(1, ...pan.map(Math.abs));
  assert.ok(minZoom >= ABS_MIN_ZOOM && minZoom <= MAX_ZOOM && pan.every(Number.isFinite), `${name}: límites finitos`);
  if (minZoom > ABS_MIN_ZOOM) {
    const wb = computeBounds(list);
    assert.ok(pan[0] <= wb[0] && pan[1] <= wb[1] && pan[2] >= wb[2] && pan[3] >= wb[3], `${name}: al alejar del todo se ve todo`);
  }
  const mid = [(pan[0] + pan[2]) / 2, (pan[1] + pan[3]) / 2], far = clampCameraViewport(1e9, -1e9, pan, vw, vh, minZoom);
  assert.ok(Math.abs(far[0] - mid[0]) < eps && Math.abs(far[1] - mid[1]) < eps, `${name}: sin deriva al alejar del todo`);
  for (const mult of [1.5, 3, 8]) {
    const z = minZoom * mult, hw = vw / (2 * z), hh = vh / (2 * z);
    const a = clampCameraViewport(-1e9, -1e9, pan, vw, vh, z), b = clampCameraViewport(1e9, 1e9, pan, vw, vh, z);
    [a[0] - hw, a[1] - hh, b[0] + hw, b[1] + hh].forEach((v, i) => assert.ok(Math.abs(v - pan[i]) < eps, `${name}: borde ${i} a ${mult}x`));
  }
  if (focus) for (const c of list) {
    const cb = computeBounds([c]), z = Math.max(minZoom, computeFitZoom(cb, vw, vh)), x = (cb[0] + cb[2]) / 2, y = (cb[1] + cb[3]) / 2;
    const [px, py] = clampCameraViewport(x, y, pan, vw, vh, z);
    assert.ok(Math.abs(px - x) < 1e-2 && Math.abs(py - y) < 1e-2, `${name}: ${c.key} no se puede centrar`);
  }
}

test('computeCanvasBounds: mismos 4 bordes con cualquier zoom y cada proyecto centrable', () => {
  assertCamera([cluster('forest', 2369, -6253, -4376), cluster('portfolio', 2644, 6326, -6470), cluster('canvas', 5747, 3786, 10370)], 1150, 730, 'real', true);
  const r = rngf(7);
  for (let k = 0; k < 120; k++) {
    const list = Array.from({ length: 1 + Math.floor(r.R() * 14) }, (_, i) => cluster(`r${i}`, r.U(120, 6000), r.U(-9000, 9000), r.U(-9000, 9000)));
    resolveOverlaps(list);
    for (const c of list) { c.x = c.tx; c.y = c.ty; }
    assertCamera(list, r.U(260, 3800), r.U(260, 2100), `al azar ${k}`);
  }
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
  assert.deepEqual(styles(list), { a: [0, 0], b: [1, 1], c: [2, 2], d: [3, 3], e: [0, 4] });
  // Al recargar mandan los guardados, y los nuevos siguen el turno aunque falte alguno de los viejos
  const saved = { [`${STYLE_PREFIX}dir:/b`]: [1, 1], [`${STYLE_PREFIX}dir:/d`]: [3, 3] };
  const next = [{ key: 'dir:/b', firstSeen: 200 }, { key: 'dir:/f', firstSeen: 600 }, { key: 'dir:/d', firstSeen: 400 }];
  assert.equal(assignClusterStyles(next, saved), true);
  assert.deepEqual(styles(next), { b: [1, 1], d: [3, 3], f: [0, 4] });
  assert.equal(assignClusterStyles(next, saved), false, 'nada nuevo que guardar');
});

test('clusterToneShift es fijo por proyecto, queda en ±5 % y va en los dos sentidos', () => {
  const keys = Array.from({ length: 40 }, (_, i) => `dir:/proyecto-${i}`), shifts = keys.map(clusterToneShift);
  assert.deepEqual(shifts, keys.map(clusterToneShift));
  assert.ok(shifts.every((v) => Math.abs(v) <= CLUSTER_TONE_SHIFT_MAX) && CLUSTER_TONE_SHIFT_MAX === 0.05);
  assert.ok(shifts.some((v) => v < -0.01) && shifts.some((v) => v > 0.01));
  assert.ok(new Set(shifts.map((v) => v.toFixed(4))).size > 10);
});

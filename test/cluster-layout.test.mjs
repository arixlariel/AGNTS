import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLUSTER_GAP,
  STAIN_HALF_FACTOR,
  LABEL_TOP_FACTOR,
  placeNewCluster,
  resolveOverlaps,
  compactClusters,
  findOverlaps,
  computeBounds,
  computeCanvasBounds,
  computeCenterBounds,
  buildSilhouetteProfile,
  computeLabelAnchor,
  resolveLabelCollisions,
  clampCameraCenter,
  clampCameraViewport,
  computeFitZoom,
  ABS_MIN_ZOOM,
  STYLE_PREFIX,
  assignClusterStyles,
  CLUSTER_TONE_SHIFT_MAX,
  clusterToneShift,
} from '../public/cluster-layout.js';
import {
  buildEDT,
  itemMargin,
  pairClearance,
  isLayoutValid,
  solveClusterItems,
  solveGardenItems,
  gardenClumpMargin,
  gardenPairClearance,
  gardenFootprint,
  extractSilhouetteContour,
  gardenHillY,
  GARDEN_BASE_Y,
  SIL_SIZE,
  SIL_ALPHA_THR,
} from '../public/item-layout.js';

function makeOffsetBlob(N, cx, cy, rx, ry) {
  const alpha = new Uint8Array(N * N);
  const cell = SIL_SIZE / N;
  for (let y = 0; y < N; y++) {
    const py = (y + 0.5) * cell - SIL_SIZE / 2;
    for (let x = 0; x < N; x++) {
      const px = (x + 0.5) * cell - SIL_SIZE / 2;
      const d = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2;
      if (d <= 1) alpha[y * N + x] = 255;
    }
  }
  return alpha;
}

function makePeanutMask(N) {
  const alpha = new Uint8Array(N * N);
  const cell = SIL_SIZE / N;
  for (let y = 0; y < N; y++) {
    const py = (y + 0.5) * cell - SIL_SIZE / 2;
    for (let x = 0; x < N; x++) {
      const px = (x + 0.5) * cell - SIL_SIZE / 2;
      const d1 = Math.hypot(px + 0.42, py + 0.22);
      const d2 = Math.hypot(px - 0.38, py - 0.24);
      if (d1 <= 0.68 || d2 <= 0.72) alpha[y * N + x] = 255;
    }
  }
  return alpha;
}

function makeConcaveCShape(N) {
  const alpha = new Uint8Array(N * N);
  const cell = SIL_SIZE / N;
  for (let y = 0; y < N; y++) {
    const py = (y + 0.5) * cell - SIL_SIZE / 2;
    for (let x = 0; x < N; x++) {
      const px = (x + 0.5) * cell - SIL_SIZE / 2;
      const inOuter = Math.hypot(px, py) <= 1.05;
      const inNotch = Math.hypot(px - 0.68, py) <= 0.58;
      if (inOuter && !inNotch) alpha[y * N + x] = 255;
    }
  }
  return alpha;
}

test('placeNewCluster coloca 12 clusters de tamaños variados sin solapes', () => {
  const placed = [];
  const radii = [420, 380, 650, 420, 900, 420, 520, 380, 760, 420, 610, 480];
  for (let i = 0; i < radii.length; i++) {
    const c = { key: `dir:/p/${i}`, Rt: radii[i], R: radii[i], x: 0, y: 0, tx: 0, ty: 0, placed: false };
    const [px, py] = placeNewCluster(c, placed, CLUSTER_GAP);
    c.x = c.tx = px;
    c.y = c.ty = py;
    c.placed = true;
    placed.push(c);
  }
  assert.deepEqual(findOverlaps(placed, CLUSTER_GAP), []);
});

test('resolveOverlaps separa clusters anclados inicialmente superpuestos', () => {
  const clusters = [
    { key: 'dir:/a', Rt: 500, R: 500, x: 0, y: 0, tx: 0, ty: 0, placed: true, anchored: true },
    { key: 'dir:/b', Rt: 450, R: 450, x: 40, y: 20, tx: 40, ty: 20, placed: true, anchored: true },
    { key: 'dir:/c', Rt: 420, R: 420, x: 0, y: 0, tx: 0, ty: 0, placed: true, anchored: true },
  ];
  const res = resolveOverlaps(clusters, CLUSTER_GAP);
  assert.equal(res.moved, true);
  assert.deepEqual(findOverlaps(clusters, CLUSTER_GAP), []);
});

test('cuando un cluster crece empuja a los vecinos y mantiene separación', () => {
  const clusters = [];
  for (let i = 0; i < 5; i++) {
    const c = { key: `dir:/g/${i}`, Rt: 420, R: 420, x: 0, y: 0, tx: 0, ty: 0, placed: false, anchored: true };
    const [px, py] = placeNewCluster(c, clusters, CLUSTER_GAP);
    c.x = c.tx = px;
    c.y = c.ty = py;
    c.placed = true;
    clusters.push(c);
  }
  const orig = clusters[0].tx;
  // Simulate adding many items to cluster 0
  clusters[0].Rt = 1400;
  resolveOverlaps(clusters, CLUSTER_GAP);
  assert.deepEqual(findOverlaps(clusters, CLUSTER_GAP), []);
  // Cluster 0 stays closer to its anchor than unanchored neighbors, and bounds grow
  assert.ok(Math.abs(clusters[0].tx - orig) < 1000);
});

test('computeBounds abarca todos los clusters con margen de mancha y etiqueta', () => {
  const clusters = [
    { key: 'a', Rt: 600, R: 420, x: -500, y: -300, tx: -500, ty: -300 },
    { key: 'b', Rt: 420, R: 420, x: 800, y: 400, tx: 800, ty: 400 },
  ];
  const [x0, y0, x1, y1] = computeBounds(clusters, 80, true);
  assert.ok(x0 <= -500 - 600 * STAIN_HALF_FACTOR - 80 + 0.01);
  assert.ok(y0 <= -300 - 600 * LABEL_TOP_FACTOR - 80 + 0.01);
  assert.ok(x1 >= 800 + 420 * STAIN_HALF_FACTOR + 80 - 0.01);
  assert.ok(y1 >= 400 + 420 * STAIN_HALF_FACTOR + 80 - 0.01);
});

test('solveClusterItems keeps items inside offset, peanut, and concave masks with clearance', () => {
  const masks = [
    ['offset', makeOffsetBlob(128, 0.26, 0.19, 0.78, 0.92)],
    ['peanut', makePeanutMask(128)],
    ['concave', makeConcaveCShape(128)],
  ];
  for (const [name, alpha] of masks) {
    const edt = buildEDT(alpha, 128, SIL_SIZE, SIL_ALPHA_THR);
    for (const count of [1, 2, 3, 5, 8, 13, 20]) {
      const items = Array.from({ length: count }, (_, i) => ({
        id: `${name}:${i}`,
        u: i % 5 === 4 ? 96 : i % 7 === 6 ? 58 : 150,
      }));
      const res = solveClusterItems({ edt, items, key: `${name}:${count}`, minRt: 480 });
      assert.equal(res.positions.size, count, `${name} n=${count} count`);
      const P = items.map((it) => res.positions.get(it.id));
      const U = items.map((it) => it.u / res.Rt);
      assert.equal(isLayoutValid(edt, P, U), true, `${name} n=${count} must satisfy mask & separation`);
      for (let i = 0; i < count; i++) {
        assert.ok(itemMargin(edt, P[i][0], P[i][1], U[i]) >= -1e-4, `${name} n=${count} item ${i} outside`);
        for (let j = i + 1; j < count; j++) {
          assert.ok(pairClearance(P[i][0], P[i][1], U[i], P[j][0], P[j][1], U[j]) >= 0.999, `${name} n=${count} pair ${i}-${j} overlap`);
        }
      }
    }
  }
});

test('solveClusterItems is deterministic, rejects stale invalid anchors, and supports incremental adds', () => {
  const edt = buildEDT(makePeanutMask(128), 128, SIL_SIZE, SIL_ALPHA_THR);
  const items = Array.from({ length: 6 }, (_, i) => ({ id: `det:${i}`, u: 150 }));
  const r1 = solveClusterItems({ edt, items, key: 'det-key', minRt: 480 });
  const r2 = solveClusterItems({ edt, items, key: 'det-key', minRt: 480 });
  assert.equal(r1.Rt, r2.Rt);
  assert.deepEqual([...r1.positions.entries()], [...r2.positions.entries()]);

  // Corrupt saved position outside the mask must be rejected and re-solved cleanly.
  const badSaved = new Map(r1.positions);
  badSaved.set('det:0', [1.45, -1.45]);
  const rFixed = solveClusterItems({ edt, items, key: 'det-key', minRt: 480, prevRt: r1.Rt, savedPositions: badSaved });
  const P = items.map((it) => rFixed.positions.get(it.id));
  const U = items.map((it) => it.u / rFixed.Rt);
  assert.equal(isLayoutValid(edt, P, U), true);
  assert.equal(rFixed.incremental, false);

  // Adding a new item with plenty of space keeps layout valid (and keeps existing positions when incremental succeeds).
  const plus = items.concat([{ id: 'det:6', u: 96 }]);
  const rInc = solveClusterItems({ edt, items: plus, key: 'det-key', minRt: 480, prevRt: r1.Rt, savedPositions: r1.positions });
  const P2 = plus.map((it) => rInc.positions.get(it.id));
  const U2 = plus.map((it) => it.u / rInc.Rt);
  assert.equal(isLayoutValid(edt, P2, U2), true);
  if (rInc.incremental) {
    assert.deepEqual(rInc.positions.get('det:0'), r1.positions.get('det:0'));
  }
});

test('solveClusterItems covers both lobes on a peanut mask instead of hugging center', () => {
  const edt = buildEDT(makePeanutMask(128), 128, SIL_SIZE, SIL_ALPHA_THR);
  const items = Array.from({ length: 10 }, (_, i) => ({ id: `lobe:${i}`, u: 150 }));
  const res = solveClusterItems({ edt, items, key: 'peanut-spread', minRt: 480 });
  const xs = [...res.positions.values()].map((p) => p[0]);
  assert.ok(xs.some((x) => x < -0.35), 'expected items in left lobe');
  assert.ok(xs.some((x) => x > 0.35), 'expected items in right lobe');
});

test('buildEDT produces finite exact distances even on full-row interior masks', () => {
  const N = 64;
  const alpha = new Uint8Array(N * N);
  alpha.fill(255);
  const edt = buildEDT(alpha, N, SIL_SIZE, SIL_ALPHA_THR);
  assert.ok(Number.isFinite(edt.maxD) && edt.maxD > 1.3 && edt.maxD < 1.55);
  for (let i = 0; i < edt.dist.length; i++) assert.ok(Number.isFinite(edt.dist[i]));
});

test('computeLabelAnchor hugs actual silhouette top across zoom in and zoom out', () => {
  const N = 128;
  // Blob shifted down-right whose actual top edge is around y = -0.35 (well below -1.24).
  const alpha = makeOffsetBlob(N, 0.35, 0.25, 0.55, 0.6);
  const profile = buildSilhouetteProfile(alpha, N, SIL_SIZE, 96);
  assert.ok(profile.minTopY > -0.42 && profile.minTopY < -0.28, `unexpected minTopY ${profile.minTopY}`);
  assert.ok(profile.upperX > 0.15, `expected label x shifted toward lobe, got ${profile.upperX}`);

  const R = 600;
  for (const zoom of [0.15, 0.35, 0.8, 1.5, 2.5]) {
    const fs = Math.max(13 / zoom, Math.min(R * 0.21, Math.min(Math.max(R * 0.145, 13 / zoom), 46 / zoom)));
    const subFs = Math.max(9 / zoom, fs * 0.4);
    const res = computeLabelAnchor({ profile, cx: 100, cy: 200, R, labelW: fs * 3.4, fs, subFs, zoom });
    const subBottomWorld = res.ly + fs * 0.85 + subFs * 0.55;
    const contourYWorld = 200 + res.edgeYNorm * R;
    const gapWorld = contourYWorld - subBottomWorld;
    const gapPx = gapWorld * zoom;
    assert.ok(Math.abs(res.lx - (100 + profile.upperX * R)) < 1e-6);
    assert.ok(gapWorld > 0, `zoom=${zoom}: label must stay above silhouette`);
    assert.ok(gapPx <= 24, `zoom=${zoom}: screen gap too large (${gapPx.toFixed(1)}px)`);
    assert.ok(gapPx >= 4, `zoom=${zoom}: screen gap too tight (${gapPx.toFixed(1)}px)`);
  }
});

test('clampCameraCenter allows centering every cluster and forbids pushing edge clusters past screen center', () => {
  const clusters = [
    { key: 'left', x: -1200, y: -600, R: 600 },
    { key: 'portfolio', x: 1400, y: -500, R: 580 },
    { key: 'bottom', x: 100, y: 900, R: 700 },
  ];
  const cb = computeCenterBounds(clusters);
  assert.deepEqual(cb, [-1200, -600, 1400, 900]);

  // Every cluster center is reachable verbatim (can sit at exact visible center sx, sy).
  for (const c of clusters) {
    assert.deepEqual(clampCameraCenter(c.x, c.y, cb), [c.x, c.y]);
  }

  // Trying to pan further right so Portfolio would slide toward the left edge is clamped at Portfolio's center.
  const [rightClampedX, topClampedY] = clampCameraCenter(1400 + 800, -500 - 900, cb);
  assert.equal(rightClampedX, 1400);
  assert.equal(topClampedY, -600);

  // Verify in screen space: with sidebar inset L=250, R=40, W=1280 -> visible center sx = 745.
  // Portfolio's rendered screen X must never drop below sx when clamped.
  const sx = 250 + (1280 - 250 - 40) / 2;
  for (const zoom of [0.25, 0.5, 1.0, 2.0]) {
    const [ncx] = clampCameraCenter(1400 + 5000, -500, cb);
    const camX = sx - ncx * zoom;
    const portfolioScreenX = 1400 * zoom + camX;
    assert.ok(portfolioScreenX >= sx - 1e-6, `zoom=${zoom}: Portfolio slipped left of center (${portfolioScreenX})`);
  }

  // Single cluster stays locked to its exact center.
  const single = computeCenterBounds([{ key: 'only', x: 300, y: -200, R: 500 }]);
  assert.deepEqual(clampCameraCenter(9999, -9999, single), [300, -200]);
});

test('clampCameraViewport allows panning edge-to-edge when zoomed in and centers cleanly without Narnia when zoomed out', () => {
  const wb = [-1000, -800, 1000, 1200]; // width=2000, height=2000, center=(0, 200)
  const vw = 1000, vh = 600;

  // Zoomed in (z=1): halfW=500, halfH=300 -> center can travel in [-500, 500] x [-500, 900].
  const [xMax, yMax] = clampCameraViewport(2000, 2000, wb, vw, vh, 1);
  assert.equal(xMax, 500);
  assert.equal(yMax, 900);
  assert.equal(yMax + vh / 2, wb[3]); // bottom edge of viewport aligns exactly with bottom edge of canvas

  const [xMin, yMin] = clampCameraViewport(-2000, -2000, wb, vw, vh, 1);
  assert.equal(xMin, -500);
  assert.equal(yMin, -500);
  assert.equal(yMin - vh / 2, wb[1]); // top edge of viewport aligns exactly with top edge of canvas

  // Zoomed far out (z=0.2): viewport (5000x3000) is larger than world (2000x2000) -> locks cleanly to world center (0, 200), zero Narnia drift.
  assert.deepEqual(clampCameraViewport(900, -900, wb, vw, vh, 0.2), [0, 200]);
  assert.deepEqual(clampCameraViewport(5000, 5000, wb, vw, vh, 0.2), [0, 200]);
  assert.deepEqual(clampCameraViewport(-5000, -5000, wb, vw, vh, 0.2), [0, 200]);
});

test('computeCanvasBounds guarantees 4-edge zoom consistency, zero Narnia at minZoom, and dead-center focus for edge clusters', () => {
  const clusters = [
    { key: 'forest', x: -6253, y: -4376, R: 2369, Rt: 2369 },
    { key: 'portfolio', x: 6326, y: -6470, R: 2644, Rt: 2644 },
    { key: 'canvas', x: 3786, y: 10370, R: 5747, Rt: 5747 },
  ];
  const vw = 1150, vh = 730;
  const wb = computeBounds(clusters, CLUSTER_GAP * 0.55);
  const { panBounds, minZoom } = computeCanvasBounds(clusters, wb, vw, vh, CLUSTER_GAP * 0.55);
  assert.ok(minZoom >= ABS_MIN_ZOOM && minZoom < 0.03);

  // At minZoom, viewport covers panBounds edge-to-edge and camera cannot drift into Narnia.
  const cxMid = (panBounds[0] + panBounds[2]) * 0.5;
  const cyMid = (panBounds[1] + panBounds[3]) * 0.5;
  const [atMinX, atMinY] = clampCameraViewport(1e6, -1e6, panBounds, vw, vh, minZoom);
  assert.ok(Math.abs(atMinX - cxMid) < 1e-3);
  assert.ok(Math.abs(atMinY - cyMid) < 1e-3);

  // At ANY zoom in (2x, 5x, 12x), panning to extremes reaches the EXACT 4 edges visible at minZoom!
  for (const mult of [1.5, 3, 8]) {
    const z = minZoom * mult;
    const halfW = vw / (2 * z), halfH = vh / (2 * z);
    const [lx, ty] = clampCameraViewport(-1e7, -1e7, panBounds, vw, vh, z);
    const [rx, by] = clampCameraViewport(1e7, 1e7, panBounds, vw, vh, z);
    assert.ok(Math.abs((lx - halfW) - panBounds[0]) < 1e-3, `mult=${mult} left edge`);
    assert.ok(Math.abs((rx + halfW) - panBounds[2]) < 1e-3, `mult=${mult} right edge`);
    assert.ok(Math.abs((ty - halfH) - panBounds[1]) < 1e-3, `mult=${mult} top edge`);
    assert.ok(Math.abs((by + halfH) - panBounds[3]) < 1e-3, `mult=${mult} bottom edge`);
  }

  // Focusing any corner cluster (Portfolio, Agent Forest) stays dead-center without getting clamped into a corner.
  for (const c of clusters) {
    const cb = computeBounds([c], CLUSTER_GAP * 0.55);
    const zf = computeFitZoom(cb, vw, vh);
    const fcx = (cb[0] + cb[2]) * 0.5, fcy = (cb[1] + cb[3]) * 0.5;
    const [clx, cly] = clampCameraViewport(fcx, fcy, panBounds, vw, vh, zf);
    assert.ok(Math.abs(clx - fcx) < 1e-2, `${c.key} focus X drifted`);
    assert.ok(Math.abs(cly - fcy) < 1e-2, `${c.key} focus Y drifted`);
  }
});

test('resolveLabelCollisions prevents overlapping cluster labels while keeping non-overlapping labels intact', () => {
  const labels = [
    { lx: 100, ly: 200, labelW: 240, fs: 24, subFs: 10 },
    { lx: 120, ly: 205, labelW: 220, fs: 24, subFs: 10 },
    { lx: 900, ly: 200, labelW: 180, fs: 24, subFs: 10 },
  ];
  resolveLabelCollisions(labels, 1);
  // Third label far away stays untouched.
  assert.equal(labels[2].ly, 200);
  // First two labels no longer overlap vertically.
  assert.ok(Math.abs(labels[0].ly - labels[1].ly) >= 34, `expected separated labels, got ${labels[0].ly} vs ${labels[1].ly}`);
});

test('solveGardenItems keeps all flower clumps below hill crest, strictly inside stain, and non-overlapping', () => {
  const masks = [
    ['offset', makeOffsetBlob(128, 0.12, 0.14, 0.92, 0.95)],
    ['peanut', makePeanutMask(128)],
  ];
  for (const [name, alpha] of masks) {
    const edt = buildEDT(alpha, 128, SIL_SIZE, SIL_ALPHA_THR);
    for (const count of [1, 3, 8, 20, 48]) {
      const items = Array.from({ length: count }, (_, i) => ({
        id: `g:${name}:${i}`,
        u: i % 5 === 4 ? 96 : 150,
        g: 0.4 + (i % 5) * 0.14,
        heightMul: 1.05,
        ltX: ((i % 7) - 3) * 0.2,
      }));
      const res = solveGardenItems({ edt, items, key: `${name}:${count}`, Rt: 1200 + count * 165, scale: 1.28 });
      assert.equal(res.ok, true, `${name} n=${count} failed to solve`);
      assert.equal(res.positions.size, count);
      const pts = items.map((it) => {
        const p = res.positions.get(it.id);
        return [p[0], p[1] + GARDEN_BASE_Y];
      });
      for (let i = 0; i < count; i++) {
        const fp = gardenFootprint(items[i], res.Rt, 1.28);
        assert.ok(pts[i][1] >= gardenHillY(pts[i][0]) + fp.hillClear - 1e-3, `${name} n=${count} item ${i} floated on hill`);
        assert.ok(gardenClumpMargin(edt, pts[i][0], pts[i][1], fp) >= -1e-3, `${name} n=${count} item ${i} outside stain`);
        for (let j = i + 1; j < count; j++) {
          const fpj = gardenFootprint(items[j], res.Rt, 1.28);
          assert.ok(gardenPairClearance(pts[i][0], pts[i][1], fp, pts[j][0], pts[j][1], fpj) >= 0.99, `${name} n=${count} overlap ${i}-${j}`);
        }
      }
    }
  }
});

test('extractSilhouetteContour returns smooth closed perimeter enclosing blob', () => {
  const alpha = makeOffsetBlob(96, 0.1, -0.05, 0.8, 0.7);
  const pts = extractSilhouetteContour(alpha, 96, SIL_SIZE, 36, 72);
  assert.equal(pts.length, 72);
  assert.ok(pts.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.hypot(x - 0.1, y + 0.05) > 0.55));
});

test('assignClusterStyles assigns rotating styles 0..3 by creation order and persists existing ones', () => {
  const clusters = [
    { key: 'dir:/d', firstSeen: 400 },
    { key: 'dir:/a', firstSeen: 100 },
    { key: 'dir:/c', firstSeen: 300 },
    { key: 'dir:/b', firstSeen: 200 },
    { key: 'dir:/e', firstSeen: 500 },
  ];
  assert.equal(assignClusterStyles(clusters, {}), true);
  const byKey = new Map(clusters.map((c) => [c.key, [c.style, c.styleSeq]]));
  assert.deepEqual(byKey.get('dir:/a'), [0, 0]); // Tinta
  assert.deepEqual(byKey.get('dir:/b'), [1, 1]); // Arrecife
  assert.deepEqual(byKey.get('dir:/c'), [2, 2]); // Jardín
  assert.deepEqual(byKey.get('dir:/d'), [3, 3]); // Sistema solar
  assert.deepEqual(byKey.get('dir:/e'), [0, 4]); // wraps back to Tinta

  // Reload preserves saved styles and continues rotation for new projects even if an older one vanished.
  const saved = {
    [STYLE_PREFIX + 'dir:/b']: [1, 1],
    [STYLE_PREFIX + 'dir:/d']: [3, 3],
  };
  const next = [
    { key: 'dir:/b', firstSeen: 200 },
    { key: 'dir:/f', firstSeen: 600 },
    { key: 'dir:/d', firstSeen: 400 },
  ];
  assert.equal(assignClusterStyles(next, saved), true);
  const nextByKey = new Map(next.map((c) => [c.key, [c.style, c.styleSeq]]));
  assert.deepEqual(nextByKey.get('dir:/b'), [1, 1]);
  assert.deepEqual(nextByKey.get('dir:/d'), [3, 3]);
  assert.deepEqual(nextByKey.get('dir:/f'), [0, 4]);
});

test('compactClusters acerca clusters grandes aislados hacia CLUSTER_GAP sin solapes ni mover el núcleo anclado', () => {
  const clusters = [
    { key: 'dir:/tools', Rt: 1986, R: 1986, x: 1024.2, y: 340.2, tx: 1024.2, ty: 340.2, placed: true, anchored: true },
    { key: 'dir:/flags', Rt: 1015, R: 1015, x: -554.8, y: -4183.7, tx: -554.8, ty: -4183.7, placed: true, anchored: true },
    { key: 'dir:/bue', Rt: 1003, R: 1003, x: -3852.7, y: -49.3, tx: -3852.7, ty: -49.3, placed: true, anchored: true },
    { key: 'dir:/desactiva', Rt: 1047, R: 1047, x: -2871.3, y: 3214.5, tx: -2871.3, ty: 3214.5, placed: true, anchored: true },
    { key: 'dir:/forest', Rt: 2069, R: 2069, x: -5918.9, y: -4557.7, tx: -5918.9, ty: -4557.7, placed: true, anchored: true },
    { key: 'dir:/portfolio', Rt: 2885, R: 2885, x: 6540.8, y: -7241.8, tx: 6540.8, ty: -7241.8, placed: true, anchored: true },
    { key: 'dir:/canvas', Rt: 4112, R: 4112, x: 3132.6, y: 11713.5, tx: 3132.6, ty: 11713.5, placed: true, anchored: true },
  ];
  const coreBefore = clusters.slice(0, 5).map((c) => [c.tx, c.ty]);
  const res = compactClusters(clusters, CLUSTER_GAP);
  assert.equal(res.moved, true);
  assert.deepEqual(findOverlaps(clusters, CLUSTER_GAP), []);

  // Core clusters already near CLUSTER_GAP remain anchored verbatim.
  assert.deepEqual(clusters.slice(0, 5).map((c) => [c.tx, c.ty]), coreBefore);

  // Isolated large clusters close their excess gap to ~CLUSTER_GAP.
  for (const idx of [5, 6]) {
    const a = clusters[idx];
    let minGap = Infinity;
    for (let j = 0; j < clusters.length; j++) {
      if (j === idx) continue;
      const b = clusters[j];
      const g = Math.hypot(b.tx - a.tx, b.ty - a.ty) - (a.Rt + b.Rt) * STAIN_HALF_FACTOR;
      if (g < minGap) minGap = g;
    }
    assert.ok(minGap >= CLUSTER_GAP - 1 && minGap <= CLUSTER_GAP + 2, `${a.key} edge gap=${minGap.toFixed(1)}`);
  }

  // Idempotent on second call.
  const res2 = compactClusters(clusters, CLUSTER_GAP);
  assert.equal(res2.moved, false);
});

test('compactClusters es general y determinista para nuevos clusters de cualquier tamaño', () => {
  const mk = () => [
    { key: 'dir:/core', Rt: 800, R: 800, x: 0, y: 0, tx: 0, ty: 0, placed: true, anchored: true },
    { key: 'dir:/new-small', Rt: 500, R: 500, x: 4500, y: 200, tx: 4500, ty: 200, placed: true, anchored: false },
    { key: 'dir:/new-large', Rt: 2600, R: 2600, x: -7500, y: 5000, tx: -7500, ty: 5000, placed: true, anchored: false },
  ];
  const a = mk();
  const b = mk().reverse();
  compactClusters(a, CLUSTER_GAP);
  compactClusters(b, CLUSTER_GAP);
  assert.deepEqual(findOverlaps(a, CLUSTER_GAP), []);
  assert.deepEqual(findOverlaps(b, CLUSTER_GAP), []);
  // Anchored core stays put.
  assert.deepEqual([a[0].tx, a[0].ty], [0, 0]);
  // Order-independent deterministic result.
  const byKey = (arr) => arr.slice().sort((x, y) => (x.key < y.key ? -1 : 1)).map((c) => [c.key, c.tx, c.ty]);
  assert.deepEqual(byKey(a), byKey(b));
});

test('placeNewCluster no colapsa en fila horizontal con muchos clusters y tamaños grandes', () => {
  const clusters = [
    { key: 'dir:/tools', Rt: 1767, R: 1767, x: 159.8, y: -784.1, tx: 159.8, ty: -784.1, placed: true, anchored: true },
    { key: 'dir:/flags', Rt: 837, R: 837, x: 4147.6, y: 456.2, tx: 4147.6, ty: 456.2, placed: true, anchored: true },
    { key: 'dir:/bue', Rt: 828, R: 828, x: -4676, y: 1083.3, tx: -4676, ty: 1083.3, placed: true, anchored: true },
    { key: 'dir:/desactiva', Rt: 806, R: 806, x: -2740, y: 2926, tx: -2740, ty: 2926, placed: true, anchored: true },
    { key: 'dir:/forest', Rt: 2369, R: 2369, x: -6253, y: -4376.1, tx: -6253, ty: -4376.1, placed: true, anchored: true },
    { key: 'dir:/portfolio', Rt: 2644, R: 2644, x: 6325.7, y: -6470, tx: 6325.7, ty: -6470, placed: true, anchored: true },
    { key: 'dir:/canvas', Rt: 4759, R: 4759, x: 3183.9, y: 9387, tx: 3183.9, ty: 9387, placed: true, anchored: true },
  ];
  const added = [];
  for (let i = 1; i <= 25; i++) {
    const r = i === 17 ? 4200 : 480;
    const c = { key: `dir:__debug__/fake-${i}`, Rt: r, R: r, x: 0, y: 0, tx: 0, ty: 0, placed: false, anchored: false };
    const [px, py] = placeNewCluster(c, clusters, CLUSTER_GAP);
    c.x = c.tx = px;
    c.y = c.ty = py;
    c.placed = true;
    clusters.push(c);
    added.push(c);
    resolveOverlaps(clusters, CLUSTER_GAP);
    compactClusters(clusters, CLUSTER_GAP);
  }
  assert.deepEqual(findOverlaps(clusters, CLUSTER_GAP), []);
  // Late additions must still spread across Y, not collapse onto the y=0 fallback row.
  const late = added.slice(14);
  const ys = late.map((c) => c.ty);
  const ySpan = Math.max(...ys) - Math.min(...ys);
  assert.ok(ySpan > 3000, `expected 2D vertical spread for late clusters, got ySpan=${ySpan.toFixed(1)}`);
  const onZeroLine = late.filter((c) => Math.abs(c.ty) < 1).length;
  assert.equal(onZeroLine, 0, `expected no clusters collapsed to y=0, got ${onZeroLine}`);
});

test('clusterToneShift es determinista, está acotado a ±5% y varía en ambos sentidos', () => {
  assert.equal(CLUSTER_TONE_SHIFT_MAX, 0.05);
  const keys = Array.from({ length: 40 }, (_, i) => `dir:/proyecto-${i}`);
  const vals = keys.map((k) => clusterToneShift(k));
  assert.deepEqual(vals, keys.map((k) => clusterToneShift(k)));
  assert.ok(vals.every((v) => v >= -CLUSTER_TONE_SHIFT_MAX && v <= CLUSTER_TONE_SHIFT_MAX));
  assert.ok(vals.some((v) => v < -0.01), 'expected darker cluster tones');
  assert.ok(vals.some((v) => v > 0.01), 'expected lighter cluster tones');
  assert.equal(new Set(vals.map((v) => v.toFixed(4))).size > 10, true);
});

test('placeNewCluster centra la espiral en el layout existente aunque esté lejos de (0,0)', () => {
  const clusters = [
    { key: 'dir:/portfolio', Rt: 6197, R: 6197, x: 20053.9, y: -42438.5, tx: 20053.9, ty: -42438.5, placed: true, anchored: true },
    { key: 'dir:/forest', Rt: 5515, R: 5515, x: 5421.2, y: -31459.5, tx: 5421.2, ty: -31459.5, placed: true, anchored: true },
    { key: 'dir:/canvas', Rt: 9473, R: 9473, x: 26624.9, y: -18868.5, tx: 26624.9, ty: -18868.5, placed: true, anchored: true },
    { key: 'dir:/tools', Rt: 5635, R: 5635, x: 412.7, y: -3589.9, tx: 412.7, ty: -3589.9, placed: true, anchored: true },
    { key: 'dir:/flags', Rt: 4152, R: 4152, x: -4293.8, y: -18158.4, tx: -4293.8, ty: -18158.4, placed: true, anchored: true },
  ];
  const baseBounds = computeBounds(clusters, 0, true);
  const baseCx = (baseBounds[0] + baseBounds[2]) * 0.5;
  const baseCy = (baseBounds[1] + baseBounds[3]) * 0.5;
  const added = [];
  for (const [name, r] of [['bj', 993], ['campus', 915], ['badges', 988], ['ctfd', 881], ['gdgoc', 3151], ['game1', 2295], ['dr8p', 2329]]) {
    const c = { key: `dir:/${name}`, Rt: r, R: r, x: 0, y: 0, tx: 0, ty: 0, placed: false, anchored: false };
    const [px, py] = placeNewCluster(c, clusters, CLUSTER_GAP);
    c.x = c.tx = px;
    c.y = c.ty = py;
    c.placed = true;
    clusters.push(c);
    added.push(c);
    resolveOverlaps(clusters, CLUSTER_GAP);
    compactClusters(clusters, CLUSTER_GAP);
  }
  assert.deepEqual(findOverlaps(clusters, CLUSTER_GAP), []);
  // Must distribute across both sides of the existing center instead of queuing toward (0,0).
  assert.ok(added.some((c) => c.ty < baseCy), 'expected new clusters above existing center');
  assert.ok(added.some((c) => c.ty > baseCy), 'expected new clusters below existing center');
  const finalBounds = computeBounds(clusters, 0, true);
  const finalW = finalBounds[2] - finalBounds[0];
  const finalH = finalBounds[3] - finalBounds[1];
  const baseW = baseBounds[2] - baseBounds[0];
  const baseH = baseBounds[3] - baseBounds[1];
  assert.ok(finalW <= baseW * 1.15 && finalH <= baseH * 1.15, `expected compact expansion, got ${Math.round(finalW)}x${Math.round(finalH)} vs ${Math.round(baseW)}x${Math.round(baseH)}`);
});

test('gardenHillY queda acotada por debajo de GARDEN_BASE_Y', () => {
  for (let nx = -1.5; nx <= 1.5; nx += 0.05) {
    const y = gardenHillY(nx);
    assert.ok(y >= 0.2 && y <= 0.36, `unexpected hillY(${nx.toFixed(2)})=${y.toFixed(3)}`);
    assert.ok(GARDEN_BASE_Y > y + 0.2, `GARDEN_BASE_Y must sit well below hill crest`);
  }
});

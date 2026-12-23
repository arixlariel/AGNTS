import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildEDT,
  sampleDist,
  solveSolarOrbits,
  solarOrbitPoint,
  SOLAR_MAX_RINGS,
  EDGE_MARGIN,
  SIL_SIZE,
  SIL_ALPHA_THR,
} from '../public/item-layout.js';

function makeMultiLobeBlob(N, lobes) {
  const alpha = new Uint8Array(N * N);
  const cell = SIL_SIZE / N;
  for (let y = 0; y < N; y++) {
    const py = (y + 0.5) * cell - SIL_SIZE / 2;
    for (let x = 0; x < N; x++) {
      const px = (x + 0.5) * cell - SIL_SIZE / 2;
      let inside = false;
      for (const [cx, cy, rx, ry] of lobes) {
        if (((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1) {
          inside = true;
          break;
        }
      }
      if (inside) alpha[y * N + x] = 255;
    }
  }
  return alpha;
}

function makeItems(n) {
  const sizes = [150, 96, 58, 58];
  return Array.from({ length: n }, (_, i) => ({
    id: `s-${i}`,
    u: sizes[i === 0 ? 0 : i < 3 ? 1 : i % 4],
    isMajor: i === 0 || i % 3 === 0,
  }));
}

test('solveSolarOrbits keeps planets and comet inside EDT with zero overlap across 1..12 items', () => {
  const silhouettes = [
    { name: 'single', lobes: [[0, 0, 1.05, 0.92]] },
    { name: 'dual', lobes: [[-0.28, -0.08, 0.88, 0.80], [0.28, 0.12, 0.86, 0.78]] },
    { name: 'triple-offset', lobes: [[-0.36, -0.18, 0.78, 0.74], [0.34, -0.10, 0.76, 0.72], [0.02, 0.28, 0.82, 0.70]] },
    { name: 'elongated', lobes: [[-0.42, 0.0, 0.74, 0.62], [0.42, 0.0, 0.74, 0.62], [0.0, 0.0, 0.76, 0.62]] },
  ];

  for (const sil of silhouettes) {
    const edt = buildEDT(makeMultiLobeBlob(96, sil.lobes), 96, SIL_SIZE, SIL_ALPHA_THR);
    for (const n of [1, 2, 3, 5, 8, 12]) {
      const items = makeItems(n);
      const res = solveSolarOrbits({ edt, items, key: `test:${sil.name}:${n}`, Rt: 480 });
      assert.equal(res.orbits.size, n, `${sil.name} n=${n}: missing orbits`);
      assert.ok(res.ok, `${sil.name} n=${n}: expected valid non-overlapping layout (Rt=${res.Rt})`);
      assert.ok(res.tilt >= -0.28 && res.tilt <= -0.14, `${sil.name} n=${n}: tilt out of range ${res.tilt}`);

      const pts = [];
      for (const it of items) {
        const orb = res.orbits.get(it.id);
        assert.ok(orb, `missing orbit for ${it.id}`);
        assert.ok(orb.omega > 0 && orb.omega < 0.2, `unexpected omega ${orb.omega}`);
        const [px, py] = solarOrbitPoint(orb.sunX, orb.sunY, orb.rx, orb.ry, orb.tilt, orb.ang0);
        const distEdge = sampleDist(edt, px, py);
        assert.ok(distEdge >= orb.rNorm * 1.05 + EDGE_MARGIN * 0.55, `${sil.name} n=${n} ${it.id}: too close to edge (${distEdge})`);
        const distSun = Math.hypot(px - res.sunX, py - res.sunY);
        assert.ok(distSun >= res.sunR + orb.rNorm * 1.12, `${sil.name} n=${n} ${it.id}: too close to sun (${distSun} < ${res.sunR + orb.rNorm * 1.12})`);
        pts.push({ id: it.id, px, py, r: orb.rNorm });
      }

      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const d = Math.hypot(pts[j].px - pts[i].px, pts[j].py - pts[i].py);
          assert.ok(d >= (pts[i].r + pts[j].r) * 1.05, `${sil.name} n=${n}: overlap between ${pts[i].id} and ${pts[j].id}`);
        }
      }

      assert.ok(Array.isArray(res.comet) && res.comet.length === 3, `${sil.name} n=${n}: missing comet`);
      for (let k = 0; k <= 12; k++) {
        const f = k / 12, u = 1 - f;
        const cx = u * u * res.comet[0][0] + 2 * u * f * res.comet[1][0] + f * f * res.comet[2][0];
        const cy = u * u * res.comet[0][1] + 2 * u * f * res.comet[1][1] + f * f * res.comet[2][1];
        assert.ok(sampleDist(edt, cx, cy) >= EDGE_MARGIN, `${sil.name} n=${n}: comet point outside silhouette`);
      }
    }
  }
});

test('solveSolarOrbits is deterministic for identical inputs', () => {
  const edt = buildEDT(makeMultiLobeBlob(96, [[-0.2, 0, 0.9, 0.8], [0.2, 0.1, 0.9, 0.8]]), 96, SIL_SIZE, SIL_ALPHA_THR);
  const items = makeItems(8);
  const a = solveSolarOrbits({ edt, items, key: 'det-key', Rt: 480 });
  const b = solveSolarOrbits({ edt, items, key: 'det-key', Rt: 480 });
  assert.equal(a.Rt, b.Rt);
  assert.equal(a.tilt, b.tilt);
  assert.deepEqual(a.rings, b.rings);
  assert.deepEqual(a.comet, b.comet);
  for (const it of items) {
    assert.deepEqual(a.orbits.get(it.id), b.orbits.get(it.id));
  }
});

test('solveSolarOrbits gives each root its own orbit and shares parent orbit with children', () => {
  const edt = buildEDT(makeMultiLobeBlob(96, [[-0.22, 0, 0.9, 0.82], [0.22, 0.08, 0.9, 0.82]]), 96, SIL_SIZE, SIL_ALPHA_THR);
  const items = [
    { id: 'p-1', u: 150, isMajor: true, parentId: null },
    { id: 'c-1a', u: 96, isMajor: false, parentId: 'p-1' },
    { id: 'c-1b', u: 58, isMajor: false, parentId: 'p-1' },
    { id: 'p-2', u: 150, isMajor: true, parentId: null },
    { id: 'p-3', u: 96, isMajor: false, parentId: null },
  ];
  const res = solveSolarOrbits({ edt, items, key: 'families', Rt: 480 });
  assert.equal(res.rings.length, 3, 'expected one orbit per root planet');
  const r1 = res.orbits.get('p-1');
  const r2 = res.orbits.get('p-2');
  const r3 = res.orbits.get('p-3');
  const c1a = res.orbits.get('c-1a');
  const c1b = res.orbits.get('c-1b');
  assert.equal(new Set([r1.ring, r2.ring, r3.ring]).size, 3, 'roots must occupy distinct orbits');
  assert.equal(new Set([r1.rx, r2.rx, r3.rx]).size, 3, 'roots must have distinct rx');
  for (const ch of [c1a, c1b]) {
    assert.equal(ch.ring, r1.ring);
    assert.equal(ch.rx, r1.rx);
    assert.equal(ch.ry, r1.ry);
    assert.equal(ch.omega, r1.omega);
  }
  const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  assert.ok(Math.abs(angDiff(r1.ang0, c1a.ang0) - (2 * Math.PI) / 3) < 0.05, 'parent and 2 children must be spaced ~120° apart');
  assert.ok(Math.abs(angDiff(r1.ang0, c1b.ang0) - (2 * Math.PI) / 3) < 0.05, 'parent and 2 children must be spaced ~120° apart');
  assert.ok(Math.abs(angDiff(c1a.ang0, c1b.ang0) - (2 * Math.PI) / 3) < 0.05, 'children must be spaced ~120° apart');

  // Adding a new child redistributes the entire family orbit evenly (90° apart for 4 members).
  const withNewChild = [...items, { id: 'c-1c', u: 58, isMajor: false, parentId: 'p-1' }];
  const res2 = solveSolarOrbits({ edt, items: withNewChild, key: 'families', Rt: 480 });
  const fam2 = ['p-1', 'c-1a', 'c-1b', 'c-1c'].map((id) => res2.orbits.get(id).ang0);
  for (let i = 0; i < fam2.length; i++) {
    for (let j = i + 1; j < fam2.length; j++) {
      assert.ok(angDiff(fam2[i], fam2[j]) >= Math.PI / 2 - 0.05, 'parent and 3 children must stay >=90° apart after adding child');
    }
  }
});

test('solveSolarOrbits keeps 50 items (44 roots, 6 children) on at most SOLAR_MAX_RINGS shared orbits', () => {
  const edt = buildEDT(makeMultiLobeBlob(96, [[-0.22, -0.05, 0.9, 0.85], [0.22, 0.06, 0.9, 0.85]]), 96, SIL_SIZE, SIL_ALPHA_THR);
  const items = Array.from({ length: 50 }, (_, i) => ({
    id: `it-${i}`,
    u: i < 4 ? 150 : i < 16 ? 96 : 58,
    isMajor: i < 4 || i % 3 === 0,
    parentId: i >= 44 ? `it-${i - 44}` : null,
  }));
  const res = solveSolarOrbits({ edt, items, key: 'big-50', Rt: 7899 });
  assert.ok(res.rings.length <= SOLAR_MAX_RINGS, `expected <= ${SOLAR_MAX_RINGS} rings, got ${res.rings.length}`);
  assert.ok(res.ok, `expected valid 50-item layout (Rt=${res.Rt})`);
  for (const orb of res.orbits.values()) {
    const ring = res.rings[orb.ring];
    assert.ok(ring, `planet ${orb.id} references missing ring ${orb.ring}`);
    assert.equal(orb.rx, ring.rx);
    assert.equal(orb.ry, ring.ry);
  }
  const gaps = [];
  for (let k = 1; k < res.rings.length; k++) gaps.push(res.rings[k].rx - res.rings[k - 1].rx);
  const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const avgR = [...res.orbits.values()].reduce((a, o) => a + o.rNorm, 0) / res.orbits.size;
  assert.ok(avgGap / avgR >= 1.5, `orbits too cramped: avgGap=${avgGap.toFixed(4)} avgR=${avgR.toFixed(4)}`);
  // Variation must never compress any adjacent orbit pair below dynamic collision clearance (even at ±π/2).
  const maxRByRing = res.rings.map((_, k) =>
    Math.max(...[...res.orbits.values()].filter((o) => o.ring === k).map((o) => o.rNorm))
  );
  for (let k = 1; k < res.rings.length; k++) {
    const dry = res.rings[k].ry - res.rings[k - 1].ry;
    const minSafeDry = (maxRByRing[k] + maxRByRing[k - 1]) * 1.7;
    assert.ok(dry >= minSafeDry, `adjacent orbits ${k - 1}/${k} can collide dynamically: dry=${dry.toFixed(4)} < ${minSafeDry.toFixed(4)}`);
  }
  for (let i = 44; i < 50; i++) {
    const ch = res.orbits.get(`it-${i}`);
    const pr = res.orbits.get(`it-${i - 44}`);
    assert.equal(ch.ring, pr.ring);
    assert.equal(ch.rx, pr.rx);
    assert.equal(ch.omega, pr.omega);
  }
  // Every orbit has a single shared omega, and consecutive orbits have clearly distinct periods.
  const omegasByRing = new Map();
  for (const orb of res.orbits.values()) {
    if (omegasByRing.has(orb.ring)) assert.equal(omegasByRing.get(orb.ring), orb.omega);
    else omegasByRing.set(orb.ring, orb.omega);
  }
  for (let k = 1; k < res.rings.length; k++) {
    const ratio = omegasByRing.get(k) / omegasByRing.get(k - 1);
    assert.ok(ratio <= 0.78 || ratio >= 1.28, `adjacent orbits ${k - 1}/${k} share nearly identical period (ratio=${ratio.toFixed(3)})`);
  }
});

test('SOLAR_COLOR preserves configured status hues from COLORS/INK_STYLE/GARDEN_COLOR', () => {
  const src = fs.readFileSync(new URL('../public/canvas.js', import.meta.url), 'utf8');
  const solarMatch = src.match(/const SOLAR_COLOR = \{([^}]+)\}/);
  const gardenMatch = src.match(/const GARDEN_COLOR = \{([^}]+)\}/);
  assert.ok(solarMatch && gardenMatch, 'missing SOLAR_COLOR or GARDEN_COLOR');
  const parse = (body) => Object.fromEntries([...body.matchAll(/(\w+):\s*'(#[\da-f]{6})'/gi)].map((m) => [m[1], m[2].toLowerCase()]));
  const solar = parse(solarMatch[1]);
  const garden = parse(gardenMatch[1]);
  for (const k of ['indigo', 'bermellon', 'siena', 'ocre', 'violeta', 'garanza']) {
    assert.equal(solar[k], garden[k], `SOLAR_COLOR.${k} drifted from GARDEN_COLOR.${k}`);
  }
  assert.equal(solar.salvia, '#63ab72');
  assert.equal(solar.plomo, '#e6ecf3');
  assert.ok(!/e\.tool/.test(src.match(/function formSolar[\s\S]*?\n  \}/)?.[0] || ''), 'formSolar must never branch on e.tool');
});

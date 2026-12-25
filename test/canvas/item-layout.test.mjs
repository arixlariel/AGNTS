import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EDGE_MARGIN, SOLAR_MAX_RINGS,
  buildEDT, sampleDist, itemMargin, isLayoutValid, solveClusterItems,
  gardenHillY, gardenFootprint, gardenClumpMargin, solveGardenItems,
  solarOrbitPoint, solveSolarOrbits,
} from '../../front/canvas/item-layout.js';
import { blobMask, peanutMask, crescentMask } from './masks.mjs';

const edtOf = (alpha) => buildEDT(alpha, Math.sqrt(alpha.length));
const SHAPES = {
  desplazada: edtOf(blobMask(128, [[0.26, 0.19, 0.78, 0.92]])),
  cacahuete: edtOf(peanutMask(128)),
  luna: edtOf(crescentMask(128)),
};
const pick = (res, items) => items.map((it) => res.positions.get(it.id));

test('buildEDT gives finite exact distances even when the stain fills the frame', () => {
  const edt = buildEDT(new Uint8Array(64 * 64).fill(255), 64);
  assert.ok(edt.maxD > 1.3 && edt.maxD < 1.55);
  assert.ok(edt.dist.every(Number.isFinite));
});

test('solveClusterItems keeps everyone inside the stain without overlap', () => {
  for (const [name, edt] of Object.entries(SHAPES)) for (const n of [1, 2, 3, 5, 8, 13, 20]) {
    const items = Array.from({ length: n }, (_, i) => ({ id: `${name}:${i}`, u: i % 5 === 4 ? 96 : i % 7 === 6 ? 58 : 150 }));
    const res = solveClusterItems({ edt, items, key: `${name}:${n}` }), P = pick(res, items);
    assert.equal(res.positions.size, n);
    assert.ok(isLayoutValid(edt, P, items.map((it) => it.u / res.Rt)), `${name} with ${n}`);
    P.forEach((p, i) => {
      assert.ok(itemMargin(edt, p[0], p[1], items[i].u / res.Rt) >= -1e-4 && sampleDist(edt, p[0], p[1]) > 0, `${name} with ${n}: ${i} fuera`);
      for (let j = i + 1; j < n; j++) assert.ok(Math.hypot(P[j][0] - p[0], P[j][1] - p[1]) * res.Rt > (items[i].u + items[j].u) * 5.7, `${name} with ${n}: ${i} y ${j} overlap`);
    });
  }
});

test('solveClusterItems is repeatable, keeps saved places and drops invalid ones', () => {
  const edt = SHAPES.cacahuete, items = Array.from({ length: 6 }, (_, i) => ({ id: `det:${i}`, u: 150 }));
  const first = solveClusterItems({ edt, items, key: 'k' });
  assert.deepEqual(solveClusterItems({ edt, items, key: 'k' }), first);

  const again = solveClusterItems({ edt, items, key: 'k', prevRt: first.Rt, saved: first.positions });
  assert.deepEqual([...again.positions], [...first.positions], 'saved places do not move');

  const plus = [...items, { id: 'det:6', u: 58 }], grown = solveClusterItems({ edt, items: plus, key: 'k', prevRt: first.Rt * 1.3, saved: first.positions });
  for (const it of items) assert.deepEqual(grown.positions.get(it.id), first.positions.get(it.id), 'a newcomer leaves the others in place');
  assert.ok(isLayoutValid(edt, pick(grown, plus), plus.map((it) => it.u / grown.Rt)));

  for (const bad of [[1.45, -1.45], [NaN, 0], first.positions.get('det:1')]) {
    const saved = new Map(first.positions).set('det:0', bad);
    const fixed = solveClusterItems({ edt, items, key: 'k', prevRt: first.Rt, saved: saved });
    assert.ok(isLayoutValid(edt, pick(fixed, items), items.map((it) => it.u / fixed.Rt)), `sitio guardado ${bad}`);
  }
});

test('solveClusterItems spreads over both lobes instead of crowding the center', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ id: `lobe:${i}`, u: 150 }));
  const xs = pick(solveClusterItems({ edt: SHAPES.cacahuete, items, key: 'reparto' }), items).map((p) => p[0]);
  assert.ok(xs.some((x) => x < -0.35) && xs.some((x) => x > 0.35));
});

test('edge cases: no agents, 200 agents and a stain where nobody fits', () => {
  assert.equal(solveClusterItems({ edt: SHAPES.luna, items: [] }).positions.size, 0);
  assert.equal(solveGardenItems({ edt: SHAPES.luna, items: [] }).positions.size, 0);
  assert.equal(solveSolarOrbits({ edt: SHAPES.luna, items: [] }).orbits.size, 0);

  const many = Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, u: [150, 96, 58][i % 3] }));
  const res = solveClusterItems({ edt: SHAPES.desplazada, items: many, key: 'm' });
  assert.ok(isLayoutValid(SHAPES.desplazada, pick(res, many), many.map((it) => it.u / res.Rt)));

  const empty = edtOf(new Uint8Array(64 * 64)), items = many.slice(0, 3);
  for (const r of [solveClusterItems({ edt: empty, items }), solveGardenItems({ edt: empty, items })]) {
    assert.ok(Number.isFinite(r.Rt) && pick(r, items).every((p) => p.every(Number.isFinite)));
  }
  assert.ok([...solveSolarOrbits({ edt: empty, items }).orbits.values()].every((o) => Number.isFinite(o.ang0)));
});

test('gardenHillY: the horizon stays a bit below the center', () => {
  for (let x = -1.5; x <= 1.5; x += 0.05) assert.ok(gardenHillY(x) >= 0.2 && gardenHillY(x) <= 0.36);
});

test('solveGardenItems: no flower floats, leaves or overlaps', () => {
  const shapes = { desplazada: edtOf(blobMask(128, [[0.12, 0.14, 0.92, 0.95]])), cacahuete: SHAPES.cacahuete };
  for (const [name, edt] of Object.entries(shapes)) for (const n of [1, 3, 8, 20, 48]) {
    const items = Array.from({ length: n }, (_, i) => ({ id: `g:${name}:${i}`, u: i % 5 === 4 ? 96 : 150, g: 0.4 + (i % 5) * 0.14, heightMul: 1.05, ltX: ((i % 7) - 3) * 0.2 }));
    const res = solveGardenItems({ edt, items, key: `${name}:${n}`, Rt: 1200 + n * 165, scale: 1.28 });
    assert.ok(res.ok, `${name} with ${n}`);
    const P = pick(res, items), F = items.map((it) => gardenFootprint(it, res.Rt, 1.28));
    P.forEach(([x, y], i) => {
      assert.ok(y >= gardenHillY(x) + F[i].hillClear - 1e-3, `${name} with ${n}: ${i} flota`);
      assert.ok(gardenClumpMargin(edt, x, y, F[i]) >= -1e-3, `${name} with ${n}: ${i} leaves`);
      for (let j = i + 1; j < n; j++) {
        const dx = Math.abs(P[j][0] - x) / (F[i].hw + F[j].hw), dy = Math.abs(P[j][1] - y) / ((F[i].hTop + F[j].hTop) * 0.28);
        assert.ok(Math.hypot(dx, dy) >= 0.7, `${name} with ${n}: ${i} pisa a ${j}`);
      }
    });
  }
});

const solarItems = (n) => Array.from({ length: n }, (_, i) => ({ id: `s-${i}`, u: [150, 96, 58, 58][i === 0 ? 0 : i < 3 ? 1 : i % 4], isMajor: i % 3 === 0 }));
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function assertOrbits(edt, items, res, msg) {
  const orbits = items.map((it) => res.orbits.get(it.id));
  assert.equal(res.orbits.size, items.length, msg);
  assert.ok(res.rings.length <= SOLAR_MAX_RINGS && orbits.every((o) => o.omega > 0 && o.omega < 0.2 && o.rNorm > 0), msg);
  for (let t = 0; t < 420; t += 3.1) {
    const pts = orbits.map((o) => solarOrbitPoint(o.sunX, o.sunY, o.rx, o.ry, o.tilt, o.ang0 + t * o.omega));
    pts.forEach(([x, y], i) => {
      const r = orbits[i].rNorm;
      assert.ok(sampleDist(edt, x, y) >= r, `${msg}: ${items[i].id} leaves at ${t.toFixed()} s`);
      assert.ok(Math.hypot(x - res.sunX, y - res.sunY) >= res.sunR + r * 1.1, `${msg}: ${items[i].id} touches the sun at ${t.toFixed()} s`);
      for (let j = i + 1; j < pts.length; j++) assert.ok(Math.hypot(pts[j][0] - x, pts[j][1] - y) >= (r + orbits[j].rNorm) * 1.05, `${msg}: ${items[i].id} y ${items[j].id} collide at ${t.toFixed()} s`);
    });
  }
}

test('solveSolarOrbits: planets and comet inside, clear of the sun and never touching while turning', () => {
  const shapes = {
    redonda: [[0, 0, 1.05, 0.92]],
    doble: [[-0.28, -0.08, 0.88, 0.80], [0.28, 0.12, 0.86, 0.78]],
    triple: [[-0.36, -0.18, 0.78, 0.74], [0.34, -0.10, 0.76, 0.72], [0.02, 0.28, 0.82, 0.70]],
    alargada: [[-0.42, 0, 0.74, 0.62], [0.42, 0, 0.74, 0.62], [0, 0, 0.76, 0.62]],
  };
  for (const [name, lobes] of Object.entries(shapes)) {
    const edt = edtOf(blobMask(96, lobes));
    for (const n of [1, 2, 3, 5, 8, 12, 30]) {
      const items = solarItems(n), Rt = 440 + 620 * Math.sqrt(n), res = solveSolarOrbits({ edt, items, key: `test:${name}:${n}`, Rt }), msg = `${name} with ${n}`;
      assertOrbits(edt, items, res, msg);
      assert.ok(res.tilt >= -0.28 && res.tilt <= -0.14, msg);
      const [a, b, c] = res.comet;
      for (let k = 0; k <= 12; k++) {
        const f = k / 12, u = 1 - f, on = (i) => u * u * a[i] + 2 * u * f * b[i] + f * f * c[i];
        assert.ok(sampleDist(edt, on(0), on(1)) >= EDGE_MARGIN, `${msg}: the comet leaves`);
      }
    }
  }
});

test('solveSolarOrbits is repeatable with the same data', () => {
  const edt = edtOf(blobMask(96, [[-0.2, 0, 0.9, 0.8], [0.2, 0.1, 0.9, 0.8]])), args = { edt, items: solarItems(8), key: 'det' };
  assert.deepEqual(solveSolarOrbits(args), solveSolarOrbits(args));
});

test('each family shares an orbit, well spread, and the rest go in another', () => {
  const edt = edtOf(blobMask(96, [[-0.22, 0, 0.9, 0.82], [0.22, 0.08, 0.9, 0.82]]));
  const items = [
    { id: 'p-1', u: 150, isMajor: true }, { id: 'c-1a', u: 96, parentId: 'p-1' }, { id: 'c-1b', u: 58, parentId: 'p-1' },
    { id: 'p-2', u: 150, isMajor: true }, { id: 'p-3', u: 96 },
  ];
  const spaced = (list, family, angle) => {
    const { rings, orbits } = solveSolarOrbits({ edt, items: list, key: 'familias' }), of = (id) => orbits.get(id);
    assert.equal(rings.length, 3);
    assert.equal(new Set(['p-1', 'p-2', 'p-3'].map((id) => of(id).rx)).size, 3, 'each root in its orbit');
    for (const id of family) for (const k of ['ring', 'rx', 'ry', 'omega']) assert.equal(of(id)[k], of('p-1')[k]);
    family.forEach((a, i) => family.slice(i + 1).forEach((b) => assert.ok(turn(of(a).ang0, of(b).ang0) >= angle - 0.05, `${a} y ${b} demasiado juntos`)));
  };
  spaced(items, ['p-1', 'c-1a', 'c-1b'], (2 * Math.PI) / 3);
  const size = (list) => { const { orbits } = solveSolarOrbits({ edt, items: list, key: 'familias' }); return (id) => orbits.get(id).rNorm; };
  const own = size(items), alone = size(items.map(({ parentId, ...it }) => it));
  assert.ok(own('p-1') >= own('c-1a') * 1.1 && own('p-1') > alone('p-1'));
  for (const id of ['c-1a', 'c-1b', 'p-2', 'p-3']) assert.ok(own(id) >= alone(id) - 1e-9, `${id} ha encogido`);
  spaced([...items, { id: 'c-1c', u: 58, parentId: 'p-1' }], ['p-1', 'c-1a', 'c-1b', 'c-1c'], Math.PI / 2);
});

test('circular or missing parents neither lose nor repeat planets', () => {
  const edt = SHAPES.desplazada, items = [{ id: 'a', u: 96, parentId: 'b' }, { id: 'b', u: 96, parentId: 'a' }, { id: 'c', u: 58, parentId: 'b' }, { id: 'd', u: 58, parentId: 'fantasma' }, { id: 'e', u: 58, parentId: 'e' }];
  const { orbits, rings } = solveSolarOrbits({ edt, items, key: 'ciclo' });
  assert.deepEqual([...orbits.keys()].sort(), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(rings.length, 3);
  assert.equal(orbits.get('a').ring, orbits.get('b').ring);
});

test('with many agents there are at most SOLAR_MAX_RINGS orbits, at different speeds, and planets stay visible', () => {
  const edt = edtOf(blobMask(96, [[-0.22, -0.05, 0.9, 0.85], [0.22, 0.06, 0.9, 0.85]]));
  for (const n of [50, 160]) {
    const items = Array.from({ length: n }, (_, i) => ({ id: `it-${i}`, u: i < 4 ? 150 : i < 16 ? 96 : 58, isMajor: i < 4 || i % 3 === 0, parentId: i >= 44 && i < 50 ? `it-${i - 44}` : null }));
    const res = solveSolarOrbits({ edt, items, key: 'big', Rt: 7899 }), orbits = [...res.orbits.values()];
    assertOrbits(edt, items, res, `${n} agents`);
    assert.ok(orbits.every((o) => o.rNorm > 0.018), `${n} agents: planets too small`);
    for (const o of orbits) assert.deepEqual([o.rx, o.ry], [res.rings[o.ring].rx, res.rings[o.ring].ry]);
    for (let i = 44; i < 50; i++) assert.equal(res.orbits.get(`it-${i}`).ring, res.orbits.get(`it-${i - 44}`).ring);
    const speeds = res.rings.map((_, k) => [...new Set(orbits.filter((o) => o.ring === k).map((o) => o.omega))]);
    assert.ok(speeds.every((v) => v.length === 1), 'one speed per orbit');
    for (let k = 1; k < speeds.length; k++) assert.ok(speeds[k][0] / speeds[k - 1][0] <= 0.78 || speeds[k][0] / speeds[k - 1][0] >= 1.28, `orbits ${k - 1} y ${k} run at almost the same speed`);
  }
});

test('Ink, Reef and Garden: as agents arrive one by one, the ones there do not move on screen', () => {
  const edt = SHAPES.cacahuete, item = (i) => ({ id: `n${i}`, u: i % 4 === 3 ? 96 : 150, heightMul: 1, ltX: 0 });
  for (const solve of [solveClusterItems, solveGardenItems]) {
    let items = [item(0)], last = solve({ edt, items, key: 'crece' });
    for (let i = 1; i < 26; i++) {
      items = [...items, item(i)];
      const next = solve({ edt, items, key: 'crece', prevRt: last.Rt, Rt: last.Rt, saved: last.positions });
      assert.ok(next.Rt >= last.Rt && next.Rt < last.Rt * 2, `${solve.name}: the stain grows gradually (${last.Rt} a ${next.Rt})`);
      for (const [id, p] of last.positions) assert.deepEqual(next.positions.get(id), p, `${solve.name}: ${id} moves when arriving n${i}`);
      last = next;
    }
  }
});

test('if almost all agents leave, the stain fits the remaining ones again', () => {
  const edt = SHAPES.cacahuete, many = Array.from({ length: 40 }, (_, i) => ({ id: `v${i}`, u: 150 })), full = solveClusterItems({ edt, items: many, key: 'v' });
  const some = many.slice(0, 30), kept = solveClusterItems({ edt, items: some, key: 'v', prevRt: full.Rt, saved: full.positions });
  assert.equal(kept.Rt, full.Rt, 'a few leaving moves nobody');
  for (const it of some) assert.deepEqual(kept.positions.get(it.id), full.positions.get(it.id));
  const few = many.slice(0, 3), fitted = solveClusterItems({ edt, items: few, key: 'v', prevRt: full.Rt, saved: full.positions });
  assert.ok(fitted.Rt < full.Rt * 0.5, `${full.Rt} a ${fitted.Rt}`);
  assert.ok(isLayoutValid(edt, pick(fitted, few), few.map((it) => it.u / fitted.Rt)));
});

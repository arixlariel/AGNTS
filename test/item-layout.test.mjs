import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EDGE_MARGIN, GARDEN_BASE_Y, SOLAR_MAX_RINGS,
  buildEDT, sampleDist, itemMargin, isLayoutValid, solveClusterItems,
  gardenHillY, gardenFootprint, gardenClumpMargin, solveGardenItems,
  solarOrbitPoint, solveSolarOrbits,
} from '../public/item-layout.js';
import { blobMask, peanutMask, crescentMask } from './masks.mjs';

const edtOf = (alpha) => buildEDT(alpha, Math.sqrt(alpha.length));
const SHAPES = {
  desplazada: edtOf(blobMask(128, [[0.26, 0.19, 0.78, 0.92]])),
  cacahuete: edtOf(peanutMask(128)),
  luna: edtOf(crescentMask(128)),
};
const pick = (res, items) => items.map((it) => res.positions.get(it.id));

test('buildEDT da distancias finitas y exactas aunque la mancha llene todo el cuadro', () => {
  const edt = buildEDT(new Uint8Array(64 * 64).fill(255), 64);
  assert.ok(edt.maxD > 1.3 && edt.maxD < 1.55);
  assert.ok(edt.dist.every(Number.isFinite));
});

/* ───── Tinta y Arrecife ───── */

test('solveClusterItems mete a todos dentro de la mancha y sin que se pisen', () => {
  for (const [name, edt] of Object.entries(SHAPES)) for (const n of [1, 2, 3, 5, 8, 13, 20]) {
    const items = Array.from({ length: n }, (_, i) => ({ id: `${name}:${i}`, u: i % 5 === 4 ? 96 : i % 7 === 6 ? 58 : 150 }));
    const res = solveClusterItems({ edt, items, key: `${name}:${n}` }), P = pick(res, items);
    assert.equal(res.positions.size, n);
    assert.ok(isLayoutValid(edt, P, items.map((it) => it.u / res.Rt)), `${name} con ${n}`);
    // comprobación aparte del solucionador: los cuerpos quedan dentro y a más de un cuerpo de distancia
    P.forEach((p, i) => {
      assert.ok(itemMargin(edt, p[0], p[1], items[i].u / res.Rt) >= -1e-4 && sampleDist(edt, p[0], p[1]) > 0, `${name} con ${n}: ${i} fuera`);
      for (let j = i + 1; j < n; j++) assert.ok(Math.hypot(P[j][0] - p[0], P[j][1] - p[1]) * res.Rt > (items[i].u + items[j].u) * 5.7, `${name} con ${n}: ${i} y ${j} se pisan`);
    });
  }
});

test('solveClusterItems repite resultado, respeta los sitios guardados y descarta los que ya no valen', () => {
  const edt = SHAPES.cacahuete, items = Array.from({ length: 6 }, (_, i) => ({ id: `det:${i}`, u: 150 }));
  const first = solveClusterItems({ edt, items, key: 'k' });
  assert.deepEqual(solveClusterItems({ edt, items, key: 'k' }), first);

  const again = solveClusterItems({ edt, items, key: 'k', prevRt: first.Rt, savedPositions: first.positions });
  assert.deepEqual([...again.positions], [...first.positions], 'lo guardado no se mueve');

  const plus = [...items, { id: 'det:6', u: 58 }], grown = solveClusterItems({ edt, items: plus, key: 'k', prevRt: first.Rt * 1.3, savedPositions: first.positions });
  for (const it of items) assert.deepEqual(grown.positions.get(it.id), first.positions.get(it.id), 'al llegar uno nuevo los demás se quedan donde estaban');
  assert.ok(isLayoutValid(edt, pick(grown, plus), plus.map((it) => it.u / grown.Rt)));

  for (const bad of [[1.45, -1.45], [NaN, 0], first.positions.get('det:1')]) {
    const saved = new Map(first.positions).set('det:0', bad);
    const fixed = solveClusterItems({ edt, items, key: 'k', prevRt: first.Rt, savedPositions: saved });
    assert.ok(isLayoutValid(edt, pick(fixed, items), items.map((it) => it.u / fixed.Rt)), `sitio guardado ${bad}`);
  }
});

test('solveClusterItems reparte por los dos lóbulos en vez de apiñar en el centro', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ id: `lobe:${i}`, u: 150 }));
  const xs = pick(solveClusterItems({ edt: SHAPES.cacahuete, items, key: 'reparto' }), items).map((p) => p[0]);
  assert.ok(xs.some((x) => x < -0.35) && xs.some((x) => x > 0.35));
});

test('casos límite: sin agentes, 200 agentes y una mancha donde no cabe nadie', () => {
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

/* ───── Jardín ───── */

test('gardenHillY queda siempre por encima del prado', () => {
  for (let x = -1.5; x <= 1.5; x += 0.05) assert.ok(gardenHillY(x) >= 0.2 && gardenHillY(x) <= 0.36 && GARDEN_BASE_Y > gardenHillY(x) + 0.2);
});

test('solveGardenItems: ninguna flor flota, ninguna se sale y ninguna pisa a otra', () => {
  const shapes = { desplazada: edtOf(blobMask(128, [[0.12, 0.14, 0.92, 0.95]])), cacahuete: SHAPES.cacahuete };
  for (const [name, edt] of Object.entries(shapes)) for (const n of [1, 3, 8, 20, 48]) {
    const items = Array.from({ length: n }, (_, i) => ({ id: `g:${name}:${i}`, u: i % 5 === 4 ? 96 : 150, g: 0.4 + (i % 5) * 0.14, heightMul: 1.05, ltX: ((i % 7) - 3) * 0.2 }));
    const res = solveGardenItems({ edt, items, key: `${name}:${n}`, Rt: 1200 + n * 165, scale: 1.28 });
    assert.ok(res.ok, `${name} con ${n}`);
    const P = pick(res, items).map(([x, y]) => [x, y + GARDEN_BASE_Y]), F = items.map((it) => gardenFootprint(it, res.Rt, 1.28));
    P.forEach(([x, y], i) => {
      assert.ok(y >= gardenHillY(x) + F[i].hillClear - 1e-3, `${name} con ${n}: ${i} flota`);
      assert.ok(gardenClumpMargin(edt, x, y, F[i]) >= -1e-3, `${name} con ${n}: ${i} se sale`);
      for (let j = i + 1; j < n; j++) {
        const dx = Math.abs(P[j][0] - x) / (F[i].hw + F[j].hw), dy = Math.abs(P[j][1] - y) / ((F[i].hTop + F[j].hTop) * 0.28);
        assert.ok(Math.hypot(dx, dy) >= 0.7, `${name} con ${n}: ${i} pisa a ${j}`);
      }
    });
  }
});

/* ───── Solar ───── */

const solarItems = (n) => Array.from({ length: n }, (_, i) => ({ id: `s-${i}`, u: [150, 96, 58, 58][i === 0 ? 0 : i < 3 ? 1 : i % 4], isMajor: i % 3 === 0 }));
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('solveSolarOrbits: planetas y cometa dentro, lejos del sol y sin tocarse', () => {
  const shapes = {
    redonda: [[0, 0, 1.05, 0.92]],
    doble: [[-0.28, -0.08, 0.88, 0.80], [0.28, 0.12, 0.86, 0.78]],
    triple: [[-0.36, -0.18, 0.78, 0.74], [0.34, -0.10, 0.76, 0.72], [0.02, 0.28, 0.82, 0.70]],
    alargada: [[-0.42, 0, 0.74, 0.62], [0.42, 0, 0.74, 0.62], [0, 0, 0.76, 0.62]],
  };
  for (const [name, lobes] of Object.entries(shapes)) {
    const edt = edtOf(blobMask(96, lobes));
    for (const n of [1, 2, 3, 5, 8, 12]) {
      const items = solarItems(n), res = solveSolarOrbits({ edt, items, key: `test:${name}:${n}` }), msg = `${name} con ${n}`;
      assert.ok(res.ok && res.orbits.size === n, msg);
      assert.ok(res.tilt >= -0.28 && res.tilt <= -0.14, msg);
      const pts = items.map((it) => {
        const o = res.orbits.get(it.id), [x, y] = solarOrbitPoint(o.sunX, o.sunY, o.rx, o.ry, o.tilt, o.ang0);
        assert.ok(o.omega > 0 && o.omega < 0.2, msg);
        assert.ok(sampleDist(edt, x, y) >= o.rNorm * 1.05 + EDGE_MARGIN * 0.55, `${msg}: ${it.id} pegado al borde`);
        assert.ok(Math.hypot(x - res.sunX, y - res.sunY) >= res.sunR + o.rNorm * 1.12, `${msg}: ${it.id} pegado al sol`);
        return { x, y, r: o.rNorm };
      });
      pts.forEach((a, i) => pts.slice(i + 1).forEach((b) => assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= (a.r + b.r) * 1.05, `${msg}: se tocan`)));
      const [a, b, c] = res.comet;
      for (let k = 0; k <= 12; k++) {
        const f = k / 12, u = 1 - f, on = (i) => u * u * a[i] + 2 * u * f * b[i] + f * f * c[i];
        assert.ok(sampleDist(edt, on(0), on(1)) >= EDGE_MARGIN, `${msg}: el cometa se sale`);
      }
    }
  }
});

test('solveSolarOrbits repite resultado con los mismos datos', () => {
  const edt = edtOf(blobMask(96, [[-0.2, 0, 0.9, 0.8], [0.2, 0.1, 0.9, 0.8]])), args = { edt, items: solarItems(8), key: 'det' };
  assert.deepEqual(solveSolarOrbits(args), solveSolarOrbits(args));
});

test('cada familia comparte órbita, bien repartida, y las demás van en otra', () => {
  const edt = edtOf(blobMask(96, [[-0.22, 0, 0.9, 0.82], [0.22, 0.08, 0.9, 0.82]]));
  const items = [
    { id: 'p-1', u: 150, isMajor: true }, { id: 'c-1a', u: 96, parentId: 'p-1' }, { id: 'c-1b', u: 58, parentId: 'p-1' },
    { id: 'p-2', u: 150, isMajor: true }, { id: 'p-3', u: 96 },
  ];
  const spaced = (list, family, angle) => {
    const { rings, orbits } = solveSolarOrbits({ edt, items: list, key: 'familias' }), of = (id) => orbits.get(id);
    assert.equal(rings.length, 3);
    assert.equal(new Set(['p-1', 'p-2', 'p-3'].map((id) => of(id).rx)).size, 3, 'cada raíz en su órbita');
    for (const id of family) for (const k of ['ring', 'rx', 'ry', 'omega']) assert.equal(of(id)[k], of('p-1')[k]);
    family.forEach((a, i) => family.slice(i + 1).forEach((b) => assert.ok(turn(of(a).ang0, of(b).ang0) >= angle - 0.05, `${a} y ${b} demasiado juntos`)));
  };
  spaced(items, ['p-1', 'c-1a', 'c-1b'], (2 * Math.PI) / 3);
  spaced([...items, { id: 'c-1c', u: 58, parentId: 'p-1' }], ['p-1', 'c-1a', 'c-1b', 'c-1c'], Math.PI / 2);
});

test('padres que se muerden la cola o que no existen no pierden ni repiten planetas', () => {
  const edt = SHAPES.desplazada, items = [{ id: 'a', u: 96, parentId: 'b' }, { id: 'b', u: 96, parentId: 'a' }, { id: 'c', u: 58, parentId: 'b' }, { id: 'd', u: 58, parentId: 'fantasma' }, { id: 'e', u: 58, parentId: 'e' }];
  const { orbits, rings } = solveSolarOrbits({ edt, items, key: 'ciclo' });
  assert.deepEqual([...orbits.keys()].sort(), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(rings.length, 3);
  assert.equal(orbits.get('a').ring, orbits.get('b').ring);
});

test('50 agentes caben en un máximo de SOLAR_MAX_RINGS órbitas que nunca chocan ni van al mismo ritmo', () => {
  const edt = edtOf(blobMask(96, [[-0.22, -0.05, 0.9, 0.85], [0.22, 0.06, 0.9, 0.85]]));
  const items = Array.from({ length: 50 }, (_, i) => ({ id: `it-${i}`, u: i < 4 ? 150 : i < 16 ? 96 : 58, isMajor: i < 4 || i % 3 === 0, parentId: i >= 44 ? `it-${i - 44}` : null }));
  const res = solveSolarOrbits({ edt, items, key: 'big-50', Rt: 7899 }), orbits = [...res.orbits.values()];
  assert.ok(res.ok && res.rings.length <= SOLAR_MAX_RINGS);
  for (const o of orbits) assert.deepEqual([o.rx, o.ry], [res.rings[o.ring].rx, res.rings[o.ring].ry]);
  for (let i = 44; i < 50; i++) assert.equal(res.orbits.get(`it-${i}`).ring, res.orbits.get(`it-${i - 44}`).ring);
  const biggest = res.rings.map((_, k) => Math.max(...orbits.filter((o) => o.ring === k).map((o) => o.rNorm)));
  const speeds = res.rings.map((_, k) => new Set(orbits.filter((o) => o.ring === k).map((o) => o.omega)));
  assert.ok(speeds.every((s) => s.size === 1), 'una sola velocidad por órbita');
  for (let k = 1; k < res.rings.length; k++) {
    assert.ok(res.rings[k].ry - res.rings[k - 1].ry >= (biggest[k] + biggest[k - 1]) * 1.7, `las órbitas ${k - 1} y ${k} pueden chocar`);
    const ratio = [...speeds[k]][0] / [...speeds[k - 1]][0];
    assert.ok(ratio <= 0.78 || ratio >= 1.28, `las órbitas ${k - 1} y ${k} van casi al mismo ritmo`);
  }
});

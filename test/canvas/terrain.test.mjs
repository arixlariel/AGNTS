import test from 'node:test';
import assert from 'node:assert/strict';
import { relief } from '../../front/canvas/terrain.js';

const N = 64, round = Uint8ClampedArray.from({ length: N * N }, (_, i) => (Math.hypot(i % N - N / 2, (i / N | 0) - N / 2) < N / 4 ? 255 : 0));
const run = (spots, bounds) => { const steps = relief(spots, bounds); let s; do s = steps.next(); while (!s.done); return s.value; };
const at = ({ D, w, x0, y0, cell }, x, y) => D[Math.round((y - y0) / cell) * w + Math.round((x - x0) / cell)];
const spot = (x, y, R = 3000) => ({ x, y, R, alpha: round });
const wide = [-45_000, -28_000, 45_000, 28_000];

test('terrain: each project is high ground and the land falls around it', () => {
  const m = run([spot(0, 0), spot(25_000, 9_000)], wide);
  for (const [x, y] of [[0, 0], [25_000, 9_000]]) {
    assert.ok(at(m, x, y) < 0.001);
    assert.ok(at(m, x + 3600, y) > 0.3 && at(m, x + 3600, y) < at(m, x + 6000, y), 'falls with distance');
  }
  assert.ok(m.D.every((d) => d >= 0 && d < 20));
});

test('terrain: the same place looks the same when the canvas grows a bit, and covers more than is seen', () => {
  const a = run([spot(0, 0)], wide), b = run([spot(0, 0)], [-47_000, -29_000, 46_000, 28_500]);
  for (const [x, y] of [[9000, 4000], [-30_000, 12_000], [20_000, -20_000]]) assert.ok(Math.abs(at(a, x, y) - at(b, x, y)) < 0.25);
  assert.ok(a.x0 < wide[0] && a.y0 < wide[1] && a.x0 + a.w * a.cell > wide[2] && a.y0 + a.h * a.cell > wide[3]);
});

test('terrain: costs the same with one project or two hundred, always in slices', () => {
  const many = Array.from({ length: 200 }, (_, i) => spot((i % 20) * 9000, (i / 20 | 0) * 9000)), m = run(many, [-5000, -5000, 180_000, 95_000]);
  assert.ok(m.w * m.h < 420_000);
  assert.ok([...relief([spot(0, 0)], wide)].length > 100);
});

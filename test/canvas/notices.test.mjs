import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeNotices } from '../../front/canvas/edges.js';
import { contour } from '../../front/canvas/ink.js';
import { doneText } from '../../shared/status.js';

const memory = new Map();
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
const { AWAY, awayNews, watchReturn } = await import('../../shared/away.js');

const FRAME = [40, 40, 1400, 860];
const crowd = (n) => Array.from({ length: n }, (_, i) => ({ key: `p${i}`, w: 80 + (i * 37) % 120, x: 720 + Math.cos(i * 2.4) * 4000, y: 450 + Math.sin(i * 2.4) * 3000 }));
const apart = (a, b) => a[0] >= b[2] || a[2] <= b[0] || a[1] >= b[3] || a[3] <= b[1];

test('edge notices: all on screen, without overlap or covering buttons', () => {
  const dock = [1100, 820, 1440, 900];
  for (const n of [1, 5, 14]) {
    const spots = placeNotices(crowd(n), FRAME, [dock]), boxes = [...spots.values()].map((s) => s.box);
    assert.equal(spots.size, n);
    for (const [i, b] of boxes.entries()) {
      assert.ok(b[0] >= 0 && b[1] >= 0 && b[2] <= 1440 && b[3] <= 900, `off screen: ${b}`);
      assert.ok(apart(b, dock), 'covers the buttons');
      for (const o of boxes.slice(i + 1)) assert.ok(apart(b, o), `overlap: ${b} y ${o}`);
    }
  }
});

test('edge notices: each points toward its project', () => {
  const at = (x, y) => placeNotices([{ key: 'a', w: 100, x, y }], FRAME).get('a');
  assert.ok(at(9000, 450).x > 1390 && at(9000, 450).left, 'on the right, text inward');
  assert.ok(at(-9000, 450).x < 50 && !at(-9000, 450).left);
  assert.ok(at(720, -9000).y < 50);
  assert.ok(at(720, 9000).y > 850);
  assert.ok(placeNotices([{ key: 'a', w: 100, x: 720, y: 450 }], FRAME).get('a'), 'dead center does not break it');
});

test('edge notices: small moves do not make them jump, and the most urgent win when they do not fit', () => {
  let list = crowd(8), before = placeNotices(list, FRAME);
  for (let k = 0; k < 40; k++) {
    list = list.map((n) => ({ ...n, x: n.x + 6, y: n.y - 4, s: before.get(n.key).s }));
    const now = placeNotices(list, FRAME);
    for (const n of list) assert.ok(Math.hypot(now.get(n.key).x - before.get(n.key).x, now.get(n.key).y - before.get(n.key).y) < 60, n.key);
    before = now;
  }
  const tight = placeNotices(crowd(30), [40, 40, 350, 300]);
  assert.ok(tight.size < 30 && tight.has('p0'));
  assert.equal(placeNotices([], FRAME).size, 0);
  assert.doesNotThrow(() => placeNotices(crowd(3), [40, 40, 40, 40]));
});

test('away: who waits for you first, then what finished, nothing still running', () => {
  const NOW = 1_800_000_000_000, H = 3_600_000, s = (id, h, more = {}) => ({ id, kind: 'agent', state: 'done', color: 'sage', lastActive: NOW - h * H, ...more });
  const list = [s('finished', 3), s('recent', 1), s('from before', 30), s('running', 1, { state: 'working', color: 'indigo' }), s('hijo', 1, { parentId: 'finished' }),
    s('error', 2, { color: 'sienna' }), s('question', 5, { color: 'vermilion', state: 'working' }), s('modelo', 1, { kind: 'model' }), s('later', -1)];
  assert.deepEqual(awayNews(list, NOW - 8 * H, NOW, (x) => x.color).map((x) => x.id), ['question', 'error', 'recent', 'finished']);
  assert.deepEqual(awayNews([], 0, NOW, () => 'sage'), []);
});

test('away: only after a long absence, and every look restarts the count', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 1_800_000_000_000 });
  let look; const returns = [];
  const pass = (ms) => { for (let k = 0; k < ms; k += 30_000) t.mock.timers.tick(30_000); };
  globalThis.document = { hidden: false, addEventListener: (_, f) => { look = f; } };
  watchReturn((since, until) => returns.push(until - since));
  assert.equal(returns.length, 0, 'the first visit summarizes nothing');
  pass(60 * 60_000);
  assert.equal(returns.length, 0, 'with the page visible there is no absence');
  document.hidden = true;
  pass(AWAY - 60_000); document.hidden = false; look();
  assert.equal(returns.length, 0);
  document.hidden = true;
  pass(3 * AWAY); document.hidden = false; look(); look();
  assert.equal(returns.length, 1);
  assert.ok(returns[0] >= 3 * AWAY);
  memory.set('agentCanvas.seen', 'roto');
  assert.doesNotThrow(look);
  delete globalThis.document;
});

test('text for finished work', () => {
  const now = 1_800_000_000_000;
  assert.equal(doneText(now - 5000, now), 'Just finished');
  assert.equal(doneText(now - 7 * 3_600_000, now), '7 hours ago');
});

test('the dry rim of Ink follows the whole silhouette, even with loose specks or an empty stain', () => {
  const N = 192, disc = new Uint8ClampedArray(N * N);
  const fill = (cx, cy, r) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (Math.hypot(x - cx, y - cy) < r) disc[y * N + x] = 255; };
  assert.deepEqual(contour(disc, N), []);
  fill(12, 6, 2); fill(96, 96, 60);
  const path = contour(disc, N), radius = path.map(([x, y]) => Math.hypot(x, y));
  assert.ok(path.length > 300);
  assert.ok(Math.min(...radius) > 0.88 && Math.max(...radius) < 0.97, `${Math.min(...radius)} a ${Math.max(...radius)}`);
  const turns = new Set(path.map(([x, y]) => Math.floor((Math.atan2(y, x) + Math.PI) * 4)));
  assert.ok(turns.size >= 25, 'goes all the way round');
});

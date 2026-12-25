import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ink } from '../../front/canvas/ink.js';
import { REEF_COLOR, COLORS } from '../../shared/palette.js';

globalThis.Path2D = class { pts = []; lineTo(x, y) { this.pts.push([x, y]); } moveTo() {} arc() {} closePath() {} };
const agent = (id, x, y, more) => ({ id, x, y, u: 20, cn: 'sage', was: 'sage', mix: 1, vis: 1, ...more });
function draw(e, p, px = 2, ...rest) {
  const fills = [], ctx = { save() {}, restore() {}, translate() {}, fill(path) { fills.push({ path, col: this.fillStyle, a: this.globalAlpha }); } };
  ink.drawLink({ ctx, px }, e, p, 1, ...rest);
  return fills;
}
const across = ({ pts }, i) => Math.hypot(pts[i][0] - pts.at(-1 - i)[0], pts[i][1] - pts.at(-1 - i)[1]);
const middle = ({ pts }, i) => [0, 1].map((k) => (pts[i][k] + pts.at(-1 - i)[k]) / 2);

test('Ink link: runs from parent to child and thins on the way', () => {
  const [{ path }] = draw(agent('hijo', 300, 120), agent('padre', 100, 50)), end = path.pts.length / 2 - 1, tip = middle(path, end);
  assert.ok(Math.hypot(...middle(path, 0)) < 1e-6, 'leaves the center of the parent');
  assert.ok(Math.hypot(tip[0] - 200, tip[1] - 70) < 1e-6, 'reaches the center of the child');
  assert.ok(across(path, 0) < 1e-6 && across(path, end) < 1e-6, 'both ends are pointed, never cut');
  const early = Math.round(end * 0.2), late = Math.round(end * 0.8);
  assert.ok(across(path, early) > across(path, late) * 2);
  const [far] = draw(agent('hijo', 300, 120), agent('padre', 100, 50), 0.02);
  assert.ok(across(far.path, Math.round(end / 2)) * 0.02 > 1.2, 'does not vanish from afar');
  assert.ok(across(far.path, end) < 1e-6, 'is not cut from afar either');
});

test('Ink link: wears the parent color and changes with it', () => {
  const son = agent('hijo', 300, 120, { cn: 'indigo', was: 'indigo' }), colorOf = (more, ...rest) => new Set(draw(son, agent('padre', 0, 0, more), 2, ...rest).map((f) => f.col));
  assert.deepEqual([...colorOf({ cn: 'madder' })], [COLORS.madder.toLowerCase()]);
  assert.deepEqual([...colorOf({ cn: 'madder', mix: 0 })], [COLORS.sage.toLowerCase()], 'just changed, still the previous one');
  assert.deepEqual([...colorOf({ cn: 'madder' }, REEF_COLOR)], [REEF_COLOR.madder.toLowerCase()], 'from another project, the one of its style');
});

test('Ink link: grows when the child appears and is rebuilt only when something moves', () => {
  const p = agent('padre', 0, 0), e = agent('hijo', 200, 0, { vis: 0 });
  assert.equal(draw(e, p).length, 0);
  assert.equal(draw(agent('otro', 200, 0), { ...p, vis: 0 }).length, 0);
  const reach = () => { const [{ path }] = draw(e, p); return middle(path, path.pts.length / 2 - 1)[0]; };
  e.vis = 0.4; const some = reach();
  e.vis = 1; const all = reach(), kept = draw(e, p)[0].path;
  assert.ok(some > 10 && some < all && Math.abs(all - 200) < 1e-6);
  p.x += 500; e.x += 500;
  assert.equal(draw(e, p)[0].path, kept, 'dragging the whole project does not rebuild it');
  e.x += 5;
  assert.notEqual(draw(e, p)[0].path, kept);
});

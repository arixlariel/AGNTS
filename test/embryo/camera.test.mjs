import test from 'node:test';
import assert from 'node:assert/strict';
import { createCamera, MAX_ZOOM } from '../../front/embryo/scene/camera.js';

const home = [0, 0, 1344, 756];
const make = (vw = 1344, vh = 756, bounds = home) => { const c = createCamera(); c.frame(vw, vh, home, bounds); c.goHome(true); return c; };

test('the first view is exactly the concept', () => {
  const c = make();
  assert.deepEqual([c.x, c.y, c.zoom, c.fit], [672, 378, 1, 1]);
  assert.deepEqual(c.toScreen(0, 0), [0, 0]);
  assert.deepEqual(c.toWorld(1344, 756), [1344, 756]);
});

test('zoom is bounded and keeps the point under the cursor', () => {
  const c = make();
  const before = c.toWorld(300, 200);
  c.zoomAt(2, 300, 200); Object.assign(c, { x: c.tx, y: c.ty, zoom: c.tz });
  c.toWorld(300, 200).forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 1e-6));
  c.zoomAt(1000); assert.equal(c.tz, MAX_ZOOM);
  c.zoomAt(1e-6); assert.equal(c.tz, c.min);
});

test('zoomed all the way out everything fits and panning goes nowhere', () => {
  const c = make(1344, 756, [0, 0, 2728, 1552]);
  c.zoomAt(1e-6); Object.assign(c, { x: c.tx, y: c.ty, zoom: c.tz });
  const at = [c.tx, c.ty];
  c.pan(500, 500);
  assert.deepEqual([c.tx, c.ty], at);
});

test('easing arrives and then reports it is still', () => {
  const c = make();
  c.to(900, 500, 3);
  let steps = 0;
  while (c.step(1 / 60) && steps < 600) steps++;
  assert.ok(steps < 200);
  assert.equal(c.zoom, 3);
});

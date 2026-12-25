import test from 'node:test';
import assert from 'node:assert/strict';
import { createSprites } from '../../front/canvas/sprites.js';

const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

test('what is seen is painted first, then what zooming out shows, then sharpening', () => {
  const sprites = createSprites(), done = [], paint = (name) => () => done.push(name), ask = (key, need, o) => sprites.get(key, 10, 10, paint(`${key}@${need}`), 4, need, { exact: true, ...o });
  sprites.begin(); ask('a', 0.1); sprites.run(50);
  sprites.begin();
  ask('lejos', 0.1, { ahead: true, order: 0 });
  assert.equal(sprites.missing, false, 'what is unseen does not hurry');
  assert.ok(ask('a', 4), 'meanwhile the available resolution shows');
  assert.equal(ask('b', 0.1, { order: 900 }), null);
  assert.equal(sprites.missing, true);
  sprites.run(50);
  assert.deepEqual(done, ['a@0.1', 'b@0.1', 'lejos@0.1', 'a@4']);
});

test('what was prepared ahead survives between frames, and what leaves the view is not repainted', () => {
  const sprites = createSprites(), done = [], ask = (key, need, o) => sprites.get(key, 10, 10, () => done.push(key), 4, need, { exact: true, ...o });
  sprites.begin(); ask('lejos', 0.1, { ahead: true }); ask('dejado', 0.1);
  sprites.begin(); sprites.run(50);
  assert.deepEqual(done, ['lejos'], 'what is no longer requested is forgotten');
  sprites.begin(); assert.ok(ask('lejos', 4, { lazy: true })); sprites.run(50);
  assert.deepEqual(done, ['lejos'], 'vale como estaba');
});

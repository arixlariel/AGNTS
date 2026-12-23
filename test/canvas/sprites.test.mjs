import test from 'node:test';
import assert from 'node:assert/strict';
import { createSprites } from '../../front/canvas/sprites.js';

// Lo justo de un navegador para que se pueda «pintar» sin él
const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

test('primero se pinta lo que se ve, luego lo que se verá al alejar y al final lo que solo gana nitidez', () => {
  const sprites = createSprites(), done = [], paint = (name) => () => done.push(name), ask = (key, need, o) => sprites.get(key, 10, 10, paint(`${key}@${need}`), 4, need, { exact: true, ...o });
  sprites.begin(); ask('a', 0.1); sprites.run(50);
  sprites.begin();
  ask('lejos', 0.1, { ahead: true, order: 0 });
  assert.equal(sprites.missing, false, 'lo que no se ve no mete prisa');
  assert.ok(ask('a', 4), 'mientras tanto se ve la resolución que haya');
  assert.equal(ask('b', 0.1, { order: 900 }), null);
  assert.equal(sprites.missing, true);
  sprites.run(50);
  assert.deepEqual(done, ['a@0.1', 'b@0.1', 'lejos@0.1', 'a@4']);
});

test('lo preparado por adelantado no se olvida entre fotogramas, y lo que sale de la vista no se vuelve a pintar', () => {
  const sprites = createSprites(), done = [], ask = (key, need, o) => sprites.get(key, 10, 10, () => done.push(key), 4, need, { exact: true, ...o });
  sprites.begin(); ask('lejos', 0.1, { ahead: true }); ask('dejado', 0.1);
  sprites.begin(); sprites.run(50);
  assert.deepEqual(done, ['lejos'], 'lo que se dejó de pedir se olvida');
  sprites.begin(); assert.ok(ask('lejos', 4, { lazy: true })); sprites.run(50);
  assert.deepEqual(done, ['lejos'], 'vale como estaba');
});

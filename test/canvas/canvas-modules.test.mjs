// Piezas del lienzo que se pueden probar sin navegador: el guardado de posiciones y el motor de dibujos.
import { test } from 'node:test';
import assert from 'node:assert/strict';

/* ───── guardado ───── */

const memory = new Map();
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
const { createStore } = await import('../../front/canvas/layout-store.js');

function serve(saved, { ok = true } = {}) {
  const posts = [];
  globalThis.fetch = async (url, opts = {}) => {
    if (opts.method === 'PATCH') { posts.push(JSON.parse(opts.body)); return { ok: true }; }
    if (!ok) throw new Error('sin servidor');
    return { ok: true, json: async () => structuredClone(saved) };
  };
  return posts;
}

test('lo guardado vuelve igual, y solo se escribe cuando algo cambia', async () => {
  const posts = serve({ 'pos2:dir:/a': [10, -20.5], 'item5:s1': [123.4, -87.6], 'rt5:dir:/a': [900, 2] });
  const store = createStore();
  await store.ready;
  assert.deepEqual(store.get('pos', 'dir:/a'), [10, -20.5]);
  store.get('lt', 's1').forEach((v, i) => assert.ok(Math.abs(v - [0.1234, -0.0876][i]) < 1e-12, 'los sitios de los agentes van en milésimas de radio'));
  assert.equal(store.get('pos', 'dir:/b'), null);
  store.set('pos', 'dir:/a', [10.04, -20.5]); store.set('lt', 's1', store.get('lt', 's1'));
  store.flush();
  assert.equal(posts.length, 0, 'abrir el lienzo no reescribe nada');
  store.set('pos', 'dir:/a', [11, 0]);
  store.flush(performance.now() + 5000); store.flush(performance.now() + 5001);
  assert.deepEqual(posts, [{ 'pos2:dir:/a': [11, 0] }], 'solo viaja lo que ha cambiado');
});

test('los valores rotos se ignoran', async () => {
  const posts = serve({ 'pos2:dir:/a': [null, 3], 'pos2:dir:/c': 'x', 'rt5:dir:/a': [513089, 0] });
  const store = createStore();
  await store.ready;
  assert.equal(store.get('pos', 'dir:/a'), null);
  assert.equal(store.get('pos', 'dir:/c'), null);
  assert.equal(store.get('radius', 'dir:/a'), null, 'un tamaño sin silueta dejaba el proyecto sin pintar');
  store.flush();
  assert.equal(posts.length, 0);
});

test('si el servidor no responde se usa la copia del navegador y no se envía nada', async () => {
  memory.set('agentCanvas.pos', JSON.stringify({ 'pos2:dir:/a': [7, 8] }));
  const posts = serve(null, { ok: false }), store = createStore();
  await store.ready;
  assert.deepEqual(store.get('pos', 'dir:/a'), [7, 8]);
  store.set('pos', 'dir:/a', [9, 9]); store.flush();
  assert.equal(posts.length, 0);
  assert.deepEqual(JSON.parse(memory.get('agentCanvas.pos'))['pos2:dir:/a'], [9, 9]);
  memory.set('agentCanvas.pos', '{roto');
  const other = createStore();
  await other.ready;
  assert.equal(other.get('pos', 'dir:/a'), null);
});

test('con miles de agentes antiguos se olvidan los que ya no están, nunca los que se ven', async () => {
  const old = Object.fromEntries(Array.from({ length: 4200 }, (_, i) => [`item5:viejo${i}`, [i % 900, 1]]));
  const posts = serve({ ...old, 'pos2:dir:/a': [1, 2] }), store = createStore();
  await store.ready;
  store.get('lt', 'viejo0'); store.get('pos', 'dir:/a'); store.set('lt', 'nuevo', [0.5, 0.5]);
  store.flush();
  assert.equal(Object.keys(store.all).length, 4000);
  for (const k of ['item5:viejo0', 'pos2:dir:/a', 'item5:nuevo']) assert.ok(k in store.all, k);
  assert.equal(Object.values(posts[0]).filter((v) => v === null).length, 202, 'y se le dice al servidor cuáles olvidar');
});

test('si el servidor se cae mientras guarda, lo pendiente va con lo siguiente', async () => {
  const posts = serve({}), store = createStore(), up = globalThis.fetch;
  await store.ready;
  globalThis.fetch = async () => { throw new Error('reiniciando'); };
  store.set('pos', 'dir:/a', [1, 1]); store.set('pos', 'dir:/b', [2, 2]);
  store.flush();
  await new Promise((r) => setTimeout(r, 5));
  globalThis.fetch = up;
  store.set('pos', 'dir:/b', [3, 3]);
  store.flush();
  assert.deepEqual(posts, [{ 'pos2:dir:/b': [3, 3], 'pos2:dir:/a': [1, 1] }]);
});

/* ───── motor de dibujos ───── */

let alive = 0;
globalThis.document = { createElement() {
  const cv = { _w: 0, _h: 0 };
  for (const side of ['width', 'height']) Object.defineProperty(cv, side, { get: () => cv[`_${side[0]}`], set(v) { const was = cv._w * cv._h; cv[`_${side[0]}`] = v; alive += cv._w * cv._h - was; } });
  cv.getContext = () => new Proxy({ canvas: cv }, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => { t[k] = v; return true; } });
  return cv;
} };
const { createSprites } = await import('../../front/canvas/sprites.js');

test('un dibujo no se pinta hasta que toca, y se pinta una sola vez por resolución', () => {
  const sprites = createSprites(); let painted = 0;
  const get = (need) => { sprites.begin(); return sprites.get('a', 100, 80, () => painted++, 4, need); };
  assert.equal(get(1), null, 'todavía no está');
  sprites.run(50);
  const one = get(1);
  assert.ok(one && painted === 1);
  assert.equal(get(1), one);
  sprites.run(50);
  assert.equal(painted, 1);
  assert.ok(get(4), 'mientras llega el nítido se usa el que hay');
  sprites.run(50);
  assert.ok(get(4).width > one.width && painted === 2, 'al acercarse se pinta más fino');
  assert.ok(get(0.3).width <= one.width);
});

test('un dibujo pesado se reparte entre fotogramas', () => {
  const sprites = createSprites(); let steps = 0;
  const slow = function* () { for (let i = 0; i < 6; i++) { const end = performance.now() + 4; while (performance.now() < end); steps++; yield; } };
  let frames = 0;
  for (; frames < 40; frames++) { sprites.begin(); if (sprites.get('lento', 50, 50, slow, 1, 1)) break; const before = steps; sprites.run(5); assert.ok(steps - before <= 2, 'cada paso dura 4 ms: en 5 no caben más de dos'); }
  assert.ok(frames >= 3 && steps === 6, `${frames} fotogramas`);
});

test('la memoria no crece sin fin: lo que no se ve se suelta', () => {
  const before = alive, sprites = createSprites();
  for (let i = 0; i < 400; i++) { sprites.begin(); sprites.get(`g${i}`, 1000, 1000, () => {}, 1, 1); sprites.run(50); }
  assert.ok((alive - before) * 4 <= 300 * 2 ** 20, `${((alive - before) * 4 / 2 ** 20).toFixed()} MB vivos`);
  sprites.begin();
  assert.ok(sprites.get('g399', 1000, 1000, () => {}, 1, 1)?.width, 'lo último sigue ahí');
});

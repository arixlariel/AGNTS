// Lo que te avisa: las gotas del borde y el resumen de «mientras no estabas».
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

test('avisos del borde: todos en pantalla, sin pisarse ni tapar los botones', () => {
  const dock = [1100, 820, 1440, 900];
  for (const n of [1, 5, 14]) {
    const spots = placeNotices(crowd(n), FRAME, [dock]), boxes = [...spots.values()].map((s) => s.box);
    assert.equal(spots.size, n);
    for (const [i, b] of boxes.entries()) {
      assert.ok(b[0] >= 0 && b[1] >= 0 && b[2] <= 1440 && b[3] <= 900, `fuera de la pantalla: ${b}`);
      assert.ok(apart(b, dock), 'tapa los botones');
      for (const o of boxes.slice(i + 1)) assert.ok(apart(b, o), `se pisan: ${b} y ${o}`);
    }
  }
});

test('avisos del borde: cada uno sale hacia donde está su proyecto', () => {
  const at = (x, y) => placeNotices([{ key: 'a', w: 100, x, y }], FRAME).get('a');
  assert.ok(at(9000, 450).x > 1390 && at(9000, 450).left, 'a la derecha, con el texto hacia dentro');
  assert.ok(at(-9000, 450).x < 50 && !at(-9000, 450).left);
  assert.ok(at(720, -9000).y < 50);
  assert.ok(at(720, 9000).y > 850);
  assert.ok(placeNotices([{ key: 'a', w: 100, x: 720, y: 450 }], FRAME).get('a'), 'justo en el centro no se rompe');
});

test('avisos del borde: al moverse un poco no saltan, y si no caben mandan los más urgentes', () => {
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

test('mientras no estabas: primero quien te espera, luego lo terminado, y nada de lo que sigue en marcha', () => {
  const NOW = 1_800_000_000_000, H = 3_600_000, s = (id, h, more = {}) => ({ id, kind: 'agent', state: 'done', color: 'salvia', lastActive: NOW - h * H, ...more });
  const list = [s('hecho', 3), s('reciente', 1), s('de antes', 30), s('en marcha', 1, { state: 'working', color: 'indigo' }), s('hijo', 1, { parentId: 'hecho' }),
    s('error', 2, { color: 'siena' }), s('pregunta', 5, { color: 'bermellon', state: 'working' }), s('modelo', 1, { kind: 'model' }), s('después', -1)];
  assert.deepEqual(awayNews(list, NOW - 8 * H, NOW, (x) => x.color).map((x) => x.id), ['pregunta', 'error', 'reciente', 'hecho']);
  assert.deepEqual(awayNews([], 0, NOW, () => 'salvia'), []);
});

test('mientras no estabas: solo avisa tras una ausencia larga, y cada mirada vuelve a contar desde cero', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 1_800_000_000_000 });
  let look; const returns = [];
  const pass = (ms) => { for (let k = 0; k < ms; k += 30_000) t.mock.timers.tick(30_000); }; // a pasos: el reloj simulado salta de golpe
  globalThis.document = { hidden: false, addEventListener: (_, f) => { look = f; } };
  watchReturn((since, until) => returns.push(until - since));
  assert.equal(returns.length, 0, 'la primera visita no resume nada');
  pass(60 * 60_000);
  assert.equal(returns.length, 0, 'con la página a la vista no hay ausencia');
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

test('texto de lo terminado', () => {
  const now = 1_800_000_000_000;
  assert.equal(doneText(now - 5000, now), 'Acaba de terminar');
  assert.equal(doneText(now - 7 * 3_600_000, now), 'Hace 7 horas');
});

test('el borde seco de Tinta sigue la silueta entera, aunque haya motas sueltas o la mancha esté vacía', () => {
  const N = 192, disc = new Uint8ClampedArray(N * N);
  const fill = (cx, cy, r) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (Math.hypot(x - cx, y - cy) < r) disc[y * N + x] = 255; };
  assert.deepEqual(contour(disc, N), []);
  fill(12, 6, 2); fill(96, 96, 60);
  const path = contour(disc, N), radius = path.map(([x, y]) => Math.hypot(x, y));
  assert.ok(path.length > 300);
  assert.ok(Math.min(...radius) > 0.88 && Math.max(...radius) < 0.97, `${Math.min(...radius)} a ${Math.max(...radius)}`);
  const turns = new Set(path.map(([x, y]) => Math.floor((Math.atan2(y, x) + Math.PI) * 4)));
  assert.ok(turns.size >= 25, 'da la vuelta completa');
});

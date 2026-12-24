// La línea de Tinta: la tinta del padre corre hasta su agente, ancha al salir y en punta por los dos cabos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ink } from '../../front/canvas/ink.js';
import { REEF_COLOR, COLORS } from '../../shared/palette.js';

globalThis.Path2D = class { pts = []; lineTo(x, y) { this.pts.push([x, y]); } moveTo() {} arc() {} closePath() {} };
const agent = (id, x, y, more) => ({ id, x, y, u: 20, cn: 'salvia', was: 'salvia', mix: 1, vis: 1, ...more });
function draw(e, p, px = 2, ...rest) {
  const fills = [], ctx = { save() {}, restore() {}, translate() {}, fill(path) { fills.push({ path, col: this.fillStyle, a: this.globalAlpha }); } };
  ink.drawLink({ ctx, px }, e, p, 1, ...rest);
  return fills;
}
const across = ({ pts }, i) => Math.hypot(pts[i][0] - pts.at(-1 - i)[0], pts[i][1] - pts.at(-1 - i)[1]);
const middle = ({ pts }, i) => [0, 1].map((k) => (pts[i][k] + pts.at(-1 - i)[k]) / 2);

test('línea de Tinta: va del padre al hijo y se afina por el camino', () => {
  const [{ path }] = draw(agent('hijo', 300, 120), agent('padre', 100, 50)), end = path.pts.length / 2 - 1, tip = middle(path, end);
  assert.ok(Math.hypot(...middle(path, 0)) < 1e-6, 'sale del centro del padre');
  assert.ok(Math.hypot(tip[0] - 200, tip[1] - 70) < 1e-6, 'llega al centro del hijo');
  assert.ok(across(path, 0) < 1e-6 && across(path, end) < 1e-6, 'los dos cabos acaban en punta, sin corte');
  const early = Math.round(end * 0.2), late = Math.round(end * 0.8);
  assert.ok(across(path, early) > across(path, late) * 2);
  const [far] = draw(agent('hijo', 300, 120), agent('padre', 100, 50), 0.02);
  assert.ok(across(far.path, Math.round(end / 2)) * 0.02 > 1.2, 'de lejos no desaparece');
  assert.ok(across(far.path, end) < 1e-6, 'de lejos tampoco se corta');
});

test('línea de Tinta: lleva el color del padre y cambia con él', () => {
  const son = agent('hijo', 300, 120, { cn: 'indigo', was: 'indigo' }), colorOf = (more, ...rest) => new Set(draw(son, agent('padre', 0, 0, more), 2, ...rest).map((f) => f.col));
  assert.deepEqual([...colorOf({ cn: 'garanza' })], [COLORS.garanza.toLowerCase()]);
  assert.deepEqual([...colorOf({ cn: 'garanza', mix: 0 })], [COLORS.salvia.toLowerCase()], 'recién cambiado, aún el de antes');
  assert.deepEqual([...colorOf({ cn: 'garanza' }, REEF_COLOR)], [REEF_COLOR.garanza.toLowerCase()], 'desde otro proyecto, el de su estilo');
});

test('línea de Tinta: crece cuando aparece el hijo y solo se rehace si algo se mueve', () => {
  const p = agent('padre', 0, 0), e = agent('hijo', 200, 0, { vis: 0 });
  assert.equal(draw(e, p).length, 0);
  assert.equal(draw(agent('otro', 200, 0), { ...p, vis: 0 }).length, 0);
  const reach = () => { const [{ path }] = draw(e, p); return middle(path, path.pts.length / 2 - 1)[0]; };
  e.vis = 0.4; const some = reach();
  e.vis = 1; const all = reach(), kept = draw(e, p)[0].path;
  assert.ok(some > 10 && some < all && Math.abs(all - 200) < 1e-6);
  p.x += 500; e.x += 500;
  assert.equal(draw(e, p)[0].path, kept, 'arrastrar el proyecto entero no la rehace');
  e.x += 5;
  assert.notEqual(draw(e, p)[0].path, kept);
});

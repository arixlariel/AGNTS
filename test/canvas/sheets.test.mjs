import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OTHERS, layoutFlow } from '../../front/canvas/sheets-layout.js';
import { flowOf } from '../../backend/lib/sheets.mjs';

const row = (id, tool, project, d7, h5 = 0) => ({ id, tool, project, title: id, d7, h5 });

test('Caudal: las tres columnas suman lo mismo, caben en el alto y lo pequeño se junta', () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(`s${i}`, ['claude', 'codex'][i % 2], `p${i % 9}`, 1000 + i * 100));
  const L = layoutFlow(rows, 800);
  const sum = (list) => list.reduce((n, x) => n + x.v, 0);
  assert.equal(sum(L.tools), L.total);
  assert.equal(sum(L.projects), L.total);
  assert.equal(sum(L.talks), L.total);
  assert.ok(L.projects.some((p) => p.name === OTHERS));
  assert.ok(L.talks.every((c) => c.y >= -0.01 && c.y + c.h <= 800.01));
  assert.equal(layoutFlow(rows, 800, { window: 'h5' }), null); // nada en 5 h
});

test('Caudal: las tres columnas van de arriba abajo, también si tienen un solo nodo', () => {
  const many = Array.from({ length: 30 }, (_, i) => row(`s${i}`, ['claude', 'codex', 'antigravity'][i % 3], `p${i % 5}`, 100 + i * i * 40));
  const one = [row('a', 'claude', 'p', 900), row('b', 'claude', 'p', 300), row('c', 'claude', 'p', 200)];
  for (const rows of [many, one]) {
    const L = layoutFlow(rows, 600);
    for (const column of [L.tools, L.projects, L.talks]) {
      assert.ok(Math.abs(column[0].y) < 0.5);
      assert.ok(Math.abs(column.at(-1).y + column.at(-1).h - 600) < 0.5);
    }
  }
});

test('Caudal: cada herramienta de un proyecto enseña a quien más gasta, el resto se agrupa y cada tramo suma lo suyo', () => {
  const big = Array.from({ length: 6 }, (_, i) => row(`a${i}`, 'antigravity', 'p', 1000 - i));
  const small = [row('c0', 'claude', 'p', 300), ...Array.from({ length: 30 }, (_, i) => row(`x${i}`, 'claude', 'p', 1))];
  const L = layoutFlow([...big, ...small], 800, { rows: 6 });
  assert.ok(L.talks.some((c) => c.id === 'c0')); // aunque todo lo de Antigravity gaste más
  assert.equal(L.talks.length, 6);
  const rest = L.talks.find((c) => c.id === 'rest:p');
  assert.equal(rest.n, big.length + small.length - 5);
  // cada conversación suma lo mismo a los dos lados y en su herramienta
  const parts = L.ribbons.filter((r) => !r.side).flatMap((r) => r.parts.map((q) => ({ ...q, tool: r.tool })));
  for (const c of L.talks) for (const list of [parts, L.ribbons.filter((r) => r.side)]) assert.equal(list.filter((q) => q.talk === c.id).reduce((n, q) => n + q.v, 0), c.v);
  assert.deepEqual(parts.filter((q) => q.talk === 'c0').map((q) => q.tool), ['claude']);
});

test('Caudal: una conversación grande no se queda en el grupo aunque su herramienta gaste muchísimo más', () => {
  const rows = [row('top', 'antigravity', 'p', 2100), row('big', 'antigravity', 'p', 1800), ...Array.from({ length: 60 }, (_, i) => row(`m${i}`, 'antigravity', 'p', 400))];
  assert.ok(1800 < 0.08 * rows.reduce((n, r) => n + r.d7, 0));
  const L = layoutFlow(rows, 800);
  assert.deepEqual(L.talks.map((c) => c.id), ['top', 'big', 'rest:p']);
  assert.ok(L.talks.at(-1).more); // ya se ha nombrado a alguno: «60 agentes más»
  const quiet = layoutFlow(Array.from({ length: 80 }, (_, i) => row(`q${i}`, 'claude', `p${i % 8}`, i < 8 ? 9000 : 10)), 800);
  assert.ok(quiet.talks.filter((c) => c.project === OTHERS).every((c) => !c.more));
});

test('Caudal: sin consumo, una conversación no sale', () => {
  const sessions = [{ id: 'uno', tool: 'claude', project: 'a', title: 'uno' }, { id: 'dos', tool: 'codex', project: 'b', title: 'dos' }];
  assert.deepEqual(flowOf(sessions, new Map([['uno', { h5: 0, d7: 0 }], ['dos', { h5: 1, d7: 5 }]])).map((r) => [r.id, r.d7]), [['dos', 5]]);
});

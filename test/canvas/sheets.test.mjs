import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutFlow, naturalHeight } from '../../front/canvas/sheets-layout.js';
import { flowOf } from '../../backend/lib/sheets.mjs';

const row = (id, tool, project, d7, h5 = 0) => ({ id, tool, project, title: id, d7, h5 });

test('Caudal: las tres columnas suman lo mismo y caben en el alto, con todos los proyectos', () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(`s${i}`, ['claude', 'codex'][i % 2], `p${i % 9}`, 1000 + i * 100));
  const L = layoutFlow(rows, 800);
  const sum = (list) => list.reduce((n, x) => n + x.v, 0);
  assert.equal(sum(L.tools), L.total);
  assert.equal(sum(L.projects), L.total);
  assert.equal(sum(L.talks), L.total);
  assert.equal(L.projects.length, 9);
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
  const L = layoutFlow([...big, ...small], 800);
  assert.ok(L.talks.some((c) => c.id === 'c0')); // aunque todo lo de Antigravity gaste más
  assert.equal(L.talks.length, big.length + 2); // los seis y c0 pasan del 2 % de su proyecto
  const rest = L.talks.find((c) => c.id === 'rest:p');
  assert.equal(rest.n, small.length - 1);
  // cada conversación suma lo mismo a los dos lados y en su herramienta
  const parts = L.ribbons.filter((r) => !r.side).flatMap((r) => r.parts.map((q) => ({ ...q, tool: r.tool })));
  for (const c of L.talks) for (const list of [parts, L.ribbons.filter((r) => r.side)]) assert.equal(list.filter((q) => q.talk === c.id).reduce((n, q) => n + q.v, 0), c.v);
  assert.deepEqual(parts.filter((q) => q.talk === 'c0').map((q) => q.tool), ['claude']);
});

test('Caudal: sale con su nombre todo el que gasta un 2 % de su proyecto, sin tope', () => {
  const rows = [...Array.from({ length: 40 }, (_, i) => row(`m${i}`, 'antigravity', 'p', 100)), ...Array.from({ length: 30 }, (_, i) => row(`n${i}`, 'antigravity', 'p', 5)), row('solo', 'claude', 'otro', 3)];
  const L = layoutFlow(rows, 900);
  assert.equal(L.talks.filter((c) => c.project === 'p' && !c.id.startsWith('rest:')).length, 40); // 100 de 4150 es un 2,4 %
  assert.equal(L.talks.find((c) => c.id === 'rest:p').n, 30);
  assert.ok(L.talks.find((c) => c.id === 'rest:p').more);
  assert.ok(naturalHeight(rows) > 900); // no cabe en una pantalla: se desplaza
});

test('Caudal: un subagente va detrás de su padre, con sangría, y arrastra a su padre aunque gaste poco', () => {
  const rows = [row('a', 'claude', 'p', 1000), row('dad', 'claude', 'p', 1), { ...row('kid', 'claude', 'p', 500), parent: 'dad' }, row('b', 'claude', 'p', 200)];
  const L = layoutFlow(rows, 500);
  assert.deepEqual(L.talks.map((c) => [c.id, c.depth]), [['a', 0], ['dad', 0], ['kid', 1], ['b', 0]]);
});

test('Caudal: en el nodo de un proyecto, lo que entra y lo que sale de cada herramienta ocupan el mismo sitio', () => {
  const rows = [row('a', 'claude', 'p', 900), row('b', 'codex', 'p', 700), row('c', 'claude', 'p', 300)];
  const L = layoutFlow(rows, 500);
  for (const rb of L.ribbons.filter((r) => !r.side)) {
    const out = L.ribbons.filter((r) => r.side && r.tool === rb.tool);
    assert.ok(Math.abs(Math.min(...out.map((r) => r.y0)) - rb.y1) < 0.01);
    assert.ok(Math.abs(out.reduce((n, r) => n + r.h0, 0) - rb.h1) < 0.01);
  }
});

test('Caudal: sin consumo, una conversación no sale', () => {
  const sessions = [{ id: 'uno', tool: 'claude', project: 'a', title: 'uno' }, { id: 'dos', tool: 'codex', project: 'b', title: 'dos' }];
  sessions[1].parentId = 'uno';
  assert.deepEqual(flowOf(sessions, new Map([['uno', { h5: 0, d7: 0 }], ['dos', { h5: 1, d7: 5 }]])).map((r) => [r.id, r.d7, r.parent]), [['dos', 5, 'uno']]);
});

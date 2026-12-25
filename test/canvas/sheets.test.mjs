import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutFlow, naturalHeight } from '../../front/canvas/sheets-layout.js';
import { flowOf } from '../../backend/lib/sheets.mjs';

const row = (id, tool, project, d7, h5 = 0) => ({ id, tool, project, title: id, d7, h5 });

test('Flow: the three columns add up and fit the height, with every project', () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(`s${i}`, ['claude', 'codex'][i % 2], `p${i % 9}`, 1000 + i * 100));
  const L = layoutFlow(rows, 800);
  const sum = (list) => list.reduce((n, x) => n + x.v, 0);
  assert.equal(sum(L.tools), L.total);
  assert.equal(sum(L.projects), L.total);
  assert.equal(sum(L.talks), L.total);
  assert.equal(L.projects.length, 9);
  assert.ok(L.talks.every((c) => c.y >= -0.01 && c.y + c.h <= 800.01));
  assert.equal(layoutFlow(rows, 800, { window: 'h5' }), null);
});

test('Flow: the three columns run top to bottom, even with one node', () => {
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

test('Flow: each harness of a project shows its top spender, groups the rest and each band adds up', () => {
  const big = Array.from({ length: 6 }, (_, i) => row(`a${i}`, 'antigravity', 'p', 1000 - i));
  const small = [row('c0', 'claude', 'p', 300), ...Array.from({ length: 30 }, (_, i) => row(`x${i}`, 'claude', 'p', 1))];
  const L = layoutFlow([...big, ...small], 800);
  assert.ok(L.talks.some((c) => c.id === 'c0'));
  assert.equal(L.talks.length, big.length + 2);
  const rest = L.talks.find((c) => c.id === 'rest:p');
  assert.equal(rest.n, small.length - 1);
  const parts = L.ribbons.filter((r) => !r.side).flatMap((r) => r.parts.map((q) => ({ ...q, tool: r.tool })));
  for (const c of L.talks) for (const list of [parts, L.ribbons.filter((r) => r.side)]) assert.equal(list.filter((q) => q.talk === c.id).reduce((n, q) => n + q.v, 0), c.v);
  assert.deepEqual(parts.filter((q) => q.talk === 'c0').map((q) => q.tool), ['claude']);
});

test('Flow: everyone spending 2 % of the project is named, no cap', () => {
  const rows = [...Array.from({ length: 40 }, (_, i) => row(`m${i}`, 'antigravity', 'p', 100)), ...Array.from({ length: 30 }, (_, i) => row(`n${i}`, 'antigravity', 'p', 5)), row('solo', 'claude', 'otro', 3)];
  const L = layoutFlow(rows, 900);
  assert.equal(L.talks.filter((c) => c.project === 'p' && !c.id.startsWith('rest:')).length, 40);
  assert.equal(L.talks.find((c) => c.id === 'rest:p').n, 30);
  assert.ok(L.talks.find((c) => c.id === 'rest:p').more);
  assert.ok(naturalHeight(rows) > 900);
});

test('Flow: a subagent follows its parent, indented, and keeps the parent even if small', () => {
  const rows = [row('a', 'claude', 'p', 1000), row('dad', 'claude', 'p', 1), { ...row('kid', 'claude', 'p', 500), parent: 'dad' }, row('b', 'claude', 'p', 200)];
  const L = layoutFlow(rows, 500);
  assert.deepEqual(L.talks.map((c) => [c.id, c.depth]), [['a', 0], ['dad', 0], ['kid', 1], ['b', 0]]);
});

test('Flow: on a project node, what enters and leaves per harness take the same place', () => {
  const rows = [row('a', 'claude', 'p', 900), row('b', 'codex', 'p', 700), row('c', 'claude', 'p', 300)];
  const L = layoutFlow(rows, 500);
  for (const rb of L.ribbons.filter((r) => !r.side)) {
    const out = L.ribbons.filter((r) => r.side && r.tool === rb.tool);
    assert.ok(Math.abs(Math.min(...out.map((r) => r.y0)) - rb.y1) < 0.01);
    assert.ok(Math.abs(out.reduce((n, r) => n + r.h0, 0) - rb.h1) < 0.01);
  }
});

test('Flow: without usage a conversation is not shown', () => {
  const sessions = [{ id: 'uno', tool: 'claude', project: 'a', title: 'uno' }, { id: 'dos', tool: 'codex', project: 'b', title: 'dos' }];
  sessions[1].parentId = 'uno';
  assert.deepEqual(flowOf(sessions, new Map([['uno', { h5: 0, d7: 0 }], ['dos', { h5: 1, d7: 5 }]])).map((r) => [r.id, r.d7, r.parent]), [['dos', 5, 'uno']]);
});

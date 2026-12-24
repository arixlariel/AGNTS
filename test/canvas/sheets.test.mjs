import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OTHERS, layoutFlow, pack, split } from '../../front/canvas/sheets-layout.js';
import { flowOf, footprintsOf } from '../../backend/lib/sheets.mjs';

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

test('Huellas: las gotas no se pisan ni se salen, y el reparto cubre la hoja', () => {
  const spots = pack([30, 12, 9, 4, 4, 2, 1, 1], 200, 150);
  assert.equal(spots.length, 8);
  for (const a of spots) {
    assert.ok((a.x / 200) ** 2 + (a.y / 150) ** 2 <= 1);
    for (const b of spots) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r);
  }
  const cells = split([{ v: 5 }, { v: 2 }, { v: 1 }], 0, 0, 800, 600);
  assert.ok(Math.abs(cells.reduce((n, [, , , w, h]) => n + w * h, 0) - 480_000) < 1);
});

test('datos de las láminas: sin consumo no sale, y un archivo es del proyecto que lo contiene', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'huellas-')));
  const a = path.join(root, 'a'), b = path.join(root, 'b'), now = Date.now();
  for (const d of [a, b]) fs.mkdirSync(path.join(d, 'src'), { recursive: true });
  fs.writeFileSync(path.join(b, 'src', 'app.js'), '');
  const session = (id, cwd, events) => ({ id, cwd, project: path.basename(cwd), lastActive: now, events });
  const sessions = [
    session('uno', a, [{ t: now, kind: 'tool', text: `Bash cat ${path.join(b, 'src', 'app.js')} no-existe.js` }]),
    session('dos', b, [{ t: now, kind: 'tool', text: 'Edit app.js', files: [path.join(b, 'src', 'app.js')] }]),
  ];
  const projects = footprintsOf(sessions, now);
  assert.deepEqual(projects.map((p) => p.name), ['b']);
  assert.deepEqual(projects[0].files, [{ path: path.join('src', 'app.js'), name: 'app.js', n: 2, edits: 1, by: { uno: 1, dos: 1 } }]);
  assert.deepEqual(flowOf(sessions, new Map([['uno', { h5: 0, d7: 0 }], ['dos', { h5: 1, d7: 5 }]])).map((r) => [r.id, r.d7]), [['dos', 5]]);
  fs.rmSync(root, { recursive: true, force: true });
});

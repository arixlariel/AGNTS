import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createActivityIndex } from '../lib/activity.mjs';

const MIN = 60_000, HOUR = 60 * MIN;
const iso = (t) => new Date(t).toISOString();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ac-act-'));
const jl = (list) => list.map((x) => JSON.stringify(x)).join('\n') + '\n';
const use = (t, name, input) => ({ type: 'assistant', timestamp: iso(t), message: { content: [{ type: 'tool_use', id: 'x', name, input }] } });

test('actividad: encuentra a los agentes y subagentes que han tocado un archivo en 24 h', async () => {
  const dir = tmp(), now = Date.now();
  const f = (n, list) => { const p = path.join(dir, n); fs.writeFileSync(p, jl(list)); return p; };
  const refs = {
    'claude:main': { tool: 'claude', file: f('main.jsonl', [
      use(now - 30 * HOUR, 'Edit', { file_path: '/r/src/antiguo.js' }),
      use(now - 3 * HOUR, 'Edit', { file_path: '/r/src/app.js', new_string: 'secreto.txt' }),
      use(now - 5 * MIN, 'Bash', { command: 'node --check src/app.js' }),
      { type: 'user', timestamp: iso(now - 4 * MIN), message: { content: [{ type: 'tool_result', is_error: true, content: 'ECONNREFUSED' }] } },
      { type: 'user', timestamp: iso(now - 4 * MIN), message: { content: [{ type: 'tool_result', content: 'solo-salida' }] } },
      { type: 'user', timestamp: iso(now - 3 * MIN), message: { content: 'Arregla la animación' } },
    ]) },
    'claude:sub:a': { tool: 'claude', file: f('sub.jsonl', [use(now - 10 * MIN, 'Read', { file_path: 'C:\\r\\src\\app.js' })]) },
    'codex:c': { tool: 'codex', file: f('codex.jsonl', [
      { type: 'response_item', timestamp: iso(now - 9 * MIN), payload: { type: 'custom_tool_call', name: 'apply_patch', input: '*** Begin Patch\n*** Update File: src/app.js\n+x\n*** Update File: lib/otro.mjs\n+y' } },
      { type: 'response_item', timestamp: iso(now - 8 * MIN), payload: { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'npm test'] }) } },
    ]) },
  };
  const sessions = [
    { id: 'claude:main', lastActive: now }, { id: 'claude:sub:a', parentId: 'claude:main', lastActive: now }, { id: 'codex:c', lastActive: now },
    { id: 'antigravity:g', lastActive: now, events: [{ t: now - MIN, kind: 'tool', text: 'Edit app.js' }] },
  ];
  const ix = createActivityIndex({ fileOf: (id) => refs[id] || null });

  const app = await ix.search(sessions, 'app.js', now);
  assert.deepEqual(Object.keys(app).sort(), ['antigravity:g', 'claude:main', 'claude:sub:a', 'codex:c']);
  assert.equal(app['claude:main'].text, 'Editó app.js', 'editar pesa más que nombrarlo después');
  assert.equal(app['claude:main'].n, 2);
  assert.equal(app['claude:sub:a'].text, 'Leyó app.js');
  assert.deepEqual(Object.keys(await ix.search(sessions, 'src/app.js', now)).length, 3, 'por ruta, también de Windows');
  assert.deepEqual(Object.keys(await ix.search(sessions, 'otro.mjs', now)), ['codex:c']);
  assert.equal((await ix.search(sessions, 'npm test', now))['codex:c'].text, 'Ejecutó bash -lc npm test');
  assert.equal((await ix.search(sessions, 'ANIMACION', now))['claude:main'].text, 'Pediste: Arregla la animación');
  assert.ok((await ix.search(sessions, 'econnrefused', now))['claude:main']);
  for (const q of ['antiguo', 'secreto', 'solo-salida']) assert.deepEqual(await ix.search(sessions, q, now), {}, q);

  // lo nuevo entra al vuelo, aunque la última línea se escriba en dos veces, y lo viejo caduca
  const line = JSON.stringify(use(now, 'Write', { file_path: '/r/nuevo.css' })) + '\n';
  fs.appendFileSync(refs['claude:sub:a'].file, line.slice(0, 40));
  assert.deepEqual(await ix.search(sessions, 'nuevo.css', now), {});
  fs.appendFileSync(refs['claude:sub:a'].file, line.slice(40));
  assert.equal((await ix.search(sessions, 'nuevo.css', now))['claude:sub:a'].text, 'Editó nuevo.css');
  const later = now + 23 * HOUR;
  assert.equal((await ix.search(sessions.map((s) => ({ ...s, lastActive: later })), 'app.js', later))['claude:main'].text, 'Ejecutó node --check src/app.js');
});

test('actividad: en registros grandes salta lo anterior a 24 h sin perder nada de después', async () => {
  const file = path.join(tmp(), 'big.jsonl'), now = Date.now(), pad = 'z'.repeat(20_000);
  const list = [];
  for (let i = 0; i < 1500; i++) {
    const t = now - 60 * HOUR + i * 144_000; // 60 h repartidas
    list.push(use(t, 'Read', { file_path: `/r/f${i}.js` }), { type: 'user', timestamp: iso(t), message: { content: [{ type: 'tool_result', content: pad }] } });
  }
  fs.writeFileSync(file, jl(list));
  const ix = createActivityIndex({ fileOf: () => ({ tool: 'claude', file }) });
  const s = [{ id: 'a', lastActive: now }];
  const t0 = performance.now();
  assert.equal((await ix.search(s, '/r/f', now)).a.n, 600);
  console.log('30 MB:', Math.round(performance.now() - t0), 'ms');
  assert.ok((await ix.search(s, 'f900.js', now)).a);
  assert.equal((await ix.search(s, 'f899.js', now)).a, undefined);
});

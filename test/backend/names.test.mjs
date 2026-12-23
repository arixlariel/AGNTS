// Nombres de las conversaciones que solo tienen por título lo primero que se escribió.
import { HOME, iso, jsonl, project, put, run } from './home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isRaw, titleOf } from '../../backend/lib/names.mjs';

const FILE = path.join(HOME, '.agents', 'names.json');

test('un título en bruto se distingue de uno elegido', () => {
  for (const t of ['', null, 'me gusta', 'vamos, seo y tests…', 'Corrige y graba las animaciones del…', 'Sí, claro, público.', '<system>', 'Open http://localhost']) assert.ok(isRaw(t), String(t));
  for (const t of ['Pulir el panel', 'Rediseño Radical', '3D en la portada']) assert.ok(!isRaw(t), t);
});

test('el nombre se guarda, vale para todos y cede ante un título de verdad', async () => {
  const now = Date.now(), cwd = project('nombres'), ask = 'vamos, arregla el seo';
  put('.claude/projects/-p/sin-nombre.jsonl', jsonl([{ type: 'user', cwd, sessionId: 'sin-nombre', timestamp: iso(now - 60_000), message: { content: ask } }]));
  const cli = async (...a) => { const r = await run(['backend/cli.mjs', ...a, '--json']); return { code: r.code, ...JSON.parse(r.stdout || '{}') }; }, id = 'claude:sin-nombre';
  const mine = async () => (await cli('unnamed')).sessions.find((s) => s.id === id);
  assert.deepEqual(await mine(), { id, project: 'nombres', title: ask, asked: [ask] });
  assert.equal((await cli('name', 'claude:nadie', 'Algo')).code, 1);
  // otra aplicación ya había puesto los suyos
  put('.agents/names.json', JSON.stringify({ version: 1, names: { 'codex:otro': { name: 'De otra app', from: 'x', source: 'auto', at: 1 } } }));
  assert.equal((await cli('name', id, '  SEO del\nportfolio ')).name, 'SEO del portfolio');
  assert.deepEqual([await mine(), (await cli('brief', 'nombres')).sessions[0].title], [undefined, 'SEO del portfolio']);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(FILE)).names), ['codex:otro', id]);
  if (process.platform !== 'win32') assert.equal(fs.statSync(FILE).mode & 0o777, 0o600);
  assert.equal(titleOf(id, 'Título puesto a mano'), 'Título puesto a mano');
  for (const bad of ['{roto', '[]', '{"names":[]}', `{"names":{"${id}":5}}`, `{"names":{"${id}":{"name":7}}}`]) { fs.writeFileSync(FILE, `${bad}${' '.repeat(bad.length)}`); assert.equal(titleOf(id, ask), ask, bad); }
  assert.equal(titleOf('__proto__', ask), ask);
});

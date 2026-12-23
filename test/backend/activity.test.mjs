import { iso, jsonl, project, put } from './home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { searchActivity } from '../../backend/lib/activity.mjs';
import { collectSessions } from '../../backend/lib/sessions.mjs';

const MIN = 60_000, HOUR = 60 * MIN, app = project('mi-app');
let id = 0;
const uses = (t, name, input) => ({ type: 'assistant', cwd: app, timestamp: iso(t), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `t${++id}`, name, input }] } });
const answers = (t, content, is_error = false) => ({ type: 'user', timestamp: iso(t), message: { content: [{ type: 'tool_result', tool_use_id: `t${id}`, content, is_error }] } });

test('encuentra a los agentes y subagentes que han tocado algo en las últimas 24 h', () => {
  const now = Date.now(), codex = (t, payload) => ({ timestamp: iso(t), type: 'response_item', payload });
  put('.claude/projects/-p/main.jsonl', jsonl([
    uses(now - 30 * HOUR, 'Edit', { file_path: '/r/src/antiguo.js' }), uses(now - 3 * HOUR, 'Edit', { file_path: '/r/src/app.js', new_string: 'secreto.txt' }), uses(now - 5 * MIN, 'Bash', { command: 'node --check src/app.js', description: 'Comprobar la sintaxis' }),
    answers(now - 4 * MIN, 'ECONNREFUSED', true), answers(now - 4 * MIN, 'solo-salida'), { type: 'user', cwd: app, timestamp: iso(now - 3 * MIN), message: { content: 'Arregla la animación' } },
  ]));
  const sub = put('.claude/projects/-p/main/subagents/agent-a.jsonl', jsonl([{ type: 'user', cwd: app, sessionId: 'main', isSidechain: true, timestamp: iso(now - 11 * MIN), message: { content: 'Mira el código' } }, { ...uses(now - 10 * MIN, 'Read', { file_path: 'C:\\r\\src\\app.js' }), isSidechain: true }]));
  put('.codex/sessions/2026/12/20/rollout-1.jsonl', jsonl([
    { timestamp: iso(now - HOUR), type: 'session_meta', payload: { id: 'c', cwd: app } }, codex(now - 9 * MIN, { type: 'custom_tool_call', name: 'apply_patch', input: '*** Begin Patch\n*** Update File: src/app.js\n+x\n*** Update File: lib/otro.mjs\n+y' }),
    codex(now - 8 * MIN, { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'npm test'] }) }),
  ]));
  const held = { id: 'demo', lastActive: now, events: [{ t: now - MIN, kind: 'tool', text: 'Edit app.js' }] };
  const find = (q, t = now) => searchActivity([...collectSessions(t).sessions.map((s) => ({ ...s, lastActive: t })), held], q, t);

  const hits = find('app.js');
  assert.deepEqual(Object.keys(hits).sort(), ['claude:main', 'claude:sub:a', 'codex:c', 'demo']);
  assert.deepEqual([hits['claude:main'].text, hits['claude:main'].n], ['Editó app.js', 2], 'editar pesa más que nombrarlo después');
  assert.equal(hits['claude:sub:a'].text, 'Leyó app.js');
  assert.equal(Object.keys(find('src/app.js')).length, 3, 'por ruta, también de Windows');
  assert.deepEqual(Object.keys(find('otro.mjs')), ['codex:c']);
  assert.equal(find('npm test')['codex:c'].text, 'Ejecutó npm test');
  assert.equal(find('ANIMACION')['claude:main'].text, 'Pediste: Arregla la animación');
  assert.equal(find('mira')['claude:sub:a'].text, 'Encargo: Mira el código');
  assert.equal(find('econnrefused')['claude:main'].text, 'Falló: ECONNREFUSED');
  assert.ok(find('sintaxis')['claude:main']);
  for (const q of ['antiguo', 'secreto', 'solo-salida', '', '   ']) assert.deepEqual(find(q), {}, q);

  // lo nuevo entra al vuelo, aunque la última línea se escriba en dos veces, y lo viejo caduca
  const line = JSON.stringify({ ...uses(now, 'Write', { file_path: '/r/nuevo.css' }), isSidechain: true });
  fs.appendFileSync(sub, line.slice(0, 40));
  assert.deepEqual(find('nuevo.css'), {});
  fs.appendFileSync(sub, `${line.slice(40)}\n`);
  assert.equal(find('nuevo.css')['claude:sub:a'].text, 'Editó nuevo.css');
  assert.equal(find('app.js', now + 22 * HOUR)['claude:main'].text, 'Ejecutó node --check src/app.js');
});

test('un registro de 30 MB se lee en poco tiempo y no pierde nada de las últimas 24 h', () => {
  const now = Date.now(), pad = 'z'.repeat(20_000), list = [];
  for (let i = 0; i < 1500; i++) { const t = now - 60 * HOUR + i * 144_000; list.push(uses(t, 'Read', { file_path: `/grande/f${i}.js` }), answers(t, pad)); } // 60 h repartidas
  put('.claude/projects/-p/grande.jsonl', jsonl(list));
  const t0 = performance.now(), { sessions } = collectSessions(now), ms = performance.now() - t0;
  assert.equal(searchActivity(sessions, '/grande/f', now)['claude:grande'].n, 600);
  assert.equal(searchActivity(sessions, 'f899.js', now)['claude:grande'], undefined);
  assert.ok(ms < 3000, `${Math.round(ms)} ms`);
});

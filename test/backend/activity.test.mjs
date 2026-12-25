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

test('finds the agents and subagents that touched something in the last 24 h', () => {
  const now = Date.now(), codex = (t, payload) => ({ timestamp: iso(t), type: 'response_item', payload });
  put('.claude/projects/-p/main.jsonl', jsonl([
    uses(now - 30 * HOUR, 'Edit', { file_path: '/r/src/antiguo.js' }), uses(now - 3 * HOUR, 'Edit', { file_path: '/r/src/app.js', new_string: 'secreto.txt' }), uses(now - 5 * MIN, 'Bash', { command: 'node --check src/app.js', description: 'Check the syntax' }),
    answers(now - 4 * MIN, 'ECONNREFUSED', true), answers(now - 4 * MIN, 'solo-salida'), { type: 'user', cwd: app, timestamp: iso(now - 3 * MIN), message: { content: 'Fix the animation' } },
  ]));
  const sub = put('.claude/projects/-p/main/subagents/agent-a.jsonl', jsonl([{ type: 'user', cwd: app, sessionId: 'main', isSidechain: true, timestamp: iso(now - 11 * MIN), message: { content: 'Look at the code' } }, { ...uses(now - 10 * MIN, 'Read', { file_path: 'C:\\r\\src\\app.js' }), isSidechain: true }]));
  put('.codex/sessions/2026/12/20/rollout-1.jsonl', jsonl([
    { timestamp: iso(now - HOUR), type: 'session_meta', payload: { id: 'c', cwd: app } }, codex(now - 9 * MIN, { type: 'custom_tool_call', name: 'apply_patch', input: '*** Begin Patch\n*** Update File: src/app.js\n+x\n*** Update File: lib/other.mjs\n+y' }),
    codex(now - 8 * MIN, { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'npm test'] }) }),
  ]));
  const held = { id: 'demo', lastActive: now, events: [{ t: now - MIN, kind: 'tool', text: 'Edit app.js' }] };
  const find = (q, t = now) => searchActivity([...collectSessions(t).sessions.map((s) => ({ ...s, lastActive: t })), held], q, t);

  const hits = find('app.js');
  assert.deepEqual(Object.keys(hits).sort(), ['claude:main', 'claude:sub:a', 'codex:c', 'demo']);
  assert.deepEqual([hits['claude:main'].text, hits['claude:main'].n], ['Edited app.js', 2], 'editing outweighs naming it later');
  assert.equal(hits['claude:sub:a'].text, 'Read app.js');
  assert.equal(Object.keys(find('src/app.js')).length, 3, 'by path, Windows ones too');
  assert.deepEqual(Object.keys(find('other.mjs')), ['codex:c']);
  assert.equal(find('npm test')['codex:c'].text, 'Ran npm test');
  assert.equal(find('ANIMATION')['claude:main'].text, 'You asked: Fix the animation');
  assert.equal(find('look')['claude:sub:a'].text, 'Task: Look at the code');
  assert.equal(find('econnrefused')['claude:main'].text, 'Failed: ECONNREFUSED');
  assert.ok(find('syntax')['claude:main']);
  for (const q of ['antiguo', 'secreto', 'solo-salida', '', '   ']) assert.deepEqual(find(q), {}, q);

  const line = JSON.stringify({ ...uses(now, 'Write', { file_path: '/r/nuevo.css' }), isSidechain: true });
  fs.appendFileSync(sub, line.slice(0, 40));
  assert.deepEqual(find('nuevo.css'), {});
  fs.appendFileSync(sub, `${line.slice(40)}\n`);
  assert.equal(find('nuevo.css')['claude:sub:a'].text, 'Edited nuevo.css');
  assert.equal(find('app.js', now + 22 * HOUR)['claude:main'].text, 'Ran node --check src/app.js');
});

test('a 30 MB log is read quickly and loses nothing from the last 24 h', () => {
  const now = Date.now(), pad = 'z'.repeat(20_000), list = [];
  for (let i = 0; i < 1500; i++) { const t = now - 60 * HOUR + i * 144_000; list.push(uses(t, 'Read', { file_path: `/grande/f${i}.js` }), answers(t, pad)); }
  put('.claude/projects/-p/grande.jsonl', jsonl(list));
  const t0 = performance.now(), { sessions } = collectSessions(now), ms = performance.now() - t0;
  assert.equal(searchActivity(sessions, '/grande/f', now)['claude:grande'].n, 600);
  assert.equal(searchActivity(sessions, 'f899.js', now)['claude:grande'], undefined);
  assert.ok(ms < 3000, `${Math.round(ms)} ms`);
});

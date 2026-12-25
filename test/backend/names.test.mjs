import { HOME, iso, jsonl, project, put, run } from './home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isRaw, titleOf } from '../../backend/lib/names.mjs';

const FILE = path.join(HOME, '.agents', 'names.json');

test('a raw title is told apart from a chosen one', () => {
  for (const t of ['', null, 'me gusta', 'vamos, seo y tests…', 'fix and record the animations of the…', 'yes, sure, public.', '<system>', 'Open http://localhost']) assert.ok(isRaw(t), String(t));
  for (const t of ['Polish the panel', 'Radical Redesign', '3D on the landing page']) assert.ok(!isRaw(t), t);
});

test('the name is saved, serves every app and yields to a real title', async () => {
  const now = Date.now(), cwd = project('names-demo'), ask = 'come on, fix the seo';
  put('.claude/projects/-p/unnamed-one.jsonl', jsonl([{ type: 'user', cwd, sessionId: 'unnamed-one', timestamp: iso(now - 60_000), message: { content: ask } }]));
  const cli = async (...a) => { const r = await run(['backend/cli.mjs', ...a, '--json']); return { code: r.code, ...JSON.parse(r.stdout || '{}') }; }, id = 'claude:unnamed-one';
  const mine = async () => (await cli('unnamed')).sessions.find((s) => s.id === id);
  assert.deepEqual(await mine(), { id, project: 'names-demo', title: ask, asked: [ask] });
  assert.equal((await cli('name', 'claude:nobody', 'Something')).code, 1);
  put('.agents/names.json', JSON.stringify({ version: 1, names: { 'codex:otro': { name: 'From another app', from: 'x', source: 'auto', at: 1 } } }));
  assert.equal((await cli('name', id, '  Portfolio\nSEO ')).name, 'Portfolio SEO');
  assert.deepEqual([await mine(), (await cli('brief', 'names-demo')).sessions[0].title], [undefined, 'Portfolio SEO']);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(FILE)).names), ['codex:otro', id]);
  if (process.platform !== 'win32') assert.equal(fs.statSync(FILE).mode & 0o777, 0o600);
  assert.equal(titleOf(id, 'Hand-written title'), 'Hand-written title');
  for (const bad of ['{roto', '[]', '{"names":[]}', `{"names":{"${id}":5}}`, `{"names":{"${id}":{"name":7}}}`]) { fs.writeFileSync(FILE, `${bad}${' '.repeat(bad.length)}`); assert.equal(titleOf(id, ask), ask, bad); }
  assert.equal(titleOf('__proto__', ask), ask);
});

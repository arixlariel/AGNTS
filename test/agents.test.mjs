// Lo que usan otros agentes: reservas, consultas, línea de comandos y servidor MCP.
import { DATA, ROOT, run } from './home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { claim, listClaims, release, scopesOverlap } from '../lib/claims.mjs';
import { createOffice } from '../lib/office.mjs';

const MIN = 60_000, now = Date.now(), dir = path.join(DATA, 'reservas');
fs.mkdirSync(dir);

test('reservas: conflictos, renovación, caducidad y liberación', () => {
  const at = { project: 'web', cwd: '/r/web' };
  const a = claim(dir, { ...at, agent: 'claude-auth', scope: './src/auth/', note: 'acceso', ttlMin: 20 }, now);
  assert.deepEqual([a.ok, a.claim.scope, a.claim.expiresInMin, a.conflicts], [true, 'src/auth', 20, []]);
  const b = claim(dir, { project: 'WEB', agent: 'codex-ui', scope: 'src\\auth\\login.ts' }, now + 1);
  assert.deepEqual(b.conflicts.map((c) => c.agent), ['claude-auth']);
  assert.equal(claim(dir, { ...at, agent: 'otro', scope: 'src/authority' }, now + 2).conflicts.length, 0);
  assert.equal(claim(dir, { cwd: '/r/web2', agent: 'otro' }, now + 2).conflicts.length, 0, 'otra carpeta');
  const again = claim(dir, { ...at, agent: 'Claude-Auth', scope: 'src/auth', ttlMin: 9999 }, now + 3);
  assert.deepEqual([again.claim.id, again.claim.expiresInMin, listClaims(dir, now + 3).length], [a.claim.id, 240, 4], 'renueva la suya');
  assert.equal(listClaims(dir, now + 31 * MIN).length, 1, 'las demás han caducado');
  assert.equal(release(dir, { agent: 'otro', project: 'web' }, now + 4).released, 1);
  assert.equal(release(dir, { id: a.claim.id }, now + 4).released, 1);
  assert.deepEqual([claim(dir, { agent: 'x' }).ok, claim(dir, { project: 'x' }).ok, release(dir, {}).ok], [false, false, false]);
  assert.deepEqual([['*', 'a'], ['a', 'a/b'], ['a/b', 'a'], ['a', 'ab']].map(([x, y]) => scopesOverlap(x, y)), [true, true, true, false]);
  assert.equal(claim(dir, { ...at, agent: 'x', note: 'una\n\u001b]52;c;ZXZpbA==\u0007línea' }).claim.note, 'una ]52;c;ZXZpbA== línea');
  for (const broken of ['{"no":"es una lista"}', '[null, 7, {"id":"x","expiresAt":9e15}, {"id":"y","agent":null,"project":3,"scope":[],"expiresAt":9e15}]', '[{']) {
    fs.writeFileSync(path.join(dir, 'canvas.claims.json'), broken);
    assert.deepEqual(listClaims(dir), [], broken);
    assert.equal(claim(dir, { ...at, agent: 'x' }).ok, true);
  }
});

test('consultas: estado, ficha y relevo', () => {
  const git = { branch: 'feat/auth', dirty: 2, ahead: 1, behind: 0, staged: 1, unstaged: 1, untracked: 0 };
  const s = (id, more) => ({ id, tool: 'claude', kind: 'agent', title: id, project: 'web', cwd: '/r/web', state: 'idle', lastActive: now, steps: 1, events: [], ...more });
  const snap = {
    now, demo: false, harnesses: [{ id: 'claude', label: 'Claude', active: true, sessions: 2 }, { id: 'codex', active: false }], claims: [{ id: 'c', agent: 'x', project: 'web', cwd: null, scope: '*' }],
    sessions: [s('claude:p', { state: 'working', git, events: [{ t: now, kind: 'tool', text: 'Edit login.ts', file: '/r/web/login.ts' }] }), s('claude:h', { kind: 'thread', parentId: 'claude:p', lastActive: now - 1 }), s('codex:z', { tool: 'codex', project: 'api', cwd: '/r/api', status: 'quota' }), s('api:x', { kind: 'api' })],
  };
  const office = createOffice({ dir, snapshot: () => snap });
  const all = office.status();
  assert.deepEqual(all.totals, { sessions: 3, working: 1, alerts: 1, projects: 2, claims: 1 });
  assert.deepEqual(all.projects.map((p) => [p.project, p.sessions, p.claims, p.git?.branch]), [['web', 2, 1, 'feat/auth'], ['api', 1, 0, undefined]]);
  assert.deepEqual([office.status({ tool: 'codex' }).totals.sessions, office.status({ onlyActive: true }).totals.sessions, office.status({ project: 'WE' }).totals.sessions], [1, 2, 2]);
  for (const at of [{ project: 'web' }, { cwd: '/r/web' }, { project: 'we' }]) assert.deepEqual(office.brief(at).counts, { total: 2, working: 1, alerts: 0, claims: 1 }, JSON.stringify(at));
  assert.deepEqual([office.brief({ project: 'nada' }).found, office.brief().found], [false, false]);
  const h = office.handoff({ cwd: '/r/web' });
  assert.deepEqual([h.session.id, h.hierarchy.children[0].id, h.timeline.length, h.git.dirty], ['claude:p', 'claude:h', 1, 2]);
  assert.equal(office.handoff({ id: 'claude:h' }).hierarchy.parent.id, 'claude:p');
  assert.equal(office.handoff({ id: 'no' }).found, false);
});

test('línea de comandos: textos, JSON y códigos de salida', async () => {
  const json = async (...args) => { const r = await run(['cli.mjs', ...args, '--json']); return { code: r.code, ...JSON.parse(r.stdout) }; };
  const [help, status, brief, handoff, unknown, missing, noArgs] = await Promise.all([['--help'], ['status', '--demo'], ['brief', 'billing-web', '--demo'], ['handoff', '--project', 'billing-web', '--demo'], ['nada'], ['brief', 'inexistente', '--demo'], ['brief']].map((a) => run(['cli.mjs', ...a])));
  assert.match(help.stdout, /Usage: agent-canvas/);
  assert.match(status.stdout, /codex: \d+ .*5h:\d+%/);
  assert.match(brief.stdout, /^Project: billing-web \[feat\/billing-v2/);
  assert.match(handoff.stdout, /^Handoff: [\s\S]+Timeline:/);
  assert.deepEqual([help, status, brief, handoff, unknown, missing, noArgs].map((r) => r.code), [0, 0, 0, 0, 1, 1, 1]);
  assert.doesNotMatch(status.stdout + brief.stdout + handoff.stdout, /undefined|null|NaN|\[object/);
  assert.equal((await json('status', '--demo')).demo, true);
  const mine = await json('claim', '--agent', 'cli', '--project', 'web', '--scope', 'src', '--ttl', '5');
  assert.deepEqual([mine.ok, mine.claim.expiresInMin], [true, 5]);
  assert.ok((await json('claims')).claims.some((c) => c.id === mine.claim.id));
  assert.equal((await json('release', mine.claim.id)).released, 1);
  assert.equal((await json('claim', '--project', 'web')).code, 1);
  assert.ok(fs.existsSync(path.join(DATA, 'canvas.claims.json')), 'se guarda en la carpeta indicada, no en el repositorio');
});

function mcp(t, ...flags) {
  const p = spawn(process.execPath, ['mcp.mjs', '--demo', ...flags], { cwd: ROOT, stdio: ['pipe', 'pipe', 'inherit'] }), waiting = new Map();
  t.after(() => p.kill());
  let buf = '', id = 0;
  p.stdout.on('data', (c) => { buf += c; const lines = buf.split('\n'); buf = lines.pop(); for (const l of lines) { const m = JSON.parse(l); waiting.get(m.id)?.(m); } });
  const rpc = (method, params) => new Promise((resolve) => { waiting.set(++id, resolve); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  return { rpc, tool: async (name, args) => (await rpc('tools/call', { name, arguments: args })).result.structuredContent };
}

test('MCP: el lienzo y su puente, sin las consultas para agentes salvo que se pidan', async (t) => {
  const { rpc, tool } = mcp(t);
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'agent-canvas');
  assert.deepEqual((await rpc('tools/list')).result.tools.map((x) => x.name), ['show_canvas', 'open_canvas', 'canvas_api']);
  assert.equal((await rpc('tools/call', { name: 'office_status' })).error.code, -32602);
  assert.equal((await rpc('tools/call', { name: 'constructor' })).error.code, -32602);
  assert.equal((await rpc('nada')).error.code, -32601);
  assert.equal((await tool('show_canvas', { project: 'Portfolio' })).focus.project, 'Portfolio');
  const api = (route, method, body) => tool('canvas_api', { route, method, body });
  assert.equal((await api('/api/focus')).data.focus.project, 'Portfolio');
  assert.equal((await api('/api/state')).data.demo, true);
  assert.equal((await api('/api/layout', 'PATCH', { 'pos2:dir:/a': [1, 2] })).data.n, 1);
  assert.deepEqual([(await api('/nada')).status, (await api('//')).status, (await api('/api/state', 'BORRAR')).status, (await api('/api/hitl/resolve', 'POST', { id: 'x', decision: 'allow' })).status], [404, 400, 405, 404]);
  const { contents: [view] } = (await rpc('resources/read', { uri: 'ui://agent-canvas/canvas.html' })).result;
  assert.match(view.text, /^<!doctype html>/i);
});

test('MCP con --with-office: estado, ficha, relevo y reservas', async (t) => {
  const { tool } = mcp(t, '--with-office');
  const { projects } = await tool('office_status', {});
  assert.equal((await tool('project_brief', { project: projects[0].project })).found, true);
  assert.equal((await tool('session_handoff', { project: projects[0].project, limit: 5 })).found, true);
  const { claim: c } = await tool('office_claim', { agent: 'mcp', project: 'web' });
  assert.ok((await tool('office_claim', { action: 'list' })).claims.some((x) => x.id === c.id));
  assert.equal((await tool('office_claim', { action: 'release', id: c.id })).released, 1);
});

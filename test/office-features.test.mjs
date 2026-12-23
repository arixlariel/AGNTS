import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectLoop, detectCollisions, createSignals } from '../lib/signals.mjs';
import { parseGitStatusV2 } from '../lib/git.mjs';
import { createHitlQueue } from '../lib/hitl.mjs';
import { statusPhrase } from '../public/status.js';
import { detailHTML } from '../public/panel.js';
import { upsertClaim, releaseClaim, readClaims, buildOfficeStatus, buildProjectBrief, buildSessionHandoff } from '../lib/office.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ac-feat-'));
const iso = (ms) => new Date(ms).toISOString();

test('signals: detecta bucles de error y repetición, y los marca con status loop', () => {
  const now = Date.now();
  const errLoop = detectLoop([
    { t: now - 5000, kind: 'err', text: 'ECONNREFUSED' },
    { t: now - 3000, kind: 'tool', text: 'bash npm test' },
    { t: now - 2000, kind: 'err', text: 'ECONNREFUSED' },
    { t: now - 1000, kind: 'err', text: 'ECONNREFUSED' },
  ], now);
  assert.equal(errLoop?.reason, 'errors');
  assert.equal(errLoop?.count, 3);

  const repLoop = detectLoop([
    { t: now - 6000, kind: 'tool', text: 'Edit public/canvas.js' },
    { t: now - 4000, kind: 'tool', text: 'Edit public/canvas.js' },
    { t: now - 2000, kind: 'tool', text: 'Edit public/canvas.js' },
  ], now);
  assert.equal(repLoop?.reason, 'repeat');
  assert.equal(repLoop?.count, 3);

  const signals = createSignals({ get: () => ({ contextWarnTokens: 150_000 }) });
  const [out] = signals([{ id: 'c:1', tool: 'claude', state: 'working', lastActive: now, events: [
    { t: now - 5000, kind: 'err', text: 'fail' },
    { t: now - 3000, kind: 'err', text: 'fail' },
    { t: now - 1000, kind: 'err', text: 'fail' },
  ] }], now);
  assert.equal(out.status, 'loop');
  assert.equal(statusPhrase(out, {}, now).kind, 'loop');
});

test('signals: ningún estado caduca por tiempo y todos acaban al resolverse', () => {
  const now = Date.now();
  const D = 86_400_000;
  const signals = createSignals({ get: () => ({ contextWarnTokens: 150_000 }) });
  const status = (events, extra = {}) => signals([{ id: 'c:1', tool: 'claude', state: 'away', lastActive: events.at(-1).t, events, ...extra }], now)[0].status ?? null;
  const at = (days, e) => ({ t: now - days * D, ...e });
  const done = at(1, { kind: 'done', text: 'Listo' });
  const tool = (text, extra) => at(20, { kind: 'tool', text, ...extra });

  const err = at(20, { kind: 'err', text: 'npm test' });
  assert.equal(status([err]), 'error');
  assert.equal(status([err, done]), null);

  const ask = at(20, { kind: 'say', text: '¿Sigo?', ask: true });
  assert.equal(status([ask]), 'waiting');
  assert.equal(status([ask, at(1, { kind: 'user', text: 'sí' })]), null);

  assert.equal(status([tool('Bash rm x', { open: true })]), 'waiting', 'permiso sin contestar');
  assert.equal(status([tool('Bash rm x')]), null, 'la herramienta ya respondió');
  assert.equal(status([tool('Bash rm x', { open: true }), at(1, { kind: 'user', text: 'déjalo' })]), null);

  const quota = at(20, { kind: 'quota', text: 'Límite de 5h alcanzado' });
  assert.equal(status([quota]), 'quota');
  assert.equal(status([quota, at(1, { kind: 'tool', text: 'Read a.js' }), done]), null);
  const limits = (pct, resetsAt) => ({ rateLimits: { updatedAt: now - D, primary: { pct, resetsAt }, secondary: null } });
  assert.equal(status([quota], limits(100, (now + D) / 1000)), 'quota');
  assert.equal(status([quota], limits(100, (now - 1000) / 1000)), null, 'la ventana se ha renovado');
  assert.equal(status([quota], limits(12, null)), null);

  const rep = [1, 2, 3].map(() => tool('Bash npm run lint'));
  assert.equal(status(rep), 'loop');
  assert.equal(status([...rep, done]), null);

  assert.equal(status([tool('Bash git push')]), 'shipped');
  assert.equal(status([tool('Bash git push'), done]), null);
  assert.equal(status([tool('Bash npm test')]), 'debug');

  assert.equal(status([done], { ctx: { used: 180_000, max: 200_000 } }), 'context');
  assert.equal(status([done], { ctx: { used: 20_000, max: 200_000 } }), null, 'tras compactar');
});

test('signals: detecta colisiones entre sesiones independientes y excluye padre+subagente', () => {
  const now = Date.now();
  const parentAndChild = [
    { id: 'claude:p1', tool: 'claude', kind: 'agent', cwd: '/repo/app', state: 'working', lastActive: now, events: [] },
    { id: 'claude:sub1', tool: 'claude', kind: 'thread', parentId: 'claude:p1', cwd: '/repo/app', state: 'working', lastActive: now, events: [] },
  ];
  assert.equal(detectCollisions(parentAndChild, now).size, 0, 'padre + subagente no es colisión');
  const orphans = ['a', 'b'].map((n) => ({ id: `claude:sub:${n}`, tool: 'claude', kind: 'thread', parentId: 'claude:fuera', cwd: '/repo/app', state: 'working', lastActive: now, events: [] }));
  assert.equal(detectCollisions(orphans, now).size, 0, 'hermanos cuyo padre no está a la vista tampoco');
  const withFamily = detectCollisions([...parentAndChild, { id: 'codex:x', tool: 'codex', cwd: '/repo/app', state: 'working', lastActive: now, events: [] }], now);
  assert.deepEqual(withFamily.get('codex:x').peers.map((p) => p.id), ['claude:p1'], 'cada conversación sale una vez');
  assert.equal(withFamily.get('codex:x').count, 2);

  const colliding = [
    { id: 'claude:p1', tool: 'claude', kind: 'agent', title: 'Claude auth', cwd: '/repo/app', state: 'working', lastActive: now, events: [] },
    { id: 'codex:p2', tool: 'codex', kind: 'agent', title: 'Codex auth', cwd: '/repo/app', state: 'working', lastActive: now, events: [] },
  ];
  const hits = detectCollisions(colliding, now);
  assert.equal(hits.size, 2);
  assert.equal(hits.get('claude:p1').peers[0].id, 'codex:p2');

  const signals = createSignals({ get: () => ({ contextWarnTokens: 150_000 }) });
  const out = signals(colliding, now);
  assert.equal(out[0].status, 'collision');
  assert.equal(out[1].status, 'collision');
  assert.equal(statusPhrase(out[0], {}, now).kind, 'collision');
});

test('git: parsea salida --porcelain=v2 --branch correctamente', () => {
  const sample = [
    '# branch.oid abc123',
    '# branch.head feat/canvas',
    '# branch.ab +3 -1',
    '1 M. N... 100644 100644 100644 a b server.mjs',
    '1 .M N... 100644 100644 100644 a b public/app.js',
    '? notes.txt',
  ].join('\n');
  const g = parseGitStatusV2(sample);
  assert.equal(g.isRepo, true);
  assert.equal(g.branch, 'feat/canvas');
  assert.equal(g.ahead, 3);
  assert.equal(g.behind, 1);
  assert.equal(g.staged, 1);
  assert.equal(g.unstaged, 1);
  assert.equal(g.untracked, 1);
  assert.equal(g.dirty, 3);
});

test('hitl: encola PermissionRequest, resuelve allow/deny y hace fallback limpio en timeout', async () => {
  const q = createHitlQueue({ timeoutMs: 40 });
  const { entry, promise } = q.enqueueClaudeHook({ session_id: 's1', tool_name: 'Bash', tool_input: { command: 'rm -rf dist' }, cwd: '/repo/app' });
  assert.equal(q.list().length, 1);
  assert.equal(entry.sessionId, 'claude:s1');
  const r = q.resolve(entry.id, { decision: 'allow' });
  assert.equal(r.ok, true);
  const body = await promise;
  assert.equal(body.hookSpecificOutput.decision.behavior, 'allow');
  assert.equal(q.list().length, 0);

  const t2 = q.enqueueClaudeHook({ session_id: 's2', tool_name: 'Edit', tool_input: { file_path: '/repo/app/a.js' } });
  const fallback = await t2.promise;
  assert.deepEqual(fallback, {});
});

test('collectors: extrae caché en Claude/Codex, rateLimits preventivos en Codex y timeline bajo demanda', () => {
  const now = Date.now();
  const home = tmp();
  const code = `
    import { collectClaude, collectCodex, readSessionDetail } from './lib/collectors.mjs';
    const c = collectClaude(${now});
    const x = collectCodex(${now});
    const d = readSessionDetail(c.sessions[0].id);
    console.log(JSON.stringify({ c: c.sessions[0], x: x.sessions[0], d }));
  `;
  const cd = path.join(home, '.claude', 'projects', '-p'); fs.mkdirSync(cd, { recursive: true });
  const proj = path.join(home, 'mi-proyecto');
  fs.writeFileSync(path.join(cd, 's1.jsonl'), [
    JSON.stringify({ type: 'assistant', cwd: proj, timestamp: iso(now), message: { model: 'claude-sonnet-4', usage: { input_tokens: 1000, cache_read_input_tokens: 8000, cache_creation_input_tokens: 1000, output_tokens: 300 }, content: [{ type: 'tool_use', name: 'Edit', input: { file_path: path.join(proj, 'src/app.js') } }] } }),
  ].join('\n') + '\n');
  const cx = path.join(home, 'custom-codex');
  const xd = path.join(cx, 'sessions', '2026', '12', '22'); fs.mkdirSync(xd, { recursive: true });
  fs.writeFileSync(path.join(xd, 'rollout-1.jsonl'), [
    JSON.stringify({ type: 'session_meta', timestamp: iso(now), payload: { id: 'x1', cwd: proj } }),
    JSON.stringify({ type: 'event_msg', timestamp: iso(now), payload: { type: 'token_count', info: { model_context_window: 258400, last_token_usage: { input_tokens: 10000, cached_input_tokens: 7500 }, total_token_usage: { total_tokens: 50000, input_tokens: 40000, cached_input_tokens: 30000 } }, rate_limits: { primary: { used_percent: 42, window_minutes: 300 }, secondary: { used_percent: 18, window_minutes: 10080 } } } }),
  ].join('\n') + '\n');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: ROOT, encoding: 'utf8',
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, CODEX_HOME: cx },
  });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(Math.round(out.c.cache.ratio * 100), 80);
  assert.equal(out.x.rateLimits.primary.pct, 42);
  assert.equal(out.x.rateLimits.secondary.pct, 18);
  assert.equal(Math.round(out.x.cache.ratio * 100), 75);
  assert.ok(out.d.files.includes('app.js'));
});

test('panel: sincronizado entre harnesses, sin texto de fase, sin blot ni botón resume', () => {
  const baseArgs = { cfg: { contextWarnTokens: 150_000 }, color: '#00b8ff', ago: () => '2m' };
  const claudeHtml = detailHTML({
    id: 'claude:1', tool: 'claude', title: 'Ajuste UI', project: 'Agent Canvas', cwd: '/repo/app',
    model: 'claude-sonnet-4', steps: 12, lastActive: Date.now(), state: 'working',
    ctx: { used: 80_000, max: 200_000 }, compact: { at: 167_000, label: 'por defecto' },
    cache: { read: 64_000, write: 6_000, input: 10_000, ratio: 0.8 },
    git: { branch: 'main', dirty: 2, ahead: 1, behind: 0 },
    events: [],
  }, { ...baseArgs, tool: { name: 'Claude Code' } });
  assert.ok(claudeHtml.includes('Ahora') && claudeHtml.includes('Compacta') && claudeHtml.includes('Tope'));
  assert.ok(claudeHtml.includes('caché hit 80%'));
  assert.ok(claudeHtml.includes('Abrir en editor'));
  assert.ok(!/resume/i.test(claudeHtml), 'no debe incluir copiar resume');
  assert.ok(!claudeHtml.includes('class="blot"'), 'no debe incluir punto luminoso redundante');
  assert.ok(!/arrecife|jardín|sistema solar/i.test(claudeHtml), 'no debe incluir nombre de fase');

  const agyHtml = detailHTML({
    id: 'antigravity:1', tool: 'antigravity', title: 'Investigación', project: 'Agent Canvas', cwd: '/repo/app',
    model: 'gemini-3-pro', steps: 5, lastActive: Date.now(), state: 'working', ctx: null, cache: null, events: [],
  }, { ...baseArgs, tool: { name: 'Antigravity' } });
  assert.ok(agyHtml.includes('Abrir en editor'));
  assert.ok(!agyHtml.includes('ctxbox'), 'Antigravity omite barra de contexto');
});

const reqJson = (port, method, p, body = null, headers = {}) => new Promise((resolve, reject) => {
  const raw = body != null ? JSON.stringify(body) : null;
  const req = http.request({
    host: '127.0.0.1', port, method, path: p, agent: false,
    headers: { ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw) } : {}), ...headers },
  }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => resolve({ status: r.statusCode, body: b })); });
  req.on('error', reject);
  if (raw) req.write(raw);
  req.end();
});

test('servidor: endpoints /api/session, /api/open-editor (guardia), y flujo HITL completo', async (t) => {
  const port = 25000 + Math.floor(Math.random() * 15000);
  const home = tmp();
  const srv = spawn(process.execPath, ['server.mjs', '--demo'], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => srv.kill());
  let out = ''; srv.stdout.on('data', (c) => (out += c)); srv.stderr.on('data', (c) => (out += c));
  for (let i = 0; i < 60 && !out.includes('Agent Canvas'); i++) await new Promise((r) => setTimeout(r, 100));

  const st = JSON.parse((await reqJson(port, 'GET', '/api/state')).body);
  assert.ok(Array.isArray(st.harnesses) && st.harnesses.length >= 3);
  const firstId = st.sessions[0].id;
  const det = await reqJson(port, 'GET', `/api/session?id=${encodeURIComponent(firstId)}`);
  assert.equal(det.status, 200);
  assert.equal(JSON.parse(det.body).id, firstId);

  const badEd = await reqJson(port, 'POST', '/api/open-editor', { cwd: '/etc' }, { 'x-agent-canvas': '1' });
  assert.equal(badEd.status, 403);
  const noHdr = await reqJson(port, 'POST', '/api/open-editor', { cwd: '/Users/demo/code/Portfolio' });
  assert.equal(noHdr.status, 405);

  const hookPromise = reqJson(port, 'POST', '/api/hooks/claude', {
    session_id: 'demo-0', tool_name: 'Bash', tool_input: { command: 'npm run build' }, cwd: '/Users/demo/code/billing-web',
  });
  await new Promise((r) => setTimeout(r, 150));
  const st2 = JSON.parse((await reqJson(port, 'GET', '/api/state')).body);
  assert.equal(st2.hitl.length, 1);
  const hitlId = st2.hitl[0].id;
  const resHitl = await reqJson(port, 'POST', '/api/hitl/resolve', { id: hitlId, decision: 'allow' }, { 'x-agent-canvas': '1' });
  assert.equal(resHitl.status, 200);
  const hookRes = await hookPromise;
  assert.equal(hookRes.status, 200);
  assert.equal(JSON.parse(hookRes.body).hookSpecificOutput.decision.behavior, 'allow');
});

test('office: claims efímeros con conflictos/TTL y consultas status, brief y handoff', () => {
  const dir = tmp();
  const now = Date.now();
  const c1 = upsertClaim(dir, { agent: 'claude-auth', project: 'billing-web', cwd: '/repo/billing-web', scope: 'src/auth', note: 'refactor login', ttlMin: 20 }, now);
  assert.equal(c1.ok, true);
  assert.equal(c1.conflicts.length, 0);

  const c2 = upsertClaim(dir, { agent: 'codex-ui', project: 'billing-web', cwd: '/repo/billing-web', scope: 'src/auth/login.ts', note: 'fix form', ttlMin: 15 }, now + 1000);
  assert.equal(c2.ok, true);
  assert.equal(c2.conflicts.length, 1);
  assert.equal(c2.conflicts[0].agent, 'claude-auth');

  // Expiración TTL
  assert.equal(readClaims(dir, now + 25 * 60_000).length, 0);

  const snap = {
    now,
    demo: true,
    harnesses: [{ id: 'claude', label: 'Claude Code', active: true, sessions: 1, working: 1, waiting: 0, alerts: 0, quota5h: null, quotaWeek: null, tokens5h: 12000, tokens7d: 50000, cacheHitPct: 92 }],
    claims: readClaims(dir, now),
    git: { '/repo/billing-web': { isRepo: true, branch: 'feat/auth', dirty: 2, staged: 1, unstaged: 1, untracked: 0, ahead: 1, behind: 0 } },
    sessions: [
      { id: 'claude:p1', tool: 'claude', kind: 'agent', title: 'Auth refactor', project: 'billing-web', cwd: '/repo/billing-web', branch: 'feat/auth', state: 'working', lastActive: now, steps: 8, git: { branch: 'feat/auth', dirty: 2, staged: 1, unstaged: 1, untracked: 0, ahead: 1, behind: 0 }, events: [{ t: now - 1000, kind: 'tool', text: 'Edit src/auth/login.ts' }] },
      { id: 'claude:sub1', tool: 'claude', kind: 'thread', parentId: 'claude:p1', title: 'Auth tests', project: 'billing-web', cwd: '/repo/billing-web', state: 'idle', lastActive: now - 2000, steps: 3, events: [] },
    ],
  };

  const st = buildOfficeStatus(snap);
  assert.equal(st.totals.sessions, 2);
  assert.equal(st.totals.claims, 2);
  assert.equal(st.projects[0].claims, 2);

  const brief = buildProjectBrief(snap, { project: 'billing-web' });
  assert.equal(brief.found, true);
  assert.equal(brief.sessions.length, 2);
  assert.equal(brief.claims.length, 2);

  const ho = buildSessionHandoff(snap, { id: 'claude:p1', limit: 10 });
  assert.equal(ho.found, true);
  assert.equal(ho.hierarchy.children.length, 1);
  assert.equal(ho.timeline.length, 1);

  const rel = releaseClaim(dir, { id: c1.claim.id }, now + 2000);
  assert.equal(rel.ok, true);
  assert.equal(rel.released, 1);
  assert.equal(rel.remaining, 1);
});

test('mcp: por defecto solo expone tools UI y rechaza office_status', async (t) => {
  const proc = spawn(process.execPath, ['mcp.mjs', '--demo'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => proc.kill());

  let buf = '';
  const pending = new Map();
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const fn = pending.get(msg.id);
      if (fn) { pending.delete(msg.id); fn(msg); }
    }
  });

  let nextId = 1;
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`timeout en ${method}`)), 5000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });

  await rpc('initialize', { protocolVersion: '2025-06-18' });
  const listed = await rpc('tools/list');
  const names = new Set(listed.result.tools.map((x) => x.name));
  assert.deepEqual([...names].sort(), ['canvas_api', 'open_canvas', 'show_canvas']);

  const rejected = await rpc('tools/call', { name: 'office_status', arguments: {} });
  assert.equal(rejected.error?.code, -32602);
});

test('mcp: con --with-office expone office_status, project_brief, session_handoff y office_claim por stdio', async (t) => {
  const proc = spawn(process.execPath, ['mcp.mjs', '--demo', '--with-office'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => proc.kill());

  let buf = '';
  const pending = new Map();
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const fn = pending.get(msg.id);
      if (fn) { pending.delete(msg.id); fn(msg); }
    }
  });

  let nextId = 1;
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`timeout en ${method}`)), 5000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });

  const init = await rpc('initialize', { protocolVersion: '2025-06-18' });
  assert.equal(init.result.serverInfo.name, 'agent-canvas');

  const listed = await rpc('tools/list');
  const names = new Set(listed.result.tools.map((x) => x.name));
  for (const name of ['office_status', 'project_brief', 'session_handoff', 'office_claim']) {
    assert.ok(names.has(name), `falta herramienta MCP ${name}`);
  }

  const st = (await rpc('tools/call', { name: 'office_status', arguments: {} })).result.structuredContent;
  assert.equal(st.demo, true);
  assert.ok(st.projects.length > 0);

  const firstProj = st.projects[0].project;
  const brief = (await rpc('tools/call', { name: 'project_brief', arguments: { project: firstProj } })).result.structuredContent;
  assert.equal(brief.found, true);
  assert.ok(brief.sessions.length > 0);

  const ho = (await rpc('tools/call', { name: 'session_handoff', arguments: { project: firstProj, limit: 5 } })).result.structuredContent;
  assert.equal(ho.found, true);
  assert.ok(ho.session.id);

  const agent = `test-agent-${process.pid}`;
  const claimed = (await rpc('tools/call', {
    name: 'office_claim',
    arguments: { action: 'claim', agent, project: firstProj, scope: 'test/mcp-smoke', note: 'smoke', ttlMin: 5 },
  })).result.structuredContent;
  assert.equal(claimed.ok, true);
  const claimId = claimed.claim.id;

  const released = (await rpc('tools/call', {
    name: 'office_claim',
    arguments: { action: 'release', id: claimId },
  })).result.structuredContent;
  assert.equal(released.ok, true);
  assert.equal(released.released, 1);
});

test('cli: status, brief, handoff, claim, claims y release funcionan con --demo --json', async () => {
  const runCli = (args) => new Promise((resolve) => {
    const p = spawn(process.execPath, ['cli.mjs', ...args], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    p.stdout.on('data', (c) => (stdout += c));
    p.stderr.on('data', (c) => (stderr += c));
    p.on('close', (code) => resolve({ code, stdout, stderr }));
  });

  const help = await runCli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Usage: agent-canvas/);

  const stText = await runCli(['status', '--demo']);
  assert.equal(stText.code, 0, stText.stderr);
  assert.doesNotMatch(stText.stdout, /\[object Object\]/);
  assert.match(stText.stdout, /5h:\d+%/);

  const stRes = await runCli(['status', '--demo', '--json']);
  assert.equal(stRes.code, 0, stRes.stderr);
  const st = JSON.parse(stRes.stdout);
  assert.equal(st.demo, true);
  assert.ok(st.projects.length > 0);

  const proj = st.projects[0].project;
  const briefRes = await runCli(['brief', proj, '--demo', '--json']);
  assert.equal(briefRes.code, 0, briefRes.stderr);
  const brief = JSON.parse(briefRes.stdout);
  assert.equal(brief.found, true);
  assert.ok(brief.sessions.length > 0);

  const hoRes = await runCli(['handoff', '--project', proj, '--limit', '5', '--demo', '--json']);
  assert.equal(hoRes.code, 0, hoRes.stderr);
  const ho = JSON.parse(hoRes.stdout);
  assert.equal(ho.found, true);
  assert.ok(ho.session.id);

  const agent = `cli-test-${process.pid}`;
  const claimRes = await runCli(['claim', '--agent', agent, '--project', proj, '--scope', 'test/cli-smoke', '--ttl', '5', '--note', 'cli smoke', '--json']);
  assert.equal(claimRes.code, 0, claimRes.stderr);
  const claimed = JSON.parse(claimRes.stdout);
  assert.equal(claimed.ok, true);
  const claimId = claimed.claim.id;

  try {
    const listRes = await runCli(['claims', '--json']);
    assert.equal(listRes.code, 0, listRes.stderr);
    const list = JSON.parse(listRes.stdout);
    assert.ok(list.claims.some((c) => c.id === claimId));
  } finally {
    const relRes = await runCli(['release', claimId, '--json']);
    assert.equal(relRes.code, 0, relRes.stderr);
    assert.equal(JSON.parse(relRes.stdout).released, 1);
  }

  const badCmd = await runCli(['nope']);
  assert.equal(badCmd.code, 1);
  const badBrief = await runCli(['brief', 'nonexistent-project-xyz', '--demo']);
  assert.equal(badBrief.code, 1);
});

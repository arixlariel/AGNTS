// Pruebas que deben pasar igual en Windows, macOS y Linux (se ejecutan en CI en los tres).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createProjectResolver } from '../lib/projects.mjs';
import { isHomeDir, isCodexScratchDir, isScratchDir, isValidProjectSession } from '../lib/util.mjs';
import { normalizeLocalUrl } from '../lib/local.mjs';
import { detectConfiguredApis, detectScriptApiCalls } from '../lib/providers.mjs';
import { readLayout, writeLayout } from '../lib/layout.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ac-test-'));
const iso = (ms) => new Date(ms).toISOString();

test('projects: rutas con \\ final, mayúsculas y alias no rompen la resolución', () => {
  const dir = tmp(), proj = path.join(dir, 'MiProyecto'); fs.mkdirSync(proj);
  const resolve = createProjectResolver(dir);
  const mk = (cwd) => ({ id: cwd, cwd, project: 'x', lastActive: 1 });
  const out = resolve([mk(proj + path.sep), mk(proj)], Date.now());
  assert.equal(out[0].project, 'MiProyecto');
  assert.equal(out[0].cwd, out[1].cwd);
  const win = resolve([mk('C:\\Users\\a\\Proyecto\\')], Date.now());
  assert.equal(win[0].project, 'Proyecto');
});

function runWithHome(code, env) {
  const home = tmp();
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: ROOT, encoding: 'utf8',
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, ...env(home) },
  });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

test('collectors: Claude Code (~/.claude, XDG, orphaned) y Codex (CODEX_HOME) en una carpeta de usuario falsa', () => {
  const now = Date.now();
  const res = runWithHome(`
    import { collectClaude, collectCodex } from './lib/collectors.mjs';
    console.log(JSON.stringify({ c: collectClaude(Date.now()), x: collectCodex(Date.now()) }));`,
  (home) => {
    const cd = path.join(home, '.claude', 'projects', '-p'); fs.mkdirSync(cd, { recursive: true });
    const line = { type: 'assistant', cwd: path.join(home, 'proj'), timestamp: iso(now), message: { model: 'claude-sonnet-4', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } };
    fs.writeFileSync(path.join(cd, 'abc.jsonl'), JSON.stringify(line) + '\r\n'); // CRLF a propósito
    fs.writeFileSync(path.join(cd, 'abc.orphaned-123-x.jsonl'), JSON.stringify(line) + '\n');
    const cx = path.join(home, 'custom-codex'); const d = path.join(cx, 'sessions', '2026', '12', '20'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'rollout-1.jsonl'), JSON.stringify({ type: 'session_meta', timestamp: iso(now), payload: { id: 'cx1', cwd: path.join(home, 'proj') } }) + '\n');
    return { CODEX_HOME: cx };
  });
  assert.equal(res.c.found, true);
  assert.equal(res.c.sessions.length, 1, 'el .orphaned no cuenta como sesión');
  assert.equal(res.c.sessions[0].tool, 'claude');
  assert.equal(res.x.sessions.length, 1);
  assert.equal(res.x.sessions[0].tool, 'codex');
});

test('collectors: ignora conversaciones sueltas sin carpeta de proyecto', () => {
  const now = Date.now();
  const res = runWithHome(`
    import { collectClaude, collectCodex } from './lib/collectors.mjs';
    console.log(JSON.stringify({ c: collectClaude(Date.now()), x: collectCodex(Date.now()) }));`,
  (home) => {
    const cd = path.join(home, '.claude', 'projects', '-p'); fs.mkdirSync(cd, { recursive: true });
    fs.writeFileSync(path.join(cd, 'loose.jsonl'), JSON.stringify({ type: 'user', timestamp: iso(now), message: { content: 'hola' } }) + '\n');
    const cx = path.join(home, 'custom-codex'); const d = path.join(cx, 'sessions', '2026', '12', '20'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'rollout-loose.jsonl'), JSON.stringify({ type: 'session_meta', timestamp: iso(now), payload: { id: 'cx-loose' } }) + '\n');
    return { CODEX_HOME: cx };
  });
  assert.equal(res.c.sessions.length, 0);
  assert.equal(res.x.sessions.length, 0);
});

test('collectors: ignora HOME como proyecto y recoge subagentes de Claude Code', () => {
  const now = Date.now();
  const res = runWithHome(`
    import { collectClaude, collectCodex } from './lib/collectors.mjs';
    console.log(JSON.stringify({ c: collectClaude(Date.now()), x: collectCodex(Date.now()) }));`,
  (home) => {
    const cd = path.join(home, '.claude', 'projects', '-p'); fs.mkdirSync(cd, { recursive: true });
    fs.writeFileSync(path.join(cd, 'home-only.jsonl'), JSON.stringify({ type: 'user', cwd: home, timestamp: iso(now), message: { content: 'hola' } }) + '\n');
    const sub = path.join(cd, 'parent-1', 'subagents'); fs.mkdirSync(sub, { recursive: true });
    const proj = path.join(home, 'mi-app');
    fs.writeFileSync(path.join(cd, 'parent-1.jsonl'), JSON.stringify({ type: 'user', cwd: proj, timestamp: iso(now), message: { content: 'build' } }) + '\n');
    fs.writeFileSync(path.join(sub, 'agent-a1.jsonl'), JSON.stringify({ type: 'user', cwd: proj, sessionId: 'parent-1', agentId: 'a1', isSidechain: true, timestamp: iso(now), message: { content: 'sub' } }) + '\n');
    fs.writeFileSync(path.join(sub, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'explore', description: 'Explorar repo', finished: true }));
    const cx = path.join(home, 'custom-codex'); const d = path.join(cx, 'sessions', '2026', '12', '20'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'rollout-home.jsonl'), JSON.stringify({ type: 'session_meta', timestamp: iso(now), payload: { id: 'cx-home', cwd: home } }) + '\n');
    fs.writeFileSync(path.join(d, 'rollout-scratch.jsonl'), JSON.stringify({ type: 'session_meta', timestamp: iso(now), payload: { id: 'cx-scratch', cwd: path.join(home, 'Documents', 'Codex', '2026-12-20', 'bue') } }) + '\n');
    return { CODEX_HOME: cx };
  });
  assert.equal(res.c.sessions.length, 2);
  const sub = res.c.sessions.find((s) => s.kind === 'thread');
  assert.ok(sub, 'debe incluir subagente de Claude');
  assert.equal(sub.parentId, 'claude:parent-1');
  assert.equal(sub.title, 'Explorar repo');
  assert.equal(res.x.sessions.length, 0);
});

test('util/local/providers: excluye HOME, fuerza loopback en IAs locales y detecta APIs/scripts sin exponer valores', () => {
  assert.equal(isHomeDir('/Users/demo/', '/Users/demo', {}), true);
  assert.equal(isHomeDir('/Users/demo/app', '/Users/demo', {}), false);
  assert.equal(isCodexScratchDir('/Users/demo/Documents/Codex/2026-12-20/bue'), true);
  assert.equal(isCodexScratchDir('C:\\Users\\demo\\Documents\\Codex\\2026-12-20\\chat\\work'), true);
  assert.equal(isCodexScratchDir('/Users/demo/Desktop/software/Portfolio'), false);
  assert.equal(isScratchDir('/tmp/quick-chat'), true);
  assert.equal(isScratchDir('/var/folders/81/abc/T/chat'), true);
  assert.equal(isScratchDir('C:\\Users\\demo\\AppData\\Local\\Temp\\scratch'), true);
  assert.equal(isValidProjectSession({ cwd: '/Users/demo/Documents/Codex/2026-12-20/bue', project: 'bue' }, '/Users/demo', {}), false);
  assert.equal(isValidProjectSession({ cwd: 'local:ias', project: 'IAs locales', kind: 'local' }, '/Users/demo', {}), true);
  assert.equal(normalizeLocalUrl('127.0.0.1:11434', 'http://127.0.0.1:11434'), 'http://127.0.0.1:11434');
  assert.equal(normalizeLocalUrl('http://localhost:1234', 'http://127.0.0.1:1234'), 'http://localhost:1234');
  assert.equal(normalizeLocalUrl('http://evil.example:11434', 'http://127.0.0.1:11434'), null);
  const secret = 'dummy-value-never-exposed';
  const cfg = detectConfiguredApis(1000, { OPENAI_API_KEY: secret });
  assert.equal(cfg.found, true);
  assert.equal(cfg.sessions.length, 1);
  assert.ok(!JSON.stringify(cfg).includes(secret), 'no debe filtrar valores de claves');
  const calls = detectScriptApiCalls([{ id: 'claude:1', kind: 'agent', cwd: '/repo', project: 'repo', state: 'working', events: [{ t: 1000, kind: 'tool', text: 'bash curl https://api.openai.com/v1/models' }] }], 2000);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'api');
  assert.equal(calls[0].parentId, 'claude:1');
});

test('collectors: sin carpetas de herramientas devuelve found:false y no lanza', () => {
  const res = runWithHome(`
    import { collectClaude, collectCodex, collectAntigravity } from './lib/collectors.mjs';
    console.log(JSON.stringify([collectClaude(Date.now()).found, collectCodex(Date.now()).found, collectAntigravity(Date.now()).found]));`, () => ({}));
  assert.deepEqual(res, [false, false, false]);
});

test('collectors: Antigravity no trunca en 60 filas, lee >3d y salta URIs home/scratch en multi-workspace', () => {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const res = runWithHome(`
    import fs from 'node:fs';
    import path from 'node:path';
    import { DatabaseSync } from 'node:sqlite';
    import { pathToFileURL } from 'node:url';
    import { collectAntigravity } from './lib/collectors.mjs';
    const home = process.env.HOME;
    const agDir = path.join(home, '.gemini', 'antigravity');
    fs.mkdirSync(agDir, { recursive: true });
    const db = new DatabaseSync(path.join(agDir, 'conversation_summaries.db'));
    db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT, preview TEXT, step_count INTEGER, last_modified_time TEXT, workspace_uris TEXT, status TEXT, agent_name TEXT, parent_conversation_id TEXT)');
    const ins = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const now = ${now};
    const DAY = ${DAY};
    const uri = (p) => pathToFileURL(p).href;
    for (let i = 0; i < 65; i++) {
      ins.run('busy-' + i, 'Busy ' + i, '', 1, new Date(now - i * 60000).toISOString(), JSON.stringify([uri(path.join(home, 'busy-proj'))]), 'IDLE', '', '');
    }
    ins.run('older-10d', 'Ten days', '', 2, new Date(now - 10 * DAY).toISOString(), JSON.stringify([uri(path.join(home, 'proj-10d'))]), 'IDLE', '', '');
    ins.run('older-40d', 'Forty days', '', 3, new Date(now - 40 * DAY).toISOString(), JSON.stringify([uri(home), uri(path.join(home, 'proj-40d'))]), 'IDLE', '', '');
    ins.run('stale-90d', 'Too old', '', 4, new Date(now - 90 * DAY).toISOString(), JSON.stringify([uri(path.join(home, 'proj-90d'))]), 'IDLE', '', '');
    db.close();
    console.log(JSON.stringify(collectAntigravity(now)));`, () => ({}));
  assert.equal(res.found, true);
  assert.equal(res.sessions.length, 67);
  const projects = new Set(res.sessions.map((s) => s.project));
  assert.ok(projects.has('busy-proj'));
  assert.ok(projects.has('proj-10d'));
  assert.ok(projects.has('proj-40d'));
  assert.ok(!projects.has('proj-90d'));
});

const get = (port, p, headers = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: p, headers, agent: false }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => resolve({ status: r.statusCode, body: b })); });
  req.on('error', reject); req.end();
});

test('servidor: arranca en --demo, rechaza rutas peligrosas, Host ajeno y puerto ocupado', async (t) => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const home = tmp();
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, PORT: String(port) };
  const srv = spawn(process.execPath, ['server.mjs', '--demo'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => srv.kill());
  let out = ''; srv.stdout.on('data', (c) => (out += c)); srv.stderr.on('data', (c) => (out += c));
  for (let i = 0; i < 60 && !out.includes('Agent Canvas'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(out.includes('Agent Canvas'), 'no arrancó: ' + out);
  assert.equal((await get(port, '/')).status, 200);
  const st = await get(port, '/api/state'); assert.equal(st.status, 200); assert.ok(JSON.parse(st.body).sessions.length > 0);
  assert.equal((await get(port, '/%E0%A4%A')).status, 400, 'URL mal codificada');
  assert.equal((await get(port, '/..%2fpackage.json')).status, 404, 'no sale de public/');
  assert.equal((await get(port, '/%2e%2e/%2e%2e/package.json')).status, 404);
  for (const p of ['/', '/api/state', '/events', '/api/config']) assert.equal((await get(port, p, { Host: 'evil.example' })).status, 403, 'DNS rebinding en ' + p);
  const second = spawnSync(process.execPath, ['server.mjs', '--demo'], { cwd: ROOT, env, encoding: 'utf8', timeout: 15000 });
  assert.equal(second.status, 1); assert.match(second.stderr, /4747|ya está en uso|EADDRINUSE|puerto/i);
});

test('writeLayout preserves pos2: cluster positions against stale legacy snapshots', () => {
  const dir = tmp();
  writeLayout(dir, { 'pos2:dir:/a': [120, -340], 'rt5:dir:/a': [500, 0] });
  writeLayout(dir, { 'dir:/a': [-9999, 9999], 'rt5:dir:/a': [510, 0] });
  const saved = readLayout(dir);
  assert.deepEqual(saved['pos2:dir:/a'], [120, -340]);
  assert.deepEqual(saved['rt5:dir:/a'], [510, 0]);
  writeLayout(dir, { 'pos2:dir:/a': [450, 220] });
  assert.deepEqual(readLayout(dir)['pos2:dir:/a'], [450, 220]);
});

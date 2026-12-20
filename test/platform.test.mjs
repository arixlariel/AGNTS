// Pruebas que deben pasar igual en Windows, macOS y Linux (se ejecutan en CI en los tres).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildCommand } from '../lib/notify.mjs';
import { createProjectResolver } from '../lib/projects.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ac-test-'));
const iso = (ms) => new Date(ms).toISOString();

test('notify: cada plataforma usa su mecanismo y el texto nunca va dentro de un comando con shell', () => {
  const evil = `x"; rm -rf ~ #$(whoami)`;
  const mac = buildCommand('darwin', 'T', evil), lin = buildCommand('linux', 'T', evil), win = buildCommand('win32', 'T', evil);
  assert.equal(mac.cmd, 'osascript'); assert.ok(mac.args.includes(evil));
  assert.equal(lin.cmd, 'notify-send'); assert.ok(lin.args.includes(evil));
  assert.equal(win.cmd, 'powershell.exe'); assert.equal(win.env.AC_BODY, evil);
  assert.ok(!win.args.join(' ').includes(evil));
});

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

test('collectors: sin carpetas de herramientas devuelve found:false y no lanza', () => {
  const res = runWithHome(`
    import { collectClaude, collectCodex, collectAntigravity } from './lib/collectors.mjs';
    console.log(JSON.stringify([collectClaude(Date.now()).found, collectCodex(Date.now()).found, collectAntigravity(Date.now()).found]));`, () => ({}));
  assert.deepEqual(res, [false, false, false]);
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

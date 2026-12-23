// El servidor de verdad, en un puerto al azar: seguridad y flujos completos.
import { HOME, ROOT, iso, jsonl, project, put, run } from './home.mjs';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';

const app = project('mi-app'), PORT = 20_000 + Math.floor(Math.random() * 20_000), OWN = { 'x-agent-canvas': '1' };
const say = (id, t, text) => ({ type: 'assistant', cwd: app, timestamp: iso(t), message: { id, model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text }] } });
let server, log = '';

const call = (path, { method = 'GET', body, headers = {}, port = PORT } = {}) => new Promise((resolve, reject) => {
  const raw = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
    let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }));
  });
  req.on('error', reject); req.end(raw);
});
const post = (path, body, headers = OWN) => call(path, { method: 'POST', body, headers });

before(async () => {
  put('.claude/projects/-p/s1.jsonl', jsonl([say('a', Date.now(), 'Listo')]));
  server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [server.stdout, server.stderr]) s.on('data', (c) => { log += c; });
  for (let i = 0; i < 100 && !log.includes('Agent Canvas'); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(log, /Agent Canvas/);
});
after(() => server.kill());

test('sirve la página, los datos reales y el detalle de una conversación', async () => {
  const page = await call('/');
  assert.equal(page.status, 200);
  for (const [, file] of page.text.matchAll(/(?:src|href)="([\w-]+\.(?:js|css))"/g)) assert.equal((await call(`/${file}`)).status, 200, file);
  assert.equal((await call('/', { headers: { 'if-none-match': page.headers.etag } })).status, 304);
  const state = (await call('/api/state')).json();
  assert.equal(state.demo, false);
  assert.deepEqual(state.sessions.map((s) => s.id), ['claude:s1']);
  assert.ok(!('usage' in state.sessions[0]) && !('limits' in state.sessions[0]), 'lo interno no sale');
  assert.deepEqual(state.harnesses.filter((h) => h.active).map((h) => h.id), ['claude']);
  assert.equal((await call('/api/session?id=claude%3As1')).json().events[0].text, 'Listo');
  assert.equal((await call('/api/activity?q=listo')).json().hits['claude:s1'].n, 1);
});

test('no sale de public/ y ninguna dirección rara lo tumba', async () => {
  for (const [p, status] of [['/%E0%A4%A', 400], ['//', 400], ['/..%2fpackage.json', 404], ['/%2e%2e/%2e%2e/package.json', 404], ['/..%5cpackage.json', 404], ['/server.mjs', 404], ['/app.js%00.html', 404], ['/index.html::$DATA', 404], ['/api/', 404], ['/api/__proto__', 404], ['/api/session', 400]]) {
    assert.equal((await call(p)).status, status, p);
  }
  // sin las comodidades de un cliente HTTP
  const raw = (text) => new Promise((resolve) => { const s = net.connect(PORT, '127.0.0.1', () => s.end(text)); let out = ''; s.on('data', (c) => { out += c; }); s.on('close', () => resolve(out)); s.on('error', () => resolve(out)); });
  assert.match(await raw('GET /../../package.json HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 404/);
  assert.match(await raw('GET http://[ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 400/);
  assert.equal((await call('/api/state')).status, 200, 'sigue en pie');
});

test('ninguna web abierta en el navegador puede leer, mandar ni enmarcar nada', async () => {
  const hostile = [{ host: 'evil.example' }, { host: '127.0.0.1.evil.example' }, { origin: 'https://evil.example' }, { origin: 'null' }, { origin: 'http://127.0.0.1:1' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }];
  for (const headers of hostile) {
    for (const p of ['/', '/api/state', '/events', '/api/config']) assert.equal((await call(p, { headers })).status, 403, `${p} ${JSON.stringify(headers)}`);
    assert.equal((await post('/api/hooks/claude', { tool_name: 'Bash' }, headers)).status, 403, `permiso falso ${JSON.stringify(headers)}`);
  }
  assert.deepEqual((await call('/api/state')).json().hitl, []);
  assert.equal((await call('/api/state', { headers: { host: `localhost:${PORT}`, origin: `http://localhost:${PORT}`, 'sec-fetch-site': 'same-origin' } })).status, 200);
  // un enlace de otra web sí abre la página, pero no los datos
  const link = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' };
  assert.deepEqual(await Promise.all(['/', '/api/state', '/%61pi/state', '/events'].map(async (p) => (await call(p, { headers: link })).status)), [200, 403, 403, 403]);
  const { headers } = await call('/');
  assert.match(headers['content-security-policy'], /default-src 'none'.*frame-ancestors 'self' vscode-webview:/);
  assert.equal(headers['x-content-type-options'], 'nosniff');
});

test('acciones: piden la cabecera propia y rechazan lo que no entienden', async () => {
  for (const p of ['/api/open-editor', '/api/config', '/api/layout', '/api/claims/release', '/api/hitl/resolve']) assert.equal((await post(p, {}, {})).status, 405, p);
  assert.equal((await post('/api/open-editor', { cwd: '/etc' })).status, 403);
  assert.equal((await post('/api/open-editor', { cwd: app, file: '../../../etc/passwd' })).status, 400);
  assert.equal((await post('/api/config', 'no es json')).status, 400);
  const patch = (body, headers = OWN) => call('/api/layout', { method: 'PATCH', body, headers });
  assert.equal((await patch({ 'pos2:dir:/a': [1, 2] }, {})).status, 405);
  assert.equal((await patch(`{"x":"${'a'.repeat(600_000)}"}`)).status, 413);
  assert.equal((await patch([])).status, 400);
  assert.equal((await patch({ 'pos2:dir:/a': [1, 2] })).json().n, 1);
  assert.deepEqual((await call('/api/layout')).json(), { 'pos2:dir:/a': [1, 2] });
  assert.equal((await post('/api/state', {})).status, 405);
  assert.equal((await post('/api/hitl/resolve', { id: 'x', decision: 'allow' })).status, 404);
  const { opens, ...saved } = (await post('/api/config', { contextWarnTokens: 1, editor: 'rm -rf' })).json();
  assert.deepEqual([saved, typeof opens], [{ contextWarnTokens: 10_000, editor: 'auto' }, 'string']);
  assert.equal((await post('/api/config', { contextWarnTokens: 125_000 })).json().contextWarnTokens, 125_000);
});

test('permiso de Claude Code: aparece en su agente, se aprueba y la respuesta llega al hook', async () => {
  const ask = (more) => post('/api/hooks/claude', { session_id: 's1', tool_name: 'Bash', tool_input: { command: 'npm run build' }, cwd: app, ...more }, {});
  const pending = async () => { for (let i = 0; i < 40; i++) { const s = (await call('/api/state')).json(); if (s.hitl.length) return s; await new Promise((r) => setTimeout(r, 25)); } throw new Error('no llegó'); };
  assert.deepEqual((await ask()).json(), {}, 'sin ninguna página abierta no se hace esperar a Claude');
  const page = http.get({ host: '127.0.0.1', port: PORT, path: '/events', agent: false });
  page.on('error', () => {});
  await new Promise((r) => page.on('response', (res) => res.once('data', r)));
  const hook = ask(), state = await pending(), [s] = state.sessions;
  assert.deepEqual([s.status, s.hitlPending.toolName, s.hitlPending.summary], ['waiting', 'Bash', 'npm run build']);
  assert.equal((await post('/api/hitl/resolve', { id: s.hitlPending.id, decision: 'quizá' })).status, 400);
  assert.equal((await post('/api/hitl/resolve', { id: s.hitlPending.id, decision: 'allow' })).status, 200);
  assert.equal((await hook).json().hookSpecificOutput.decision.behavior, 'allow');
  assert.deepEqual((await call('/api/state')).json().hitl, []);

  // una sesión que aún no se conoce se reconoce por su carpeta; si Claude se va, la petición desaparece
  const gone = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: '/api/hooks/claude', agent: false });
  gone.on('error', () => {}); gone.end(JSON.stringify({ session_id: 'nueva', tool_name: 'Edit', tool_input: { file_path: '/r/a.js' }, cwd: app }));
  assert.equal((await pending()).sessions[0].hitlPending.toolName, 'Edit');
  gone.destroy();
  for (let i = 0; i < 40 && (await call('/api/state')).json().hitl.length; i++) await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual((await call('/api/state')).json().hitl, []);
  page.destroy();
});

test('avisa al momento de lo que cambia, y solo si cambia', async () => {
  const got = [];
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/events', agent: false }, (res) => { res.setEncoding('utf8'); let buf = ''; res.on('data', (c) => { buf += c; const parts = buf.split('\n\n'); buf = parts.pop(); for (const p of parts) if (p.startsWith('data: ')) got.push(JSON.parse(p.slice(6))); }); });
  const until = async (n) => { for (let i = 0; i < 120 && got.length < n; i++) await new Promise((r) => setTimeout(r, 50)); };
  await until(1);
  await new Promise((r) => setTimeout(r, 4500));
  assert.equal(got.length, 1, 'sin cambios no manda nada');
  put('.claude/projects/-p/s2.jsonl', jsonl([say('b', Date.now(), '¿Seguimos?')]));
  await until(2);
  assert.deepEqual(got.at(-1).sessions.map((s) => [s.id, s.status]), [['claude:s2', 'waiting'], ['claude:s1', undefined]]);
  req.destroy();
});

test('puerto ocupado o imposible: lo dice y acaba', async () => {
  for (const [port, re] of [[PORT, /ya está en uso/], ['99999', /no es un puerto válido/], ['hola', /no es un puerto válido/]]) {
    process.env.PORT = port;
    const { code, stderr } = await run(['server.mjs', '--demo']);
    assert.equal(code, 1); assert.match(stderr, re);
  }
  delete process.env.PORT;
  assert.ok(!log.includes('Error'), log);
  assert.ok(HOME);
});

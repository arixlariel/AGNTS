import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fakeCanvas } from './fake-canvas.mjs';
import { startOffice } from './office.mjs';

let canvas, office;
before(async () => { canvas = await fakeCanvas(); office = await startOffice(canvas.url); });
after(() => { office.child.kill(); canvas.server.closeAllConnections(); canvas.server.close(); });

// http.request sends the path and headers exactly as written
const call = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((done, fail) => {
  const { port } = new URL(office.url);
  const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
    let text = '';
    res.on('data', (d) => (text += d));
    res.on('end', () => done({ status: res.statusCode, headers: res.headers, text }));
  });
  req.on('error', fail);
  req.end(body);
});

test('serves the page with an import map and a CSP that allows it', async () => {
  const r = await call('/');
  assert.equal(r.status, 200);
  assert.match(r.text, /type="importmap"/);
  assert.match(r.headers['content-security-policy'], /script-src 'self' 'sha256-/);
  assert.equal((await call('/vendor/three/build/three.tsl.js')).status, 200);
});

test('tells an open tab which version the files are at', async () => {
  const r = await call('/api/version');
  assert.equal(r.status, 200);
  assert.match(r.text, /^\d+:\d/);
  assert.equal((await call('/api/version')).text, r.text);
});

test('rejects other hosts, origins and cross-site requests', async () => {
  for (const headers of [{ host: 'evil.test' }, { host: '127.0.0.1.evil.test' }, { origin: 'https://evil.test' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await call('/api/state', { headers })).status, 403, JSON.stringify(headers));
    assert.equal((await call('/events', { headers })).status, 403);
  }
  assert.equal((await call('/', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } })).status, 200);
});

test('never serves files outside public/ and three', async () => {
  for (const p of ['/../server.mjs', '/%2e%2e/server.mjs', '/..%2fpackage.json', '/vendor/three/../../server.mjs', '/vendor/three/..%2f..%2fserver.mjs', '/vendor/three/package.json', '/%00', '/nope.js', '/engine/']) {
    const r = await call(p);
    assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`);
  }
  assert.equal((await call('/%E0%A4%A')).status, 400);
});

test('the only action needs POST and the preflight header', async () => {
  const body = JSON.stringify({ cwd: '/x/bare' });
  assert.equal((await call('/api/open-editor', { method: 'POST', body })).status, 405);
  assert.equal((await call('/api/open-editor')).status, 405);
  assert.equal((await call('/api/state', { method: 'DELETE' })).status, 405);
  // nothing else of Agent Canvas can be changed from here: not its map, its claims or its approvals
  for (const p of ['/api/layout', '/api/claims/release', '/api/hitl/resolve']) assert.equal((await call(p, { method: 'POST', headers: { 'x-monolith-ui': '1' }, body })).status, 405, p);
  assert.equal(canvas.calls.filter((c) => c.method !== 'GET').length, 0);
  assert.equal((await call('/api/open-editor', { method: 'POST', headers: { 'x-monolith-ui': '1' }, body })).status, 200);
  const sent = canvas.calls.at(-1);
  assert.deepEqual([sent.header, sent.body], ['1', body]);
});

test('searches the activity through Agent Canvas', async () => {
  const r = await call('/api/activity?q=detail%20line&x=1');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.text).hits['claude:0'].text, 'Dijo detail line');
});

test('refuses oversized bodies and encodes the session id', async () => {
  const r = await call('/api/open-editor', { method: 'POST', headers: { 'x-monolith-ui': '1' }, body: 'x'.repeat(40_000) });
  assert.equal(r.status, 413);
  await call('/api/session?id=a%26route%3D%2Fapi%2Fconfig');
  assert.equal(canvas.calls.at(-1).url, '/api/session?id=a%26route%3D%2Fapi%2Fconfig');
});

test('forwards the live stream and says when Agent Canvas is down', async () => {
  const res = await fetch(`${office.url}/events`);
  const { value } = await res.body.getReader().read();
  assert.match(Buffer.from(value).toString(), /^data: \{/);
  const alone = await startOffice('http://127.0.0.1:1');
  try {
    assert.equal((await fetch(`${alone.url}/api/state`)).status, 502);
    assert.equal((await fetch(`${alone.url}/events`)).status, 502);
  } finally { alone.child.kill(); }
});

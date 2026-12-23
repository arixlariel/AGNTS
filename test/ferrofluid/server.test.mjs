import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fakeBackend } from './fake-backend.mjs';
import { serve } from '../serve.mjs';

let backend, office;
before(async () => { backend = fakeBackend(); office = await serve('ferrofluid', backend); });
after(() => office.close());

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

test('never serves files outside its own folder, shared/ and three', async () => {
  assert.equal((await call('/shared/palette.js')).status, 200);
  for (const p of ['/../backend/server.mjs', '/%2e%2e/backend/server.mjs', '/..%2fpackage.json', '/shared/..%2fpackage.json', '/vendor/three/../../package.json', '/vendor/three/build/..%2f..%2f..%2fpackage.json', '/vendor/three/package.json', '/importmap.json', '/%00', '/nope.js', '/engine/']) {
    const r = await call(p);
    assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`);
  }
  assert.equal((await call('/%E0%A4%A')).status, 400);
});

test('nothing changes without the preflight header, and the page cannot be framed elsewhere', async () => {
  const body = JSON.stringify({ cwd: '/x/bare' });
  assert.equal((await call('/api/open-editor', { method: 'POST', body })).status, 405);
  assert.equal((await call('/api/state', { method: 'DELETE' })).status, 405);
  assert.equal((await call('/app.js', { method: 'POST' })).status, 405);
  assert.equal(backend.calls.filter((c) => c.method !== 'GET').length, 0);
  assert.equal((await call('/api/open-editor', { method: 'POST', headers: { 'x-agent-canvas': '1' }, body })).status, 200);
  assert.deepEqual(backend.calls.at(-1), { method: 'POST', url: '/api/open-editor', body: { cwd: '/x/bare' } });
  const { headers } = await call('/');
  assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
  assert.match(headers['content-security-policy'], /frame-ancestors 'self'$/);
});

test('refuses oversized bodies', async () => {
  const r = await call('/api/open-editor', { method: 'POST', headers: { 'x-agent-canvas': '1' }, body: 'x'.repeat(40_000) });
  assert.equal(r.status, 413);
});

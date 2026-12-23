import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fakeBackend } from './fake-backend.mjs';
import { serve } from '../serve.mjs';

let canvas, app;
test.before(async () => { canvas = fakeBackend(); app = await serve('embryo', canvas); });
test.after(() => app.close());

/** A raw request, so headers a browser would set itself (Host, Origin) can be forged. */
const raw = (path_, { method = 'GET', headers = {}, body } = {}) => new Promise((done, fail) => {
  const req = http.request(app.url, { path: path_, method, headers }, (res) => { let data = ''; res.on('data', (d) => { data += d; }); res.on('end', () => done({ status: res.statusCode, headers: res.headers, data })); });
  req.on('error', fail); req.end(body);
});

test('serves the page with a strict policy and no way to be framed elsewhere', async () => {
  const r = await raw('/');
  assert.equal(r.status, 200);
  const csp = r.headers['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self';/);
  assert.doesNotMatch(csp, /unsafe|\*/);
  for (const h of ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'cross-origin-resource-policy', 'cross-origin-opener-policy', 'permissions-policy']) assert.ok(r.headers[h], h);
});

test('rejects foreign hosts, origins and cross-site requests', async () => {
  for (const headers of [{ host: 'evil.example' }, { origin: 'http://evil.example' }, { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' }, { 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'no-cors' }]) {
    assert.equal((await raw('/api/state', { headers })).status, 403, JSON.stringify(headers));
  }
  assert.equal((await raw('/events', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } })).status, 403);
  assert.equal((await raw('/', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } })).status, 200);
});

test('never leaves its own folder and shared/', async () => {
  assert.equal((await raw('/shared/status.js')).status, 200);
  for (const p of ['/../backend/server.mjs', '/%2e%2e/package.json', '/..%2fpackage.json', '/%2e%2e%2fbackend%2fserver.mjs', '/shared/..%2fpackage.json', '/server.mjs', '/.gitignore', '/%00']) {
    const r = await raw(p);
    assert.ok([400, 404].includes(r.status), `${p} → ${r.status}`);
    assert.doesNotMatch(r.data, /createServer|devDependencies/);
  }
  assert.equal((await raw('/%E0%A4%A')).status, 400);
});

test('changing anything needs the header', async () => {
  assert.equal((await raw('/api/state', { method: 'DELETE' })).status, 405);
  assert.equal((await raw('/api/config', { method: 'POST', body: '{}' })).status, 405);
  assert.equal((await raw('/api/claims/release', { method: 'POST', body: '{}' })).status, 405);
  assert.equal((await raw('/api/open-editor', { method: 'POST', body: '{}' })).status, 405);
  const ok = await raw('/api/open-editor', { method: 'POST', headers: { 'x-agent-canvas': '1' }, body: '{"cwd":"/x/bare"}' });
  assert.equal(ok.status, 200);
  assert.deepEqual(canvas.calls.at(-1), { method: 'POST', url: '/api/open-editor', body: { cwd: '/x/bare' } });
  assert.equal((await raw('/api/open-editor', { method: 'POST', headers: { 'x-agent-canvas': '1' }, body: 'x'.repeat(20_000) })).status, 413);
});

test('compresses text, revalidates with ETag', async () => {
  const zipped = await raw('/app.js', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(zipped.headers['content-encoding'], 'gzip');
  assert.equal((await raw('/app.js', { headers: { 'if-none-match': zipped.headers.etag } })).status, 304);
});

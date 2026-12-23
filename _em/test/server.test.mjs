import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fakeCanvas } from './fixture.mjs';
import { ROOT, start } from './start.mjs';

let canvas, app;
test.before(async () => { canvas = await fakeCanvas(); app = await start({ AGENT_CANVAS_URL: canvas.url }); });
test.after(() => { app.close(); canvas.close(); });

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

test('never leaves public/', async () => {
  for (const p of ['/../server.mjs', '/%2e%2e/package.json', '/..%2fpackage.json', '/%2e%2e%2fserver.mjs', '/canvas/..%2f..%2fpackage.json', '/server.mjs', '/.gitignore', '/%00']) {
    const r = await raw(p);
    assert.ok([400, 404].includes(r.status), `${p} → ${r.status}`);
    assert.doesNotMatch(r.data, /findCanvas|devDependencies/);
  }
  assert.equal((await raw('/%E0%A4%A')).status, 400);
});

test('only reads pass; opening the editor needs the header', async () => {
  assert.equal((await raw('/api/state', { method: 'DELETE' })).status, 405);
  assert.equal((await raw('/api/config', { method: 'POST', body: '{}' })).status, 405);
  assert.equal((await raw('/api/claims/release', { method: 'POST', body: '{}' })).status, 405);
  assert.equal((await raw('/api/layout')).status, 404);
  assert.equal((await raw('/api/open-editor', { method: 'POST', body: '{}' })).status, 405);
  const ok = await raw('/api/open-editor', { method: 'POST', headers: { 'x-embryo': '1' }, body: '{"cwd":"/x/bare"}' });
  assert.equal(ok.status, 200);
  assert.deepEqual(canvas.calls.at(-1), { method: 'POST', url: '/api/open-editor', header: '1', body: '{"cwd":"/x/bare"}' });
  assert.equal((await raw('/api/open-editor', { method: 'POST', headers: { 'x-embryo': '1' }, body: 'x'.repeat(10_000) })).status, 413);
});

test('forwards state, search and detail with the query escaped', async () => {
  assert.ok(JSON.parse((await raw('/api/state', { headers: { 'accept-encoding': 'identity' } })).data).sessions.length > 100);
  await raw('/api/activity?q=a%26id%3Db');
  assert.equal(canvas.calls.at(-1).url, '/api/activity?q=a%26id%3Db');
  await raw('/api/session?id=claude%3A1%26x%3D2');
  assert.equal(canvas.calls.at(-1).url, '/api/session?id=claude%3A1%26x%3D2');
});

test('compresses text, revalidates with ETag', async () => {
  const zipped = await raw('/app.js', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(zipped.headers['content-encoding'], 'gzip');
  assert.equal((await raw('/app.js', { headers: { 'if-none-match': zipped.headers.etag } })).status, 304);
});

test('says so when Agent Canvas is not there', async () => {
  const lonely = await start({ AGENT_CANVAS_URL: 'http://127.0.0.1:9' });
  const r = await fetch(`${lonely.url}/api/state`);
  assert.equal(r.status, 502);
  assert.equal((await r.json()).offline, true);
  lonely.close();
});

test('the shared words and colours are the same as Agent Canvas has them', (t) => {
  const theirs = path.join(ROOT, '..', 'Agent Canvas', 'public');
  if (!fs.existsSync(theirs)) return t.skip('Agent Canvas is not next door');
  for (const f of ['palette.js', 'status.js', 'format.js', 'tools.js', 'away.js']) assert.equal(fs.readFileSync(path.join(ROOT, 'public', 'canvas', f), 'utf8'), fs.readFileSync(path.join(theirs, f), 'utf8'), `${f} drifted: copy it again`);
});

// The awkward cases, by hand: node test/origami/breaker.mjs. Empty, broken and enormous data, odd window sizes,
// a long run of changes. Prints what it measured and fails on any page error.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer } from '../../backend/http.mjs';
import { launchArgs } from '../../tools/browser.mjs';
import { fakeBackend, fixture } from './fake-backend.mjs';

const out = path.resolve('captures/origami/breaker');
fs.mkdirSync(out, { recursive: true });
const base = fixture(), now = base.now;
const snap = (sessions) => ({ ...base, claims: [], sessions });
const backend = fakeBackend(snap([]));
const app = createServer('origami', backend);
await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${app.address().port}/`;
const browser = await chromium.launch(launchArgs);
let failed = 0;

const agent = (i, project, extra = {}) => ({ id: `claude:b${i}`, tool: 'claude', kind: 'agent', title: `Tarea ${i}`, project, cwd: `/b/${project}`, state: i % 3 ? 'idle' : 'working', lastActive: now - i * 1000, events: [], ...extra });
const many = (n, each = 1) => snap(Array.from({ length: n * each }, (_, i) => agent(i, `p${String(i % n).padStart(3, '0')}`)));

async function run(name, data, body, { layout = {}, viewport = { width: 1344, height: 756 } } = {}) {
  backend.push(data);
  const page = await browser.newPage({ viewport }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.route('**/api/layout', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: layout }) : r.continue()));
  try {
    const started = Date.now();
    await page.goto(url);
    await page.waitForSelector('body.ready', { timeout: 60000 });
    const ready = Date.now() - started;
    await page.waitForTimeout(1200);
    const seen = await body?.(page);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    if (errors.length) throw new Error(errors.slice(0, 3).join(' | '));
    console.log('ok   ', name, JSON.stringify({ ready, ...seen }));
  } catch (e) { failed++; console.log('FAIL ', name, e.message.split('\n')[0]); }
  await page.close();
}
const measure = (page) => page.evaluate(async () => {
  const before = origami.stats.frames, at = performance.now();
  for (let i = 0; i < 40; i++) { origami.stage.cam.zoomAt(i < 20 ? 1.03 : 0.97); origami.wake(); await new Promise(requestAnimationFrame); }
  const fps = ((origami.stats.frames - before) * 1000) / (performance.now() - at);
  return { clusters: origami.stage.clusters.length, fps: Math.round(fps), cpuMs: Math.round(origami.stats.cpu * 10) / 10 };
});
/** The photograph after the camera has rested a moment. */
const resting = async (page) => {
  await page.waitForTimeout(3000);
  return page.evaluate(() => ({ samples: origami.stage.samples, triangles: origami.stage.triangles, shown: getComputedStyle(document.getElementById('photo')).opacity }));
};

await run('nobody', snap([]), async (page) => ({ empty: await page.locator('#empty').isVisible() }));
await run('one', snap([agent(0, 'solo')]), measure);
await run('broken-fields', snap([
  { id: 'a' }, { id: 'b', project: null, cwd: null, title: null, state: 'nonsense', status: 'nonsense' },
  agent(1, 'x', { ctx: { used: NaN, max: 0 }, lastActive: 'ayer', events: null }), agent(2, 'x', { parentId: 'claude:b2' }),
  agent(3, 'עברית العربية 👩‍👩‍👧', { title: '‮' + 'sin espacios'.repeat(60) }), agent(1, 'x'), null, {},
]), measure);
await run('bad-places', many(4), measure, { layout: { 'origami1:dir:/b/p000': [1e12, 0], 'origami1:dir:/b/p001': 'x', 'origami1:dir:/b/p002': [2, -7], 'origami1:dir:/b/p003': [0, 1] } });
await run('same-place-twice', many(3), async (page) => ({ places: await page.evaluate(() => new Set(origami.stage.clusters.map((c) => c.origin.join())).size) }), { layout: { 'origami1:dir:/b/p000': [0, 0], 'origami1:dir:/b/p001': [0, 0], 'origami1:dir:/b/p002': [0, 0] } });
await run('forty-projects', many(40, 4), measure);
await run('two-hundred', many(200, 2), measure);
await run('tiny-window', many(6), measure, { viewport: { width: 320, height: 480 } });
await run('wide-window', many(6), measure, { viewport: { width: 2560, height: 800 } });
await run('tall-window', many(6), measure, { viewport: { width: 600, height: 1400 } });
await run('phone-panel', base, async (page) => { await page.keyboard.press('n'); await page.waitForTimeout(1200); return {}; }, { viewport: { width: 390, height: 844 } });
await run('panel-back', base, async (page) => {
  await page.locator('#counters button', { hasText: 'avisos' }).click();
  await page.locator('#panel .row').first().click();
  await page.locator('#panel .back').click();
  const rows = await page.locator('#panel .row').count();
  await page.keyboard.press('Escape');
  return { rows, closed: !(await page.locator('#panel').isVisible()) };
});
await run('photo-after-moving', base, async (page) => {
  const first = await resting(page);
  for (let i = 0; i < 25; i++) { await page.mouse.move(600, 400); await page.mouse.wheel(0, i % 2 ? 160 : -200); await page.waitForTimeout(30); }
  const again = await resting(page);
  if (!again.samples || again.shown === '0') throw new Error(`the photograph did not come back: ${JSON.stringify(again)}`);
  return { first, again };
});
await run('photo-sixteen', many(16, 6), resting);
await run('photo-past-the-limit', many(17, 6), resting);
await run('photo-resize-storm', many(9, 4), async (page) => {
  for (let i = 0; i < 14; i++) { await page.setViewportSize({ width: 500 + ((i * 173) % 900), height: 400 + ((i * 97) % 500) }); backend.push(many(3 + (i % 9), 3)); await page.waitForTimeout(70); }
  await page.setViewportSize({ width: 1344, height: 756 });
  return resting(page);
});
await run('churn', many(8, 3), async (page) => {
  const read = () => page.evaluate(() => ({ children: origami.stage.scene.children.reduce((n, g) => { g.traverse(() => n++); return n; }, 0), heap: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) }));
  const before = await read();
  for (let i = 0; i < 60; i++) {
    const next = many(8, 3);
    next.sessions = next.sessions.map((s, k) => ({ ...s, state: (k + i) % 2 ? 'working' : 'idle', status: (k + i) % 7 === 0 ? 'waiting' : undefined }));
    backend.push(next);
    await page.waitForTimeout(60);
  }
  backend.push(many(8, 3));
  await page.waitForTimeout(800);
  return { before, after: await read() };
});

await browser.close();
app.close();
process.exit(failed ? 1 : 0);

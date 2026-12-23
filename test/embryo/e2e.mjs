// The whole page in Chromium over a fake backend, then parity with the concept and performance.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { launchArgs } from '../../tools/browser.mjs';
import { FLOORS, parity } from '../../tools/parity.mjs';
import { fakeBackend, fixture } from './fake-backend.mjs';
import { serve } from '../serve.mjs';

const out = path.resolve(import.meta.dirname, '../../captures/embryo');
fs.mkdirSync(out, { recursive: true });
const canvas = fakeBackend(), app = await serve('embryo', canvas), browser = await chromium.launch(launchArgs);
const results = [], report = {};
let errors = [];
async function open(query = '', options = {}, until = 'body.ready.loaded') {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options }), page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${app.url}/${query}`);
  await page.waitForSelector(until, { timeout: 60_000 });
  await page.waitForTimeout(400);
  return page;
}
const check = async (name, run) => {
  errors = [];
  try { await run(); assert.deepEqual(errors, [], 'errors in the page'); results.push(['ok', name]); }
  catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); }
  console.log(results.at(-1).join('  '));
};
const scene = (page) => page.evaluate(() => embryo.scene.reefs.map((r) => ({ name: r.project.name, at: r.at, capsules: r.capsules.length })));
const screenOf = (page, i = 0, j = 0) => page.evaluate(([i, j]) => { const c = embryo.scene.reefs.find((r) => r.at === i).capsules[j]; return embryo.camera.toScreen((c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2); }, [i, j]);
const settle = (page) => page.waitForTimeout(700);

await check('loads with many projects and counts them', async () => {
  const page = await open();
  assert.match(await page.locator('#counters').innerText(), /AGENTES\s*140[\s\S]*AVISOS\s*003/);
  assert.equal((await scene(page)).length, 18);
  assert.match(await page.title(), /^\(3\) Agent Embryo$/);
  await page.screenshot({ path: path.join(out, 'fixture.png') });
  await page.context().close();
});

await check('hostile strings stay text', async () => {
  const page = await open();
  await page.locator('#counters button', { hasText: 'AGENTES' }).click();
  await page.locator('#panel .row', { hasText: '<script>' }).click();
  await page.waitForSelector('#panel dl');
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  assert.equal(await page.locator('#panel img, #panel script, #callouts img').count(), 0);
  await page.context().close();
});

await check('limits of each program, with «—» for what is not reported', async () => {
  const page = await open();
  await page.locator('#counters button', { hasText: 'CUOTA' }).click();
  assert.match(await page.locator('#panel').innerText(), /Codex[\s\S]*5 horas[\s\S]*—[\s\S]*Semana[\s\S]*37%[\s\S]*1k/);
  await page.context().close();
});

await check('click on a capsule opens its agent with 24 h of activity, back to top and editor', async () => {
  const page = await open();
  await page.mouse.click(...(await screenOf(page)));
  await page.waitForSelector('#panel .log li');
  await page.waitForFunction(() => document.querySelectorAll('#panel .log li').length > 50);
  assert.equal(await page.locator('#panel .top').isVisible(), false);
  await page.locator('#panel .body').evaluate((el) => el.scrollTo(0, 600));
  await page.locator('#panel .top').click();
  await page.waitForFunction(() => document.querySelector('#panel .body').scrollTop === 0);
  await page.locator('#panel .act').click();
  await page.waitForSelector('text=Abierto en Test');
  await page.screenshot({ path: path.join(out, 'panel.png') });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#panel').isVisible(), false);
  await page.context().close();
});

await check('search by name and by activity, keyboard only', async () => {
  const page = await open();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('nandu');
  assert.equal(await page.locator('#search .row').count(), 1);
  await page.locator('#search input').fill('zanahoria');
  await page.waitForSelector('#search .row >> text=Dijo zanahoria');
  await page.screenshot({ path: path.join(out, 'search.png') });
  await page.keyboard.press('Enter');
  await page.waitForSelector('#panel h2 >> text=Task 0');
  await page.context().close();
});

await check('N jumps between the agents that wait', async () => {
  const page = await open();
  const seen = new Set();
  for (let i = 0; i < 3; i++) { await page.keyboard.press('n'); await page.waitForSelector('#panel dl'); seen.add(await page.locator('#panel h2').innerText()); }
  assert.equal(seen.size, 3);
  await page.context().close();
});

await check('drag, wheel, WASD, arrows and Escape move and restore the camera', async () => {
  const page = await open(), cam = () => page.evaluate(() => [embryo.camera.x, embryo.camera.y, embryo.camera.zoom].map(Math.round));
  const home = await cam();
  await page.mouse.move(700, 450); await page.mouse.wheel(0, -900); await settle(page);
  assert.ok((await page.evaluate(() => embryo.camera.zoom)) > 2);
  const before = await cam();
  await page.mouse.down(); await page.mouse.move(500, 350, { steps: 5 }); await page.mouse.up(); await settle(page);
  assert.notDeepEqual(await cam(), before);
  for (const key of ['d', 's', 'a', 'w', 'ArrowLeft', 'ArrowUp']) {
    const at = await cam(); await page.keyboard.down(key); await page.waitForTimeout(220); await page.keyboard.up(key); await settle(page);
    assert.notDeepEqual(await cam(), at, key);
  }
  await page.keyboard.press('Escape'); await settle(page);
  assert.deepEqual(await cam(), home);
  assert.equal(await page.locator('#panel').isVisible(), false);
  await page.context().close();
});

await check('zoomed out shows every reef; off-screen alerts are pointed at from the edge', async () => {
  const page = await open();
  for (let i = 0; i < 16; i++) await page.keyboard.press('-');
  await settle(page);
  assert.ok(await page.evaluate(() => embryo.scene.reefs.every((r) => r.capsules.every((c) => { const [x, y] = embryo.camera.toScreen(...c.a); return x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight; }))));
  await page.screenshot({ path: path.join(out, 'overview.png') });
  await page.keyboard.press('Escape'); await page.mouse.move(100, 800);
  for (let i = 0; i < 8; i++) await page.keyboard.press('+');
  await settle(page);
  assert.ok((await page.locator('.notice:visible').count()) >= 1);
  await page.locator('.notice:visible').first().click({ force: true }); // it pulses, so it is never "stable"
  await page.waitForSelector('#panel dl');
  await page.context().close();
});

await check('places survive a reload and a new project moves nobody', async () => {
  const page = await open();
  const before = await scene(page);
  await page.reload(); await page.waitForSelector('body.ready'); await settle(page);
  assert.deepEqual(await scene(page), before);
  const next = fixture(); next.sessions.push({ id: 'claude:new', project: 'brand-new', cwd: '/x/brand-new', state: 'working', status: 'waiting', title: 'New', lastActive: Date.now() });
  canvas.push(next);
  await page.waitForFunction(() => embryo.scene.reefs.length === 19);
  const after = await scene(page);
  for (const reef of before) assert.equal(after.find((r) => r.name === reef.name).at, reef.at, reef.name);
  canvas.push(fixture());
  await page.context().close();
});

await check('radial menu by mouse and key, and claims released through the server', async () => {
  const page = await open();
  await page.keyboard.press('i');
  assert.equal(await page.locator('.spoke').count(), 6);
  await settle(page);
  await page.screenshot({ path: path.join(out, 'radial.png') });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.spokes').isVisible(), false);
  await page.locator('.compass').click();
  await page.locator('.spoke', { hasText: 'Reservas' }).click();
  assert.match(await page.locator('#panel').innerText(), /codex-1[\s\S]*<b>no tocar<\/b>/);
  await page.locator('#panel .act', { hasText: 'Liberar' }).click();
  await page.waitForSelector('#panel >> text=Liberada');
  const call = canvas.calls.find((c) => c.url === '/api/claims/release');
  assert.deepEqual(call.body, { id: 'claim-1' });
  await page.context().close();
});

await check('resting projects orbit the pearl instead of holding a reef', async () => {
  const page = await open();
  assert.ok(!(await scene(page)).some((r) => r.name === 'sleeping' || r.name === 'bare'));
  assert.equal(await page.locator('.planet').count(), 2);
  assert.ok(await page.evaluate(() => [...document.querySelector('.orrery').childNodes].every((n) => n.nodeType === 1)), 'stray text by the pearl');
  await page.locator('.planet[aria-label^="sleeping"]').click({ force: true });
  assert.match(await page.locator('#panel h2').innerText(), /sleeping/);
  await page.locator('.pearl').click();
  assert.match(await page.locator('#panel').innerText(), /En reposo[\s\S]*2 agentes/);
  await settle(page);
  await page.screenshot({ path: path.join(out, 'resting.png') });
  await page.context().close();
});

await check('coming back after a while says what happened meanwhile', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => localStorage.setItem('agentCanvas.seen', String(Date.now() - 3 * 3_600_000)));
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.url);
  await page.waitForSelector('#away .row');
  assert.match(await page.locator('#away').innerText(), /Mientras no estabas[\s\S]*y \d+ más/);
  await page.waitForSelector('body.built', { timeout: 60_000 }); await settle(page);
  await page.screenshot({ path: path.join(out, 'away.png') });
  await page.locator('#away .row').first().click();
  await page.waitForSelector('#panel dl');
  await page.locator('#away .x').click();
  assert.equal(await page.locator('#away').isVisible(), false);
  await context.close();
});

await check('mobile: everything on screen, no horizontal scroll, panel as a sheet', async () => {
  const page = await open('?demo=1', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await page.evaluate(() => embryo.scene.reefs.every((r) => r.capsules.every((c) => { const [x, y] = embryo.camera.toScreen((c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2); return x > 0 && y > 0 && x < innerWidth && y < innerHeight; }))));
  await page.screenshot({ path: path.join(out, 'mobile.png') });
  await page.touchscreen.tap(...(await screenOf(page)));
  await page.waitForSelector('#panel dl');
  await settle(page); // it slides in
  const box = await page.locator('#panel').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844);
  await page.context().close();
});

await check('it moves at rest, and stays still with reduced motion', async () => {
  const moving = await open('?demo=1', {}, 'body.built'), a = await moving.screenshot();
  await moving.waitForTimeout(900);
  assert.ok(!a.equals(await moving.screenshot()), 'nothing moved');
  await moving.context().close();
  const calm = await open('?demo=1', { reducedMotion: 'reduce' }, 'body.built');
  await settle(calm);
  const b = await calm.screenshot(); await calm.waitForTimeout(900);
  assert.ok(b.equals(await calm.screenshot()), 'something moved');
  await calm.context().close();
});

await check('backend gone: said on screen, and back when it returns', async () => {
  const lonely = await serve('embryo', { api: () => ({ status: 503, data: {} }), stream: (res) => res.writeHead(503).end() }), context = await browser.newContext(), page = await context.newPage();
  await page.goto(lonely.url);
  await page.waitForSelector('text=SIN CONEXIÓN', { timeout: 12_000 });
  await context.close(); lonely.close();
  errors = []; // the failed requests are the point
});

await check('performance: 600 projects', async () => {
  canvas.push(fixture(Date.now(), 600));
  const page = await open();
  await page.waitForFunction(() => embryo.scene.reefs.length > 600);
  for (let i = 0; i < 40; i++) await page.keyboard.press('-');
  await settle(page);
  report.stress = await page.evaluate(async () => {
    const times = [];
    let last = performance.now();
    await new Promise((done) => { const tick = (t) => { times.push(t - last); last = t; embryo.wake(); if (times.length < 120) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
    times.sort((a, b) => a - b);
    return { median: times[60], p95: times[114], cpu: embryo.stats.cpu, sprites: embryo.stats.sprites, reefs: embryo.scene.reefs.length };
  });
  assert.ok(report.stress.median < 20, `median frame ${report.stress.median.toFixed(1)} ms`);
  canvas.push(fixture());
  await page.context().close();
});

await check('performance: load, frame cost, idle rate and memory', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }), page = await context.newPage(), cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.goto(`${app.url}/?demo=1`); await page.waitForSelector('body.ready.loaded', { timeout: 60_000 });
  const readyMs = await page.evaluate(() => performance.now());
  await page.waitForSelector('body.built', { timeout: 60_000 });
  const builtMs = await page.evaluate(() => performance.now());
  // the second visit takes the meshes from the browser's cache
  await page.reload(); await page.waitForSelector('body.built', { timeout: 60_000 });
  const cachedMs = await page.evaluate(() => performance.now());
  assert.ok(await page.evaluate(() => !performance.getEntriesByType('resource').some((e) => /\.(png|jpe?g|webp)$/.test(e.name))), 'a picture was loaded');
  await page.waitForTimeout(3000);
  const first = await page.evaluate(() => embryo.stats.frames);
  await page.waitForTimeout(2000);
  const net = await page.evaluate(() => performance.getEntriesByType('resource').concat(performance.getEntriesByType('navigation')).reduce((n, e) => n + (e.encodedBodySize || 0), 0));
  const { metrics } = await cdp.send('Performance.getMetrics'), heap = metrics.find((m) => m.name === 'JSHeapUsedSize').value;
  report.page = { readyMs, builtMs, cachedMs, transferKB: net / 1024, idleFps: ((await page.evaluate(() => embryo.stats.frames)) - first) / 2, cpuMsPerFrame: await page.evaluate(() => embryo.stats.cpu), heapMB: heap / 1048576 };
  assert.ok(readyMs < 3000, `first look in ${readyMs}`);
  assert.ok(builtMs < 15_000, `built in ${builtMs}`);
  assert.ok(cachedMs < 2500, `second visit in ${cachedMs}`);
  assert.ok(report.page.transferKB < 340, `${report.page.transferKB} KB`);
  assert.ok(report.page.idleFps <= 34 && report.page.idleFps >= 20, `${report.page.idleFps} fps at rest`);
  assert.ok(report.page.cpuMsPerFrame < 4, `${report.page.cpuMsPerFrame} ms of CPU per frame`);
  assert.ok(report.page.heapMB < 20, `${report.page.heapMB} MB`);
  await context.close();
});

await check('likeness to the concept does not get worse', async () => {
  report.parity = await parity(app.url, out);
  for (const [k, v] of Object.entries(FLOORS)) assert.ok(k === 'deltaE' ? report.parity.whole[k] <= v : report.parity.whole[k] >= v, `whole ${k} ${report.parity.whole[k].toFixed(3)}`);
});

await browser.close(); app.close();
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ results, ...report }, null, 1));
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length}`);
console.log(JSON.stringify({ page: report.page, stress: report.stress }));
process.exit(failed ? 1 : 0);

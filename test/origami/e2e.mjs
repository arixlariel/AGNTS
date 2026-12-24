// The whole page in Chromium over a fake backend.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { launchArgs } from '../../tools/browser.mjs';
import { fakeBackend, fixture } from './fake-backend.mjs';
import { serve } from '../serve.mjs';

const out = path.resolve(import.meta.dirname, '../../captures/origami');
fs.mkdirSync(out, { recursive: true });
const backend = fakeBackend(), app = await serve('origami', backend), browser = await chromium.launch(launchArgs);
let errors = [], failed = 0;
async function open(query = '', options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options }), page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${app.url}/${query}`);
  await page.waitForSelector('body.ready', { timeout: 60_000 });
  await page.waitForTimeout(900);
  return page;
}
const check = async (name, run) => {
  errors = [];
  try { await run(); assert.deepEqual(errors, [], 'errors in the page'); console.log(`ok    ${name}`); }
  catch (e) { failed++; console.log(`FAIL  ${name}  ${e.message.split('\n')[0]}`); }
};
const settle = (page) => page.waitForTimeout(900);
const clusters = (page) => page.evaluate(() => origami.stage.clusters.map((c) => ({ name: c.project.name, slot: c.place.slot, variant: c.place.variant, resting: c.resting })));
const camera = (page) => page.evaluate(() => [origami.stage.cam.x, origami.stage.cam.z, origami.stage.cam.d].map((v) => Math.round(v) || 0));
/** The pixel over an agent's desk. */
const deskOf = (page, id) => page.evaluate((id) => { const p = origami.stage.clusters.map((c) => c.spot(id)).find(Boolean); return origami.stage.cam.screen([p[0], p[1] - 0.4, p[2]]); }, id);

await check('the concept: four clusters, its captions and a seal for the approval', async () => {
  const page = await open('?demo=1', { viewport: { width: 1344, height: 756 } });
  assert.equal((await clusters(page)).length, 4);
  assert.match(await page.locator('#labels').innerText(), /APROBACIÓN \/\/ SELLAR EL PLIEGO/i);
  assert.equal(await page.evaluate(() => origami.stage.seals.length), 1);
  await page.screenshot({ path: path.join(out, 'concept.png') });
  await page.context().close();
});

await check('one cluster per project, counted, saved, and hostile strings stay text', async () => {
  const page = await open();
  assert.equal((await clusters(page)).length, 20);
  assert.match(await page.locator('#counters').innerText(), /140 AGENTES[\s\S]*3 AVISOS/i);
  assert.equal(await page.title(), '(3) Agent Origami');
  const patch = backend.calls.find((c) => c.method === 'PATCH');
  assert.equal(Object.keys(patch.body).filter((k) => k.startsWith('origami1:dir:')).length, 20);
  await page.locator('#counters button', { hasText: 'agentes' }).click();
  await page.locator('#panel .row', { hasText: '<script>' }).click();
  await page.waitForSelector('#panel dl');
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  assert.equal(await page.locator('#panel img, #panel script, #labels img').count(), 0);
  await page.screenshot({ path: path.join(out, 'fixture.png') });
  await page.context().close();
});

await check('a click on a desk opens its agent; Escape closes it', async () => {
  const page = await open('?demo=1');
  await page.mouse.click(...(await deskOf(page, 'demo:7')));
  await page.waitForSelector('#panel h2 >> text=Sellar el pliego');
  await settle(page);
  await page.screenshot({ path: path.join(out, 'panel.png') });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#panel').isVisible(), false);
  await page.context().close();
});

await check('search, N and the limits', async () => {
  const page = await open();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('zanahoria');
  await page.waitForSelector('#search .row >> text=Dijo zanahoria');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#panel h2 >> text=Task 0');
  const seen = new Set();
  for (let i = 0; i < 3; i++) { await page.keyboard.press('n'); await page.waitForTimeout(200); seen.add(await page.locator('#panel h2').innerText()); }
  assert.equal(seen.size, 3);
  await page.locator('#tools button', { hasText: 'Cuota' }).click();
  assert.match(await page.locator('#panel').innerText(), /Codex[\s\S]*37%/);
  await page.context().close();
});

await check('wheel, drag, WASD, arrows and Escape move and restore the camera', async () => {
  const page = await open(), home = await camera(page);
  await page.mouse.move(700, 450); await page.mouse.wheel(0, -900); await settle(page);
  assert.ok((await camera(page))[2] < home[2] / 2);
  for (const key of ['d', 's', 'a', 'w', 'ArrowLeft', 'ArrowUp']) {
    const at = await camera(page); await page.keyboard.down(key); await page.waitForTimeout(250); await page.keyboard.up(key); await settle(page);
    assert.notDeepEqual(await camera(page), at, key);
  }
  const before = await camera(page);
  await page.mouse.down(); await page.mouse.move(520, 360, { steps: 5 }); await page.mouse.up(); await settle(page);
  assert.notDeepEqual(await camera(page), before);
  await page.keyboard.press('Escape'); await settle(page);
  assert.deepEqual(await camera(page), home);
  await page.context().close();
});

await check('a new agent joins its cluster without moving anyone; a phone fits', async () => {
  const page = await open(), before = await clusters(page), data = fixture();
  data.sessions.push({ ...data.sessions[1], id: 'claude:new', project: 'brand-new', cwd: '/x/brand-new', lastActive: Date.now() });
  backend.push(data);
  await page.waitForFunction(() => origami.stage.clusters.length === 21);
  const after = await clusters(page);
  for (const c of before) assert.deepEqual(after.find((a) => a.name === c.name), c);
  await page.context().close();
  backend.push(fixture());
  const phone = await open('?demo=1', { viewport: { width: 390, height: 844 }, hasTouch: true });
  await phone.screenshot({ path: path.join(out, 'mobile.png') });
  await phone.context().close();
});

await check('WebGL2 draws it too', async () => {
  const page = await open('?demo=1&gl=1');
  assert.equal(await page.evaluate(() => origami.stage.backend), 'webgl2');
  await page.screenshot({ path: path.join(out, 'webgl2.png') });
  await page.context().close();
});

await browser.close();
app.close();
process.exit(failed ? 1 : 0);

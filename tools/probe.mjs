// Scripted captures of engine states (hero close-up, pointer magnet, fault, waiting). node tools/probe.mjs <base> <outPrefix>
import { chromium } from 'playwright';
const [base = 'http://127.0.0.1:4795', out = 'captures/p'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 500) + ' @ ' + (m.location().url || '')); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(`${base}/engine/test.html?demo=1`);
await page.waitForTimeout(7000);
const pick = (kind) => page.evaluate((k) => { const s = window.__store; const p = s.state.projects.find((x) => x.kind === k) || s.state.projects[0]; s.select({ type: 'project', id: p.name }); return p.name; }, kind);
for (const kind of ['working', 'fault', 'waiting', 'context']) {
  console.log(kind, await pick(kind));
  await page.waitForTimeout(3200);
  await page.screenshot({ path: `${out}-${kind}.png` });
}
// magnet wand: hover over the focused vessel
await pick('working');
await page.waitForTimeout(3000);
await page.mouse.move(860, 560);
await page.waitForTimeout(400);
await page.mouse.move(905, 545, { steps: 8 });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}-magnet.png` });
console.log(await page.evaluate(() => JSON.stringify(window.__stats)));
console.log([...new Set(errors)].join('\n'));
await browser.close();

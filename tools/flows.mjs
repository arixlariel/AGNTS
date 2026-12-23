// End-to-end interaction check on the full app (demo mode). node tools/flows.mjs <base>
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://127.0.0.1:4795';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(`${base}/?demo=1`);
await page.waitForTimeout(8000);
const state = (js) => page.evaluate(`import('/core/store.js').then((s) => ${js})`);
const report = (name, value) => console.log(name.padEnd(34), JSON.stringify(value));
const box = await page.locator('#gl-canvas').boundingBox();
await page.mouse.click(box.x + box.width * 0.46, box.y + box.height * 0.78);
await page.waitForTimeout(1500);
report('click en el cuenco delantero', await state('s.state.selection'));
await page.keyboard.press('r');
await page.waitForTimeout(1500);
report('tecla R limpia la selección', await state('s.state.selection'));
const anchor = await page.evaluate(() => window.__stage.anchors()[0]);
await page.mouse.click(box.x + anchor.x, box.y + anchor.y + 150);
await page.waitForTimeout(1200);
report(`click bajo el rótulo ${anchor.name}`, await state('s.state.selection'));
const allow = page.getByText('ALLOW', { exact: true }).first();
if (await allow.count()) {
  const b = await allow.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(1600); await page.mouse.up();
  await page.waitForTimeout(800);
  report('HITL pendientes tras mantener ALLOW', await state('s.state.hitl.length'));
}
await state("(s.setKnob('dispersion', 1.8), s.setKnob('flux', 1.5), s.pulse(), 1)");
await page.waitForTimeout(700);
await page.screenshot({ path: 'captures/05-pulso.png' });
await page.waitForTimeout(45000);
report('tras 60 s', await page.evaluate(() => ({ stats: window.__stats, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) })));
await page.screenshot({ path: 'captures/05-60s.png' });
console.log([...new Set(errors)].join('\n') || 'sin errores');
await browser.close();

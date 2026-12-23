// Capture tool: node tools/shot.mjs <url> <out.png> [waitMs] [w] [h] [dpr] [evalJs]
import { chromium } from 'playwright';
const [url, out, wait = '4000', w = '1600', h = '1000', dpr = '2', js] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr });
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.type() + ': ' + m.text().slice(0, 600)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(url);
await page.waitForTimeout(+wait);
if (js) { console.log('eval:', JSON.stringify(await page.evaluate(js))); await page.waitForTimeout(1500); }
await page.screenshot({ path: out });
const info = await page.evaluate(async () => ({ gpu: !!navigator.gpu && !!(await navigator.gpu.requestAdapter()), fps: await new Promise((r) => { let n = 0; const t = performance.now(); (function f() { n++; performance.now() - t < 2000 ? requestAnimationFrame(f) : r(n / 2); })(); }), stats: window.__stats || null }));
console.log(JSON.stringify(info));
console.log([...new Set(errors)].slice(0, 20).join('\n'));
await browser.close();

// node tools/shot.mjs <url> <out.png> [width height]: one capture, printing any error of the page.
import { chromium } from 'playwright';
import { launchArgs } from './browser.mjs';
const [url, out, w = 1344, height = 756] = process.argv.slice(2);
const browser = await chromium.launch(launchArgs), page = await browser.newPage({ viewport: { width: +w, height: +height } });
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto(url);
await page.waitForSelector('body.ready.built', { timeout: 40_000 }).catch(() => console.log('not ready'));
await page.waitForTimeout(900);
await page.screenshot({ path: out });
await browser.close();

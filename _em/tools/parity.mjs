// Captures ?concept=1 at the concept's size and measures it against the concept. Needs `npm start` running (or URL).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchArgs } from './browser.mjs';
import { measureInPage } from './measure.mjs';

export const REGIONS = {
  whole: [0, 0, 1344, 756], island1: [190, 245, 380, 390], island2: [355, 140, 260, 235], island3: [730, 105, 270, 255], island4: [765, 240, 390, 420],
  lantern: [1000, 485, 180, 140], storm: [1120, 240, 120, 125], amberJelly: [210, 495, 170, 115], web: [520, 280, 260, 300], water: [620, 60, 240, 100], hud: [20, 15, 180, 40], labels: [135, 210, 150, 55],
};
/** The scene is built by code, so it will never match pixel by pixel: these only catch it drifting away. */
export const FLOORS = { psnr: 16, ssim: 0.52, deltaE: 11, histogram: 0.86 };

export async function parity(url, outDir) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), browser = await chromium.launch(launchArgs);
  try {
    const page = await browser.newPage({ viewport: { width: 1344, height: 756 }, deviceScaleFactor: 1 });
    await page.goto(`${url}/?concept=1`);
    await page.waitForSelector('body.ready.built', { timeout: 60_000 });
    await page.waitForTimeout(500);
    const shot = await page.screenshot();
    const a = `data:image/jpeg;base64,${fs.readFileSync(path.join(root, 'concept', 'preview_01_abyssal_1797943120520.jpg')).toString('base64')}`;
    const blank = await browser.newPage();
    const { results, diff } = await blank.evaluate(measureInPage, { a, b: `data:image/png;base64,${shot.toString('base64')}`, regions: REGIONS, W: 1344, H: 756 });
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'concept.png'), shot);
    fs.writeFileSync(path.join(outDir, 'diff.png'), Buffer.from(diff, 'base64'));
    fs.writeFileSync(path.join(outDir, 'parity.json'), JSON.stringify(results, null, 1));
    return results;
  } finally { await browser.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = await parity(process.argv[2] || 'http://127.0.0.1:4796', 'captures');
  console.table(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([m, n]) => [m, +n.toFixed(3)]))])));
}

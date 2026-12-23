// HUD interaction test against the fake stage: node public/ui/hud-test.mjs [outDir]
import { chromium } from 'playwright';
const out = process.argv[2] || '.';
const base = process.env.URL || 'http://127.0.0.1:4794/ui/test.html?demo=1';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); };
await page.goto(base);
await page.waitForTimeout(3000);
const store = (fn) => page.evaluate(`import('/core/store.js').then((m) => (${fn})(m))`);

check('agents listed', (await page.locator('.q-list .q').count()) >= 11);
check('labels per project', (await page.locator('.labels .tag').count()) === 6);
await page.locator('.q-list .q').first().click();
check('inspector opens', await page.locator('.inspector:not(.off)').count() === 1);
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/inspector.png` });
await page.keyboard.press('Escape');
check('inspector closes', await page.locator('.inspector.off').count() === 1);
await page.locator('.tag', { hasText: 'atlas-api' }).click();
check('label selects project', (await store('(m)=>m.state.selection?.id')) === 'atlas-api');
await page.keyboard.press('Escape');

await page.keyboard.press('Meta+k');
await page.keyboard.type('flaky');
await page.screenshot({ path: `${out}/palette.png` });
await page.keyboard.press('Enter');
check('palette selects agent', (await store('(m)=>m.state.selection?.type')) === 'session');
await page.keyboard.press('Escape');

const flux = page.getByRole('slider', { name: 'FLUX' });
await flux.focus(); await page.keyboard.press('ArrowUp');
check('dial changes knob', (await store('(m)=>m.state.knobs.flux')) === 1.05);
await flux.dblclick();

const allow = page.getByRole('button', { name: 'ALLOW' });
await allow.click();
check('short click does not approve', (await store('(m)=>m.state.hitl.length')) === 1);
const b = await allow.boundingBox();
await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
await page.waitForTimeout(400); await page.screenshot({ path: `${out}/holding.png` });
await page.waitForTimeout(800); await page.mouse.up();
check('hold approves', (await store('(m)=>m.state.hitl.length')) === 0);
check('chamber seals', (await page.locator('.seal').count()) === 1);

await page.keyboard.press('m'); await page.waitForTimeout(900);
const w = await page.locator('#stage').evaluate((e) => e.clientWidth);
check('cinema widens stage', w > 1500, `(${w}px)`);
await page.screenshot({ path: `${out}/cinema.png` });
await page.keyboard.press('m');

// hostile strings must render as text
await store(`(m)=>{ const x = { id:'x1', title:'<img src=x onerror=window.__pwn=1>'+'A'.repeat(200), project:'<b>evil</b>', tool:'claude', state:'working', ctx:{used:190000,max:200000}, lastActive:Date.now(), events:[] };
  const snap = m.state.snapshot; m.ingest({ ...snap, sessions:[...snap.sessions, x] }); m.select({type:'session', id:'x1'}); }`);
await page.waitForTimeout(400);
check('no injection', !(await page.evaluate(() => window.__pwn)));
const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
check('no page overflow', over <= 0, `(${over})`);
await page.keyboard.press('Escape');

await store('(m)=>m.ingest({ sessions: [], harnesses: [], hitl: [] })');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/empty.png` });

for (const [name, width, height] of [['laptop', 1280, 720], ['mobile', 390, 844]]) {
  await page.setViewportSize({ width, height }); await page.reload(); await page.waitForTimeout(3500);
  await page.screenshot({ path: `${out}/${name}.png` });
}
check('no console errors', !errors.length, errors.slice(0, 5).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);

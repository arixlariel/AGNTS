// Full page in Chrome against the fake Agent Canvas, then in demo mode. node test/e2e.mjs [screenshotDir]
import { chromium } from 'playwright';
import { fakeCanvas } from './fake-canvas.mjs';
import { startOffice } from './office.mjs';

const shots = process.argv[2];
const canvas = await fakeCanvas(), office = await startOffice(canvas.url);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); };

async function open(path, viewport = { width: 1600, height: 1000 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text().slice(0, 300)));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(office.url + path);
  await page.waitForTimeout(6000);
  const store = (js) => page.evaluate(`import('/core/store.js').then((s) => ${js})`);
  return { page, errors, store };
}
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
async function hold(page, label) {
  const b = await page.getByText(label, { exact: true }).first().boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down(); await page.waitForTimeout(1500); await page.mouse.up();
  await page.waitForTimeout(800);
}

try {
  // --- live data, awkward on purpose
  const { page, errors, store } = await open('/');
  const text = await page.locator('body').innerText();
  check('live stream connected', /ÚLTIMAS 24 H/.test(text) && !/SIN CONEXIÓN/.test(text));
  check('nothing injected', !(await page.evaluate(() => window.pwned)) && !(await page.locator('.q-list img, .req script').count()));
  check('long approval shown verbatim with what is missing', text.includes('rm -rf build') && text.includes('Faltan 321 caracteres'));
  check('approval names its project from the folder', text.includes('asks pide usar Bash'));
  check('unreported quota is not drawn as unlimited', /Claude[^]*?Sin límite informado/.test(await page.locator('.reservoirs').innerText()) && (await page.locator('.reservoirs .harness').first().locator('.limit').count()) === 0);
  check('no demo switch, no UTC', !/\bDEMO\b|UTC/.test(await page.locator('.top').innerText()));
  check('the log has the last 24 hours and scrolls', canvas.calls.some((c) => c.url.startsWith('/api/session')) && await page.locator('.stream ol').evaluate((e) => getComputedStyle(e).overflowY === 'auto'));
  // every counter opens exactly what it counts
  for (const [label, only] of [['ESPERAN', 'waiting'], ['CONTEXTO', 'context'], ['FALLOS', 'fault']]) {
    const counter = page.locator('.top .stat', { hasText: label });
    const n = Number(await counter.locator('strong').innerText());
    await counter.click();
    check(`counter ${only} lists its own`, (await page.locator('.q-list .q').count()) === Math.min(80, n) && (await page.locator('.queue .only').isVisible()), String(n));
  }
  await page.locator('.top .stat', { hasText: 'AGENTES' }).click();
  check('the agents counter lists all again', !(await page.locator('.queue .only').isVisible()));
  const map = await page.locator('.constel canvas').boundingBox();
  await page.mouse.move(map.x + 20, map.y + 20); await page.mouse.down(); await page.mouse.move(map.x + 90, map.y + 70, { steps: 5 }); await page.mouse.up();
  check('dragging the constellation selects nothing', !(await store('s.state.selection')));
  check('agent list says how many are left out', /\+\d+ MÁS/.test(text));
  check('four pools at most', (await page.evaluate(() => window.__stage.anchors().length)) <= 4);
  check('a waiting agent wears the reticle', (await page.locator('.labels .sight').count()) >= 1);
  await shot(page, 'live');
  const off = await page.evaluate(`import('/core/store.js').then((s) => s.state.projects.map((p) => p.name).find((n) => !window.__stage.anchors().some((a) => a.name === n)))`);
  await store(`s.select({ type: 'project', id: ${JSON.stringify(off)} })`);
  await page.waitForTimeout(2500);
  check('selecting a project off stage brings it in', await page.evaluate((n) => window.__stage.anchors().some((a) => a.name === n), off), off);
  await store(`s.select({ type: 'session', id: 'claude:133' })`);
  await page.waitForTimeout(1500);
  const sheet = await page.locator('.inspector').innerText();
  check('inspector shows backend detail', sheet.includes('detail line') && sheet.includes('app.js'));
  await shot(page, 'inspector');
  await store('s.select(null)');
  const allow = page.locator('.req .hold').first();
  check('PERMITIR stays locked until the whole request has been seen', await allow.isDisabled() || (await page.locator('.req pre').evaluate((e) => e.scrollHeight <= e.clientHeight + 2)));
  await page.locator('.req pre').evaluate((e) => (e.scrollTop = e.scrollHeight));
  await page.waitForTimeout(200);
  // a second request arrives under a touch that takes no focus (so no blur cancels it): nothing may be sent
  await page.locator('.req .hold').first().dispatchEvent('pointerdown');
  await page.waitForTimeout(250);
  await store(`(s.state.hitl.push({ ...s.state.hitl[0], id: 'h2' }), s.emit('change', s.state))`);
  await page.waitForTimeout(1500);
  check('a request rebuilt mid-hold is not approved', !canvas.calls.some((c) => c.url === '/api/hitl/resolve'));
  await store(`(s.state.hitl.pop(), s.emit('change', s.state))`);
  await page.locator('.req pre').evaluate((e) => (e.scrollTop = e.scrollHeight));
  await page.waitForTimeout(200);
  await hold(page, 'PERMITIR');
  const post = canvas.calls.find((c) => c.url === '/api/hitl/resolve');
  check('holding ALLOW reaches Agent Canvas', post && JSON.parse(post.body).decision === 'allow' && post.header === '1');
  canvas.server.closeAllConnections();
  canvas.server.close();
  await page.waitForTimeout(6000);
  const gone = await page.locator('body').innerText();
  check('losing Agent Canvas is said, not hidden', /SIN CONEXIÓN/.test(gone) && /SIN CONTACTO/.test(gone));
  check('no console errors', !errors.filter((e) => !/502|Failed to load/.test(e)).length, errors.join(' | ').slice(0, 300));
  await page.close();

  // --- demo mode: interaction and soak
  const demo = await open('/?demo=1');
  const anchor = await demo.page.evaluate(() => window.__stage.anchors()[0]);
  const box = await demo.page.locator('#gl-canvas').boundingBox();
  await demo.page.mouse.click(box.x + anchor.cx, box.y + anchor.cy);
  await demo.page.waitForTimeout(1200);
  check('click in the scene selects', !!(await demo.store('s.state.selection')), anchor.name);
  await demo.page.keyboard.press('r');
  check('R clears', !(await demo.store('s.state.selection')));
  await demo.page.keyboard.press('Meta+k');
  await demo.page.keyboard.type('atlas');
  await demo.page.keyboard.press('Enter');
  check('palette selects', (await demo.store('s.state.selection'))?.id === 'atlas-api');
  await demo.store("s.select({ type: 'session', id: s.state.sessions[0].id })");
  await demo.page.waitForTimeout(800);
  check('a sheet with nothing extra to show prints no "null"', !(await demo.page.locator('.inspector').innerText()).includes('null'));
  await demo.page.keyboard.press('Escape');
  await demo.store("(s.setKnob('flux', 1.8), s.setKnob('dispersion', 1.8), s.pulse(), 1)");
  await demo.page.waitForTimeout(30_000);
  const stats = await demo.page.evaluate(() => ({ ...window.__stats, heapMB: Math.round(performance.memory?.usedJSHeapSize / 1e6) }));
  check('still rendering after 30 s', stats.fps > 20, JSON.stringify(stats));
  await shot(demo.page, 'demo');
  check('no console errors (demo)', !demo.errors.length, demo.errors.join(' | '));
  await demo.page.close();

  const english = await open('/?demo=1&lang=en');
  const words = await english.page.locator('body').innerText();
  check('?lang=en brings the English interface back', /APPROVAL CHAMBER/.test(words) && !/APROBACIONES|PROYECTOS/.test(words));
  await english.page.close();

  const phone = await open('/?demo=1&gl=1', { width: 390, height: 844 });
  await phone.page.getByText('PANELES').click();
  await phone.page.waitForTimeout(800);
  check('phone can reach the approval chamber', await phone.page.locator('.req .decide').isVisible() && (await phone.page.locator('.rail.right').boundingBox()).x >= 0);
  check('phone, WebGL2 fallback: renders without page overflow', await phone.page.evaluate(() => window.__stats && !window.__stats.webgpu && document.documentElement.scrollWidth <= 390));
  check('no console errors (phone)', !phone.errors.length, phone.errors.join(' | '));
} finally {
  await browser.close();
  office.child.kill();
  if (canvas.server.listening) { canvas.server.closeAllConnections(); canvas.server.close(); }
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);

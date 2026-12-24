// Full page in Chrome over a fake backend, then in demo mode. node test/ferrofluid/e2e.mjs [screenshotDir]
import { chromium } from 'playwright';
import { fakeBackend } from './fake-backend.mjs';
import { serve } from '../serve.mjs';

const shots = process.argv[2];
const canvas = fakeBackend(), office = await serve('ferrofluid', canvas);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--ignore-gpu-blocklist'] });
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
try {
  // --- live data, awkward on purpose
  const { page, errors, store } = await open('/');
  const text = await page.locator('body').innerText();
  check('live stream connected', /ÚLTIMAS 24 H/.test(text) && !/SIN CONEXIÓN/.test(text));
  check('nothing injected', !(await page.evaluate(() => window.pwned)) && !(await page.locator('.q-list img').count()));
  check('no approvals panel, no old panels', !(await page.locator('.chamber, .basins, .seismo').count()));
  check('quotas show only what is reported', !/Sin límite|TOKENS GASTADOS/.test(await page.locator('.reservoirs').innerText()) && (await page.locator('.reservoirs .harness').first().locator('.limit').count()) === 0);
  check('the alert count is on the tab, not on the logo', !(await page.locator('.logo b').count()) && (await page.title()) === '(4) Agent Ferrofluid');
  check('text cannot be selected, the search field can', await page.evaluate(() => getComputedStyle(document.body).userSelect === 'none' && [...document.querySelectorAll('input')].every((i) => getComputedStyle(i).userSelect === 'text')));
  check('no sound, no dots on the counters', !(await page.getByRole('button', { name: 'SONIDO' }).count()) && !(await page.locator('.top .stat i').count()));
  check('no tooltips on the map or the dials, no count beside Avisos or the map', !(await page.locator('.constel canvas[title], .dial[title], .constel .head b:not(:empty)').count()) && (await page.locator('.queue .filters button').nth(2).innerText()) === 'AVISOS');
  const widths = () => page.locator('.top .stat').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().left)).join());
  const still = await widths();
  await page.evaluate(() => { window.__counts = [...document.querySelectorAll('.stat strong')].map((v) => { const was = v.textContent; v.textContent = '1'; return was; }); });
  check('the counters stay put when a number changes', still === await widths(), `${still} / ${await widths()}`);
  await page.evaluate(() => document.querySelectorAll('.stat strong').forEach((v, i) => { v.textContent = window.__counts[i]; }));
  check('one agent is singular', /\b1\s+ACTIVO\b/.test(await page.locator('.top').innerText()));
  check('no demo switch, no UTC, no cinema button', !/\bDEMO\b|UTC|CINE/.test(await page.locator('.top').innerText()));
  check('the log has the last 24 hours and scrolls', canvas.calls.some((c) => c.url === '/api/history') && await page.locator('.stream ol').evaluate((e) => getComputedStyle(e).overflowY === 'auto'));
  // every counter opens exactly what it counts
  for (const [label, only] of [['ESPERAN', 'waiting'], ['CONTEXTO', 'context'], ['ERROR', 'fault']]) {
    const counter = page.locator('.top .stat', { hasText: new RegExp(label.replace(/(AN|S)$/, ''), 'i') }).first();
    const n = Number(await counter.locator('strong').innerText());
    await counter.click();
    check(`counter ${only} lists its own`, (await page.locator('.q-list .q').count()) === Math.min(80, n) && (await page.locator('.queue .only').isVisible()), String(n));
  }
  await page.locator('.top .stat', { hasText: 'AGENTE' }).click();
  check('the agents counter lists all again', !(await page.locator('.queue .only').isVisible()));
  // the map: same places as Agent Canvas, never written, explorable and bounded
  const view = () => page.evaluate(() => window.__stage.map.view());
  const whole = await view();
  const map = await page.locator('.constel canvas').boundingBox();
  await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2);
  await page.keyboard.press('Enter');
  check('Enter is not a zoom key', Math.abs((await view()).zoom - whole.zoom) < 1e-6);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -240);
  await page.waitForTimeout(600);
  const closer = await view();
  check('the wheel zooms the map in', closer.zoom > whole.zoom * 1.5, JSON.stringify([whole.zoom, closer.zoom]));
  await page.keyboard.down('d'); await page.waitForTimeout(400); await page.keyboard.up('d');
  check('WASD leaves the map alone', Math.abs((await view()).x - closer.x) < 1);
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(1500); await page.keyboard.up('ArrowRight');
  const moved = await view();
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(500); await page.keyboard.up('ArrowRight');
  check('the arrows move it and stop at the edge', moved.x > closer.x && Math.abs((await view()).x - moved.x) < 1, JSON.stringify([closer.x, moved.x]));
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 240);
  await page.waitForTimeout(600);
  check('it cannot be zoomed out past what there is', Math.abs((await view()).zoom - whole.zoom) < 1e-6);
  await store('s.select(null)');
  await page.mouse.move(map.x + 20, map.y + 20); await page.mouse.down(); await page.mouse.move(map.x + 90, map.y + 70, { steps: 5 }); await page.mouse.up();
  check('dragging the constellation selects nothing', !(await store('s.state.selection')));
  check('the Canvas map is read and never written', canvas.calls.some((c) => c.url === '/api/layout') && !canvas.calls.some((c) => c.method !== 'GET'));
  check('agent list says how many are left out', /\+\d+ MÁS/.test(text));
  const onTable = await page.evaluate(`import('/core/store.js').then((s) => ({ projects: s.state.projects.length, baked: !!window.__stage.baked, pools: window.__stats.pools, names: window.__stage.anchors().length }))`);
  check('the benches hold a dish per project', onTable.baked && onTable.pools === Math.min(36, onTable.projects), JSON.stringify(onTable));
  check('only a few pools are named at once', onTable.names <= 6, JSON.stringify(onTable));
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
  check('card buttons: project, editor, path', (await page.locator('.inspector .act button').allInnerTexts()).join() === 'PROYECTO,EDITOR,RUTA');
  check('the card says log and drops start and the context limit row', /ARCHIVOS EN REGISTRO[\s\S]*REGISTRO DE /.test(sheet) && !/INICIO|LÍMITE|ACTIVIDAD RECIENTE/.test(sheet));
  await store('s.select(null)');
  // the search: alerts, projects and agents; what they did; a project narrows it; no commands
  const palette = page.locator('.palette'), results = () => palette.locator('.results').innerText();
  await page.keyboard.press('Meta+k');
  check('the search box says what it looks in', (await palette.locator('input').getAttribute('placeholder')) === 'Buscar proyecto, agente o registro...');
  check('it opens on alerts, projects and agents, with no commands', /AVISOS[\s\S]*PROYECTOS[\s\S]*AGENTES/.test(await results()) && !/ORDEN|Modo cine|Pantalla completa/i.test(await results()));
  await page.keyboard.type('detail line');
  await page.waitForTimeout(900);
  check('it finds what an agent did', (await results()).includes('Dijo detail line, hace 1 minuto'), (await results()).slice(0, 200));
  await shot(page, 'search');
  await palette.locator('input').fill('');
  await palette.locator('.res[data-key^="p:"]').first().click();
  check('a project narrows the list to its agents', /AGENTES DE /.test(await results()) && (await store('s.state.selection'))?.type === 'project');
  await palette.locator('input').fill('zzzz');
  await page.waitForTimeout(900);
  check('nothing found is said', (await results()).includes('con estos filtros'));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Meta+k');
  await page.keyboard.type('zzzz');
  await page.waitForTimeout(900);
  check('and so is a search with no results', (await results()).includes('Sin resultados'));
  check('the shortcut is written with a space', /⌘ K BUSCAR/.test(await page.locator('.keys').textContent()));
  await page.keyboard.press('Escape');
  check('Escape closes it', !(await palette.isVisible()));
  await page.keyboard.press('/');
  check('the slash opens it too', await palette.isVisible());
  await page.keyboard.press('Escape');
  await store('s.select(null)');
  office.close();
  await page.waitForTimeout(6000);
  const gone = await page.locator('body').innerText();
  check('losing the backend is said, not hidden', /SIN CONEXIÓN/.test(gone));
  check('no console errors', !errors.filter((e) => !/ERR_|Failed to load/.test(e)).length, errors.join(' | ').slice(0, 300));
  await page.close();

  // --- demo mode: interaction and soak
  const second = await serve('ferrofluid', canvas);
  office.url = second.url; office.close = second.close;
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
  await demo.page.keyboard.press('Escape');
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
  await demo.page.route('**/api/version', (r) => r.fulfill({ body: 'a newer one' }));
  const reloaded = await demo.page.waitForEvent('load', { timeout: 20_000 }).then(() => true, () => false);
  check('an open tab moves to the new version by itself', reloaded);
  await demo.page.close();

  // cinema: the panels leave, the canvas takes the window and comes back afterwards; the camera goes all the way round
  const room = await open('/?demo=1');
  const size = () => room.page.locator('#gl-canvas').boundingBox();
  const before = await size();
  await room.page.locator('.logo').click(); await room.page.waitForTimeout(1200);
  check('the logo enters cinema', (await size()).width === 1600 && (await room.page.locator('.stage').boundingBox()).width > 1500);
  await shot(room.page, 'cinema');
  await room.page.locator('.dial').first().focus();
  await room.page.keyboard.press('ArrowUp');
  await room.page.evaluate(() => document.activeElement.blur());
  await room.page.reload();
  await room.page.waitForFunction(() => window.__stage && document.querySelector('.dial strong') && document.querySelector('.stat strong')?.textContent !== '0');
  const kept = await room.page.evaluate(() => [document.getElementById('app').classList.contains('cinema'), document.querySelector('.dial strong').textContent, document.getElementById('app').className]);
  check('cinema and the field dials survive a reload', kept[0] && kept[1] === '1.05', kept.join(' '));
  await room.page.waitForTimeout(1500);
  await room.page.keyboard.press('f'); await room.page.waitForTimeout(1500);
  check('F leaves cinema', (await size()).width < 1600);
  await room.page.keyboard.press('f'); await room.page.waitForTimeout(1500);
  check('and F enters it again', (await size()).width === 1600);
  const far = () => room.page.evaluate(() => Math.hypot(...window.__stage.eye()));
  const d0 = await far();
  await room.page.keyboard.press('Enter'); await room.page.waitForTimeout(1800);
  const d1 = await far();
  await room.page.keyboard.press('Backspace'); await room.page.waitForTimeout(1800);
  check('Enter zooms in and Backspace zooms out', d1 < d0 - 0.1 && (await far()) > d1 + 0.1, `${d0.toFixed(2)} ${d1.toFixed(2)}`);
  await room.page.locator('.logo').click(); await room.page.waitForTimeout(1500);
  check('the logo leaves it and the canvas is the stage again', Math.abs((await size()).width - before.width) < 2);
  const azimuth = () => room.page.evaluate(() => window.__stage.azimuth);
  await room.page.keyboard.down('d'); await room.page.waitForTimeout(4500); await room.page.keyboard.up('d');
  check('the table turns a full lap sideways', Math.abs(await azimuth()) > Math.PI * 2, String(await azimuth()));
  await room.page.keyboard.down('w'); await room.page.waitForTimeout(1900); await room.page.keyboard.up('w');
  await room.page.waitForTimeout(900);
  await shot(room.page, 'over-the-top');
  // wherever it is taken, at the farthest zoom, the camera stays in the room and never under the table top
  const outside = await room.page.evaluate(async () => {
    const room = window.__stage.room();
    const stage = window.__stage, canvas = document.querySelector('#gl-canvas'), bad = [];
    const upright = () => stage.up()[1] > -0.05;
    // above the benches (0.9 m), under the beams and inside the four walls
    const inside = ([x, y, z]) => y > 0.9 && y < room.height && x > room.x0 && x < room.x1 && z > room.z0 && z < room.z1;
    for (let i = 0; i < 40; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 500, cancelable: true }));
    for (const el of [-9, 0.5, 0.7, 0.7, 0.9, -9]) {
      stage.turn(0, el);
      for (let k = 0; k < 8; k++) { stage.turn(Math.PI / 4, 0); await new Promise((r) => setTimeout(r, 650)); if (!inside(stage.eye())) bad.push(stage.eye().map((n) => n.toFixed(1)).join()); }
      await new Promise((r) => setTimeout(r, 1200));
      if (!upright()) bad.push(`upside down at ${stage.eye().map((n) => n.toFixed(1)).join()}`);
    }
    return bad;
  });
  check('the camera never leaves the room or goes under the table', !outside.length, outside.slice(0, 5).join(' | '));
  await room.page.keyboard.press('r'); await room.page.waitForTimeout(2500);
  await shot(room.page, 'recentred');
  check('no console errors (cinema and orbit)', !room.errors.length, room.errors.join(' | '));
  await room.page.close();

  const english = await open('/?demo=1&lang=en');
  const words = await english.page.locator('body').innerText();
  check('?lang=en brings the English interface back', /CONSTELLATION/.test(words) && !/CONSTELACIÓN|PROYECTOS/.test(words));
  await english.page.close();

  const phone = await open('/?demo=1', { width: 390, height: 844 });
  await phone.page.getByText('PANELES').click();
  await phone.page.waitForTimeout(800);
  check('phone can reach the panels', await phone.page.locator('.stream').isVisible() && (await phone.page.locator('.rail.right').boundingBox()).x >= 0);
  check('phone: renders without page overflow', await phone.page.evaluate(() => window.__stats?.baked && !window.__stats.errors.length && document.documentElement.scrollWidth <= 390));
  check('no console errors (phone)', !phone.errors.length, phone.errors.join(' | '));
} finally {
  await browser.close();
  office.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);

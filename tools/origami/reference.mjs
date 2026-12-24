// Takes the frame the page is showing, saves it, and writes the same scene as plain numbers so that Cycles can render it
// from the same camera: the two pictures side by side say what the page still gets wrong.
//   node tools/origami/reference.mjs http://127.0.0.1:4798/?demo=1 <dir>
//   blender --background --python tools/origami/reference.py -- <dir>
import fs from 'node:fs';
import { chromium } from 'playwright';
import { launchArgs } from '../browser.mjs';
import * as LOOK from '../../front/origami/data/look.js';

const [url, out, w = 1344, h = 756] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch(launchArgs), page = await browser.newPage({ viewport: { width: +w, height: +h }, reducedMotion: 'reduce' });
page.on('pageerror', (e) => console.log('error:', e.message));
await page.goto(url);
await page.waitForSelector('body.ready', { timeout: 60000 });
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/page.png` });
const scene = await page.evaluate(() => {
  const { stage } = window.origami, parts = [];
  stage.scene.updateMatrixWorld(true);
  stage.scene.traverse((o) => {
    const m = o.material, g = o.geometry;
    if (!o.isMesh || !g || m.visible === false || m.name === 'shade' || g.type === 'PlaneGeometry' && g.parameters.width > 100) return;
    const flat = g.index ? g.toNonIndexed() : g.clone(), local = flat.clone().applyMatrix4(o.matrixWorld);
    const of = (name, size) => Array.from(local.getAttribute(name)?.array || new Float32Array(local.attributes.position.count * size));
    if (!local.attributes.normal) local.computeVertexNormals();
    parts.push({ material: m.name || 'paper', color: m.color ? `#${m.color.getHexString()}` : null, position: of('position', 3), normal: of('normal', 3), uv: of('uv', 2) });
  });
  const { camera, x, z } = stage.cam;
  return { parts, camera: { position: camera.position.toArray(), target: [x, 0, z], fov: camera.fov } };
});
fs.writeFileSync(`${out}/scene.json`, JSON.stringify({ ...scene, size: [+w, +h] }));
fs.writeFileSync(`${out}/look.json`, JSON.stringify(LOOK));
console.log(scene.parts.length, 'piezas');
await browser.close();

// Builds public/assets/atlas.webp + atlas.json from the concept image: island and capsule cut-outs,
// the water behind them and the luminous web between islands. Deterministic; runs inside headless Chromium.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPSULES, H, ISLANDS, STRAYS, TETHERS, W } from '../public/scene/concept.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const concept = fs.readFileSync(path.join(ROOT, 'concept', 'preview_01_abyssal_1797943120520.jpg')).toString('base64');

function build({ url, W, H, ISLANDS, CAPSULES, STRAYS, TETHERS }) {
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = (c) => c.getContext('2d', { willReadFrequently: true });
  return (async () => {
    const img = new Image(); img.src = url; await img.decode();
    const full = canvas(W, H); ctx(full).drawImage(img, 0, 0);
    const src = ctx(full).getImageData(0, 0, W, H).data;

    const capsulePath = (g, c, grow = 0) => {
      g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#fff';
      g.lineWidth = (c.r + grow) * 2;
      g.beginPath(); g.moveTo(...c.a); g.lineTo(...c.b); g.stroke();
      for (const [i, n] of c.nozzles.entries()) {
        g.lineWidth = Math.max(5, c.r * 0.34) + grow * 2; g.lineCap = 'round';
        g.beginPath(); g.moveTo(...(i ? c.b : c.a)); g.lineTo(...n); g.stroke();
      }
    };
    const mask = (paint, blur = 0.8) => {
      const m = canvas(W, H), g = ctx(m); g.filter = `blur(${blur}px)`; paint(g);
      return g.getImageData(0, 0, W, H).data;
    };
    const poly = (g, pts) => { g.fillStyle = '#fff'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill(); };
    const islandMasks = ISLANDS.map((i) => mask((g) => poly(g, i.poly), 0.9));
    const capMasks = Object.fromEntries(Object.entries(CAPSULES).map(([k, c]) => [k, mask((g) => capsulePath(g, c, 4), 4)]));

    const tethers = (g, width) => { g.strokeStyle = '#fff'; g.lineWidth = width; g.lineCap = 'round'; for (const { c } of TETHERS) { g.beginPath(); g.moveTo(...c[0]); g.bezierCurveTo(...c[1], ...c[2], ...c[3]); g.stroke(); } };

    /* ── water: block percentile of what no object covers, then push-pull the holes ── */
    const hidden = mask((g) => {
      ISLANDS.forEach((i) => poly(g, i.poly));
      Object.values(CAPSULES).forEach((c) => capsulePath(g, c, 14));
      tethers(g, 14); g.fillStyle = '#fff';
      // frame, rulers and callouts are redrawn as vectors
      for (const [x, y, w, h] of [[0, 0, W, 27], [0, 728, W, 28], [0, 0, 56, H], [1288, 0, 56, H], [30, 30, 130, 24], [555, 28, 235, 24], [590, 705, 165, 24], [136, 210, 150, 52], [338, 108, 128, 50], [890, 82, 145, 50], [1095, 615, 150, 56]]) g.fillRect(x, y, w, h);
    }, 0);
    const B = 16, bw = Math.ceil(W / B), bh = Math.ceil(H / B);
    let grid = Array.from({ length: bw * bh }, (_, k) => {
      const bx = k % bw, by = (k / bw) | 0, px = [];
      for (let y = by * B; y < Math.min(H, by * B + B); y++) for (let x = bx * B; x < Math.min(W, bx * B + B); x++) {
        const i = (y * W + x) * 4; if (hidden[i + 3] < 10) px.push([src[i], src[i + 1], src[i + 2]]);
      }
      if (px.length < 40) return null;
      px.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
      const at = px.slice((px.length * 0.25) | 0, (px.length * 0.6) | 0);
      return [0, 1, 2].map((c) => at.reduce((s, p) => s + p[c], 0) / at.length);
    });
    while (grid.some((v) => !v)) {
      grid = grid.map((v, k) => {
        if (v) return v;
        const x = k % bw, y = (k / bw) | 0, near = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => (x + dx >= 0 && x + dx < bw && y + dy >= 0 && y + dy < bh ? grid[(y + dy) * bw + x + dx] : null)).filter(Boolean);
        return near.length ? [0, 1, 2].map((c) => near.reduce((s, p) => s + p[c], 0) / near.length) : null;
      });
    }
    const small = canvas(bw, bh), sd = ctx(small).createImageData(bw, bh);
    grid.forEach((v, k) => sd.data.set([v[0], v[1], v[2], 255], k * 4));
    ctx(small).putImageData(sd, 0, 0);
    const water = canvas(W, H), wg = ctx(water); wg.imageSmoothingQuality = 'high'; wg.filter = 'blur(12px)';
    wg.drawImage(small, -B * 4, -B * 4, bw * B + B * 8, bh * B + B * 8); wg.drawImage(small, -B, -B, bw * B + B * 2, bh * B + B * 2); wg.filter = 'none';
    const waterPx = wg.getImageData(0, 0, W, H).data;

    /* ── cut-outs ── */
    const bbox = (alpha) => {
      let x0 = W, y0 = H, x1 = 0, y1 = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (alpha[(y * W + x) * 4 + 3] > 3) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
    };
    const sprites = {};
    const cut = (name, alpha, pixel) => {
      const [x0, y0, w, h] = bbox(alpha), c = canvas(w, h), d = ctx(c).createImageData(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const gi = ((y + y0) * W + x + x0) * 4, li = (y * w + x) * 4;
        pixel(gi, x + x0, y + y0, d.data, li);
        d.data[li + 3] = alpha[gi + 3];
      }
      ctx(c).putImageData(d, 0, 0);
      sprites[name] = { c, x: x0, y: y0, w, h };
    };
    const copy = (from) => (gi, x, y, out, li) => out.set(from.subarray(gi, gi + 3), li);

    // where a capsule sits in front of an island, clone rock from beside it so an empty slot shows no capsule
    const covers = Object.values(capMasks);
    const covered = (x, y) => x >= 0 && y >= 0 && x < W && y < H && covers.some((m) => m[(y * W + x) * 4 + 3] > 0);
    // one offset per capsule (not per pixel) keeps the rock coherent: the one that finds most clean stone wins
    ISLANDS.forEach((isl, n) => {
      const alpha = islandMasks[n], filled = new Uint8ClampedArray(src), inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && alpha[(y * W + x) * 4 + 3] > 240 && !covered(x, y);
      for (const m of covers) {
        const hole = [];
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (alpha[i + 3] && m[i + 3]) hole.push([x, y]); }
        if (!hole.length) continue;
        let best = [0, 0], score = -1;
        for (let dx = -150; dx <= 150; dx += 6) for (let dy = -110; dy <= 60; dy += 6) {
          if (Math.hypot(dx, dy) < 40) continue;
          let ok = 0; for (let k = 0; k < hole.length; k += 7) if (inside(hole[k][0] + dx, hole[k][1] + dy)) ok++;
          const value = ok - Math.hypot(dx, dy) * 0.04 - Math.abs(dy) * 0.12;
          if (value > score) { score = value; best = [dx, dy]; }
        }
        for (const [x, y] of hole) {
          const i = (y * W + x) * 4, sx = x + best[0], sy = y + best[1], from = inside(sx, sy) ? src : waterPx, j = from === src ? (sy * W + sx) * 4 : i, k = m[i + 3] / 255;
          for (let c = 0; c < 3; c++) filled[i + c] = src[i + c] * (1 - Math.min(1, k * 1.6)) + from[j + c] * Math.min(1, k * 1.6);
        }
      }
      cut(`island${n}`, alpha, copy(filled));
    });
    for (const k of Object.keys(CAPSULES)) cut(k, capMasks[k], copy(src));

    /* ── luminous web: what is brighter than the water and belongs to no object ── */
    const solid = mask((g) => { ISLANDS.forEach((i) => poly(g, i.poly)); Object.values(CAPSULES).forEach((c) => capsulePath(g, c, 11)); tethers(g, 11); }, 4);
    const web = new Uint8ClampedArray(W * H * 4);
    const zones = [[250, 170, 760, 500]];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!zones.some(([zx, zy, zw, zh]) => x >= zx && x < zx + zw && y >= zy && y < zy + zh)) continue;
      const i = (y * W + x) * 4, keep = 1 - solid[i + 3] / 255;
      let lum = 0;
      for (let c = 0; c < 3; c++) lum = Math.max(lum, src[i + c] - waterPx[i + c]);
      const gate = Math.min(1, Math.max(0, (lum - 5) / 18)) * keep;
      for (let c = 0; c < 3; c++) web[i + c] = Math.max(0, src[i + c] - waterPx[i + c]) * gate;
      web[i + 3] = gate > 0 ? 255 : 0;
    }
    // callout text must not end up in the web
    for (const [x0, y0, w, h] of [[136, 210, 150, 52], [338, 108, 128, 50], [890, 82, 145, 50], [1095, 615, 150, 56]]) for (let y = y0; y < y0 + h; y++) web.fill(0, (y * W + x0) * 4, (y * W + x0 + w) * 4);
    cut('web', web, copy(web));
    // each tether is its own light layer, taken from the concept along its traced curve: it comes and goes with its capsule
    const bodies = mask((g) => { ISLANDS.forEach((i) => poly(g, i.poly)); Object.values(CAPSULES).forEach((c) => capsulePath(g, c, 1)); }, 1);
    TETHERS.forEach(({ c }, n) => {
      const along = mask((g) => { g.strokeStyle = '#fff'; g.lineWidth = 13; g.lineCap = 'round'; g.beginPath(); g.moveTo(...c[0]); g.bezierCurveTo(...c[1], ...c[2], ...c[3]); g.stroke(); }, 2);
      const a = new Uint8ClampedArray(W * H * 4), rgb = new Uint8ClampedArray(W * H * 4);
      for (let i = 0; i < W * H * 4; i += 4) {
        const keep = (along[i + 3] / 255) * (1 - bodies[i + 3] / 255);
        if (keep < 0.02) continue;
        for (let k = 0; k < 3; k++) rgb[i + k] = Math.max(0, src[i + k] - waterPx[i + k] - 3) * keep;
        a[i + 3] = 255;
      }
      cut(`tether${n}`, a, copy(rgb));
    });
    STRAYS.forEach(([x, y, w, h], n) => {
      const a = new Uint8ClampedArray(W * H * 4), rgb = new Uint8ClampedArray(W * H * 4);
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
        const k = (j * W + i) * 4;
        for (let c = 0; c < 3; c++) rgb[k + c] = Math.max(0, src[k + c] - waterPx[k + c] - 2);
        a[k + 3] = 255;
      }
      cut(`stray${n}`, a, copy(rgb));
    });

    /* ── pack: tallest first on shelves ── */
    const soft = canvas(168, 96); ctx(soft).drawImage(water, 0, 0, 168, 96);
    sprites.water = { c: soft, x: 0, y: 0, w: W, h: H };
    const PAD = 3, AW = 1536;
    let sx = PAD, sy = PAD, row = 0;
    const rects = {};
    for (const [name, s] of Object.entries(sprites).sort((a, b) => b[1].c.height - a[1].c.height || a[0].localeCompare(b[0]))) {
      if (sx + s.c.width + PAD > AW) { sx = PAD; sy += row + PAD; row = 0; }
      rects[name] = [sx, sy, s.c.width, s.c.height, s.x, s.y, s.w, s.h];
      sx += s.c.width + PAD; row = Math.max(row, s.c.height);
    }
    const atlas = canvas(AW, sy + row + PAD);
    for (const [name, [x, y]] of Object.entries(rects)) ctx(atlas).drawImage(sprites[name].c, x, y);
    return { size: [atlas.width, atlas.height], rects, atlas: atlas.toDataURL('image/webp', 0.9).split(',')[1] };
  })();
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const { size, rects, atlas } = await page.evaluate(build, { url: `data:image/jpeg;base64,${concept}`, W, H, ISLANDS, CAPSULES, STRAYS, TETHERS });
  const out = path.join(ROOT, 'public', 'assets');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'atlas.webp'), Buffer.from(atlas, 'base64'));
  fs.writeFileSync(path.join(out, 'atlas.json'), JSON.stringify({ size, rects }));
  console.log(`atlas ${size.join('×')}  ${(fs.statSync(path.join(out, 'atlas.webp')).size / 1024).toFixed(0)} KB`);
} finally { await browser.close(); }

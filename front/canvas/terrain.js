// El fondo del lienzo: un mapa topográfico. Cada proyecto es un alto, el terreno baja a su alrededor en curvas de nivel
// y en lo más hondo hay agua. Se calcula una vez, repartido entre fotogramas, y solo cambia si cambian los proyectos.
import { SIL_ALPHA_THR, SIL_SIZE } from './item-layout.js';
import { clamp, hexv, lerp, mkCanvas, rngf, smoothstep } from './math-art.js';

const CELLS = 380_000;       // puntos del terreno, sea cual sea su tamaño
const MARGIN = 0.32;         // cuánto sigue más allá de lo que se ve al alejar del todo: un agente de una esquina también se centra
const SLOPE = 520, SPAN = 70_000; // unidades por escalón de altura junto a un proyecto, en un lienzo de ese tamaño
const GAP = 0.62, MAIN = 5;  // escalones entre curvas, y cada cuántas va una maestra
const SEA = 7.6;             // a partir de aquí hay agua
const DEEP = 13;             // la hondura mayor
const CHUNK = 48;            // puntos por tramo de curva: solo se dibujan los que caen en pantalla
const FADE = 0.9, CALM = 0.35; // lo que tarda en aparecer, y lo que espera a que nada se mueva para volver a calcularse

const LAND = [[0, '#f5f0e4'], [1.4, '#efe8d8'], [3.2, '#e8e3d0'], [5.2, '#e2e2d2'], [SEA, '#dae0d3']].map(([d, c]) => [d, hexv(c)]);
const WATER = [[SEA, '#d2dedd'], [9.4, '#c6d5d9'], [DEEP, '#b9cbd3']].map(([d, c]) => [d, hexv(c)]);
const LINE = 'rgb(122,98,66)', SHORE = 'rgb(74,98,108)';

function tint(stops, d, out) {
  let i = 1;
  while (i < stops.length - 1 && d > stops[i][0]) i++;
  const [d0, a] = stops[i - 1], [d1, b] = stops[i], t = clamp((d - d0) / (d1 - d0), 0, 1);
  for (let k = 0; k < 3; k++) out[k] = lerp(a[k], b[k], t);
}

const lattice = (() => { const r = rngf(77); return Float32Array.from({ length: 65536 }, () => r.R()); })();
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const a = i & 255, b = (i + 1) & 255, c = (j & 255) << 8, d = ((j + 1) & 255) << 8;
  return lerp(lerp(lattice[a + c], lattice[b + c], u), lerp(lattice[a + d], lattice[b + d], u), v);
}
const cloud = (x, y) => (noise(x, y) * 9 + noise(x * 2.03 + 17, y * 2.03 + 9) * 3 + noise(x * 4.1 + 5, y * 4.1 + 31)) / 13 - 0.5;

// Distancia exacta de una fila o columna al punto lleno más cercano (Felzenszwalb y Huttenlocher), al cuadrado
function nearest(f, at, step, n, buf) {
  const { v, z, row } = buf;
  let k = 0;
  for (let i = 0; i < n; i++) row[i] = f[at + i * step];
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let i = 1; i < n; i++) {
    let s;
    do { const p = v[k]; s = (row[i] + i * i - row[p] - p * p) / (2 * (i - p)); } while (s <= z[k] && --k >= 0);
    v[++k] = i; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let i = 0; i < n; i++) { while (z[k + 1] < i) k++; f[at + i * step] = (i - v[k]) ** 2 + row[v[k]]; }
}

/** La hondura de cada punto de ese rectángulo y su entorno: 0 dentro de los proyectos. Cede el paso cada pocas filas. */
export const relief = function* (spots, [bx0, by0, bx1, by1]) {
  const scale = 2 ** Math.round(Math.log2(Math.sqrt((bx1 - bx0) * (by1 - by0)) / SPAN)), slope = SLOPE * scale; // a saltos: el terreno no cambia porque el lienzo crezca un poco
  const x0 = bx0 - (bx1 - bx0) * MARGIN, y0 = by0 - (by1 - by0) * MARGIN, W = (bx1 - bx0) * (1 + 2 * MARGIN), H = (by1 - by0) * (1 + 2 * MARGIN);
  const cell = Math.sqrt(W * H / CELLS), w = Math.ceil(W / cell) + 1, h = Math.ceil(H / cell) + 1, D = new Float32Array(w * h).fill(1e12);
  for (const { x, y, R, alpha } of spots) { // la silueta de cada proyecto, en la rejilla
    const size = SIL_SIZE * R, N = Math.sqrt(alpha.length), i0 = Math.max(0, Math.ceil((x - size / 2 - x0) / cell)), i1 = Math.min(w - 1, (x + size / 2 - x0) / cell);
    for (let j = Math.max(0, Math.ceil((y - size / 2 - y0) / cell)); j <= Math.min(h - 1, (y + size / 2 - y0) / cell); j++) {
      const v = Math.min(N - 1, Math.floor(((y0 + j * cell - y) / size + 0.5) * N)) * N;
      for (let i = i0; i <= i1; i++) if (alpha[v + Math.min(N - 1, Math.floor(((x0 + i * cell - x) / size + 0.5) * N))] > SIL_ALPHA_THR) D[j * w + i] = 0;
    }
    yield;
  }
  const n = Math.max(w, h), buf = { v: new Int32Array(n), z: new Float64Array(n + 1), row: new Float64Array(n) };
  for (let i = 0; i < w; i++) { nearest(D, i, w, h, buf); if (i % 16 === 0) yield; }
  for (let j = 0; j < h; j++) { nearest(D, j * w, 1, w, buf); if (j % 16 === 0) yield; }
  // de distancia a hondura: cae deprisa junto a los proyectos y lejos manda el relieve propio del terreno
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i, d = Math.sqrt(D[k]) * cell / slope, x = (x0 + i * cell) / 1000 / scale, y = (y0 + j * cell) / 1000 / scale, far = smoothstep(0.2, 7, d);
      D[k] = d <= 0 ? 0 : Math.max(0.02, 9 * (1 - Math.exp(-d / 4.4)) + cloud(x * 0.105, y * 0.105) * 16 * far + cloud(x * 0.42 + 40, y * 0.42) * 1.9 * smoothstep(0, 2, d));
    }
    if (j % 4 === 0) yield;
  }
  for (let pass = 0; pass < 2; pass++) for (let j = 1; j < h - 1; j++) {
    for (let k = j * w + 1; k < j * w + w - 1; k++) D[k] = (D[k] * 2 + D[k - 1] + D[k + 1] + D[k - w] + D[k + w]) / 6;
    if (j % 16 === 0) yield;
  }
  return { D, w, h, x0, y0, cell, slope, scale };
}

// El terreno pintado y sus curvas
function* survey(spots, bounds) {
  const { D, w, h, x0, y0, cell, slope, scale } = yield* relief(spots, bounds);
  const land = mkCanvas(w, h), g = land.getContext('2d'), im = g.createImageData(w, h), px = im.data, c = [0, 0, 0], c2 = [0, 0, 0];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i, d = D[k], l = i ? k - 1 : k, u = j ? k - w : k, wet = smoothstep(SEA - 0.1, SEA + 0.1, d);
      const step = GAP * MAIN / 2, flat = lerp(d, (Math.floor(d / step) + 0.5) * step, 0.55); // tintas planas, a medio fundir
      tint(LAND, flat, c); tint(WATER, flat, c2);
      const lit = clamp(((d - D[l]) + (d - D[u])) * (slope / cell) * 0.5, -1.6, 1.6) * lerp(-6.5, -1.2, wet); // luz desde arriba a la izquierda
      const wash = cloud((x0 + i * cell) / 7000 / scale + 90, (y0 + j * cell) / 7000 / scale) * 13;
      for (let q = 0; q < 3; q++) px[k * 4 + q] = lerp(c[q], c2[q], wet) + lit + wash * (q === 2 ? 0.6 : 1);
      px[k * 4 + 3] = 255;
    }
    if (j % 4 === 0) yield;
  }
  g.putImageData(im, 0, 0);
  yield;
  const lines = yield* contours(D, w, h, (i) => x0 + i * cell, (j) => y0 + j * cell);
  return { land, lines, gap: slope * GAP, x: x0 - cell / 2, y: y0 - cell / 2, w: w * cell, h: h * cell };
}

// Curvas de nivel, en trazo: nítidas a cualquier distancia. Cada una se sigue de celda en celda y se parte en tramos
function* contours(D, w, h, X, Y) {
  const links = new Map(); // nivel -> { lado de celda: [vecino, vecino] }
  const point = (n, id) => { // dónde corta el nivel a ese lado
    const k = id >> 1, down = id & 1, a = D[k], b = D[down ? k + w : k + 1], t = clamp((n * GAP - a) / (b - a || 1), 0, 1), i = k % w, j = (k - i) / w;
    return down ? [X(i), Y(j + t)] : [X(i + t), Y(j)];
  };
  const join = (n, a, b) => {
    let m = links.get(n); if (!m) links.set(n, m = new Map());
    for (const [p, q] of [[a, b], [b, a]]) { const s = m.get(p); if (s) s.push(q); else m.set(p, [q]); }
  };
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const k = j * w + i, a = D[k], b = D[k + 1], c = D[k + w + 1], d = D[k + w], lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      for (let n = Math.max(1, Math.ceil(lo / GAP)); n * GAP < hi; n++) {
        const v = n * GAP, A = a < v, B = b < v, C = c < v, E = d < v, cut = [];
        if (A !== B) cut.push(k * 2);
        if (B !== C) cut.push((k + 1) * 2 + 1);
        if (C !== E) cut.push((k + w) * 2);
        if (E !== A) cut.push(k * 2 + 1);
        for (let q = 0; q + 1 < cut.length; q += 2) join(n, cut[q], cut[q + 1]);
      }
    }
    if (j % 4 === 0) yield;
  }
  const out = [];
  for (const [n, m] of links) {
    const left = new Set(m.keys()), walk = (from) => {
      const pts = [];
      for (let id = from; id !== undefined; id = m.get(id).find((q) => left.has(q))) { left.delete(id); pts.push(point(n, id)); }
      return pts;
    };
    for (const ends of [true, false]) for (const id of m.keys()) { // primero las que empiezan en un borde; luego, las cerradas
      if (!left.has(id) || (ends && m.get(id).length > 1)) continue;
      const pts = walk(id);
      if (!ends && pts.length > 2) pts.push(pts[0], pts[1]);
      if (pts.length < 14) continue; // motas sin sentido
      for (let s = 0; s < pts.length - 2; s += CHUNK) out.push(stretch(n, pts.slice(s, s + CHUNK + 2)));
    }
    yield;
  }
  return out;
}
function stretch(n, pts) {
  const path = new Path2D(), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  path.moveTo(...mid(pts[0], pts[1]));
  for (let i = 1; i < pts.length - 1; i++) path.quadraticCurveTo(...pts[i], ...mid(pts[i], pts[i + 1]));
  const deep = n * GAP;
  return { path, main: n % MAIN === 0, wet: deep > SEA, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}

export function createTerrain() {
  let shown = null, old = null, job = null, sig = '', seen = 0, want = '', since = 0, born = 0, spent = 0;
  /** Pide el terreno de estos proyectos: { x, y, R, alpha }. Mientras se calcula sigue el que hubiera. */
  function ask(spots, bounds, t) {
    const now = [...spots.flatMap((s) => [s.x, s.y, s.R]), ...bounds].map(Math.round).join();
    if (now !== want) { want = now; since = t; }
    if (want === sig || (shown && t - since < CALM)) return;
    sig = want; job = survey(spots, bounds); spent = 0;
  }
  /** Calcula durante `ms`. Dice si queda algo. */
  function run(ms, t) {
    if (!job) return false;
    const start = performance.now(), end = start + ms;
    for (;;) {
      const { done, value } = job.next();
      if (done || performance.now() >= end) spent += performance.now() - start;
      if (done) { old = shown; shown = value; born = t; seen++; job = null; return false; }
      if (performance.now() >= end) return true;
    }
  }
  function paint(x, land, alpha, cam, box) {
    x.globalAlpha = alpha;
    x.drawImage(land.land, land.x, land.y, land.w, land.h);
    stroke(x, land, alpha, cam, box);
  }
  function stroke(x, land, alpha, cam, box) {
    const minor = smoothstep(2.6, 7, land.gap * cam.z); // de lejos solo quedan las maestras
    x.lineCap = 'round';
    for (const [main, wet, a, lw] of [[false, false, 0.26 * minor, 0.8], [false, true, 0.24 * minor, 0.8], [true, false, 0.46, 1.1], [true, true, 0.38, 1.05]]) {
      if (a < 0.02) continue;
      x.globalAlpha = alpha * a; x.strokeStyle = wet ? SHORE : LINE; x.lineWidth = lw / cam.z;
      for (const l of land.lines) if (l.main === main && l.wet === wet && l.box[2] > box[0] && l.box[0] < box[2] && l.box[3] > box[1] && l.box[1] < box[3]) x.stroke(l.path);
    }
    x.globalAlpha = 1;
  }
  return {
    ask, run,
    /** Solo las curvas, para repetirlas tal cual encima de un panel. */
    lines(x, cam, box, alpha = 1) { if (shown) stroke(x, shown, alpha, cam, box); },
    get version() { return seen; },
    /** `box`: lo que se ve, en unidades del lienzo */
    draw(x, cam, t, box) {
      if (!shown) return;
      const k = clamp((t - born) / FADE, 0, 1);
      if (k < 1 && old) paint(x, old, 1, cam, box); else old = null;
      paint(x, shown, k, cam, box);
    },
    /** Distinto cada vez que lo dibujado cambia; vacío mientras aparece. */
    still: (t) => (shown && t - born >= FADE ? sig : ''),
    get stats() { return { ms: spent, ready: Boolean(shown), lines: shown?.lines.length || 0, busy: Boolean(job) }; },
  };
}

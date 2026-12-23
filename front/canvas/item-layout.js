// Colocación determinista de los agentes dentro de la mancha de su proyecto. Sin DOM: lo usan canvas.js y los tests.
// Todo se calcula en radios de la mancha (la silueta mide SIL_SIZE de lado); `Rt` es el radio que hace falta para que quepan.
import { GOLDEN_ANGLE, TAU, clamp, hashStr, rngf } from './math-art.js';

const INF = 1e12;
export const SIL_SIZE = 3.0;
export const SIL_ALPHA_THR = 220;
export const EDGE_MARGIN = 0.035;

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const bySize = (a, b) => b.u - a.u || byId(a, b);

/* ───── distancia al borde de la silueta ───── */

// Transformada exacta de distancia euclídea al cuadrado en una dimensión (Felzenszwalb y Huttenlocher)
function edt1d(f, n, d, v, z) {
  let k = -1;
  for (let q = 0; q < n; q++) {
    if (f[q] >= INF) continue;
    let s = -INF;
    while (k >= 0) {
      const r = v[k];
      s = ((f[q] + q * q) - (f[r] + r * r)) / (2 * q - 2 * r);
      if (s > z[k]) break;
      k--;
    }
    k++;
    v[k] = q;
    z[k] = k === 0 ? -INF : s;
    z[k + 1] = INF;
  }
  if (k < 0) { d.fill(INF); return; }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

// Mapa de distancias al borde, con el punto más interior (`pole`) y una muestra de puntos de dentro (`samples`)
export function buildEDT(alpha, N, size = SIL_SIZE, alphaThr = SIL_ALPHA_THR) {
  const cell = size / N, dist2 = new Float64Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const border = x === 0 || x === N - 1 || y === 0 || y === N - 1;
    dist2[y * N + x] = !border && alpha[y * N + x] >= alphaThr ? INF : 0;
  }
  const f = new Float64Array(N), d = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1);
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) f[y] = dist2[y * N + x];
    edt1d(f, N, d, v, z);
    for (let y = 0; y < N; y++) dist2[y * N + x] = d[y];
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) f[x] = dist2[y * N + x];
    edt1d(f, N, d, v, z);
    for (let x = 0; x < N; x++) dist2[y * N + x] = d[x];
  }
  const edt = { N, size, cell, dist: new Float32Array(N * N), maxD: 0, pole: [0, 0], samples: [] };
  const interior = [];
  for (let i = 0; i < N * N; i++) {
    const val = edt.dist[i] = Math.sqrt(Math.min(INF, dist2[i])) * cell;
    if (!(val > 0)) continue;
    const p = [(i % N + 0.5) * cell - size / 2, (Math.floor(i / N) + 0.5) * cell - size / 2];
    interior.push(p);
    if (val > edt.maxD) { edt.maxD = val; edt.pole = p; }
  }
  edt.samples = thin(interior, 420);
  return edt;
}

function thin(list, max) {
  const stride = Math.max(1, Math.floor(list.length / max));
  return list.filter((_, i) => i % stride === 0);
}

export function sampleDist(edt, x, y) {
  const { N, dist: d } = edt;
  const gx = (x + edt.size / 2) / edt.cell - 0.5, gy = (y + edt.size / 2) / edt.cell - 0.5;
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  if (!(x0 >= 0 && y0 >= 0 && x0 < N - 1 && y0 < N - 1)) return 0;
  const fx = gx - x0, fy = gy - y0, i = y0 * N + x0;
  return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + N] * (1 - fx) + d[i + N + 1] * fx) * fy;
}

// Hacia dónde queda el interior desde un punto
function inward(edt, x, y) {
  const h = edt.cell * 0.6;
  const gx = sampleDist(edt, x + h, y) - sampleDist(edt, x - h, y);
  const gy = sampleDist(edt, x, y + h) - sampleDist(edt, x, y - h);
  const l = Math.hypot(gx, gy) || 1;
  return [gx / l, gy / l];
}

/* ───── piezas comunes: cada estilo aporta su huella ─────
   Una huella dice cuánto le sobra a un agente hasta el borde (`margin`), lo que ocupa a lo ancho y a lo alto (`w`, `h`, y `foot`
   como mínimo de alto) y cómo devolver adentro al que se ha salido (`project`). Con eso, probar, relajar y validar es igual para todos. */

const sepX = (s, i, j) => s.w[i] + s.w[j];
const sepY = (s, i, j) => Math.max(s.h[i] + s.h[j], s.foot[i] + s.foot[j]);
// Distancia entre dos agentes medida en la mínima permitida: por debajo de 1 se pisan
function apart(shape, i, j, p, q) {
  const dx = (q[0] - p[0]) / sepX(shape, i, j), dy = (q[1] - p[1]) / sepY(shape, i, j);
  return Math.sqrt(dx * dx + dy * dy);
}
function freeFrom(shape, P, i, p, min) {
  for (let j = 0; j < P.length; j++) if (j !== i && P[j] && apart(shape, i, j, p, P[j]) < min) return false;
  return true;
}

function cellsWhere(edt, ok) {
  const out = [], { N, cell, size } = edt;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = (x + 0.5) * cell - size / 2, py = (y + 0.5) * cell - size / 2;
    if (ok(px, py)) out.push([px, py]);
  }
  return out;
}

// Un lugar al azar, sin quedarse en la rejilla
const dart = (edt, pool, rnd) => {
  const q = pool[Math.floor(rnd() * pool.length)];
  return [q[0] + (rnd() - 0.5) * edt.cell, q[1] + (rnd() - 0.5) * edt.cell];
};

// Los puntos se empujan entre sí y vuelven dentro de la mancha hasta que nadie molesta a nadie
function relax(shape, P, strength, iters) {
  const n = P.length;
  for (let it = 0; it < iters; it++) {
    let any = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const nd = apart(shape, i, j, P[i], P[j]);
      if (nd >= 1) continue;
      let dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1];
      if (nd < 1e-4) {
        const a = ((i * 73 + j * 31 + it) % 628) / 100;
        dx = Math.cos(a) * 0.01 * sepX(shape, i, j); dy = Math.sin(a) * 0.01 * sepY(shape, i, j);
      }
      const f = (1 - Math.max(1e-4, nd)) * strength;
      P[i][0] -= dx * f; P[i][1] -= dy * f;
      P[j][0] += dx * f; P[j][1] += dy * f;
      any = true;
    }
    for (let i = 0; i < n; i++) if (shape.margin(i, P[i][0], P[i][1]) < 0) { shape.project(i, P[i]); any = true; }
    if (!any) break;
  }
}

function fits(shape, P, tol = 1e-4) {
  for (let i = 0; i < P.length; i++) {
    if (!Number.isFinite(P[i][0]) || !Number.isFinite(P[i][1])) return false;
    if (shape.margin(i, P[i][0], P[i][1]) < -tol || !freeFrom(shape, P, i, P[i], 1 - tol)) return false;
  }
  return true;
}

// Celdas válidas por agente; los del mismo tamaño comparten lista. Null si alguno no cabe en ningún sitio.
function poolsFor(edt, shape, n) {
  const cache = new Map(), pools = [];
  for (let i = 0; i < n; i++) {
    const k = shape.sizeKey(i);
    if (!cache.has(k)) cache.set(k, cellsWhere(edt, (x, y) => shape.margin(i, x, y) >= 0));
    if (!cache.get(k).length) return null;
    pools.push(cache.get(k));
  }
  return pools;
}

const toMap = (items, P) => new Map(items.map((it, i) => [it.id, [P[i][0], P[i][1]]]));

/* ───── Tinta y Arrecife ─────
   En tamaños del agente: el cuerpo abarca la aguada, la campana y los peces; los tentáculos cuelgan por debajo. */
const BODY_R = 4.35, TENT_DY = 3.05, TENT_R = 1.6, SEP_X = 5.8, SEP_Y = 6.3;

export const itemMargin = (edt, x, y, u) => Math.min(
  sampleDist(edt, x, y) - BODY_R * u - EDGE_MARGIN,
  sampleDist(edt, x, y + TENT_DY * u) - TENT_R * u - EDGE_MARGIN,
);
const inkShape = (edt, U) => ({
  sizeKey: (i) => U[i].toFixed(6),
  margin: (i, x, y) => itemMargin(edt, x, y, U[i]),
  w: U.map((u) => u * SEP_X),
  h: U.map((u) => u * SEP_Y),
  foot: U.map(() => 0),
  project(i, p) {
    const u = U[i];
    for (let s = 0; s < 20; s++) {
      const body = sampleDist(edt, p[0], p[1]) - BODY_R * u - EDGE_MARGIN;
      const tail = sampleDist(edt, p[0], p[1] + TENT_DY * u) - TENT_R * u - EDGE_MARGIN;
      if (body >= 0 && tail >= 0) return;
      const [gx, gy] = inward(edt, p[0], body < tail ? p[1] : p[1] + TENT_DY * u);
      const step = Math.max(edt.cell * 0.35, -Math.min(body, tail) + 0.004);
      p[0] += gx * step; p[1] += gy * step;
    }
  },
});
export const isLayoutValid = (edt, P, U) => fits(inkShape(edt, U), P);

// Colocar uno a uno, probando sitios libres. `sep` por encima de 1 pide aire de más.
function placeByDarts(edt, shape, pools, seed, sep) {
  const rnd = rngf(seed).R, P = [];
  for (let i = 0; i < pools.length; i++) {
    for (let t = 0; t < 450 && !P[i]; t++) {
      const p = dart(edt, pools[i], rnd);
      if (shape.margin(i, p[0], p[1]) >= 0 && freeFrom(shape, P, i, p, sep)) P[i] = p;
    }
    if (!P[i]) return null;
  }
  return P;
}

function placeAlone(edt, shape, seed) {
  const { N, cell, size } = edt;
  let best = null, room = -Infinity;
  for (let y = 0; y < N; y += 2) for (let x = 0; x < N; x += 2) {
    const px = (x + 0.5) * cell - size / 2, py = (y + 0.5) * cell - size / 2, m = shape.margin(0, px, py);
    if (m > room) { room = m; best = [px, py]; }
  }
  if (room < 0) return null;
  const rnd = rngf(seed).R, jit = Math.min(room * 0.35, 0.04);
  const p = [best[0] + (rnd() - 0.5) * jit, best[1] + (rnd() - 0.5) * jit];
  return [shape.margin(0, p[0], p[1]) >= 0 ? p : best];
}

// Distancia de un punto al agente más cercano; `ky` pesa la vertical
function nearest(P, x, y, ky) {
  let best = Infinity;
  for (const p of P) best = Math.min(best, (x - p[0]) ** 2 + ((y - p[1]) * ky) ** 2);
  return Math.sqrt(best);
}

// Mejor cuanto más repartidos: que llenen la mancha con distancias parecidas pero no iguales, sin corros ni filas
function spreadScore(edt, shape, P) {
  const n = P.length, dist = (a, b) => Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
  const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
  const deviation = (a, m) => Math.sqrt(mean(a.map((v) => (v - m) ** 2))) / (m || 1);
  const coverage = mean(edt.samples.map((q) => nearest(P, q[0], q[1], 1)));
  let closest = Infinity;
  const near = P.map((p, i) => {
    let nn = Infinity;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      nn = Math.min(nn, dist(p, P[j]));
      if (j > i) closest = Math.min(closest, apart(shape, i, j, p, P[j]));
    }
    return nn;
  });
  const cv = n > 2 ? deviation(near, mean(near)) : 0.22;
  let score = -coverage * 1.55 + Math.min(closest, 1.24) * 0.35;
  score += cv >= 0.14 && cv <= 0.38 ? 0.18 : -Math.min(Math.abs(cv - 0.14), Math.abs(cv - 0.38)) * 1.4;
  if (n >= 5) { // uno en medio y los demás en corro
    const c = [mean(P.map((p) => p[0])), mean(P.map((p) => p[1]))];
    const rs = P.map((p) => dist(p, c)).sort((a, b) => a - b), outer = rs.slice(1), om = mean(outer);
    if (rs[0] < om * 0.35 && deviation(outer, om) < 0.22) score -= 0.35;
  }
  if (n === 3) { // tres en fila
    const edge = Math.max(dist(P[0], P[1]), dist(P[1], P[2]), dist(P[2], P[0]), 1e-4);
    const area2 = Math.abs((P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]));
    if (area2 / edge < edge * 0.28) score -= 0.45;
  }
  if (n <= 3) P.forEach((p, i) => { score -= Math.max(0, 0.07 - shape.margin(i, p[0], p[1])) * 1.4; });
  return score;
}

function solveAtRadius(edt, items, Rt, seed, trials) {
  const shape = inkShape(edt, items.map((it) => it.u / Rt)), n = items.length;
  if (n === 1) return placeAlone(edt, shape, seed);
  const pools = poolsFor(edt, shape, n);
  if (!pools) return null;
  const darts = Math.ceil(trials / 2);
  let best = null, bestScore = -Infinity;
  for (let s = 0; s < trials; s++) {
    let P;
    if (s < darts) P = placeByDarts(edt, shape, pools, seed + s * 131, s < Math.ceil(darts / 2) ? 1.07 : 1);
    else {
      const rnd = rngf(seed + s * 131).R;
      P = pools.map((pool) => dart(edt, pool, rnd));
      relax(shape, P, 0.52, 140);
    }
    if (!P || !fits(shape, P)) continue;
    const score = spreadScore(edt, shape, P);
    if (score > bestScore) { bestScore = score; best = P; }
  }
  return best;
}

// Respeta los sitios guardados que sigan valiendo y busca el hueco más despejado a los demás. Null si alguno no cabe
function keepSaved(edt, shape, items, saved) {
  const P = [], missing = [];
  items.forEach((it, i) => {
    const q = saved.get(it.id); // al guardarse se redondea, y eso puede dejarlos una pizca más juntos
    if (q?.every(Number.isFinite) && shape.margin(i, q[0], q[1]) >= -1e-3 && freeFrom(shape, P, i, q, 0.99)) P[i] = [q[0], q[1]]; else missing.push(i);
  });
  if (missing.length === items.length) return null;
  for (const i of missing) {
    const pool = cellsWhere(edt, (x, y) => shape.margin(i, x, y) >= 0), rnd = rngf(hashStr(items[i].id)).R;
    let room = 1, found = 0, spot = null;
    for (let t = 0; t < 600 && found < 12 && pool.length; t++) {
      const p = dart(edt, pool, rnd);
      if (shape.margin(i, p[0], p[1]) < 0) continue;
      const free = P.reduce((m, q, j) => Math.min(m, apart(shape, i, j, p, q)), Infinity); // reduce salta los que faltan
      if (free < 1) continue;
      found++;
      if (free > room || !spot) { room = free; spot = p; }
    }
    if (!spot) return null;
    P[i] = spot;
  }
  return P;
}

// Nadie se mueve de donde estaba: si a uno nuevo no se le encuentra hueco, crece la mancha
function growAround(edt, shapeAt, items, Rt, saved) {
  if (saved?.size) for (let k = 0; k < 10; k++, Rt = Math.ceil(Rt * 1.07)) {
    const P = keepSaved(edt, shapeAt(Rt), items, saved);
    if (P) return { Rt, positions: toMap(items, P), ok: true };
  }
  return null;
}

export function solveClusterItems({ edt, items, key = '', minRt = 480, prevRt = 0, saved = null }) {
  if (!items.length) return { Rt: minRt, positions: new Map() };
  const sorted = items.slice().sort(bySize), n = sorted.length;
  const roomFor = 9.5 * Math.hypot(...sorted.map((it) => it.u)); // si se fueron casi todos y la mancha quedó enorme, se vuelve a ajustar
  const kept = prevRt < roomFor * 1.9 && growAround(edt, (Rt) => inkShape(edt, sorted.map((it) => it.u / Rt)), sorted, Math.max(minRt, prevRt), saved);
  if (kept) return kept;
  // Radio más pequeño en el que caben, por bisección, y algo de aire de más
  const seed = hashStr(key + '|' + sorted.map((it) => it.id).join(','));
  let lo = Math.max(200, minRt), hi = Math.max(lo * 1.4, Math.sqrt(sorted.reduce((a, it) => a + (it.u * 9.5) ** 2, 0)) * 1.9);
  let P = null, Rt = hi;
  for (let k = 0; k < 8 && !P; k++) { P = solveAtRadius(edt, sorted, hi, seed, 6); if (P) Rt = hi; else hi *= 1.3; }
  for (let it = 0; it < 10; it++) {
    const mid = (lo + hi) / 2, Q = solveAtRadius(edt, sorted, mid, seed, 6);
    if (Q) { P = Q; Rt = hi = mid; } else lo = mid;
  }
  const roomy = Math.max(minRt, Math.round(Rt * (n === 1 ? 1.12 : n <= 3 ? 1.24 : 1.18)));
  const best = solveAtRadius(edt, sorted, roomy, seed, 18);
  if (best) return { Rt: roomy, positions: toMap(sorted, best) };
  Rt = Math.max(minRt, Math.round(P ? Rt : hi));
  return { Rt, positions: toMap(sorted, P || sorted.map(() => edt.pole)) };
}

/* ───── Jardín: el prado queda por debajo de la colina ───── */

export const gardenHillY = (nx) => 0.28 + Math.sin(nx * 2.1 + 0.5) * 0.055 + Math.sin(nx * 4.7) * 0.015;
export const gardenStemHeightFactor = (g, heightMul) => (3.8 + 3.6 * g) * heightMul; // g: lo que ha crecido, de 0 a 1

// Lo que ocupará de adulta: así crecer no cambia a nadie de sitio
export function gardenFootprint(it, Rt, scale) {
  const u = (it.u * scale) / Rt;
  return {
    u,
    hw: u * 2.65,
    hTop: u * gardenStemHeightFactor(1, it.heightMul ?? 1) * 1.02 + u * 1.45,
    hBot: u * 0.30,
    hillClear: Math.max(0.064, u * 0.54),
  };
}

const GARDEN_EDGE = 0.032, MEADOW_Y = 0.58; // aire hasta el borde, y altura de una mata que está sola
// Contorno de la mata, en semianchos y alturas: la copa, los dos lados a media altura y el pie
const CLUMP = [[0, 0, -0.88], [-0.88, 0, -0.52], [0.88, 0, -0.52], [0, 1, 0], [-0.76, 0.45, 0], [0.76, 0.45, 0]];
export function gardenClumpMargin(edt, x, y, fp) {
  let m = y - 0.21 - fp.hillClear; // la colina nunca baja de ahí: descarta el cielo sin calcularla
  for (let k = 0; k < CLUMP.length && m > -0.01; k++) {
    const [kx, kb, kt] = CLUMP[k];
    m = Math.min(m, sampleDist(edt, x + fp.hw * kx, y + fp.hBot * kb + fp.hTop * kt) - GARDEN_EDGE);
  }
  return m > -0.01 ? Math.min(m, y - gardenHillY(x) - fp.hillClear) : m;
}

const gardenShape = (edt, F) => ({
  sizeKey: (i) => `${F[i].hw.toFixed(4)}:${F[i].hTop.toFixed(4)}`,
  margin: (i, x, y) => gardenClumpMargin(edt, x, y, F[i]),
  w: F.map((fp) => fp.hw * 0.98),
  h: F.map((fp) => fp.hTop * 0.28),
  foot: F.map((fp) => fp.u * 1.4),
  project(i, p) {
    const fp = F[i], floor = () => gardenHillY(p[0]) + fp.hillClear;
    for (let s = 0; s < 22; s++) {
      if (p[1] < floor()) p[1] = floor() + 0.004;
      let worst = Infinity, at = null;
      for (const [kx, kb, kt] of CLUMP) {
        const q = [p[0] + fp.hw * kx, p[1] + fp.hBot * kb + fp.hTop * kt], m = sampleDist(edt, q[0], q[1]) - GARDEN_EDGE;
        if (m < worst) { worst = m; at = q; }
      }
      if (worst >= 0) return;
      const [gx, gy] = inward(edt, at[0], at[1]), step = Math.max(edt.cell * 0.38, -worst + 0.005);
      p[0] += gx * step; p[1] += gy * step;
      if (p[1] < floor()) p[1] = floor() + 0.003;
    }
  },
});

// `ltX` es la columna que ocupa en los demás estilos: al cambiar de uno a otro, cada agente cae más o menos donde estaba
function solveGardenAtRadius(edt, items, Rt, seed, scale, trials) {
  const n = items.length, F = items.map((it) => gardenFootprint(it, Rt, scale)), shape = gardenShape(edt, F);
  const pools = poolsFor(edt, shape, n);
  if (!pools) return null;
  if (n === 1) {
    const x = items[0].ltX * 0.45, score = (q) => shape.margin(0, q[0], q[1]) * 2.2 - Math.abs(q[0] - x) * 0.35 - Math.abs(q[1] - MEADOW_Y) * 0.25;
    let best = pools[0][0], bestScore = -Infinity;
    for (const q of pools[0]) { const sc = score(q); if (sc > bestScore) { bestScore = sc; best = q; } }
    return [best];
  }
  const meadow = thin(pools[n - 1], 260), darts = Math.ceil(trials / 2);
  let best = null, bestScore = -Infinity;
  for (let s = 0; s < trials; s++) {
    const rnd = rngf(seed + s * 173 + 19).R;
    let P = [];
    if (s < darts) {
      const sep = s < Math.ceil(darts / 2) ? 1.06 : 1;
      for (let i = 0; i < n && P; i++) {
        let spot = null, spotScore = -Infinity;
        for (let t = 0; t < 360; t++) {
          const p = dart(edt, pools[i], rnd);
          if (shape.margin(i, p[0], p[1]) < 0) continue;
          let room = Infinity;
          for (let j = 0; j < i && room >= sep; j++) room = Math.min(room, apart(shape, i, j, p, P[j]));
          if (room < sep) continue;
          const sc = Math.min(room, 2.2) * 0.45 - Math.abs(p[0] - items[i].ltX) * 0.32;
          if (sc > spotScore) { spotScore = sc; spot = p; if (t > 28) break; }
        }
        if (spot) P.push(spot); else P = null;
      }
    } else {
      P = pools.map((pool) => dart(edt, pool, rnd));
      relax(shape, P, 0.54, 150);
    }
    if (!P || !fits(shape, P)) continue;
    // que cubran todo el prado, con aire entre ellas y cerca de su columna
    let cover = 0, closest = Infinity, drift = 0;
    for (const q of meadow) cover += nearest(P, q[0], q[1], 1.35);
    for (let i = 0; i < n; i++) {
      drift += Math.abs(P[i][0] - items[i].ltX);
      for (let j = i + 1; j < n; j++) closest = Math.min(closest, apart(shape, i, j, P[i], P[j]));
    }
    const score = -(cover / meadow.length) * 1.85 + Math.min(closest, 1.35) * 0.35 - (drift / n) * 0.14;
    if (score > bestScore) { bestScore = score; best = P; }
  }
  return best;
}

export function solveGardenItems({ edt, items, key = '', Rt = 480, scale = 1, saved = null }) {
  if (!items.length) return { Rt, positions: new Map(), ok: true };
  const sorted = items.map((it) => ({ ...it, ltX: Number.isFinite(it.ltX) ? it.ltX : 0 })).sort(bySize);
  const kept = growAround(edt, (R) => gardenShape(edt, sorted.map((it) => gardenFootprint(it, R, scale))), sorted, Rt, saved);
  if (kept) return kept;
  const seed = hashStr('garden|' + key + '|' + sorted.map((it) => it.id).join(','));
  const done = (P, ok) => ({ Rt: Math.round(Rt), positions: toMap(sorted, P), ok });
  for (let attempt = 0; attempt < 8; attempt++, Rt *= 1.14) {
    const P = solveGardenAtRadius(edt, sorted, Rt, seed, scale, attempt ? 8 : 14);
    if (P) return done(P, true);
  }
  // No debería pasar: se reparten por las celdas en las que caben, aunque se pisen
  const shape = gardenShape(edt, sorted.map((it) => gardenFootprint(it, Rt, scale)));
  return done(sorted.map((_, i) => {
    const pool = cellsWhere(edt, (x, y) => shape.margin(i, x, y) >= 0);
    return pool[Math.floor((i + 0.5) / sorted.length * pool.length)] || [0, MEADOW_Y];
  }), false);
}

/* ───── Solar: órbitas compartidas alrededor del punto más interior de la mancha ───── */

export const SOLAR_SUN_R = 0.145;
export const SOLAR_MAX_RINGS = 6;
const ORBIT_ASPECT = 0.60, CLEAR = 1.2; // separación mínima entre planetas, en diámetros
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

const sunRadius = (families) => (families <= 8 ? SOLAR_SUN_R : Math.max(0.095, SOLAR_SUN_R - Math.min(0.05, (families - 8) * 0.0022)));

// Radio de un planeta respecto al de la mancha: siempre se ve
export const solarPlanetRadiusNorm = (u, Rt, isMajor = false) => clamp((u / Math.max(1, Rt)) * (isMajor ? 0.66 : 0.54), 0.032, 0.072);

const PARENT_SIZE = [1.45, 1.32, 1.2, 1.1]; // cuánto más grande es quien tiene hijos: lo más que quepa sin encoger a nadie

export function solarOrbitPoint(sunX, sunY, rx, ry, tilt, ang) {
  const ct = Math.cos(tilt), st = Math.sin(tilt), lx = Math.cos(ang) * rx, ly = Math.sin(ang) * ry;
  return [sunX + lx * ct - ly * st, sunY + lx * st + ly * ct];
}

function orbitClearance(edt, sunX, sunY, rx, tilt) {
  let min = Infinity;
  for (let i = 0; i < 48; i++) min = Math.min(min, sampleDist(edt, ...solarOrbitPoint(sunX, sunY, rx, rx * ORBIT_ASPECT, tilt, (i / 48) * TAU)));
  return min;
}

// Trayectoria del cometa (curva de Bézier): se encoge hasta que cabe entera en la mancha
function cometPath(edt, sunX, sunY, rx, tilt) {
  const ry = rx * ORBIT_ASPECT, ct = Math.cos(tilt), st = Math.sin(tilt);
  const at = (lx, ly) => [sunX + lx * ct - ly * st, sunY + lx * st + ly * ct];
  const path = (s) => [at(-rx * 0.92 * s, ry * 1.12 * s), at(-rx * 0.04 * s, ry * 1.54 * s), at(rx * 0.72 * s, ry * 0.86 * s)];
  const inside = ([a, b, c]) => {
    for (let k = 0; k <= 16; k++) {
      const f = k / 16, u = 1 - f, on = (i) => u * u * a[i] + 2 * u * f * b[i] + f * f * c[i];
      if (sampleDist(edt, on(0), on(1)) < EDGE_MARGIN + 0.04) return false;
    }
    return true;
  };
  for (let s = 1; s >= 0.45; s -= 0.06) if (inside(path(s))) return path(s);
  return path(0.5);
}

// Cada familia (un agente y todos sus descendientes) comparte órbita
function solarFamilies(items) {
  const known = new Map(items.map((it) => [it.id, it])), families = new Map();
  const rootOf = (it) => {
    const seen = new Set();
    let cur = it;
    while (cur && !seen.has(cur)) { seen.add(cur); cur = known.get(cur.parentId); }
    return cur ? [...seen].sort(byId)[0] : [...seen].at(-1); // si los padres se muerden la cola, manda el primero
  };
  for (const it of items) {
    const root = rootOf(it);
    if (!families.has(root)) families.set(root, { root, children: [] });
    if (root !== it) families.get(root).children.push(it);
  }
  return [...families.values()];
}

// Los de una misma familia no van seguidos: se alternan con los de las otras que comparten la órbita
function interleave(families) {
  const queues = families.map((f) => [f.root, ...f.children]), out = [];
  for (let k = 0; queues.some((q) => k < q.length); k++) for (const q of queues) if (k < q.length) out.push(q[k]);
  return out;
}

// Giro de la órbita que deja a sus planetas lo más lejos posible de los de las dos órbitas anteriores
function staggeredOffset(count, previous, fallback) {
  if (!previous.length) return fallback;
  const period = TAU / count, [last, before = []] = previous.slice(-2).reverse();
  let best = fallback, bestScore = -1;
  for (let s = 0; s < 64; s++) {
    const off = (s / 64) * period;
    let a = Infinity, b = Infinity;
    for (let k = 0; k < count; k++) {
      for (const q of last) a = Math.min(a, turn(off + k * period, q));
      for (const q of before) b = Math.min(b, turn(off + k * period, q));
    }
    const score = a + (before.length ? b * 0.35 : 0);
    if (score > bestScore) { bestScore = score; best = off; }
  }
  return best;
}

// Una velocidad por órbita, más lenta cuanto más lejos y siempre distinta de la de al lado
function orbitSpeeds(rings, seed) {
  if (rings.length === 1) return [0.068];
  const tempo = [1.28, 0.56, 1.38, 0.64, 1.18, 0.48], speeds = [];
  rings.forEach((ring, k) => {
    let w = clamp(0.132 * (rings[0].rx / Math.max(0.2, ring.rx)) ** 1.35 * tempo[(k + seed) % tempo.length], 0.012, 0.185);
    if (k && w / speeds[k - 1] > 0.72 && w / speeds[k - 1] < 1.38) w = Math.max(0.012, speeds[k - 1] * 0.64);
    speeds.push(w);
  });
  return speeds;
}

// Radios de las órbitas: con un hueco cómodo entre ellas si cabe, y el espacio que sobra repartido de forma desigual
function orbitRings(count, inner, outer, maxR, h) {
  const ring = (rx) => ({ rx, ry: rx * ORBIT_ASPECT });
  if (count === 1) return [ring(clamp((inner + outer) * 0.62, inner, outer))];
  const minGap = (maxR * 2 * 1.75) / ORBIT_ASPECT;
  const start = Math.max(inner, Math.min(outer - minGap * (count - 1), outer * 0.34));
  const span = Math.max(0, outer - start), gap = Math.min(minGap, span / (count - 1)), slack = Math.max(0, span - gap * (count - 1));
  const weights = Array.from({ length: count - 1 }, (_, k) => 0.55 + 1.20 * (0.5 + 0.5 * Math.sin(k * 2.35 + (h % 31) * 0.71)));
  const total = weights.reduce((a, b) => a + b, 0), rings = [ring(start)];
  for (const w of weights) rings.push(ring(rings.at(-1).rx + gap + slack * (w / total)));
  return rings;
}

// Con más familias que órbitas, cada una va a la que esté menos cargada para su tamaño
function shareRings(families, rings) {
  const buckets = rings.map(() => []);
  if (families.length <= rings.length) { families.forEach((f, k) => buckets[k].push(f)); return buckets; }
  const around = rings.reduce((a, r) => a + r.rx, 0), load = rings.map(() => 0);
  const target = rings.map((r) => Math.max(1, (r.rx / around) * families.length));
  for (const f of families) {
    let k = 0;
    for (let i = 1; i < rings.length; i++) if (load[i] / target[i] < load[k] / target[k]) k = i;
    buckets[k].push(f);
    load[k] += 1 + f.children.length * 0.75;
  }
  return buckets;
}

// Reparto en `count` órbitas con planetas `size` veces su tamaño; null si no caben o si alguna vez podrían tocarse
function tryOrbits(edt, items, families, Rt, key, count, size, parent = 1) {
  const h = hashStr('solar|' + key), tilt = -0.26 + ((h % 1000) / 1000) * 0.12, [sunX, sunY] = edt.pole;
  const sunR = sunRadius(families.length), r = new Map(items.map((it) => [it.id, solarPlanetRadiusNorm(it.u, Rt, !!it.isMajor) * size])), of = (it) => r.get(it.id);
  families.sort((a, b) => of(a.root) - of(b.root) || byId(a.root, b.root));
  for (const f of families) if (f.children.length) r.set(f.root.id, Math.max(...[f.root, ...f.children].map(of)) * parent);
  const maxR = Math.max(...r.values());

  // La órbita más grande que cabe en la mancha y la más pequeña que libra el sol
  const pad = maxR * 1.32 + EDGE_MARGIN + 0.012;
  let lo = 0.24, hi = 1.42;
  for (let i = 0; i < 20; i++) { const mid = (lo + hi) * 0.5; if (orbitClearance(edt, sunX, sunY, mid, tilt) >= pad) lo = mid; else hi = mid; }
  const firstR = Math.max(...[families[0].root, ...families[0].children].map(of));
  const inner = Math.max(sunR + firstR * 1.9 + 0.048, (sunR + firstR * 1.48 + 0.042) / ORBIT_ASPECT);
  if (lo < inner) return null;

  const rings = orbitRings(count, inner, lo, maxR, h), speeds = orbitSpeeds(rings, h), shared = shareRings(families, rings);
  const biggest = shared.map((fams) => Math.max(...fams.flatMap((f) => [f.root, ...f.children]).map(of)));
  // Dos órbitas vecinas nunca se acercan más que por su lado estrecho: con ese hueco, sus planetas no se tocan jamás
  if (rings.some((ring, k) => k && (ring.rx - rings[k - 1].rx) * ORBIT_ASPECT < (biggest[k] + biggest[k - 1]) * CLEAR)) return null;

  const phase = ((h >>> 8) % 628) / 100, orbits = new Map(), angles = [];
  for (const [k, fams] of shared.entries()) {
    const members = interleave(fams), offset = staggeredOffset(members.length, angles, phase + k * GOLDEN_ANGLE), { rx, ry } = rings[k];
    if (members.length > 1 && Math.hypot(rx * (1 - Math.cos(TAU / members.length)), ry * Math.sin(TAU / members.length)) < Math.max(...members.map((it, i) => of(it) + of(members[(i + 1) % members.length]))) * CLEAR) return null; // y los de una misma órbita guardan siempre la distancia
    angles.push(members.map((it, i) => offset + (i / members.length) * TAU));
    members.forEach((it, i) => orbits.set(it.id, { ring: k, rx, ry, ang0: angles[k][i], omega: speeds[k], tilt, sunX, sunY, rNorm: of(it) }));
  }
  return { sunX, sunY, sunR, tilt, rings, comet: cometPath(edt, sunX, sunY, lo, tilt), orbits };
}

/** Órbitas de un proyecto. Si no caben, antes que encoger mucho los planetas hay menos órbitas; la mancha no crece por esto. */
export function solveSolarOrbits({ edt, items, key = '', Rt = 480 }) {
  const [sunX, sunY] = edt.pole, tilt = -0.22, sorted = items.slice().sort(byId);
  if (!sorted.length) return { sunX, sunY, sunR: SOLAR_SUN_R, tilt, rings: [], comet: null, orbits: new Map() };
  const families = solarFamilies(sorted), most = Math.min(families.length, SOLAR_MAX_RINGS);
  for (const sizes of [[1, 0.88], [0.78, 0.68, 0.6], [0.5, 0.4, 0.3, 0.2, 0.1]]) {
    for (let count = most; count >= Math.min(most, 3); count--) for (const size of sizes) {
      const found = tryOrbits(edt, sorted, families, Rt, key, count, size);
      if (found) return PARENT_SIZE.reduce((best, k) => best || tryOrbits(edt, sorted, families, Rt, key, count, size, k), null) || found;
    }
  }
  // Siluetas degeneradas: una sola órbita
  const ring = { rx: 0.56, ry: 0.56 * ORBIT_ASPECT }, rNorm = Math.min(0.032, 1.2 / sorted.length);
  const orbits = new Map(sorted.map((it, i) => [it.id, { ring: 0, ...ring, ang0: (i / sorted.length) * TAU, omega: 0.05, tilt, sunX, sunY, rNorm }]));
  return { sunX, sunY, sunR: SOLAR_SUN_R, tilt, rings: [ring], comet: cometPath(edt, sunX, sunY, ring.rx, tilt), orbits };
}

// Pure deterministic organic item placer inside arbitrary cluster silhouettes (no DOM).
const INF = 1e12;

export const SIL_SIZE = 3.0;
export const SIL_ALPHA_THR = 220;
export const EDGE_MARGIN = 0.035;
// Combined Ink + Reef footprint in units of item base size `e.u`.
// BODY_R encloses the ink watercolor wash, jellyfish bell/halo, and nearby fish school.
// TENT_DY/TENT_R enclose downward jellyfish tentacles at peak sway and bob.
export const BODY_R = 4.35;
export const TENT_DY = 3.05;
export const TENT_R = 1.6;
export const SEP_X = 5.8;
export const SEP_Y = 6.3;

export const DEFAULT_FOOTPRINT = {
  edgeMargin: EDGE_MARGIN,
  bodyR: BODY_R,
  tentDy: TENT_DY,
  tentR: TENT_R,
  sepX: SEP_X,
  sepY: SEP_Y,
};

// Shared normalized hill horizon for the Garden style (stainFor, skyField, and layoutGarden).
export const GARDEN_BASE_Y = 0.58;
export const gardenHillY = (nx) => 0.28 + Math.sin(nx * 2.1 + 0.5) * 0.055 + Math.sin(nx * 4.7) * 0.015;

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Felzenszwalb-Huttenlocher exact 1D squared Euclidean distance transform.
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
  if (k < 0) {
    d.fill(INF);
    return;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

export function buildEDT(alpha, N, size = SIL_SIZE, alphaThr = SIL_ALPHA_THR) {
  const cell = size / N;
  const dist2 = new Float64Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const border = x === 0 || x === N - 1 || y === 0 || y === N - 1;
      dist2[i] = !border && alpha[i] >= alphaThr ? INF : 0;
    }
  }
  const f = new Float64Array(N);
  const d = new Float64Array(N);
  const v = new Int32Array(N);
  const z = new Float64Array(N + 1);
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
  const dist = new Float32Array(N * N);
  const interior = [];
  let maxD = 0;
  let pole = [0, 0];
  for (let y = 0; y < N; y++) {
    const py = (y + 0.5) * cell - size / 2;
    for (let x = 0; x < N; x++) {
      const px = (x + 0.5) * cell - size / 2;
      const i = y * N + x;
      const val = Math.sqrt(Math.min(INF, dist2[i])) * cell;
      dist[i] = val;
      if (val > 0) interior.push([px, py]);
      if (val > maxD) {
        maxD = val;
        pole = [px, py];
      }
    }
  }
  const stride = Math.max(1, Math.floor(interior.length / 420));
  const covSamples = [];
  for (let i = 0; i < interior.length; i += stride) covSamples.push(interior[i]);
  return { N, size, cell, dist, maxD, pole, covSamples, area: interior.length * cell * cell };
}

export function sampleDist(edt, x, y) {
  const gx = (x + edt.size / 2) / edt.cell - 0.5;
  const gy = (y + edt.size / 2) / edt.cell - 0.5;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  if (x0 < 0 || y0 < 0 || x0 >= edt.N - 1 || y0 >= edt.N - 1) return 0;
  const fx = gx - x0;
  const fy = gy - y0;
  const N = edt.N;
  const i = y0 * N + x0;
  const d = edt.dist;
  return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + N] * (1 - fx) + d[i + N + 1] * fx) * fy;
}

function gradDist(edt, x, y) {
  const h = edt.cell * 0.6;
  const gx = sampleDist(edt, x + h, y) - sampleDist(edt, x - h, y);
  const gy = sampleDist(edt, x, y + h) - sampleDist(edt, x, y - h);
  const l = Math.hypot(gx, gy) || 1;
  return [gx / l, gy / l];
}

export function itemMargin(edt, x, y, uNorm, fp = DEFAULT_FOOTPRINT) {
  const m1 = sampleDist(edt, x, y) - fp.bodyR * uNorm - fp.edgeMargin;
  const m2 = sampleDist(edt, x, y + fp.tentDy * uNorm) - fp.tentR * uNorm - fp.edgeMargin;
  return Math.min(m1, m2);
}

export function pairClearance(ax, ay, au, bx, by, bu, fp = DEFAULT_FOOTPRINT) {
  const mx = (au + bu) * fp.sepX;
  const my = (au + bu) * fp.sepY;
  return Math.hypot((bx - ax) / mx, (by - ay) / my);
}

function validCells(edt, uNorm, fp) {
  const out = [];
  const { N, cell, size } = edt;
  for (let y = 0; y < N; y++) {
    const py = (y + 0.5) * cell - size / 2;
    for (let x = 0; x < N; x++) {
      const px = (x + 0.5) * cell - size / 2;
      if (itemMargin(edt, px, py, uNorm, fp) >= 0) out.push([px, py]);
    }
  }
  return out;
}

function projectInside(edt, p, uNorm, fp) {
  for (let s = 0; s < 20; s++) {
    const m1 = sampleDist(edt, p[0], p[1]) - fp.bodyR * uNorm - fp.edgeMargin;
    const m2 = sampleDist(edt, p[0], p[1] + fp.tentDy * uNorm) - fp.tentR * uNorm - fp.edgeMargin;
    if (m1 >= 0 && m2 >= 0) return true;
    const [gx, gy] = m1 < m2 ? gradDist(edt, p[0], p[1]) : gradDist(edt, p[0], p[1] + fp.tentDy * uNorm);
    const step = Math.max(edt.cell * 0.35, -Math.min(m1, m2) + 0.004);
    p[0] += gx * step;
    p[1] += gy * step;
  }
  return itemMargin(edt, p[0], p[1], uNorm, fp) >= 0;
}

function relaxPBD(edt, P, U, sepScale, fp, iters) {
  const n = P.length;
  for (let it = 0; it < iters; it++) {
    let any = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const mx = (U[i] + U[j]) * fp.sepX * sepScale;
        const my = (U[i] + U[j]) * fp.sepY * sepScale;
        let dx = P[j][0] - P[i][0];
        let dy = P[j][1] - P[i][1];
        const nd = Math.hypot(dx / mx, dy / my);
        if (nd >= 1) continue;
        if (nd < 1e-4) {
          const a = ((i * 73 + j * 31 + it) % 628) / 100;
          dx = Math.cos(a) * 0.01 * mx;
          dy = Math.sin(a) * 0.01 * my;
        }
        const f = (1 - Math.max(1e-4, nd)) * 0.52;
        P[i][0] -= dx * f;
        P[i][1] -= dy * f;
        P[j][0] += dx * f;
        P[j][1] += dy * f;
        any = true;
      }
    }
    for (let i = 0; i < n; i++) {
      if (itemMargin(edt, P[i][0], P[i][1], U[i], fp) < 0) {
        projectInside(edt, P[i], U[i], fp);
        any = true;
      }
    }
    if (!any) break;
  }
}

export function isLayoutValid(edt, P, U, fp = DEFAULT_FOOTPRINT, tol = 1e-4) {
  const n = P.length;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(P[i][0]) || !Number.isFinite(P[i][1])) return false;
    if (itemMargin(edt, P[i][0], P[i][1], U[i], fp) < -tol) return false;
    for (let j = i + 1; j < n; j++) {
      if (pairClearance(P[i][0], P[i][1], U[i], P[j][0], P[j][1], U[j], fp) < 1 - tol) return false;
    }
  }
  return true;
}

function tryDart(edt, U, pools, seed, sepScale, fp, tries = 450) {
  const rnd = makeRng(seed);
  const n = U.length;
  const P = new Array(n);
  for (let i = 0; i < n; i++) {
    const pool = pools[i];
    if (!pool.length) return null;
    let placed = null;
    for (let t = 0; t < tries; t++) {
      const q = pool[Math.floor(rnd() * pool.length)];
      const cx = q[0] + (rnd() - 0.5) * edt.cell;
      const cy = q[1] + (rnd() - 0.5) * edt.cell;
      if (itemMargin(edt, cx, cy, U[i], fp) < 0) continue;
      let ok = true;
      for (let j = 0; j < i; j++) {
        if (pairClearance(cx, cy, U[i], P[j][0], P[j][1], U[j], fp) < sepScale) {
          ok = false;
          break;
        }
      }
      if (ok) {
        placed = [cx, cy];
        break;
      }
    }
    if (!placed) return null;
    P[i] = placed;
  }
  return P;
}

function tryRandPBD(edt, U, pools, seed, sepScale, fp, iters = 140) {
  const rnd = makeRng(seed);
  const n = U.length;
  const P = new Array(n);
  for (let i = 0; i < n; i++) {
    const pool = pools[i];
    if (!pool.length) return null;
    const q = pool[Math.floor(rnd() * pool.length)];
    P[i] = [q[0] + (rnd() - 0.5) * edt.cell, q[1] + (rnd() - 0.5) * edt.cell];
  }
  relaxPBD(edt, P, U, sepScale, fp, iters);
  return isLayoutValid(edt, P, U, fp) ? P : null;
}

function placeSingle(edt, uNorm, seed, fp) {
  let best = null;
  let bestM = -Infinity;
  const { N, cell, size } = edt;
  for (let y = 0; y < N; y += 2) {
    const py = (y + 0.5) * cell - size / 2;
    for (let x = 0; x < N; x += 2) {
      const px = (x + 0.5) * cell - size / 2;
      const m = itemMargin(edt, px, py, uNorm, fp);
      if (m > bestM) {
        bestM = m;
        best = [px, py];
      }
    }
  }
  if (!best || bestM < 0) return null;
  const rnd = makeRng(seed);
  const jit = Math.min(bestM * 0.35, 0.04);
  const cand = [best[0] + (rnd() - 0.5) * jit, best[1] + (rnd() - 0.5) * jit];
  return [itemMargin(edt, cand[0], cand[1], uNorm, fp) >= 0 ? cand : best];
}

function scoreLayout(edt, P, U, fp) {
  const n = P.length;
  const cov = edt.covSamples;
  let sumCov = 0;
  for (let k = 0; k < cov.length; k++) {
    const q = cov[k];
    let md = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(q[0] - P[i][0], q[1] - P[i][1]);
      if (d < md) md = d;
    }
    sumCov += md;
  }
  const avgCov = sumCov / (cov.length || 1);

  let minND = Infinity;
  const nns = new Array(n);
  for (let i = 0; i < n; i++) {
    let nn = Infinity;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]);
      if (d < nn) nn = d;
      if (j > i) {
        const nd = pairClearance(P[i][0], P[i][1], U[i], P[j][0], P[j][1], U[j], fp);
        if (nd < minND) minND = nd;
      }
    }
    nns[i] = nn;
  }

  const mean = nns.reduce((a, b) => a + b, 0) / n;
  const cv = n > 2 ? Math.sqrt(nns.reduce((a, b) => a + (b - mean) ** 2, 0) / n) / (mean || 1) : 0.22;
  const cvScore = cv >= 0.14 && cv <= 0.38 ? 0.18 : -Math.min(Math.abs(cv - 0.14), Math.abs(cv - 0.38)) * 1.4;
  const sepBonus = Math.min(minND, 1.24) * 0.35;

  let shapePenalty = 0;
  if (n >= 5) {
    const cx = P.reduce((a, p) => a + p[0], 0) / n;
    const cy = P.reduce((a, p) => a + p[1], 0) / n;
    const rs = P.map((p) => Math.hypot(p[0] - cx, p[1] - cy)).sort((a, b) => a - b);
    const outer = rs.slice(1);
    const oMean = outer.reduce((a, b) => a + b, 0) / outer.length;
    const oStd = Math.sqrt(outer.reduce((a, b) => a + (b - oMean) ** 2, 0) / outer.length) / (oMean || 1);
    if (rs[0] < oMean * 0.35 && oStd < 0.22) shapePenalty -= 0.35;
  }
  if (n === 3) {
    const area2 = Math.abs(
      (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]),
    );
    const d01 = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]);
    const d12 = Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]);
    const d20 = Math.hypot(P[0][0] - P[2][0], P[0][1] - P[2][1]);
    const maxEdge = Math.max(d01, d12, d20, 1e-4);
    const height = area2 / maxEdge;
    if (height < maxEdge * 0.28) shapePenalty -= 0.45;
  }
  if (n <= 3) {
    for (let i = 0; i < n; i++) {
      shapePenalty -= Math.max(0, 0.07 - itemMargin(edt, P[i][0], P[i][1], U[i], fp)) * 1.4;
    }
  }
  return -avgCov * 1.55 + sepBonus + cvScore + shapePenalty;
}

function buildPoolsBySize(edt, U, fp) {
  const cache = new Map();
  const pools = new Array(U.length);
  for (let i = 0; i < U.length; i++) {
    const k = U[i].toFixed(6);
    let pool = cache.get(k);
    if (!pool) {
      pool = validCells(edt, U[i], fp);
      cache.set(k, pool);
    }
    pools[i] = pool;
  }
  return pools;
}

function trySolveAtRt(edt, items, Rt, seed, fp, trials) {
  const U = items.map((it) => it.u / Rt);
  if (U.length === 1) return placeSingle(edt, U[0], seed, fp);
  const pools = buildPoolsBySize(edt, U, fp);
  if (pools.some((p) => !p.length)) return null;

  let bestP = null;
  let bestScore = -Infinity;
  const half = Math.ceil(trials / 2);
  for (let s = 0; s < trials; s++) {
    const P = s < half
      ? tryDart(edt, U, pools, seed + s * 131, s < Math.ceil(half / 2) ? 1.07 : 1.0, fp)
      : tryRandPBD(edt, U, pools, seed + s * 131, 1.0, fp);
    if (!P || !isLayoutValid(edt, P, U, fp)) continue;
    if (trials === 1) return P;
    const sc = scoreLayout(edt, P, U, fp);
    if (sc > bestScore) {
      bestScore = sc;
      bestP = P;
    }
  }
  return bestP;
}

function toPosMap(items, P) {
  const positions = new Map();
  for (let i = 0; i < items.length; i++) positions.set(items[i].id, [P[i][0], P[i][1]]);
  return positions;
}

export function solveClusterItems({
  edt,
  items,
  key = '',
  minRt = 480,
  prevRt = 0,
  savedPositions = null,
  fp = DEFAULT_FOOTPRINT,
  trials = 18,
}) {
  if (!items.length) return { Rt: minRt, positions: new Map(), incremental: false };
  const sorted = items.slice().sort((a, b) => b.u - a.u || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = sorted.length;
  const seed = hashStr(key + '|' + sorted.map((it) => it.id).join(','));

  // Fast incremental path: keep valid anchored positions intact and dart-throw only newcomers.
  if (savedPositions && prevRt >= minRt) {
    const U = sorted.map((it) => it.u / prevRt);
    const P = new Array(n);
    const missing = [];
    let allValid = true;
    for (let i = 0; i < n; i++) {
      const q = savedPositions.get(sorted[i].id);
      if (q && Number.isFinite(q[0]) && Number.isFinite(q[1])) {
        if (itemMargin(edt, q[0], q[1], U[i], fp) < -1e-4) {
          allValid = false;
          break;
        }
        P[i] = [q[0], q[1]];
      } else {
        missing.push(i);
      }
    }
    if (allValid && missing.length < n) {
      for (let i = 0; i < n && allValid; i++) {
        if (!P[i]) continue;
        for (let j = i + 1; j < n; j++) {
          if (!P[j]) continue;
          if (pairClearance(P[i][0], P[i][1], U[i], P[j][0], P[j][1], U[j], fp) < 0.999) {
            allValid = false;
            break;
          }
        }
      }
      if (allValid) {
        if (!missing.length) return { Rt: prevRt, positions: toPosMap(sorted, P), incremental: true };
        const poolCache = new Map();
        let fitAll = true;
        for (const i of missing) {
          const pk = U[i].toFixed(6);
          let pool = poolCache.get(pk);
          if (!pool) {
            pool = validCells(edt, U[i], fp);
            poolCache.set(pk, pool);
          }
          if (!pool.length) {
            fitAll = false;
            break;
          }
          const rnd = makeRng(hashStr(sorted[i].id) + n * 97);
          let placed = null;
          for (let t = 0; t < 600; t++) {
            const q = pool[Math.floor(rnd() * pool.length)];
            const cx = q[0] + (rnd() - 0.5) * edt.cell;
            const cy = q[1] + (rnd() - 0.5) * edt.cell;
            if (itemMargin(edt, cx, cy, U[i], fp) < 0) continue;
            let ok = true;
            for (let j = 0; j < n; j++) {
              if (!P[j]) continue;
              if (pairClearance(cx, cy, U[i], P[j][0], P[j][1], U[j], fp) < 1) {
                ok = false;
                break;
              }
            }
            if (ok) {
              placed = [cx, cy];
              break;
            }
          }
          if (!placed) {
            fitAll = false;
            break;
          }
          P[i] = placed;
        }
        if (fitAll && isLayoutValid(edt, P, U, fp)) {
          return { Rt: prevRt, positions: toPosMap(sorted, P), incremental: true };
        }
      }
    }
  }

  // Binary search minimum feasible Rt on the exact silhouette EDT.
  let lo = Math.max(200, minRt);
  let hi = Math.max(lo * 1.4, Math.sqrt(sorted.reduce((a, it) => a + (it.u * 9.5) ** 2, 0)) * 1.9);
  let fallbackP = null;
  let fallbackRt = hi;
  for (let k = 0; k < 8; k++) {
    const P = trySolveAtRt(edt, sorted, hi, seed, fp, 6);
    if (P) {
      fallbackP = P;
      fallbackRt = hi;
      break;
    }
    hi *= 1.3;
  }
  for (let it = 0; it < 10; it++) {
    const mid = (lo + hi) / 2;
    const P = trySolveAtRt(edt, sorted, mid, seed, fp, 6);
    if (P) {
      fallbackP = P;
      fallbackRt = mid;
      hi = mid;
    } else {
      lo = mid;
    }
  }

  const mul = n === 1 ? 1.12 : n <= 3 ? 1.24 : 1.18;
  const targetRt = Math.max(minRt, Math.round(fallbackRt * mul));
  const bestP = trySolveAtRt(edt, sorted, targetRt, seed, fp, trials);
  if (bestP) return { Rt: targetRt, positions: toPosMap(sorted, bestP), incremental: false };
  if (fallbackP) return { Rt: Math.max(minRt, Math.round(fallbackRt)), positions: toPosMap(sorted, fallbackP), incremental: false };
  // Last-resort safe fallback: expand until single-pass PBD succeeds (guaranteed for non-empty mask).
  let safeRt = fallbackRt * 1.35;
  for (let k = 0; k < 6; k++) {
    const P = trySolveAtRt(edt, sorted, safeRt, seed, fp, 6);
    if (P) return { Rt: Math.max(minRt, Math.round(safeRt)), positions: toPosMap(sorted, P), incremental: false };
    safeRt *= 1.35;
  }
  const [px, py] = edt.pole;
  return { Rt: Math.max(minRt, Math.round(safeRt)), positions: toPosMap(sorted, sorted.map(() => [px, py])), incremental: false };
}

export function extractSilhouetteContour(alpha, N, size = SIL_SIZE, alphaThr = 36, numRays = 96) {
  const cell = size / N;
  let sumX = 0, sumY = 0, cnt = 0;
  for (let y = 0; y < N; y++) {
    const py = (y + 0.5) * cell - size / 2;
    for (let x = 0; x < N; x++) {
      if (alpha[y * N + x] >= alphaThr) {
        sumX += (x + 0.5) * cell - size / 2;
        sumY += py;
        cnt++;
      }
    }
  }
  if (!cnt) {
    const pts = [];
    for (let i = 0; i < numRays; i++) {
      const a = (i / numRays) * Math.PI * 2;
      pts.push([Math.cos(a) * 0.9, Math.sin(a) * 0.9]);
    }
    return pts;
  }
  const cx = sumX / cnt, cy = sumY / cnt;
  const maxR = size * 0.72;
  const step = cell * 0.45;
  const pts = [];
  for (let i = 0; i < numRays; i++) {
    const a = (i / numRays) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    let lastR = cell;
    for (let r = step; r <= maxR; r += step) {
      const px = cx + ca * r, py = cy + sa * r;
      const gx = Math.floor((px + size / 2) / cell);
      const gy = Math.floor((py + size / 2) / cell);
      if (gx < 0 || gy < 0 || gx >= N || gy >= N) break;
      if (alpha[gy * N + gx] >= alphaThr) lastR = r;
    }
    // Inset slightly inside the solid dark stain so clipped Reef tentacles never poke into the pale blurred paper fringe.
    const rr = Math.max(cell, lastR - cell * 0.35);
    pts.push([cx + ca * rr, cy + sa * rr]);
  }
  return pts;
}

export function gardenStemHeightFactor(g = 0.55, heightMul = 1.0) {
  return (3.8 + 3.6 * g) * heightMul;
}

export function gardenClumpMargin(edt, nx, ny, fp) {
  const hillMin = gardenHillY(nx) + fp.hillClear;
  const mHill = ny - hillMin;
  const edge = fp.edgeMargin;
  const checks = [
    sampleDist(edt, nx, ny + fp.hBot) - edge,
    sampleDist(edt, nx - fp.hw * 0.76, ny + fp.hBot * 0.45) - edge,
    sampleDist(edt, nx + fp.hw * 0.76, ny + fp.hBot * 0.45) - edge,
    sampleDist(edt, nx - fp.hw * 0.88, ny - fp.hTop * 0.52) - edge,
    sampleDist(edt, nx + fp.hw * 0.88, ny - fp.hTop * 0.52) - edge,
    sampleDist(edt, nx, ny - fp.hTop * 0.88) - edge,
  ];
  return Math.min(mHill, ...checks);
}

function gardenPairRadii(fa, fb) {
  return {
    mx: (fa.hw + fb.hw) * 0.98,
    my: Math.max((fa.hTop + fb.hTop) * 0.28, (fa.uG + fb.uG) * 1.4),
  };
}

export function gardenPairClearance(ax, ay, fa, bx, by, fb) {
  const { mx, my } = gardenPairRadii(fa, fb);
  return Math.hypot((bx - ax) / mx, (by - ay) / my);
}

export function gardenFootprint(it, Rt, scale) {
  const uG = (it.u * scale) / Rt;
  const g = it.g ?? 0.55;
  const hMul = it.heightMul ?? 1.0;
  return {
    uG,
    hw: uG * 2.65,
    hTop: uG * gardenStemHeightFactor(g, hMul) * 1.02 + uG * 1.45,
    hBot: uG * 0.30,
    hillClear: Math.max(0.064, uG * 0.54),
    edgeMargin: 0.032,
  };
}

function projectGardenInside(edt, p, fp) {
  for (let s = 0; s < 22; s++) {
    const hillMin = gardenHillY(p[0]) + fp.hillClear;
    if (p[1] < hillMin) p[1] = hillMin + 0.004;
    const pts = [
      [p[0], p[1] + fp.hBot],
      [p[0] - fp.hw * 0.76, p[1] + fp.hBot * 0.45],
      [p[0] + fp.hw * 0.76, p[1] + fp.hBot * 0.45],
      [p[0] - fp.hw * 0.88, p[1] - fp.hTop * 0.52],
      [p[0] + fp.hw * 0.88, p[1] - fp.hTop * 0.52],
      [p[0], p[1] - fp.hTop * 0.88],
    ];
    let worst = Infinity, wi = -1;
    for (let k = 0; k < pts.length; k++) {
      const m = sampleDist(edt, pts[k][0], pts[k][1]) - fp.edgeMargin;
      if (m < worst) { worst = m; wi = k; }
    }
    if (worst >= 0 && p[1] >= gardenHillY(p[0]) + fp.hillClear) return true;
    const [gx, gy] = gradDist(edt, pts[wi][0], pts[wi][1]);
    const step = Math.max(edt.cell * 0.38, -worst + 0.005);
    p[0] += gx * step;
    p[1] += gy * step;
    const hm2 = gardenHillY(p[0]) + fp.hillClear;
    if (p[1] < hm2) p[1] = hm2 + 0.003;
  }
  return gardenClumpMargin(edt, p[0], p[1], fp) >= -1e-4;
}

function validGardenCells(edt, fp) {
  const out = [];
  const { N, cell, size } = edt;
  for (let y = 0; y < N; y++) {
    const py = (y + 0.5) * cell - size / 2;
    if (py < 0.22) continue;
    for (let x = 0; x < N; x++) {
      const px = (x + 0.5) * cell - size / 2;
      if (gardenClumpMargin(edt, px, py, fp) >= 0) out.push([px, py]);
    }
  }
  return out;
}

function isGardenValid(edt, P, F, tol = 1e-4) {
  for (let i = 0; i < P.length; i++) {
    if (!Number.isFinite(P[i][0]) || !Number.isFinite(P[i][1])) return false;
    if (gardenClumpMargin(edt, P[i][0], P[i][1], F[i]) < -tol) return false;
    for (let j = i + 1; j < P.length; j++) {
      if (gardenPairClearance(P[i][0], P[i][1], F[i], P[j][0], P[j][1], F[j]) < 1 - tol) return false;
    }
  }
  return true;
}

function trySolveGardenAtRt(edt, items, Rt, seed, scale, trials) {
  const n = items.length;
  const F = items.map((it) => gardenFootprint(it, Rt, scale));
  const poolCache = new Map();
  const pools = new Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${F[i].hw.toFixed(4)}:${F[i].hTop.toFixed(4)}`;
    let pool = poolCache.get(k);
    if (!pool) {
      pool = validGardenCells(edt, F[i]);
      poolCache.set(k, pool);
    }
    if (!pool.length) return null;
    pools[i] = pool;
  }

  if (n === 1) {
    const pool = pools[0];
    let best = pool[0], bestScore = -Infinity;
    const prefX = Number.isFinite(items[0].ltX) ? items[0].ltX * 0.45 : 0;
    for (const q of pool) {
      const m = gardenClumpMargin(edt, q[0], q[1], F[0]);
      const sc = m * 2.2 - Math.abs(q[0] - prefX) * 0.35 - Math.abs(q[1] - GARDEN_BASE_Y) * 0.25;
      if (sc > bestScore) { bestScore = sc; best = q; }
    }
    return [[best[0], best[1]]];
  }

  // Representative hill samples to measure organic spatial coverage across the entire meadow.
  const hillPool = pools[pools.length - 1];
  const stride = Math.max(1, Math.floor(hillPool.length / 260));
  const hillSamples = [];
  for (let i = 0; i < hillPool.length; i += stride) hillSamples.push(hillPool[i]);

  let bestP = null, bestScore = -Infinity;
  const half = Math.ceil(trials / 2);

  for (let s = 0; s < trials; s++) {
    const rnd = makeRng(seed + s * 173 + 19);
    const P = new Array(n);
    let ok = true;

    if (s < half) {
      const sepScale = s < Math.ceil(half / 2) ? 1.06 : 1.0;
      for (let i = 0; i < n; i++) {
        const pool = pools[i];
        const prefX = Number.isFinite(items[i].ltX) ? items[i].ltX : null;
        let placed = null, candScore = -Infinity;
        const tries = 360;
        for (let t = 0; t < tries; t++) {
          const q = pool[Math.floor(rnd() * pool.length)];
          const cx = q[0] + (rnd() - 0.5) * edt.cell;
          const cy = q[1] + (rnd() - 0.5) * edt.cell;
          if (gardenClumpMargin(edt, cx, cy, F[i]) < 0) continue;
          let minCl = Infinity, valid = true;
          for (let j = 0; j < i; j++) {
            const cl = gardenPairClearance(cx, cy, F[i], P[j][0], P[j][1], F[j]);
            if (cl < sepScale) { valid = false; break; }
            if (cl < minCl) minCl = cl;
          }
          if (!valid) continue;
          const aff = prefX != null ? -Math.abs(cx - prefX) * 0.32 : 0;
          const sc = Math.min(minCl, 2.2) * 0.45 + aff;
          if (sc > candScore) {
            candScore = sc;
            placed = [cx, cy];
            if (t > 28) break;
          }
        }
        if (!placed) { ok = false; break; }
        P[i] = placed;
      }
    } else {
      for (let i = 0; i < n; i++) {
        const pool = pools[i];
        const q = pool[Math.floor(rnd() * pool.length)];
        P[i] = [q[0] + (rnd() - 0.5) * edt.cell, q[1] + (rnd() - 0.5) * edt.cell];
      }
      for (let it = 0; it < 150; it++) {
        let any = false;
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const { mx, my } = gardenPairRadii(F[i], F[j]);
            let dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1];
            const nd = Math.hypot(dx / mx, dy / my);
            if (nd >= 1) continue;
            if (nd < 1e-4) {
              const a = ((i * 73 + j * 31 + it) % 628) / 100;
              dx = Math.cos(a) * 0.01 * mx;
              dy = Math.sin(a) * 0.01 * my;
            }
            const f = (1 - Math.max(1e-4, nd)) * 0.54;
            P[i][0] -= dx * f; P[i][1] -= dy * f;
            P[j][0] += dx * f; P[j][1] += dy * f;
            any = true;
          }
        }
        for (let i = 0; i < n; i++) {
          if (gardenClumpMargin(edt, P[i][0], P[i][1], F[i]) < 0) {
            projectGardenInside(edt, P[i], F[i]);
            any = true;
          }
        }
        if (!any) break;
      }
      ok = isGardenValid(edt, P, F);
    }

    if (!ok || !isGardenValid(edt, P, F)) continue;
    // Score full meadow coverage + balanced organic spacing (no rows, no empty bottom voids).
    let sumCov = 0;
    for (let k = 0; k < hillSamples.length; k++) {
      const q = hillSamples[k];
      let md = Infinity;
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(q[0] - P[i][0], (q[1] - P[i][1]) * 1.35);
        if (d < md) md = d;
      }
      sumCov += md;
    }
    const avgCov = sumCov / (hillSamples.length || 1);
    let minCl = Infinity, affPenalty = 0;
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(items[i].ltX)) affPenalty += Math.abs(P[i][0] - items[i].ltX);
      for (let j = i + 1; j < n; j++) {
        const cl = gardenPairClearance(P[i][0], P[i][1], F[i], P[j][0], P[j][1], F[j]);
        if (cl < minCl) minCl = cl;
      }
    }
    const sc = -avgCov * 1.85 + Math.min(minCl, 1.35) * 0.35 - (affPenalty / n) * 0.14;
    if (sc > bestScore) { bestScore = sc; bestP = P; }
  }
  return bestP;
}

export function solveGardenItems({ edt, items, key = '', Rt = 480, scale = 1.18, trials = 14 }) {
  if (!items.length) return { Rt, positions: new Map(), ok: true };
  const sorted = items.slice().sort((a, b) => b.u - a.u || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seed = hashStr('garden|' + key + '|' + sorted.map((it) => it.id).join(','));

  let curRt = Rt;
  for (let attempt = 0; attempt < 8; attempt++) {
    const P = trySolveGardenAtRt(edt, sorted, curRt, seed, scale, attempt === 0 ? trials : 8);
    if (P) {
      const positions = new Map();
      for (let i = 0; i < sorted.length; i++) {
        positions.set(sorted[i].id, [P[i][0], P[i][1] - GARDEN_BASE_Y]);
      }
      return { Rt: Math.round(curRt), positions, ok: true };
    }
    curRt *= 1.14;
  }

  // Last-resort valid placement inside hill pole.
  const F = sorted.map((it) => gardenFootprint(it, curRt, scale));
  const positions = new Map();
  for (let i = 0; i < sorted.length; i++) {
    const pool = validGardenCells(edt, F[i]);
    const q = pool.length ? pool[Math.floor((i + 0.5) / sorted.length * pool.length)] : [0, GARDEN_BASE_Y];
    positions.set(sorted[i].id, [q[0], q[1] - GARDEN_BASE_Y]);
  }
  return { Rt: Math.round(curRt), positions, ok: false };
}

/* ───────── Solar System orbital layout (anchored to silhouette EDT) ───────── */
export const SOLAR_SUN_R = 0.145;
export const SOLAR_ORBIT_ASPECT = 0.60;
export const SOLAR_MIN_PLANET_NORM = 0.015;
export const SOLAR_MAX_PLANET_NORM = 0.072;

export function solarSunRadiusNorm(ringCount = 1) {
  if (ringCount <= 8) return SOLAR_SUN_R;
  return Math.max(0.095, SOLAR_SUN_R - Math.min(0.05, (ringCount - 8) * 0.0022));
}

export function solarPlanetRadiusNorm(u, Rt, isMajor = false, ringCount = 0) {
  const uNorm = Math.max(0.012, u / Math.max(1, Rt));
  const raw = uNorm * (isMajor ? 0.66 : 0.54);
  if (ringCount > 8) {
    // Keep large systems naturally airy so every individual orbit reads clearly.
    const cap = Math.max(0.020, 0.072 * Math.sqrt(8 / ringCount));
    const floor = Math.max(0.012, 0.028 * Math.sqrt(8 / ringCount));
    return Math.min(cap, Math.max(floor, raw));
  }
  return Math.min(SOLAR_MAX_PLANET_NORM, Math.max(0.032, raw));
}

export function solarOrbitPoint(sunX, sunY, rx, ry, tilt, ang) {
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const lx = Math.cos(ang) * rx;
  const ly = Math.sin(ang) * ry;
  return [sunX + lx * ct - ly * st, sunY + lx * st + ly * ct];
}

function minEllipseClearance(edt, sunX, sunY, rx, ry, tilt, samples = 48) {
  let minD = Infinity;
  for (let i = 0; i < samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    const [px, py] = solarOrbitPoint(sunX, sunY, rx, ry, tilt, a);
    const d = sampleDist(edt, px, py);
    if (d < minD) minD = d;
  }
  return minD;
}

function clampCometInside(edt, sunX, sunY, outerRx, outerRy, tilt) {
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const rot = (lx, ly) => [sunX + lx * ct - ly * st, sunY + lx * st + ly * ct];
  const mk = (s) => [
    rot(-outerRx * 0.92 * s, outerRy * 1.12 * s),
    rot(-outerRx * 0.04 * s, outerRy * 1.54 * s),
    rot(outerRx * 0.72 * s, outerRy * 0.86 * s),
  ];
  const pad = EDGE_MARGIN + 0.04;
  for (let s = 1.0; s >= 0.45; s -= 0.06) {
    const pts = mk(s);
    let ok = true;
    for (let k = 0; k <= 16; k++) {
      const f = k / 16, u = 1 - f;
      const px = u * u * pts[0][0] + 2 * u * f * pts[1][0] + f * f * pts[2][0];
      const py = u * u * pts[0][1] + 2 * u * f * pts[1][1] + f * f * pts[2][1];
      if (sampleDist(edt, px, py) < pad) { ok = false; break; }
    }
    if (ok) return pts;
  }
  return mk(0.5);
}

function groupSolarFamilies(sorted) {
  const byId = new Map(sorted.map((it) => [it.id, it]));
  const rootOf = (it) => {
    let cur = it;
    const seen = new Set([cur.id]);
    while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.parentId)) {
      seen.add(cur.parentId);
      cur = byId.get(cur.parentId);
    }
    return cur.id;
  };
  const families = new Map();
  for (const it of sorted) {
    const rid = rootOf(it);
    if (!families.has(rid)) families.set(rid, { root: byId.get(rid), children: [] });
    if (it.id !== rid) families.get(rid).children.push(it);
  }
  return [...families.values()];
}

export const SOLAR_MAX_RINGS = 6;

function interleaveRingFamilies(fams) {
  const ordered = [];
  const queues = fams.map((fam) => {
    const ch = fam.children.slice().sort((a, b) => (a.it.id < b.it.id ? -1 : 1));
    return [fam.root, ...ch];
  });
  let maxLen = 0;
  for (const q of queues) if (q.length > maxLen) maxLen = q.length;
  for (let slot = 0; slot < maxLen; slot++) {
    for (const q of queues) {
      if (slot < q.length) ordered.push(q[slot]);
    }
  }
  return ordered;
}

function pickStaggeredRingOffset(cnt, prevRings, fallbackOffset) {
  if (!prevRings.length || cnt <= 0) return fallbackOffset;
  const period = (Math.PI * 2) / cnt;
  const angDist = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  let bestOff = fallbackOffset;
  let bestScore = -1;
  const samples = 64;
  for (let s = 0; s < samples; s++) {
    const off = (s / samples) * period;
    let minAdj = Infinity;
    let minPrev2 = Infinity;
    for (let mi = 0; mi < cnt; mi++) {
      const a = off + mi * period;
      for (const pa of prevRings[prevRings.length - 1]) {
        const d = angDist(a, pa);
        if (d < minAdj) minAdj = d;
      }
      if (prevRings.length >= 2) {
        for (const pa of prevRings[prevRings.length - 2]) {
          const d = angDist(a, pa);
          if (d < minPrev2) minPrev2 = d;
        }
      }
    }
    const score = minAdj + (prevRings.length >= 2 ? minPrev2 * 0.35 : 0);
    if (score > bestScore) { bestScore = score; bestOff = off; }
  }
  return bestOff;
}

// Compute strictly per-orbit angular speeds with wide, non-resonant ratios inside (0, 0.2).
function computeOrbitSpeeds(rings, seed) {
  const n = rings.length;
  if (!n) return [];
  if (n === 1) return [0.068];
  const minRx = rings[0].rx;
  const speeds = [];
  // Wide deterministic multipliers so orbits visibly move at distinct, non-resonant tempos.
  const mults = [1.28, 0.56, 1.38, 0.64, 1.18, 0.48];
  for (let k = 0; k < n; k++) {
    const raw = 0.132 * Math.pow(minRx / Math.max(0.2, rings[k].rx), 1.35) * mults[(k + (seed % mults.length)) % mults.length];
    let omega = Math.max(0.012, Math.min(0.185, raw));
    if (k > 0) {
      const prev = speeds[k - 1];
      // Enforce >= 28% speed separation between consecutive orbits.
      if (omega / prev > 0.72 && omega / prev < 1.38) {
        omega = Math.max(0.012, prev * 0.64);
      }
    }
    speeds.push(omega);
  }
  return speeds;
}

function trySolveSolarAtRt(edt, sorted, Rt, key) {
  const h = hashStr('solar|' + key);
  const tilt = -0.26 + ((h % 1000) / 1000) * 0.12;
  const [sunX, sunY] = edt.pole || [0, 0];
  const rawFamilies = groupSolarFamilies(sorted);
  const numRings = Math.min(rawFamilies.length, SOLAR_MAX_RINGS);
  const sunR = solarSunRadiusNorm(rawFamilies.length);
  const radiusById = new Map(
    sorted.map((it) => [it.id, solarPlanetRadiusNorm(it.u, Rt, !!it.isMajor, rawFamilies.length)])
  );
  const maxR = Math.max(...radiusById.values(), SOLAR_MIN_PLANET_NORM);
  const orderedFamilies = rawFamilies
    .map((fam) => ({
      root: { it: fam.root, r: radiusById.get(fam.root.id) },
      children: fam.children.map((ch) => ({ it: ch, r: radiusById.get(ch.id) })),
    }))
    .sort((a, b) => a.root.r - b.root.r || (a.root.it.id < b.root.it.id ? -1 : 1));

  const outerPad = maxR * 1.32 + EDGE_MARGIN + 0.012;
  // Ensure inner ellipse clears the circular sun for the actual innermost family even at ±π/2.
  const innerFamR = Math.max(orderedFamilies[0].root.r, ...orderedFamilies[0].children.map((c) => c.r));
  const innerMinRy = sunR + innerFamR * 1.48 + 0.042;
  const innerMinRx = Math.max(sunR + innerFamR * 1.9 + 0.048, innerMinRy / SOLAR_ORBIT_ASPECT);

  // Binary search largest tilted ellipse around edt.pole that keeps all haloed planets inside silhouette.
  let lo = 0.24, hi = 1.42;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) * 0.5;
    if (minEllipseClearance(edt, sunX, sunY, mid, mid * SOLAR_ORBIT_ASPECT, tilt) >= outerPad) lo = mid;
    else hi = mid;
  }
  const maxRx = lo;
  if (maxRx < innerMinRx) return null;

  // Distribute orbits with natural deterministic variation only inside the slack above a hard collision floor.
  const rings = [];
  const minPairFactor = 1.75;
  const minGapRx = (maxR * 2 * minPairFactor) / SOLAR_ORBIT_ASPECT;
  if (numRings === 1) {
    const rx = Math.min(maxRx, Math.max(innerMinRx, (innerMinRx + maxRx) * 0.62));
    rings.push({ rx, ry: rx * SOLAR_ORBIT_ASPECT });
  } else {
    const totalMinGap = minGapRx * (numRings - 1);
    const startRx = Math.max(innerMinRx, Math.min(maxRx - totalMinGap, maxRx * 0.34));
    const availSpan = Math.max(0, maxRx - startRx);
    const baseGap = Math.min(minGapRx, availSpan / (numRings - 1));
    const slack = Math.max(0, availSpan - baseGap * (numRings - 1));
    const weights = Array.from({ length: numRings - 1 }, (_, k) =>
      0.55 + 1.20 * (0.5 + 0.5 * Math.sin(k * 2.35 + (h % 31) * 0.71))
    );
    const totalW = weights.reduce((a, b) => a + b, 0);
    let rx = startRx;
    for (let k = 0; k < numRings; k++) {
      rings.push({ rx, ry: rx * SOLAR_ORBIT_ASPECT });
      if (k < weights.length) {
        const extra = slack > 0 && totalW > 0 ? slack * (weights[k] / totalW) : 0;
        rx += baseGap + extra;
      }
    }
  }

  // Pack families across shared rings proportionally to circumference when family count exceeds SOLAR_MAX_RINGS.
  const buckets = Array.from({ length: numRings }, () => []);
  if (orderedFamilies.length <= numRings) {
    orderedFamilies.forEach((fam, k) => buckets[k].push(fam));
  } else {
    const ringWeight = rings.map((rg) => rg.rx);
    const totalRW = ringWeight.reduce((a, b) => a + b, 0);
    const targets = ringWeight.map((rw) => Math.max(1, (rw / totalRW) * orderedFamilies.length));
    const load = new Array(numRings).fill(0);
    for (const fam of orderedFamilies) {
      let bestK = 0, bestScore = Infinity;
      for (let k = 0; k < numRings; k++) {
        const score = load[k] / targets[k];
        if (score < bestScore) { bestScore = score; bestK = k; }
      }
      buckets[bestK].push(fam);
      load[bestK] += 1 + fam.children.length * 0.75;
    }
  }

  const basePhase = ((h >>> 8) % 628) / 100;
  const ringSpeeds = computeOrbitSpeeds(rings, h);
  const placed = [];
  const prevRingAngles = [];
  buckets.forEach((fams, k) => {
    const ring = rings[k];
    const omega = ringSpeeds[k];
    const members = interleaveRingFamilies(fams);
    const cnt = Math.max(1, members.length);
    const ringOffset = pickStaggeredRingOffset(cnt, prevRingAngles, basePhase + k * 2.399963229728653);
    const angles = [];
    members.forEach((m, mi) => {
      const ang0 = ringOffset + (mi / cnt) * Math.PI * 2;
      angles.push(ang0);
      placed.push({ id: m.it.id, ring: k, rx: ring.rx, ry: ring.ry, ang0, omega, tilt, sunX, sunY, rNorm: m.r });
    });
    prevRingAngles.push(angles);
  });

  // Light angular relaxation at t=0 to eliminate initial planet overlaps while staying on orbits.
  for (let it = 0; it < 28; it++) {
    let any = false;
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i], b = placed[j];
        const pa = solarOrbitPoint(sunX, sunY, a.rx, a.ry, tilt, a.ang0);
        const pb = solarOrbitPoint(sunX, sunY, b.rx, b.ry, tilt, b.ang0);
        const dx = pb[0] - pa[0], dy = pb[1] - pa[1];
        const dist = Math.hypot(dx, dy);
        const minDist = (a.rNorm + b.rNorm) * 1.38;
        if (dist < minDist) {
          const step = Math.min(0.26, ((minDist - dist) / Math.max(0.2, Math.min(a.rx, b.rx))) * 0.72 + 0.04);
          if (a.ring === b.ring) {
            a.ang0 -= step * 0.65;
            b.ang0 += step * 0.65;
          } else {
            const cross = (pa[0] - sunX) * dy - (pa[1] - sunY) * dx;
            const sgn = cross >= 0 ? 1 : -1;
            a.ang0 -= sgn * step * 0.5;
            b.ang0 += sgn * step * 0.5;
          }
          any = true;
        }
      }
    }
    if (!any) break;
  }

  // Final strict validity check: every planet inside silhouette, clear of sun, zero pairwise overlap at t=0.
  let ok = true;
  for (let i = 0; i < placed.length && ok; i++) {
    const a = placed[i];
    const pa = solarOrbitPoint(sunX, sunY, a.rx, a.ry, tilt, a.ang0);
    if (sampleDist(edt, pa[0], pa[1]) < a.rNorm * 1.05 + EDGE_MARGIN * 0.6) ok = false;
    if (Math.hypot(pa[0] - sunX, pa[1] - sunY) < sunR + a.rNorm * 1.15) ok = false;
    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j];
      const pb = solarOrbitPoint(sunX, sunY, b.rx, b.ry, tilt, b.ang0);
      if (Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) < (a.rNorm + b.rNorm) * 1.08) ok = false;
    }
  }
  const orbits = new Map();
  for (const p of placed) orbits.set(p.id, p);
  const comet = clampCometInside(edt, sunX, sunY, maxRx, maxRx * SOLAR_ORBIT_ASPECT, tilt);
  return { Rt, sunX, sunY, sunR, tilt, rings, comet, orbits, ok };
}

export function solveSolarOrbits({ edt, items, key = '', Rt = 480 }) {
  const [sunX, sunY] = edt.pole || [0, 0];
  if (!items.length) {
    return { Rt: Math.round(Rt), sunX, sunY, sunR: SOLAR_SUN_R, tilt: -0.22, rings: [], comet: null, orbits: new Map(), ok: true };
  }
  const sorted = items.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let curRt = Rt;
  let fallback = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = trySolveSolarAtRt(edt, sorted, curRt, key);
    if (res) {
      fallback = res;
      if (res.ok) return { ...res, Rt: Math.round(curRt) };
    }
    curRt *= 1.14;
  }
  if (fallback) return { ...fallback, Rt: Math.round(fallback.Rt) };
  // Minimal safe orbit fallback on degenerate silhouettes.
  const orbits = new Map();
  const tilt = -0.22;
  const rx = 0.56, ry = rx * SOLAR_ORBIT_ASPECT;
  sorted.forEach((it, i) => {
    const ang0 = (i / sorted.length) * Math.PI * 2;
    orbits.set(it.id, { id: it.id, ring: 0, rx, ry, ang0, omega: 0.05, tilt, sunX, sunY, rNorm: solarPlanetRadiusNorm(it.u, curRt, !!it.isMajor) });
  });
  return { Rt: Math.round(curRt), sunX, sunY, sunR: SOLAR_SUN_R, tilt, rings: [{ rx, ry }], comet: clampCometInside(edt, sunX, sunY, rx, ry, tilt), orbits, ok: false };
}

// Pure deterministic cluster layout solver (no DOM) shared by canvas.js and unit tests.
const GOLDEN_ANGLE = 2.399963229728653;

export const CLUSTER_GAP = 140;
export const STAIN_HALF_FACTOR = 1.55;
export const LABEL_TOP_FACTOR = 1.72;

export const clusterRadius = (c) => Math.max(0, c.Rt || c.R || 120);
export const clusterEnvelope = (c) => clusterRadius(c) * STAIN_HALF_FACTOR;
export const minPairDist = (a, b, gap = CLUSTER_GAP) => clusterEnvelope(a) + clusterEnvelope(b) + gap;

const posOf = (c) => [
  Number.isFinite(c.tx) ? c.tx : (Number.isFinite(c.x) ? c.x : 0),
  Number.isFinite(c.ty) ? c.ty : (Number.isFinite(c.y) ? c.y : 0),
];

const compareKeys = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

export function findOverlaps(clusters, gap = CLUSTER_GAP, tol = 0.5) {
  const hits = [];
  for (let i = 0; i < clusters.length; i++) {
    const a = clusters[i], [ax, ay] = posOf(a);
    for (let j = i + 1; j < clusters.length; j++) {
      const b = clusters[j], [bx, by] = posOf(b);
      const min = minPairDist(a, b, gap);
      const d = Math.hypot(bx - ax, by - ay);
      if (d < min - tol) hits.push({ a: a.key, b: b.key, d, min, overlap: min - d });
    }
  }
  return hits;
}

export function placeNewCluster(c, others, gap = CLUSTER_GAP) {
  if (!others.length) return [0, 0];
  const env = clusterEnvelope(c);
  const placed = others.map((o) => {
    const [x, y] = posOf(o);
    return { x, y, env: clusterEnvelope(o) };
  });
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  let minEnv = env;
  for (const o of placed) {
    x0 = Math.min(x0, o.x - o.env);
    x1 = Math.max(x1, o.x + o.env);
    y0 = Math.min(y0, o.y - o.env);
    y1 = Math.max(y1, o.y + o.env);
    if (o.env < minEnv) minEnv = o.env;
  }
  // Center the search on the existing layout bounds so new clusters expand evenly as on an infinite plane.
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  let maxReach = 0;
  for (const o of placed) {
    maxReach = Math.max(maxReach, Math.hypot(o.x - cx, o.y - cy) + o.env);
  }
  const fits = (px, py) => {
    for (const o of placed) {
      const min = o.env + env + gap;
      const dx = px - o.x, dy = py - o.y;
      if (dx * dx + dy * dy < min * min) return false;
    }
    return true;
  };
  const fineStep = Math.max(86, Math.min(480, minEnv * 0.35));
  for (let t = 0; t < 12000; t++) {
    const ang = t * GOLDEN_ANGLE;
    const rad = t === 0 ? 0 : Math.sqrt(t) * fineStep;
    const px = cx + Math.cos(ang) * rad * 1.28;
    const py = cy + Math.sin(ang) * rad * 0.94;
    if (fits(px, py)) return [Math.round(px * 10) / 10, Math.round(py * 10) / 10];
  }
  // Continue outward on an expanding golden-angle spiral so large layouts never collapse onto one axis.
  const startRad = Math.sqrt(12000) * fineStep;
  const maxRad = maxReach + env * 4 + gap * 4 + 2400;
  const stepArea = Math.max(fineStep * fineStep, Math.max(0, maxRad * maxRad - startRad * startRad) / 16000);
  const startT = Math.ceil((startRad * startRad) / stepArea);
  const stepScale = Math.sqrt(stepArea);
  for (let t = startT; t < startT + 16000; t++) {
    const ang = t * GOLDEN_ANGLE;
    const rad = Math.sqrt(t) * stepScale;
    if (rad > maxRad) break;
    const px = cx + Math.cos(ang) * rad * 1.28;
    const py = cy + Math.sin(ang) * rad * 0.94;
    if (fits(px, py)) return [Math.round(px * 10) / 10, Math.round(py * 10) / 10];
  }
  const ring = maxReach + env + gap + 64;
  const fallAng = others.length * GOLDEN_ANGLE;
  return [
    Math.round((cx + Math.cos(fallAng) * ring * 1.28) * 10) / 10,
    Math.round((cy + Math.sin(fallAng) * ring * 0.94) * 10) / 10,
  ];
}

export function resolveOverlaps(clusters, gap = CLUSTER_GAP, maxIter = 200) {
  const list = clusters.slice().sort(compareKeys);
  const n = list.length;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const env = new Float64Array(n);
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const [px, py] = posOf(list[i]);
    xs[i] = px;
    ys[i] = py;
    env[i] = clusterEnvelope(list[i]);
    w[i] = list[i].anchored ? 0.35 : 1;
  }

  let iterations = 0;
  let maxOverlap = 0;
  for (let it = 0; it < maxIter; it++) {
    iterations = it + 1;
    maxOverlap = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = xs[j] - xs[i];
        let dy = ys[j] - ys[i];
        let d = Math.hypot(dx, dy);
        const min = env[i] + env[j] + gap;
        if (d >= min) continue;
        const ov = min - d;
        if (ov > maxOverlap) maxOverlap = ov;
        if (d < 1e-3) {
          const ang = (i * 37 + j * 13 + 1) * GOLDEN_ANGLE;
          dx = Math.cos(ang);
          dy = Math.sin(ang);
          d = 1;
        }
        const nx = dx / d;
        const ny = dy / d;
        const wi = w[i], wj = w[j], ws = wi + wj || 1;
        // Push slightly past the exact minimum on non-final iterations to speed convergence.
        const push = ov;
        xs[i] -= nx * push * (wi / ws);
        ys[i] -= ny * push * (wi / ws);
        xs[j] += nx * push * (wj / ws);
        ys[j] += ny * push * (wj / ws);
      }
    }
    if (maxOverlap < 0.5) break;
  }

  let moved = false;
  for (let i = 0; i < n; i++) {
    const c = list[i];
    const rx = Math.round(xs[i] * 10) / 10;
    const ry = Math.round(ys[i] * 10) / 10;
    if (Math.abs((c.tx ?? c.x ?? 0) - rx) > 0.5 || Math.abs((c.ty ?? c.y ?? 0) - ry) > 0.5) moved = true;
    c.tx = rx;
    c.ty = ry;
    if (!c.placed) {
      c.x = rx;
      c.y = ry;
      c.placed = true;
    }
  }
  return { moved, iterations, maxOverlap };
}

// Gently slides isolated clusters straight toward their nearest neighbor without overlapping
// any other cluster or disturbing clusters that are already snug near `gap`.
export function compactClusters(clusters, gap = CLUSTER_GAP, opts = {}) {
  const n = clusters.length;
  if (n < 2) return { moved: false, iterations: 0, maxShift: 0 };
  const maxIter = opts.maxIter ?? 8;
  const minSlack = opts.minSlack ?? gap * 0.5;
  const list = clusters.slice().sort(compareKeys);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const env = new Float64Array(n);
  const anchored = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const [px, py] = posOf(list[i]);
    xs[i] = px;
    ys[i] = py;
    env[i] = clusterEnvelope(list[i]);
    anchored[i] = list[i].anchored ? 1 : 0;
  }

  let iterations = 0;
  let totalMoved = false;
  let maxShift = 0;

  for (let it = 0; it < maxIter; it++) {
    iterations = it + 1;
    let iterMoved = false;
    // Compute nearest neighbor & slack for each cluster in deterministic order.
    const candidates = [];
    for (let i = 0; i < n; i++) {
      let bestJ = -1;
      let bestSlack = Infinity;
      let bestD = Infinity;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const d = Math.hypot(xs[j] - xs[i], ys[j] - ys[i]);
        const slack = d - (env[i] + env[j] + gap);
        if (slack < bestSlack - 1e-6 || (Math.abs(slack - bestSlack) <= 1e-6 && j < bestJ)) {
          bestSlack = slack;
          bestD = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0 && bestSlack > minSlack && bestD > 1e-3) {
        candidates.push({ i, j: bestJ, slack: bestSlack, d: bestD });
      }
    }
    if (!candidates.length) break;
    // Compact unanchored clusters before anchored ones; largest isolation first.
    candidates.sort((a, b) => (anchored[a.i] - anchored[b.i]) || (b.slack - a.slack) || (a.i - b.i));

    for (const { i } of candidates) {
      let bestJ = -1;
      let bestSlack = Infinity;
      let bestDx = 0;
      let bestDy = 0;
      let bestD = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const dx = xs[j] - xs[i];
        const dy = ys[j] - ys[i];
        const d = Math.hypot(dx, dy);
        const slack = d - (env[i] + env[j] + gap);
        if (slack < bestSlack - 1e-6 || (Math.abs(slack - bestSlack) <= 1e-6 && j < bestJ)) {
          bestSlack = slack;
          bestDx = dx;
          bestDy = dy;
          bestD = d;
          bestJ = j;
        }
      }
      if (bestJ < 0 || bestSlack <= minSlack || bestD <= 1e-3) continue;
      const nx = bestDx / bestD;
      const ny = bestDy / bestD;
      let step = bestSlack;
      // Exact ray-circle clamp against every other cluster to guarantee zero overlaps.
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const dx = xs[k] - xs[i];
        const dy = ys[k] - ys[i];
        const proj = dx * nx + dy * ny;
        if (proj <= 0) continue;
        const min = env[i] + env[k] + gap;
        const perpSq = dx * dx + dy * dy - proj * proj;
        if (perpSq >= min * min) continue;
        const hit = proj - Math.sqrt(Math.max(0, min * min - perpSq));
        if (hit < step) step = Math.max(0, hit);
      }
      if (step <= 0.5) continue;
      xs[i] += nx * step;
      ys[i] += ny * step;
      iterMoved = true;
      totalMoved = true;
      if (step > maxShift) maxShift = step;
    }
    if (!iterMoved) break;
  }

  for (let i = 0; i < n; i++) {
    const c = list[i];
    const rx = Math.round(xs[i] * 10) / 10;
    const ry = Math.round(ys[i] * 10) / 10;
    if (Math.abs((c.tx ?? c.x ?? 0) - rx) > 0.5 || Math.abs((c.ty ?? c.y ?? 0) - ry) > 0.5) {
      c.tx = rx;
      c.ty = ry;
      if (!c.placed) {
        c.x = rx;
        c.y = ry;
        c.placed = true;
      }
    }
  }
  return { moved: totalMoved, iterations, maxShift };
}

export function computeBounds(clusters, pad = CLUSTER_GAP * 0.55, useTarget = false) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let any = false;
  for (const c of clusters) {
    any = true;
    const r = Math.max(c.R || 0, c.Rt || 0, 120);
    const ex = r * STAIN_HALF_FACTOR;
    const top = r * LABEL_TOP_FACTOR;
    const bot = r * STAIN_HALF_FACTOR;
    const cx = useTarget ? (Number.isFinite(c.tx) ? c.tx : (c.x || 0)) : (Number.isFinite(c.x) ? c.x : (c.tx || 0));
    const cy = useTarget ? (Number.isFinite(c.ty) ? c.ty : (c.y || 0)) : (Number.isFinite(c.y) ? c.y : (c.ty || 0));
    x0 = Math.min(x0, cx - ex - pad);
    x1 = Math.max(x1, cx + ex + pad);
    y0 = Math.min(y0, cy - top - pad);
    y1 = Math.max(y1, cy + bot + pad);
  }
  return any ? [x0, y0, x1, y1] : [-300, -200, 300, 200];
}

export function buildSilhouetteProfile(alpha, N, size = 3.0, alphaThr = 44) {
  const cell = size / N;
  const topY = new Float32Array(N);
  topY.fill(NaN);
  let minTopY = Infinity;
  let maxBotY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  for (let x = 0; x < N; x++) {
    const px = (x + 0.5) * cell - size / 2;
    for (let y = 0; y < N; y++) {
      if (alpha[y * N + x] < alphaThr) continue;
      const py = (y + 0.5) * cell - size / 2;
      if (Number.isNaN(topY[x])) topY[x] = py;
      if (py < minTopY) minTopY = py;
      if (py > maxBotY) maxBotY = py;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
    }
  }
  if (!Number.isFinite(minTopY)) {
    return { N, size, cell, topY, minTopY: -0.9, maxBotY: 0.9, minX: -0.9, maxX: 0.9, upperX: 0 };
  }
  const height = Math.max(cell, maxBotY - minTopY);
  const bandBottom = minTopY + height * 0.35;
  let sumX = 0;
  let count = 0;
  for (let x = 0; x < N; x++) {
    const ty = topY[x];
    if (Number.isNaN(ty) || ty > bandBottom) continue;
    sumX += (x + 0.5) * cell - size / 2;
    count++;
  }
  const rawUpperX = count ? sumX / count : (minX + maxX) * 0.5;
  const upperX = Math.max(minX * 0.65, Math.min(maxX * 0.65, rawUpperX));
  return { N, size, cell, topY, minTopY, maxBotY, minX, maxX, upperX };
}

export function computeLabelAnchor({ profile, cx, cy, R, labelW, fs, subFs, zoom }) {
  const z = Math.max(0.002, zoom || 1);
  const rad = Math.max(1, R || 120);
  const lx = profile ? cx + profile.upperX * rad : cx;
  let edgeYNorm = profile ? profile.minTopY : -0.92;
  if (profile) {
    const padX = Math.max(labelW * 0.08, rad * 0.035);
    const localX0 = (lx - cx - labelW * 0.5 - padX) / rad;
    const localX1 = (lx - cx + labelW * 0.5 + padX) / rad;
    const g0 = Math.max(0, Math.floor((localX0 + profile.size / 2) / profile.cell));
    const g1 = Math.min(profile.N - 1, Math.ceil((localX1 + profile.size / 2) / profile.cell));
    let best = Infinity;
    for (let x = g0; x <= g1; x++) {
      const ty = profile.topY[x];
      if (!Number.isNaN(ty) && ty < best) best = ty;
    }
    if (Number.isFinite(best)) edgeYNorm = best;
  }
  // Account for stainFor's soft blur feather (~0.03*R) and breathing scale (1.012) so labels never touch the visual rim.
  const visualEdgeYNorm = edgeYNorm - 0.032;
  const gap = Math.max(rad * 0.014, Math.min(rad * 0.085, 9 / z));
  const subBottom = subFs ? fs * 0.86 + subFs * 0.58 : fs * 0.5;
  const ly = cy + visualEdgeYNorm * rad - gap - subBottom;
  return { lx, ly, gap, edgeYNorm: visualEdgeYNorm };
}

export function resolveLabelCollisions(labels, zoom = 1) {
  if (!Array.isArray(labels) || labels.length < 2) return labels;
  const z = Math.max(0.002, zoom || 1);
  const padX = 10 / z;
  const padY = 6 / z;
  // Sort bottom-to-top so lower clusters keep their exact hug while upper colliding labels lift slightly clear.
  const order = labels.map((l, i) => ({ l, i })).sort((a, b) => b.l.ly - a.l.ly || a.l.lx - b.l.lx);
  const placed = [];
  for (const { l } of order) {
    const hw = (l.labelW || 0) * 0.5 + padX;
    const topOff = (l.fs || 12) * 0.62;
    const botOff = l.subFs ? (l.fs || 12) * 0.86 + l.subFs * 0.62 : (l.fs || 12) * 0.5;
    for (let pass = 0; pass < 6; pass++) {
      let shifted = false;
      for (const p of placed) {
        if (Math.abs(l.lx - p.lx) >= hw + p.hw) continue;
        const topA = l.ly - topOff;
        const botA = l.ly + botOff;
        const topB = p.ly - p.topOff;
        const botB = p.ly + p.botOff;
        if (botA + padY > topB && topA < botB + padY) {
          l.ly = topB - padY - botOff;
          shifted = true;
        }
      }
      if (!shifted) break;
    }
    placed.push({ lx: l.lx, ly: l.ly, hw, topOff, botOff });
  }
  return labels;
}

export function computeCenterBounds(clusters) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let any = false;
  for (const c of clusters) {
    any = true;
    const cx = Number.isFinite(c.x) ? c.x : (c.tx || 0);
    const cy = Number.isFinite(c.y) ? c.y : (c.ty || 0);
    x0 = Math.min(x0, cx);
    x1 = Math.max(x1, cx);
    y0 = Math.min(y0, cy);
    y1 = Math.max(y1, cy);
  }
  return any ? [x0, y0, x1, y1] : [0, 0, 0, 0];
}

export function clampCameraCenter(cx, cy, centerBounds) {
  const [x0, y0, x1, y1] = centerBounds;
  return [
    Math.max(x0, Math.min(x1, cx)),
    Math.max(y0, Math.min(y1, cy)),
  ];
}

export const ABS_MIN_ZOOM = 0.002;
export const MAX_FIT_ZOOM = 1.6;
export const MAX_ZOOM = 14;

export function computeFitZoom(worldBounds, viewW, viewH, minZoom = ABS_MIN_ZOOM, maxZoom = MAX_FIT_ZOOM) {
  const [x0, y0, x1, y1] = worldBounds;
  const vw = Math.max(120, viewW || 0);
  const vh = Math.max(120, viewH || 0);
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  return Math.max(minZoom, Math.min(maxZoom, Math.min(vw / w, vh / h)));
}

export function computeCanvasBounds(clusters, worldBounds, viewW, viewH, pad = CLUSTER_GAP * 0.55) {
  const [x0, y0, x1, y1] = worldBounds;
  const vw = Math.max(120, viewW || 0);
  const vh = Math.max(120, viewH || 0);
  const wbW = Math.max(1, x1 - x0);
  const wbH = Math.max(1, y1 - y0);
  const marginX = Math.max(120, wbW * 0.08);
  const marginY = Math.max(120, wbH * 0.08);
  let bx0 = x0 - marginX;
  let by0 = y0 - marginY;
  let bx1 = x1 + marginX;
  let by1 = y1 + marginY;

  // Ensure every individual cluster's focused viewport fits inside the canvas bounds so corner clusters always center cleanly.
  const list = Array.isArray(clusters) ? clusters : [...(clusters || [])];
  for (const c of list) {
    const r = Math.max(c.R || 0, c.Rt || 0, 120);
    const cx = Number.isFinite(c.x) ? c.x : (c.tx || 0);
    const cy = Number.isFinite(c.y) ? c.y : (c.ty || 0);
    const cw = r * STAIN_HALF_FACTOR * 2 + pad * 2;
    const ch = r * (LABEL_TOP_FACTOR + STAIN_HALF_FACTOR) + pad * 2;
    const zf = computeFitZoom([0, 0, cw, ch], vw, vh);
    const halfW = Math.min(vw / (2 * zf), Math.max(cw * 0.5 + marginX, r * 2.85));
    const halfH = Math.min(vh / (2 * zf), Math.max(ch * 0.5 + marginY, r * 2.85));
    const fcy = cy - r * (LABEL_TOP_FACTOR - STAIN_HALF_FACTOR) * 0.5;
    bx0 = Math.min(bx0, cx - halfW);
    bx1 = Math.max(bx1, cx + halfW);
    by0 = Math.min(by0, fcy - halfH);
    by1 = Math.max(by1, fcy + halfH);
  }

  const baseBounds = [bx0, by0, bx1, by1];
  const minZoom = computeFitZoom(baseBounds, vw, vh);
  const cmx = (bx0 + bx1) * 0.5;
  const cmy = (by0 + by1) * 0.5;
  const visW = vw / minZoom;
  const visH = vh / minZoom;
  // panBounds is the exact world rectangle visible on screen at minZoom: zooming in can always pan smoothly to these exact 4 edges.
  const panBounds = [cmx - visW * 0.5, cmy - visH * 0.5, cmx + visW * 0.5, cmy + visH * 0.5];
  return { baseBounds, panBounds, minZoom };
}

export function clampCameraViewport(cx, cy, worldBounds, viewW, viewH, zoom, centerBounds = null) {
  const [x0, y0, x1, y1] = worldBounds;
  const z = Math.max(0.001, zoom || 1);
  const halfW = Math.max(0, viewW) / (2 * z);
  const halfH = Math.max(0, viewH) / (2 * z);
  const ax = x0 + halfW;
  const bx = x1 - halfW;
  const ay = y0 + halfH;
  const by = y1 - halfH;
  if (centerBounds) {
    const [cb0, cb1, cb2, cb3] = centerBounds;
    const minCx = Math.min(cb0, bx > ax ? ax : cb0);
    const maxCx = Math.max(cb2, bx > ax ? bx : cb2);
    const minCy = Math.min(cb1, by > ay ? ay : cb1);
    const maxCy = Math.max(cb3, by > ay ? by : cb3);
    return [
      Math.max(minCx, Math.min(maxCx, cx)),
      Math.max(minCy, Math.min(maxCy, cy)),
    ];
  }
  const nx = ax <= bx ? Math.max(ax, Math.min(bx, cx)) : (x0 + x1) * 0.5;
  const ny = ay <= by ? Math.max(ay, Math.min(by, cy)) : (y0 + y1) * 0.5;
  return [nx, ny];
}

export const STYLE_PREFIX = 'style1:';
export const CLUSTER_TONE_SHIFT_MAX = 0.05;

export function clusterToneShift(key, maxShift = CLUSTER_TONE_SHIFT_MAX) {
  let h = 2166136261;
  const s = String(key || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  const u = ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  return (u * 2 - 1) * maxShift;
}

export function assignClusterStyles(clusters, saved = {}, isTemp = () => false) {
  let nextSeq = 0;
  for (const [k, v] of Object.entries(saved)) {
    if (!k.startsWith(STYLE_PREFIX) || !Array.isArray(v)) continue;
    if (Number.isFinite(v[1]) && v[1] >= 0) nextSeq = Math.max(nextSeq, Math.floor(v[1]) + 1);
  }
  let changed = false;
  const fresh = [];
  for (const c of clusters) {
    if (Number.isInteger(c.style) && c.style >= 0 && c.style <= 3) {
      if (Number.isFinite(c.styleSeq)) nextSeq = Math.max(nextSeq, Math.floor(c.styleSeq) + 1);
      continue;
    }
    const q = !isTemp(c.key) && saved[STYLE_PREFIX + c.key];
    if (Array.isArray(q) && Number.isFinite(q[0])) {
      c.style = ((Math.round(q[0]) % 4) + 4) % 4;
      c.styleSeq = Number.isFinite(q[1]) && q[1] >= 0 ? Math.floor(q[1]) : nextSeq++;
      nextSeq = Math.max(nextSeq, c.styleSeq + 1);
      c.w = [0, 1, 2, 3].map((j) => (j === c.style ? 1 : 0));
      continue;
    }
    fresh.push(c);
  }
  fresh.sort((a, b) => (a.firstSeen || 0) - (b.firstSeen || 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const c of fresh) {
    c.styleSeq = nextSeq++;
    c.style = c.styleSeq % 4;
    c.w = [0, 1, 2, 3].map((j) => (j === c.style ? 1 : 0));
    if (!isTemp(c.key)) changed = true;
  }
  return changed;
}

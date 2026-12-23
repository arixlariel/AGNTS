// Colocación determinista de los proyectos, sitio de sus nombres y límites de la cámara. Sin DOM: lo usan canvas.js y los tests.
import { GOLDEN_ANGLE, clamp, hashStr, lerp, smoothstep } from './math-art.js';

export const CLUSTER_GAP = 140;
export const STAIN_HALF_FACTOR = 1.55; // la mancha nunca pasa de 1,55 radios de su centro
const NAME_ROOM = 0.27;                // lo que ocupa el nombre encima de la mancha, en radios
const AIR = 0.35, CLOSE = 0.06;        // aire alrededor de un proyecto, en radios: en el lienzo entero y al centrarlo
const ROUND = { minX: -1.2, maxX: 1.2, minTopY: -1.2, maxBotY: 1.2 }; // mientras no se sabe su silueta
const EDGE_PAD = CLUSTER_GAP * 0.55;

const finite = (a, b) => (Number.isFinite(a) ? a : Number.isFinite(b) ? b : 0);
const targetPos = (c) => [finite(c.tx, c.x), finite(c.ty, c.y)];
const currentPos = (c) => [finite(c.x, c.tx), finite(c.y, c.ty)];
const envelope = (c) => (c.Rt || c.R || 120) * STAIN_HALF_FACTOR;
const visibleRadius = (c) => Math.max(c.R || 0, c.Rt || 0, 120);
const round1 = (v) => Math.round(v * 10) / 10;
const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/* ───── sitio de cada proyecto ───── */

// Primer hueco libre en una espiral áurea desde el centro de lo ya colocado: crece por igual hacia todos lados
export function placeNewCluster(c, others) {
  if (!others.length) return [0, 0];
  const env = envelope(c);
  const placed = others.map((o) => { const [x, y] = targetPos(o); return { x, y, env: envelope(o) }; });
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, minEnv = env;
  for (const o of placed) {
    x0 = Math.min(x0, o.x - o.env); x1 = Math.max(x1, o.x + o.env);
    y0 = Math.min(y0, o.y - o.env); y1 = Math.max(y1, o.y + o.env);
    minEnv = Math.min(minEnv, o.env);
  }
  const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
  const reach = Math.max(...placed.map((o) => Math.hypot(o.x - cx, o.y - cy) + o.env));
  const at = (ang, rad) => [cx + Math.cos(ang) * rad * 1.28, cy + Math.sin(ang) * rad * 0.94];
  const fits = ([px, py]) => placed.every((o) => (px - o.x) ** 2 + (py - o.y) ** 2 >= (o.env + env + CLUSTER_GAP) ** 2);
  const search = (from, to, step, maxRad = Infinity) => {
    for (let t = from; t < to; t++) {
      const rad = Math.sqrt(t) * step;
      if (rad > maxRad) return null;
      const p = at(t * GOLDEN_ANGLE, rad);
      if (fits(p)) return p.map(round1);
    }
    return null;
  };
  const FINE = 12000, COARSE = 16000;
  const step = clamp(minEnv * 0.35, 86, 480), start = Math.sqrt(FINE) * step;
  const maxRad = reach + env * 4 + CLUSTER_GAP * 4 + 2400;
  const area = Math.max(step * step, Math.max(0, maxRad * maxRad - start * start) / COARSE);
  const t0 = Math.ceil((start * start) / area);
  return search(0, FINE, step)
    || search(t0, t0 + COARSE, Math.sqrt(area), maxRad)
    || at(others.length * GOLDEN_ANGLE, reach + env + CLUSTER_GAP + 64).map(round1);
}

function solverState(clusters) {
  const list = clusters.slice().sort(byKey);
  const pos = list.map(targetPos);
  return { list, xs: Float64Array.from(pos, (p) => p[0]), ys: Float64Array.from(pos, (p) => p[1]), env: Float64Array.from(list, envelope) };
}

function commit({ list, xs, ys }) {
  let moved = false;
  list.forEach((c, i) => {
    const [ox, oy] = targetPos(c), x = round1(xs[i]), y = round1(ys[i]);
    if (Math.abs(ox - x) > 0.5 || Math.abs(oy - y) > 0.5) moved = true;
    c.tx = x; c.ty = y;
    if (!c.placed) { c.x = x; c.y = y; c.placed = true; }
  });
  return moved;
}

// Empuja los proyectos que se pisan hasta que quepan. Los que ya tenían sitio guardado ceden menos. Devuelve si algo se movió.
export function resolveOverlaps(clusters) {
  const st = solverState(clusters), { list, xs, ys, env } = st, n = list.length;
  const weight = list.map((c) => (c.anchored ? 0.35 : 1));
  for (let it = 0; it < 200; it++) {
    let worst = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let dx = xs[j] - xs[i], dy = ys[j] - ys[i], d = Math.hypot(dx, dy);
      const min = env[i] + env[j] + CLUSTER_GAP;
      if (d >= min) continue;
      const push = min - d;
      worst = Math.max(worst, push);
      if (d < 1e-3) { // justo uno encima del otro: se separan en una dirección cualquiera, pero siempre la misma
        const ang = (i * 37 + j * 13 + 1) * GOLDEN_ANGLE;
        dx = Math.cos(ang); dy = Math.sin(ang); d = 1;
      }
      const nx = dx / d, ny = dy / d, sum = weight[i] + weight[j];
      xs[i] -= nx * push * (weight[i] / sum); ys[i] -= ny * push * (weight[i] / sum);
      xs[j] += nx * push * (weight[j] / sum); ys[j] += ny * push * (weight[j] / sum);
    }
    if (worst < 0.5) break;
  }
  return commit(st);
}

// Acerca los proyectos aislados a su vecino más próximo, sin pisar a nadie ni mover los que ya están a su distancia
export function compactClusters(clusters) {
  const n = clusters.length;
  if (n < 2) return false;
  const st = solverState(clusters), { list, xs, ys, env } = st, minSlack = CLUSTER_GAP * 0.5;
  const nearest = (i) => {
    let j = -1, slack = Infinity;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const s = Math.hypot(xs[k] - xs[i], ys[k] - ys[i]) - (env[i] + env[k] + CLUSTER_GAP);
      if (s < slack - 1e-6) { slack = s; j = k; }
    }
    return { i, j, slack };
  };
  const isolated = (q) => q.slack > minSlack && Math.hypot(xs[q.j] - xs[q.i], ys[q.j] - ys[q.i]) > 1e-3;
  let moved = false;
  for (let it = 0; it < 8; it++) {
    // primero los que no tienen sitio guardado y, entre ellos, los más alejados
    const queue = list.map((_, i) => nearest(i)).filter(isolated)
      .sort((a, b) => (!!list[a.i].anchored - !!list[b.i].anchored) || (b.slack - a.slack) || (a.i - b.i));
    let any = false;
    for (const { i } of queue) {
      const q = nearest(i);
      if (!isolated(q)) continue;
      const dx = xs[q.j] - xs[i], dy = ys[q.j] - ys[i], d = Math.hypot(dx, dy), nx = dx / d, ny = dy / d;
      let step = q.slack;
      for (let k = 0; k < n; k++) { // hasta tocar al primero que haya en el camino
        if (k === i) continue;
        const ex = xs[k] - xs[i], ey = ys[k] - ys[i], proj = ex * nx + ey * ny;
        if (proj <= 0) continue;
        const min = env[i] + env[k] + CLUSTER_GAP, perp2 = ex * ex + ey * ey - proj * proj;
        if (perp2 < min * min) step = Math.min(step, Math.max(0, proj - Math.sqrt(Math.max(0, min * min - perp2))));
      }
      if (step <= 0.5) continue;
      xs[i] += nx * step; ys[i] += ny * step;
      any = moved = true;
    }
    if (!any) break;
  }
  commit(st);
  return moved;
}

/* ───── nombre del proyecto, pegado al borde de su mancha ───── */

export function buildSilhouetteProfile(alpha, N, size = 3.0, alphaThr = 44) {
  const cell = size / N, topY = new Float32Array(N).fill(NaN);
  let minTopY = Infinity, maxBotY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (let x = 0; x < N; x++) {
    const px = (x + 0.5) * cell - size / 2;
    for (let y = 0; y < N; y++) {
      if (alpha[y * N + x] < alphaThr) continue;
      const py = (y + 0.5) * cell - size / 2;
      if (Number.isNaN(topY[x])) topY[x] = py;
      minTopY = Math.min(minTopY, py); maxBotY = Math.max(maxBotY, py);
      minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    }
  }
  if (!Number.isFinite(minTopY)) return { N, size, cell, topY, minTopY: -0.9, maxBotY: 0.9, minX: -0.9, maxX: 0.9, upperX: 0 };
  // el nombre se centra sobre el lóbulo de arriba, no sobre la mancha entera
  const bandBottom = minTopY + Math.max(cell, maxBotY - minTopY) * 0.35;
  let sum = 0, count = 0;
  for (let x = 0; x < N; x++) {
    if (Number.isNaN(topY[x]) || topY[x] > bandBottom) continue;
    sum += (x + 0.5) * cell - size / 2; count++;
  }
  const upperX = clamp(count ? sum / count : (minX + maxX) * 0.5, minX * 0.65, maxX * 0.65);
  return { N, size, cell, topY, minTopY, maxBotY, minX, maxX, upperX };
}

export function computeLabelAnchor({ profile, cx, cy, R, labelW, fs, zoom }) {
  const z = Math.max(0.002, zoom || 1), rad = Math.max(1, R || 120);
  const lx = profile ? cx + profile.upperX * rad : cx;
  let edge = profile ? profile.minTopY : -0.92;
  if (profile) {
    const half = labelW * 0.5 + Math.max(labelW * 0.08, rad * 0.035), mid = lx - cx;
    const g0 = Math.max(0, Math.floor(((mid - half) / rad + profile.size / 2) / profile.cell));
    const g1 = Math.min(profile.N - 1, Math.ceil(((mid + half) / rad + profile.size / 2) / profile.cell));
    let best = Infinity;
    for (let x = g0; x <= g1; x++) if (profile.topY[x] < best) best = profile.topY[x];
    if (Number.isFinite(best)) edge = best;
  }
  const edgeYNorm = edge - 0.032; // el difuminado y la respiración de la mancha rebasan su contorno
  const gap = Math.max(rad * 0.014, Math.min(rad * 0.085, 9 / z));
  return { lx, ly: cy + edgeYNorm * rad - gap - fs * 0.5, edgeYNorm };
}

// Si dos nombres chocan sube el de arriba; el de abajo sigue pegado a su mancha
export function resolveLabelCollisions(labels, zoom = 1) {
  const z = Math.max(0.002, zoom || 1), padX = 10 / z, padY = 6 / z, placed = [];
  for (const l of labels.slice().sort((a, b) => b.ly - a.ly || a.lx - b.lx)) {
    const hw = l.labelW * 0.5 + padX, up = l.fs * 0.62, down = l.fs * 0.5;
    for (let pass = 0; pass < 6; pass++) {
      let shifted = false;
      for (const p of placed) {
        if (Math.abs(l.lx - p.lx) >= hw + p.hw) continue;
        if (l.ly + down + padY > p.top && l.ly - up < p.bottom + padY) { l.ly = p.top - padY - down; shifted = true; }
      }
      if (!shifted) break;
    }
    placed.push({ lx: l.lx, hw, top: l.ly - up, bottom: l.ly + down });
  }
  return labels;
}

/* ───── cámara ───── */

export const ABS_MIN_ZOOM = 0.002;
export const MAX_ZOOM = 14;
const MAX_FIT_ZOOM = 1.6;

// Rectángulo que ocupan de verdad los proyectos, con su silueta y su nombre, y el mismo aire por los cuatro lados
export function computeBounds(clusters, useTarget = false, air = AIR, pad = EDGE_PAD) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of clusters) {
    const r = visibleRadius(c), side = r * air + pad, [cx, cy] = useTarget ? targetPos(c) : currentPos(c), p = c.profile || ROUND;
    x0 = Math.min(x0, cx + p.minX * r - side); x1 = Math.max(x1, cx + p.maxX * r + side);
    y0 = Math.min(y0, cy + (p.minTopY - NAME_ROOM) * r - side); y1 = Math.max(y1, cy + p.maxBotY * r + side);
  }
  return x0 < Infinity ? [x0, y0, x1, y1] : [-300, -200, 300, 200];
}
/** Encuadre de un proyecto: él solo, casi a pantalla completa. */
export const computeFrame = (c) => computeBounds([c], true, CLOSE, 0);
/** Rectángulo con el centro de todos los encuadres, y el de `aim`: a cualquiera de sus puntos se puede llevar la cámara. */
export function computeReach(clusters, aim = null) {
  const at = [...clusters].map((c) => { const [x0, y0, x1, y1] = computeFrame(c); return [(x0 + x1) / 2, (y0 + y1) / 2]; });
  if (aim) at.push(aim);
  if (!at.length) return null;
  const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function computeFitZoom([x0, y0, x1, y1], viewW, viewH) {
  const z = Math.min(Math.max(120, viewW || 0) / Math.max(1, x1 - x0), Math.max(120, viewH || 0) / Math.max(1, y1 - y0));
  return clamp(z, ABS_MIN_ZOOM, MAX_FIT_ZOOM);
}

// Al alejar del todo se ve todo, y nada más: `panBounds` es justo lo que cabe en pantalla entonces, y a esos 4 bordes se llega con cualquier zoom
export function computeCanvasBounds(world, viewW, viewH) {
  const vw = Math.max(120, viewW || 0), vh = Math.max(120, viewH || 0), [x0, y0, x1, y1] = world;
  const minZoom = computeFitZoom(world, vw, vh), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = vw / minZoom / 2, hh = vh / minZoom / 2;
  return { panBounds: [cx - hw, cy - hh, cx + hw, cy + hh], minZoom };
}

// Centro de cámara más cercano al pedido sin que se vea nada fuera de `bounds`. `reach`: lo que se puede poner en el centro aunque esté
// pegado a un borde; al alejar del todo deja de contar, para que el lienzo entero se vea siempre igual
export function clampCameraViewport(cx, cy, [x0, y0, x1, y1], viewW, viewH, zoom, reach = null) {
  const z = Math.max(0.001, zoom || 1), hw = Math.max(0, viewW) / (2 * z), hh = Math.max(0, viewH) / (2 * z);
  const loose = reach ? smoothstep(1, 1.5, (z * (x1 - x0)) / Math.max(1, viewW)) : 0;
  const axis = (v, lo, hi, from, to) => {
    if (lo > hi) lo = hi = (lo + hi) / 2;
    return loose ? clamp(v, lerp(lo, Math.min(lo, from), loose), lerp(hi, Math.max(hi, to), loose)) : clamp(v, lo, hi);
  };
  return [axis(cx, x0 + hw, x1 - hw, reach?.[0], reach?.[2]), axis(cy, y0 + hh, y1 - hh, reach?.[1], reach?.[3])];
}

// Camino de una vista [x, y, zoom] a otra. Si queda lejos, se aleja a medio camino para que se vea por dónde va
// (Van Wijk y Nuij, «Smooth and efficient zooming and panning»). `length` da idea de lo largo que se hace
export function flightPath([x0, y0, z0], [x1, y1, z1], viewW) {
  const w0 = viewW / z0, w1 = viewW / z1, d = Math.hypot(x1 - x0, y1 - y0);
  if (d < Math.max(w0, w1) * 0.9) { // cerca: todo recto, con el zoom a ritmo constante para el ojo
    const k = Math.log(z1 / z0);
    return { length: Math.abs(k) * 0.7 + d / Math.max(w0, w1), at(p) {
      const z = z0 * Math.exp(k * p), f = Math.abs(k) > 1e-3 ? (z - z0) / (z1 - z0) * (z1 / z) : p; // el punto que no se mueve en pantalla, tampoco por el camino
      return [lerp(x0, x1, f), lerp(y0, y1, f), z];
    } };
  }
  const b = (w, sign) => { const v = (w1 * w1 - w0 * w0 + sign * 4 * d * d) / (4 * w * d); return Math.log(Math.sqrt(v * v + 1) - v); };
  const r0 = b(w0, 1), r1 = b(w1, -1), length = (r1 - r0) / Math.SQRT2;
  return { length, at(p) {
    const r = r0 + (r1 - r0) * p, f = w0 / (2 * d) * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0));
    return [lerp(x0, x1, f), lerp(y0, y1, f), z0 * Math.cosh(r) / Math.cosh(r0)];
  } };
}

/* ───── aspecto propio de cada proyecto ───── */

export const STYLE_PREFIX = 'style1:';
export const CLUSTER_TONE_SHIFT_MAX = 0.05;

// Un pelo más claro o más oscuro que los demás, siempre lo mismo para el mismo proyecto
export function clusterToneShift(key) {
  let h = hashStr(key);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (((h ^ (h >>> 16)) >>> 0) / 4294967295 * 2 - 1) * CLUSTER_TONE_SHIFT_MAX;
}

const TURNS = 3;
export const RESTING = 3; // Tinta, Arrecife y Jardín se reparten; el cuarto, Solar, es el de los proyectos en reposo
const REST_AFTER = 7 * 86_400_000;

/** ¿Descansa el proyecto? Si todas sus conversaciones están archivadas o nadie ha trabajado en él desde hace más de siete días. */
export function isResting(sessions, now = Date.now()) {
  const talks = sessions.filter((s) => s.kind === 'agent' || s.kind === 'thread'), own = talks.filter((s) => !s.parentId);
  if (!talks.length || talks.some((s) => s.state === 'working')) return false;
  return (own.length > 0 && own.every((s) => s.archived)) || talks.every((s) => now - s.lastActive > REST_AFTER);
}

// El estilo de cada proyecto, por turnos según el orden en que nacieron. Es para siempre: descansar no lo cambia, solo lo tapa.
// Devuelve si hay estilos nuevos que guardar.
export function assignClusterStyles(clusters, saved = {}) {
  const list = [...clusters], fresh = [];
  let next = 0;
  const seen = (seq) => { if (Number.isFinite(seq) && seq >= 0) next = Math.max(next, Math.floor(seq) + 1); };
  const give = (c, style, seq) => { c.style = style; c.styleSeq = seq; seen(seq); };
  for (const [k, v] of Object.entries(saved)) if (k.startsWith(STYLE_PREFIX) && Array.isArray(v)) seen(v[1]);
  for (const c of list) {
    if (Number.isInteger(c.style)) { seen(c.styleSeq); continue; }
    const q = saved[STYLE_PREFIX + c.key];
    if (!Array.isArray(q) || !Number.isFinite(q[0])) { fresh.push(c); continue; }
    const seq = Number.isFinite(q[1]) && q[1] >= 0 ? Math.floor(q[1]) : next, known = Number.isInteger(q[0]) && q[0] >= 0 && q[0] < TURNS;
    give(c, known ? q[0] : seq % TURNS, seq); // a quien nació en Solar, cuando también se repartía, le toca el de su turno
  }
  fresh.sort((a, b) => (a.firstSeen || 0) - (b.firstSeen || 0) || byKey(a, b));
  for (const c of fresh) give(c, next % TURNS, next);
  return fresh.length > 0;
}

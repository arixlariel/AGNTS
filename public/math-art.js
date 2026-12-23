// Primitivas matemáticas, PRNG determinista, color y acuarela compartidas por todos los módulos de public/.
export const TAU = Math.PI * 2;
export const GOLDEN_ANGLE = 2.399963229728653;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (t) => t * t * (3 - 2 * t);
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a || 1), 0, 1);
  return t * t * (3 - 2 * t);
};
export const frac = (x) => x - Math.floor(x);

export function hashStr(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const hash01 = (s) => (hashStr(s) % 1000) / 1000;

export function rngf(seed) {
  let s = seed >>> 0;
  const R = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    R,
    U: (a, b) => a + (b - a) * R(),
    G: () => {
      let u = 0, v = 0;
      while (!u) u = R();
      while (!v) v = R();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
    },
  };
}

export function det01(seed, salt = 0) {
  const v = Math.sin(seed * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

const hexCache = new Map();
export function hexv(h) {
  let v = hexCache.get(h);
  if (!v) {
    const n = parseInt(h.slice(1), 16);
    v = [n >> 16, (n >> 8) & 255, n & 255];
    if (hexCache.size < 512) hexCache.set(h, v);
  }
  return v;
}

export function hexLum(h) {
  const [r, g, b] = hexv(h);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function rgba(h, a) {
  const [r, g, b] = hexv(h);
  return `rgba(${r},${g},${b},${a})`;
}

export function mix(a, b, t) {
  const A = hexv(a), B = hexv(b);
  return '#' + [0, 1, 2].map((i) => Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0')).join('');
}

export function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.ceil(w));
  c.height = Math.max(2, Math.ceil(h));
  return c;
}

export function smoothClosedPath(x, pts) {
  const n = pts.length;
  x.beginPath();
  x.moveTo((pts[n - 1][0] + pts[0][0]) * 0.5, (pts[n - 1][1] + pts[0][1]) * 0.5);
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    x.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5);
  }
  x.closePath();
}

export function deformClamped(r, p, v, cap) {
  const o = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const off = clamp(r.G(), -cap, cap) * v * l;
    o.push(a, [(a[0] + b[0]) * 0.5 + (-dy / l) * off, (a[1] + b[1]) * 0.5 + (dx / l) * off]);
  }
  return o;
}

export function wc(x, r, cx, cy, rad, col, o = {}) {
  const L0 = o.layers || 24, L = Math.max(6, Math.min(L0, 12));
  const al0 = o.alpha || 0.04, al = Math.min(0.55, 1 - Math.pow(1 - al0, L0 / L));
  const ir = Math.min(0.44, (o.ir ?? 0.25) * 1.25), sx = o.sx || 1, sy = o.sy || 1, rot = o.rot || 0;
  const ph2 = r.U(0, TAU), ph3 = r.U(0, TAU), n = 14;
  let base = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const lobe = 1 + Math.sin(a * 2 + ph2) * 0.13 + Math.sin(a * 3 + ph3) * 0.09;
    const rr = rad * lobe * (1 + clamp(r.G(), -1.35, 1.35) * 0.17);
    base.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  for (let k = 0; k < 2; k++) base = deformClamped(r, base, ir * 0.58, 1.75);
  x.save(); x.translate(cx, cy); x.rotate(rot); x.scale(sx, sy);
  for (let l = 0; l < L; l++) {
    const p = deformClamped(r, base, ir * 0.85, 1.75);
    x.save(); x.translate(r.G() * rad * 0.032, r.G() * rad * 0.032); x.rotate(r.G() * 0.2);
    smoothClosedPath(x, p);
    x.fillStyle = rgba(col, al); x.fill();
    if (l === L - 1 && o.edge) { x.strokeStyle = rgba(o.edgeCol || col, o.edge); x.lineWidth = o.edgeW || 2; x.lineJoin = 'round'; x.stroke(); }
    x.restore();
  }
  x.restore();
}

export function wcBlob(ctx, r, cx, cy, rad, col, o = {}) {
  const L = o.layers || 12, al = o.alpha || 0.03;
  const sx = o.sx || 1, sy = o.sy || 1, rot = o.rot || 0, ir = o.ir ?? 0.22;
  const ph2 = r.U(0, TAU), ph3 = r.U(0, TAU), ph5 = r.U(0, TAU);
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(sx, sy);
  for (let l = 0; l < L; l++) {
    const n = 22, pts = [];
    const sc = 1 + (0.5 - l / Math.max(1, L - 1)) * 0.12 + r.G() * 0.03;
    const ox = r.G() * rad * 0.04, oy = r.G() * rad * 0.04;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const m = 1 + Math.sin(a * 2 + ph2 + l * 0.12) * ir * 0.5
        + Math.sin(a * 3 + ph3 + l * 0.2) * ir * 0.35
        + Math.sin(a * 5 + ph5 + l * 0.3) * ir * 0.18;
      pts.push([ox + Math.cos(a) * rad * sc * m, oy + Math.sin(a) * rad * sc * m]);
    }
    smoothClosedPath(ctx, pts);
    ctx.fillStyle = rgba(col, al);
    ctx.fill();
  }
  ctx.restore();
}

export function basinMetrics(profile, fallbackRx = 1.0) {
  if (!profile) return { cx: 0, cy: 0, rx: fallbackRx, ry: 0.96, minX: -fallbackRx, maxX: fallbackRx, minY: -0.96, maxY: 0.96 };
  const rx = Math.max(0.42, (profile.maxX - profile.minX) * 0.5);
  const ry = Math.max(0.42, (profile.maxY - profile.minY) * 0.5);
  return { cx: (profile.minX + profile.maxX) * 0.5, cy: (profile.minY + profile.maxY) * 0.5, rx, ry, minX: profile.minX, maxX: profile.maxX, minY: profile.minY, maxY: profile.maxY };
}

export function buildBackdropVariation(r) {
  const lightSide = r.R() < 0.5 ? -1 : 1;
  const density = r.U(0.78, 1.24);
  const glowScale = r.U(0.82, 1.22);
  const animSpeed = r.U(0.76, 1.30);
  const driftDir = r.R() < 0.5 ? -1 : 1;
  return {
    lightSide,
    lightBias: lightSide * r.U(0.10, 0.34),
    gradTilt: r.U(-0.24, 0.24),
    stopMidA: r.U(0.26, 0.40),
    stopMidB: r.U(0.60, 0.74),
    density,
    glowScale,
    animSpeed,
    driftDir,
    phase: r.U(0, TAU),
    scaleCount: (base, min, max) => Math.round(clamp(base * density, min, max)),
  };
}

export function clusterBackdropVariation(key, fallbackRng = null) {
  if (key != null && key !== '') return buildBackdropVariation(rngf(hashStr('cv:' + key)));
  return buildBackdropVariation(fallbackRng || rngf(1337));
}

export function clusterAnimVariation(seedOrKey) {
  const seed = typeof seedOrKey === 'number' ? seedOrKey : hashStr('cv:' + seedOrKey);
  return buildBackdropVariation(rngf(seed));
}

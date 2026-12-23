// Matemáticas, azar determinista, color y técnica de acuarela compartidos por todos los estilos.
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

function deformClamped(r, p, v, cap) {
  const o = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const off = clamp(r.G(), -cap, cap) * v * l;
    o.push(a, [(a[0] + b[0]) * 0.5 + (-dy / l) * off, (a[1] + b[1]) * 0.5 + (dx / l) * off]);
  }
  return o;
}

// Aguada: capas translúcidas del mismo borde irregular. El pincel fija el carácter; cada llamada puede ajustar capas, opacidad, giro…
export const BRUSH = { layers: 24, min: 6, max: 12, alpha: 0.04, maxAlpha: 0.55, ir: 0.25, irMul: 1.25, irMax: 0.44, verts: 14, subdiv: 2, lobe: 0.13, jitter: 0.17, rough: 0.58, fringe: 0.85, spin: 0.2, edgeW: 2 };
export function wc(x, r, cx, cy, rad, col, o = {}, b = BRUSH) {
  const L0 = o.layers || b.layers, L = Math.max(b.min, Math.min(L0, b.max));
  const al = Math.min(b.maxAlpha, 1 - Math.pow(1 - (o.alpha || b.alpha), L0 / L));
  const ir = Math.min(b.irMax, (o.ir ?? b.ir) * b.irMul), n = o.verts || b.verts, jitter = o.jitter ?? b.jitter;
  const ph2 = r.U(0, TAU), ph3 = r.U(0, TAU);
  let base = [], p;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const lobe = 1 + Math.sin(a * 2 + ph2) * b.lobe + Math.sin(a * 3 + ph3) * 0.09;
    const rr = rad * lobe * (1 + clamp(r.G(), -1.35, 1.35) * jitter);
    base.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  for (let k = 0; k < b.subdiv; k++) base = deformClamped(r, base, ir * b.rough, 1.75);
  x.save(); x.translate(cx, cy); x.rotate(o.rot || 0); x.scale(o.sx || 1, o.sy || 1);
  for (let l = 0; l < L; l++) {
    p = deformClamped(r, base, ir * b.fringe, 1.75);
    x.save(); x.translate(r.G() * rad * 0.032, r.G() * rad * 0.032); x.rotate(r.G() * b.spin);
    smoothClosedPath(x, p);
    x.fillStyle = rgba(col, al); x.fill();
    if (l === L - 1 && o.edge) { x.strokeStyle = rgba(o.edgeCol || col, o.edge); x.lineWidth = o.edgeW || b.edgeW; x.lineJoin = 'round'; x.stroke(); }
    x.restore();
  }
  x.restore();
  return p; // contorno de la última capa, por si algo tiene que seguirlo
}

// Mancha ancha para fondos. `f`: temblor de tamaño y posición, y peso de cada lóbulo
const BLOOM = [0.03, 0.04, 0.32, 0.28, 0.16];
export function wcBlob(g, r, cx, cy, rx, ry, col, layers, alpha, ir = 0.28, f = BLOOM) {
  for (let l = 0; l < layers; l++) {
    const n = 24, ph2 = r.U(0, TAU), ph3 = r.U(0, TAU), ph5 = r.U(0, TAU);
    const sc = 1 + r.G() * f[0], ox = r.G() * rx * f[1], oy = r.G() * ry * f[1];
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const m = 1 + Math.sin(a * 2 + ph2) * ir * f[2] + Math.sin(a * 3 + ph3) * ir * f[3] + Math.sin(a * 5 + ph5) * ir * f[4];
      pts.push([cx + ox + Math.cos(a) * rx * sc * m, cy + oy + Math.sin(a) * ry * sc * m]);
    }
    smoothClosedPath(g, pts);
    g.fillStyle = rgba(col, alpha);
    g.fill();
  }
}

// Estampa un dibujo de sprites.js centrado en (cx, cy)
export function stamp(x, s, cx, cy, alpha = 1, scale = 1, rot = 0) {
  const w = s.w * scale, h = s.h * scale;
  x.save();
  x.translate(cx, cy); if (rot) x.rotate(rot);
  x.globalAlpha = clamp(alpha, 0, 1);
  x.drawImage(s, -w / 2, -h / 2, w, h);
  x.restore();
}

// Grano de película sobre lo ya pintado: el mismo ruido de 128×128 para todos, con la fuerza que pida cada uno
let film = null;
export function filmGrain(x, strength) {
  if (!film) {
    const N = 128, tmp = mkCanvas(N, N), g = tmp.getContext('2d'), im = g.createImageData(N, N), d = im.data, r = rngf(991);
    for (let o = 0; o < d.length; o += 4) { d[o] = d[o + 1] = d[o + 2] = r.R() < 0.5 ? 0 : 255; d[o + 3] = Math.abs(r.R() + r.R() + r.R() - 1.5) * 40; }
    g.putImageData(im, 0, 0);
    film = x.createPattern(tmp, 'repeat');
  }
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = 'source-atop'; x.globalAlpha = strength; x.fillStyle = film;
  x.fillRect(0, 0, x.canvas.width, x.canvas.height);
  x.restore();
}

// Pinta con los bordes difuminados. `blur` va en píxeles del lienzo: ctx.filter no sigue a ctx.scale.
// Safari no tiene ctx.filter: allí se pinta en pequeño y se amplía, que difumina igual
const HAS_FILTER = typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;
export function softly(x, blur, paint) {
  x.save();
  if (HAS_FILTER) { x.filter = `blur(${blur.toFixed(1)}px)`; paint(x); }
  else {
    const { width, height } = x.canvas, k = 1 / Math.max(1, blur * 1.6), small = mkCanvas(width * k, height * k), g = small.getContext('2d');
    g.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]).multiply(x.getTransform()));
    paint(g);
    x.setTransform(1, 0, 0, 1, 0, 0); x.imageSmoothingQuality = 'high';
    x.drawImage(small, 0, 0, width, height);
  }
  x.restore();
}

// Haz de luz difuminado que sale de un foco
export function lightShaft(x, sx, sy, ang, spread, d0, d1, blur, stops) {
  const at = (side, d) => { const a = Math.PI * 0.5 + ang + side * spread * 0.5; return [sx + Math.cos(a) * d, sy + Math.sin(a) * d]; };
  const [ax, ay] = at(-1, d0), [bx, by] = at(1, d0), [cx, cy] = at(1, d1), [dx, dy] = at(-1, d1);
  softly(x, blur, (g) => {
    const lg = g.createLinearGradient((ax + bx) * 0.5, (ay + by) * 0.5, (cx + dx) * 0.5, (cy + dy) * 0.5);
    for (const [o, c] of stops) lg.addColorStop(o, c);
    g.fillStyle = lg;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(cx, cy); g.lineTo(dx, dy); g.closePath(); g.fill();
  });
}

// Centro y semiejes de la mancha según su silueta; sin ella, una elipse aproximada
export function basinMetrics(R, profile, rx0 = 1) {
  if (!profile) return { bx: 0, by: 0, rx: R * rx0, ry: R * 0.88 };
  return {
    bx: (profile.minX + profile.maxX) * 0.5 * R,
    by: (profile.minTopY + profile.maxBotY) * 0.5 * R,
    rx: Math.max(0.55, (profile.maxX - profile.minX) * 0.5) * R,
    ry: Math.max(0.55, (profile.maxBotY - profile.minTopY) * 0.5) * R,
  };
}

// Carácter propio de cada proyecto (lado de la luz, densidad, ritmo…): sale de su clave, así que es siempre el mismo
const variations = new Map();
export function clusterVariation(key) {
  const k = String(key);
  let v = variations.get(k);
  if (!v) {
    if (variations.size > 256) variations.clear();
    variations.set(k, v = buildVariation(rngf(hashStr('cv:' + k))));
  }
  return v;
}
function buildVariation(r) {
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

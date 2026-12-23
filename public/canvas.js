// Lienzo 2D de acuarela y tinta. Cada proyecto es una mancha; dentro, cada sesión es un ítem
// que muta entre cuatro estilos (tinta → arrecife → jardín → sistema solar).
// Misma API que life.js para que la interfaz y el menú de debug funcionen igual.

import {
  FLORA_META,
  drawFlowerHead,
  drawBaseLeaf,
  drawStem,
  drawSunburstHead,
  drawIrisHead,
  drawAnemoneHead,
  drawDahliaHead,
  drawHibiscusHead,
  drawDaffodilHead,
  drawClematisHead,
  drawOrchidHead,
} from './flora.js';
import {
  paintReefStain,
  drawReefCurrent,
  drawReefForegroundRays,
} from './reef.js';
import {
  paintGardenStain,
  drawGardenSkyAmbiance,
  drawGardenMossTrail,
  drawGardenForeground,
} from './garden.js';
import {
  paintSolarStain,
  paintSolarSun,
  paintSolarPlanet,
  paintSolarShadow,
  drawSolarRingHalf,
  drawSolarOrbits,
  drawSolarComet,
  drawSolarForeground,
} from './solar.js';
import {
  CLUSTER_GAP,
  STAIN_HALF_FACTOR,
  placeNewCluster,
  resolveOverlaps,
  compactClusters,
  computeBounds,
  computeCanvasBounds,
  buildSilhouetteProfile,
  computeLabelAnchor,
  resolveLabelCollisions,
  clampCameraViewport,
  computeFitZoom,
  ABS_MIN_ZOOM,
  MAX_ZOOM,
  STYLE_PREFIX,
  assignClusterStyles,
  clusterToneShift,
} from './cluster-layout.js';
import {
  buildEDT,
  solveClusterItems,
  solveGardenItems,
  solveSolarOrbits,
  solarOrbitPoint,
  solarPlanetRadiusNorm,
  SOLAR_SUN_R,
  gardenStemHeightFactor,
  extractSilhouetteContour,
  gardenHillY,
  GARDEN_BASE_Y,
  SIL_SIZE,
  SIL_ALPHA_THR,
} from './item-layout.js';
export const PHASES = ['Tinta', 'Arrecife', 'Jardín', 'Sistema solar'];
export const TOOL_IDX = { claude: 0, codex: 1, antigravity: 2, local: 3 };
const hash01 = (s) => (hashStr(s) % 1000) / 1000;
const TAU = Math.PI * 2;
const PAPER = '#e9e8e3';
export const COLORS = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#86b27a', ocre: '#ffc800', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#f4f6fa' };
export const COLOR_NAMES = { indigo: 'Celeste', bermellon: 'Bermellón', siena: 'Siena', salvia: 'Salvia', ocre: 'Ocre', violeta: 'Azul', garanza: 'Garanza', plomo: 'Plomo' };
// Status-only pigments calibrated per style for contrast & legibility (never varied by harness/tool).
const REEF_COLOR = { indigo: '#38ccff', bermellon: '#ff4236', siena: '#6c717a', salvia: '#74d68c', ocre: '#ffd43b', violeta: '#6478ff', garanza: '#ff4eb8', plomo: '#eef4ff' };
const GARDEN_COLOR = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#32c48c', ocre: '#f5be00', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#eef2f7' };
// Solar matches the exact hues configured in Tinta/Jardín/Arrecife (never varied by harness/tool).
const SOLAR_COLOR = { indigo: '#00b8ff', bermellon: '#ff0800', siena: '#2e3033', salvia: '#63ab72', ocre: '#f5be00', violeta: '#0000ff', garanza: '#ff0f99', plomo: '#e6ecf3' };
const PULSE = new Set(['bermellon', 'ocre', 'siena', 'violeta', 'garanza', 'plomo']);
const STATUS_COLOR = { waiting: 'bermellon', error: 'siena', loop: 'siena', collision: 'siena', done: 'salvia', shipped: 'ocre', build: 'ocre', deploy: 'ocre', context: 'violeta', quota: 'garanza', debug: 'plomo', security: 'plomo', seo: 'plomo' };
const CODE_RE = /^(edit|write|multiedit|bash|apply_patch|shell|run_command|write_to_file|replace|notebookedit|exec|npm|git|pytest|test|update_plan)/i;
const RESEARCH_RE = /^(read|grep|glob|ls|websearch|webfetch|search|view|read_file|view_file|list|task|browser|fetch|find|cat|plan|todo|ask)/i;
function codeFrac(s) {
  const ev = (s.events || []).filter((x) => x.kind !== 'say').slice(-8); let a = 0, b = 0;
  ev.forEach((x, i) => { const w = Math.pow(0.75, ev.length - 1 - i), t = String(x.text || ''); if (CODE_RE.test(t)) { a += w; b += w; } else if (RESEARCH_RE.test(t)) b += w; });
  if (b) return a / b;
  const t = String(s.activity || ''); return CODE_RE.test(t) ? 1 : RESEARCH_RE.test(t) ? 0 : 0.5;
}
const LEVEL = { agent: 0, thread: 1, api: 2, local: 3 };
const SIZE = [150, 96, 58, 58];
const LW = [1, 0.5, 0.28, 0.28];
const CLUSTER_BG_OPACITY = 1.05;
const ITEM_OPACITY = 1.15;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (t) => t * t * (3 - 2 * t);
const hexv = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const hexLum = (h) => { const [r, g, b] = hexv(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
const rgba = (h, a) => { const [r, g, b] = hexv(h); return `rgba(${r},${g},${b},${a})`; };
const mix = (a, b, t) => { const A = hexv(a), B = hexv(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rngf(seed) {
  let s = seed >>> 0;
  const R = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { R, U: (a, b) => a + (b - a) * R(), G: () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); } };
}

/* ───────── técnicas de acuarela ───────── */
function smoothClosedPath(x, pts) {
  const n = pts.length;
  x.beginPath();
  x.moveTo((pts[n - 1][0] + pts[0][0]) * 0.5, (pts[n - 1][1] + pts[0][1]) * 0.5);
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    x.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5);
  }
  x.closePath();
}
function wcSmooth(x, r, cx, cy, rad, col, o = {}) {
  const L0 = o.layers || 24, L = Math.max(4, Math.min(L0, 12)), al0 = o.alpha || 0.04, al = Math.min(0.55, 1 - Math.pow(1 - al0, L0 / L));
  const ir = clamp(o.ir ?? 0.3, 0, 0.55), sx = o.sx || 1, sy = o.sy || 1, rot = o.rot || 0;
  const amp = 0.05 + ir * 0.28, n = 32;
  const harms = [
    [2, r.U(0, TAU), amp * r.U(0.45, 0.85)],
    [3, r.U(0, TAU), amp * r.U(0.4, 0.8)],
    [5, r.U(0, TAU), amp * r.U(0.2, 0.45)],
    [7, r.U(0, TAU), amp * r.U(0.08, 0.22)],
  ];
  x.save(); x.translate(cx, cy); x.rotate(rot); x.scale(sx, sy);
  for (let l = 0; l < L; l++) {
    const f = L > 1 ? l / (L - 1) : 0;
    const sc = 1 + (0.5 - f) * 0.08 + r.G() * 0.025;
    const ox = r.G() * rad * 0.028 * (0.4 + ir), oy = r.G() * rad * 0.028 * (0.4 + ir);
    const pShift = l * 0.19, wAmp = amp * 0.38;
    const p1 = r.U(0, TAU), p2 = r.U(0, TAU), p3 = r.U(0, TAU);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      let m = 1;
      for (const [k, ph, ha] of harms) m += Math.sin(a * k + ph + pShift * (k === 2 ? 0.5 : 1)) * ha;
      m += (Math.sin(a * 3 + p1) * 0.45 + Math.sin(a * 5 + p2) * 0.32 + Math.sin(a * 7 + p3) * 0.14) * wAmp;
      const rr = rad * sc * clamp(m, 0.58, 1.42);
      pts.push([ox + Math.cos(a) * rr, oy + Math.sin(a) * rr]);
    }
    smoothClosedPath(x, pts);
    x.fillStyle = rgba(col, al); x.fill();
    if (l === L - 1 && o.edge) { x.strokeStyle = rgba(o.edgeCol || col, o.edge); x.lineWidth = o.edgeW || 2; x.lineJoin = 'round'; x.stroke(); }
  }
  x.restore();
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
function wc(x, r, cx, cy, rad, col, o = {}) {
  const L0 = o.layers || 24, L = Math.max(6, Math.min(L0, 12)), al0 = o.alpha || 0.04, al = Math.min(0.55, 1 - Math.pow(1 - al0, L0 / L));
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
function dome(x, r, cx, cy, rad, col, L = 22, al = 0.05, sy = 0.78) {
  for (let l = 0; l < L; l++) {
    x.beginPath(); const jr = () => 1 + r.G() * 0.035; const n = 26;
    for (let i = 0; i <= n; i++) { const a = Math.PI + (i / n) * Math.PI; const px = cx + Math.cos(a) * rad * jr(), py = cy + Math.sin(a) * rad * sy * jr(); i ? x.lineTo(px, py) : x.moveTo(px, py); }
    const m = 9; for (let i = 0; i <= m; i++) { const px = cx + rad * (1 - (i / m) * 2); const py = cy + Math.abs(Math.sin(i * 1.0 + l * 0.02)) * rad * 0.1 * (i % 2 ? 1 : -0.3) + r.G() * rad * 0.01; x.lineTo(px, py); }
    x.closePath(); x.fillStyle = rgba(col, al); x.fill();
  }
}
const INKC = { claude: '#ff4d6d', codex: '#17b6a0', antigravity: '#6a4cff', local: '#d89a14' };
const inkNz = (a, b) => Math.sin(a * 0.006) * Math.cos(b * 0.007) + Math.sin((a + b) * 0.004) * 0.7 + Math.cos(a * 0.011 - b * 0.009) * 0.5;
// gota de tinta en agua (misma técnica que el concepto): halo acuarela + miles de líneas finas de flujo en multiply
function inkDrop(x, r, cx, cy, rad, col, n, lw = 1, maxR = rad * 2.24, opts = {}) {
  const { lineCol = col, innerCol = col, blend = 'multiply', washMul = 1, innerMul = washMul, lineMul = 1 } = opts;
  const s = rad / 170, ox = r.U(0, 1500), oy = r.U(0, 1200);
  wc(x, r, cx, cy, rad * 1.4, col, { layers: 22, alpha: Math.min(0.55, 0.02 * ITEM_OPACITY * washMul), ir: 0.5 });
  wc(x, r, cx, cy, rad * 0.8, innerCol, { layers: 18, alpha: Math.min(0.55, 0.035 * ITEM_OPACITY * innerMul), ir: 0.45 });
  x.save(); x.globalCompositeOperation = blend; x.lineCap = 'round'; x.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const a = r.U(0, TAU), d = Math.abs(r.G()) * rad * 0.55; let px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
    const baseAl = Math.min(1, r.U(0.025, 0.07) * ITEM_OPACITY * lineMul);
    const baseW = r.U(0.5, 2.4) * Math.max(0.6, s) * lw;
    const len = Math.round(55 + Math.pow(r.R(), 2.2) * 185);
    const pts = [[px, py]];
    for (let q = 0; q < len; q++) {
      const ang = inkNz((px - cx) / s + ox, (py - cy) / s + oy) * 2.2 + Math.atan2(py - cy, px - cx) * 0.6;
      px += Math.cos(ang) * 2.1 * s; py += Math.sin(ang) * 2.1 * s;
      pts.push([px, py]);
      if (Math.hypot(px - cx, py - cy) > maxR * 0.9) break;
    }
    const N = pts.length;
    if (N < 3) continue;
    const chunks = 6;
    for (let c = 0; c < chunks; c++) {
      const i0 = Math.floor((c / chunks) * (N - 1));
      const i1 = Math.floor(((c + 1) / chunks) * (N - 1));
      if (i1 <= i0) continue;
      const fMid = (c + 0.5) / chunks;
      const t = fMid < 0.55 ? 0 : (fMid - 0.55) / 0.45;
      const fade = fMid < 0.55 ? 1 : Math.max(0.06, Math.pow(1 - t, 1.45));
      x.strokeStyle = rgba(lineCol, baseAl * fade);
      x.lineWidth = Math.max(0.25, baseW * (fMid < 0.55 ? 1 : Math.pow(1 - t, 1.2)));
      x.beginPath();
      for (let k = i0; k <= i1; k++) (k === i0 ? x.moveTo(pts[k][0], pts[k][1]) : x.lineTo(pts[k][0], pts[k][1]));
      x.stroke();
    }
  }
  x.restore();
  x.save();
  x.globalCompositeOperation = 'destination-in';
  const mask = x.createRadialGradient(cx, cy, maxR * 0.68, cx, cy, maxR * 0.96);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.65, 'rgba(0,0,0,0.75)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = mask;
  x.fillRect(cx - maxR, cy - maxR, maxR * 2, maxR * 2);
  x.restore();
}
function crSpline(p, t) { const n = p.length - 1, f = t * n, i = Math.min(n - 1, Math.floor(f)), u = f - i; const g = (k) => p[Math.max(0, Math.min(n, k))]; const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); const q = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u); return [q(a[0], b[0], c[0], d[0]), q(a[1], b[1], c[1], d[1])]; }
function brushStroke(x, r, pts, w, col, al = 0.55) { // trazo de tinta con ancho variable
  let len = 0, pp = crSpline(pts, 0); for (let i = 1; i <= 40; i++) { const q = crSpline(pts, i / 40); len += Math.hypot(q[0] - pp[0], q[1] - pp[1]); pp = q; }
  const N = Math.max(30, Math.ceil(len / 1.6)); for (let i = 0; i <= N; i++) { const t = i / N, p = crSpline(pts, t), pr = Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05)) * 0.8 + 0.2, rr = w * pr * (1 + r.G() * 0.05); x.fillStyle = rgba(col, al * 0.18); x.beginPath(); x.arc(p[0] + r.G() * 0.4, p[1] + r.G() * 0.4, rr * 1.5, 0, TAU); x.fill(); x.fillStyle = rgba(col, al); x.beginPath(); x.arc(p[0], p[1], rr, 0, TAU); x.fill(); }
}
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(2, Math.ceil(w)); c.height = Math.max(2, Math.ceil(h)); return c; };

export function createScene(canvas, opts = {}) {
  let ctx = canvas.getContext('2d');
  let clipCv = null, clipCtx = null;
  let W = 1, H = 1, DPR = 1;
  const cam = { x: 0, y: 0, z: 0.8, tx: 0, ty: 0, tz: 0.8 };
  let userMoved = false;
  const S = new Map();            // id -> ítem
  const C = new Map();            // clave de cluster -> cluster
  const dbg2 = { timeScale: 1, speed: 0.18, g: null, wilt: null, bloom: null, act: null };
  let pinStyle = null; const dbgColor = new Map();
  let lastList = [], hover = null, selected = null, T = 0, angleT = 0;
  const labelsCb = opts.onLabels || (() => {});

  /* ───── papel ───── */
  let paper = null, paperW = 0, paperH = 0, paperDpr = 0;
  function buildPaper() {
    const ps = Math.min(DPR, 1.5), pw = Math.max(2, Math.round(W * ps)), ph = Math.max(2, Math.round(H * ps));
    paper = mkCanvas(pw, ph); const p = paper.getContext('2d'); const r = rngf(7);
    p.scale(ps, ps);
    p.fillStyle = PAPER; p.fillRect(0, 0, W, H);
    for (let i = 0; i < 10; i++) wc(p, r, r.U(0, W), r.U(0, H), r.U(160, 420), ['#e2e1db', '#ecebe6', '#dee1dc', '#e8e4dd'][i % 4], { layers: 6, alpha: 0.032, ir: 0.5 });
    const g = mkCanvas(Math.min(512, W / 2), Math.min(512, H / 2)), gc = g.getContext('2d'); const im = gc.createImageData(g.width, g.height);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.min(255, Math.max(0, 128 + r.G() * 44)); im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    gc.putImageData(im, 0, 0); p.save(); p.globalCompositeOperation = 'overlay'; p.globalAlpha = 0.07; p.drawImage(g, 0, 0, W, H); p.restore();
    p.save(); p.globalCompositeOperation = 'multiply'; p.globalAlpha = 0.025; p.strokeStyle = '#9a9284'; for (let i = 0; i < 360; i++) { const a = r.U(0, 6.28), px = r.U(0, W), py = r.U(0, H), l = r.U(6, 22); p.beginPath(); p.moveTo(px, py); p.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); p.stroke(); } p.restore();
    const v = p.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.8); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(80,72,60,.045)'); p.fillStyle = v; p.fillRect(0, 0, W, H);
    paperW = W; paperH = H; paperDpr = DPR;
  }
  function resize() {
    const cap = Number(opts.maxDpr) > 0 ? Number(opts.maxDpr) : 1.5;
    const nd = Math.min(window.devicePixelRatio || 1, cap), nw = canvas.clientWidth, nh = canvas.clientHeight;
    if (!nw || !nh) return;
    if (nw === paperW && nh === paperH && nd === paperDpr && paper) return;
    DPR = nd; W = nw; H = nh;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    if (sgPat && sgPat.setTransform) sgPat.setTransform(new DOMMatrix([DPR, 0, 0, DPR, 0, 0]));
    buildPaper(); if (!userMoved) fit(true);
  }

  /* ───── clusters y manchas ───── */
  const STAIN_SCALE = 0.54;
  // Silueta común: la forma de la mancha de Tinta, binarizada y suavizada, recorta los demás estilos para que el cluster tenga siempre la misma forma
  const stainKeyFor = (c, ph) => ph + ':' + Math.round((c.Rt || c.R) / 36) + ':' + c.mixSig;
  function silhouette(c) {
    // Normalized silhouette in [-1.5, +1.5] is scale-invariant, so it only depends on c.key and c.mixSig.
    const key = c.mixSig; if (c.sil && c.silKey === key) return c.sil;
    const R = c.Rt || c.R || 480, size = R * 3.0, N = 192, m = mkCanvas(N, N), g = m.getContext('2d', { willReadFrequently: true });
    const r = rngf(hashStr(c.key) + 17);
    const cols = [...new Set((c.tools.length ? c.tools : ['codex']).map((t) => (t === 'claude' || t === 'codex' ? t : (hashStr(c.key) % 2 ? 'claude' : 'codex'))))];
    g.save(); g.scale(N / size, N / size); g.translate(size / 2, size / 2);
    cols.forEach((t, i) => { const a = (i / cols.length) * TAU + 0.6; wc(g, r, Math.cos(a) * R * 0.22, Math.sin(a) * R * 0.2, R * 0.94, '#000000', { layers: 20, alpha: 0.055, ir: 0.26 }); });
    g.restore();
    const im = g.getImageData(0, 0, N, N), d = im.data, alpha = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) {
      const a = Math.max(0, Math.min(255, (d[i * 4 + 3] - 28) * 6));
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 0;
      d[i * 4 + 3] = a;
      alpha[i] = a;
    }
    g.putImageData(im, 0, 0);
    c.silKey = key; c.silAlpha = alpha; c.silN = N;
    c.edt = null; c.edtKey = ''; c.profile = null; c.profileKey = ''; c.silPathUnit = null; c.silPathKey = '';
    return (c.sil = m);
  }
  function clusterProfile(c) {
    silhouette(c);
    if (c.profile && c.profileKey === c.silKey) return c.profile;
    c.profile = buildSilhouetteProfile(c.silAlpha, c.silN, SIL_SIZE, 44);
    c.profileKey = c.silKey;
    return c.profile;
  }
  function clusterClipPath(c) {
    silhouette(c);
    if (c.silPathUnit && c.silPathKey === c.silKey) return c.silPathUnit;
    const pts = extractSilhouetteContour(c.silAlpha, c.silN, SIL_SIZE, 88, 96);
    const p = new Path2D();
    const n = pts.length;
    p.moveTo((pts[n - 1][0] + pts[0][0]) * 0.5, (pts[n - 1][1] + pts[0][1]) * 0.5);
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5);
    }
    p.closePath();
    c.silPathUnit = p;
    c.silPathKey = c.silKey;
    return p;
  }
  function clusterEDT(c) {
    silhouette(c);
    if (c.edt && c.edtKey === c.silKey) return c.edt;
    c.edt = buildEDT(c.silAlpha, c.silN, SIL_SIZE, SIL_ALPHA_THR);
    c.edtKey = c.silKey;
    return c.edt;
  }
  function stainFor(c, ph) {
    const key = stainKeyFor(c, ph);
    if (c.stain[ph] && c.stainKey[ph] === key) return c.stain[ph];
    const R = c.Rt || c.R, size = R * 3.0;
    const maxPx = ph === 1 || ph === 2 || ph === 3 ? 920 : 760;
    const SC = Math.min(STAIN_SCALE, maxPx / size), cv = mkCanvas(size * SC, size * SC), x = cv.getContext('2d'), r = rngf(hashStr(c.key) + ph * 97);
    x.scale(SC, SC); x.translate(size / 2, size / 2);
    if (ph === 0) { // tinta: aguada cálida uniforme en tonos beige/tierra suave recortada con la silueta común
      wc(x, r, 0, 0, R * 1.15, '#c4ae90', { layers: 9, alpha: 0.024 * CLUSTER_BG_OPACITY, ir: 0.28, edge: 0.12 * CLUSTER_BG_OPACITY, edgeCol: '#968064', edgeW: 1.6 });
      wc(x, r, 0, 0, R * 0.72, '#b8a080', { layers: 6, alpha: 0.02 * CLUSTER_BG_OPACITY, ir: 0.26 });
      x.save(); x.globalCompositeOperation = 'destination-over'; x.fillStyle = rgba('#cab89d', Math.min(1, 0.075 * CLUSTER_BG_OPACITY)); x.fillRect(-size / 2, -size / 2, size, size); x.restore();
    } else if (ph === 1) {
      paintReefStain(x, r, R, size, CLUSTER_BG_OPACITY, { SC, profile: clusterProfile(c), clusterKey: c.key });
    } else if (ph === 2) {
      paintGardenStain(x, r, R, size, CLUSTER_BG_OPACITY, { SC });
    } else {
      paintSolarStain(x, r, R, size, CLUSTER_BG_OPACITY, {
        SC,
        profile: clusterProfile(c),
        clusterKey: c.key,
        sunX: c.solarLayout?.sunX || 0,
        sunY: c.solarLayout?.sunY || 0,
      });
    }
    { const mk = silhouette(c); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-in'; x.imageSmoothingEnabled = true; x.filter = `blur(${Math.max(4, cv.width / 110)}px)`; x.drawImage(mk, 0, 0, cv.width, cv.height); x.filter = 'none'; x.restore();
      if (ph === 1 || ph === 2 || ph === 3) {
        const rim = mkCanvas(cv.width, cv.height), rg = rim.getContext('2d');
        rg.fillStyle = ph === 1 ? 'rgba(2,9,20,0.48)' : ph === 2 ? 'rgba(122,144,104,0.28)' : 'rgba(38,84,92,0.30)';
        rg.fillRect(0, 0, rim.width, rim.height);
        rg.globalCompositeOperation = 'destination-out';
        rg.filter = `blur(${Math.max(4, cv.width / 82).toFixed(1)}px)`;
        rg.drawImage(mk, 0, 0, rim.width, rim.height);
        rg.filter = 'none';
        x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-atop'; x.drawImage(rim, 0, 0); x.restore();
      }
    }
    const tone = clusterToneShift(c.key);
    if (Math.abs(tone) > 0.001) {
      x.save();
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.globalCompositeOperation = 'source-atop';
      x.fillStyle = tone > 0 ? `rgba(255,255,255,${tone.toFixed(4)})` : `rgba(0,0,0,${(-tone).toFixed(4)})`;
      x.fillRect(0, 0, cv.width, cv.height);
      x.restore();
    }
    c.stain[ph] = cv; c.stainKey[ph] = key; return cv;
  }

  /* ───── ondas: una gota que cae en el agua ─────
     La superficie se calcula de verdad (altura y pendiente de cada anillo) en una rejilla pequeña que se amplía hasta su sitio:
     todo es proporcional a la mancha, así que nada engorda al alejar el zoom. */
  const WAVE_DUR = 3.6;
  const DROP_DUR = 1.7;      // la ondita de cada acción nueva
  const RINGS = 6.5;         // longitudes de onda que caben en el radio
  const LUT = 256;
  const lutH = new Float32Array(LUT + 2), lutS = new Float32Array(LUT + 2);
  const waterGrids = new Map(); // N -> distancia al centro, luz y lienzo donde se pinta
  function waterGrid(N) {
    let g = waterGrids.get(N);
    if (g) return g;
    const cv = mkCanvas(N, N), x = cv.getContext('2d');
    g = { cv, x, img: x.createImageData(N, N), dist: new Float32Array(N * N), lit: new Float32Array(N * N) };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const dx = (i + 0.5) / N * 2 - 1, dy = (j + 0.5) / N * 2 - 1, a = Math.atan2(dy, dx), d = Math.hypot(dx, dy);
      // anillos casi redondos, con el temblor justo para que no parezcan de compás
      g.dist[j * N + i] = d * (1 + 0.012 * Math.sin(a * 3 + 0.7) + 0.008 * Math.sin(a * 5 - 1.9));
      g.lit[j * N + i] = d > 1e-4 ? (dx * -0.64 + dy * -0.77) / d : 0; // luz desde arriba a la izquierda
    }
    waterGrids.set(N, g);
    return g;
  }
  // Tren de ondas de una gota a los `k` (0..1) de su vida: suma altura a lutH y pendiente a lutS
  function addDrop(k, amp) {
    if (k <= 0 || k >= 1) return;
    const front = 1 - Math.pow(1 - k, 1.7);              // sale viva y se va frenando
    const tail = 0.12 + 0.5 * k;                         // el tren se estira al avanzar
    const life = sstep(clamp(k / 0.06, 0, 1)) * Math.pow(1 - k, 1.35) * amp;
    for (let i = 0; i <= LUT; i++) {
      const r = i / LUT, back = front - r;
      if (back < -0.05) break;
      const env = sstep(clamp((back + 0.05) / 0.09, 0, 1)) * Math.exp(-Math.max(0, back) / tail * 1.9);
      const spread = 1 / Math.sqrt(1 + r * 5);           // la energía se reparte por el anillo
      const rim = 1 - sstep(clamp((r - 0.72) / 0.28, 0, 1));
      const a = life * env * spread * rim * 1.7, ph = back * RINGS * TAU;
      lutH[i] += a * Math.cos(ph);
      lutS[i] += a * Math.sin(ph);
    }
  }
  function rgb3(c) { const n = parseInt(String(c).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  // Pinta la superficie calculada: brillo en la ladera que mira a la luz, sombra en la otra y el pigmento en las crestas
  function paintWater(cx, cy, R, sy, col, dark, strength) {
    const g = waterGrid(R * cam.z * DPR > 110 ? 240 : 96), px = g.img.data, [cr, cg, cb] = rgb3(col);
    const kr = cr * 0.4 + 6, kg = cg * 0.4 + 12, kb = cb * 0.4 + 20;
    const wL = (dark ? 0.5 : 0.8) * strength, wS = (dark ? 0.42 : 0.3) * strength, wC = (dark ? 0.34 : 0.3) * strength;
    for (let n = 0, o = 0; n < g.dist.length; n++, o += 4) {
      const f = g.dist[n] * LUT;
      if (f >= LUT) { px[o + 3] = 0; continue; }
      const i = f | 0, q = f - i;
      const h = lutH[i] + (lutH[i + 1] - lutH[i]) * q, l = (lutS[i] + (lutS[i + 1] - lutS[i]) * q) * g.lit[n];
      const aL = l > 0 ? l * wL : 0, aS = l < 0 ? -l * wS : 0, aC = (h > 0 ? h : -h * 0.35) * wC;
      const sum = aL + aS + aC;
      if (sum < 0.003) { px[o + 3] = 0; continue; }
      px[o] = (255 * aL + kr * aS + cr * aC) / sum;
      px[o + 1] = (255 * aL + kg * aS + cg * aC) / sum;
      px[o + 2] = (255 * aL + kb * aS + cb * aC) / sum;
      px[o + 3] = Math.min(0.8, sum) * 255;
    }
    g.x.putImageData(g.img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(g.cv, cx - R, cy - R * sy, R * 2, R * 2 * sy);
    ctx.restore();
  }
  let waveBuf = null, waveBufCtx = null;
  // La gota cae sobre el agente `e` y lo sigue; sin agente, en el centro de la mancha
  function spawnWave(c, col, e = null) {
    c.waves = c.waves || [];
    const ox = e ? e.x - c.x : 0, oy = e ? e.y - c.y : 0;
    const scale = lerp(0.95, 0.66, clamp(Math.hypot(ox, oy) / Math.max(1, c.R), 0, 1));
    c.waves.push({ col, t0: T, e, scale });
    if (c.waves.length > 6) c.waves.shift();
  }
  function ringPath(cx, cy, r0, r1, sy) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, r1, r1 * sy, 0, 0, TAU);
    if (r0 > 0.5) ctx.ellipse(cx, cy, r0, r0 * sy, 0, 0, TAU);
  }
  // Lo pintado debajo se curva un poco al paso de los primeros anillos, como visto a través del agua
  function refract(cx, cy, R, sy) {
    const sc = cam.z * DPR, X = cx * sc + cam.x * DPR, Y = cy * sc + cam.y * DPR, rx = R * sc, ry = rx * sy;
    if (rx < 60) return; // a ese tamaño no se aprecia
    const x0 = Math.max(0, Math.floor(X - rx)), y0 = Math.max(0, Math.floor(Y - ry));
    const w = Math.min(canvas.width, Math.ceil(X + rx)) - x0, h = Math.min(canvas.height, Math.ceil(Y + ry)) - y0;
    if (w < 4 || h < 4) return;
    if (!waveBuf) { waveBuf = mkCanvas(w, h); waveBufCtx = waveBuf.getContext('2d'); }
    else if (waveBuf.width < w || waveBuf.height < h) { waveBuf.width = Math.max(waveBuf.width, w); waveBuf.height = Math.max(waveBuf.height, h); }
    waveBufCtx.clearRect(0, 0, w, h);
    waveBufCtx.drawImage(canvas, x0, y0, w, h, 0, 0, w, h);
    const STEPS = 40; // franjas finas: el desplazamiento cambia de una a otra sin cortes a la vista
    for (let i = 1; i < STEPS; i++) {
      const s0 = lutS[Math.round((i + 0.5) / STEPS * LUT)];
      if (Math.abs(s0) < 0.05) continue;
      const mag = 1 + s0 * 0.022 / Math.max(0.25, i / STEPS);
      ctx.save();
      ringPath(cx, cy, R * i / STEPS, R * (i + 1.15) / STEPS, sy);
      ctx.clip('evenodd');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(waveBuf, 0, 0, w, h, X - (X - x0) * mag, Y - (Y - y0) * mag, w * mag, h * mag);
      ctx.restore();
    }
  }
  function drawClusterWaves(vis, t) {
    for (const c of vis) {
      if (!c.waves?.length) continue;
      c.waves = c.waves.filter((w) => t - w.t0 < WAVE_DUR);
      const sy = lerp(1, 0.52, clamp(c.w?.[2] || 0, 0, 1)), dark = (c.w?.[1] || 0) > 0.5;
      for (const w of c.waves) {
        const k = clamp((t - w.t0) / WAVE_DUR, 0, 1), R = c.R * w.scale;
        // en el jardín cae al pie de la planta, que es donde está el suelo
        const [x, y] = !w.e ? [c.x, c.y] : sy < 0.8 ? [w.e.x, w.e.y] : hit(w.e);
        lutH.fill(0); lutS.fill(0);
        addDrop(k * 1.12, 1);
        addDrop((k - 0.13) * 1.15, 0.42); // la gotita que rebota
        refract(x, y, R, sy);
        paintWater(x, y, R, sy, w.col, dark, 1);
      }
    }
  }

  /* ───── sprites de ítems (LRU + presupuesto por tiempo) ───── */
  const sprites = new Map();
  const PH = mkCanvas(2, 2); let frameDeadline = 0, builtThisFrame = 0, pendingBuilds = false;
  function spr(key, w, h, fn, q = 1.6) {
    let s = sprites.get(key);
    if (s) { sprites.delete(key); sprites.set(key, s); return s; }
    if (builtThisFrame >= 2 && performance.now() > frameDeadline) { pendingBuilds = true; PH.w = w; PH.h = h; PH.q = 1; return PH; }
    builtThisFrame++;
    const maxQ = DPR <= 1.25 ? 1.35 : 1.65;
    q = Math.max(0.85, Math.min(q, maxQ, 1100 / Math.max(w, h))); s = mkCanvas(w * q, h * q); const x = s.getContext('2d'); x.scale(q, q); x.translate(w / 2, h / 2); fn(x); s.q = q; s.w = w; s.h = h; sprites.set(key, s);
    if (sprites.size > 900) sprites.delete(sprites.keys().next().value);
    return s;
  }
  const blit = (s, x, y, sc = 1, rot = 0, a = 1) => { if (s === PH) return; ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); ctx.globalAlpha = a; ctx.drawImage(s, (-s.w / 2) * sc, (-s.h / 2) * sc, s.w * sc, s.h * sc); ctx.restore(); };

  /* ───── layout ───── */
  // la disposición se guarda en el servidor (/api/layout → canvas.layout.json), así es la misma en cualquier vista; localStorage queda como copia si el servidor no responde
  let srvPos = {}, srvOk = false, srvSettled = false, lastSave = 0, lastJson = '', layoutDirty = false, lastBoundsSig = '';
  let inlineFocusKey = null, userInteracted = false;
  const isTempKey = (k) => k.startsWith('dir:__debug__/');
  const isScratchLayoutKey = (k) => /[\\/]documents[\\/]codex[\\/]\d{4}-\d{2}-\d{2}(?:[\\/]|$)/i.test(String(k || ''));
  const isTempItem = (id) => String(id).startsWith('fake:');
  const POS_PREFIX = 'pos2:';
  const ITEM_PREFIX = 'item5:';
  const RT_PREFIX = 'rt5:';
  const SPECIES_PREFIX = 'species6:';
  const FLOWER_POOL = ['cosmos', 'sunburst', 'iris', 'anemone', 'dahlia', 'hibiscus', 'daffodil', 'clematis', 'orchid'];
  const speciesFromSaved = (saved, id) => {
    const sq = !isTempItem(id) && saved[SPECIES_PREFIX + id];
    if (!Array.isArray(sq) || !Number.isInteger(sq[0])) return null;
    return FLOWER_POOL[sq[0]] || null;
  };
  function assignItemSpecies(saved) {
    const rootOf = (e) => {
      let cur = e;
      const seen = new Set([cur.id]);
      while (cur.link) {
        const p = S.get(cur.link);
        if (!p || seen.has(p.id)) break;
        seen.add(p.id);
        cur = p;
      }
      return cur;
    };
    for (const e of S.values()) {
      if (e.link) continue;
      if (!e.species) {
        const sv = speciesFromSaved(saved, e.id);
        if (sv) {
          e.species = sv;
        } else {
          e.species = FLOWER_POOL[Math.floor(Math.random() * FLOWER_POOL.length)];
          if (!isTempItem(e.id)) layoutDirty = true;
        }
      }
    }
    for (const e of S.values()) {
      if (!e.link) continue;
      const root = rootOf(e);
      if (root.species && e.species !== root.species) {
        e.species = root.species;
        if (!isTempItem(e.id)) layoutDirty = true;
      }
    }
  }
  function savedPosMap() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('agentCanvas.pos') || '{}'); } catch (_) {}
    return Object.assign(saved, srvPos);
  }
  function hydrateSavedItems(saved, forceSrv = false) {
    let changed = false;
    for (const c of C.values()) {
      const rq = saved[RT_PREFIX + c.key];
      if ((forceSrv || !c.layRt) && rq && Number.isFinite(rq[0]) && rq[0] > 0) {
        if (c.savedRt !== rq[0] || (forceSrv && c.layRt !== rq[0])) {
          c.savedRt = rq[0];
          if (forceSrv) c.layRt = 0;
          c.laySig = '';
          changed = true;
        }
      }
    }
    for (const e of S.values()) {
      if (isTempItem(e.id)) continue;
      const sp = !e.link ? speciesFromSaved(saved, e.id) : null;
      if (sp && e.species !== sp) e.species = sp;
      if (e.posAnchored && !forceSrv) continue;
      const q = saved[ITEM_PREFIX + e.id];
      if (q && Number.isFinite(q[0]) && Number.isFinite(q[1])) {
        const nx = q[0] / 1000, ny = q[1] / 1000;
        if (!e.lt || Math.abs(e.lt[0] - nx) > 1e-4 || Math.abs(e.lt[1] - ny) > 1e-4) {
          e.lt = e.lf = [nx, ny];
          if (e.cluster) e.cluster.laySig = '';
          changed = true;
        }
        e.posAnchored = true;
      }
    }
    return changed;
  }
  try {
    fetch('/api/layout', { cache: 'no-store' })
      .then((q) => (q.ok ? q.json() : null))
      .then((o) => {
        srvSettled = true;
        if (!o || typeof o !== 'object') return;
        srvPos = o; srvOk = true; lastJson = '';
        let missingPos = false;
        for (const c of C.values()) {
          const q = !isTempKey(c.key) && o[POS_PREFIX + c.key];
          if (q && Number.isFinite(q[0]) && Number.isFinite(q[1])) {
            c.tx = c.x = q[0]; c.ty = c.y = q[1]; c.placed = true; c.anchored = true;
          } else {
            c.placed = false; c.anchored = false; missingPos = true;
          }
          const sq = !isTempKey(c.key) && o[STYLE_PREFIX + c.key];
          if (Array.isArray(sq) && Number.isFinite(sq[0])) {
            c.style = ((Math.round(sq[0]) % 4) + 4) % 4;
            c.styleSeq = Number.isFinite(sq[1]) && sq[1] >= 0 ? Math.floor(sq[1]) : c.styleSeq;
            if (pinStyle == null) {
              c.w = [0, 1, 2, 3].map((j) => (j === c.style ? 1 : 0));
              for (const e of c.items) { e.tp = c.style; e.p = c.style; e.hold = 0; }
            }
          }
        }
        if (assignClusterStyles(C.values(), o, isTempKey)) layoutDirty = true;
        if (hydrateSavedItems(o, true)) { for (const c of C.values()) if (!c.laySig) layoutCluster(c); }
        assignItemSpecies(o);
        if (C.size) {
          if (missingPos) {
            relayoutClusters();
          } else {
            const list = [...C.values()];
            resolveOverlaps(list, CLUSTER_GAP);
            compactClusters(list, CLUSTER_GAP);
          }
          for (const c of C.values()) { c.x = c.tx; c.y = c.ty; }
          layoutDirty = true;
          if (inlineFocusKey && !userInteracted && C.has(inlineFocusKey)) {
            const fc = C.get(inlineFocusKey);
            userMoved = true;
            fit(true, (cl) => cl === fc, true);
          } else if (!userMoved) {
            fit(false);
          }
        }
      })
      .catch(() => { srvSettled = true; });
  } catch (_) { srvSettled = true; }
  function savePos() {
    if (!layoutDirty || !srvSettled) return;
    const now = performance.now(); if (now - lastSave < 1200) return;
    lastSave = now; layoutDirty = false;
    const o = {};
    for (const [k, v] of Object.entries(srvPos)) {
      if (!k.startsWith('dir:') && !k.startsWith('solo:') && !isTempKey(k) && !isScratchLayoutKey(k) && !k.startsWith(POS_PREFIX + 'dir:__debug__/') && !k.startsWith(RT_PREFIX + 'dir:__debug__/') && !k.startsWith(STYLE_PREFIX + 'dir:__debug__/') && !k.startsWith(ITEM_PREFIX + 'fake:') && !k.startsWith('color5:') && !k.startsWith(SPECIES_PREFIX + 'fake:')) o[k] = v;
    }
    for (const c of C.values()) {
      if (!c.placed || isTempKey(c.key)) continue;
      const x = Number.isFinite(c.tx) ? c.tx : c.x;
      const y = Number.isFinite(c.ty) ? c.ty : c.y;
      o[POS_PREFIX + c.key] = [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
      if (c.layRt) o[RT_PREFIX + c.key] = [Math.round(c.layRt), 0];
      if (Number.isInteger(c.style)) o[STYLE_PREFIX + c.key] = [c.style, Number.isFinite(c.styleSeq) ? c.styleSeq : c.style];
    }
    for (const e of S.values()) {
      if (isTempItem(e.id)) continue;
      if (e.lt) o[ITEM_PREFIX + e.id] = [Math.round(e.lt[0] * 10000) / 10, Math.round(e.lt[1] * 10000) / 10];
      if (e.species) {
        const si = FLOWER_POOL.indexOf(e.species);
        if (si >= 0) o[SPECIES_PREFIX + e.id] = [si, 0];
      }
    }
    srvPos = o;
    const j = JSON.stringify(o); if (j === lastJson) return; lastJson = j;
    try { localStorage.setItem('agentCanvas.pos', j); } catch (_) {}
    if (srvOk) { try { fetch('/api/layout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agent-Canvas': '1' }, body: j }).catch(() => {}); } catch (_) {} }
  }
  function relayoutClusters() {
    // posiciones estables entre recargas: las guardadas sirven de ancla preferida y solo ceden si chocan o crece un vecino
    const prevMinZoom = C.size ? canvasLimits().minZoom : 0;
    const wasOverview = !userMoved || (!selected && !followSelected && prevMinZoom > 0 && cam.tz <= prevMinZoom * 1.04);
    const saved = savedPosMap();
    for (const c of C.values()) {
      const q = !c.placed && !isTempKey(c.key) && saved[POS_PREFIX + c.key];
      if (q && Number.isFinite(q[0]) && Number.isFinite(q[1])) {
        c.tx = c.x = q[0]; c.ty = c.y = q[1]; c.placed = true; c.anchored = true;
      }
    }
    hydrateSavedItems(saved);
    const order = [...C.values()].sort((a, b) => (b.Rt || b.R) - (a.Rt || a.R) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const placedList = order.filter((c) => c.placed);
    for (const c of order) {
      if (c.placed) continue;
      const [px, py] = placeNewCluster(c, placedList, CLUSTER_GAP);
      c.tx = c.x = px; c.ty = c.y = py; c.placed = true; c.anchored = false;
      placedList.push(c);
      layoutDirty = true;
    }
    const list = [...C.values()];
    const res = resolveOverlaps(list, CLUSTER_GAP);
    const cmp = compactClusters(list, CLUSTER_GAP);
    if (res.moved || cmp.moved) layoutDirty = true;
    const b = bounds(null, true);
    const sig = b.map((v) => Math.round(v / 10)).join(',');
    if (sig !== lastBoundsSig) {
      lastBoundsSig = sig;
      if (wasOverview) fit(false);
    }
  }

  // Organic Garden meadow layout constrained strictly below the hill crest and inside the silhouette EDT.
  function layoutGarden(c, tops, edt) {
    const gItems = tops.map((e) => {
      const meta = FLORA_META[e.forceSpecies || e.species || 'cosmos'] || FLORA_META.cosmos;
      return { id: e.id, u: e.u, g: e.g ?? 0.55, heightMul: meta.heightMul, ltX: e.lt ? e.lt[0] : 0 };
    });
    const res = solveGardenItems({ edt, items: gItems, key: c.key, Rt: c.Rt, scale: SCALE[2] });
    for (const e of tops) {
      const pos = res.positions.get(e.id);
      if (pos) e.lg = [pos[0], pos[1]];
    }
    return res.Rt;
  }
  function layoutSolar(c, tops, edt) {
    const sItems = tops.map((e) => ({
      id: e.id,
      u: e.u,
      isMajor: e.level === 0 || isSolarMoon(e),
      parentId: e.link && S.get(e.link)?.cluster === c ? e.link : null,
    }));
    const res = solveSolarOrbits({ edt, items: sItems, key: c.key, Rt: c.Rt });
    c.solarLayout = res;
    return res.Rt;
  }
  // Organic scatter constrained to the exact silhouette EDT for Ink, Reef, Garden, and Solar footprints.
  function layoutCluster(c) {
    const tops = c.items.slice().sort((a, b) => (a.id < b.id ? -1 : 1));
    const sig = c.mixSig + '|' + tops.map((e) => e.id + ':' + e.u + ':' + (e.species || '') + ':' + (e.link || '')).join(',');
    if (c.laySig === sig) { if (c.layRt) c.Rt = c.layRt; return; }
    c.laySig = sig;
    const n = tops.length; if (!n) return;
    const saved = savedPosMap();
    const savedPositions = new Map();
    for (const e of tops) {
      if (!e.posAnchored && !isTempItem(e.id)) {
        const q = saved[ITEM_PREFIX + e.id];
        if (q && Number.isFinite(q[0]) && Number.isFinite(q[1])) {
          e.lt = e.lf = [q[0] / 1000, q[1] / 1000];
          e.posAnchored = true;
        }
      }
      if (e.lt && Number.isFinite(e.lt[0]) && Number.isFinite(e.lt[1])) savedPositions.set(e.id, [e.lt[0], e.lt[1]]);
    }
    const edt = clusterEDT(c);
    const minRt = c.solo ? 440 : 480;
    const prevRt = c.layRt || c.savedRt || 0;
    let res = solveClusterItems({
      edt,
      items: tops.map((e) => ({ id: e.id, u: e.u })),
      key: c.key,
      minRt,
      prevRt,
      savedPositions: savedPositions.size ? savedPositions : null,
    });
    c.Rt = res.Rt;
    for (const e of tops) {
      const pos = res.positions.get(e.id);
      if (pos) { e.lt = e.lf = [pos[0], pos[1]]; e.posAnchored = true; }
    }
    const gardenRt = layoutGarden(c, tops, edt);
    const solarRt = layoutSolar(c, tops, edt);
    const needRt = Math.max(gardenRt, solarRt);
    if (needRt > res.Rt) {
      res = solveClusterItems({
        edt,
        items: tops.map((e) => ({ id: e.id, u: e.u })),
        key: c.key,
        minRt: needRt,
        prevRt: needRt,
        savedPositions: savedPositions.size ? savedPositions : null,
      });
      c.Rt = res.Rt;
      for (const e of tops) {
        const pos = res.positions.get(e.id);
        if (pos) { e.lt = e.lf = [pos[0], pos[1]]; e.posAnchored = true; }
      }
      layoutGarden(c, tops, edt);
      layoutSolar(c, tops, edt);
    }
    if (c.layRt !== c.Rt) layoutDirty = true;
    c.layRt = c.Rt;
    if (!c.R || !c.placed) c.R = c.Rt;
    for (const e of tops) {
      const prev = savedPositions.get(e.id);
      if (!isTempItem(e.id) && e.lt && (!prev || Math.abs(prev[0] - e.lt[0]) > 0.0005 || Math.abs(prev[1] - e.lt[1]) > 0.0005)) layoutDirty = true;
    }
  }
  function setSessions(list) {
    lastList = list; const nowMs = Date.now(), seen = new Set();
    // clusters
    for (const c of C.values()) { c.items = []; }
    const groups = new Map();
    for (const s of list) {
      const key = s.cwd ? 'dir:' + s.cwd : 'solo:' + s.id;
      if (!groups.has(key)) groups.set(key, []); groups.get(key).push(s);
    }
    for (const [key, arr] of groups) {
      let c = C.get(key);
      if (!c) { c = { key, x: 0, y: 0, tx: 0, ty: 0, R: 120, placed: false, anchored: false, stain: [], stainKey: [], w: pinStyle != null ? [0, 1, 2, 3].map((j) => (j === pinStyle ? 1 : 0)) : [0.25, 0.25, 0.25, 0.25], items: [], tools: [], mixSig: '', firstSeen: Infinity }; C.set(key, c); }
      c.name = arr[0].cwd ? (arr[0].project || arr[0].cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop()) : 'Conversación suelta';
      c.solo = !arr[0].cwd; c.live = true;
      for (const s of arr) { const ts = s.firstActive || s.lastActive || 0; if (ts && ts < c.firstSeen) c.firstSeen = ts; }
      if (!Number.isFinite(c.firstSeen)) c.firstSeen = nowMs;
      c.Rt = c.layRt || (c.solo ? 440 : 480);
      if (!c.R || !c.placed) c.R = c.Rt;
      const tl = [...new Set(arr.map((s) => (s.tool === 'local' ? null : s.tool)).filter(Boolean))]; c.tools = tl.slice(0, 3); c.mixSig = c.tools.join('');
    }
    if (assignClusterStyles(C.values(), savedPosMap(), isTempKey)) layoutDirty = true;
    for (const [key, arr] of groups) {
      const c = C.get(key);
      if (pinStyle != null) c.w = [0, 1, 2, 3].map((j) => (j === pinStyle ? 1 : 0));
      const tops = arr.slice().sort((a, b) => (a.id < b.id ? -1 : 1)); // todos ocupan su sitio en la cuadrícula; el hilo solo se conecta a su agente con un haz
      tops.forEach((s, i) => assignItem(s, c, i, tops.length, nowMs, seen));
    }
    for (const e of S.values()) e.link = e.s && e.s.parentId && S.has(e.s.parentId) && e.s.parentId !== e.id ? e.s.parentId : null;
    for (const [k, c] of [...C]) if (!groups.has(k)) C.delete(k);
    for (const [id] of [...S]) if (!seen.has(id)) S.delete(id);
    assignItemSpecies(savedPosMap());
    for (const c of C.values()) layoutCluster(c);
    relayoutClusters();
  }
  function assignItem(s, c, i, n, nowMs, seen) {
    seen.add(s.id);
    let e = S.get(s.id); const evT = s.events?.length ? s.events[s.events.length - 1].t : s.lastActive;
    const basePhase = Number.isInteger(c.style) ? c.style : 0;
    if (!e) { const h = hashStr(s.id); e = { id: s.id, p: pinStyle != null ? pinStyle : basePhase, hold: 0, act: 0, burst: 9, drop: 9, reefT: 0, pulT: 0, reefSpd: 0.78 + ((h * 31) % 100) / 100 * 0.46, pulSpd: 0.82 + ((h * 57) % 100) / 100 * 0.38, lastEv: evT, hid: (h % 1000) / 1000, vis: 0, x: undefined, y: undefined, g: 0.3, wilt: 0, bloom: 0.2 }; S.set(s.id, e); if (pinStyle != null) { e.force = pinStyle; e.vis = 1; } }
    else if (evT > e.lastEv + 50) { e.burst = 0; e.lastEv = evT; }
    e.s = s; e.cluster = c; c.items.push(e); e.state = s.state; e.tool = s.tool; e.level = LEVEL[s.kind] ?? 0; e.u = SIZE[e.level];
    e.tp = basePhase;
    // el color dura lo que dura su causa: al resolverse vuelve a verde
    const nm = dbgColor.get(s.id) || STATUS_COLOR[s.status] || (s.state === 'working' ? 'indigo' : 'salvia');
    e._dbg = dbgColor.has(s.id);
    if (!e.cn) { e.cn = e.cprev = nm; e.ct = 1; }
    else if (nm !== e.cn) { e.cprev = e.cn; e.cn = nm; e.ct = 0; e.drop = 0; if (PULSE.has(nm)) spawnWave(c, COLORS[nm], Number.isFinite(e.x) ? e : null); }
    e.slot = i; e.n = n;
    e.g = dbg2.g ?? clamp(0.3 + (s.steps || 0) / 260, 0.3, 1);
    e.wilt = dbg2.wilt ?? 0;
    e.bloom = dbg2.bloom ?? clamp(0.15 + (s.events?.length || 0) / 14 * 0.85, 0.15, 1);
    e.ring = hashStr(s.id) % 3 === 0;
  }

  /* posición local (respecto al centro del cluster) en cada fase y mezcla continua */
  function phasePos(e, ph, t) {
    const c = e.cluster, R = c.R, n = Math.max(1, e.n), a = e.slot * 2.39996 + e.hid;
    const rr = Math.sqrt((e.slot + 0.5) / n);
    const lf = e.lf || [Math.cos(a) * 0.5 * rr, Math.sin(a) * 0.5 * rr];
    if (ph === 0) { const lt = e.lt || lf; return [lt[0] * R, lt[1] * R]; }
    if (ph === 1) { const lt = e.lt || lf; return [lt[0] * R, lt[1] * R]; }
    if (ph === 2) { const lg = e.lg || [((e.slot + 0.5) / n - 0.5) * 1.2, 0]; return [lg[0] * R, R * GARDEN_BASE_Y + lg[1] * R]; }
    const sol = c.solarLayout, orb = sol?.orbits?.get(e.id);
    if (orb) {
      const ang = orb.ang0 + (c.solarT ?? t) * orb.omega;
      e._solarAng = ang;
      e._solarDepth = Math.sin(ang);
      const [px, py] = solarOrbitPoint(orb.sunX, orb.sunY, orb.rx, orb.ry, orb.tilt, ang);
      return [px * R, py * R];
    }
    const rings = Math.max(3, Math.ceil(n / 3)), k = e.slot % rings, jj = Math.floor(e.slot / rings), mm = Math.max(1, Math.ceil(n / rings)), rx = R * (0.38 + 0.44 * k / rings), th = (jj / mm) * TAU + k * (TAU / rings) + e.hid * 0.35 + (c.solarT ?? t) * (0.06 / (0.7 + k * 0.3));
    e._solarAng = th; e._solarDepth = Math.sin(th);
    const [px, py] = solarOrbitPoint(0, 0, rx, rx * 0.52, -0.22, th);
    return [px, py];
  }
  function itemPos(e, t) {
    const p = clamp(e.p, 0, 3), i = Math.min(2, Math.floor(p)), f = sstep(p - i);
    const A = phasePos(e, i, t), B = phasePos(e, i + 1, t);
    return [lerp(A[0], B[0], f), lerp(A[1], B[1], f)];
  }

  /* ───── paso de simulación ───── */
  function step(dt) {
    angleT += dt;
    for (const e of S.values()) {
      if (e.hold > 0) e.hold -= dt;
      const tp = e.force != null ? e.force : e.hold > 0 ? 0 : e.tp;
      const dp = tp - e.p, mv = dbg2.speed * dt; e.p += Math.abs(dp) < mv ? dp : Math.sign(dp) * mv;
      const goal = e.state === 'working' ? 1 : 0.25;
      if (e.ct < 1) e.ct = Math.min(1, e.ct + dt / 2.2);
      e.act = lerp(e.act, dbg2.act ?? goal, 1 - Math.exp(-dt * 1.2)); e.vis = lerp(e.vis, 1, 1 - Math.exp(-dt * 1.1)); e.burst += dt; e.drop += dt;
      e.reefT = (e.reefT || 0) + dt * (0.9 + e.act * 1.4) * (e.reefSpd || 1);
      e.pulT = (e.pulT || 0) + dt * (1.2 + e.act * 1.6) * (e.pulSpd || 1);
    }
    for (const c of C.values()) { if (c.Rt) c.R += (c.Rt - c.R) * (1 - Math.exp(-dt * 1.1)); }
    for (const c of C.values()) {
      if (c.solarT === undefined) c.solarT = 0;
      c.solarT += dt;
    }
    for (const c of C.values()) {
      const w = [0, 0, 0, 0]; let tot = 0;
      for (const e of c.items) { const p = clamp(e.p, 0, 3), i = Math.min(2, Math.floor(p)), f = p - i, wt = LW[e.level] + 0.2; w[i] += (1 - f) * wt; w[i + 1] += f * wt; tot += wt; }
      for (let i = 0; i < 4; i++) c.w[i] = lerp(c.w[i], tot ? w[i] / tot : i === 0 ? 1 : 0, 1 - Math.exp(-dt * 3));
    }
    // posiciones de ítems
    const lk = 1 - Math.exp(-dt * 14);
    for (const e of S.values()) { const [lx, ly] = itemPos(e, angleT); e.lx = lx; e.ly = ly; }
    for (const e of S.values()) {
      const c = e.cluster, x = c.x + e.lx, y = c.y + e.ly;
      if (e.x === undefined || Number.isNaN(e.x)) { e.x = x; e.y = y; }
      else { e.x = lerp(e.x, x, lk); e.y = lerp(e.y, y, lk); }
    }
    // interpolación suave hacia las posiciones objetivo resueltas sin solapes
    const ck = 1 - Math.exp(-dt * 2.2);
    for (const c of C.values()) {
      if (Number.isFinite(c.tx)) c.x = lerp(c.x, c.tx, ck);
      if (Number.isFinite(c.ty)) c.y = lerp(c.y, c.ty, ck);
    }
    savePos();
  }

  /* ───── dibujo de formas ───── */
  const col = (e) => e._c || '#888';
  const reefCol = (e) => REEF_COLOR[e._cn] || col(e);
  const gardenCol = (e) => GARDEN_COLOR[e._cn] || col(e);
  const solarCol = (e) => SOLAR_COLOR[e._cn] || col(e);
  // Airy single-hue ink parameters faithful to tinta-en-agua.png, with 5% iterative nudges.
  const INK_STYLE = {
    siena:     { col: '#2e3033', innerCol: '#222426', lineCol: '#141517', washMul: 0.9, innerMul: 0.88, lineMul: 0.9, lwMul: 0.95, dotMul: 0.88 },
    indigo:    { col: '#00b8ff', innerCol: '#00a1f0', lineCol: '#0082d1', washMul: 1.26, innerMul: 1.26, lineMul: 1.37, lwMul: 1.0, dotMul: 1.05 },
    bermellon: { col: '#ff0800', innerCol: '#e00000', lineCol: '#bd0000', washMul: 1.0, innerMul: 1.0, lineMul: 1.02, lwMul: 0.98, dotMul: 1.0 },
    salvia:    { col: '#63ab72', innerCol: '#529a62', lineCol: '#3f834f', washMul: 1.2, innerMul: 1.18, lineMul: 1.26, lwMul: 0.98, dotMul: 1.0 },
    ocre:      { col: '#f2ba12', innerCol: '#e6a806', lineCol: '#d18e00', washMul: 1.34, innerMul: 1.3, lineMul: 1.48, lwMul: 1.02, dotMul: 1.1 },
    violeta:   { col: '#0000ff', innerCol: '#0000d9', lineCol: '#0000a8', washMul: 0.96, innerMul: 0.96, lineMul: 1.0, lwMul: 0.96, dotMul: 0.94 },
    garanza:   { col: '#ff0f99', innerCol: '#f20089', lineCol: '#d40074', washMul: 0.94, innerMul: 0.92, lineMul: 0.94, lwMul: 0.96, dotMul: 0.92 },
    plomo:     { col: '#e6ecf3', innerCol: '#c6d0dc', lineCol: '#68768a', blend: 'source-over', washMul: 1.75, innerMul: 1.25, lineMul: 1.75, lwMul: 1.06, dotMul: 1.2 },
  };
  function spriteHit(sp, thr = 72) {
    if (!sp || sp === PH) return null;
    if (sp._hb !== undefined) return sp._hb;
    const N = 48, tmp = mkCanvas(N, N), g = tmp.getContext('2d', { willReadFrequently: true });
    g.drawImage(sp, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data;
    let x0 = N, x1 = -1, y0 = N, y1 = -1;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (d[(y * N + x) * 4 + 3] >= thr) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < x0) return (sp._hb = null);
    const sx = sp.w / N, sy = sp.h / N;
    return (sp._hb = [((x0 + x1 + 1) * 0.5 - N * 0.5) * sx, ((y0 + y1 + 1) * 0.5 - N * 0.5) * sy, (x1 - x0 + 1) * 0.5 * sx, (y1 - y0 + 1) * 0.5 * sy]);
  }
  function setHit(e, ph, cx, cy, rx, ry) {
    if (!e._hb) e._hb = [null, null, null, null];
    e._hb[ph] = [cx, cy, rx, ry];
  }
  function isSolarMoon(e) {
    const hasAlertCol = e._dbg || (e._cn && e._cn !== 'indigo' && e._cn !== 'salvia');
    return hasAlertCol || (hashStr(e.id) % 3) === 0;
  }
  function formInk(e, x, y, u, a, t) {
    const st = INK_STYLE[e._cn];
    const c1 = st?.col || col(e);
    const lineCol = st?.lineCol || c1;
    const innerCol = st?.innerCol || c1;
    const blend = st?.blend || 'multiply';
    const washMul = st?.washMul ?? 1, innerMul = st?.innerMul ?? washMul, lineMul = st?.lineMul ?? 1;
    const lw = 1.5 * (st?.lwMul ?? 1), dotMul = st?.dotMul ?? 1;
    const sp = spr('ink13' + e.id + e._cn, u * 5.6, u * 5.6, (g) => {
      const r = rngf(hashStr(e.id));
      inkDrop(g, r, 0, 0, u * 1.25, c1, 1300, lw, u * 2.8, { lineCol, innerCol, blend, washMul, innerMul, lineMul });
      for (let i = 0; i < 10; i++) {
        g.fillStyle = rgba(lineCol, Math.min(1, r.U(0.2, 0.55) * ITEM_OPACITY * dotMul));
        g.beginPath(); g.arc(r.G() * u * 1.3, r.G() * u * 1.3, r.U(0.6, 2.6), 0, TAU); g.fill();
      }
    }, 0.8);
    const sc = (1 + 0.03 * Math.sin(t * 0.8 + e.hid * 9)) * 1;
    const rot = t * 0.03 + e.hid * 6;
    const hb = spriteHit(sp, 68);
    if (hb) {
      const cs = Math.cos(rot), sn = Math.sin(rot);
      setHit(e, 0, (hb[0] * cs - hb[1] * sn) * sc, (hb[0] * sn + hb[1] * cs) * sc, Math.hypot(hb[2] * cs, hb[3] * sn) * sc, Math.hypot(hb[2] * sn, hb[3] * cs) * sc);
    }
    ctx.save(); ctx.globalCompositeOperation = blend; blit(sp, x, y, sc, rot, clamp(a * 0.9 * ITEM_OPACITY * (st?.alpha ?? 1), 0, 1)); ctx.restore();
  }
  const GRAIN = Math.min(30, Math.max(0, +new URLSearchParams(location.search).get('grano') || 7));
  let sgPat = null;
  function screenGrainPat() { // tile de ruido de 256×256 px de pantalla, creado una vez
    if (sgPat) return sgPat; const N = 256, g = mkCanvas(N, N), x = g.getContext('2d'), im = x.createImageData(N, N), d = im.data;
    for (let i = 0, o = 0; i < N * N; i++, o += 4) { const v = Math.random() < 0.5 ? 0 : 255; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = Math.abs(Math.random() + Math.random() + Math.random() - 1.5) * 2 * GRAIN; }
    x.putImageData(im, 0, 0); sgPat = ctx.createPattern(g, 'repeat'); if (sgPat && sgPat.setTransform && DPR > 1) sgPat.setTransform(new DOMMatrix([DPR, 0, 0, DPR, 0, 0])); return sgPat;
  }
  // Caja geométrica aproximada de cada mata sin parchear ctx.drawImage.
  function updateGardenBounds(e, hw, top) {
    const sig = [e.level || 0, Math.round((e.g || 0) * 4), Math.round((e.wilt || 0) * 4), Math.round(e.u || 0)].join(':');
    const tol = e.u * 0.25;
    if (e.gsig !== sig || !e.gb) {
      e.gsig = sig; e.fTop = top; e.fHw = hw;
      e.gb = new Map([[0, [-hw, -top, hw, 0]]]);
      e.gbv = (e.gbv || 0) + 1;
      return;
    }
    if (top > (e.fTop || 0) + tol || hw > (e.fHw || 0) + tol) {
      e.fTop = Math.max(e.fTop || 0, top); e.fHw = Math.max(e.fHw || 0, hw);
      e.gb.set(0, [-e.fHw, -e.fTop, e.fHw, 0]);
      e.gbv++;
    }
  }
  // cielo del Jardín: semillas repartidas de forma uniforme (blue-noise por "mejor candidato"), SIEMPRE dentro de la mancha y solo por encima de la parte alta real de las flores. Se recalcula cuando cambia la disposición de las matas (clave con la posición objetivo de cada una)
  function skyField(c) {
    const Rm = c.Rt || c.R, sil = silhouette(c), rr = Rm * 0.021, pad = rr * 1.15 + Rm * 0.012, flora = []; // pad: radio de la semilla + su vaivén
    let ver = 0;
    for (const o of C.values()) for (const e of o.items) {
      if (!e.gb || (o !== c && Math.hypot(o.x - c.x, o.y - c.y) > (o.R + c.R) * 1.7)) continue;
      const p = phasePos(e, 2, 0), ox = o.x + p[0] - c.x, oy = o.y + p[1] - c.y; ver += e.gbv;
      for (const q of e.gb.values()) flora.push([ox + (q[0] + q[2]) / 2, oy + (q[1] + q[3]) / 2, (q[2] - q[0]) * 0.46 + pad, (q[3] - q[1]) * 0.46 + pad]); // elipse inscrita en la caja
    }
    const key = c.silKey + ':' + ver + ':' + Math.round(flora.reduce((n, f) => n + f[0] + f[1], 0) / 40);
    if (c.sky && c.sky.key === key) return c.sky;
    const N = 96, size = Rm * 3.0, cell = size / N, g = mkCanvas(N, N).getContext('2d', { willReadFrequently: true });
    g.drawImage(sil, 0, 0, N, N); const d = g.getImageData(0, 0, N, N).data, dist = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) dist[i] = d[i * 4 + 3] > 128 ? 1e3 : 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; if (dist[i] === 0) continue; let m = dist[i]; if (x === 0 || y === 0) m = 1; else m = Math.min(m, dist[i - 1] + 1, dist[i - N] + 1, dist[i - N - 1] + 1.41, x < N - 1 ? dist[i - N + 1] + 1.41 : 1); dist[i] = m; }
    for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) { const i = y * N + x; if (dist[i] === 0) continue; let m = dist[i]; if (x === N - 1 || y === N - 1) m = 1; else m = Math.min(m, dist[i + 1] + 1, dist[i + N] + 1, dist[i + N + 1] + 1.41, x > 0 ? dist[i + N - 1] + 1.41 : 1); dist[i] = m; }
    const room = (px, py) => { const gx = Math.floor((px + size / 2) / cell), gy = Math.floor((py + size / 2) / cell); return gx < 0 || gy < 0 || gx >= N || gy >= N ? 0 : dist[gy * N + gx] * cell; }; // distancia (px) hasta el borde de la mancha
    const hill = (px) => gardenHillY(px / Rm) * Rm;
    const mS = rr * 2.3 + Rm * 0.02 + cell * 0.6;
    let topY = 1e9; for (let y = 0; y < N && topY === 1e9; y++) for (let x = 0; x < N; x++) if (dist[y * N + x] > 0) { topY = (y + 0.5) * cell - size / 2; break; } // borde alto de la mancha: ahí van el título y el contador, sin semillas
    const skyOk = (px, py) => { if (py > hill(px) - rr * 2.2 || py < topY + rr * 8) return false; for (const f of flora) if (((px - f[0]) / f[2]) ** 2 + ((py - f[1]) / f[3]) ** 2 < 1) return false; return true; }; // fuera de todo lo que dibujan las flores (también entre matas)
    const candS = []; // centros de celda válidos
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const px = (x + 0.5) * cell - size / 2, py = (y + 0.5) * cell - size / 2, rm = dist[y * N + x] * cell; if (rm >= mS && skyOk(px, py)) candS.push([px, py]); }
    let sd = (hashStr(c.key) % 2147483646) + 1; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    // mejor candidato: cada punto nuevo es el más alejado de los ya puestos entre varios candidatos al azar → reparto uniforme, sin grupos ni huecos grandes
    const spread = (cand, n, ok, minSep = 0) => { const out = []; if (!cand.length) return out; for (let k = 0; k < n; k++) { let best = null, bd = -1; for (let t = 0; t < 10; t++) { const q = cand[Math.floor(rnd() * cand.length)], px = q[0] + (rnd() - 0.5) * cell, py = q[1] + (rnd() - 0.5) * cell; if (!ok(px, py)) continue; let m = 1e9; for (const o of out) m = Math.min(m, Math.hypot(o[0] - px, o[1] - py)); if (m < minSep) continue; if (m > bd) { bd = m; best = [px, py]; } } if (best) out.push(best); } return out; };
    const areaS = candS.length * cell * cell, spS = Rm * 0.21, nS = Math.max(0, Math.min(22, Math.round(areaS / (spS * spS * 1.4))));
    const seeds = spread(candS, nS, (px, py) => room(px, py) >= mS && skyOk(px, py), rr * 5.0);
    return (c.sky = { key, seeds, candS, spS });
  }
  // grano de película cacheado (128×128) para no generar ruido por píxel en cada sprite
  let filmPat = null;
  function filmGrain(g, _r, amt) {
    if (!filmPat) {
      const N = 128, tmp = mkCanvas(N, N), tg = tmp.getContext('2d'), im = tg.createImageData(N, N), d = im.data;
      const rr = rngf(991);
      for (let i = 0, o = 0; i < N * N; i++, o += 4) { const v = rr.R() < 0.5 ? 0 : 255; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = Math.abs(rr.R() + rr.R() + rr.R() - 1.5) * 2 * amt * 2.2; }
      tg.putImageData(im, 0, 0); filmPat = g.createPattern(tmp, 'repeat');
    }
    if (!filmPat) return;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop'; g.fillStyle = filmPat; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.restore();
  }
  // trazo granulado: patrón de ruido del color (huecos aleatorios de opacidad) para que los tentáculos también lleven grano
  const grainPats = new Map();
  function grainPat(c) {
    let p = grainPats.get(c); if (p) return p;
    const tl = mkCanvas(64, 64), tg = tl.getContext('2d', { willReadFrequently: true }); tg.fillStyle = c; tg.fillRect(0, 0, 64, 64);
    const im = tg.getImageData(0, 0, 64, 64), d = im.data; for (let i = 0; i < 64 * 64; i++) { const v = Math.random(); d[i * 4 + 3] = v < 0.3 ? 40 + v * 300 : 255; if (v > 0.93) { d[i * 4] = 255; d[i * 4 + 1] = 255; d[i * 4 + 2] = 255; } }
    tg.putImageData(im, 0, 0); p = ctx.createPattern(tl, 'repeat'); grainPats.set(c, p); return p;
  }
  function reefDepth(e) {
    const h = (hashStr(e.id + ':z') % 1000) / 1000;
    return clamp(0.20 + 0.76 * Math.pow(h, 1.05), 0.2, 0.96);
  }
  function formReef(e, x, y, u, a, t) {
    const c0 = reefCol(e);
    const c1 = mix(c0, '#ffffff', 0.18), c2 = mix(c0, '#ffffff', 0.6);
    const act = e.act, hB = (e.hid * 13.7) % 1, hT = (e.hid * 29.3) % 1;
    const pul = 0.5 + 0.5 * Math.sin(e.pulT + e.hid * 6.28);
    const bob = Math.sin(t * (0.64 + hB * 0.38) + e.hid * 5) * u * (0.03 + hB * 0.025);
    const tilt = ((e.hid * 2 - 1) * 0.25) + Math.sin(t * (0.42 + hT * 0.32) + e.hid * 6.28) * (0.024 + hT * 0.028);
    const zDepth = reefDepth(e);
    const isHero = zDepth >= 0.74;
    const depthScale = 0.62 + 0.68 * Math.pow(zDepth, 1.12);
    const cl = e.cluster;
    // Keep threads readable without overpowering agents, and cap bell size on tiny 1–2 item clusters.
    const uNorm = e.level === 0 ? u : Math.max(u, 118 * SCALE[1]);
    let R = uNorm * depthScale * 1.08;
    if (cl && cl.R) R = Math.min(R, cl.R * 0.22);
    const bellVar = hashStr(e.id) % 5;
    const rB = Math.round(R / 14);
    const sp = spr(`reef14:${e._cn}:${bellVar}:${rB}`, R * 6.4, R * 5.6, (g) => {
      const r = rngf(5100 + bellVar * 137);
      wc(g, r, 0, -R * 0.05, R * 2.05, mix(c0, '#071c36', 0.44), { layers: 16, alpha: 0.021, ir: 0.46, edge: 0.05, edgeW: 1.5 });
      wc(g, r, R * 0.18, R * 0.14, R * 1.35, mix(c0, '#0b2442', 0.68), { layers: 10, alpha: 0.014, ir: 0.42 });
      for (let k = 0; k < 60; k++) { const an = r.U(0, TAU), d = Math.abs(r.G()) * R * 1.65; g.fillStyle = rgba(mix(c0, '#081c36', 0.45), r.U(0.025, 0.09)); g.beginPath(); g.arc(Math.cos(an) * d, Math.sin(an) * d * 0.85, r.U(0.5, 1.7), 0, TAU); g.fill(); }
      g.save(); g.globalCompositeOperation = 'screen';
      wc(g, r, 0, 0, R * 2.15, c0, { layers: 8, alpha: 0.014, ir: 0.34 });
      dome(g, r, 0, 0, R, c0, 36, 0.045); dome(g, r, 0, R * 0.04, R * 0.82, c1, 16, 0.04, 0.74); dome(g, r, 0, R * 0.05, R * 0.58, '#ffffff', 12, 0.035, 0.7); dome(g, r, 0, 0, R * 1.12, c0, 8, 0.025);
      g.lineCap = 'round'; for (let k = 0; k < 11; k++) { const f = (k / 10) * 2 - 1, ax = f * R * 0.95; g.strokeStyle = rgba(c2, 0.16); g.lineWidth = Math.max(0.6, R * 0.012); g.beginPath(); g.moveTo(f * R * 0.15, -R * 0.72); g.quadraticCurveTo(ax * 0.9, -R * 0.45, ax, R * 0.02); g.stroke(); }
      g.strokeStyle = rgba(c2, 0.28); g.lineWidth = Math.max(0.7, R * 0.016); g.beginPath(); for (let k = 0; k <= 26; k++) { const f = k / 26, px = (f * 2 - 1) * R * 1.02, py = R * 0.02 + Math.sin(k * 1.9) * R * 0.03; k ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke();
      for (let k = 0; k < 180; k++) { const an = Math.PI + r.U(0, Math.PI), d = Math.sqrt(r.U(0, 1)) * R * 0.95; g.fillStyle = rgba(r.U(0, 1) < 0.5 ? '#ffffff' : c2, r.U(0.18, 0.6)); g.beginPath(); g.arc(Math.cos(an) * d, Math.sin(an) * d * 0.74 + R * 0.04, r.U(0.5, 1.8), 0, TAU); g.fill(); }
      for (let k = 0; k < 90; k++) { const an = r.U(0, TAU), d = Math.sqrt(r.U(0, 1)) * R * 1.85; g.fillStyle = k % 2 ? rgba(c2, r.U(0.05, 0.16)) : rgba('#04101e', r.U(0.05, 0.14)); g.beginPath(); g.arc(Math.cos(an) * d, Math.sin(an) * d * 0.85 - R * 0.05, r.U(1.0, 2.4), 0, TAU); g.fill(); }
      g.restore();
      filmGrain(g, r, 9);
    });
    const sx = 1 + 0.042 * pul, sy = 1 - 0.068 * pul;
    // Tight geometric hitbox aligned with rotated bell dome + upper oral arms (never bloated by outer stain).
    const localCy = -R * 0.24 * sy;
    const cs = Math.cos(tilt), sn = Math.sin(tilt);
    setHit(e, 1, -localCy * sn, localCy * cs + bob, R * 1.08 * sx, R * 0.82 * sy);
    const lenRatio = 2.6 + 2.8 * Math.pow(e.hid, 1.15);
    const L = R * lenRatio * (isHero ? 1.12 : 1.0);
    const depthOp = lerp(0.68, 1.0, clamp(zDepth, 0, 1));
    const al = clamp(a * depthOp, 0, 1);

    ctx.save();
    ctx.translate(x, y + bob);
    ctx.rotate(tilt);

    ctx.save();
    ctx.scale(sx, sy);
    blit(sp, 0, -R * 0.18, 1, 0, clamp(al * (0.88 + 0.12 * act), 0, 1));
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const tp = e.reefT, by0 = -R * 0.14, pc0 = grainPat(c0);
    const strand = (pts, wmax, fillSt, alpha, sc) => {
      const Lf = [], Rg = [], n = pts.length - 1;
      for (let j = 0; j <= n; j++) { const f = j / n, p0 = pts[Math.max(0, j - 1)], p1 = pts[Math.min(n, j + 1)], tx = p1[0] - p0[0], ty = p1[1] - p0[1], tl = Math.hypot(tx, ty) || 1, w = Math.max(0.25, wmax * sc * Math.pow(Math.sin(Math.PI * f), 0.8)); Lf.push([pts[j][0] - ty / tl * w, pts[j][1] + tx / tl * w]); Rg.push([pts[j][0] + ty / tl * w, pts[j][1] - tx / tl * w]); }
      ctx.fillStyle = fillSt; ctx.globalAlpha = alpha; ctx.beginPath(); Lf.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); for (let j = n; j >= 0; j--) ctx.lineTo(Rg[j][0], Rg[j][1]); ctx.closePath(); ctx.fill();
    };
    let sd = 0;
    for (const [gx, cnt] of [[-0.58, 3], [0, 2], [0.58, 3]]) {
      for (let k = 0; k < cnt; k++) {
        sd++; const ph = gx * 3.1 + e.hid * 7 + k * 0.55, x0 = (gx + (k - (cnt - 1) / 2) * 0.1) * R, len = L * (0.82 + 0.18 * Math.sin(sd * 2.3) + (cnt === 2 ? 0.08 : 0)), amp = R * (0.2 + 0.05 * (sd % 3)), fq = 5.2 + (sd % 3) * 0.6, wmax = R * (0.044 + 0.011 * ((sd + 1) % 3)), tSpd = 0.86 + ((sd * 37 + Math.round(e.hid * 97)) % 17) / 16 * 0.28;
        const pts = []; for (let j = 0; j <= 30; j++) { const f = j / 30; pts.push([x0 * (1 + 0.12 * f) + Math.sin(f * fq - tp * tSpd + ph) * amp * Math.min(1, f * 2.2) + Math.sin(f * fq * 2.1 - tp * tSpd * 1.3 + ph * 2) * amp * 0.12 * f, by0 + f * len]); }
        strand(pts, wmax, rgba(c0, 1), 0.13 * al, 2.6); strand(pts, wmax, pc0, 0.92 * al, 1); strand(pts, wmax, rgba(c2, 1), 0.48 * al, 0.28);
      }
    }
    ctx.globalAlpha = 1;
    for (let k = 0; k < 26; k++) { const pSpd = 0.11 + ((k * 23 + Math.round(e.hid * 61)) % 11) / 10 * 0.12; const ang = e.hid * 40 + k * 2.4 + t * pSpd * (0.8 + (k % 3) * 0.6), d = R * (0.8 + (k % 6) * 0.3); const px = Math.cos(ang) * d * 1.3, py = R * 0.9 + Math.sin(ang * 1.3) * d * 0.8; ctx.fillStyle = rgba(k % 3 ? c1 : c2, (0.26 + 0.32 * (k % 4) / 3) * al); ctx.beginPath(); ctx.ellipse(px, py, Math.max(1.2, R * (0.02 + 0.02 * (k % 3))), Math.max(0.6, R * 0.012), 0.3 + k, 0, TAU); ctx.fill(); }
    ctx.restore();
    ctx.restore();
  }
  function formGarden(e, x, y, u, a, t) {
    const species = e.forceSpecies || e.species || 'cosmos';
    const meta = FLORA_META[species] || FLORA_META.cosmos;
    const g = e.g, wilt = e.wilt, level = Math.min(3, e.level || 0), nst = meta.stemCounts[level];
    const yRel = e.lg ? (GARDEN_BASE_Y + e.lg[1]) - gardenHillY(e.lg[0]) : 0.4;
    const depth = clamp(0.32 + yRel * 1.12, 0.32, 1.0);
    const depthScale = lerp(0.88, 1.05, depth);
    const open = (0.38 + 0.62 * e.bloom) * (1 - 0.45 * wilt) * depthScale;
    const c1 = gardenCol(e), dryOn = wilt > 0.04, isPlomo = hexLum(c1) > 0.78;
    const idHash = hashStr(e.id);
    ctx.save();
    const rootW = u * (1.2 + nst * 0.42);
    const sg = ctx.createRadialGradient(x, y + u * 0.06, u * 0.08, x, y + u * 0.08, rootW);
    sg.addColorStop(0, `rgba(46,66,40,${(0.36 * a).toFixed(3)})`);
    sg.addColorStop(0.55, `rgba(70,94,56,${(0.14 * a).toFixed(3)})`);
    sg.addColorStop(1, 'rgba(70,94,56,0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.ellipse(x, y + u * 0.08, rootW, u * 0.38, 0, 0, TAU); ctx.fill();

    const gapMul = species === 'iris' ? 0.68 : 0.72;
    const st = [];
    for (let k = 0; k < nst; k++) {
      const hk = rngf(idHash + 40 + k), off = (k - (nst - 1) / 2) * u * gapMul + hk.G() * u * 0.1;
      const H = u * gardenStemHeightFactor(g, meta.heightMul) * (0.76 + 0.40 * hk.U(0, 1)) * depthScale;
      const sway = Math.sin(t * 0.7 + e.hid * 6 + k * 1.3) * u * 0.12 + wilt * u * 0.5, bx = x + off, by = y;
      const spread = off * 0.30;
      st.push({ k, hk, bx, by, tx: bx + sway + spread, ty: by - H, cx: bx + sway * 0.22 + spread * 0.24, cy: by - H * 0.55, H });
    }
    const uB = Math.round(u / 12);
    for (const s of st) {
      const lv = (idHash + s.k) % 4;
      const lf = spr(`bl2:${uB}:${lv}:g`, u * 4.4, u * 1.6, (gg) => drawBaseLeaf(gg, rngf(700 + lv * 37), u, 0));
      const lb = dryOn ? spr(`bl2:${uB}:${lv}:b`, u * 4.4, u * 1.6, (gg) => drawBaseLeaf(gg, rngf(700 + lv * 37), u, 1)) : null;
      if (lf !== PH) for (let q = 0; q < 2; q++) {
        const side = (q + s.k) % 2 ? 1 : -1;
        const ang = -Math.PI / 2 + side * (0.42 + q * 0.30 + (s.hk.R() * 0.2) + wilt * 0.35);
        const sc = 0.92 + 0.3 * g;
        ctx.save(); ctx.translate(s.bx, s.by); ctx.rotate(ang); ctx.scale(sc, sc);
        ctx.globalAlpha = a * (1 - wilt); ctx.drawImage(lf, -lf.w / 2, -lf.h / 2, lf.w, lf.h);
        if (lb && lb !== PH) { ctx.globalAlpha = a * wilt; ctx.drawImage(lb, -lb.w / 2, -lb.h / 2, lb.w, lb.h); }
        ctx.restore();
      }
      ctx.globalAlpha = a; drawStem(ctx, s.bx, s.by, s.cx, s.cy, s.tx, s.ty, Math.max(1.5, u * 0.062), wilt);
      if (lf !== PH) {
        const nPairs = s.H > u * 4.8 ? 3 : s.H > u * 2.9 ? 2 : 1;
        for (let p = 0; p < nPairs; p++) {
          const f = nPairs === 3 ? 0.26 + p * 0.22 : 0.36 + p * 0.24, m = 1 - f;
          const lx = m * m * s.bx + 2 * m * f * s.cx + f * f * s.tx;
          const ly = m * m * s.by + 2 * m * f * s.cy + f * f * s.ty;
          const rl = rngf(idHash + 95 + s.k * 11 + p);
          const sc = (0.58 - p * 0.12) * (0.9 + 0.2 * g);
          for (const sd of [-1, 1]) {
            ctx.save(); ctx.translate(lx, ly); ctx.rotate(-Math.PI / 2 + sd * rl.U(0.68, 1.08) + wilt * 0.3); ctx.scale(sc, sc);
            ctx.globalAlpha = a * (1 - wilt); ctx.drawImage(lf, -lf.w / 2, -lf.h / 2, lf.w, lf.h);
            if (lb && lb !== PH) { ctx.globalAlpha = a * wilt; ctx.drawImage(lb, -lb.w / 2, -lb.h / 2, lb.w, lb.h); }
            ctx.restore();
          }
        }
      }
    }
    let top = 0, hw = 0;
    let gx0 = Infinity, gx1 = -Infinity, gy0 = 0, gy1 = 0;
    for (const s of st) {
      const fo = open * (0.85 + 0.25 * s.hk.U(0, 1));
      const sw = u * 4.4;
      const fv = (idHash + s.k) % 3;
      const solidBit = species === 'cosmos' ? (s.k % 2) : 0;
      const mk = (dry) => spr(`flov8:${species}:${dry ? 'B' : 'G'}:${e._cn}:${uB}:${fv}:${solidBit}`, sw, sw, (gg) => {
        const rr = rngf(900 + fv * 89 + solidBit * 17);
        if (isPlomo && !dry) wc(gg, rr, 0, 0, u * 1.22, '#8b9db4', { layers: 5, alpha: 0.055, ir: 0.26 });
        if (species === 'sunburst') drawSunburstHead(gg, rr, u, { dry, tint: c1, R: u * 1.62 });
        else if (species === 'iris') drawIrisHead(gg, rr, u, { dry, tint: c1, R: u * 1.48 });
        else if (species === 'anemone') drawAnemoneHead(gg, rr, u, { dry, tint: c1, R: u * 1.48 });
        else if (species === 'dahlia') drawDahliaHead(gg, rr, u, { dry, tint: c1, R: u * 1.56 });
        else if (species === 'hibiscus') drawHibiscusHead(gg, rr, u, { dry, tint: c1, R: u * 1.62 });
        else if (species === 'daffodil') drawDaffodilHead(gg, rr, u, { dry, tint: c1, R: u * 1.54 });
        else if (species === 'clematis') drawClematisHead(gg, rr, u, { dry, tint: c1, R: u * 1.6 });
        else if (species === 'orchid') drawOrchidHead(gg, rr, u, { dry, tint: c1, R: u * 1.52 });
        else drawFlowerHead(gg, rr, u, { dry, tint: c1, solid: solidBit === 0 });
      });
      const fl = mk(0), fb = dryOn ? mk(1) : null; if (fl === PH) continue;
      const tilt = ((s.tx - s.bx) / Math.max(1, s.H)) * 0.28;
      ctx.save(); ctx.translate(s.tx, s.ty); ctx.rotate(wilt * 0.7 + tilt + Math.sin(t * 0.8 + e.hid + s.k) * 0.05);
      ctx.scale(1, 0.86);
      ctx.globalAlpha = a * (1 - wilt); ctx.drawImage(fl, -fl.w * fo / 2, -fl.h * fo / 2, fl.w * fo, fl.h * fo);
      if (fb && fb !== PH) { ctx.globalAlpha = a * wilt; ctx.drawImage(fb, -fb.w * fo / 2, -fb.h * fo / 2, fb.w * fo, fb.h * fo); }
      top = Math.max(top, s.by - s.ty + sw * 0.5 * fo * 0.86);
      hw = Math.max(hw, Math.abs(s.tx - x) + sw * 0.5 * fo);
      const fh = spriteHit(fl, 60);
      if (fh) {
        const fx = s.tx - x + fh[0] * fo, fy = s.ty - y + fh[1] * fo * 0.86;
        const rx = fh[2] * fo, ry = fh[3] * fo * 0.86;
        gx0 = Math.min(gx0, fx - rx, s.bx - x);
        gx1 = Math.max(gx1, fx + rx, s.bx - x);
        gy0 = Math.min(gy0, fy - ry);
        gy1 = Math.max(gy1, fy + ry, 0);
      }
      ctx.restore();
    }
    const rg = rngf(idHash + 501);
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const gx = x + (i / 5 - 0.5) * rootW * 1.12 + rg.G() * u * 0.14;
      const gh = u * rg.U(0.50, 1.05);
      const lean = (rg.U(-0.42, 0.42) + Math.sin(t * 0.75 + e.hid * 5 + i) * 0.08) * gh;
      ctx.strokeStyle = rgba(i % 2 ? '#7ea460' : '#4f7846', 0.68 * a);
      ctx.lineWidth = Math.max(0.9, u * 0.034);
      ctx.beginPath(); ctx.moveTo(gx, y + u * 0.06); ctx.quadraticCurveTo(gx + lean * 0.4, y - gh * 0.55, gx + lean, y - gh); ctx.stroke();
    }
    if (gx1 >= gx0) setHit(e, 2, (gx0 + gx1) * 0.5, (gy0 + gy1) * 0.5, Math.max(u * 0.9, (gx1 - gx0) * 0.5), Math.max(u * 0.9, (gy1 - gy0) * 0.5));
    updateGardenBounds(e, hw, top);
    ctx.restore();
  }
  function formSolar(e, x, y, u, a) {
    // Watercolor blot planets strictly colored by status pigment (matching Tinta/Arrecife/Jardín hues).
    // Body sprite is keyed by stable target radius (no light-angle bin) so orbiting never flickers or snaps.
    const c = e.cluster, R = c?.R || 480, targetR = c?.Rt || R;
    const sol = c?.solarLayout;
    const isMajor = e.level === 0 || isSolarMoon(e);
    const c1 = solarCol(e);
    const rad = solarPlanetRadiusNorm(e.u, R, isMajor, sol?.rings?.length || 0) * R;
    const refRad = solarPlanetRadiusNorm(e.u, targetR, isMajor, sol?.rings?.length || 0) * targetR;
    const rBin = Math.max(1, Math.round(refRad / 12));
    const sc = rad / refRad;
    const sunX = (c?.x || 0) + (sol?.sunX || 0) * R;
    const sunY = (c?.y || 0) + (sol?.sunY || 0) * R;
    const darkAng = Math.atan2(y - sunY, x - sunX);
    const ringTilt = -0.14 - ((hashStr(e.id) % 32) / 100);
    const ringed = e.ring || e.level === 0;
    // Generous 6× box + radial feather in paintSolarPlanet prevents hard sprite edge clipping.
    const sp = spr(`sol4:${e.id}:${e._cn}:${rBin}:${e.level === 0 ? 'm' : 'p'}`, refRad * 6.0, refRad * 6.0, (g) => {
      const rg = rngf(hashStr(e.id) + 17);
      paintSolarPlanet(g, rg, refRad, c1, { featured: e.level === 0 });
      filmGrain(g, rg, 6);
    });
    const shSp = spr(`solsh:${e._cn}:${rBin}`, refRad * 2.2, refRad * 2.2, (g) => {
      paintSolarShadow(g, rngf(hashStr(e._cn) + 89), refRad, c1);
    });
    setHit(e, 3, 0, 0, rad * 1.12, rad * 1.12);
    if (ringed) drawSolarRingHalf(ctx, x, y, rad, ringTilt, c1, a, e.hid, 'back');
    blit(sp, x, y, sc, 0, a);
    blit(shSp, x, y, sc, darkAng, a);
    if (ringed) drawSolarRingHalf(ctx, x, y, rad, ringTilt, c1, a, e.hid, 'front');
  }
  const BOB_DUR = 2.6;
  const FORMS = [formInk, formReef, formGarden, formSolar];
  const SCALE = [1.85, 2.55, 1.28, 1.0];

  /* ───── render ───── */
  let labelEntries = [], hoverLabel = null; // nombres de proyecto tal como se han dibujado, para poder pulsarlos
  function measureClusterLabel(c) {
    const a = clamp(1.3 - cam.z * 0.5, 0.58, 0.96);
    let fs = clamp(c.R * 0.145, 11.5 / cam.z, 44 / cam.z);
    ctx.save();
    ctx.font = `italic 600 ${fs}px "Iowan Old Style","Palatino Linotype",Georgia,serif`;
    let titleW = ctx.measureText(c.name).width;
    const maxW = Math.max(c.R * 3.2, 140 / cam.z);
    if (titleW > maxW) {
      const shrink = Math.max(0.62, maxW / titleW);
      fs = Math.max(9.5 / cam.z, fs * shrink);
      ctx.font = `italic 600 ${fs}px "Iowan Old Style","Palatino Linotype",Georgia,serif`;
      titleW = ctx.measureText(c.name).width;
    }
    ctx.restore();
    const labelW = Math.max(titleW, fs * 2.2);
    const profile = clusterProfile(c);
    const { lx, ly } = computeLabelAnchor({ profile, cx: c.x, cy: c.y, R: c.R, labelW, fs, zoom: cam.z });
    return { c, a, fs, labelW, titleW, lx, ly };
  }
  function drawClusterLabelEntry(L) {
    const { c, a, fs, titleW, lx, ly } = L;
    const lit = c.key === hoverLabel;
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `italic 600 ${fs}px "Iowan Old Style","Palatino Linotype",Georgia,serif`;
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3 / cam.z, fs * 0.24);
    ctx.strokeStyle = 'rgba(233,232,227,0.88)';
    ctx.globalAlpha = lit ? 1 : a;
    ctx.strokeText(c.name, lx, ly);
    ctx.fillStyle = 'rgba(42,36,30,.88)';
    ctx.fillText(c.name, lx, ly);
    if (lit) { // subrayado a tinta: el nombre se puede pulsar
      ctx.strokeStyle = 'rgba(42,36,30,.6)'; ctx.lineCap = 'round'; ctx.lineWidth = 1.3 / cam.z;
      const y = ly + fs * 0.46;
      ctx.beginPath(); ctx.moveTo(lx - titleW * 0.5, y); ctx.quadraticCurveTo(lx, y + fs * 0.07, lx + titleW * 0.5, y - fs * 0.02); ctx.stroke();
    }
    ctx.restore();
  }
  const STAIN_FALLBACK = ['rgba(196,174,144,0.22)', 'rgba(20,76,104,0.24)', 'rgba(130,174,116,0.22)', 'rgba(84,132,140,0.22)'];
  function draw(t) {
    if (!paper) return;
    frameDeadline = performance.now() + 9; builtThisFrame = 0; pendingBuilds = false;
    let stainsBuilt = 0;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.drawImage(paper, 0, 0, W, H);
    ctx.setTransform(DPR * cam.z, 0, 0, DPR * cam.z, DPR * cam.x, DPR * cam.y);
    const vx0 = -cam.x / cam.z, vy0 = -cam.y / cam.z, vx1 = vx0 + W / cam.z, vy1 = vy0 + H / cam.z;
    const clusters = [...C.values()].sort((a, b) => a.y - b.y);
    const vis = clusters.filter((c) => c.x + c.R * (STAIN_HALF_FACTOR + 0.15) > vx0 && c.x - c.R * (STAIN_HALF_FACTOR + 0.15) < vx1 && c.y + c.R * (STAIN_HALF_FACTOR + 0.15) > vy0 && c.y - c.R * (STAIN_HALF_FACTOR + 0.25) < vy1);
    const clusterBreath = (c) => {
      if (c._brSpd === undefined) { const h = hash01(c.key + ':br'); c._brSpd = 0.38 + h * 0.28; c._brAmp = 0.009 + ((h * 7.3) % 1) * 0.008; c._brPh = h * TAU; }
      return 1 + c._brAmp * Math.sin(t * c._brSpd + c._brPh + c.R);
    };
    // 1) manchas (construcción progresiva: máx. 1 nueva por frame para 0 tirones al abrir)
    for (const c of vis) {
      const br = clusterBreath(c);
      for (let i = 0; i < 4; i++) {
        const w = c.w[i]; if (w < 0.015) continue;
        let st = c.stain[i];
        const stale = !st || c.stainKey[i] !== stainKeyFor(c, i);
        if (stale) {
          if (stainsBuilt === 0 && (builtThisFrame === 0 || performance.now() <= frameDeadline)) {
            st = stainFor(c, i);
            stainsBuilt++;
            builtThisFrame++;
          } else {
            pendingBuilds = true;
          }
        }
        const sz = c.R * 3.0 * br;
        ctx.globalAlpha = clamp(w * 1.25, 0, 1);
        if (st) {
          ctx.drawImage(st, c.x - sz / 2, c.y - sz / 2, sz, sz);
        } else {
          const rg = ctx.createRadialGradient(c.x, c.y, c.R * 0.1, c.x, c.y, c.R * 1.15 * br);
          rg.addColorStop(0, STAIN_FALLBACK[i]);
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = rg;
          ctx.beginPath(); ctx.arc(c.x, c.y, c.R * 1.15 * br, 0, TAU); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    // 2) elementos de fondo por estilo: corrientes entre medusas (arrecife) y semillas (jardín)
    const clipToCluster = (c, fn) => {
      const br = clusterBreath(c);
      const sz = c.R * 3.0 * br;
      const sc = cam.z * DPR;
      const mx0 = (c.x - sz / 2) * sc + cam.x * DPR;
      const my0 = (c.y - sz / 2) * sc + cam.y * DPR;
      const msz = sz * sc;
      const ix0 = Math.max(0, Math.floor(mx0));
      const iy0 = Math.max(0, Math.floor(my0));
      const ix1 = Math.min(canvas.width, Math.ceil(mx0 + msz));
      const iy1 = Math.min(canvas.height, Math.ceil(my0 + msz));
      const iw = ix1 - ix0, ih = iy1 - iy0;
      if (iw <= 0 || ih <= 0) return;
      if (!clipCv) { clipCv = mkCanvas(iw, ih); clipCtx = clipCv.getContext('2d'); }
      else if (clipCv.width < iw || clipCv.height < ih) {
        clipCv.width = Math.max(clipCv.width, iw);
        clipCv.height = Math.max(clipCv.height, ih);
      }
      const lctx = clipCtx;
      lctx.save();
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.globalCompositeOperation = 'source-over';
      lctx.globalAlpha = 1;
      lctx.clearRect(0, 0, iw, ih);
      lctx.setTransform(sc, 0, 0, sc, DPR * cam.x - ix0, DPR * cam.y - iy0);
      const prevCtx = ctx;
      ctx = lctx;
      try { fn(); } finally { ctx = prevCtx; }
      const blurPx = clamp(msz / 44, 5, 56);
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.globalCompositeOperation = 'destination-in';
      lctx.imageSmoothingEnabled = true;
      lctx.filter = `blur(${blurPx.toFixed(1)}px)`;
      lctx.drawImage(silhouette(c), mx0 - ix0, my0 - iy0, msz, msz);
      lctx.filter = 'none';
      lctx.restore();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(clipCv, 0, 0, iw, ih, ix0, iy0, iw, ih);
      ctx.restore();
    };
    for (const c of vis) {
      const R = c.R;
      const w1 = c.w[1], w2 = c.w[2];
      { // hilo ↔ agente (también si el agente está en otro cluster): haz de luz en Arrecife; trazo fino de tinta en Tinta
        const w0 = c.w[0];
        for (const k of c.items) { const pe = k.link && S.get(k.link); if (!pe) continue; const x1 = pe.x, x2 = k.x, dd = Math.hypot(x2 - x1, k.y - pe.y);
          if (w1 > 0.05) {
            const y1 = pe.y - pe.u * 0.32, y2 = k.y - k.u * 0.32;
            const cc = REEF_COLOR[pe.cn] || COLORS[pe.cn] || '#8fd6ff', ck = REEF_COLOR[k.cn] || COLORS[k.cn] || cc;
            const imp = (k.id === selected || pe.id === selected || k.id === hover || pe.id === hover) ? 1.0 : (0.42 + 0.36 * Math.max(pe.act || 0, k.act || 0));
            if (pe.cluster === c) clipToCluster(c, () => drawReefCurrent(ctx, x1, y1, x2, y2, cc, ck, R, w1, t, k.hid, imp));
            else drawReefCurrent(ctx, x1, y1, x2, y2, cc, ck, R, w1, t, k.hid, imp);
          }
          if (w0 >= 0.05) { ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = `rgba(30,26,34,${0.55 * w0})`; ctx.lineWidth = Math.max(1.4, R * 0.0045); ctx.beginPath(); ctx.moveTo(x1, pe.y); ctx.quadraticCurveTo((x1 + x2) / 2, Math.min(pe.y, k.y) - dd * 0.3, x2, k.y); ctx.stroke(); ctx.restore(); }
        }
      }
      if (w2 > 0.05) {
        const sk = skyField(c), Rm = c.Rt || c.R;
        clipToCluster(c, () => drawGardenSkyAmbiance(ctx, c.x, c.y, Rm, w2, t, c.key, sk.seeds));
      }
    }
    // 3) etiquetas de cluster (adaptadas a silueta y sin solaparse entre sí)
    labelEntries = vis.map((c) => measureClusterLabel(c));
    resolveLabelCollisions(labelEntries, cam.z);
    for (const L of labelEntries) drawClusterLabelEntry(L);
    // 4) ítems: en Arrecife ordenados por profundidad atmosférica y recortados a la poza; en el resto ordenados por y
    const drawItem = (e) => {
      const p = clamp(e.p, 0, 3); const u = e.u;
      // un color se funde en el otro sin que el agente se aclare a medio camino
      const mixK = sstep(e.ct) * Math.PI / 2;
      const passes = e.ct < 1 ? [[e.cprev, Math.cos(mixK)], [e.cn, Math.sin(mixK)]] : [[e.cn, 1]];
      const bob = e.drop < BOB_DUR ? Math.sin(e.drop * 5.2) * Math.exp(-e.drop * 1.7) : 0;
      if (bob) { ctx.save(); ctx.translate(e.x, e.y + bob * u * 0.05); ctx.scale(1 + bob * 0.035, 1 - bob * 0.035); ctx.translate(-e.x, -e.y); }
      for (const [cn, pa] of passes) { e._cn = cn; e._c = COLORS[cn]; for (let i = 0; i < 4; i++) { const w = Math.max(0, 1 - Math.abs(p - i)); if (w < 0.03) continue; FORMS[i](e, e.x, e.y, u * SCALE[i], w * e.vis * pa, t); } }
      if (bob) ctx.restore();
    };
    const drawItemRing = (e) => {
      const inReef = Math.abs(clamp(e.p, 0, 3) - 1) < 0.5;
      if (e.id === selected || e.id === hover) {
        ctx.save();
        ctx.strokeStyle = inReef
          ? (e.id === selected ? 'rgba(232,252,255,0.92)' : 'rgba(195,242,255,0.62)')
          : (e.id === selected ? 'rgba(20,16,30,.88)' : 'rgba(20,16,30,.52)');
        const [hx, hy, rx, ry] = hit(e);
        const seen = Math.min(rx, ry) * cam.z; // radio en pantalla: alejado, el anillo adelgaza con el agente
        ctx.lineWidth = Math.max(1.4, clamp(seen * 0.045, 0.75, 2) / cam.z);
        const padR = Math.max(4, clamp(seen * 0.16, 2, 6) / cam.z);
        ctx.beginPath();
        // trazo quebrado a mano: 15 ondas exactas por vuelta, para que los dos extremos casen
        for (let k = 0; k < 56; k++) {
          const an = (k / 56) * TAU, wb = 1 + 0.022 * Math.sin(an * 15 + t);
          const px = hx + Math.cos(an) * (rx + padR) * wb, py = hy + Math.sin(an) * (ry + padR) * wb;
          k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
      if (e.burst < DROP_DUR && e.drop > WAVE_DUR) { // con un cambio de color ya está la onda grande
        const [bx, by, brx, bry] = hit(e);
        const inSolar = Math.abs(clamp(e.p, 0, 3) - 3) < 0.5;
        lutH.fill(0); lutS.fill(0);
        addDrop(e.burst / DROP_DUR, 0.7);
        paintWater(bx, by, Math.max(brx, bry) * 1.9, lerp(1, 0.6, e.cluster?.w?.[2] || 0), inReef ? reefCol(e) : inSolar ? (SOLAR_COLOR[e.cn] || COLORS[e.cn]) : COLORS[e.cn], inReef, 0.6);
      }
    };
    const drawSolarSunSprite = (c, w3) => {
      const R = c.R, sol = c.solarLayout;
      const sx = c.x + (sol?.sunX || 0) * R;
      const sy = c.y + (sol?.sunY || 0) * R;
      const sunR = (sol?.sunR || SOLAR_SUN_R) * R;
      const rBin = Math.round(sunR / 10);
      const sp = spr(`solsun2:${c.key}:${rBin}`, sunR * 4.2, sunR * 4.2, (g) => {
        const rg = rngf(hashStr(c.key) + 31);
        paintSolarSun(g, rg, sunR);
        filmGrain(g, rg, 6);
      });
      blit(sp, sx, sy, 1, 0, clamp(w3 * 1.08, 0, 1));
    };
    const drawSolarBackLayer = (c, w3, solarItems) => {
      const R = c.R, sol = c.solarLayout, kSeed = hashStr(c.key);
      const sx = c.x + (sol?.sunX || 0) * R, sy = c.y + (sol?.sunY || 0) * R;
      drawSolarOrbits(ctx, sx, sy, sol?.rings || [], sol?.tilt ?? -0.22, R, w3, kSeed, 'back', cam.z);
      if (solarItems) for (const e of solarItems) if ((e._solarDepth ?? 0) < 0) drawItem(e);
      drawSolarSunSprite(c, w3);
      drawSolarOrbits(ctx, sx, sy, sol?.rings || [], sol?.tilt ?? -0.22, R, w3, kSeed, 'front', cam.z);
      drawSolarComet(ctx, c.x, c.y, R, sol?.comet, w3, t, (kSeed % 1000) / 1000);
    };
    const drawGardenLinksFor = (c, intraOnly) => {
      const w2 = c.w[2];
      if (w2 < 0.05) return;
      for (const k of c.items) {
        const pe = k.link && S.get(k.link);
        if (!pe) continue;
        const same = pe.cluster === c;
        if (intraOnly ? !same : same) continue;
        const y1 = pe.y + pe.u * 0.06;
        const y2 = k.y + k.u * 0.06;
        const cc = GARDEN_COLOR[pe.cn] || COLORS[pe.cn] || '#f5be00';
        const ck = GARDEN_COLOR[k.cn] || COLORS[k.cn] || cc;
        const imp = (k.id === selected || pe.id === selected || k.id === hover || pe.id === hover) ? 1.0 : (0.52 + 0.30 * Math.max(pe.act || 0, k.act || 0));
        drawGardenMossTrail(ctx, pe.x, y1, k.x, y2, cc, ck, c.R, w2, t, k.hid, imp);
      }
    };
    const freeItems = [];
    for (const c of vis) {
      if (c.w[1] > 0.5) {
        const reefItems = c.items.slice().sort((a, b) => reefDepth(a) - reefDepth(b));
        clipToCluster(c, () => {
          for (const e of reefItems) drawItem(e);
          drawReefForegroundRays(ctx, c.x, c.y, c.R, c.w[1], t, clusterProfile(c), c.key);
        });
        for (const e of reefItems) drawItemRing(e);
      } else if (c.w[2] > 0.5) {
        const gardenItems = c.items.slice().sort((a, b) => a.y - b.y);
        clipToCluster(c, () => {
          drawGardenLinksFor(c, true);
          for (const e of gardenItems) drawItem(e);
          drawGardenForeground(ctx, c.x, c.y, c.R, c.w[2], t, c.key);
        });
        drawGardenLinksFor(c, false);
        for (const e of gardenItems) drawItemRing(e);
      } else if (c.w[3] > 0.5) {
        const solarItems = c.items.slice().sort((a, b) => (a._solarDepth ?? 0) - (b._solarDepth ?? 0));
        clipToCluster(c, () => {
          drawSolarBackLayer(c, c.w[3], solarItems);
          for (const e of solarItems) if ((e._solarDepth ?? 0) >= 0) drawItem(e);
          drawSolarForeground(ctx, c.x, c.y, c.R, c.w[3], t, c.key);
        });
        for (const e of solarItems) drawItemRing(e);
      } else {
        for (const e of c.items) freeItems.push(e);
      }
    }
    freeItems.sort((a, b) => a.y - b.y);
    for (const c of vis) {
      if (c.w[2] > 0.05 && c.w[2] <= 0.5) clipToCluster(c, () => drawGardenLinksFor(c, true));
      if (c.w[3] > 0.05 && c.w[3] <= 0.5) clipToCluster(c, () => drawSolarBackLayer(c, c.w[3], null));
    }
    for (const e of freeItems) { drawItem(e); drawItemRing(e); }
    for (const c of vis) {
      if (c.w[1] > 0.05 && c.w[1] <= 0.5) clipToCluster(c, () => drawReefForegroundRays(ctx, c.x, c.y, c.R, c.w[1], t, clusterProfile(c), c.key));
      if (c.w[2] > 0.05 && c.w[2] <= 0.5) {
        clipToCluster(c, () => {
          drawGardenForeground(ctx, c.x, c.y, c.R, c.w[2], t, c.key);
        });
        drawGardenLinksFor(c, false);
      }
      if (c.w[3] > 0.05 && c.w[3] <= 0.5) {
        clipToCluster(c, () => {
          drawSolarForeground(ctx, c.x, c.y, c.R, c.w[3], t, c.key);
        });
      }
    }
    // 5.5) ondas de refracción líquida sobre el lienzo ya pintado (antes del grano final)
    drawClusterWaves(vis, t);
    // 6) grano final en espacio de pantalla sobre TODO lo dibujado
    if (GRAIN > 0) { const pt = screenGrainPat(), w1 = vis.length ? vis.reduce((n, c) => n + c.w[1], 0) / vis.length : 0; if (pt) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.67 + 0.33 * w1; ctx.imageSmoothingEnabled = false; ctx.fillStyle = pt; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = true; } }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function emitLabels() {
    const out = [];
    for (const c of C.values()) for (const e of c.items) {
      const [hx, hy, , hr] = hit(e); const sx = hx * cam.z + cam.x, sy = (hy - hr * 0.2) * cam.z + cam.y;
      if (sx < -80 || sx > W + 80 || sy < -80 || sy > H + 80) continue;
      const near = (cam.z > 0.95 && e.state === 'working') || cam.z > 1.5 || e.id === selected || e.id === hover;
      if (!near) continue;
      out.push({ id: e.id, x: sx, y: sy, w: 1, R: hr * cam.z, e });
    }
    labelsCb(out, { phases: PHASES, hover, selected, pxPerUnit: 1 });
  }

  /* ───── cámara y puntero ───── */
  function bounds(filter, useTarget = false) {
    const list = [];
    for (const c of C.values()) if (!filter || filter(c)) list.push(c);
    return computeBounds(list, CLUSTER_GAP * 0.55, useTarget);
  }
  function viewInsets() {
    const dk = document.getElementById('dock');
    const open = !!(dk && dk.querySelector(':scope > :not(.hidden):not(.leaving)'));
    return W > 700
      ? { L: 44, R: open ? 376 : 44, T: 36, B: 84 }
      : { L: 20, R: 20, T: 28, B: 78 };
  }
  function fitZoom(filter, useTarget = false) {
    const { L, R: Rr, T: Tp, B } = viewInsets();
    return computeFitZoom(bounds(filter, useTarget), W - L - Rr, H - Tp - B);
  }
  function fit(snap, filter, useTarget = !snap) {
    const wb = bounds(filter, useTarget);
    const [x0, y0, x1, y1] = wb;
    const { L, R: Rr, T: Tp, B } = viewInsets();
    const z = computeFitZoom(wb, W - L - Rr, H - Tp - B);
    anchor = null; cam.tz = z; cam.tx = L + (W - L - Rr) / 2 - ((x0 + x1) / 2) * z; cam.ty = Tp + (H - Tp - B) / 2 - ((y0 + y1) / 2) * z;
    if (snap) { cam.x = cam.tx; cam.y = cam.ty; cam.z = cam.tz; }
  }
  function centerOn(wx, wy) {
    const { L, R: Rr, T: Tp, B } = viewInsets();
    const z = cam.tz;
    anchor = null; vx = vy = 0;
    cam.tx = L + (W - L - Rr) / 2 - wx * z;
    cam.ty = Tp + (H - Tp - B) / 2 - wy * z;
  }
  let anchor = null, followSelected = false;
  function canvasLimits() {
    const { L, R: Rr, T: Tp, B } = viewInsets();
    const vw = Math.max(120, W - L - Rr), vh = Math.max(120, H - Tp - B);
    const wb = bounds();
    return { ...computeCanvasBounds(C.values(), wb, vw, vh, CLUSTER_GAP * 0.55), L, Rr, Tp, B, vw, vh };
  }
  const minZoom = () => canvasLimits().minZoom;
  function keepInside() {
    if (!userMoved || !C.size) return;
    const { panBounds, L, Tp, vw, vh } = canvasLimits();
    const sx = L + vw / 2, sy = Tp + vh / 2;
    const cx = (sx - cam.x) / cam.z, cy = (sy - cam.y) / cam.z;
    let [ncx, ncy] = clampCameraViewport(cx, cy, panBounds, vw, vh, cam.z);
    const sel = selected && S.get(selected);
    if (sel) {
      const [hx, hy] = hit(sel);
      const halfW = vw / (2 * cam.z), halfH = vh / (2 * cam.z);
      const ax = panBounds[0] + halfW, bx = panBounds[2] - halfW;
      const ay = panBounds[1] + halfH, by = panBounds[3] - halfH;
      const minX = ax <= bx ? Math.min(ax, hx) : Math.min((panBounds[0] + panBounds[2]) * 0.5, hx);
      const maxX = ax <= bx ? Math.max(bx, hx) : Math.max((panBounds[0] + panBounds[2]) * 0.5, hx);
      const minY = ay <= by ? Math.min(ay, hy) : Math.min((panBounds[1] + panBounds[3]) * 0.5, hy);
      const maxY = ay <= by ? Math.max(by, hy) : Math.max((panBounds[1] + panBounds[3]) * 0.5, hy);
      ncx = clamp(cx, minX, maxX);
      ncy = clamp(cy, minY, maxY);
    }
    const dx = (cx - ncx) * cam.z, dy = (cy - ncy) * cam.z;
    if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) { cam.x += dx; cam.y += dy; cam.tx += dx; cam.ty += dy; anchor = null; vx = vy = 0; }
  }
  function zoomAt(mx, my, nz) {
    userMoved = true; userInteracted = true;
    nz = Math.max(nz, Math.min(minZoom(), cam.tz));
    const sel = selected && S.get(selected);
    let wx, wy, ax, ay;
    if (sel) {
      const [hx, hy] = hit(sel);
      wx = hx; wy = hy;
      ax = hx * cam.tz + cam.tx;
      ay = hy * cam.tz + cam.ty;
    } else {
      wx = (mx - cam.x) / cam.z;
      wy = (my - cam.y) / cam.z;
      ax = mx; ay = my;
    }
    anchor = { mx: ax, my: ay, wx, wy };
    cam.tz = nz;
    cam.tx = ax - wx * nz;
    cam.ty = ay - wy * nz;
  }
  const keys = new Set();
  const PAN_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
  addEventListener('keydown', (e) => { if (/input|textarea|select/i.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; const kk = e.key.toLowerCase(); if (PAN_KEYS.has(kk)) { keys.add(kk); userMoved = true; userInteracted = true; followSelected = false; vx = vy = 0; e.preventDefault(); wake(); } else if (e.key === 'Enter') { zoomAt(W / 2, H / 2, clamp(cam.tz * 1.9, ABS_MIN_ZOOM, MAX_ZOOM)); e.preventDefault(); wake(); } else if (e.key === 'Backspace') { zoomAt(W / 2, H / 2, clamp(cam.tz / 1.9, ABS_MIN_ZOOM, MAX_ZOOM)); e.preventDefault(); wake(); } });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  let drag = null, vx = 0, vy = 0, lastMoveT = 0;
  function panBy(dx, dy) { cam.x += dx; cam.y += dy; cam.tx += dx; cam.ty += dy; if (anchor) { anchor.mx += dx; anchor.my += dy; } }
  const toWorld = (sx, sy) => [(sx - cam.x) / cam.z, (sy - cam.y) / cam.z];
  function hit(e) {
    const ph = Math.round(clamp(e.p, 0, 3)), uu = e.u * SCALE[ph];
    const hb = e._hb?.[ph];
    if (hb) return [e.x + hb[0], e.y + hb[1], hb[2], hb[3]];
    if (ph === 0) return [e.x, e.y, uu * 2.05, uu * 2.05];
    if (ph === 1) return [e.x, e.y - uu * 0.3, uu * 2.48, uu * 2.53];
    if (ph === 2) { const H = uu * gardenStemHeightFactor(e.g, 1.0); return [e.x, e.y - H * 0.5, Math.max(uu * 1.4, H * 0.45), Math.max(uu * 1.2, H * 0.55)]; }
    const R = e.cluster?.R || 480;
    const rc = e.cluster?.solarLayout?.rings?.length || 0;
    const r = solarPlanetRadiusNorm(e.u, R, e.level === 0 || isSolarMoon(e), rc) * R * 1.12;
    return [e.x, e.y, r, r];
  }
  function pick(sx, sy) {
    const [wx, wy] = toWorld(sx, sy); let best = null, bd = 1e9;
    const pad = 6 / cam.z;
    for (const e of S.values()) { const [hx, hy, rx, ry] = hit(e), dx = (wx - hx) / (rx + pad), dy = (wy - hy) / (ry + pad), d = dx * dx + dy * dy; if (d < 1 && d < bd) { bd = d; best = e.id; } }
    return best;
  }
  function pickLabel(sx, sy) {
    const [wx, wy] = toWorld(sx, sy), pad = 6 / cam.z;
    return labelEntries.find((l) => Math.abs(wx - l.lx) <= l.titleW * 0.5 + pad && Math.abs(wy - l.ly) <= l.fs * 0.6 + pad)?.c.key || null;
  }
  canvas.addEventListener('pointerdown', (e) => { vx = vy = 0; drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); wake(); });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
    if (drag) { if (!drag.moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) { drag.moved = true; userMoved = true; userInteracted = true; followSelected = false; drag.lx = drag.x; drag.ly = drag.y; } if (drag.moved) { const ddx = e.clientX - drag.lx, ddy = e.clientY - drag.ly, now = performance.now(), dtm = Math.max(8, now - lastMoveT) / 1000; panBy(ddx, ddy); vx = lerp(vx, ddx / dtm, 0.5); vy = lerp(vy, ddy / dtm, 0.5); lastMoveT = now; drag.lx = e.clientX; drag.ly = e.clientY; wake(); } }
    const nextHover = pick(mx, my);
    const nextLabel = nextHover || drag?.moved ? null : pickLabel(mx, my);
    if (nextHover !== hover || nextLabel !== hoverLabel) { hover = nextHover; hoverLabel = nextLabel; wake(); }
    canvas.style.cursor = hover || hoverLabel ? 'pointer' : drag?.moved ? 'grabbing' : 'grab';
  });
  canvas.addEventListener('pointerup', (e) => { const r = canvas.getBoundingClientRect(); if (drag && drag.moved && performance.now() - lastMoveT > 90) { vx = vy = 0; } if (drag && !drag.moved) { const id = pick(e.clientX - r.left, e.clientY - r.top); opts.onPick?.(id || null, e.clientX, e.clientY, id ? null : pickLabel(e.clientX - r.left, e.clientY - r.top)); hoverLabel = null; } drag = null; wake(); });
  canvas.addEventListener('pointerleave', () => { if (hoverLabel) { hoverLabel = null; wake(); } });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); userMoved = true; const dy = clamp(e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1), -240, 240), f = Math.exp(-dy * 0.0016), nz = clamp(cam.tz * f, ABS_MIN_ZOOM, MAX_ZOOM); const r = canvas.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, nz); wake(); }, { passive: false });
  canvas.addEventListener('dblclick', (e) => { const r = canvas.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top; if (!pick(mx, my) && pickLabel(mx, my)) return; const nz = e.shiftKey ? cam.tz / 1.9 : cam.tz * 1.9; zoomAt(mx, my, clamp(nz, ABS_MIN_ZOOM, MAX_ZOOM)); wake(); });
  window.addEventListener('resize', () => { resize(); wake(); });

  let last = performance.now(), lastDrawMs = 0, lastActiveMs = last, running = true, rafId = 0;
  function wake() {
    lastActiveMs = performance.now();
    if (running && !document.hidden && !rafId) {
      last = lastActiveMs;
      lastDrawMs = 0;
      scheduleNext();
    }
  }
  function isSceneBusy() {
    if (pendingBuilds || drag?.moved || keys.size || Math.hypot(vx, vy) > 8 || anchor) return true;
    if (Math.abs(cam.x - cam.tx) > 0.4 || Math.abs(cam.y - cam.ty) > 0.4 || Math.abs(cam.z - cam.tz) > cam.z * 0.0025) return true;
    for (const c of C.values()) {
      if (c.waves?.length) return true;
      if (Math.abs(c.x - c.tx) > 0.5 || Math.abs(c.y - c.ty) > 0.5) return true;
    }
    for (const e of S.values()) if (e.ct < 1 || e.burst < DROP_DUR || e.drop < BOB_DUR || e.vis < 0.98) return true;
    return false;
  }
  function hasWorkingSession() {
    for (const e of S.values()) if (e.state === 'working') return true;
    return false;
  }
  function scheduleNext() {
    if (!running || document.hidden) { rafId = 0; return; }
    rafId = requestAnimationFrame(frame);
  }
  const MAX_FPS_INTERVAL = 1000 / 120;
  const IDLE_SLEEP_MS = 1200;
  function frame(ms) {
    rafId = 0;
    if (!running || document.hidden) return;
    const busy = isSceneBusy();
    const active = busy || hasWorkingSession();
    if (busy) lastActiveMs = ms;
    const minInterval = busy ? MAX_FPS_INTERVAL : 44; // hasta 120 fps en actividad, ~22 fps con agentes trabajando, 0 fps en reposo
    if (lastDrawMs && ms - lastDrawMs < minInterval - 0.5) { scheduleNext(); return; }
    const rdt = Math.min(0.06, Math.max(0.004, (ms - last) / 1000)); last = ms; lastDrawMs = ms;
    const dt = rdt * dbg2.timeScale; T += dt;
    step(dt);
    if (keys.size) { const sp = 760 * rdt; const dx = (keys.has('a') || keys.has('arrowleft') ? 1 : 0) - (keys.has('d') || keys.has('arrowright') ? 1 : 0), dy = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0); panBy(dx * sp, dy * sp); }
    if ((vx || vy) && !drag?.moved) { panBy(vx * rdt, vy * rdt); const dc = Math.exp(-rdt * 4.2); vx *= dc; vy *= dc; if (Math.hypot(vx, vy) < 8) vx = vy = 0; }
    if (followSelected && !drag?.moved && !keys.size) {
      const sel = selected && S.get(selected);
      if (sel) {
        const [hx, hy] = hit(sel);
        if (anchor) { anchor.wx = hx; anchor.wy = hy; }
        else {
          const { L, R: Rr, T: Tp, B } = viewInsets();
          cam.tx = L + (W - L - Rr) / 2 - hx * cam.tz;
          cam.ty = Tp + (H - Tp - B) / 2 - hy * cam.tz;
        }
      } else {
        followSelected = false;
      }
    }
    const k = 1 - Math.exp(-rdt * 7); cam.x = lerp(cam.x, cam.tx, k); cam.y = lerp(cam.y, cam.ty, k); cam.z = lerp(cam.z, cam.tz, k);
    if (anchor) { cam.x = anchor.mx - anchor.wx * cam.z; cam.y = anchor.my - anchor.wy * cam.z; cam.tx = anchor.mx - anchor.wx * cam.tz; cam.ty = anchor.my - anchor.wy * cam.tz; if (Math.abs(cam.z - cam.tz) < cam.tz * 0.002) { cam.z = cam.tz; cam.x = cam.tx; cam.y = cam.ty; anchor = null; } }
    keepInside();
    if (!userMoved && Math.floor(ms / 1500) !== frame.fc) { frame.fc = Math.floor(ms / 1500); fit(false); }
    draw(T); emitLabels();
    if (active || isSceneBusy() || ms - lastActiveMs < IDLE_SLEEP_MS) scheduleNext();
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) wake();
  });
  resize(); wake();

  return {
    setSessions(list) { setSessions(list); wake(); },
    setInlineFocus(key) { inlineFocusKey = key || null; wake(); },
    select(id) { selected = id; if (id) { const e = S.get(id); if (e) { userMoved = true; userInteracted = true; followSelected = true; const [hx, hy] = hit(e); centerOn(hx, hy); } } else { followSelected = false; if (!userMoved) fit(false); } wake(); },
    focusItem(id) {
      selected = id;
      const e = id && S.get(id);
      if (!e) { followSelected = false; wake(); return; }
      userMoved = true; userInteracted = true; followSelected = true;
      const c = e.cluster;
      if (c) {
        const targetZ = clamp(fitZoom((o) => o === c, true), ABS_MIN_ZOOM, MAX_ZOOM);
        if (cam.tz < targetZ * 0.85) cam.tz = targetZ;
      }
      const [hx, hy] = hit(e);
      centerOn(hx, hy);
      wake();
    },
    focusHub(k) { const tool = ['claude', 'codex', 'antigravity'][k]; userMoved = true; userInteracted = true; followSelected = false; fit(false, (c) => c.items.some((e) => e.tool === tool)); wake(); },
    reset() { userMoved = false; userInteracted = true; followSelected = false; fit(false); wake(); },
    debug: dbg2,
    setForce(id, p) { for (const e of S.values()) if (id == null || e.id === id) { e.force = p; if (p != null) e.hold = 0; } wake(); },
    setStyle(i) { pinStyle = i; for (const e of S.values()) { e.force = i; if (i != null) { e.p = i; e.hold = 0; e.vis = 1; } } for (const c of C.values()) if (i != null) c.w = [0, 1, 2, 3].map((j) => (j === i ? 1 : 0)); wake(); },
    relayout() { setSessions(lastList); wake(); },
    burst(id) { for (const e of S.values()) if (id == null || e.id === id) e.burst = 0; wake(); },
    replayBirth() { for (const e of S.values()) { e.force = null; e.p = 0; e.hold = 2.2 + Math.random() * 3.0; e.vis = 0; e.burst = 0; } wake(); },
    advance(sec) { for (let i = 0; i < sec * 20; i++) { T += 0.05; step(0.05); } wake(); },
    clusters() { return [...C.values()].map((c) => ({ key: c.key, name: c.name, n: c.items.length, tools: c.tools })).sort((a, b) => b.n - a.n); },
    focusCluster(key, snap = false) { const c = C.get(key); userMoved = true; followSelected = false; if (c) fit(snap, (o) => o === c, true); else fit(snap, null, true); wake(); },
    setColor(id, name) { if (!id) return; if (name) dbgColor.set(id, name); else dbgColor.delete(id); setSessions(lastList); wake(); },
    setSpecies(key, species) {
      const list = key ? (C.get(key)?.items || []) : [...S.values()];
      for (const e of list) { e.forceSpecies = species || null; if (species) e.species = species; }
      wake();
    },
    setColors(entries) { dbgColor.clear(); if (entries) for (const [id, name] of entries) if (name) dbgColor.set(id, name); setSessions(lastList); wake(); },
    pulse(id, names) { const list = Array.isArray(names) ? names : [names]; const e = id ? S.get(id) : null; const cs = id ? [e?.cluster].filter(Boolean) : [...C.values()]; for (const c of cs) for (const n of list) spawnWave(c, COLORS[n] || n, id ? e : null); wake(); },
    colorOf(id) { return S.get(id)?.cn || null; },
    setHover(id) { hover = id; wake(); },
    stop() { running = false; },
    hubs: [], _S: S, _C: C, _cam: cam,
  };
}

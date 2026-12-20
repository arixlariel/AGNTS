// Lienzo 2D de acuarela y tinta. Cada proyecto es una mancha; dentro, cada sesión es un ítem
// que muta entre cuatro estilos (tinta → arrecife → jardín → sistema solar).
// Misma API que life.js para que la interfaz y el menú de debug funcionen igual.

export const PHASES = ['Tinta', 'Arrecife', 'Jardín', 'Sistema solar'];
export const TOOL_IDX = { claude: 0, codex: 1, antigravity: 2, local: 3 };
const TAU = Math.PI * 2;
const PAPER = '#e6e0d3';
// pigmentos sobre papel
const TC = { claude: '#e0523d', codex: '#10a483', antigravity: '#6a4cff', local: '#d89a14' };
export const COLORS = { indigo: '#38bdf8', bermellon: '#ff1c1c', siena: '#3b2417', salvia: '#86b27a', ocre: '#ffc800', payne: '#6a7380', violeta: '#7a4fe0', garanza: '#ff1f9c', plomo: '#f4f6fa' };
export const COLOR_NAMES = { indigo: 'Celeste', bermellon: 'Bermellón', siena: 'Siena', salvia: 'Salvia', ocre: 'Ocre', payne: 'Payne', violeta: 'Violeta', garanza: 'Garanza', plomo: 'Plomo' };
const PULSE = new Set(['bermellon', 'ocre', 'payne', 'siena', 'violeta', 'garanza']);
const STATUS_COLOR = { waiting: 'bermellon', error: 'siena', done: 'salvia', shipped: 'ocre', build: 'ocre', deploy: 'ocre', context: 'violeta', quota: 'garanza', debug: 'plomo', security: 'plomo', seo: 'plomo' };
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

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (t) => t * t * (3 - 2 * t);
const hexv = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const rgba = (h, a) => { const [r, g, b] = hexv(h); return `rgba(${r},${g},${b},${a})`; };
const mix = (a, b, t) => { const A = hexv(a), B = hexv(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rngf(seed) {
  let s = seed >>> 0;
  const R = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { R, U: (a, b) => a + (b - a) * R(), G: () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); } };
}

/* ───────── técnicas de acuarela ───────── */
function deform(r, p, v) { const o = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); o.push(a, [(a[0] + b[0]) / 2 + r.G() * v * l, (a[1] + b[1]) / 2 + r.G() * v * l]); } return o; }
function wc(x, r, cx, cy, rad, col, o = {}) {
  const L = o.layers || 24, al = o.alpha || 0.04, ir = o.ir ?? 0.3, sx = o.sx || 1, sy = o.sy || 1, rot = o.rot || 0;
  let base = []; const n = 8;
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU, rr = rad * (1 + r.G() * 0.12); base.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
  for (let k = 0; k < 3; k++) base = deform(r, base, ir * 0.5);
  x.save(); x.translate(cx, cy); x.rotate(rot); x.scale(sx, sy);
  for (let l = 0; l < L; l++) { let p = base; for (let k = 0; k < 2; k++) p = deform(r, p, ir * 0.55); x.beginPath(); p.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.closePath(); x.fillStyle = rgba(col, al); x.fill(); if (l === L - 1 && o.edge) { x.strokeStyle = rgba(o.edgeCol || col, o.edge); x.lineWidth = o.edgeW || 2; x.stroke(); } }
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
function inkDrop(x, r, cx, cy, rad, col, n, lw = 1) {
  const s = rad / 170, ox = r.U(0, 1500), oy = r.U(0, 1200);
  wc(x, r, cx, cy, rad * 1.4, col, { layers: 22, alpha: 0.02, ir: 0.5 });
  wc(x, r, cx, cy, rad * 0.8, col, { layers: 18, alpha: 0.035, ir: 0.45 });
  x.save(); x.globalCompositeOperation = 'multiply'; x.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const a = r.U(0, TAU), d = Math.abs(r.G()) * rad * 0.55; let px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
    x.strokeStyle = rgba(col, r.U(0.025, 0.07)); x.lineWidth = r.U(0.5, 2.4) * Math.max(0.6, s) * lw; x.beginPath(); x.moveTo(px, py);
    const len = r.U(60, 200);
    for (let q = 0; q < len; q++) { const ang = inkNz((px - cx) / s + ox, (py - cy) / s + oy) * 2.2 + Math.atan2(py - cy, px - cx) * 0.6; px += Math.cos(ang) * 2.1 * s; py += Math.sin(ang) * 2.1 * s; x.lineTo(px, py); }
    x.stroke();
  }
  x.restore();
}
function crSpline(p, t) { const n = p.length - 1, f = t * n, i = Math.min(n - 1, Math.floor(f)), u = f - i; const g = (k) => p[Math.max(0, Math.min(n, k))]; const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); const q = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u); return [q(a[0], b[0], c[0], d[0]), q(a[1], b[1], c[1], d[1])]; }
function brushStroke(x, r, pts, w, col, al = 0.55) { // trazo de tinta con ancho variable
  let len = 0, pp = crSpline(pts, 0); for (let i = 1; i <= 40; i++) { const q = crSpline(pts, i / 40); len += Math.hypot(q[0] - pp[0], q[1] - pp[1]); pp = q; }
  const N = Math.max(30, Math.ceil(len / 1.6)); for (let i = 0; i <= N; i++) { const t = i / N, p = crSpline(pts, t), pr = Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05)) * 0.8 + 0.2, rr = w * pr * (1 + r.G() * 0.05); x.fillStyle = rgba(col, al * 0.18); x.beginPath(); x.arc(p[0] + r.G() * 0.4, p[1] + r.G() * 0.4, rr * 1.5, 0, TAU); x.fill(); x.fillStyle = rgba(col, al); x.beginPath(); x.arc(p[0], p[1], rr, 0, TAU); x.fill(); }
}
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(2, Math.ceil(w)); c.height = Math.max(2, Math.ceil(h)); return c; };

export function createScene(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, DPR = 1;
  const cam = { x: 0, y: 0, z: 0.8, tx: 0, ty: 0, tz: 0.8 };
  let userMoved = false;
  const S = new Map();            // id -> ítem
  const C = new Map();            // clave de cluster -> cluster
  const dbg2 = { timeScale: 1, speed: 0.42, g: null, wilt: null, bloom: null, act: null };
  let pinStyle = null; const dbgColor = new Map();
  let lastList = [], hover = null, selected = null, T = 0, angleT = 0;
  const labelsCb = opts.onLabels || (() => {});

  /* ───── papel ───── */
  let paper = null;
  function buildPaper() {
    paper = mkCanvas(W, H); const p = paper.getContext('2d'); const r = rngf(7);
    p.fillStyle = PAPER; p.fillRect(0, 0, W, H);
    for (let i = 0; i < 16; i++) wc(p, r, r.U(0, W), r.U(0, H), r.U(160, 420), ['#dcd4c3', '#e9e4d6', '#d9dccd', '#e8d9cc'][i % 4], { layers: 8, alpha: 0.05, ir: 0.5 });
    const g = mkCanvas(W / 2, H / 2), gc = g.getContext('2d'); const im = gc.createImageData(g.width, g.height);
    for (let i = 0; i < im.data.length; i += 4) { const v = 128 + r.G() * 38; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    gc.putImageData(im, 0, 0); p.save(); p.globalCompositeOperation = 'multiply'; p.globalAlpha = 0.14; p.drawImage(g, 0, 0, W, H); p.restore();
    p.save(); p.globalCompositeOperation = 'multiply'; p.globalAlpha = 0.06; p.strokeStyle = '#8a7a5a'; for (let i = 0; i < 700; i++) { const a = r.U(0, 6.28), px = r.U(0, W), py = r.U(0, H), l = r.U(6, 22); p.beginPath(); p.moveTo(px, py); p.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); p.stroke(); } p.restore();
    const v = p.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(60,40,20,.18)'); p.fillStyle = v; p.fillRect(0, 0, W, H);
  }
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2); W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR); buildPaper(); if (!userMoved) fit(true);
  }

  /* ───── clusters y manchas ───── */
  const STAIN_SCALE = 0.7;
  // Silueta común: la forma de la mancha de Tinta, binarizada y suavizada, recorta los demás estilos para que el cluster tenga siempre la misma forma
  function silhouette(c) {
    const key = Math.round((c.Rt || c.R) / 12) + ':' + c.mixSig; if (c.sil && c.silKey === key) return c.sil;
    const st = stainFor(c, 0), N = 256, m = mkCanvas(N, N), g = m.getContext('2d', { willReadFrequently: true }); g.drawImage(st, 0, 0, N, N);
    const im = g.getImageData(0, 0, N, N), d = im.data; for (let i = 0; i < N * N; i++) { const a = d[i * 4 + 3]; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 0; d[i * 4 + 3] = Math.max(0, Math.min(255, (a - 30) * 6)); }
    g.putImageData(im, 0, 0); c.silKey = key; return (c.sil = m);
  }
  function stainFor(c, ph) {
    const key = ph + ':' + Math.round((c.Rt || c.R) / 12) + ':' + c.mixSig;
    if (c.stain[ph] && c.stainKey[ph] === key) return c.stain[ph];
    const R = c.Rt || c.R, size = R * 3.0, SC = Math.min(STAIN_SCALE, 1100 / size), cv = mkCanvas(size * SC, size * SC), x = cv.getContext('2d'), r = rngf(hashStr(c.key) + ph * 97);
    x.scale(SC, SC); x.translate(size / 2, size / 2);
    const cols = [...new Set((c.tools.length ? c.tools : ['codex']).map((t) => (t === 'claude' || t === 'codex' ? t : (hashStr(c.key) % 2 ? 'claude' : 'codex'))))];
    const PIG = { claude: '#e0523d', codex: '#1aa684', antigravity: '#6a4cff', local: '#d89a14' };
    const DEEP = { claude: '#8a3a5c', codex: '#1c7a78', antigravity: '#3b3f9a', local: '#7a5a2a' };
    if (ph === 0) { // tinta: aguada de pigmento de las herramientas presentes (fondo del cluster)
      cols.forEach((t, i) => { const a = (i / cols.length) * TAU + 0.6; wc(x, r, Math.cos(a) * R * 0.22, Math.sin(a) * R * 0.2, R * 0.92, TC[t], { layers: 26, alpha: 0.02, ir: 0.5, edge: 0.14, edgeW: 2.5 }); wc(x, r, Math.cos(a) * R * 0.18, Math.sin(a) * R * 0.16, R * 0.5, TC[t], { layers: 18, alpha: 0.025, ir: 0.45 }); });
    } else if (ph === 1) { // arrecife: poza profunda con manchas tintadas, haces de luz y plancton
      wc(x, r, 0, 0, R * 1.0, '#0a2744', { layers: 36, alpha: 0.09, ir: 0.34, edge: 0.3, edgeCol: '#041424', edgeW: 3 });
      cols.forEach((t, i) => { const a = (i / cols.length) * TAU + 1.2; wc(x, r, Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.25, R * 0.62, DEEP[t], { layers: 20, alpha: 0.06, ir: 0.42, edge: 0.1, edgeW: 2 }); });
      wc(x, r, -R * 0.1, -R * 0.15, R * 0.5, '#1a5a86', { layers: 14, alpha: 0.04, ir: 0.4 });
      x.save(); x.globalCompositeOperation = 'screen';
      for (let i = 0; i < 7; i++) { const px = r.U(-R * 0.8, R * 0.6), w = r.U(0.03, 0.07) * R, sl = r.U(0.08, 0.2) * R; const g = x.createLinearGradient(px, -R * 1.2, px + sl, R * 0.7); g.addColorStop(0, 'rgba(150,220,255,0)'); g.addColorStop(0.1, 'rgba(150,220,255,.42)'); g.addColorStop(1, 'rgba(150,220,255,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(px, -R * 1.2); x.lineTo(px + w, -R * 1.2); x.lineTo(px + sl + w * 2.2, R * 0.7); x.lineTo(px + sl, R * 0.7); x.fill(); }
      for (let i = 0; i < 110; i++) { x.fillStyle = `rgba(210,238,255,${r.U(0.12, 0.6)})`; x.beginPath(); x.arc(r.G() * R * 0.5, r.G() * R * 0.45, r.U(0.5, 1.7), 0, TAU); x.fill(); }
      for (let i = 0; i < 46; i++) { x.fillStyle = rgba(mix(PIG[cols[i % cols.length]], '#ffffff', 0.3), r.U(0.25, 0.6)); x.beginPath(); x.ellipse(r.G() * R * 0.45, r.G() * R * 0.38 + R * 0.1, r.U(2, 3.6), r.U(1, 1.6), r.U(-0.3, 0.3), 0, TAU); x.fill(); }
      x.restore();
    } else if (ph === 2) { // jardín: niebla beige-salvia, colina y semillas de diente de león
      wc(x, r, 0, -R * 0.1, R * 0.98, '#d8d6c2', { layers: 26, alpha: 0.05, ir: 0.45, edge: 0.07, edgeCol: '#9aa27c', edgeW: 2.5 });
      wc(x, r, -R * 0.2, -R * 0.3, R * 0.6, '#cfdcc4', { layers: 18, alpha: 0.05, ir: 0.5 });
      wc(x, r, R * 0.25, -R * 0.35, R * 0.45, '#e6d2c2', { layers: 14, alpha: 0.05, ir: 0.5 });
      // manchas leves con un pequeño desliz tonal, como en Tinta y Arrecife
      for (let i = 0; i < 14; i++) wc(x, r, r.U(-R * 0.75, R * 0.75), r.U(-R * 0.8, R * 0.25), r.U(R * 0.16, R * 0.42), ['#b9cfae', '#d9c59a', '#a9c6bd', '#e3bfb4', '#c6bdd6', '#c9d49c'][i % 6], { layers: 14, alpha: 0.032, ir: 0.5, edge: 0.06, edgeW: 1.5 });
      { x.save(); const hy = (px) => R * 0.3 + Math.sin(px / R * 2.2 + 0.6) * R * 0.05 + Math.sin(px / R * 5.1) * R * 0.018, gh = x.createLinearGradient(0, R * 0.2, 0, R * 1.3); gh.addColorStop(0, 'rgba(184,192,162,0.96)'); gh.addColorStop(1, 'rgba(178,187,156,0.97)'); x.fillStyle = gh; x.beginPath(); x.moveTo(-R * 1.6, R * 1.6); for (let px = -R * 1.6; px <= R * 1.6; px += R * 0.04) x.lineTo(px, hy(px)); x.lineTo(R * 1.6, R * 1.6); x.closePath(); x.fill(); x.restore(); }
    } else { // sistema solar: sol de pigmento pálido y círculo enso de tinta
      const mt = cols[0];
      wc(x, r, 0, 0, R * 0.62, PIG[mt], { layers: 24, alpha: 0.035, ir: 0.5, edge: 0.1, edgeW: 2 });
      wc(x, r, 0, 0, R * 0.34, PIG[mt], { layers: 26, alpha: 0.075, ir: 0.22, edge: 0.2, edgeW: 2 });
      cols.slice(1).forEach((t, i) => wc(x, r, R * 0.14 * (i ? -1 : 1), R * 0.1, R * 0.2, PIG[t], { layers: 12, alpha: 0.022, ir: 0.4 }));
      x.save(); x.strokeStyle = 'rgba(22,20,20,.92)'; x.lineCap = 'round';
      const a0 = r.U(0, TAU); for (let k = 0; k < 2; k++) { x.lineWidth = R * (0.016 - k * 0.008); x.beginPath(); for (let j = 0; j <= 40; j++) { const an = a0 + 0.35 + (j / 40) * (TAU - 0.7), rr = R * 0.4 * (1 + 0.025 * Math.sin(an * 3 + k)) + k * 1.2; const px = Math.cos(an) * rr, py = Math.sin(an) * rr; j ? x.lineTo(px, py) : x.moveTo(px, py); } x.stroke(); }
      x.restore();
      for (let i = 0; i < 40; i++) { x.fillStyle = rgba('#1c1a1a', r.U(0.1, 0.45)); x.beginPath(); x.arc(r.G() * R * 0.6, r.G() * R * 0.5, r.U(0.5, 1.8), 0, TAU); x.fill(); }
    }
    if (ph === 1) { // arrecife del concepto: degradado de profundidad, manchas azul-verdosas, algas oscuras, cardúmenes y grano
      x.save(); x.globalCompositeOperation = 'destination-over'; const gr = x.createLinearGradient(0, -R * 1.3, 0, R * 1.3); gr.addColorStop(0, '#0a2a4a'); gr.addColorStop(0.55, '#06182e'); gr.addColorStop(1, '#030a14'); x.fillStyle = gr; x.fillRect(-size / 2, -size / 2, size, size); x.restore();
      x.save(); x.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 12; i++) wc(x, r, r.U(-R * 0.8, R * 0.8), r.U(-R * 0.8, R * 0.8), r.U(R * 0.16, R * 0.4), ['#0f3b63', '#0a4d63', '#14305e', '#0b2547'][i % 4], { layers: 14, alpha: 0.05, ir: 0.45 });
      for (let i = 0; i < 16; i++) { const bx = r.U(-R * 0.95, R * 0.95), h = r.U(R * 0.2, R * 0.55), by = R * 0.95 - Math.abs(bx) * 0.15, pts = [[bx, by]]; for (let k = 1; k <= 5; k++) pts.push([bx + Math.sin(k * 1.1 + i) * r.U(R * 0.02, R * 0.06), by - (h * k) / 5]); brushStroke(x, r, pts, r.U(R * 0.006, R * 0.014), ['#04141e', '#06202c', '#031018'][i % 3], 0.85); }
      x.globalCompositeOperation = 'screen';
      for (let g = 0; g < 3; g++) { const cx = r.U(-R * 0.6, R * 0.6), cy = r.U(-R * 0.4, R * 0.5), col = ['#ff6b57', '#2fd6a2', '#8a63ff'][g]; for (let i = 0; i < 50; i++) { const an = r.U(0, TAU), d = Math.abs(r.G()) * R * 0.1, px = cx + Math.cos(an) * d * 1.8, py = cy + Math.sin(an) * d * 0.8; x.fillStyle = rgba(col, 0.8); x.beginPath(); x.ellipse(px, py, R * 0.007, R * 0.0028, 0.3 + r.G() * 0.1, 0, TAU); x.fill(); x.fillStyle = rgba(col, 0.12); x.beginPath(); x.arc(px, py, R * 0.012, 0, TAU); x.fill(); } }
      for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(190,230,255,${r.U(0.1, 0.7)})`; x.beginPath(); x.arc(r.U(-R, R), r.U(-R, R), r.U(0.6, 2.2), 0, TAU); x.fill(); }
      x.globalCompositeOperation = 'source-over'; for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(${r.U(0, 1) < 0.5 ? '0,0,0' : '255,255,255'},${r.U(0.02, 0.08)})`; x.fillRect(r.U(-R * 1.3, R * 1.3), r.U(-R * 1.3, R * 1.3), 1.4, 1.4); }
      x.restore();
    } else if (ph === 2) { x.save(); x.globalCompositeOperation = 'destination-over'; x.fillStyle = 'rgba(214,218,190,0.55)'; x.fillRect(-size / 2, -size / 2, size, size); x.restore();
    } else if (ph === 3) { x.save(); x.globalCompositeOperation = 'destination-over'; x.fillStyle = rgba(PIG[cols[0]], 0.2); x.fillRect(-size / 2, -size / 2, size, size); x.restore(); }
    if (ph > 0) { const mk = silhouette(c); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-in'; x.imageSmoothingEnabled = true; x.filter = `blur(${Math.max(1.5, cv.width / 260)}px)`; x.drawImage(mk, 0, 0, cv.width, cv.height); x.filter = 'none'; x.restore(); }
    c.stain[ph] = cv; c.stainKey[ph] = key; return cv;
  }

  function spawnWave(c, col) { c.waves = c.waves || []; c.waves.push({ col, t0: T }); if (c.waves.length > 14) c.waves.shift(); }
  /* ───── sprites de ítems ───── */
  const sprites = new Map();
  const PH = mkCanvas(2, 2); let spriteBudget = 1;
  function spr(key, w, h, fn, q = 2) {
    let s = sprites.get(key); if (s) return s;
    if (spriteBudget <= 0) { PH.w = w; PH.h = h; PH.q = 1; return PH; } spriteBudget--;
    q = Math.max(0.9, Math.min(q, 1500 / Math.max(w, h))); s = mkCanvas(w * q, h * q); const x = s.getContext('2d'); x.scale(q, q); x.translate(w / 2, h / 2); fn(x); s.q = q; s.w = w; s.h = h; sprites.set(key, s); if (sprites.size > 900) sprites.delete(sprites.keys().next().value); return s;
  }
  const blit = (s, x, y, sc = 1, rot = 0, a = 1) => { if (s === PH) return; ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); ctx.globalAlpha = a; ctx.drawImage(s, (-s.w / 2) * sc, (-s.h / 2) * sc, s.w * sc, s.h * sc); ctx.restore(); };

  /* ───── layout ───── */
  // la disposición se guarda en el servidor (/api/layout → canvas.layout.json), así es la misma en cualquier vista; localStorage queda como copia si el servidor no responde
  let srvPos = {}, srvOk = false, lastSave = 0, lastJson = '';
  try { fetch('/api/layout', { cache: 'no-store' }).then((q) => (q.ok ? q.json() : null)).then((o) => { if (!o || typeof o !== 'object') return; srvPos = o; srvOk = true; lastJson = ''; for (const c of C.values()) { const q = o[c.key]; if (q && Number.isFinite(q[0]) && Number.isFinite(q[1])) { c.x = q[0]; c.y = q[1]; c.placed = true; c.fixed = true; } } }).catch(() => {}); } catch (_) {}
  function savePos() {
    const now = performance.now(); if (now - lastSave < 2000) return; lastSave = now;
    const o = {}; for (const c of C.values()) if (c.placed) o[c.key] = [Math.round(c.x * 10) / 10, Math.round(c.y * 10) / 10];
    const j = JSON.stringify(o); if (j === lastJson) return; lastJson = j; try { localStorage.setItem('agentCanvas.pos', j); } catch (_) {}
    if (srvOk) { Object.assign(srvPos, o); try { fetch('/api/layout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(srvPos) }).catch(() => {}); } catch (_) {} }
  }
  function relayoutClusters() {
    // posiciones estables entre recargas: se guardan por cluster y se restauran; los nuevos se colocan en orden determinista
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('agentCanvas.pos') || '{}'); } catch (_) {}
    saved = Object.assign(saved, srvPos);
    for (const c of C.values()) { const q = !c.placed && saved[c.key]; if (q && Number.isFinite(q[0]) && Number.isFinite(q[1])) { c.x = q[0]; c.y = q[1]; c.placed = true; c.fixed = true; } }
    const order = [...C.values()].sort((a, b) => b.R - a.R || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    for (const c of order) {
      if (c.placed) continue;
      for (let t = 0; t < 4000; t++) {
        const ang = t * 0.5, rad = 18 * Math.sqrt(t) * 1.6; const px = Math.cos(ang) * rad * 1.35, py = Math.sin(ang) * rad;
        if ([...C.values()].every((o) => !o.placed || Math.hypot(o.x - px, o.y - py) > (o.R + c.R) * 1.3 + 50)) { c.x = px; c.y = py; c.placed = true; break; }
      }
      if (!c.placed) { c.x = (hashStr(c.key) % 1000); c.y = (hashStr(c.key + 'y') % 1000); c.placed = true; }
    }
  }

  // reparto uniforme y orgánico: espiral de Vogel con jitter + relajación (blue-noise) dentro del cluster
  // Tinta: rejilla hexagonal con poco desorden, solo sobre puntos dentro de la forma real de la mancha
  function hexInStain(c, tops, rad, ph = 0) {
    const st = stainFor(c, ph), N = 56, m = mkCanvas(N, N), g = m.getContext('2d', { willReadFrequently: true }); g.drawImage(st, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data, size = (c.Rt || c.R) * 3.0, raw = new Uint8Array(N * N), ok = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) raw[i] = d[i * 4 + 3] > 45 ? 1 : 0;
    for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) { let all = 1; for (let dy = -2; dy <= 2 && all; dy++) for (let dx = -2; dx <= 2; dx++) if (!raw[(y + dy) * N + x + dx]) { all = 0; break; } ok[y * N + x] = all; }
    const inside = (px, py) => { const gx = Math.floor((px + size / 2) / size * N), gy = Math.floor((py + size / 2) / size * N); return gx >= 0 && gy >= 0 && gx < N && gy < N && ok[gy * N + gx] === 1; };
    const half = size / 2; let sp = Math.max(...rad) * 2.2, pts = [];
    for (let k = 0; k < 40; k++) { pts = []; const dy = sp * 0.866; for (let r = -Math.ceil(half / dy); r <= Math.ceil(half / dy); r++) for (let q = -Math.ceil(half / sp); q <= Math.ceil(half / sp); q++) { const x = q * sp + (r & 1 ? sp / 2 : 0), y = r * dy; if (inside(x, y)) pts.push([x, y]); } if (pts.length >= tops.length) break; sp *= 0.93; }
    if (!pts.length) return null;
    let sd = (hashStr(c.key) % 2147483646) + 1; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    const chosen = [pts.reduce((a, p) => (Math.hypot(p[0], p[1]) < Math.hypot(a[0], a[1]) ? p : a))];
    while (chosen.length < tops.length && chosen.length < pts.length) { let best = null, bd = -1; for (const p of pts) { if (chosen.includes(p)) continue; const dm = Math.min(...chosen.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))); if (dm > bd) { bd = dm; best = p; } } chosen.push(best); }
    const idx = tops.map((e, i) => i).sort((a, b) => rad[b] - rad[a]), P = tops.map(() => null);
    const free = chosen.slice().sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
    idx.forEach((i, k) => { const p = free[k] || [0, 0]; P[i] = [p[0] + (rnd() - 0.5) * sp * 0.14, p[1] + (rnd() - 0.5) * sp * 0.14]; });
    for (let it = 0; it < 40; it++) for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1], dd = Math.hypot(dx, dy) || 0.01, mn = (rad[i] + rad[j]) * 0.9; if (dd < mn) { const f = (mn - dd) * 0.5 / dd; P[i][0] -= dx * f; P[i][1] -= dy * f; P[j][0] += dx * f; P[j][1] += dy * f; } }
    return P;
  }
  const hexQueue = new Set();
  function processHex() {
    const c = hexQueue.values().next().value; if (!c) return; hexQueue.delete(c); const h = c._hex; if (!h || !C.has(c.key)) return;
    const { tops, rad } = h; if (tops.some((e) => !c.items.includes(e))) return;
    const HX = hexInStain(c, tops, rad); tops.forEach((e, i) => { e.lt = HX ? [HX[i][0] / c.Rt, HX[i][1] / c.Rt] : null; }); layoutGarden(c, tops, rad);
  }
  // jardín: cada mata toma la coordenada x que tiene su gota en Tinta (proyección sobre la colina); si dos chocan, se reparten en filas escalonadas y se separan en x
  function layoutGarden(c, tops, rad) {
    const n = tops.length, Rt = c.Rt, Bx = Rt * 0.96, By = Rt * 0.2, wcl = rad.map((q) => q * 1.7), rowsN = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(n / 2))));
    const X = tops.map((e) => Math.max(-Bx, Math.min(Bx, (e.lt || e.lf || [0, 0])[0] * Rt))), idx = tops.map((e, i) => i).sort((a, b) => X[a] - X[b] || (tops[a].id < tops[b].id ? -1 : 1)), row = new Array(n), rows = Array.from({ length: rowsN }, () => []);
    idx.forEach((i, k) => {
      let best = 0, bd = -Infinity; for (let q = 0; q < rowsN; q++) { const r = (k + q) % rowsN; let m = 1e9; for (const j of rows[r]) m = Math.min(m, Math.abs(X[i] - X[j]) - (wcl[i] + wcl[j]) * 1.0); if (m >= 0) { best = r; break; } if (m > bd) { bd = m; best = r; } }
      row[i] = best; rows[best].push(i);
    });
    for (let it = 0; it < 60; it++) { for (let r = 0; r < rowsN; r++) { const rr = rows[r].slice().sort((a, b) => X[a] - X[b]); for (let k = 1; k < rr.length; k++) { const a = rr[k - 1], b = rr[k], min = (wcl[a] + wcl[b]) * 1.0, d = X[b] - X[a]; if (d < min) { const f = (min - d) / 2; X[a] -= f; X[b] += f; } } } for (let i = 0; i < n; i++) X[i] = Math.max(-Bx, Math.min(Bx, X[i])); }
    tops.forEach((e, i) => { const y = (rowsN > 1 ? (row[i] / (rowsN - 1)) * 2 - 1 : 0) * By + Math.sin(e.hid * 50) * By * 0.08; e.lg = [X[i] / Rt, y / Rt]; });
  }
  function layoutCluster(c) {
    const tops = c.items.filter((e) => !e.parentId).sort((a, b) => (a.id < b.id ? -1 : 1));
    const kidsOf = new Map(); for (const e of c.items) if (e.parentId) { const m = kidsOf.get(e.parentId) || []; m.push(e); kidsOf.set(e.parentId, m); }
    const rad = tops.map((e) => { const ks = kidsOf.get(e.id) || []; const ku = ks.reduce((a, o) => Math.max(a, o.u), 0); return ks.length ? (e.u + ku) * 1.5 + ku * 1.3 + 0.1 * e.u * ks.length : e.u * 1.35; });
    const sig = c.Rt.toFixed(0) + '|' + tops.map((e, i) => e.id + ':' + rad[i].toFixed(0)).join(',');
    if (c.laySig === sig) return; c.laySig = sig;
    const n = tops.length; if (!n) return;
    const Rr = c.Rt * 0.84, sp = Rr * Math.sqrt(Math.PI / n) * 0.95, rg = rngf(hashStr(c.key));
    const P = tops.map((e, i) => { const a = i * 2.39996 + e.hid * 1.3, r = Rr * 0.9 * Math.sqrt((i + 0.5) / n); return [Math.cos(a) * r + rg.G() * sp * 0.22, Math.sin(a) * r + rg.G() * sp * 0.22]; });
    for (let it = 0; it < 120; it++) {
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1], d = Math.hypot(dx, dy) || 0.01, min = (rad[i] + rad[j]) * 0.95; if (d < min) { const f = (min - d) * 0.5 / d; P[i][0] -= dx * f; P[i][1] -= dy * f; P[j][0] += dx * f; P[j][1] += dy * f; } }
      for (let i = 0; i < n; i++) { const d = Math.hypot(P[i][0], P[i][1]), lim = Math.max(Rr - rad[i] * 0.4, Rr * 0.3); if (d > lim) { P[i][0] *= lim / d; P[i][1] *= lim / d; } }
    }
    // centrado suave para que el conjunto quede equilibrado
    let mx = 0, my = 0; P.forEach((p) => { mx += p[0] / n; my += p[1] / n; }); P.forEach((p) => { p[0] -= mx * 0.7; p[1] -= my * 0.7; });
    tops.forEach((e, i) => { e.lf = [P[i][0] / c.Rt, P[i][1] / c.Rt]; });
    c._hex = { tops, rad }; hexQueue.add(c); // el reparto hexagonal se calcula después, un cluster por fotograma
    layoutGarden(c, tops, rad);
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
      if (!c) { c = { key, x: 0, y: 0, R: 120, placed: false, stain: [], stainKey: [], w: pinStyle != null ? [0, 1, 2, 3].map((j) => (j === pinStyle ? 1 : 0)) : [0.25, 0.25, 0.25, 0.25], items: [], tools: [], mixSig: '' }; C.set(key, c); }
      c.name = arr[0].cwd ? (arr[0].project || arr[0].cwd.split('/').pop()) : 'Conversación suelta';
      c.solo = !arr[0].cwd; c.live = true;
      const w = arr.reduce((a, s) => a + LW[LEVEL[s.kind] ?? 0], 0);
      c.Rt = Math.max(c.solo ? 380 : 420, Math.sqrt(arr.reduce((a, s) => a + Math.pow(SIZE[LEVEL[s.kind] ?? 0] * 3.5, 2), 0))); if (!c.R || !c.placed) c.R = c.Rt;
      const tl = [...new Set(arr.map((s) => (s.tool === 'local' ? null : s.tool)).filter(Boolean))]; c.tools = tl.slice(0, 3); c.mixSig = c.tools.join('');
      const tops = arr.slice().sort((a, b) => (a.id < b.id ? -1 : 1)); // todos ocupan su sitio en la cuadrícula; el hilo solo se conecta a su agente con un haz
      tops.forEach((s, i) => assignItem(s, c, i, tops.length, nowMs, seen, null));
    }
    for (const e of S.values()) e.link = e.s && e.s.parentId && S.has(e.s.parentId) && e.s.parentId !== e.id ? e.s.parentId : null;
    for (const [k, c] of [...C]) if (!groups.has(k)) C.delete(k);
    for (const [id] of [...S]) if (!seen.has(id)) S.delete(id);
    for (const c of C.values()) layoutCluster(c);
    relayoutClusters();
  }
  function assignItem(s, c, i, n, nowMs, seen, child) {
    seen.add(s.id);
    let e = S.get(s.id); const evT = s.events?.length ? s.events[s.events.length - 1].t : s.lastActive;
    if (!e) { e = { id: s.id, p: 0, hold: 0.8 + Math.random() * 3.2, act: 0, burst: 9, lastEv: evT, hid: (hashStr(s.id) % 1000) / 1000, vis: 0, x: 0, y: 0, g: 0.3, wilt: 0, bloom: 0.2 }; S.set(s.id, e); if (pinStyle != null) { e.force = pinStyle; e.p = pinStyle; e.hold = 0; e.vis = 1; } }
    else if (evT > e.lastEv + 50) { e.burst = 0; e.lastEv = evT; }
    e.s = s; e.cluster = c; c.items.push(e); e.state = s.state; e.tool = s.tool; e.level = LEVEL[s.kind] ?? 0; e.u = SIZE[e.level];
    const age = nowMs - (s.lastActive || nowMs), archived = !!s.archived || (s.state !== 'working' && age >= 7 * 864e5);
    const fr = codeFrac(s); if (e.reefLatch === undefined) e.reefLatch = fr >= 0.5; else if (fr > 0.6) e.reefLatch = true; else if (fr < 0.35) e.reefLatch = false;
    if (s.state === 'working') { if (e.lapsed && e.reefLatch) e.lapsed = false; e.tp = e.reefLatch ? 1 : 0; }
    else if (archived) { e.lapsed = true; e.tp = 3; } else e.tp = e.lapsed ? 3 : 2;
    const nm = dbgColor.get(s.id) || (archived ? 'payne' : STATUS_COLOR[s.status] || (s.state === 'working' ? 'indigo' : 'salvia'));
    if (!e.cn) { e.cn = e.cprev = nm; e.ct = 1; } else if (nm !== e.cn) { e.cprev = e.cn; e.cn = nm; e.ct = 0; if (PULSE.has(nm)) spawnWave(c, COLORS[nm]); }
    e.slot = i; e.n = n; e.child = child; e.parentId = child ? child.id : null; e.childN = child ? child.n : 0;
    e.g = dbg2.g ?? clamp(0.3 + (s.steps || 0) / 260, 0.3, 1);
    e.wilt = dbg2.wilt ?? (s.state === 'idle' ? clamp((nowMs - s.lastActive) / (12 * 60e3), 0, 1) : 0);
    e.bloom = dbg2.bloom ?? clamp(0.15 + (s.events?.length || 0) / 14 * 0.85, 0.15, 1);
    e.ring = hashStr(s.id) % 3 === 0;
  }

  /* posición local (respecto al centro del cluster) en cada fase y mezcla continua */
  function phasePos(e, ph, t) {
    const c = e.cluster, R = c.R, n = Math.max(1, e.n), a = e.slot * 2.39996 + e.hid;
    const rr = Math.sqrt((e.slot + 0.5) / n);
    const lf = e.lf || [Math.cos(a) * 0.5 * rr, Math.sin(a) * 0.5 * rr];
    if (ph === 0) { const lt = e.lt || lf; return [lt[0] * R, lt[1] * R * 0.94]; }
    if (ph === 1) { const lt = e.lt || lf; return [lt[0] * R, lt[1] * R * 0.94]; }
    if (ph === 2) { const lg = e.lg || [((e.slot + 0.5) / n - 0.5) * 1.6, 0]; return [lg[0] * R, R * 0.58 + lg[1] * R]; }
    const rings = Math.max(3, Math.ceil(n / 3)), k = e.slot % rings, jj = Math.floor(e.slot / rings), mm = Math.max(1, Math.ceil(n / rings)), rx = R * (0.45 + 0.65 * k / rings), th = (jj / mm) * TAU + k * (TAU / rings) + e.hid * 0.35 + t * (0.14 / (0.7 + k * 0.3)); const X = Math.cos(th) * rx, Y = Math.sin(th) * rx * 0.42, cs = Math.cos(-0.28), sn = Math.sin(-0.28); return [X * cs - Y * sn, X * sn + Y * cs];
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
      if (e.ct < 1) e.ct = Math.min(1, e.ct + dt / 1.1);
      e.act = lerp(e.act, dbg2.act ?? goal, 1 - Math.exp(-dt * 2)); e.vis = lerp(e.vis, 1, 1 - Math.exp(-dt * 2)); e.burst += dt;
    }
    for (const c of C.values()) { if (c.Rt) c.R += (c.Rt - c.R) * (1 - Math.exp(-dt * 1.6)); }
    for (const c of C.values()) {
      const w = [0, 0, 0, 0]; let tot = 0;
      for (const e of c.items) { const p = clamp(e.p, 0, 3), i = Math.min(2, Math.floor(p)), f = p - i, wt = LW[e.level] + 0.2; w[i] += (1 - f) * wt; w[i + 1] += f * wt; tot += wt; }
      for (let i = 0; i < 4; i++) c.w[i] = lerp(c.w[i], tot ? w[i] / tot : i === 0 ? 1 : 0, 1 - Math.exp(-dt * 3));
    }
    // posiciones de ítems (hijos anclados al padre)
    for (const e of S.values()) { const [lx, ly] = itemPos(e, angleT); e.lx = lx; e.ly = ly; }
    for (const e of S.values()) {
      const c = e.cluster; let x = c.x + e.lx, y = c.y + e.ly;
      if (e.parentId && S.get(e.parentId)) { const pe = S.get(e.parentId); const ang = e.hid * TAU + e.childN * 1.9 + angleT * 0.15; const d = pe.u * (1.25 + 0.38 * e.childN); const ox = c.x + pe.lx + Math.cos(ang) * d, oy = c.y + pe.ly + Math.sin(ang) * d * 0.8; /* órbita solo en Sistema solar; en el resto el hilo queda quieto al lado de su agente */ const a0 = (e.childN % 2 ? -0.28 : Math.PI + 0.28) + (e.hid - 0.5) * 0.5, ds = pe.u * (3.2 + 0.7 * e.childN), sx = c.x + pe.lx + Math.cos(a0) * ds * 1.15, sy = c.y + pe.ly + Math.sin(a0) * ds * 0.6, w3 = clamp(e.p - 2, 0, 1); x = lerp(sx, ox, w3); y = lerp(sy, oy, w3); }
      e.x = lerp(e.x || x, x, 0.35); e.y = lerp(e.y || y, y, 0.35); if (!e.x) { e.x = x; e.y = y; }
    }
    // relajación suave entre clusters
    const cs = [...C.values()];
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) { const a = cs[i], b = cs[j]; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, min = (a.R + b.R) * 1.3 + 50; if (d < min && !(a.fixed && b.fixed)) { const f = (min - d) * 0.12, fa = b.fixed ? 0 : a.fixed ? 0 : 1, fb = a.fixed ? 2 : 1, fa2 = b.fixed ? 2 : 1; if (!a.fixed) { a.x -= (dx / d) * f * fa2; a.y -= (dy / d) * f * fa2; } if (!b.fixed) { b.x += (dx / d) * f * fb; b.y += (dy / d) * f * fb; } } }
    // gravedad suave hacia el centro: el lienzo se compacta y solo crece cuando entran proyectos nuevos
    savePos(); const gk = Math.min(0.02, dt * 0.12); for (const c of cs) { if (c.fixed) continue; c.x -= c.x * gk; c.y -= c.y * gk; }
  }

  /* ───── dibujo de formas ───── */
  const col = (e) => e._c || '#888';
  function formInk(e, x, y, u, a, t) {
    const c1 = col(e);
    const sp = spr('ink' + e.id + e._cn, u * 5.6, u * 5.6, (g) => { const r = rngf(hashStr(e.id)); inkDrop(g, r, 0, 0, u * 1.25, c1, 1300, 1.5); for (let i = 0; i < 10; i++) { g.fillStyle = rgba(c1, r.U(0.2, 0.55)); g.beginPath(); g.arc(r.G() * u * 1.3, r.G() * u * 1.3, r.U(0.6, 2.6), 0, TAU); g.fill(); } }, 0.8);
    ctx.save(); ctx.globalCompositeOperation = 'multiply'; blit(sp, x, y, (1 + 0.03 * Math.sin(t * 0.8 + e.hid * 9)) * (e.burst < 1.5 ? 1 + Math.exp(-e.burst * 3) * 0.2 : 1), t * 0.03 + e.hid * 6, a * 0.9); ctx.restore();
  }
  // capa de grano de película de todo el cluster, en los cuatro estilos (fondo, ítems, tentáculos…); una sola capa por cluster: ruido recortado con la silueta del cluster, se dibuja encima de los ítems
  function grainLayer(c) {
    const st = c.stain[0] || c.stain[1] || c.stain[2] || c.stain[3]; if (!st) return null; const key = st.width + ':' + (c.stainKey[0] || c.stainKey[1] || c.stainKey[2] || c.stainKey[3]); if (c.grain && c.grainKey === key) return c.grain;
    if (grainBudget <= 0) return c.grain || null; grainBudget--;
    const N = st.width, M = st.height, g = mkCanvas(N, M), x = g.getContext('2d', { willReadFrequently: true }), im = x.createImageData(N, M), d = im.data;
    for (let i = 0, o = 0; i < N * M; i++, o += 4) { const v = Math.random() < 0.5 ? 0 : 255; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = Math.abs(Math.random() + Math.random() + Math.random() - 1.5) * 2 * 12 * 2.2; }
    x.putImageData(im, 0, 0); x.globalCompositeOperation = 'destination-in'; x.imageSmoothingEnabled = true; x.filter = `blur(${Math.max(1.5, N / 260)}px)`; x.drawImage(silhouette(c), 0, 0, N, M); x.filter = 'none';
    c.grain = g; c.grainKey = key; return g;
  }
  let grainBudget = 1;
  // grano de película sobre un lienzo grande (fondo del arrecife): igual que filmGrain pero con ruido barato
  function grainFast(g, amt) {
    const cv = g.canvas, N = cv.width, M = cv.height, tmp = mkCanvas(N, M), tg = tmp.getContext('2d', { willReadFrequently: true }), im = tg.createImageData(N, M), d = im.data;
    for (let i = 0, o = 0; i < N * M; i++, o += 4) { const v = Math.random() < 0.5 ? 0 : 255; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = Math.abs(Math.random() + Math.random() + Math.random() - 1.5) * 2 * amt * 2.2; }
    tg.putImageData(im, 0, 0); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop'; g.drawImage(tmp, 0, 0); g.restore();
  }
  // grano de película: ruido por píxel (claro/oscuro) solo sobre lo ya pintado
  function filmGrain(g, r, amt) {
    const cv = g.canvas, N = cv.width, M = cv.height, tmp = mkCanvas(N, M), tg = tmp.getContext('2d', { willReadFrequently: true }), im = tg.createImageData(N, M), d = im.data;
    for (let i = 0; i < N * M; i++) { const v = r.U(0, 1) < 0.5 ? 0 : 255, o = i * 4; d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = Math.abs(r.G()) * amt * 2.2; }
    tg.putImageData(im, 0, 0); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop'; g.drawImage(tmp, 0, 0); g.restore();
  }
  // trazo granulado: patrón de ruido del color (huecos aleatorios de opacidad) para que los tentáculos también lleven grano
  const grainPats = new Map();
  function grainPat(c) {
    let p = grainPats.get(c); if (p) return p;
    const tl = mkCanvas(64, 64), tg = tl.getContext('2d', { willReadFrequently: true }); tg.fillStyle = c; tg.fillRect(0, 0, 64, 64);
    const im = tg.getImageData(0, 0, 64, 64), d = im.data; for (let i = 0; i < 64 * 64; i++) { const v = Math.random(); d[i * 4 + 3] = v < 0.3 ? 40 + v * 300 : 255; if (v > 0.93) { d[i * 4] = 255; d[i * 4 + 1] = 255; d[i * 4 + 2] = 255; } }
    tg.putImageData(im, 0, 0); p = ctx.createPattern(tl, 'repeat'); grainPats.set(c, p); return p;
  }
  function formReef(e, x, y, u, a, t) {
    // Medusa en capas: mancha de acuarela, campana con costillas, jaspeado y gránulos; brazos orales y tres familias de tentáculos (gruesos, medios y filamentos)
    const c0 = col(e), c1 = mix(c0, '#ffffff', 0.18), c2 = mix(c0, '#ffffff', 0.6), act = e.act, pul = 0.5 + 0.5 * Math.sin(t * (1.2 + act * 1.6) + e.hid * 6.28), bob = Math.sin(t * 0.8 + e.hid * 5) * u * 0.05;
    const R = u * 0.92;
    const sp = spr('reef2' + e.id + e._cn, u * 6.4, u * 5.6, (g) => {
      const r = rngf(hashStr(e.id) + 3);
      wc(g, r, 0, -R * 0.05, R * 2.0, mix(c0, '#0a2040', 0.3), { layers: 20, alpha: 0.07, ir: 0.45, edge: 0.1, edgeW: 2 });
      wc(g, r, R * 0.2, R * 0.15, R * 1.3, mix(c0, '#10284a', 0.7), { layers: 12, alpha: 0.04, ir: 0.4 });
      for (let k = 0; k < 90; k++) { const an = r.U(0, TAU), d = Math.abs(r.G()) * R * 1.7; g.fillStyle = rgba(mix(c0, '#0a2040', 0.4), r.U(0.05, 0.22)); g.beginPath(); g.arc(Math.cos(an) * d, Math.sin(an) * d * 0.85, r.U(0.5, 1.8), 0, TAU); g.fill(); }
      g.save(); g.globalCompositeOperation = 'screen';
      wc(g, r, 0, 0, R * 2.2, c0, { layers: 10, alpha: 0.03, ir: 0.3 });
      dome(g, r, 0, 0, R, c0, 36, 0.045); dome(g, r, 0, R * 0.04, R * 0.82, c1, 16, 0.04, 0.74); dome(g, r, 0, R * 0.05, R * 0.58, '#ffffff', 12, 0.035, 0.7); dome(g, r, 0, 0, R * 1.12, c0, 8, 0.025);
      g.lineCap = 'round'; for (let k = 0; k < 11; k++) { const f = (k / 10) * 2 - 1, ax = f * R * 0.95; g.strokeStyle = rgba(c2, 0.16); g.lineWidth = Math.max(0.6, R * 0.012); g.beginPath(); g.moveTo(f * R * 0.15, -R * 0.72); g.quadraticCurveTo(ax * 0.9, -R * 0.45, ax, R * 0.02); g.stroke(); }
      g.strokeStyle = rgba(c2, 0.28); g.lineWidth = Math.max(0.7, R * 0.016); g.beginPath(); for (let k = 0; k <= 26; k++) { const f = k / 26, px = (f * 2 - 1) * R * 1.02, py = R * 0.02 + Math.sin(k * 1.9) * R * 0.03; k ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke();
      for (let k = 0; k < 520; k++) { const an = Math.PI + r.U(0, Math.PI), d = Math.sqrt(r.U(0, 1)) * R * 0.95; g.fillStyle = rgba(r.U(0, 1) < 0.5 ? '#ffffff' : c2, r.U(0.12, 0.5)); g.beginPath(); g.arc(Math.cos(an) * d, Math.sin(an) * d * 0.74 + R * 0.04, r.U(0.4, 1.5), 0, TAU); g.fill(); }
      for (let k = 0; k < 520; k++) { const an = r.U(0, TAU), d = Math.sqrt(r.U(0, 1)) * R * 1.9; g.fillStyle = k % 2 ? rgba(c2, r.U(0.1, 0.35)) : rgba('#04101e', r.U(0.1, 0.32)); g.beginPath(); g.arc(Math.cos(an) * d, Math.sin(an) * d * 0.85 - R * 0.05, r.U(1.1, 2.4), 0, TAU); g.fill(); }
      g.restore();
      filmGrain(g, r, 9);
    });
    ctx.save(); ctx.translate(x, y + bob); ctx.scale(1 + 0.04 * pul, 1 - 0.07 * pul);
    blit(sp, 0, -R * 0.2, 1, 0, a * (0.85 + 0.15 * act)); ctx.restore();
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // tentáculos como en el concepto: pocas hebras largas y anchas (3 + 2 + 3), nacen como un hilo fino bajo la campana, engrosan hacia el medio y se afinan al final; onda en S, resplandor suave, núcleo claro
    const L = u * (3.4 + 0.4 * Math.sin(e.hid * 9)), spd = 0.9 + act * 1.4, by0 = y + bob - R * 0.16, pc0 = grainPat(c0);
    const strand = (pts, wmax, fillSt, al, sc) => {
      const Lf = [], Rg = [], n = pts.length - 1;
      for (let j = 0; j <= n; j++) { const f = j / n, p0 = pts[Math.max(0, j - 1)], p1 = pts[Math.min(n, j + 1)], tx = p1[0] - p0[0], ty = p1[1] - p0[1], tl = Math.hypot(tx, ty) || 1, w = Math.max(0.25, wmax * sc * Math.pow(Math.sin(Math.PI * f), 0.8)); Lf.push([pts[j][0] - ty / tl * w, pts[j][1] + tx / tl * w]); Rg.push([pts[j][0] + ty / tl * w, pts[j][1] - tx / tl * w]); }
      ctx.fillStyle = fillSt; ctx.globalAlpha = al; ctx.beginPath(); Lf.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); for (let j = n; j >= 0; j--) ctx.lineTo(Rg[j][0], Rg[j][1]); ctx.closePath(); ctx.fill();
    };
    let sd = 0;
    for (const [gx, cnt] of [[-0.58, 3], [0, 2], [0.58, 3]]) {
      for (let k = 0; k < cnt; k++) {
        sd++; const ph = gx * 3.1 + e.hid * 7 + k * 0.55, x0 = (gx + (k - (cnt - 1) / 2) * 0.1) * R, len = L * (0.82 + 0.18 * Math.sin(sd * 2.3) + (cnt === 2 ? 0.08 : 0)), amp = R * (0.2 + 0.05 * (sd % 3)), fq = 5.2 + (sd % 3) * 0.6, wmax = R * (0.05 + 0.012 * ((sd + 1) % 3));
        const pts = []; for (let j = 0; j <= 30; j++) { const f = j / 30; pts.push([x + x0 * (1 + 0.12 * f) + Math.sin(f * fq - t * spd + ph) * amp * Math.min(1, f * 2.2) + Math.sin(f * fq * 2.1 - t * spd * 1.3 + ph * 2) * amp * 0.12 * f, by0 + f * len]); }
        strand(pts, wmax, rgba(c0, 1), 0.13 * a, 2.6); strand(pts, wmax, pc0, 0.95 * a, 1); strand(pts, wmax, rgba(c2, 1), 0.5 * a, 0.28);
      }
    }
    ctx.globalAlpha = 1;
    for (let k = 0; k < 26; k++) { const ang = e.hid * 40 + k * 2.4 + t * 0.15 * (k % 3 + 1), d = R * (0.8 + (k % 6) * 0.3); const px = x + Math.cos(ang) * d * 1.3, py = y + R * 0.9 + Math.sin(ang * 1.3) * d * 0.8; ctx.fillStyle = rgba(k % 3 ? c1 : c2, (0.3 + 0.35 * (k % 4) / 3) * a); ctx.beginPath(); ctx.ellipse(px, py, Math.max(1.2, R * (0.02 + 0.02 * (k % 3))), Math.max(0.6, R * 0.012), 0.3 + k, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  function formGarden(e, x, y, u, a, t) {
    // Mata de flores como en el concepto: varios tallos altos con flores grandes de pétalos translúcidos, hojas y tallos secos
    const g = e.g, wilt = e.wilt, nst = [4, 3, 2, 2][Math.min(3, e.level || 0)];
    const c1 = col(e), c2 = mix(c1, '#ffffff', 0.35);
    const open = (0.35 + 0.65 * e.bloom) * (1 - 0.45 * wilt) * (1 + (e.burst < 1.5 ? Math.exp(-e.burst * 3) * 0.3 : 0));
    ctx.save(); ctx.lineCap = 'round';
    for (let k = 0; k < nst; k++) {
      const hk = rngf(hashStr(e.id) + 40 + k), off = (k - (nst - 1) / 2) * u * 0.42 + hk.G() * u * 0.08, H = u * (1.5 + 1.9 * g) * (0.78 + 0.34 * hk.U(0, 1));
      const sway = Math.sin(t * 0.7 + e.hid * 6 + k * 1.3) * u * 0.1 + wilt * u * 0.5, bx = x + off, by = y;
      const tx = bx + sway + off * 0.35, ty = by - H, cx = bx + sway * 0.2, cy = by - H * 0.55;
      ctx.globalAlpha = a; ctx.strokeStyle = mix('#2f4d33', '#7a5a34', wilt * 0.85); ctx.lineWidth = Math.max(1.4, u * 0.05);
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
      const leafG = spr('leafG' + e.id + k, u * 1.3, u * 0.7, (gg) => { const r = rngf(hashStr(e.id) + 5 + k); wc(gg, r, 0, 0, u * 0.4, '#5f9a62', { layers: 12, alpha: 0.08, ir: 0.25, sx: 1.7, sy: 0.55 }); });
      const leafB = spr('leafB' + e.id + k, u * 1.3, u * 0.7, (gg) => { const r = rngf(hashStr(e.id) + 6 + k); wc(gg, r, 0, 0, u * 0.4, '#a67a3a', { layers: 12, alpha: 0.08, ir: 0.25, sx: 1.7, sy: 0.55 }); });
      for (let q = 0; q < 3 && leafG !== PH && leafB !== PH; q++) { const f = 0.2 + q * 0.2, px = lerp(lerp(bx, cx, f), lerp(cx, tx, f), f), py = lerp(lerp(by, cy, f), lerp(cy, ty, f), f), side = (q + k) % 2 ? 1 : -1; const rot = side * (0.6 + wilt * 0.7) - 0.15; ctx.save(); ctx.translate(px + side * u * 0.22, py); ctx.rotate(rot); const sc = (0.8 + 0.4 * g) * (1 - 0.12 * q); ctx.globalAlpha = a * (1 - wilt); ctx.drawImage(leafG, -leafG.w * sc / 2, -leafG.h * sc / 2, leafG.w * sc, leafG.h * sc); ctx.globalAlpha = a * wilt; ctx.drawImage(leafB, -leafB.w * sc / 2, -leafB.h * sc / 2, leafB.w * sc, leafB.h * sc); ctx.restore(); }
      const fl = spr('flo' + e.id + e._cn + k, u * 4.4, u * 4.4, (gg) => { const r = rngf(hashStr(e.id) + 9 + k); const n = 5; for (let i = 0; i < n; i++) { const an = (i / n) * TAU + 0.3 + k; wc(gg, r, Math.cos(an) * u * 0.82, Math.sin(an) * u * 0.82, u * 0.68, i % 2 ? c1 : c2, { layers: 12, alpha: 0.1, ir: 0.38, sx: 1.2, sy: 0.75, rot: an }); } wc(gg, r, 0, 0, u * 0.3, '#f4c542', { layers: 9, alpha: 0.12, ir: 0.25 }); wc(gg, r, 0, 0, u * 0.1, '#8b4a1e', { layers: 5, alpha: 0.18, ir: 0.2 }); });
      if (fl === PH) continue; ctx.save(); ctx.translate(tx, ty); ctx.rotate(wilt * 0.7 + Math.sin(t * 0.8 + e.hid + k) * 0.05); ctx.scale(1, 0.82); ctx.globalAlpha = a; const fo = open * (0.85 + 0.25 * hk.U(0, 1)); ctx.drawImage(fl, -fl.w * fo / 2, -fl.h * fo / 2, fl.w * fo, fl.h * fo); ctx.restore();
    }
    ctx.restore();
  }
  function formSolar(e, x, y, u, a, t) {
    const c1 = mix(col(e), '#262422', e.ring ? 0.6 : 0.8), r = u * 1.15, c = e.cluster;
    const sp = spr('pl' + e.id + e._cn, r * 3.4, r * 3.4, (g) => {
      const rg = rngf(hashStr(e.id) + 11); wc(g, rg, 0, 0, r, c1, { layers: 18, alpha: 0.07, ir: 0.12, edge: 0.55, edgeCol: '#2a2622', edgeW: 1.4 });
      g.save(); g.beginPath(); g.arc(0, 0, r * 0.96, 0, TAU); g.clip(); for (let i = -4; i <= 4; i++) { g.strokeStyle = rgba(mix(c1, '#2a2622', 0.4), 0.18); g.lineWidth = r * 0.12; g.beginPath(); g.moveTo(-r, i * r * 0.22 + rg.G() * 2); g.quadraticCurveTo(0, i * r * 0.22 + r * 0.1, r, i * r * 0.22); g.stroke(); } g.restore();
      if (e.ring || e.level === 0) { g.strokeStyle = rgba('#2a2622', 0.6); g.lineWidth = 1.2; g.beginPath(); g.ellipse(0, 0, r * 1.75, r * 0.42, -0.4, 0, TAU); g.stroke(); g.strokeStyle = rgba('#2a2622', 0.25); g.beginPath(); g.ellipse(0, 0, r * 1.5, r * 0.34, -0.4, 0, TAU); g.stroke(); }
    });
    ctx.save(); ctx.globalAlpha = a; blit(sp, x, y, 1, 0, a);
    // sombra: la luz viene del centro del cluster
    const dx = x - c.x, dy = y - c.y, d = Math.hypot(dx, dy) || 1; ctx.save(); ctx.beginPath(); ctx.arc(x, y, r * 0.98, 0, TAU); ctx.clip(); ctx.fillStyle = `rgba(30,28,50,${0.38 * a})`; ctx.beginPath(); ctx.arc(x + (dx / d) * r * 0.55, y + (dy / d) * r * 0.55, r * 0.95, 0, TAU); ctx.fill(); ctx.restore();
    const an = t * 0.8 + e.hid * 9; ctx.fillStyle = rgba('#2a2622', 0.7 * a); ctx.beginPath(); ctx.arc(x + Math.cos(an) * r * 1.5, y + Math.sin(an) * r * 0.9, Math.max(1, r * 0.1), 0, TAU); ctx.fill();
    ctx.restore();
  }
  const FORMS = [formInk, formReef, formGarden, formSolar];
  const SCALE = [1.1, 1, 1.15, 0.5];

  /* ───── render ───── */
  function drawClusterLabel(c, t) {
    const a = clamp(1.3 - cam.z * 0.5, 0.55, 1); const fs = clamp(Math.max(c.R * 0.17, 15 / cam.z), 15, c.R * 0.26);
    const dark = false; ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `italic 600 ${fs}px "Iowan Old Style","Palatino Linotype",Georgia,serif`;
    ctx.fillStyle = dark ? 'rgba(235,245,255,.85)' : 'rgba(40,34,28,.78)'; ctx.globalAlpha = a;
    ctx.fillText(c.name, c.x, c.y - c.R * 1.12);
    ctx.font = `600 ${Math.max(9, fs * 0.42)}px "SF Mono",ui-monospace,monospace`; ctx.fillStyle = dark ? 'rgba(190,215,240,.6)' : 'rgba(70,60,50,.6)';
    ctx.fillText(`${c.items.length} ${c.items.length === 1 ? 'ítem' : 'ítems'}`, c.x, c.y - c.R * 1.12 + fs * 0.85);
    ctx.restore();
  }
  let stainBudget = 1;
  function draw(t) {
    spriteBudget = 1; processHex();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.drawImage(paper, 0, 0, W, H);
    ctx.setTransform(DPR * cam.z, 0, 0, DPR * cam.z, DPR * cam.x, DPR * cam.y);
    const vx0 = -cam.x / cam.z, vy0 = -cam.y / cam.z, vx1 = vx0 + W / cam.z, vy1 = vy0 + H / cam.z;
    const clusters = [...C.values()].sort((a, b) => a.y - b.y); stainBudget = 1;
    const vis = clusters.filter((c) => c.x + c.R * 1.6 > vx0 && c.x - c.R * 1.6 < vx1 && c.y + c.R * 1.6 > vy0 && c.y - c.R * 1.6 < vy1);
    // 1) manchas
    for (const c of vis) {
      const br = 1 + 0.012 * Math.sin(t * 0.5 + c.R);
      for (let i = 0; i < 4; i++) { const w = c.w[i]; if (w < 0.015) continue; let st = c.stain[i]; if (!st || c.stainKey[i] !== i + ':' + Math.round((c.Rt || c.R) / 12) + ':' + c.mixSig) { if (stainBudget > 0 || !st) { st = stainFor(c, i); stainBudget--; } } if (!st) continue; const sz = c.R * 3.0 * br * (c.Rt ? 1 : 1); ctx.globalAlpha = clamp(w * 1.25, 0, 1); ctx.drawImage(st, c.x - sz / 2, c.y - sz / 2, sz, sz); }
      ctx.globalAlpha = 1;
    }
    // ondas de color desde el centro del cluster (independientes: pueden solaparse y mezclarse)
    for (const c of vis) { if (!c.waves || !c.waves.length) continue; c.waves = c.waves.filter((w) => t - w.t0 < 2.8); ctx.save(); for (const w of c.waves) { const k = (t - w.t0) / 2.8, ez = 1 - Math.pow(1 - k, 2.2), r = c.R * (0.08 + 1.2 * ez), al = Math.pow(1 - k, 1.4), wd = c.R * (0.05 + 0.12 * k); const g = ctx.createRadialGradient(c.x, c.y, Math.max(0, r - wd), c.x, c.y, r + wd); g.addColorStop(0, rgba(w.col, 0)); g.addColorStop(0.55, rgba(w.col, 0.42 * al)); g.addColorStop(1, rgba(w.col, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, r + wd, 0, TAU); ctx.fill(); ctx.strokeStyle = rgba(w.col, 0.8 * al); ctx.lineWidth = Math.max(1.5, 3 / cam.z * (1 - k)); ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, TAU); ctx.stroke(); } ctx.restore(); }
    // 2) órbitas (sistema solar) y trazos de suelo
    for (const c of vis) {
      const w = c.w[3]; if (w < 0.05) continue; ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(-0.28); ctx.strokeStyle = `rgba(22,20,20,${0.85 * w})`;
      const ring = Math.max(3, Math.ceil(c.items.filter((e) => !e.parentId).length / 3)); for (let k = 0; k < ring; k++) { const rx = c.R * (0.45 + 0.65 * k / ring); ctx.lineWidth = Math.max(0.6, 1.5 - k * 0.3); ctx.beginPath(); ctx.ellipse(0, 0, rx, rx * 0.42, 0, 0.2, TAU - 0.3 + k * 0.2); ctx.stroke(); }
      ctx.restore();
    }
    // 2b) elementos de los conceptos: corrientes entre medusas (arrecife), semillas (jardín) y cometa (sistema solar)
    for (const c of vis) {
      const tops = c.items.filter((e) => !e.parentId), R = c.R;
      const w1 = c.w[1], w2 = c.w[2], w3 = c.w[3];
      { // hilo ↔ agente (también si el agente está en otro cluster): haz de luz en Arrecife; trazo fino de tinta, tallo o línea oscura en las otras fases
        const w0 = c.w[0];
        for (const k of c.items) { const pe = k.link && S.get(k.link); if (!pe) continue; const x1 = pe.x, x2 = k.x, dd = Math.hypot(x2 - x1, k.y - pe.y);
          if (w1 > 0.05) { ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.lineCap = 'round'; const y1 = pe.y - pe.u * 0.5, y2 = k.y - k.u * 0.5, cx = (x1 + x2) / 2, cy = Math.min(y1, y2) - dd * 0.38, cc = COLORS[pe.cn] || '#8fd6ff', ck = COLORS[k.cn] || cc, gr = ctx.createLinearGradient(x1, y1, x2, y2);
            gr.addColorStop(0, rgba(cc, 0.8)); gr.addColorStop(1, rgba(ck, 0.8));
            ctx.strokeStyle = gr; ctx.globalAlpha = 0.3 * w1; ctx.lineWidth = Math.max(5, R * 0.024); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke();
            ctx.globalAlpha = 0.95 * w1; ctx.lineWidth = Math.max(1.8, R * 0.008); ctx.stroke();
            const f = (t * 0.25 + k.hid) % 1, g2 = 1 - f, px = g2 * g2 * x1 + 2 * g2 * f * cx + f * f * x2, py = g2 * g2 * y1 + 2 * g2 * f * cy + f * f * y2; ctx.globalAlpha = 0.9 * w1; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(px, py, Math.max(1.6, R * 0.007), 0, TAU); ctx.fill(); ctx.restore(); }
          for (const [wp, col2, al2] of [[w0, '30,26,34', 0.55], [c.w[2], '70,100,60', 0.7], [w3, '22,20,20', 0.6]]) { if (wp < 0.05) continue; ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = `rgba(${col2},${al2 * wp})`; ctx.lineWidth = Math.max(1.4, R * 0.0045); ctx.beginPath(); ctx.moveTo(x1, pe.y); ctx.quadraticCurveTo((x1 + x2) / 2, Math.min(pe.y, k.y) - dd * 0.3, x2, k.y); ctx.stroke(); ctx.restore(); } }
      }
      if (w2 > 0.05) {
        { // semillas de diente de león como en el concepto: 16 radios finos de tinta parda desde un punto central, cada uno acabado en una perla; y motas planas de color
          ctx.save(); ctx.lineCap = 'round'; const nS = Math.min(34, 12 + tops.length * 2), nP = Math.min(44, 16 + tops.length * 3), PAL = ['#e8806a', '#5fc9a0', '#a58ce1', '#8ca58c', '#e8806a', '#5fc9a0'], hr = (k, i) => (hashStr(c.key + k + i) % 1000) / 1000, minD = R * 0.07, pts = [];
          for (let i = 0; i < nS; i++) { let px = 0, py = 0; for (let tr = 0; tr < 12; tr++) { px = (hr('s', i * 13 + tr) - 0.5) * R * 1.8; py = -R * 0.02 - hr('y', i * 13 + tr) * R * 0.88; if (pts.every((q) => Math.hypot(q[0] - px, q[1] - py) > minD)) break; } pts.push([px, py]); }
          const rr = R * 0.021, nr = 16, lw = Math.max(0.7, R * 0.0016);
          ctx.strokeStyle = `rgba(52,38,30,${0.8 * w2})`; ctx.fillStyle = `rgba(46,34,28,${0.9 * w2})`; ctx.lineWidth = lw;
          pts.forEach((q, i) => { const px = c.x + q[0] + Math.sin(t * 0.22 + i) * R * 0.012, py = c.y + q[1] + Math.cos(t * 0.17 + i * 1.7) * R * 0.01, rot = i * 0.7, rk = rr * (0.92 + 0.16 * hr('z', i)), tb = Math.max(0.8, rk * 0.07);
            ctx.beginPath(); for (let k = 0; k < nr; k++) { const an = (k / nr) * TAU + rot, ca = Math.cos(an), sa = Math.sin(an); ctx.moveTo(px + ca * rk * 0.1, py + sa * rk * 0.1); ctx.lineTo(px + ca * rk, py + sa * rk); } ctx.stroke();
            ctx.beginPath(); for (let k = 0; k < nr; k++) { const an = (k / nr) * TAU + rot; ctx.moveTo(px + Math.cos(an) * rk + tb, py + Math.sin(an) * rk); ctx.arc(px + Math.cos(an) * rk, py + Math.sin(an) * rk, tb, 0, TAU); } ctx.fill();
            ctx.beginPath(); ctx.arc(px, py, Math.max(1.1, rk * 0.11), 0, TAU); ctx.fill(); });
          for (let i = 0; i < nP; i++) { const px = c.x + (hr('p', i) - 0.5) * R * 2.0, py = c.y + R * 0.5 - hr('q', i) * R * 1.45, r2 = 0.55 + hr('r', i) * 0.75; ctx.fillStyle = rgba(PAL[i % PAL.length], (0.55 + 0.25 * hr('a', i)) * w2); ctx.beginPath(); ctx.arc(px, py, Math.max(1.2, R * 0.0048 * r2), 0, TAU); ctx.fill(); }
        }
        ctx.restore();
      }
      if (w3 > 0.05) {
        ctx.save(); ctx.translate(c.x, c.y); ctx.lineCap = 'round';
        { const P0 = [-R * 1.45, R * 1.05], P1 = [R * 0.55, R * 0.75], P2 = [R * 1.5, -R * 1.1], N = 80; for (const [wd, al, off] of [[0.03, 0.34, 0], [0.011, 0.42, 0.03]]) { const L = [], Rr = []; for (let k = 0; k <= N; k++) { const f = k / N, g = 1 - f, px = g * g * P0[0] + 2 * g * f * P1[0] + f * f * P2[0], py = g * g * P0[1] + 2 * g * f * P1[1] + f * f * P2[1] + R * off * (1 - f), tx = 2 * g * (P1[0] - P0[0]) + 2 * f * (P2[0] - P1[0]), ty = 2 * g * (P1[1] - P0[1]) + 2 * f * (P2[1] - P1[1]), tl = Math.hypot(tx, ty) || 1, w = Math.max(0.3, R * wd * (1 - f) ** 1.3); L.push([px - ty / tl * w, py + tx / tl * w]); Rr.push([px + ty / tl * w, py - tx / tl * w]); } ctx.fillStyle = `rgba(22,20,20,${al * w3})`; ctx.beginPath(); L.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); for (let k = N; k >= 0; k--) ctx.lineTo(Rr[k][0], Rr[k][1]); ctx.closePath(); ctx.fill(); const h = L[0], h2 = Rr[0]; ctx.beginPath(); ctx.arc((h[0] + h2[0]) / 2, (h[1] + h2[1]) / 2, Math.max(1.5, R * wd * 1.9), 0, TAU); ctx.fill(); } }
        ctx.restore();
      }
    }
    // 3) etiquetas de cluster (bajo los ítems)
    for (const c of vis) drawClusterLabel(c, t);
    grainBudget = 1;
    // 4) ítems, ordenados por y
    const items = []; const lod = cam.z < 0.05;
    for (const c of vis) for (const e of c.items) items.push(e);
    items.sort((a, b) => a.y - b.y);
    for (const e of items) {
      const p = clamp(e.p, 0, 3); const u = e.u;
      if (lod) { e._c = COLORS[e.cn]; ctx.fillStyle = rgba(col(e), 0.85); ctx.beginPath(); ctx.arc(e.x, e.y, u * 0.45, 0, TAU); ctx.fill(); continue; }
      const passes = e.ct < 1 ? [[e.cprev, 1 - e.ct], [e.cn, e.ct]] : [[e.cn, 1]];
      for (const [cn, pa] of passes) { e._cn = cn; e._c = COLORS[cn]; for (let i = 0; i < 4; i++) { const w = Math.max(0, 1 - Math.abs(p - i)); if (w < 0.03) continue; FORMS[i](e, e.x, e.y, u * SCALE[i], w * e.vis * pa, t); } }
      if (e.id === selected || e.id === hover) { ctx.save(); ctx.strokeStyle = e.id === selected ? 'rgba(20,16,30,.85)' : 'rgba(20,16,30,.5)'; ctx.lineWidth = 1.8; const [hx, hy, hr] = hit(e); ctx.beginPath(); for (let k = 0; k <= 40; k++) { const an = (k / 40) * TAU * 1.04, rr = (hr + 8) * (1 + 0.03 * Math.sin(k * 1.7 + t)); const px = hx + Math.cos(an) * rr, py = hy + Math.sin(an) * rr; k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.stroke(); ctx.restore(); }
      // onda al recibir un evento
      if (e.burst < 1.6) { const k = e.burst / 1.6; ctx.strokeStyle = rgba(col(e), 0.55 * (1 - k)); ctx.lineWidth = 2; const [bx, by, br] = hit(e); ctx.strokeStyle = rgba(COLORS[e.cn], 0.55 * (1 - k)); ctx.beginPath(); ctx.arc(bx, by, br * (0.8 + k * 1.2), 0, TAU); ctx.stroke(); }
    }
    // 5) grano de película sobre todo el cluster (más marcado en el Arrecife)
    if (!lod) for (const c of vis) { const gl = grainLayer(c); if (!gl) continue; const sz = c.R * 3.0; ctx.globalAlpha = 0.2 + 0.3 * c.w[1] + 0.16 * c.w[2]; ctx.drawImage(gl, c.x - sz / 2, c.y - sz / 2, sz, sz); }
    ctx.globalAlpha = 1;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function emitLabels() {
    const out = [];
    for (const c of C.values()) for (const e of c.items) {
      const [hx, hy, hr] = hit(e); const sx = hx * cam.z + cam.x, sy = (hy - hr * 0.2) * cam.z + cam.y;
      if (sx < -80 || sx > W + 80 || sy < -80 || sy > H + 80) continue;
      const near = (cam.z > 0.95 && e.state === 'working') || cam.z > 1.5 || e.id === selected || e.id === hover;
      if (!near) continue;
      out.push({ id: e.id, x: sx, y: sy, w: 1, R: hr * cam.z, e });
    }
    labelsCb(out, { phases: PHASES, hover, selected, pxPerUnit: 1 });
  }

  /* ───── cámara y puntero ───── */
  function bounds(filter) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, any = false;
    for (const c of C.values()) { if (filter && !filter(c)) continue; any = true; x0 = Math.min(x0, c.x - c.R * 1.15); x1 = Math.max(x1, c.x + c.R * 1.15); y0 = Math.min(y0, c.y - c.R * 1.15); y1 = Math.max(y1, c.y + c.R * 1.15); }
    return any ? [x0, y0, x1, y1] : [-300, -200, 300, 200];
  }
  function fit(snap, filter) {
    const [x0, y0, x1, y1] = bounds(filter);
    const dk = document.getElementById('dock'), open = !!(dk && dk.querySelector(':scope > :not(.hidden)')), L = 250, Rr = open ? 380 : 40, Tp = 90, B = 80;
    const z = clamp(Math.min((W - L - Rr) / (x1 - x0), (H - Tp - B) / (y1 - y0)), 0.03, 1.6);
    anchor = null; cam.tz = z; cam.tx = L + (W - L - Rr) / 2 - ((x0 + x1) / 2) * z; cam.ty = Tp + (H - Tp - B) / 2 - ((y0 + y1) / 2) * z;
    if (snap) { cam.x = cam.tx; cam.y = cam.ty; cam.z = cam.tz; }
  }
  let anchor = null, pickT = 0;
  // el lienzo mide lo que ocupan los proyectos: ni se aleja ni se desplaza mucho más allá, y crece solo cuando entran nuevos
  const minZoom = () => { const [x0, y0, x1, y1] = bounds(); return clamp(Math.min((W - 290) / (x1 - x0), (H - 170) / (y1 - y0)), 0.03, 1.6) * 0.85; };
  function keepInside() {
    if (!userMoved || !S.size) return;
    // si el contenido es mayor que la vista, la vista no sale de él (con un 25 % de holgura); si es menor, queda casi centrado
    const [x0, y0, x1, y1] = bounds(), cx = (W / 2 - cam.x) / cam.z, cy = (H / 2 - cam.y) / cam.z, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, rx = Math.max((x1 - x0) * 0.12, (x1 - x0) / 2 - (W / 2 / cam.z) * 0.75), ry = Math.max((y1 - y0) * 0.12, (y1 - y0) / 2 - (H / 2 / cam.z) * 0.75), dx = (cx - clamp(cx, mx - rx, mx + rx)) * cam.z, dy = (cy - clamp(cy, my - ry, my + ry)) * cam.z;
    if (dx || dy) { cam.x += dx; cam.y += dy; cam.tx += dx; cam.ty += dy; anchor = null; vx = vy = 0; }
  }
  function zoomAt(mx, my, nz) { userMoved = true; nz = Math.max(nz, Math.min(minZoom(), cam.tz)); const wx = (mx - cam.x) / cam.z, wy = (my - cam.y) / cam.z; anchor = { mx, my, wx, wy }; cam.tz = nz; cam.tx = mx - wx * nz; cam.ty = my - wy * nz; }
  const keys = new Set();
  addEventListener('keydown', (e) => { if (/input|textarea|select/i.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; const kk = e.key.toLowerCase(); if (kk.length === 1 && 'wasd'.includes(kk)) { keys.add(kk); userMoved = true; vx = vy = 0; e.preventDefault(); } else if (e.key === 'Enter') { zoomAt(W / 2, H / 2, clamp(cam.tz * 1.9, 0.03, 14)); e.preventDefault(); } else if (e.key === 'Backspace') { zoomAt(W / 2, H / 2, clamp(cam.tz / 1.9, 0.03, 14)); e.preventDefault(); } });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  let drag = null, vx = 0, vy = 0, lastMoveT = 0;
  function panBy(dx, dy) { cam.x += dx; cam.y += dy; cam.tx += dx; cam.ty += dy; if (anchor) { anchor.mx += dx; anchor.my += dy; } }
  const toWorld = (sx, sy) => [(sx - cam.x) / cam.z, (sy - cam.y) / cam.z];
  function hit(e) {
    const ph = Math.round(clamp(e.p, 0, 3)), uu = e.u * SCALE[ph];
    if (ph === 0) return [e.x, e.y, uu * 1.3];
    if (ph === 1) return [e.x, e.y + uu * 0.3, uu * 0.95];
    if (ph === 2) { const H = uu * (1.2 + 1.7 * e.g); return [e.x, e.y - H * 0.5, Math.max(uu * 0.9, H * 0.5)]; }
    return [e.x, e.y, uu * 0.55 * 1.8];
  }
  function pick(sx, sy) {
    const [wx, wy] = toWorld(sx, sy); let best = null, bd = 1e9;
    for (const e of S.values()) { const [hx, hy, r] = hit(e), dx = wx - hx, dy = wy - hy, d = dx * dx + dy * dy, rr = r + 6 / cam.z; if (d < rr * rr && d < bd) { bd = d; best = e.id; } }
    return best;
  }
  canvas.addEventListener('pointerdown', (e) => { vx = vy = 0; drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top;
    if (drag) { if (!drag.moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) { drag.moved = true; userMoved = true; drag.lx = drag.x; drag.ly = drag.y; } if (drag.moved) { const ddx = e.clientX - drag.lx, ddy = e.clientY - drag.ly, now = performance.now(), dtm = Math.max(8, now - lastMoveT) / 1000; panBy(ddx, ddy); vx = lerp(vx, ddx / dtm, 0.5); vy = lerp(vy, ddy / dtm, 0.5); lastMoveT = now; drag.lx = e.clientX; drag.ly = e.clientY; } }
    hover = pick(mx, my); canvas.style.cursor = hover ? 'pointer' : drag?.moved ? 'grabbing' : 'grab';
  });
  canvas.addEventListener('pointerup', (e) => { const r = canvas.getBoundingClientRect(); if (drag && drag.moved && performance.now() - lastMoveT > 90) { vx = vy = 0; } if (drag && !drag.moved) { const id = pick(e.clientX - r.left, e.clientY - r.top); clearTimeout(pickT); pickT = setTimeout(() => opts.onPick?.(id || null), 240); } drag = null; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); userMoved = true; const dy = clamp(e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1), -240, 240), f = Math.exp(-dy * 0.0016), nz = clamp(cam.tz * f, 0.03, 14); const r = canvas.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, nz); }, { passive: false });
  canvas.addEventListener('dblclick', (e) => { clearTimeout(pickT); const r = canvas.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top; const nz = e.shiftKey ? cam.tz / 1.9 : cam.tz * 1.9; zoomAt(mx, my, clamp(nz, 0.03, 14)); });
  window.addEventListener('resize', resize);

  let last = performance.now(), running = true;
  function frame(ms) {
    if (!running) return;
    const rdt = Math.min(0.05, (ms - last) / 1000); last = ms; const dt = rdt * dbg2.timeScale; T += dt;
    step(dt);
    if (keys.size) { const sp = 760 * rdt; const dx = (keys.has('a') ? 1 : 0) - (keys.has('d') ? 1 : 0), dy = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0); panBy(dx * sp, dy * sp); }
    if ((vx || vy) && !drag?.moved) { panBy(vx * rdt, vy * rdt); const dc = Math.exp(-rdt * 4.2); vx *= dc; vy *= dc; if (Math.hypot(vx, vy) < 8) vx = vy = 0; }
    const k = 1 - Math.exp(-rdt * 7); cam.x = lerp(cam.x, cam.tx, k); cam.y = lerp(cam.y, cam.ty, k); cam.z = lerp(cam.z, cam.tz, k);
    if (anchor) { cam.x = anchor.mx - anchor.wx * cam.z; cam.y = anchor.my - anchor.wy * cam.z; cam.tx = anchor.mx - anchor.wx * cam.tz; cam.ty = anchor.my - anchor.wy * cam.tz; if (Math.abs(cam.z - cam.tz) < cam.tz * 0.002) { cam.z = cam.tz; cam.x = cam.tx; cam.y = cam.ty; anchor = null; } }
    keepInside();
    if (!userMoved && Math.floor(ms / 1500) !== frame.fc) { frame.fc = Math.floor(ms / 1500); fit(false); }
    draw(T); emitLabels(); requestAnimationFrame(frame);
  }
  resize(); requestAnimationFrame(frame);

  return {
    setSessions,
    select(id) { selected = id; if (id) { const e = S.get(id); if (e) { userMoved = true; fit(false, (c) => c === e.cluster); } } else if (!userMoved) fit(false); },
    focusHub(k) { const tool = ['claude', 'codex', 'antigravity'][k]; userMoved = true; fit(false, (c) => c.items.some((e) => e.tool === tool)); },
    reset() { userMoved = false; fit(false); },
    debug: dbg2,
    setForce(id, p) { for (const e of S.values()) if (id == null || e.id === id) { e.force = p; if (p != null) e.hold = 0; } },
    setStyle(i) { pinStyle = i; for (const e of S.values()) { e.force = i; if (i != null) { e.p = i; e.hold = 0; e.vis = 1; } } for (const c of C.values()) if (i != null) c.w = [0, 1, 2, 3].map((j) => (j === i ? 1 : 0)); },
    relayout() { setSessions(lastList); },
    burst(id) { for (const e of S.values()) if (id == null || e.id === id) e.burst = 0; },
    replayBirth() { for (const e of S.values()) { e.force = null; e.p = 0; e.hold = 1 + Math.random() * 3.2; e.vis = 0; e.burst = 0; } },
    advance(sec) { for (let i = 0; i < sec * 20; i++) { T += 0.05; step(0.05); } },
    clusters() { return [...C.values()].map((c) => ({ key: c.key, name: c.name, n: c.items.length, tools: c.tools })).sort((a, b) => b.n - a.n); },
    focusCluster(key) { const c = C.get(key); userMoved = true; if (c) fit(false, (o) => o === c); else fit(false); },
    setColor(id, name) { if (!id) return; if (name) dbgColor.set(id, name); else dbgColor.delete(id); setSessions(lastList); },
    pulse(id, names) { const list = Array.isArray(names) ? names : [names]; const cs = id ? [S.get(id)?.cluster].filter(Boolean) : [...C.values()]; for (const c of cs) for (const n of list) spawnWave(c, COLORS[n] || n); },
    colorOf(id) { return S.get(id)?.cn || null; },
    setHover(id) { hover = id; },
    stop() { running = false; },
    hubs: [], _S: S, _C: C, _cam: cam,
  };
}

// Procedural watercolor & cartographic chrome layer for Agent Canvas.
// Zero external dependencies; renders C2 circular astrolabe quadrant blooming
// from the bottom-left compass rose + C1 distinctive individual watercolor
// brushstrokes, bottom-right style swatches, and live curved ink callout.

const TAU = Math.PI * 2;

function rng(seed) {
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
      let u = 0; let v = 0;
      while (!u) u = R();
      while (!v) v = R();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
    },
  };
}

function hexv(h) {
  const s = String(h || '#86b27a').replace('#', '');
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s.slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [134, 178, 122];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(h, a) {
  const [r, g, b] = hexv(h);
  return `rgba(${r},${g},${b},${a})`;
}

function paintBrushStroke(ctx, x0, y0, x1, y1, width, color, opts = {}) {
  const r = rng(opts.seed || 42);
  const layers = opts.layers || 12;
  const baseAlpha = opts.alpha || 0.085;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const bow = opts.bow ?? (r.U(-0.032, 0.032) * len);
  const steps = Math.max(18, Math.min(46, Math.round(len / 9)));

  // un color liso o varios repartidos a lo largo de la pincelada
  const tint = (c, alpha) => {
    if (!Array.isArray(c)) return rgba(c, alpha);
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    c.forEach((k, n) => g.addColorStop(n / (c.length - 1), rgba(k, alpha)));
    return g;
  };

  ctx.save();
  for (let l = 0; l < layers; l++) {
    const topPts = [];
    const botPts = [];
    const lOff = r.G() * width * 0.07;
    const wScale = 0.87 + r.R() * 0.26;
    const phase1 = r.U(0, TAU);
    const phase2 = r.U(0, TAU);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const entry = Math.min(1, Math.pow(t / 0.14, 0.65));
      const exit = Math.min(1, Math.pow((1 - t) / 0.24, 0.72));
      const taper = entry * exit;
      const wob = 1 + 0.11 * Math.sin(t * 9 + phase1) + 0.07 * Math.sin(t * 21 + phase2) + r.G() * 0.04;
      const hw = Math.max(0.5, width * 0.5 * wScale * taper * wob);
      const arc = Math.sin(t * Math.PI) * bow;
      const cx = x0 + dx * t + nx * (arc + lOff + r.G() * 0.85);
      const cy = y0 + dy * t + ny * (arc + lOff + r.G() * 0.85);
      topPts.push([cx + nx * hw, cy + ny * hw]);
      botPts.push([cx - nx * hw, cy - ny * hw]);
    }
    ctx.beginPath();
    ctx.moveTo(topPts[0][0], topPts[0][1]);
    for (let i = 1; i < topPts.length; i++) ctx.lineTo(topPts[i][0], topPts[i][1]);
    for (let i = botPts.length - 1; i >= 0; i--) ctx.lineTo(botPts[i][0], botPts[i][1]);
    ctx.closePath();
    ctx.fillStyle = tint(color, baseAlpha);
    ctx.fill();
    if (l === layers - 1 && opts.edge !== false) {
      ctx.strokeStyle = tint(opts.edgeCol || color, baseAlpha * 2.1);
      ctx.lineWidth = 1.05;
      ctx.stroke();
    }
  }
  const bristles = opts.bristles ?? 8;
  ctx.lineCap = 'round';
  for (let b = 0; b < bristles; b++) {
    const f0 = r.U(0.04, 0.44);
    const f1 = r.U(0.7, 1.05);
    const off = r.U(-0.4, 0.4) * width;
    ctx.beginPath();
    for (let s = 0; s <= 12; s++) {
      const t = f0 + (f1 - f0) * (s / 12);
      const arc = Math.sin(Math.min(1, t) * Math.PI) * bow;
      const px = x0 + dx * t + nx * (arc + off + r.G() * 0.8);
      const py = y0 + dy * t + ny * (arc + off + r.G() * 0.8);
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = tint(opts.edgeCol || color, baseAlpha * r.U(1.15, 2.1));
    ctx.lineWidth = r.U(0.5, 1.35);
    ctx.stroke();
  }
  const splats = opts.splats ?? 4;
  for (let k = 0; k < splats; k++) {
    const t = r.U(0.08, 1.04);
    const side = r.R() > 0.5 ? 1 : -1;
    const dist = side * width * r.U(0.45, 0.9);
    const sx = x0 + dx * t + nx * dist;
    const sy = y0 + dy * t + ny * dist;
    const sr = r.U(0.7, 2.2);
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, TAU);
    ctx.fillStyle = tint(color, baseAlpha * r.U(2.0, 3.8));
    ctx.fill();
  }
  ctx.restore();
}

function paintStain(ctx, cx, cy, rx, ry, color, opts = {}) {
  const r = rng(opts.seed || 77);
  const layers = opts.layers || 11;
  const al = opts.alpha || 0.06;
  const rot = opts.rot || 0;
  const n = 28;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  for (let l = 0; l < layers; l++) {
    const p1 = r.U(0, TAU);
    const p2 = r.U(0, TAU);
    const p3 = r.U(0, TAU);
    const ox = r.G() * rx * 0.035;
    const oy = r.G() * ry * 0.035;
    const sc = 0.9 + (l / layers) * 0.16 + r.G() * 0.025;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const m = 1 + 0.12 * Math.sin(a * 2 + p1) + 0.09 * Math.sin(a * 3 + p2) + 0.05 * Math.sin(a * 5 + p3);
      pts.push([ox + Math.cos(a) * rx * sc * m, oy + Math.sin(a) * ry * sc * m]);
    }
    ctx.beginPath();
    ctx.moveTo((pts[n - 1][0] + pts[0][0]) * 0.5, (pts[n - 1][1] + pts[0][1]) * 0.5);
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5);
    }
    ctx.closePath();
    ctx.fillStyle = rgba(color, al);
    ctx.fill();
    if (l === layers - 1 && opts.edge) {
      ctx.strokeStyle = rgba(opts.edgeCol || color, al * 2.0);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function inkLine(ctx, x0, y0, x1, y1, color = '#2a241e', alpha = 0.36, lw = 0.85, seed = 9) {
  const r = rng(seed);
  const steps = Math.max(10, Math.min(36, Math.round(Math.hypot(x1 - x0, y1 - y0) / 14)));
  ctx.save();
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + (x1 - x0) * t + (i > 0 && i < steps ? r.G() * 0.45 : 0);
    const py = y0 + (y1 - y0) * t + (i > 0 && i < steps ? r.G() * 0.45 : 0);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

// Icono del menú: un proyecto en miniatura, tres agentes de tinta unidos por su hilo sobre una mancha de papel.
// `turn` (0..1) lo hace girar al abrirse; los colores no cambian nunca.
function paintMenuIcon(ctx, cx, cy, R, urgentCount, turn = 0) {
  paintStain(ctx, cx, cy + 1, R * 1.12, R * 1.02, '#cfae86', { seed: 12, alpha: 0.075, layers: 10, edge: true, edgeCol: '#a8845a' });
  ctx.save();
  ctx.translate(cx, cy);
  ctx.save();
  ctx.rotate(turn * 0.9);
  const blots = [
    [-0.36, -0.2, 0.33, '#2d7fa3', '#174a63'],
    [0.42, 0.18, 0.25, '#cf6a48', '#8f3d24'],
    [-0.1, 0.52, 0.18, '#6f9c62', '#3f6a39'],
  ].map(([x, y, r, col, core]) => ({ x: x * R, y: y * R, r: r * R, col, core }));
  blots.forEach((b, k) => {
    paintStain(ctx, b.x, b.y, b.r, b.r * 0.94, b.col, { seed: 31 + k * 7, alpha: 0.13, layers: 9 });
    paintStain(ctx, b.x + b.r * 0.12, b.y + b.r * 0.1, b.r * 0.5, b.r * 0.46, b.core, { seed: 58 + k * 7, alpha: 0.12, layers: 6 });
  });
  ctx.strokeStyle = 'rgba(42,36,30,0.72)';
  ctx.lineWidth = 0.95;
  ctx.lineCap = 'round';
  const [p, q, s] = blots;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.quadraticCurveTo(R * 0.2, -R * 0.46, q.x, q.y);
  ctx.moveTo(p.x, p.y);
  ctx.quadraticCurveTo(-R * 0.52, R * 0.3, s.x, s.y);
  ctx.stroke();
  ctx.restore();

  if (urgentCount > 0) {
    const bx = R * 0.64;
    const by = -R * 0.64;
    const label = String(urgentCount);
    paintStain(ctx, bx, by, 10.5 + Math.max(0, label.length - 1) * 2.6, 10, '#c2241c', {
      seed: 91, alpha: 0.14, layers: 9,
    });
    ctx.fillStyle = '#f8f4ec';
    ctx.font = '700 10px "Iowan Old Style", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx, by + 0.5);
  }
  ctx.restore();
}

// C2 Quarter-circle astrolabe quadrant radiating from bottom-left compass rose
function paintQuadrantVeil(ctx, ox, oy, R) {
  ctx.save();
  // Soft cotton-rag atmospheric quarter-circle veil so canvas breathes softly behind brushstrokes
  ctx.beginPath();
  ctx.moveTo(-10, oy + 80);
  ctx.lineTo(-10, oy - R);
  ctx.arc(ox, oy, R, -Math.PI * 0.54, 0.06);
  ctx.lineTo(ox + R, oy + 80);
  ctx.closePath();
  const gr = ctx.createRadialGradient(ox, oy, 24, ox, oy, R);
  gr.addColorStop(0, 'rgba(235,231,220,0.78)');
  gr.addColorStop(0.68, 'rgba(235,231,220,0.68)');
  gr.addColorStop(0.94, 'rgba(235,231,220,0.34)');
  gr.addColorStop(1, 'rgba(233,232,227,0)');
  ctx.fillStyle = gr;
  ctx.fill();

  ctx.restore();
}

// Concentric engraved astrolabe arcs + degree ticks. `t` (0..1) los va trazando, del interior al limbo.
function paintQuadrantEngraving(ctx, ox, oy, R, t = 1) {
  const A0 = -Math.PI * 0.52;
  const A1 = 0.04;
  const drawn = (i) => easeInOut(span(t, 0.06 + i * 0.09, 0.56 + i * 0.12));
  ctx.save();
  [R * 0.21, R * 0.52, R * 0.83, R].forEach((rad, i) => {
    const k = drawn(i);
    if (k <= 0) return;
    ctx.beginPath();
    ctx.arc(ox, oy, rad, A0, A0 + (A1 - A0) * k);
    ctx.strokeStyle = i === 3 ? 'rgba(48,40,32,0.32)' : 'rgba(48,40,32,0.16)';
    ctx.lineWidth = i === 3 ? 1.0 : 0.75;
    ctx.setLineDash(i === 1 ? [2, 4] : []);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  // every 5° / major every 15°; cada marca brota cuando la pluma ya ha pasado por ella
  const pen = A0 + (A1 - A0) * drawn(3);
  for (let deg = 0; deg <= 90; deg += 5) {
    const a = -(deg * Math.PI) / 180;
    const k = t >= 1 ? 1 : easeOut(span(pen, a, a + 0.22));
    if (k <= 0) continue;
    const major = deg % 15 === 0;
    const r1 = R + (major ? 9 : 4.5) * k;
    ctx.beginPath();
    ctx.moveTo(ox + Math.cos(a) * R, oy + Math.sin(a) * R);
    ctx.lineTo(ox + Math.cos(a) * r1, oy + Math.sin(a) * r1);
    ctx.strokeStyle = major ? 'rgba(48,40,32,0.36)' : 'rgba(48,40,32,0.20)';
    ctx.lineWidth = major ? 0.9 : 0.65;
    ctx.stroke();
  }
  ctx.restore();
}

// C1 distinctive individual brushstroke behind a single row or compact section
function paintDistinctStroke(ctx, rect, color, edgeCol, seed, alpha = 0.075, tilt = -1.8) {
  const w = rect.width;
  const h = rect.height;
  if (w < 24 || h < 12) return;
  const cy = rect.top + h * 0.52;
  const bh = Math.min(44, Math.max(22, h * 0.88));
  paintBrushStroke(ctx, rect.left - 5, cy + tilt, rect.right + 7, cy - tilt, bh, color, {
    seed,
    alpha,
    edgeCol,
    layers: 11,
    bristles: 8,
    splats: 3,
  });
}

// ── Ritmo y agua del menú ──
const span = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const easeOut = (k) => 1 - (1 - k) ** 3;
const easeInOut = (k) => k * k * (3 - 2 * k);

// Avance de la aguada: la gota se hincha despacio, corre y se va frenando en el papel
const washRadius = (u) => (1 - (1 - u) ** 2.4) * (0.35 + 0.65 * easeInOut(span(u, 0, 0.3)));

// Ruido de papel (value noise, varias octavas) sobre una rejilla w×h; `px` = píxeles CSS por celda
function paperNoise(w, h, px, seed, scales) {
  const out = new Float32Array(w * h);
  let total = 0;
  scales.forEach(([size, weight], o) => {
    total += weight;
    const gw = Math.ceil((w * px) / size) + 2;
    const gh = Math.ceil((h * px) / size) + 2;
    const { R } = rng(seed + o * 31);
    const g = Float32Array.from({ length: gw * gh }, () => R() * 2 - 1);
    for (let y = 0; y < h; y++) {
      const fy = (y * px) / size;
      const iy = Math.floor(fy);
      const ky = easeInOut(fy - iy);
      for (let x = 0; x < w; x++) {
        const fx = (x * px) / size;
        const ix = Math.floor(fx);
        const kx = easeInOut(fx - ix);
        const n = iy * gw + ix;
        const top = g[n] + (g[n + 1] - g[n]) * kx;
        const bot = g[n + gw] + (g[n + gw + 1] - g[n + gw]) * kx;
        out[y * w + x] += (top + (bot - top) * ky) * weight;
      }
    }
  });
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}


// Fila señalada, enfocada o elegida: la misma pincelada con más carga de pigmento.
// Pigmento de cada harness, tomado de su marca: aguada, borde y carga
const HARNESS_PIGMENT = {
  claude: ['#d97757', '#a84f32', 0.045],
  codex: [['#b1a7ff', '#a293ff', '#7f86ff'], '#6a5fd0', 0.05],
  antigravity: [['#3186ff', '#00b95c', '#fbbc04', '#fc413d'], ['#2466c4', '#0a8a49', '#b98a08', '#bd322f'], 0.034],
  local: ['#3f66fe', '#2340b8', 0.034], // azul DeepSeek / Qwen
};

// Pigmento de cada color de estado: aguada, borde y carga con la que el texto se lee encima
const STATE_PIGMENT = {
  bermellon: ['#ff3b2e', '#bd0000', 0.036],
  garanza: ['#ff4eae', '#c4006b', 0.036],
  siena: ['#6a6e74', '#141517', 0.038],
  violeta: ['#5a66ff', '#0000c0', 0.034],
  plomo: ['#c6d0dc', '#68768a', 0.062],
  ocre: ['#ffc800', '#b87c00', 0.05],
  indigo: ['#2cc0ff', '#0072b8', 0.044],
  salvia: ['#86b27a', '#3f834f', 0.05],
};

// Pincelada de una fila con el color de su estado; las de los hijos son más finas
function paintStateStroke(ctx, el, r, seed, tilt, strength = 1) {
  const [col, edge, a] = STATE_PIGMENT[el.dataset.cn] || STATE_PIGMENT.salvia;
  const box = el.classList.contains('kid') ? { left: r.left, right: r.right, width: r.width, top: r.top + r.height * 0.14, height: r.height * 0.7 } : r;
  paintDistinctStroke(ctx, box, col, edge, seed, a * strength, tilt);
}

// La misma entrada del menú, suelta sobre el lienzo: papel debajo y la pincelada de su estado encima
export function paintEntry(canvas, el, id) {
  const M = [16, 12];
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round((w + M[0] * 2) * dpr);
  canvas.height = Math.round((h + M[1] * 2) * dpr);
  canvas.style.width = `${w + M[0] * 2}px`;
  canvas.style.height = `${h + M[1] * 2}px`;
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  let seed = 0;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  seed %= 9973;
  const r = { left: M[0], right: M[0] + w, width: w, top: M[1], height: h };
  const y = r.top + h * 0.52;
  paintBrushStroke(g, r.left - 13, y, r.right + 14, y, h * 1.12, '#ebe7dc', { seed, alpha: 0.2, layers: 10, bristles: 0, splats: 0, edge: false, bow: 0 });
  paintStateStroke(g, el, r, seed + 7, seed % 2 ? 1.2 : -1.2, el.classList.contains('lit') ? 1.5 : 1);
}

function inkLoad(el) {
  if (el.matches(':hover, :focus-visible') || el.querySelector(':focus-visible')) return 2.3;
  return el.classList.contains('sel') ? 1.9 : 1;
}

function paintPaperPlate(ctx, rect, accentColor, seed) {
  paintPlateStains(ctx, rect, seed);
  inkPlateEdge(ctx, rect, seed);
}
function paintPlateStains(ctx, rect, seed) {
  const x = rect.left;
  const y = rect.top;
  const w = rect.width;
  const h = rect.height;
  if (w < 40 || h < 40) return;

  paintStain(ctx, x + w * 0.5, y + h * 0.25, w * 0.56, Math.min(h * 0.34, 180), '#f5f0e5', {
    seed: seed + 1, alpha: 0.12, layers: 10,
  });
  paintStain(ctx, x + w * 0.5, y + h * 0.65, w * 0.56, Math.min(h * 0.42, 220), '#f3eee2', {
    seed: seed + 7, alpha: 0.12, layers: 10,
  });
}
function inkPlateEdge(ctx, { left: x, top: y, width: w, height: h }, seed) {
  if (w < 40 || h < 40) return;
  inkLine(ctx, x + 2, y + 14, x + 2, y + h - 14, '#2a241e', 0.22, 0.85, seed + 21);
  inkLine(ctx, x + 2, y + 14, x + 22, y + 14, '#2a241e', 0.28, 0.85, seed + 23);
}

// `k`: qué parte de la curva está ya tendida desde el panel
function inkCalloutCurve(ctx, x0, y0, x1, y1, color, k = 1) {
  if (k <= 0) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(42,36,30,0.44)';
  ctx.lineWidth = 0.95;
  ctx.setLineDash([3, 3.5]);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  const dx = Math.abs(x0 - x1);
  const bend = Math.min(110, Math.max(42, dx * 0.32));
  const mix = (a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const p = [[x0, y0], [x0 - bend, y0 + 22], [x1 + bend, y1 - 28], [x1, y1]];
  const [a, b, c] = [mix(p[0], p[1]), mix(p[1], p[2]), mix(p[2], p[3])];
  const [d, e] = [mix(a, b), mix(b, c)];
  const end = mix(d, e);
  ctx.bezierCurveTo(...a, ...d, ...end);
  ctx.stroke();
  ctx.setLineDash([]);
  const born = easeOut(span(k, 0, 0.25));
  const land = easeOut(span(k, 0.8, 1));
  ctx.beginPath();
  ctx.arc(x0, y0, 6.5 * born, 0, TAU);
  ctx.fillStyle = rgba(color || '#2a241e', 0.22);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x0, y0, 3.0 * born, 0, TAU);
  ctx.fillStyle = '#2a241e';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x1, y1, 2.3 * land, 0, TAU);
  ctx.fillStyle = '#2a241e';
  ctx.fill();
  ctx.restore();
}

const SWATCH_PALETTE = [
  { col: '#b89d7a', edge: '#8b6f4e' }, // Tinta
  { col: '#4ca6c4', edge: '#1e6684' }, // Arrecife
  { col: '#84b472', edge: '#4f7d44' }, // Jardín
  { col: '#e2b254', edge: '#b88224' }, // Solar
];

// Compute circular quadrant radius centered on the bottom-left compass rose
export function getQuadrantMetrics(W, H) {
  const ox = 55;
  const oy = H - 51;
  const R = Math.round(Math.min(540, Math.max(410, Math.min(W * 0.42, H * 0.68))));
  return { ox, oy, R };
}

export function createWatercolorUI() {
  const cv = document.createElement('canvas');
  cv.id = 'art-layer';
  cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);

  const corners = document.createElement('div');
  corners.className = 'atlas-corners';
  corners.setAttribute('aria-hidden', 'true');
  corners.innerHTML = '<i></i>';
  document.body.appendChild(corners);

  const ctx = cv.getContext('2d');
  let W = 0;
  let H = 0;
  let DPR = 1;
  let rafPending = false;
  let state = {
    urgent: 0,
    hasWaiting: false,
    pinnedStyle: null,
    selectedPt: null,
  };

  // Reloj de cada panel: `v` recorre 0→1 una coreografía única (aguada, grabado, pinceladas, texto) y la desanda al cerrar.
  // Se puede invertir a mitad de camino.
  const OPEN_MS = 480;
  const CLOSE_MS = 230;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const newClock = () => ({ v: 0, from: 0, to: 0, p: 1, last: 0, scene: null, paper: null });
  const menu = newClock();
  const panel = newClock(); // el de detalle, a la derecha

  function turn(clock, open) {
    const to = open ? 1 : 0;
    if (clock.to === to) return false;
    clock.from = clock.v;
    clock.to = to;
    clock.last = 0;
    clock.p = calm.matches ? 1 : 0;
    schedule();
    return true;
  }

  function step(clock) {
    if (clock.p < 1) {
      // el reloj arranca en el primer cuadro ya pintado y ningún cuadro lento provoca un salto
      const now = performance.now();
      const dt = clock.last ? Math.min(34, now - clock.last) : 0;
      clock.last = now;
      const ms = (clock.to ? OPEN_MS : CLOSE_MS) * Math.sqrt(Math.max(0.05, Math.abs(clock.to - clock.from)));
      clock.p = Math.min(1, clock.p + dt / ms);
    }
    clock.v = clock.from + (clock.to - clock.from) * (clock.to ? clock.p : 1 - (1 - clock.p) ** 1.7);
  }

  function setMenu(open) {
    if (turn(menu, open)) document.body.classList.toggle('office-closing', !open);
  }

  // Al cerrar, el panel conserva su último contenido hasta que se ha recogido
  function setPanel(open) {
    if (!turn(panel, open)) return;
    panel.scene = null; // el contenido puede ser ya otro
    document.getElementById('detail').classList.toggle('leaving', !open);
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    cv.style.width = `${W}px`;
    cv.style.height = `${H}px`;
  }

  // Shape every item inside #office so its right edge follows the circular arc
  // and its bottom-left clears the Compass Rose smoothly.
  const KID_INDENT = 26; // sangría de los subagentes; en móvil la pone .orow.kid
  function shapeCircularRows(office, ox, oy, R) {
    if (W <= 700) {
      office.querySelectorAll('.c-arc').forEach((el) => {
        el.style.maxWidth = '';
        el.style.marginLeft = '';
      });
      return;
    }
    const oRect = office.getBoundingClientRect();
    const nodes = office.querySelectorAll('.c-arc');
    nodes.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height <= 0) return;
      const cy = r.top + r.height * 0.5;
      const dy = Math.max(0, oy - cy);
      // Indentation near bottom to wrap smoothly around the Compass Rose
      const indent = (dy < 66 ? 78 : dy < 104 ? Math.round(((104 - dy) / 38) * 78) : 0) + (el.classList.contains('kid') ? KID_INDENT : 0);
      const radAvail = dy < R - 18 ? Math.sqrt(Math.max(0, (R - 18) ** 2 - dy * dy)) : 160;
      const leftEdge = oRect.left + 12 + indent;
      const maxW = Math.max(el.classList.contains('osearch') ? 356 : 168, Math.min(390, Math.round(ox + radAvail - leftEdge - 14)));
      el.style.marginLeft = indent ? `${indent}px` : '';
      el.style.maxWidth = `${maxW}px`;
    });
  }

  // Hilo de tinta que sale de la pincelada del proyecto elegido y va enhebrando las de sus agentes
  function paintProjectThread(ctx, row, group) {
    const tip = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left - 2, y: r.top + r.height * 0.52 };
    };
    const tips = [...group.querySelectorAll('.orow')].map(tip);
    if (!tips.length) return;
    const from = tip(row);
    const side = Math.min(from.x, tips[0].x) - 9;
    ctx.save();
    ctx.strokeStyle = '#2a241e';
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.15;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.bezierCurveTo(side, from.y + 2, side, from.y + 12, side, from.y + 24);
    ctx.lineTo(side, tips[0].y - 22);
    ctx.bezierCurveTo(side, tips[0].y - 8, side + 1, tips[0].y, tips[0].x, tips[0].y);
    for (let i = 1; i < tips.length; i++) {
      const a = tips[i - 1];
      const b = tips[i];
      if (a.y > H) break;
      const x = Math.min(a.x, b.x) - 9;
      ctx.moveTo(a.x, a.y);
      ctx.bezierCurveTo(x, a.y + 6, x, b.y - 6, b.x, b.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Momento en que llega el pincel a una altura: primero lo cercano a la rosa
  const brushAt = (dist) => 0.14 + 0.34 * Math.min(1, Math.max(0, dist)) ** 0.85;

  // Bloques de texto del menú que aparecen por separado
  const menuTexts = (office) => [...office.querySelectorAll('.c-arc,.hitlmini,.claimrow')].filter((el) => !el.parentElement.closest('.c-arc,.hitlmini,.claimrow'));

  const layer = (cssW, cssH, k) => {
    const c = document.createElement('canvas');
    c.width = Math.round(cssW * k);
    c.height = Math.round(cssH * k);
    return c;
  };

  // Inversa del avance de la aguada: cuándo llega el agua a una distancia 0…1
  const washTime = new Float32Array(513);
  for (let i = 0, u = 0; i <= 512; i++) {
    while (u < 1 && washRadius(u) < i / 512) u += 0.001;
    washTime[i] = Math.min(1, u);
  }

  // Lienzos y ruido de papel de una zona de la pantalla, en celdas de PX píxeles
  const PX = 3;
  function newScene(clock, x0, y0, cw, ch) {
    const w = cw * PX;
    const h = ch * PX;
    if (clock.paper?.cw !== cw || clock.paper.ch !== ch) {
      clock.paper = {
        cw,
        ch,
        flow: paperNoise(cw, ch, PX, 811, [[118, 1], [46, 0.55], [17, 0.3], [7, 0.16]]),
        grain: paperNoise(cw, ch, PX, 907, [[30, 0.6], [6, 1]]),
      };
    }
    const { flow, grain } = clock.paper;
    const field = () => {
      const c = layer(cw, ch, 1);
      const g = c.getContext('2d');
      return { c, g, img: g.createImageData(cw, ch) };
    };
    const cells = () => new Float32Array(cw * ch);
    const sc = { x0, y0, w, h, cw, ch, flow, grain, wash: cells(), brush: cells(), limb: cells().fill(1), mask: field(), bloom: field(), tmp: layer(w, h, DPR) };
    sc.painted = (fn) => {
      const c = layer(w, h, DPR);
      const g = c.getContext('2d');
      g.setTransform(DPR, 0, 0, DPR, -x0 * DPR, -y0 * DPR);
      fn(g);
      return c;
    };
    // pigmento del frente: ocre que vira a azul grisáceo según el papel
    const px = sc.bloom.img.data;
    for (let i = 0; i < flow.length; i++) {
      const m = Math.min(1, Math.max(0, 0.5 + flow[i] * 1.5));
      px[i * 4] = 176 - 78 * m;
      px[i * 4 + 1] = 134 + 8 * m;
      px[i * 4 + 2] = 88 + 74 * m;
    }
    return sc;
  }
  const washAt = (sc, n, d) => Math.min(0.82, Math.max(0, washTime[Math.round(d * 512)] * 0.74 + sc.flow[n] * (0.03 + 0.15 * d)));
  // cada cerda avanza a su paso
  const hairAt = (y) => Math.sin(y * 2.1) * 0.012 + Math.sin(y * 0.83 + 1) * 0.016;

  // Todo lo que no cambia mientras el menú se mueve: pinturas ya hechas y, por celda, cuándo las alcanza el agua
  function buildMenuScene(office, ox, oy, R) {
    const b = office.getBoundingClientRect();
    const wide = W > 700;
    const x0 = 0;
    const y0 = Math.max(0, wide ? Math.floor(Math.min(b.top, oy - R) - 60) : 0);
    const cw = Math.ceil((Math.min(W, Math.max(b.right, wide ? ox + R : 0) + 60) - x0) / PX);
    const ch = Math.ceil((H - y0) / PX);
    const sc = newScene(menu, x0, y0, cw, ch);
    const { wash, brush, limb, grain } = sc;
    const veil = wide ? sc.painted((g) => paintQuadrantVeil(g, ox, oy, R)) : null;
    const strokes = sc.painted((g) => paintMenuStrokes(g, office, ox, oy, R));

    const reach = Math.max(R + 14, Math.hypot(b.right - ox, oy - b.top));
    const bands = menuTexts(office).map((el) => {
      const r = el.getBoundingClientRect();
      return { cy: r.top + r.height / 2, left: r.left - 14, right: r.right + 26 };
    }).filter((r) => r.right > r.left + 41).sort((a, c) => a.cy - c.cy);

    let bi = 0;
    for (let y = 0; y < ch; y++) {
      const py = y0 + y * PX;
      while (bi < bands.length - 1 && py > (bands[bi].cy + bands[bi + 1].cy) / 2) bi++;
      const band = bands[bi];
      const start = band ? brushAt((oy - band.cy) / reach) : 0.2;
      const hair = hairAt(y);
      for (let x = 0; x < cw; x++) {
        const n = y * cw + x;
        const px = x0 + x * PX;
        const dist = Math.hypot(px - ox, py - oy);
        if (wide) limb[n] = 1 - easeInOut(span(dist, R - 34, R + 12));
        const d = Math.min(1, dist / (reach + 24));
        wash[n] = washAt(sc, n, d);
        const k = band ? Math.min(1, Math.max(0, (px - band.left) / (band.right - band.left))) : d;
        brush[n] = Math.min(0.9, start + 0.24 * (1 - (1 - k) ** 0.7) + hair + grain[n] * 0.03);
      }
    }
    return Object.assign(sc, { scroll: office.scrollTop, reach, veil, strokes });
  }

  // ── Panel de detalle: la misma agua, que entra por el borde derecho de la pantalla ──
  const panelTexts = (el) => [...el.children];
  const panelAt = (y, dr) => 0.14 + 0.3 * Math.min(1, Math.max(0, (y - dr.top) / dr.height)); // el pincel baja por el panel

  function buildPanelScene(detail, dr, accent) {
    const x0 = Math.floor(dr.left - 48);
    const y0 = Math.max(0, Math.floor(dr.top - 48));
    const sc = newScene(panel, x0, y0, Math.ceil((W - x0) / PX), Math.ceil((Math.min(H, dr.bottom + 48) - y0) / PX));
    const ox = W + 30;
    const oy = calloutY(dr);
    const reach = Math.hypot(ox - dr.left, Math.max(oy - dr.top, dr.bottom - oy)) + 24;
    for (let y = 0; y < sc.ch; y++) {
      const py = y0 + y * PX;
      const start = panelAt(py, dr) + hairAt(y);
      const rim = easeInOut(span(py, dr.top - 30, dr.top + 26)) * (1 - easeInOut(span(py, dr.bottom - 26, dr.bottom + 30)));
      for (let x = 0; x < sc.cw; x++) {
        const n = y * sc.cw + x;
        const px = x0 + x * PX;
        sc.limb[n] = rim * easeInOut(span(px, dr.left - 30, dr.left + 26));
        sc.wash[n] = washAt(sc, n, Math.min(1, Math.hypot(px - ox, py - oy) / reach));
        const k = Math.min(1, Math.max(0, (dr.right - px) / dr.width));
        sc.brush[n] = Math.min(0.9, start + 0.24 * (1 - (1 - k) ** 0.7) + sc.grain[n] * 0.03);
      }
    }
    return Object.assign(sc, {
      scroll: detail.scrollTop,
      veil: sc.painted((g) => paintPlateStains(g, dr, 601)),
      strokes: sc.painted((g) => { inkPlateEdge(g, dr, 601); paintPhraseStroke(g, detail, dr, accent); }),
    });
  }

  const calloutY = (dr) => Math.max(dr.top + 36, Math.min(dr.bottom - 36, dr.top + 112));

  function paintPhraseStroke(ctx, detail, dr, accent) {
    const phraseEl = detail.querySelector('.phrase');
    if (!phraseEl) return;
    const pr = phraseEl.getBoundingClientRect();
    if (pr.width <= 20 || pr.top < dr.top - 4 || pr.bottom > dr.bottom + 4) return;
    const pCol = getComputedStyle(phraseEl).getPropertyValue('--c').trim() || accent;
    const py = pr.top + pr.height * 0.52;
    paintBrushStroke(ctx, pr.left - 4, py + 1.5, pr.right + 4, py - 1.5, Math.max(24, pr.height * 0.92), pCol, {
      seed: 640, alpha: 0.036, edgeCol: pCol, layers: 10, bristles: 6, splats: 3,
    });
  }

  function paintPanel(detail) {
    const dr = detail.getBoundingClientRect();
    if (dr.width <= 0 || dr.height <= 0) { panel.p = 1; return; } // tapado por el menú en pantallas estrechas
    const accent = getComputedStyle(detail).getPropertyValue('--c1').trim() || '#86b27a';
    if (panel.scene && panel.to && detail.scrollTop !== panel.scene.scroll) panel.v = panel.p = 1;
    if (panel.p < 1) {
      // las medidas se toman con el texto en su sitio
      if (!panel.scene) { settle(panelTexts(detail), null); panel.scene = buildPanelScene(detail, dr, accent); }
      const sc = panel.scene;
      const t = panel.v;
      drawArrived(sc, sc.veil, sc.wash, 0.16, t);
      drawBloom(sc, t);
      drawArrived(sc, sc.strokes, sc.brush, 0.09, t);
      settle(panelTexts(detail), t, (r) => panelAt(r.top + Math.min(r.height, 80) / 2, dr), 14);
    } else {
      if (panel.scene) { panel.scene = null; settle(panelTexts(detail), null); }
      paintPaperPlate(ctx, dr, accent, 601);
      paintPhraseStroke(ctx, detail, dr, accent);
    }

    // El hilo que lo une a su agente se tiende al final; al cerrar se recoge hacia el panel
    if (state.selectedPt) panel.pt = state.selectedPt;
    const pt = panel.to ? state.selectedPt : panel.pt;
    if (pt && W > 700) {
      const x0 = dr.left + 2;
      if (pt.x > 30 && pt.x < x0 - 28 && pt.y > 24 && pt.y < H - 24) {
        inkCalloutCurve(ctx, x0, calloutY(dr), pt.x, pt.y, pt.color, easeInOut(span(panel.v, 0.5, 1)));
      }
    }
  }

  // Deja ver una pintura solo donde ya ha llegado el agua (o el pincel)
  function drawArrived(sc, art, arrival, soft, t) {
    const { img, g, c } = sc.mask;
    const a = img.data;
    for (let i = 0; i < arrival.length; i++) {
      const k = (t - arrival[i]) / soft;
      a[i * 4 + 3] = k <= 0 ? 0 : k >= 1 ? 255 : 255 * k * k * (3 - 2 * k);
    }
    g.putImageData(img, 0, 0);
    const tg = sc.tmp.getContext('2d');
    tg.globalCompositeOperation = 'copy';
    tg.drawImage(art, 0, 0);
    tg.globalCompositeOperation = 'destination-in';
    tg.imageSmoothingQuality = 'high';
    tg.drawImage(c, 0, 0, sc.tmp.width, sc.tmp.height);
    ctx.drawImage(sc.tmp, sc.x0, sc.y0, sc.w, sc.h);
  }

  // Pigmento que arrastra el frente: se acumula en el borde, granula y se seca por detrás
  function drawBloom(sc, t) {
    const dry = 1 - easeInOut(span(t, 0.5, 0.96));
    if (dry <= 0) return;
    const { img, g, c } = sc.bloom;
    const a = img.data;
    for (let i = 0; i < sc.wash.length; i++) {
      const k = t - sc.wash[i];
      let v = 0;
      if (k > 0 && k < 0.34) {
        const tail = 1 - k / 0.34;
        v = Math.min(1, k / 0.018) * (0.1 * tail * tail + 0.2 * Math.exp(-k * 42)) * (1 + sc.grain[i] * 0.9) * sc.limb[i];
      }
      a[i * 4 + 3] = 255 * v * dry;
    }
    g.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, sc.x0, sc.y0, sc.w, sc.h);
    ctx.restore();
  }

  // El texto se posa sobre su pincelada cuando esta ya ha pasado; `from` es de qué lado llega
  function settle(els, t, brushTime, from) {
    for (const el of els) {
      if (t === null) {
        el.style.opacity = el.style.translate = '';
        continue;
      }
      const at = brushTime(el.getBoundingClientRect()) + 0.09;
      const k = easeOut(span(t, at, at + 0.3));
      el.style.opacity = k.toFixed(3);
      el.style.translate = `${(from * (1 - k)).toFixed(2)}px 0`;
    }
  }
  const settleTexts = (office, t, oy, reach) => settle(menuTexts(office), t, (r) => brushAt((oy - r.top - r.height / 2) / reach), -9);

  // Contenido pintado del menú abierto: cuadrante, pinceladas de cada bloque e hilo entre proyectos
  function paintMenu(ctx, office, ox, oy, quadR) {
    if (W > 700) {
      paintQuadrantVeil(ctx, ox, oy, quadR);
      paintQuadrantEngraving(ctx, ox, oy, quadR);
    }
    paintMenuStrokes(ctx, office, ox, oy, quadR);
  }

  function paintMenuStrokes(ctx, office, ox, oy, quadR) {
    // 2. Open Cuaderno (#office): circularly shaped rows + C1 distinctive individual brushstrokes
    if (office) {
      shapeCircularRows(office, ox, oy, quadR);
      const oRect = office.getBoundingClientRect();
      if (oRect.width > 0 && oRect.height > 0) {
        ctx.save();
        if (W > 700) {
          // Clip watercolor washes strictly inside the circular quadrant arc!
          ctx.beginPath();
          ctx.moveTo(0, H);
          ctx.lineTo(0, oy - quadR - 4);
          ctx.arc(ox, oy, quadR - 2, -Math.PI * 0.55, 0.08);
          ctx.lineTo(0, H);
          ctx.closePath();
          ctx.clip();
        } else {
          ctx.beginPath();
          ctx.rect(0, Math.max(0, oRect.top - 12), W, oRect.height + 24);
          ctx.clip();
        }

        // Paint distinctive individual brushstrokes for each visible block/item
        const searchEl = office.querySelector('[data-wc-block="search"]');
        if (searchEl) {
          const sr = searchEl.getBoundingClientRect();
          if (sr.bottom > oRect.top && sr.top < oRect.bottom) {
            paintDistinctStroke(ctx, sr, '#d9c5a2', '#9e8258', 401, 0.078, -1.6);
            const inp = searchEl.querySelector('input[type="search"]');
            if (inp) {
              const ir = inp.getBoundingClientRect();
              inkLine(ctx, ir.left + 2, ir.bottom - 1, ir.right - 4, ir.bottom - 2, '#2a241e', 0.36, 0.85, 402);
            }
          }
        }

        const hitlRows = office.querySelectorAll('.hitlmini');
        hitlRows.forEach((el, i) => {
          const r = el.getBoundingClientRect();
          if (r.bottom < oRect.top - 8 || r.top > oRect.bottom + 8) return;
          paintDistinctStroke(ctx, r, '#e29f95', '#ad3024', 415 + i * 11, 0.082, i % 2 ? 1.5 : -1.5);
        });

        const claimRows = office.querySelectorAll('.claimrow');
        claimRows.forEach((el, i) => {
          const r = el.getBoundingClientRect();
          if (r.bottom < oRect.top - 8 || r.top > oRect.bottom + 8) return;
          paintDistinctStroke(ctx, r, '#bed4b8', '#688c60', 425 + i * 11, 0.072 * inkLoad(el), i % 2 ? -1.4 : 1.4);
        });

        const hcards = office.querySelectorAll('.hcard');
        hcards.forEach((el, i) => {
          const r = el.getBoundingClientRect();
          if (r.bottom < oRect.top - 8 || r.top > oRect.bottom + 8) return;
          const [col, edge, a] = HARNESS_PIGMENT[el.dataset.tool] || HARNESS_PIGMENT.local;
          const load = (el.getAttribute('aria-pressed') === 'false' ? 0.22 : 1) * (el.matches(':hover, :focus-visible') ? 1.5 : 1);
          paintDistinctStroke(ctx, r, col, edge, 435 + i * 17, a * load, i % 2 ? 1.6 : -1.6);
        });

        // Una pincelada por proyecto y por agente, del color de su estado
        const visible = (r) => r.bottom >= oRect.top - 6 && r.top <= oRect.bottom + 6;
        const projGrp = office.querySelector('[data-wc-block="projects"]');
        const itemGrp = office.querySelector('[data-wc-block="items"]');
        const chosenRow = office.querySelector('[data-cluster-key].sel');
        projGrp?.querySelectorAll('.orow').forEach((el, i) => {
          const r = el.getBoundingClientRect();
          if (visible(r)) paintStateStroke(ctx, el, r, 455 + i * 19, i % 2 ? -1.4 : 1.4, Math.min(1.5, inkLoad(el)) * (chosenRow && el !== chosenRow ? 0.45 : 1));
        });
        itemGrp?.querySelectorAll('.orow').forEach((el, i) => {
          const r = el.getBoundingClientRect();
          if (visible(r)) paintStateStroke(ctx, el, r, 520 + i * 13, i % 2 ? 1.5 : -1.5, Math.min(1.5, inkLoad(el)));
        });
        if (itemGrp && chosenRow) paintProjectThread(ctx, chosenRow, itemGrp);
        ctx.restore();
      }
    }
  }

  function paint() {
    rafPending = false;
    if (!W || !H) resize();
    step(menu);
    if (menu.p >= 1 && !menu.to) document.body.classList.remove('office-closing');
    step(panel);
    const detail = document.getElementById('detail');
    if (panel.p >= 1 && !panel.to && detail?.classList.contains('leaving')) {
      detail.classList.remove('leaving');
      detail.classList.add('hidden');
      settle(panelTexts(detail), null);
      panel.scene = null;
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const officeOpen = menu.v > 0;
    const dockOpen = Math.max(document.body.classList.contains('dock-open') && !panel.to ? 1 : 0, easeInOut(span(panel.v, 0, 0.6)));

    if (W <= 700 && (officeOpen || dockOpen)) {
      ctx.fillStyle = `rgba(233,232,227,${0.84 * Math.max(dockOpen, easeInOut(span(menu.v, 0, 0.6)))})`;
      ctx.fillRect(0, 0, W, H);
    }

    const { ox: defOx, oy: defOy, R: quadR } = getQuadrantMetrics(W, H);
    let ox = defOx;
    let oy = defOy;

    // 1. Bottom-left Compass Rose & C2 Circular Astrolabe Quadrant
    const btn = document.getElementById('officeBtn');
    if (btn) {
      const r = btn.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        ox = r.left + r.width * 0.5;
        oy = r.top + r.height * 0.5;
      }
    }

    // Mientras se mueve, cada capa entra a su tiempo; quieto, se pinta directamente.
    const office = document.getElementById('office');
    // si se hace scroll a media apertura, la pintura preparada ya no vale: se da por terminada
    if (menu.scene && menu.to && office.scrollTop !== menu.scene.scroll) menu.v = menu.p = 1;
    const moving = office && menu.p < 1;
    if (moving) {
      if (!menu.scene) {
        settleTexts(office, null);
        menu.scene = buildMenuScene(office, ox, oy, quadR);
      }
      const sc = menu.scene;
      const t = menu.v;
      if (sc.veil) drawArrived(sc, sc.veil, sc.wash, 0.16, t);
      drawBloom(sc, t);
      if (sc.veil) paintQuadrantEngraving(ctx, ox, oy, quadR, t);
      drawArrived(sc, sc.strokes, sc.brush, 0.09, t);
      settleTexts(office, t, oy, sc.reach);
    } else {
      if (menu.scene) {
        menu.scene = null;
        settleTexts(office, null);
      }
      if (officeOpen) paintMenu(ctx, office, ox, oy, quadR);
    }

    // El icono va encima del origen del cuadrante
    if (btn) {
      const r = btn.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        paintMenuIcon(ctx, ox, oy, Math.min(23, r.width * 0.44), state.urgent, easeOut(menu.v));
      }
    }

    // 3. Bottom-right Painter's Watercolor Style Swatches
    const cycle = document.querySelector('.cycle');
    if (cycle && getComputedStyle(cycle).display !== 'none') {
      const spans = cycle.querySelectorAll('span[data-phase]');
      spans.forEach((el, idx) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        const pal = SWATCH_PALETTE[idx] || SWATCH_PALETTE[0];
        const active = state.pinnedStyle === idx;
        const y = r.top + r.height * 0.52;
        paintBrushStroke(ctx, r.left - 5, y + (idx % 2 ? -1.5 : 1.5), r.right + 5, y + (idx % 2 ? 1.5 : -1.5), active ? 24 : 17, pal.col, {
          seed: 30 + idx * 17,
          alpha: active ? 0.088 : 0.056,
          edgeCol: pal.edge,
          layers: 11,
          bristles: 6,
          splats: 3,
        });
        if (active) {
          inkLine(ctx, r.left + 4, r.bottom + 2, r.right - 4, r.bottom + 1, '#2a241e', 0.56, 1.0, 51 + idx);
        }
      });
    }

    // 4. Right Specimen Apunte (#detail) + Status Brushstroke + Live Callout Curve
    if (detail && !detail.classList.contains('hidden')) paintPanel(detail);

    // 5. Taller / Debug (#dbg) watercolor wash
    const dbg = document.getElementById('dbg');
    if (dbg && !dbg.classList.contains('hidden')) {
      const gr = dbg.getBoundingClientRect();
      if (gr.width > 0 && gr.height > 0) {
        paintPaperPlate(ctx, gr, '#b89d7a', 701);
      }
    }
    if (menu.p < 1 || panel.p < 1) schedule();
  }

  function schedule() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(paint);
  }

  window.addEventListener('resize', () => { resize(); menu.scene = panel.scene = null; schedule(); });
  resize();

  function syncLayout() {
    const office = document.getElementById('office');
    if (!office || !document.body.classList.contains('office-open')) return;
    if (!W || !H) resize();
    const { ox: defOx, oy: defOy, R: quadR } = getQuadrantMetrics(W, H);
    let ox = defOx;
    let oy = defOy;
    const btn = document.getElementById('officeBtn');
    if (btn) {
      const r = btn.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        ox = r.left + r.width * 0.5;
        oy = r.top + r.height * 0.5;
      }
    }
    shapeCircularRows(office, ox, oy, quadR);
  }

  // ¿Cae el punto dentro del cuadrante dibujado? En estrecho el menú no es circular: solo cuentan sus controles.
  function insideMenu(x, y) {
    if (W <= 700) return false;
    const { ox, oy, R } = getQuadrantMetrics(W, H);
    return Math.hypot(x - ox, y - oy) <= R + 9;
  }

  return {
    schedule,
    syncLayout,
    setMenu,
    setPanel,
    insideMenu,
    setBadge(urgent, hasWaiting) {
      if (state.urgent === urgent && state.hasWaiting === hasWaiting) return;
      state.urgent = urgent;
      state.hasWaiting = hasWaiting;
      schedule();
    },
    setStyle(pinnedStyle) {
      if (state.pinnedStyle === pinnedStyle) return;
      state.pinnedStyle = pinnedStyle;
      schedule();
    },
    setSelectedPoint(pt) {
      const prev = state.selectedPt;
      if (!pt && !prev) return;
      if (pt && prev && Math.abs(pt.x - prev.x) < 0.7 && Math.abs(pt.y - prev.y) < 0.7 && pt.color === prev.color) return;
      state.selectedPt = pt;
      schedule();
    },
    attachScroll(el) {
      if (!el || el._wcScrollBound) return;
      el._wcScrollBound = true;
      el.addEventListener('scroll', schedule, { passive: true });
    },
  };
}

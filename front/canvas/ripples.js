// Ondas: una gota que cae en el agua. La superficie se calcula de verdad (altura y pendiente de cada anillo) en una rejilla pequeña
// que se amplía hasta su sitio: todo es proporcional a la mancha, así que nada engorda al alejar el zoom.
import { TAU, clamp, sstep, hexv, mkCanvas } from './math-art.js';

export const WAVE_DUR = 3.6;  // la onda de un cambio de color
export const DROP_DUR = 1.7;  // la ondita de cada acción nueva
const RINGS = 6.5;            // longitudes de onda que caben en el radio
const LUT = 256, height = new Float32Array(LUT + 2), slope = new Float32Array(LUT + 2);

const grids = new Map(); // N -> distancia al centro, luz y lienzo donde se pinta
function gridOf(N) {
  let g = grids.get(N);
  if (g) return g;
  const cv = mkCanvas(N, N), x = cv.getContext('2d');
  g = { cv, x, img: x.createImageData(N, N), dist: new Float32Array(N * N), lit: new Float32Array(N * N) };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = (i + 0.5) / N * 2 - 1, dy = (j + 0.5) / N * 2 - 1, a = Math.atan2(dy, dx), d = Math.hypot(dx, dy);
    // anillos casi redondos, con el temblor justo para que no parezcan de compás
    g.dist[j * N + i] = d * (1 + 0.012 * Math.sin(a * 3 + 0.7) + 0.008 * Math.sin(a * 5 - 1.9));
    g.lit[j * N + i] = d > 1e-4 ? (dx * -0.64 + dy * -0.77) / d : 0; // luz desde arriba a la izquierda
  }
  grids.set(N, g);
  return g;
}

// Tren de ondas de una gota a los `k` (0..1) de su vida
function addDrop(k, amp) {
  if (k <= 0 || k >= 1) return;
  const front = 1 - (1 - k) ** 1.7;                    // sale viva y se va frenando
  const tail = 0.12 + 0.5 * k;                         // el tren se estira al avanzar
  const life = sstep(clamp(k / 0.06, 0, 1)) * (1 - k) ** 1.35 * amp;
  for (let i = 0; i <= LUT; i++) {
    const r = i / LUT, back = front - r;
    if (back < -0.05) break;
    const env = sstep(clamp((back + 0.05) / 0.09, 0, 1)) * Math.exp(-Math.max(0, back) / tail * 1.9);
    const spread = 1 / Math.sqrt(1 + r * 5);           // la energía se reparte por el anillo
    const rim = 1 - sstep(clamp((r - 0.72) / 0.28, 0, 1));
    const a = life * env * spread * rim * 1.7, ph = back * RINGS * TAU;
    height[i] += a * Math.cos(ph);
    slope[i] += a * Math.sin(ph);
  }
}

// Brillo en la ladera que mira a la luz, sombra en la otra y el pigmento en las crestas
function paintWater({ ctx, px }, cx, cy, R, flat, col, dark, strength) {
  const g = gridOf(R * px > 110 ? 240 : 96), out = g.img.data, [cr, cg, cb] = hexv(col);
  const kr = cr * 0.4 + 6, kg = cg * 0.4 + 12, kb = cb * 0.4 + 20;
  const wL = (dark ? 0.5 : 0.8) * strength, wS = (dark ? 0.42 : 0.3) * strength, wC = (dark ? 0.34 : 0.3) * strength;
  for (let n = 0, o = 0; n < g.dist.length; n++, o += 4) {
    const f = g.dist[n] * LUT;
    if (f >= LUT) { out[o + 3] = 0; continue; }
    const i = f | 0, q = f - i;
    const h = height[i] + (height[i + 1] - height[i]) * q, l = (slope[i] + (slope[i + 1] - slope[i]) * q) * g.lit[n];
    const aL = l > 0 ? l * wL : 0, aS = l < 0 ? -l * wS : 0, aC = (h > 0 ? h : -h * 0.35) * wC;
    const sum = aL + aS + aC;
    if (sum < 0.003) { out[o + 3] = 0; continue; }
    out[o] = (255 * aL + kr * aS + cr * aC) / sum;
    out[o + 1] = (255 * aL + kg * aS + cg * aC) / sum;
    out[o + 2] = (255 * aL + kb * aS + cb * aC) / sum;
    out[o + 3] = Math.min(0.8, sum) * 255;
  }
  g.x.putImageData(g.img, 0, 0);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(g.cv, cx - R, cy - R * flat, R * 2, R * 2 * flat);
  ctx.restore();
}

// Lo pintado debajo se curva un poco al paso de los primeros anillos, como visto a través del agua
let under = null;
function refract({ ctx, px }, cx, cy, R, flat) {
  const m = ctx.getTransform(), { canvas } = ctx, X = cx * m.a + m.e, Y = cy * m.d + m.f, rx = R * px, ry = rx * flat;
  if (rx < 60) return; // a ese tamaño no se aprecia
  const x0 = Math.max(0, Math.floor(X - rx)), y0 = Math.max(0, Math.floor(Y - ry));
  const w = Math.min(canvas.width, Math.ceil(X + rx)) - x0, h = Math.min(canvas.height, Math.ceil(Y + ry)) - y0;
  if (w < 4 || h < 4) return;
  under ??= mkCanvas(w, h).getContext('2d');
  if (under.canvas.width < w) under.canvas.width = w;
  if (under.canvas.height < h) under.canvas.height = h;
  under.clearRect(0, 0, under.canvas.width, under.canvas.height);
  under.drawImage(canvas, x0, y0, w, h, 0, 0, w, h);
  const steps = clamp(Math.round(rx / 8), 12, 40); // franjas finas: el desplazamiento cambia de una a otra sin cortes a la vista
  for (let i = 1; i < steps; i++) {
    const s = slope[Math.round((i + 0.5) / steps * LUT)];
    if (Math.abs(s) < 0.05) continue;
    const mag = 1 + s * 0.022 / Math.max(0.25, i / steps), r0 = R * i / steps, r1 = R * (i + 1.15) / steps;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(cx, cy, r1, r1 * flat, 0, 0, TAU); ctx.ellipse(cx, cy, r0, r0 * flat, 0, 0, TAU);
    ctx.clip('evenodd');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(under.canvas, 0, 0, w, h, X - (X - x0) * mag, Y - (Y - y0) * mag, w * mag, h * mag);
    ctx.restore();
  }
}

/** La onda de un cambio de color, a los `k` (0..1) de su vida. flat: escorzo del suelo; dark: si cae sobre fondo oscuro */
export function drawWave(view, x, y, R, flat, col, dark, k) {
  height.fill(0); slope.fill(0);
  addDrop(k * 1.12, 1);
  addDrop((k - 0.13) * 1.15, 0.42); // la gotita que rebota
  refract(view, x, y, R, flat);
  paintWater(view, x, y, R, flat, col, dark, 1);
}

/** La ondita que marca cada acción nueva de un agente. */
export function drawRipple(view, x, y, R, flat, col, dark, k) {
  height.fill(0); slope.fill(0);
  addDrop(k, 0.7);
  paintWater(view, x, y, R, flat, col, dark, 0.6);
}

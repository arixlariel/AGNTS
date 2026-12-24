// Tinta: aguada cálida sobre papel, y cada agente una gota de tinta que se abre en el agua.
import { TAU, clamp, hashStr, mix, rngf, rgba, sstep, wc, stamp } from './math-art.js';
import { COLORS, INK_STYLE, ITEM_OPACITY } from '../../shared/palette.js';

// Contorno de la silueta, en radios: se rodea por fuera, celda a celda, y se suaviza el escalón de la rejilla
const AROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
export function contour(alpha, side, solid = 150, soft = 9) {
  const at = (i, j) => i >= 0 && j >= 0 && i < side && j < side && alpha[j * side + i] >= solid, seen = new Set();
  let best = [];
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) { // si hay motas sueltas, vale el contorno más largo
    if (!at(i, j) || at(i - 1, j) || seen.has(j * side + i)) continue;
    const out = [];
    let x = i, y = j, d = 0;
    do {
      out.push([x, y]); seen.add(y * side + x);
      let k = (d + 6) % 8, tries = 0;
      while (tries < 8 && !at(x + AROUND[k][0], y + AROUND[k][1])) { k = (k + 1) % 8; tries++; }
      if (tries === 8) break;
      x += AROUND[k][0]; y += AROUND[k][1]; d = k;
    } while ((x !== i || y !== j) && out.length < side * 20);
    if (out.length > best.length) best = out;
  }
  const n = best.length, cell = 3 / side;
  return best.map((_, i) => {
    let a = 0, b = 0;
    for (let k = -soft; k <= soft; k++) { const p = best[(i + k + n * soft) % n]; a += p[0]; b += p[1]; }
    return [(a / (2 * soft + 1) + 0.5) * cell - 1.5, (b / (2 * soft + 1) + 0.5) * cell - 1.5];
  });
}

function* paintStain(x, r, R, size, op, q, c) {
  wc(x, r, 0, 0, R * 1.15, '#c4ae90', { layers: 9, alpha: 0.024 * op, ir: 0.28, edge: 0.12 * op, edgeCol: '#968064', edgeW: 1.6 });
  wc(x, r, 0, 0, R * 0.72, '#b8a080', { layers: 6, alpha: 0.02 * op, ir: 0.26 });
  x.save(); x.globalCompositeOperation = 'destination-over'; x.fillStyle = rgba('#cab89d', Math.min(1, 0.075 * op)); x.fillRect(-size / 2, -size / 2, size, size); x.restore();
  yield;
  const path = contour(c.alpha, Math.sqrt(c.alpha.length)), n = path.length;
  if (!n) return;
  const wave = (i, f, p) => Math.sin((i / n) * TAU * f + p), spot = (k) => path[Math.floor(r.R() * n)].map((v) => v * R * k);
  // zonas más cargadas y más lavadas de la misma tierra
  for (let i = 0; i < 7; i++) wc(x, r, ...spot(r.U(0.35, 0.95)), R * r.U(0.22, 0.46), ['#a98a62', '#c9a878', '#8f8a78', '#b7936a'][i % 4], { layers: 9, alpha: 0.017 * op, ir: 0.42 });
  yield;
  // florecidas: donde el agua empujó el pigmento, claro por dentro y con el borde rizado
  for (let i = 0; i < 4; i++) {
    const [bx, by] = spot(r.U(0.5, 0.86)), br = R * r.U(0.12, 0.27);
    x.save(); x.globalCompositeOperation = 'destination-out'; wc(x, r, bx, by, br, '#000000', { layers: 10, alpha: 0.03, ir: 0.44, verts: 18 }); x.restore();
    for (let j = 0; j < 3; j++) wc(x, r, bx, by, br * (1 + j * 0.035), '#8a6f4c', { layers: 6, alpha: 0.0012, ir: 0.44, verts: 18, edge: 0.13 - j * 0.03, edgeCol: '#7d6242', edgeW: R * 0.0032 });
  }
  yield;
  // la marea: al secarse, el pigmento se queda en el borde, más en unos tramos que en otros
  const tide = (inset, width, alpha, col) => {
    const [a, b, d] = [r.U(0, TAU), r.U(0, TAU), r.U(0, TAU)];
    const rim = (i) => inset + 0.006 * wave(i, 11, b) + 0.003 * wave(i, 37, d);
    const load = (i) => clamp(0.42 + 0.44 * wave(i, 2, a) + 0.26 * wave(i, 5, b) + 0.16 * wave(i, 13, d) + 0.07 * wave(i, 31, a), 0, 1.35);
    const line = (i, k) => x.lineTo(path[i % n][0] * R * k, path[i % n][1] * R * k);
    x.globalAlpha = alpha; x.fillStyle = col; x.beginPath();
    for (let i = 0; i <= n; i++) line(i, rim(i % n));
    for (let i = n; i >= 0; i--) line(i, rim(i % n) - width * load(i % n));
    x.closePath(); x.fill();
  };
  x.save();
  for (let i = 0; i < 5; i++) tide(1, 0.24 - i * 0.03, 0.03, '#a5855a');
  for (let i = 0; i < 4; i++) tide(0.995, 0.085 - i * 0.014, 0.055, '#94734a');
  tide(0.985, 0.02, 0.16, '#80623c'); tide(0.985, 0.0085, 0.3, '#6b4f2e');
  tide(0.9, 0.006, 0.16, '#80623c'); // una marea anterior, más adentro
  x.restore();
}

/* ───────── corriente que siguen los filamentos ─────────
   En unidades de la gota (radio 170). La dirección en cada punto se tabula una vez por gota: recorrerla es solo consultar la tabla. */
const UNIT = 170, STEP = 2.1, REACH = 2.24;
const SPAN = 400, CELL = 5, N = (SPAN * 2) / CELL;
const TURN = 1024, COS = new Float32Array(TURN), SIN = new Float32Array(TURN);
for (let i = 0; i < TURN; i++) { COS[i] = Math.cos((i / TURN) * TAU) * STEP; SIN[i] = Math.sin((i / TURN) * TAU) * STEP; }
const outward = new Float32Array(N * N); // tendencia a alejarse del centro
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) outward[j * N + i] = Math.atan2((j + 0.5) * CELL - SPAN, (i + 0.5) * CELL - SPAN) * 0.6;

function tabulate(ox, oy) {
  const current = new Int16Array(N * N);
  const wave = (o, f, fn) => Float32Array.from({ length: N }, (_, i) => fn(((i + 0.5) * CELL - SPAN + o) * f));
  const { sin, cos } = Math;
  const a6 = wave(ox, 0.006, sin), a4s = wave(ox, 0.004, sin), a4c = wave(ox, 0.004, cos), a11c = wave(ox, 0.011, cos), a11s = wave(ox, 0.011, sin);
  const b7 = wave(oy, 0.007, cos), b4s = wave(oy, 0.004, sin), b4c = wave(oy, 0.004, cos), b9c = wave(oy, 0.009, cos), b9s = wave(oy, 0.009, sin);
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
    const noise = a6[i] * b7[j] + (a4s[i] * b4c[j] + a4c[i] * b4s[j]) * 0.7 + (a11c[i] * b9c[j] + a11s[i] * b9s[j]) * 0.5;
    current[k] = Math.round((noise * 2.2 + outward[k]) * (TURN / TAU)) & (TURN - 1);
  }
  return current;
}

// El filamento se afina y se aclara al final. El último tramo, en más pasos si se va a ver de cerca
const taper = (steps) => [[0, 0.5, 1, 1], ...Array.from({ length: steps }, (_, i) => {
  const from = 0.5 + (i / steps) * 0.5, to = 0.5 + ((i + 1) / steps) * 0.5, left = 1 - Math.max(0, (from + to) / 2 - 0.55) / 0.45;
  return [from, to, Math.max(0.06, left ** 1.45), left ** 1.2];
})];
const FAR = taper(3), NEAR = taper(5);
const px = new Float32Array(260), py = new Float32Array(260);

// Gota centrada en el origen: halo de acuarela y 1300 filamentos. `q`: píxeles por unidad. Cede el paso cada pocos filamentos
function* paintDrop(x, r, rad, q, { col, lineCol, innerCol, blend = 'multiply', washMul, innerMul, lineMul, lwMul, dotMul }) {
  const s = rad / UNIT, ox = r.U(0, 1500), oy = r.U(0, 1200), maxR = rad * REACH;
  const halo = wc(x, r, 0, 0, rad * 1.4, col, { layers: 22, alpha: Math.min(0.55, 0.02 * ITEM_OPACITY * washMul), ir: 0.5 });
  wc(x, r, 0, 0, rad * 0.8, innerCol, { layers: 18, alpha: Math.min(0.55, 0.035 * ITEM_OPACITY * innerMul), ir: 0.45 });
  yield;
  const current = tabulate(ox, oy);
  const parts = q * rad > 180 ? NEAR : FAR;
  const skip = Math.max(1, Math.round(5 / (STEP * s * q))); // de un punto al siguiente, unos cinco píxeles
  const limit = (REACH * UNIT * 0.9) ** 2;
  x.save();
  x.globalCompositeOperation = blend; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = lineCol; x.scale(s, s);
  for (let i = 0; i < 1300; i++) {
    const a = r.U(0, TAU), d = Math.abs(r.G()) * UNIT * 0.55;
    const alpha = Math.min(1, r.U(0.025, 0.07) * ITEM_OPACITY * lineMul), width = r.U(0.75, 3.6) * Math.max(0.6, s) * lwMul / s;
    const len = Math.round(55 + r.R() ** 2.2 * 185);
    let X = Math.cos(a) * d, Y = Math.sin(a) * d, n = 1;
    px[0] = X; py[0] = Y;
    while (n <= len) {
      const k = current[((Y + SPAN) / CELL | 0) * N + ((X + SPAN) / CELL | 0)];
      px[n] = X += COS[k]; py[n] = Y += SIN[k]; n++;
      if (X * X + Y * Y > limit) break;
    }
    if (n < 3) continue;
    for (const [from, to, fade, thin] of parts) {
      const i0 = Math.floor(from * (n - 1)), i1 = Math.floor(to * (n - 1));
      if (i1 <= i0) continue;
      x.globalAlpha = alpha * fade;
      x.lineWidth = Math.max(0.25 / s, width * thin);
      x.beginPath(); x.moveTo(px[i0], py[i0]);
      for (let k = i0 + skip; k < i1; k += skip) x.lineTo(px[k], py[k]);
      x.lineTo(px[i1], py[i1]);
      x.stroke();
    }
    if (i % 80 === 79) yield;
  }
  x.restore();
  // el borde se pierde en el agua
  x.save();
  x.globalCompositeOperation = 'destination-in';
  const mask = x.createRadialGradient(0, 0, maxR * 0.68, 0, 0, maxR * 0.96);
  mask.addColorStop(0, 'rgba(0,0,0,1)'); mask.addColorStop(0.65, 'rgba(0,0,0,0.75)'); mask.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = mask; x.fillRect(-maxR, -maxR, maxR * 2, maxR * 2);
  x.restore();
  for (let i = 0; i < 10; i++) {
    x.fillStyle = rgba(lineCol, Math.min(1, r.U(0.2, 0.55) * ITEM_OPACITY * dotMul));
    x.beginPath(); x.arc(r.G() * rad * 1.04, r.G() * rad * 1.04, r.U(0.6, 2.6), 0, TAU); x.fill();
  }
  // lo que se puede pulsar es la mancha del halo
  const xs = halo.map((p) => p[0]), ys = halo.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  x.canvas.hit = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
}

const ITEM_SCALE = 1.85;
function drawDrop({ ctx, t, sprite }, e, u, a) {
  const st = INK_STYLE[e.paint], box = u * 5.6;
  const s = sprite(`ink:${e.id}:${e.paint}`, box, box, (x, q) => paintDrop(x, rngf(hashStr(e.id)), u * 1.25, q, st), 1.7);
  if (!s) return false;
  const sc = 1 + 0.03 * Math.sin(t * 0.8 + e.hid * 9), rot = t * 0.03 + e.hid * 6, cs = Math.cos(rot), sn = Math.sin(rot);
  const [hx, hy, rx, ry] = s.hit;
  e.hit = [(hx * cs - hy * sn) * sc, (hx * sn + hy * cs) * sc, Math.hypot(rx * cs, ry * sn) * sc, Math.hypot(rx * sn, ry * cs) * sc];
  ctx.save();
  ctx.globalCompositeOperation = st.blend || 'multiply';
  stamp(ctx, s, e.x, e.y, a * 0.9 * ITEM_OPACITY, sc, rot);
  ctx.restore();
  return true;
}

// Reguero: la tinta de un agente corre por el papel mojado hasta los que ha lanzado, ancha al salir y afilada en punta por los dos cabos.
// Son tres cintas, de la aguada al nervio, y unas gotas. El trazado se guarda mientras nada se mueva
const RUN = 72, COATS = [[2.1, 0.17], [1.35, 0.2], [0.5, 0.42]]; // tramos del trazado; anchura y opacidad de cada cinta
// cuánto queda del ancho en el punto f del trazado: a cero en los cabos, un pico corto al salir y uno largo al llegar
export const tipOf = (f) => Math.min(1, f / 0.14) ** 0.8 * Math.min(1, (1 - f) / 0.45) ** 1.15;
function runOf(e, p, px) {
  const dx = Math.round((e.x - p.x) * 32) / 32, dy = Math.round((e.y - p.y) * 32) / 32, grown = sstep(e.vis), was = e.run;
  const thin = 1.3 / 2 ** (Math.round(Math.log2(px) * 3) / 3); // de lejos no baja de un píxel; a saltos, para no rehacerlo en cada paso del zoom
  if (was && was.dx === dx && was.dy === dy && was.u === p.u && was.thin === thin && was.grown === grown) return was;
  const seed = hashStr(e.id), r = rngf(seed), ph = r.U(0, 6), bend = seed % 2 ? 0.16 : -0.16;
  const ax = dx * 0.3 - dy * bend, ay = dy * 0.3 + dx * bend, bx = dx * 0.72 - dy * bend * 0.7, by = dy * 0.72 + dx * bend * 0.7;
  const at = (f) => { const m = 1 - f, a = 3 * m * m * f, b = 3 * m * f * f, c = f * f * f; return [a * ax + b * bx + c * dx, a * ay + b * by + c * dy]; };
  const pts = Array.from({ length: RUN + 1 }, (_, i) => at(i / RUN * grown));
  const half = pts.map((_, i) => { // medio ancho en cada punto, con su dirección
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(RUN, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, f = i / RUN, g = f * grown;
    const w = p.u * 0.36 * (0.95 * (1 - f) ** 1.5 + 0.13) * (1 + 0.22 * Math.sin(g * 19 + ph) + 0.12 * Math.sin(g * 43 + ph * 2)), k = Math.max(thin / 2, w) * tipOf(f) / l; // el pico va después del mínimo, para que de lejos tampoco se corte
    return [(a[1] - b[1]) * k, (b[0] - a[0]) * k];
  });
  const coats = COATS.map(([k]) => {
    const path = new Path2D(), side = (i, s) => path.lineTo(pts[i][0] + half[i][0] * s, pts[i][1] + half[i][1] * s);
    for (let i = 0; i <= RUN; i++) side(i, k);
    for (let i = RUN; i >= 0; i--) side(i, -k);
    path.closePath();
    return path;
  });
  const drops = new Path2D();
  for (let i = 0; i < 5; i++) {
    const f = r.U(0.24, 0.94), s = p.u * r.U(0.02, 0.055), [x, y] = at(f).map((v) => v + r.U(-0.32, 0.32) * p.u);
    if (f <= grown) { drops.moveTo(x + s, y); drops.arc(x, y, s, 0, TAU); }
  }
  return (e.run = { dx, dy, u: p.u, thin, grown, coats, drops });
}

function paintNotice(x, r, col) {
  wc(x, r, 0, 0, 15, col, { layers: 10, alpha: 0.055, ir: 0.34 });
  wc(x, r, 0, 0, 8.5, col, { layers: 10, alpha: 0.10, ir: 0.3 });
  x.globalAlpha = 0.16; x.strokeStyle = col;
  for (let i = 0; i < 26; i++) {
    const y = r.G() * 5;
    x.lineWidth = r.U(0.5, 1.4);
    x.beginPath(); x.moveTo(r.U(-6, 2), y); x.quadraticCurveTo(16, y * 0.5, r.U(24, 38), r.G() * 1.2); x.stroke();
  }
}

export const ink = {
  scale: ITEM_SCALE,
  colors: COLORS,
  fallback: 'rgba(196,174,144,0.22)',
  reach: (e) => e.u * ITEM_SCALE * 2.9,
  paintStain,
  drawItem: drawDrop,
  // aviso del borde, apuntando a la derecha: al estamparlo se gira hacia su proyecto
  paintNotice,
  // lleva el color del padre y cambia con él; sale cuando los dos están pintados
  drawLink({ ctx, px }, e, p, importance, colors = COLORS) {
    if (!e.vis || !p.vis) return;
    const { coats, drops } = runOf(e, p, px), shown = sstep(p.vis), fill = (path, a) => { ctx.globalAlpha = a * shown; ctx.fill(path); };
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = mix(colors[p.was], colors[p.cn], sstep(p.mix));
    coats.forEach((path, i) => fill(path, COATS[i][1]));
    fill(drops, 0.3);
    ctx.restore();
  },
  drawScene(view, c, item, link) {
    link();
    for (const e of c.items.slice().sort((a, b) => a.y - b.y)) item(e);
  },
};

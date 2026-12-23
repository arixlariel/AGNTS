// Flora del estilo Jardín: una cabeza de flor por especie, teñida solo con el color de estado del agente.
import { TAU, rgba, mix, BRUSH, wc as wash } from './math-art.js';
import { ITEM_OPACITY } from './palette.js';

const PETAL = { ...BRUSH, layers: 18, max: 9, alpha: 0.05, maxAlpha: 0.62, ir: 0.28 };
const QUICK = { ...PETAL, min: 3, max: 5, verts: 8, subdiv: 1 }; // para lo menudo: hojas y brotes
const wc = (x, r, cx, cy, rad, col, o) => wash(x, r, cx, cy, rad, col, o, o.fast ? QUICK : PETAL);

// Flor tipo cosmos/margarita con pétalos translúcidos y centro ocre cálido
function drawCosmosHead(g, r, u, tint, solid) {
  const R = u * 1.48, a0 = r.U(0, TAU);
  const pOuter = mix(tint, '#ffffff', 0.14);
  const pDark = mix(tint, '#262436', 0.18);

  // Corona trasera de 7-8 pétalos bien separados (contorno floral legible)
  const nb = 7 + (r.R() > 0.45 ? 1 : 0);
  for (let i = 0; i < nb; i++) {
    const an = a0 + (i / nb) * TAU + r.G() * 0.16;
    const d = R * 0.54;
    wc(g, r, Math.cos(an) * d, Math.sin(an) * d, R * 0.36, i % 2 ? tint : pOuter, {
      layers: 10, alpha: 0.11 * ITEM_OPACITY, ir: 0.28, sx: 1.55, sy: 0.76, rot: an,
    });
  }
  // Pétalos interiores más pequeños para profundidad de acuarela
  for (let i = 0; i < 6; i++) {
    const an = a0 + ((i + 0.5) / 6) * TAU + r.G() * 0.18;
    const d = R * 0.36;
    wc(g, r, Math.cos(an) * d, Math.sin(an) * d, R * 0.26, pDark, {
      layers: 7, alpha: 0.075 * ITEM_OPACITY, ir: 0.26, sx: 1.35, sy: 0.72, rot: an,
    });
  }
  // Centro dorado cálido con núcleo terracota
  if (solid) {
    wc(g, r, 0, 0, R * 0.24, '#e8b83d', { layers: 8, alpha: 0.16 * ITEM_OPACITY, ir: 0.2 });
    wc(g, r, 0, 0, R * 0.095, '#985028', { layers: 5, alpha: 0.25 * ITEM_OPACITY, ir: 0.2 });
  } else {
    wc(g, r, 0, 0, R * 0.2, '#e2c868', { layers: 7, alpha: 0.14 * ITEM_OPACITY, ir: 0.22 });
    wc(g, r, 0, 0, R * 0.08, '#8f6438', { layers: 4, alpha: 0.18 * ITEM_OPACITY, ir: 0.2 });
  }
}

export function drawBaseLeaf(g, r, u) {
  const c = '#6c926c';
  wc(g, r, u * 0.9, 0, u * 0.36, c, { layers: 10, alpha: 0.11 * ITEM_OPACITY, ir: 0.26, sx: 2.3, sy: 0.44 });
  wc(g, r, u * 0.78, 0, u * 0.24, mix(c, '#3e5e41', 0.45), { layers: 7, alpha: 0.08 * ITEM_OPACITY, ir: 0.22, sx: 2.2, sy: 0.32 });
}

export function drawStem(g, bx, by, cx, cy, tx, ty, w) {
  const N = 18, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
    pts.push([a * bx + b * cx + c * tx, a * by + b * cy + c * ty]);
  }
  const gr = g.createLinearGradient(bx, by, tx, ty);
  gr.addColorStop(0, '#2e4730');
  gr.addColorStop(0.5, '#4d6c4d');
  gr.addColorStop(1, '#6f8e6f');
  const L = [], Rr = [];
  for (let i = 0; i <= N; i++) {
    const p = pts[i], q = pts[Math.min(N, i + 1)], s = pts[Math.max(0, i - 1)];
    const dx = q[0] - s[0], dy = q[1] - s[1], d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d, ny = dx / d, ww = w * (1 - 0.32 * (i / N)) / 2;
    L.push([p[0] + nx * ww, p[1] + ny * ww]);
    Rr.push([p[0] - nx * ww, p[1] - ny * ww]);
  }
  g.beginPath();
  L.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  for (let i = N; i >= 0; i--) g.lineTo(Rr[i][0], Rr[i][1]);
  g.closePath();
  g.fillStyle = gr;
  const prevAlpha = g.globalAlpha;
  g.globalAlpha = Math.min(1, prevAlpha * 0.92 * ITEM_OPACITY);
  g.fill();
  g.globalAlpha = prevAlpha;
}

// Altura relativa y número de tallos según el nivel del ítem (agente, hilo, API, local)
export const FLORA_META = {
  cosmos:   { heightMul: 1.0,  stemCounts: [4, 3, 2, 2] },
  sunburst: { heightMul: 1.08, stemCounts: [4, 3, 2, 2] },
  iris:     { heightMul: 1.16, stemCounts: [3, 3, 2, 2] },
  anemone:  { heightMul: 0.96, stemCounts: [4, 3, 2, 2] },
  dahlia:   { heightMul: 1.04, stemCounts: [4, 3, 2, 2] },
  hibiscus: { heightMul: 1.02, stemCounts: [3, 3, 2, 2] },
  daffodil: { heightMul: 1.08, stemCounts: [4, 3, 2, 2] },
  clematis: { heightMul: 1.0,  stemCounts: [4, 3, 2, 2] },
  orchid:   { heightMul: 1.12, stemCounts: [3, 3, 2, 2] },
};

function drawSunburstHead(g, r, R, tint) {
  const pOuter = mix(tint, '#ffffff', 0.1);
  const rays = 11 + (r.R() > 0.45 ? 2 : 0);
  const a0 = r.U(0, TAU);
  for (let i = 0; i < rays; i++) {
    const an = a0 + (i / rays) * TAU + r.G() * 0.06;
    const d = R * 0.58;
    wc(g, r, Math.cos(an) * d, Math.sin(an) * d * 0.86, R * 0.23, i % 2 ? tint : pOuter, {
      layers: 5, alpha: 0.18 * ITEM_OPACITY, ir: 0.18, sx: 2.35, sy: 0.34, rot: an, fast: true,
    });
  }
  // Raised domed ochre-terracotta cone center
  wc(g, r, 0, -R * 0.04, R * 0.29, '#c76e2c', { layers: 6, alpha: 0.2 * ITEM_OPACITY, ir: 0.22, sx: 1.05, sy: 0.88, fast: true });
  wc(g, r, 0, -R * 0.08, R * 0.19, '#e8b43c', { layers: 5, alpha: 0.18 * ITEM_OPACITY, ir: 0.2, sx: 1.0, sy: 0.8, fast: true });
  g.save();
  g.fillStyle = rgba('#5d321c', Math.min(1, 0.72 * ITEM_OPACITY));
  for (let i = 0; i < 9; i++) {
    const an = r.U(0, TAU), dd = R * r.U(0.04, 0.18);
    g.beginPath(); g.arc(Math.cos(an) * dd, Math.sin(an) * dd * 0.8 - R * 0.04, Math.max(0.8, R * 0.025), 0, TAU); g.fill();
  }
  g.restore();
}

function drawIrisHead(g, r, R, tint) {
  const pLight = mix(tint, '#ffffff', 0.22);
  const pDeep = mix(tint, '#20183a', 0.28);
  // 3 graceful drooping falls (lower wings) with negative space between them
  for (const [ox, oy, rot, col] of [
    [-R * 0.56, R * 0.18, 0.72, pDeep],
    [R * 0.56, R * 0.18, -0.72, pDeep],
    [0, R * 0.34, 0, tint],
  ]) {
    wc(g, r, ox, oy, R * 0.32, col, { layers: 6, alpha: 0.16 * ITEM_OPACITY, ir: 0.22, sx: 0.68, sy: 1.65, rot, fast: true });
  }
  // 3 arched upright standards (upper crown petals)
  for (const [ox, oy, rot, col] of [
    [-R * 0.28, -R * 0.42, -0.34, pLight],
    [R * 0.28, -R * 0.42, 0.34, pLight],
    [0, -R * 0.52, 0, tint],
  ]) {
    wc(g, r, ox, oy, R * 0.3, col, { layers: 6, alpha: 0.16 * ITEM_OPACITY, ir: 0.22, sx: 0.64, sy: 1.52, rot, fast: true });
  }
  // Crisp pale gold throat crest
  wc(g, r, 0, R * 0.04, R * 0.15, '#ecc046', { layers: 5, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, sx: 1.25, sy: 0.6, fast: true });
}

function drawAnemoneHead(g, r, R, tint) {
  const pOuter = mix(tint, '#ffffff', 0.16);
  const pBase = mix(tint, '#262030', 0.22);
  const a0 = r.U(0, TAU);
  // Crisp 5-petal star cup with clear notches
  for (let i = 0; i < 5; i++) {
    const an = a0 + (i / 5) * TAU + r.G() * 0.08;
    const d = R * 0.48;
    wc(g, r, Math.cos(an) * d, Math.sin(an) * d, R * 0.36, i % 2 ? tint : pOuter, {
      layers: 6, alpha: 0.165 * ITEM_OPACITY, ir: 0.2, sx: 1.38, sy: 0.84, rot: an, fast: true,
    });
    wc(g, r, Math.cos(an) * d * 0.52, Math.sin(an) * d * 0.52, R * 0.16, pBase, {
      layers: 4, alpha: 0.11 * ITEM_OPACITY, ir: 0.2, sx: 1.1, sy: 0.8, rot: an, fast: true,
    });
  }
  // Signature crisp dark charcoal center ring with tiny cream stamens
  wc(g, r, 0, 0, R * 0.22, '#2e2a34', { layers: 6, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, fast: true });
  wc(g, r, 0, 0, R * 0.11, '#6d7c5c', { layers: 4, alpha: 0.2 * ITEM_OPACITY, ir: 0.18, fast: true });
  g.save();
  g.fillStyle = rgba('#f0ebd6', Math.min(1, 0.8 * ITEM_OPACITY));
  for (let i = 0; i < 10; i++) {
    const an = (i / 10) * TAU + r.G() * 0.18;
    const d = R * 0.22;
    g.beginPath(); g.arc(Math.cos(an) * d, Math.sin(an) * d, Math.max(0.85, R * 0.028), 0, TAU); g.fill();
  }
  g.restore();
}

function drawDahliaHead(g, r, R, tint) {
  const pOuter = mix(tint, '#ffffff', 0.22);
  const pInner = mix(tint, '#1d2d34', 0.2);
  const a0 = r.U(0, TAU);
  const nOut = 10;
  for (let i = 0; i < nOut; i++) {
    const an = a0 + (i / nOut) * TAU + r.G() * 0.05;
    wc(g, r, Math.cos(an) * R * 0.56, Math.sin(an) * R * 0.56, R * 0.27, i % 2 ? tint : pOuter, {
      layers: 6, alpha: 0.165 * ITEM_OPACITY, ir: 0.18, sx: 1.85, sy: 0.58, rot: an, fast: true,
    });
  }
  const nIn = 8;
  for (let i = 0; i < nIn; i++) {
    const an = a0 + ((i + 0.5) / nIn) * TAU + r.G() * 0.06;
    wc(g, r, Math.cos(an) * R * 0.31, Math.sin(an) * R * 0.31, R * 0.22, pInner, {
      layers: 5, alpha: 0.145 * ITEM_OPACITY, ir: 0.18, sx: 1.55, sy: 0.68, rot: an, fast: true,
    });
  }
  wc(g, r, 0, 0, R * 0.17, '#e6b83e', { layers: 6, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, fast: true });
  wc(g, r, 0, 0, R * 0.08, '#965624', { layers: 4, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, fast: true });
}

function drawHibiscusHead(g, r, R, tint) {
  const pOuter = mix(tint, '#ffffff', 0.16);
  const pThroat = mix(tint, '#281e30', 0.36);
  const a0 = r.U(0, TAU);
  for (let i = 0; i < 5; i++) {
    const an = a0 + (i / 5) * TAU + r.G() * 0.06;
    wc(g, r, Math.cos(an) * R * 0.48, Math.sin(an) * R * 0.48, R * 0.41, i % 2 ? tint : pOuter, {
      layers: 6, alpha: 0.155 * ITEM_OPACITY, ir: 0.26, sx: 1.24, sy: 0.94, rot: an, fast: true,
    });
    wc(g, r, Math.cos(an) * R * 0.22, Math.sin(an) * R * 0.22, R * 0.18, pThroat, {
      layers: 5, alpha: 0.14 * ITEM_OPACITY, ir: 0.2, sx: 1.18, sy: 0.68, rot: an, fast: true,
    });
  }
}

function drawDaffodilHead(g, r, R, tint) {
  const pOuter = mix(tint, '#ffffff', 0.2);
  const a0 = -Math.PI / 2 + r.G() * 0.14;
  for (let i = 0; i < 6; i++) {
    const an = a0 + (i / 6) * TAU + r.G() * 0.04;
    wc(g, r, Math.cos(an) * R * 0.52, Math.sin(an) * R * 0.52, R * 0.3, i % 2 ? tint : pOuter, {
      layers: 6, alpha: 0.165 * ITEM_OPACITY, ir: 0.18, sx: 1.55, sy: 0.72, rot: an, fast: true,
    });
  }
  wc(g, r, 0, 0, R * 0.3, '#e4ae34', { layers: 7, alpha: 0.2 * ITEM_OPACITY, ir: 0.28, fast: true });
  wc(g, r, 0, 0, R * 0.25, '#c46a24', { layers: 4, alpha: 0.12 * ITEM_OPACITY, ir: 0.34, fast: true });
  wc(g, r, 0, 0, R * 0.17, '#f2cf5c', { layers: 5, alpha: 0.22 * ITEM_OPACITY, ir: 0.2, fast: true });
  wc(g, r, 0, 0, R * 0.08, '#965422', { layers: 4, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, fast: true });
}

function drawClematisHead(g, r, R, tint) {
  const pOuter = mix(tint, '#ffffff', 0.18);
  const pRib = mix(tint, '#1d2d36', 0.22);
  const a0 = r.U(0, TAU);
  for (let i = 0; i < 6; i++) {
    const an = a0 + (i / 6) * TAU + r.G() * 0.05;
    wc(g, r, Math.cos(an) * R * 0.54, Math.sin(an) * R * 0.54, R * 0.3, i % 2 ? tint : pOuter, {
      layers: 6, alpha: 0.17 * ITEM_OPACITY, ir: 0.16, sx: 1.72, sy: 0.7, rot: an, fast: true,
    });
    wc(g, r, Math.cos(an) * R * 0.46, Math.sin(an) * R * 0.46, R * 0.16, pRib, {
      layers: 4, alpha: 0.1 * ITEM_OPACITY, ir: 0.16, sx: 2.1, sy: 0.24, rot: an, fast: true,
    });
  }
  g.save();
  g.strokeStyle = rgba('#7b6c4a', 0.65);
  g.fillStyle = rgba('#f0d066', 0.92);
  g.lineWidth = Math.max(0.8, R * 0.024);
  for (let i = 0; i < 14; i++) {
    const an = (i / 14) * TAU + r.G() * 0.1;
    const len = R * r.U(0.18, 0.26);
    const px = Math.cos(an) * len, py = Math.sin(an) * len;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(px, py); g.stroke();
    g.beginPath(); g.arc(px, py, Math.max(0.9, R * 0.03), 0, TAU); g.fill();
  }
  g.restore();
  wc(g, r, 0, 0, R * 0.1, '#7a8a58', { layers: 5, alpha: 0.26 * ITEM_OPACITY, ir: 0.18, fast: true });
}

function drawOrchidHead(g, r, R, tint) {
  const pLight = mix(tint, '#ffffff', 0.22);
  const pDeep = mix(tint, '#201c34', 0.34);
  for (const [ox, oy, rot, sx, sy] of [
    [0, -R * 0.52, -Math.PI / 2, 1.55, 0.58],
    [-R * 0.42, R * 0.36, Math.PI * 0.72, 1.4, 0.54],
    [R * 0.42, R * 0.36, Math.PI * 0.28, 1.4, 0.54],
  ]) {
    wc(g, r, ox, oy, R * 0.28, pLight, { layers: 6, alpha: 0.16 * ITEM_OPACITY, ir: 0.18, sx, sy, rot, fast: true });
  }
  for (const [ox, oy, rot] of [
    [-R * 0.52, -R * 0.08, -0.22],
    [R * 0.52, -R * 0.08, 0.22],
  ]) {
    wc(g, r, ox, oy, R * 0.36, tint, { layers: 6, alpha: 0.165 * ITEM_OPACITY, ir: 0.22, sx: 1.28, sy: 0.88, rot, fast: true });
  }
  wc(g, r, 0, R * 0.22, R * 0.26, pDeep, { layers: 7, alpha: 0.22 * ITEM_OPACITY, ir: 0.22, sx: 0.92, sy: 1.22, fast: true });
  wc(g, r, 0, R * 0.04, R * 0.13, '#ebb93e', { layers: 5, alpha: 0.26 * ITEM_OPACITY, ir: 0.18, sx: 1.15, sy: 0.75, fast: true });
}

// El orden se guarda en canvas.layout.json (species6:): solo se puede añadir al final.
export const FLOWER_POOL = Object.keys(FLORA_META);

const SPECIES_HEADS = {
  sunburst: [drawSunburstHead, 1.62],
  iris:     [drawIrisHead, 1.48],
  anemone:  [drawAnemoneHead, 1.48],
  dahlia:   [drawDahliaHead, 1.56],
  hibiscus: [drawHibiscusHead, 1.62],
  daffodil: [drawDaffodilHead, 1.54],
  clematis: [drawClematisHead, 1.60],
  orchid:   [drawOrchidHead, 1.52],
};

export function drawSpeciesHead(g, r, u, species, { tint, solid = true }) {
  const [draw, size] = SPECIES_HEADS[species] || [];
  if (draw) draw(g, r, u * size, tint);
  else drawCosmosHead(g, r, u, tint, solid);
}

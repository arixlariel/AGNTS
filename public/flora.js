// Flora del estilo Jardín (acuarela botánica por especie)
import { TAU, rgba, mix, smoothClosedPath, deformClamped } from './math-art.js';

const ITEM_OPACITY = 1.15;
export const fmix = mix;

export function wc(x, r, cx, cy, rad, col, o = {}) {
  const L0 = o.layers || 18;
  const L = o.fast ? Math.max(3, Math.min(L0, 5)) : Math.max(6, Math.min(L0, 9));
  const al0 = o.alpha || 0.05;
  const al = Math.min(0.62, 1 - Math.pow(1 - al0, L0 / L));
  const ir = Math.min(0.44, (o.ir ?? 0.28) * 1.25), sx = o.sx || 1, sy = o.sy || 1, rot = o.rot || 0;
  const ph2 = r.U(0, TAU), ph3 = r.U(0, TAU), n = o.fast ? 8 : 14;
  let base = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const lobe = 1 + Math.sin(a * 2 + ph2) * 0.13 + Math.sin(a * 3 + ph3) * 0.09;
    const rr = rad * lobe * (1 + Math.max(-1.35, Math.min(1.35, r.G())) * 0.17);
    base.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const sub = o.fast ? 1 : 2;
  for (let k = 0; k < sub; k++) base = deformClamped(r, base, ir * 0.58, 1.75);
  x.save(); x.translate(cx, cy); x.rotate(rot); x.scale(sx, sy);
  for (let l = 0; l < L; l++) {
    const p = deformClamped(r, base, ir * 0.85, 1.75);
    x.save(); x.translate(r.G() * rad * 0.032, r.G() * rad * 0.032); x.rotate(r.G() * 0.2);
    smoothClosedPath(x, p);
    x.fillStyle = rgba(col, al);
    x.fill();
    x.restore();
  }
  x.restore();
}

// Flor tipo cosmos/margarita con pétalos translúcidos coloreados por herramienta y centro ocre cálido
export function drawFlowerHead(g, r, u, o = {}) {
  const dry = o.dry || 0, solid = o.solid !== false, R = o.R || u * 1.48, a0 = r.U(0, TAU);
  const baseCol = o.tint || '#2ecfa1';
  const G = (c) => fmix(c, '#a58456', dry * 0.85);

  if (dry > 0.72) {
    // Cabeza seca tipo umbela/tallo ocre como en la izquierda de jardin.png
    wc(g, r, 0, -R * 0.05, R * 0.34, '#9a7d52', { layers: 10, alpha: 0.12 * ITEM_OPACITY, ir: 0.42, sx: 1.15, sy: 0.7 });
    wc(g, r, 0, R * 0.08, R * 0.22, '#7d6139', { layers: 6, alpha: 0.16 * ITEM_OPACITY, ir: 0.36 });
    return;
  }

  const pOuter = G(fmix(baseCol, '#ffffff', 0.14));
  const pMid = G(baseCol);
  const pDark = G(fmix(baseCol, '#262436', 0.18));

  // Corona trasera de 7-8 pétalos bien separados (contorno floral legible)
  const nb = 7 + (r.R() > 0.45 ? 1 : 0);
  for (let i = 0; i < nb; i++) {
    const an = a0 + (i / nb) * TAU + r.G() * 0.16;
    const d = R * 0.54;
    wc(g, r, Math.cos(an) * d, Math.sin(an) * d, R * 0.36, i % 2 ? pMid : pOuter, {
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
    wc(g, r, 0, 0, R * 0.24, G('#e8b83d'), { layers: 8, alpha: 0.16 * ITEM_OPACITY, ir: 0.2 });
    wc(g, r, 0, 0, R * 0.095, G('#985028'), { layers: 5, alpha: 0.25 * ITEM_OPACITY, ir: 0.2 });
  } else {
    wc(g, r, 0, 0, R * 0.2, G('#e2c868'), { layers: 7, alpha: 0.14 * ITEM_OPACITY, ir: 0.22 });
    wc(g, r, 0, 0, R * 0.08, G('#8f6438'), { layers: 4, alpha: 0.18 * ITEM_OPACITY, ir: 0.2 });
  }
}

export function drawBaseLeaf(g, r, u, dry = 0) {
  const c = fmix('#6c926c', '#9d8252', dry * 0.85);
  wc(g, r, u * 0.9, 0, u * 0.36, c, { layers: 10, alpha: 0.11 * ITEM_OPACITY, ir: 0.26, sx: 2.3, sy: 0.44 });
  wc(g, r, u * 0.78, 0, u * 0.24, fmix(c, '#3e5e41', 0.45), { layers: 7, alpha: 0.08 * ITEM_OPACITY, ir: 0.22, sx: 2.2, sy: 0.32 });
}

export function drawStem(g, bx, by, cx, cy, tx, ty, w, dry = 0) {
  const N = 18, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
    pts.push([a * bx + b * cx + c * tx, a * by + b * cy + c * ty]);
  }
  const gr = g.createLinearGradient(bx, by, tx, ty);
  gr.addColorStop(0, fmix('#2e4730', '#694d2c', dry));
  gr.addColorStop(0.5, fmix('#4d6c4d', '#82673d', dry));
  gr.addColorStop(1, fmix('#6f8e6f', '#9a8458', dry));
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

export const FLORA_TYPES = ['cosmos', 'sunburst', 'iris', 'anemone', 'dahlia', 'hibiscus', 'daffodil', 'clematis', 'orchid'];

export const FLORA_META = {
  cosmos:   { name: 'Cosmos (default)', density: 'Media (2–4 tallos)',     thickness: 'Fino',  size: 'Media',       heightMul: 1.0,  widthMul: 1.0,  stemCounts: [4, 3, 2, 2] },
  sunburst: { name: 'Equinácea',        density: 'Media (2–4 tallos)',     thickness: 'Fino',  size: 'Media/alta',  heightMul: 1.08, widthMul: 1.0,  stemCounts: [4, 3, 2, 2] },
  iris:     { name: 'Lirio',            density: 'Baja-media (2–3 tallos)',thickness: 'Medio', size: 'Alta/esbel.', heightMul: 1.16, widthMul: 0.86, stemCounts: [3, 3, 2, 2] },
  anemone:  { name: 'Anémona',          density: 'Media (2–4 tallos)',     thickness: 'Fino',  size: 'Media/lig.',  heightMul: 0.96, widthMul: 0.96, stemCounts: [4, 3, 2, 2] },
  dahlia:   { name: 'Dalia',            density: 'Media (2–4 tallos)',     thickness: 'Fino',  size: 'Media/llena', heightMul: 1.04, widthMul: 1.0,  stemCounts: [4, 3, 2, 2] },
  hibiscus: { name: 'Hibisco',          density: 'Baja-media (2–3 tallos)',thickness: 'Fino',  size: 'Ancha/ab.',   heightMul: 1.02, widthMul: 1.08, stemCounts: [3, 3, 2, 2] },
  daffodil: { name: 'Narciso',          density: 'Media (2–4 tallos)',     thickness: 'Fino',  size: 'Media/alta',  heightMul: 1.08, widthMul: 0.98, stemCounts: [4, 3, 2, 2] },
  clematis: { name: 'Clemátide',        density: 'Media (2–4 tallos)',     thickness: 'Fino',  size: 'Media/ext.',  heightMul: 1.0,  widthMul: 1.04, stemCounts: [4, 3, 2, 2] },
  orchid:   { name: 'Orquídea',         density: 'Baja-media (2–3 tallos)',thickness: 'Fino',  size: 'Alta/alada',  heightMul: 1.12, widthMul: 0.94, stemCounts: [3, 3, 2, 2] },
};

export function drawSunburstHead(g, r, u, o = {}) {
  const dry = o.dry || 0, R = o.R || u * 1.62, baseCol = o.tint || '#eb7462';
  const G = (c) => fmix(c, '#a58456', dry * 0.85);
  if (dry > 0.72) {
    wc(g, r, 0, 0, R * 0.28, '#7a5d38', { layers: 6, alpha: 0.2 * ITEM_OPACITY, ir: 0.24, sx: 1.12, sy: 0.88, fast: true });
    return;
  }
  const pOuter = G(fmix(baseCol, '#ffffff', 0.1));
  const pMid = G(baseCol);
  const rays = 11 + (r.R() > 0.45 ? 2 : 0);
  const a0 = r.U(0, TAU);
  for (let i = 0; i < rays; i++) {
    const an = a0 + (i / rays) * TAU + r.G() * 0.06;
    const d = R * 0.58;
    wc(g, r, Math.cos(an) * d, Math.sin(an) * d * 0.86, R * 0.23, i % 2 ? pMid : pOuter, {
      layers: 5, alpha: 0.18 * ITEM_OPACITY, ir: 0.18, sx: 2.35, sy: 0.34, rot: an, fast: true,
    });
  }
  // Raised domed ochre-terracotta cone center
  wc(g, r, 0, -R * 0.04, R * 0.29, G('#c76e2c'), { layers: 6, alpha: 0.2 * ITEM_OPACITY, ir: 0.22, sx: 1.05, sy: 0.88, fast: true });
  wc(g, r, 0, -R * 0.08, R * 0.19, G('#e8b43c'), { layers: 5, alpha: 0.18 * ITEM_OPACITY, ir: 0.2, sx: 1.0, sy: 0.8, fast: true });
  g.save();
  g.fillStyle = rgba(G('#5d321c'), Math.min(1, 0.72 * ITEM_OPACITY));
  for (let i = 0; i < 9; i++) {
    const an = r.U(0, TAU), dd = R * r.U(0.04, 0.18);
    g.beginPath(); g.arc(Math.cos(an) * dd, Math.sin(an) * dd * 0.8 - R * 0.04, Math.max(0.8, R * 0.025), 0, TAU); g.fill();
  }
  g.restore();
}

export function drawIrisHead(g, r, u, o = {}) {
  const dry = o.dry || 0, R = o.R || u * 1.48, baseCol = o.tint || '#8b6cf2';
  const G = (c) => fmix(c, '#a08256', dry * 0.85);
  if (dry > 0.72) {
    wc(g, r, 0, -R * 0.1, R * 0.24, '#8c6f46', { layers: 5, alpha: 0.2 * ITEM_OPACITY, ir: 0.24, sx: 0.7, sy: 1.4, fast: true });
    return;
  }
  const pLight = G(fmix(baseCol, '#ffffff', 0.22));
  const pMid = G(baseCol);
  const pDeep = G(fmix(baseCol, '#20183a', 0.28));
  // 3 graceful drooping falls (lower wings) with negative space between them
  for (const [ox, oy, rot, col] of [
    [-R * 0.56, R * 0.18, 0.72, pDeep],
    [R * 0.56, R * 0.18, -0.72, pDeep],
    [0, R * 0.34, 0, pMid],
  ]) {
    wc(g, r, ox, oy, R * 0.32, col, { layers: 6, alpha: 0.16 * ITEM_OPACITY, ir: 0.22, sx: 0.68, sy: 1.65, rot, fast: true });
  }
  // 3 arched upright standards (upper crown petals)
  for (const [ox, oy, rot, col] of [
    [-R * 0.28, -R * 0.42, -0.34, pLight],
    [R * 0.28, -R * 0.42, 0.34, pLight],
    [0, -R * 0.52, 0, pMid],
  ]) {
    wc(g, r, ox, oy, R * 0.3, col, { layers: 6, alpha: 0.16 * ITEM_OPACITY, ir: 0.22, sx: 0.64, sy: 1.52, rot, fast: true });
  }
  // Crisp pale gold throat crest
  wc(g, r, 0, R * 0.04, R * 0.15, G('#ecc046'), { layers: 5, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, sx: 1.25, sy: 0.6, fast: true });
}

export function drawAnemoneHead(g, r, u, o = {}) {
  const dry = o.dry || 0, R = o.R || u * 1.48, baseCol = o.tint || '#eb7462';
  const G = (c) => fmix(c, '#a58456', dry * 0.85);
  if (dry > 0.72) {
    wc(g, r, 0, -R * 0.04, R * 0.2, '#7d623b', { layers: 5, alpha: 0.2 * ITEM_OPACITY, ir: 0.24, fast: true });
    return;
  }
  const pOuter = G(fmix(baseCol, '#ffffff', 0.16));
  const pMid = G(baseCol);
  const pBase = G(fmix(baseCol, '#262030', 0.22));
  const a0 = r.U(0, TAU);
  // Crisp 5-petal star cup with clear notches
  for (let i = 0; i < 5; i++) {
    const an = a0 + (i / 5) * TAU + r.G() * 0.08;
    const d = R * 0.48;
    wc(g, r, Math.cos(an) * d, Math.sin(an) * d, R * 0.36, i % 2 ? pMid : pOuter, {
      layers: 6, alpha: 0.165 * ITEM_OPACITY, ir: 0.2, sx: 1.38, sy: 0.84, rot: an, fast: true,
    });
    wc(g, r, Math.cos(an) * d * 0.52, Math.sin(an) * d * 0.52, R * 0.16, pBase, {
      layers: 4, alpha: 0.11 * ITEM_OPACITY, ir: 0.2, sx: 1.1, sy: 0.8, rot: an, fast: true,
    });
  }
  // Signature crisp dark charcoal center ring with tiny cream stamens
  wc(g, r, 0, 0, R * 0.22, G('#2e2a34'), { layers: 6, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, fast: true });
  wc(g, r, 0, 0, R * 0.11, G('#6d7c5c'), { layers: 4, alpha: 0.2 * ITEM_OPACITY, ir: 0.18, fast: true });
  g.save();
  g.fillStyle = rgba(G('#f0ebd6'), Math.min(1, 0.8 * ITEM_OPACITY));
  for (let i = 0; i < 10; i++) {
    const an = (i / 10) * TAU + r.G() * 0.18;
    const d = R * 0.22;
    g.beginPath(); g.arc(Math.cos(an) * d, Math.sin(an) * d, Math.max(0.85, R * 0.028), 0, TAU); g.fill();
  }
  g.restore();
}

export function drawDahliaHead(g, r, u, o = {}) {
  const dry = o.dry || 0, R = o.R || u * 1.56, baseCol = o.tint || '#2ecfa1';
  const G = (c) => fmix(c, '#a58456', dry * 0.85);
  if (dry > 0.72) {
    wc(g, r, 0, 0, R * 0.24, '#7d6139', { layers: 6, alpha: 0.22 * ITEM_OPACITY, ir: 0.24, fast: true });
    return;
  }
  const pOuter = G(fmix(baseCol, '#ffffff', 0.22));
  const pMid = G(baseCol);
  const pInner = G(fmix(baseCol, '#1d2d34', 0.2));
  const a0 = r.U(0, TAU);
  const nOut = 10;
  for (let i = 0; i < nOut; i++) {
    const an = a0 + (i / nOut) * TAU + r.G() * 0.05;
    wc(g, r, Math.cos(an) * R * 0.56, Math.sin(an) * R * 0.56, R * 0.27, i % 2 ? pMid : pOuter, {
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
  wc(g, r, 0, 0, R * 0.17, G('#e6b83e'), { layers: 6, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, fast: true });
  wc(g, r, 0, 0, R * 0.08, G('#965624'), { layers: 4, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, fast: true });
}

export function drawHibiscusHead(g, r, u, o = {}) {
  const dry = o.dry || 0, R = o.R || u * 1.62, baseCol = o.tint || '#2ecfa1';
  const G = (c) => fmix(c, '#a58456', dry * 0.85);
  if (dry > 0.72) {
    wc(g, r, 0, 0, R * 0.22, '#7d6139', { layers: 5, alpha: 0.2 * ITEM_OPACITY, ir: 0.24, fast: true });
    return;
  }
  const pOuter = G(fmix(baseCol, '#ffffff', 0.16));
  const pMid = G(baseCol);
  const pThroat = G(fmix(baseCol, '#281e30', 0.36));
  const a0 = r.U(0, TAU);
  for (let i = 0; i < 5; i++) {
    const an = a0 + (i / 5) * TAU + r.G() * 0.06;
    wc(g, r, Math.cos(an) * R * 0.48, Math.sin(an) * R * 0.48, R * 0.41, i % 2 ? pMid : pOuter, {
      layers: 6, alpha: 0.155 * ITEM_OPACITY, ir: 0.26, sx: 1.24, sy: 0.94, rot: an, fast: true,
    });
    wc(g, r, Math.cos(an) * R * 0.22, Math.sin(an) * R * 0.22, R * 0.18, pThroat, {
      layers: 5, alpha: 0.14 * ITEM_OPACITY, ir: 0.2, sx: 1.18, sy: 0.68, rot: an, fast: true,
    });
  }
}

export function drawDaffodilHead(g, r, u, o = {}) {
  const dry = o.dry || 0, R = o.R || u * 1.54, baseCol = o.tint || '#2ecfa1';
  const G = (c) => fmix(c, '#a58456', dry * 0.85);
  if (dry > 0.72) {
    wc(g, r, 0, 0, R * 0.2, '#7d623b', { layers: 5, alpha: 0.2 * ITEM_OPACITY, ir: 0.24, fast: true });
    return;
  }
  const pOuter = G(fmix(baseCol, '#ffffff', 0.2));
  const pMid = G(baseCol);
  const a0 = -Math.PI / 2 + r.G() * 0.14;
  for (let i = 0; i < 6; i++) {
    const an = a0 + (i / 6) * TAU + r.G() * 0.04;
    wc(g, r, Math.cos(an) * R * 0.52, Math.sin(an) * R * 0.52, R * 0.3, i % 2 ? pMid : pOuter, {
      layers: 6, alpha: 0.165 * ITEM_OPACITY, ir: 0.18, sx: 1.55, sy: 0.72, rot: an, fast: true,
    });
  }
  wc(g, r, 0, 0, R * 0.3, G('#e4ae34'), { layers: 7, alpha: 0.2 * ITEM_OPACITY, ir: 0.28, fast: true });
  wc(g, r, 0, 0, R * 0.25, G('#c46a24'), { layers: 4, alpha: 0.12 * ITEM_OPACITY, ir: 0.34, fast: true });
  wc(g, r, 0, 0, R * 0.17, G('#f2cf5c'), { layers: 5, alpha: 0.22 * ITEM_OPACITY, ir: 0.2, fast: true });
  wc(g, r, 0, 0, R * 0.08, G('#965422'), { layers: 4, alpha: 0.24 * ITEM_OPACITY, ir: 0.18, fast: true });
}

export function drawClematisHead(g, r, u, o = {}) {
  const dry = o.dry || 0, R = o.R || u * 1.6, baseCol = o.tint || '#2ecfa1';
  const G = (c) => fmix(c, '#a58456', dry * 0.85);
  if (dry > 0.72) {
    wc(g, r, 0, 0, R * 0.22, '#8b7350', { layers: 5, alpha: 0.2 * ITEM_OPACITY, ir: 0.32, fast: true });
    return;
  }
  const pOuter = G(fmix(baseCol, '#ffffff', 0.18));
  const pMid = G(baseCol);
  const pRib = G(fmix(baseCol, '#1d2d36', 0.22));
  const a0 = r.U(0, TAU);
  for (let i = 0; i < 6; i++) {
    const an = a0 + (i / 6) * TAU + r.G() * 0.05;
    wc(g, r, Math.cos(an) * R * 0.54, Math.sin(an) * R * 0.54, R * 0.3, i % 2 ? pMid : pOuter, {
      layers: 6, alpha: 0.17 * ITEM_OPACITY, ir: 0.16, sx: 1.72, sy: 0.7, rot: an, fast: true,
    });
    wc(g, r, Math.cos(an) * R * 0.46, Math.sin(an) * R * 0.46, R * 0.16, pRib, {
      layers: 4, alpha: 0.1 * ITEM_OPACITY, ir: 0.16, sx: 2.1, sy: 0.24, rot: an, fast: true,
    });
  }
  g.save();
  g.strokeStyle = rgba(G('#7b6c4a'), 0.65);
  g.fillStyle = rgba(G('#f0d066'), 0.92);
  g.lineWidth = Math.max(0.8, R * 0.024);
  for (let i = 0; i < 14; i++) {
    const an = (i / 14) * TAU + r.G() * 0.1;
    const len = R * r.U(0.18, 0.26);
    const px = Math.cos(an) * len, py = Math.sin(an) * len;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(px, py); g.stroke();
    g.beginPath(); g.arc(px, py, Math.max(0.9, R * 0.03), 0, TAU); g.fill();
  }
  g.restore();
  wc(g, r, 0, 0, R * 0.1, G('#7a8a58'), { layers: 5, alpha: 0.26 * ITEM_OPACITY, ir: 0.18, fast: true });
}

export function drawOrchidHead(g, r, u, o = {}) {
  const dry = o.dry || 0, R = o.R || u * 1.52, baseCol = o.tint || '#2ecfa1';
  const G = (c) => fmix(c, '#a08256', dry * 0.85);
  if (dry > 0.72) {
    wc(g, r, 0, -R * 0.06, R * 0.2, '#8c6f46', { layers: 5, alpha: 0.2 * ITEM_OPACITY, ir: 0.24, sx: 0.8, sy: 1.3, fast: true });
    return;
  }
  const pLight = G(fmix(baseCol, '#ffffff', 0.22));
  const pMid = G(baseCol);
  const pDeep = G(fmix(baseCol, '#201c34', 0.34));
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
    wc(g, r, ox, oy, R * 0.36, pMid, { layers: 6, alpha: 0.165 * ITEM_OPACITY, ir: 0.22, sx: 1.28, sy: 0.88, rot, fast: true });
  }
  wc(g, r, 0, R * 0.22, R * 0.26, pDeep, { layers: 7, alpha: 0.22 * ITEM_OPACITY, ir: 0.22, sx: 0.92, sy: 1.22, fast: true });
  wc(g, r, 0, R * 0.04, R * 0.13, G('#ebb93e'), { layers: 5, alpha: 0.26 * ITEM_OPACITY, ir: 0.18, sx: 1.15, sy: 0.75, fast: true });
}

export const FLOWER_POOL = ['cosmos', 'sunburst', 'iris', 'anemone', 'dahlia', 'hibiscus', 'daffodil', 'clematis', 'orchid'];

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

export function drawSpeciesHead(g, r, u, species, { dry = 0, tint = '#00b8ff', solid = true } = {}) {
  const entry = SPECIES_HEADS[species];
  if (entry) entry[0](g, r, u, { dry, tint, R: u * entry[1] });
  else drawFlowerHead(g, r, u, { dry, tint, solid });
}

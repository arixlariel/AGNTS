// Solar: cielo diurno de acuarela y tinta, sol con ensō, órbitas a plumilla y cometa. Cada agente es un planeta.
import { TAU, clamp, lerp, frac, hexLum, rgba, mix, hashStr, rngf, smoothClosedPath, BRUSH, wc as wash, stamp, filmGrain, basinMetrics, clusterVariation } from './math-art.js';
import { solarOrbitPoint, solveSolarOrbits } from './item-layout.js';
import { SOLAR_COLOR } from '../../shared/palette.js';

const PIGMENT = { ...BRUSH, layers: 16, min: 4, maxAlpha: 0.65, ir: 0.28, irMul: 1.22, irMax: 0.46, lobe: 0.14, jitter: 0.16, rough: 0.56, fringe: 0.78, spin: 0.16 };
const wc = (x, r, cx, cy, rad, col, o) => wash(x, r, cx, cy, rad, col, o, PIGMENT);

function pigmentGranulation(x, r, cx, cy, rx, ry, col, count, minA = 0.08, maxA = 0.28, minS = 0.5, maxS = 1.6) {
  x.save();
  for (let i = 0; i < count; i++) {
    const a = r.U(0, TAU);
    const u = Math.pow(r.R(), 0.62);
    const px = cx + Math.cos(a) * rx * u + r.G() * rx * 0.05;
    const py = cy + Math.sin(a) * ry * u + r.G() * ry * 0.05;
    const s = r.U(minS, maxS);
    x.fillStyle = rgba(col, r.U(minA, maxA));
    x.beginPath();
    x.ellipse(px, py, s, s * r.U(0.55, 1.15), r.U(0, TAU), 0, TAU);
    x.fill();
  }
  x.restore();
}

function brushSplatter(x, r, cx, cy, rx, ry, col, count, minS = 0.55, maxS = 2.1, minA = 0.14, maxA = 0.52) {
  x.save();
  for (let i = 0; i < count; i++) {
    const a = r.U(0, TAU);
    const u = Math.pow(r.R(), 0.72);
    const px = cx + Math.cos(a) * rx * u;
    const py = cy + Math.sin(a) * ry * u;
    const s = Math.pow(r.R(), 2.1) * (maxS - minS) + minS;
    x.fillStyle = rgba(col, r.U(minA, maxA));
    x.beginPath();
    x.ellipse(px, py, s, s * r.U(0.65, 1.25), r.U(0, TAU), 0, TAU);
    x.fill();
  }
  x.restore();
}

function dryEnso(x, r, cx, cy, rad, col, opts = {}) {
  const a0 = opts.a0 ?? -Math.PI * 0.44;
  const span = opts.span ?? (TAU - 0.58);
  const maxW = opts.width ?? rad * 0.11;
  const bristles = opts.bristles ?? 7;
  const alpha = opts.alpha ?? 0.86;
  const ph1 = r.U(0, TAU), ph2 = r.U(0, TAU);
  const steps = opts.steps ?? 96;

  x.save();
  x.lineCap = 'round';
  x.lineJoin = 'round';

  const Lo = [], Li = [];
  for (let j = 0; j <= steps; j++) {
    const f = j / steps;
    const an = a0 + f * span;
    const wobble = 1 + 0.024 * Math.sin(an * 3 + ph1) + 0.012 * Math.sin(an * 5 + ph2);
    const rr = rad * wobble;
    const pressure = Math.pow(Math.sin(Math.PI * Math.pow(f, 0.86)), 0.72);
    const wd = maxW * (0.14 + 0.88 * pressure) * (1 + r.G() * 0.07);
    Lo.push([cx + Math.cos(an) * (rr + wd * 0.54), cy + Math.sin(an) * (rr + wd * 0.54)]);
    Li.push([cx + Math.cos(an) * (rr - wd * 0.46), cy + Math.sin(an) * (rr - wd * 0.46)]);
  }
  x.fillStyle = rgba(col, alpha * 0.72);
  x.beginPath();
  Lo.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
  for (let j = steps; j >= 0; j--) x.lineTo(Li[j][0], Li[j][1]);
  x.closePath();
  x.fill();

  for (let b = 0; b < bristles; b++) {
    const bf = bristles > 1 ? b / (bristles - 1) - 0.5 : 0;
    const gapPhase = r.U(0, TAU);
    const startF = Math.abs(bf) > 0.25 ? r.U(0.02, 0.14) : 0;
    const endF = Math.abs(bf) > 0.25 ? r.U(0.84, 1.0) : 1.0;
    x.strokeStyle = rgba(col, alpha * r.U(0.28, 0.62));
    x.lineWidth = Math.max(0.55, maxW * r.U(0.09, 0.22));
    let drawing = false;
    x.beginPath();
    for (let j = 0; j <= steps; j++) {
      const f = j / steps;
      if (f < startF || f > endF) { drawing = false; continue; }
      const dryEdge = f < 0.12 || f > 0.78;
      const skip = dryEdge && Math.sin(f * 68 + gapPhase) > (f > 0.86 ? 0.1 : 0.48);
      if (skip) { drawing = false; continue; }
      const an = a0 + f * span;
      const wobble = 1 + 0.024 * Math.sin(an * 3 + ph1) + 0.012 * Math.sin(an * 5 + ph2);
      const pressure = Math.pow(Math.sin(Math.PI * Math.pow(f, 0.86)), 0.72);
      const off = bf * maxW * (0.28 + 0.85 * pressure + (f > 0.82 ? (f - 0.82) * 1.4 : 0));
      const rr = rad * wobble + off + r.G() * maxW * 0.04;
      const px = cx + Math.cos(an) * rr;
      const py = cy + Math.sin(an) * rr;
      if (!drawing) { x.moveTo(px, py); drawing = true; } else x.lineTo(px, py);
    }
    x.stroke();
  }
  x.restore();
}

function nibEllipseArc(x, cx, cy, rx, ry, tilt, aStart, aEnd, col, opts = {}) {
  const steps = opts.steps ?? 52;
  const lw = opts.lw ?? 1.0;
  const alpha = opts.alpha ?? 0.5;
  const wob = opts.wobble ?? 0.018;
  const breakChance = opts.breakChance ?? 0.08;
  const ph1 = opts.ph1 ?? 0.7;
  const ph2 = opts.ph2 ?? 2.3;
  const gapPh = opts.gapPh ?? 1.1;
  const ct = Math.cos(tilt), st = Math.sin(tilt);

  x.save();
  x.lineCap = 'round';
  x.lineJoin = 'round';
  let pxPrev = null, pyPrev = null;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const a = lerp(aStart, aEnd, f);
    const wave = 1 + Math.sin(a * 2 + ph1) * wob + Math.sin(a * 5 + ph2) * (wob * 0.45);
    const lx = Math.cos(a) * rx * wave;
    const ly = Math.sin(a) * ry * wave;
    const px = cx + lx * ct - ly * st;
    const py = cy + lx * st + ly * ct;
    const skip = Math.sin(f * 29 + gapPh) > (1 - breakChance * 1.8) && (i > 3 && i < steps - 3);
    if (pxPrev !== null && !skip) {
      const pressure = 0.62 + 0.42 * Math.sin(a * 1.5 + ph1);
      x.strokeStyle = rgba(col, alpha * clamp(0.62 + 0.38 * pressure, 0.28, 1));
      x.lineWidth = Math.max(0.45, lw * clamp(pressure, 0.5, 1.32));
      x.beginPath();
      x.moveTo(pxPrev, pyPrev);
      x.lineTo(px, py);
      x.stroke();
    }
    pxPrev = skip ? null : px;
    pyPrev = skip ? null : py;
  }
  x.restore();
}

function drawGouacheStar(x, cx, cy, rad, col, alpha, rot = 0, pts = 4, innerRatio = 0.22, halo = true) {
  x.save();
  x.translate(cx, cy);
  if (halo) {
    const g = x.createRadialGradient(0, 0, 0, 0, 0, rad * 2.1);
    g.addColorStop(0, rgba(col, alpha * 0.44));
    g.addColorStop(0.45, rgba(col, alpha * 0.14));
    g.addColorStop(1, rgba(col, 0));
    x.fillStyle = g;
    x.beginPath();
    x.arc(0, 0, rad * 2.1, 0, TAU);
    x.fill();
  }
  x.rotate(rot);
  x.fillStyle = rgba(col, alpha);
  x.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const a = (i / (pts * 2)) * TAU;
    const isOuter = i % 2 === 0;
    const rr = isOuter ? rad * (i % 4 === 0 ? 1.0 : 0.72) : rad * innerRatio;
    const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
    if (i === 0) x.moveTo(px, py);
    else {
      const prevA = ((i - 1) / (pts * 2)) * TAU;
      const midA = (prevA + a) * 0.5;
      const cr = rad * innerRatio * 0.65;
      x.quadraticCurveTo(Math.cos(midA) * cr, Math.sin(midA) * cr, px, py);
    }
  }
  x.closePath();
  x.fill();
  x.fillStyle = rgba('#ffffff', Math.min(1, alpha * 1.15));
  x.beginPath();
  x.arc(0, 0, Math.max(rad * 0.19, 0.8), 0, TAU);
  x.fill();
  x.restore();
}

function drawSixPointStar(x, cx, cy, rad, col, alpha, rot = 0) {
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, rad * 2.0);
  g.addColorStop(0, rgba(col, alpha * 0.36));
  g.addColorStop(1, rgba(col, 0));
  x.fillStyle = g;
  x.beginPath(); x.arc(0, 0, rad * 2.0, 0, TAU); x.fill();

  x.strokeStyle = rgba(col, alpha * 0.92);
  x.lineWidth = Math.max(0.9, rad * 0.16);
  x.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    const len = i === 0 ? rad : rad * 0.86;
    x.beginPath();
    x.moveTo(-Math.cos(a) * len, -Math.sin(a) * len);
    x.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    x.stroke();
  }
  x.fillStyle = rgba('#ffffff', alpha);
  x.beginPath(); x.arc(0, 0, Math.max(0.85, rad * 0.21), 0, TAU); x.fill();
  x.restore();
}

function drawStarDust(x, r, bx, by, rx, ry, col, count, minS, maxS, minA, maxA, avoidR = 0, avoidX = bx, avoidY = by) {
  x.save();
  for (let i = 0; i < count; i++) {
    const a = r.U(0, TAU);
    const u = Math.sqrt(r.R());
    const px = bx + Math.cos(a) * rx * u;
    const py = by + Math.sin(a) * ry * u;
    if (avoidR > 0 && Math.hypot(px - avoidX, py - avoidY) < avoidR && r.R() < 0.65) continue;
    const s = Math.pow(r.R(), 2.15) * (maxS - minS) + minS;
    x.fillStyle = rgba(col, r.U(minA, maxA));
    x.beginPath();
    x.arc(px, py, s, 0, TAU);
    x.fill();
  }
  x.restore();
}

function drawArcWithTicks(x, cx, cy, rx, ry, tilt, a0, a1, col, lw, alpha, tickEvery = 0.24, tickLen = 6) {
  x.save();
  x.translate(cx, cy);
  x.rotate(tilt);
  x.strokeStyle = rgba(col, alpha);
  x.lineWidth = lw;
  x.lineCap = 'round';
  x.beginPath();
  x.ellipse(0, 0, rx, ry, 0, a0, a1);
  x.stroke();
  if (tickEvery > 0) {
    let idx = 0;
    for (let a = a0; a <= a1 + 0.001; a += tickEvery) {
      const len = idx % 3 === 0 ? tickLen * 1.45 : tickLen * 0.72;
      const ca = Math.cos(a), sa = Math.sin(a);
      x.strokeStyle = rgba(col, alpha * (idx % 3 === 0 ? 1.05 : 0.62));
      x.lineWidth = lw * (idx % 3 === 0 ? 1.15 : 0.8);
      x.beginPath();
      x.moveTo(ca * (rx - len * 0.5), sa * (ry - len * 0.5));
      x.lineTo(ca * (rx + len * 0.5), sa * (ry + len * 0.5));
      x.stroke();
      idx++;
    }
  }
  x.restore();
}

function drawConstellation(x, pts, col, alpha, lw, dotted = true) {
  x.save();
  x.strokeStyle = rgba(col, alpha * 0.72);
  x.lineWidth = lw;
  x.lineCap = 'round';
  if (dotted) x.setLineDash([lw * 3.0, lw * 4.2]);
  x.beginPath();
  pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
  x.stroke();
  x.setLineDash([]);
  pts.forEach((p, i) => {
    const rad = p[2];
    if (p[3]) {
      x.strokeStyle = rgba(col, alpha * 0.64);
      x.lineWidth = lw * 0.85;
      x.beginPath();
      x.arc(p[0], p[1], rad * 1.44, 0, TAU);
      x.stroke();
    }
    drawGouacheStar(x, p[0], p[1], rad, col, clamp(alpha * 1.18, 0, 1), i * 0.35, 4, 0.24, true);
  });
  x.restore();
}

function drawCrescent(x, cx, cy, rad, rot, col, alpha) {
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.fillStyle = rgba(col, alpha);
  x.beginPath();
  x.arc(0, 0, rad, -Math.PI * 0.62, Math.PI * 0.62, false);
  x.quadraticCurveTo(rad * 0.28, 0, Math.cos(-Math.PI * 0.62) * rad, Math.sin(-Math.PI * 0.62) * rad);
  x.closePath();
  x.fill();
  const g = x.createRadialGradient(-rad * 0.1, 0, 0, 0, 0, rad * 1.85);
  g.addColorStop(0, rgba(col, alpha * 0.24));
  g.addColorStop(1, rgba(col, 0));
  x.fillStyle = g;
  x.beginPath(); x.arc(0, 0, rad * 1.85, 0, TAU); x.fill();
  x.restore();
}

function drawShootingStar(x, x0, y0, x1, y1, headR, col, alpha) {
  x.save();
  const g = x.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, rgba(col, 0));
  g.addColorStop(0.55, rgba(col, alpha * 0.38));
  g.addColorStop(1, rgba(col, alpha * 0.92));
  x.strokeStyle = g;
  x.lineWidth = Math.max(1.0, headR * 0.34);
  x.lineCap = 'round';
  x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
  drawGouacheStar(x, x1, y1, headR, col, alpha, 0.2, 4, 0.22, true);
  x.restore();
}

function drawCloudScroll(x, r, cx, cy, w, h, col, alpha) {
  wc(x, r, cx, cy, w * 0.34, col, { layers: 7, alpha: alpha * 0.22, ir: 0.42, sx: 1.55, sy: 0.56, jitter: 0.28 });
  wc(x, r, cx - w * 0.28, cy + h * 0.14, w * 0.24, col, { layers: 6, alpha: alpha * 0.18, ir: 0.44, sx: 1.35, sy: 0.52, jitter: 0.26 });
  wc(x, r, cx + w * 0.26, cy + h * 0.10, w * 0.26, col, { layers: 6, alpha: alpha * 0.18, ir: 0.44, sx: 1.40, sy: 0.50, jitter: 0.24 });
}

function drawAlchemyGlyph(x, cx, cy, rad, kind, col, alpha, lw) {
  x.save();
  x.translate(cx, cy);
  x.strokeStyle = rgba(col, alpha);
  x.fillStyle = rgba(col, alpha);
  x.lineWidth = lw;
  x.lineCap = 'round';
  if (kind === 'sun') {
    x.beginPath(); x.arc(0, 0, rad * 0.65, 0, TAU); x.stroke();
    x.beginPath(); x.arc(0, 0, rad * 0.16, 0, TAU); x.fill();
  } else if (kind === 'diamond') {
    x.beginPath();
    x.moveTo(0, -rad); x.lineTo(rad * 0.68, 0); x.lineTo(0, rad); x.lineTo(-rad * 0.68, 0);
    x.closePath(); x.stroke();
    x.beginPath(); x.arc(0, 0, rad * 0.16, 0, TAU); x.fill();
  } else {
    x.beginPath();
    x.moveTo(-rad, 0); x.lineTo(rad, 0);
    x.moveTo(0, -rad); x.lineTo(0, rad);
    x.stroke();
    x.beginPath(); x.arc(0, 0, rad * 0.36, 0, TAU); x.stroke();
  }
  x.restore();
}

function drawSunRays(x, r, cx, cy, rayR, col, alpha, rayCount = 18) {
  x.save();
  for (let i = 0; i < rayCount; i++) {
    const a = (i / rayCount) * TAU + r.U(-0.04, 0.04);
    const len = rayR * r.U(0.78, 1.44);
    const spread = r.U(0.025, 0.058);
    const g = x.createLinearGradient(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    g.addColorStop(0, rgba(col, 0));
    g.addColorStop(0.18, rgba(col, alpha * r.U(0.55, 1.05)));
    g.addColorStop(0.68, rgba(col, alpha * 0.38));
    g.addColorStop(1, rgba(col, 0));
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(cx + Math.cos(a - spread * 0.4) * rayR * 0.14, cy + Math.sin(a - spread * 0.4) * rayR * 0.14);
    x.lineTo(cx + Math.cos(a - spread) * len, cy + Math.sin(a - spread) * len);
    x.lineTo(cx + Math.cos(a + spread) * len, cy + Math.sin(a + spread) * len);
    x.lineTo(cx + Math.cos(a + spread * 0.4) * rayR * 0.14, cy + Math.sin(a + spread * 0.4) * rayR * 0.14);
    x.closePath();
    x.fill();
  }
  x.restore();
}

function* paintStain(x, r, R, size, op, q, { seed, profile, edt }) {
  const { bx, by, rx, ry } = basinMetrics(R, profile, 0.96);
  const v = clusterVariation(seed);
  const gOp = op * v.glowScale;
  const refR = (rx + ry) * 0.5;
  const sx = clamp(edt.pole[0] * R, bx - rx * 0.35, bx + rx * 0.35);
  const sy = clamp(edt.pole[1] * R, by - ry * 0.35, by + ry * 0.35);
  const lw = Math.max(0.85, refR * 0.0029);

  // Daytime mineral celadon-turquoise sky warming into honey-apricot dawn (cohesive per-cluster shift).
  const gradTilt = v.gradTilt * rx;
  const skyGrad = x.createLinearGradient(bx - gradTilt, by - ry * r.U(1.06, 1.24), bx + gradTilt, by + ry * r.U(1.04, 1.20));
  skyGrad.addColorStop(0, rgba('#468a96', Math.min(1, 0.96 * op)));
  skyGrad.addColorStop(v.stopMidA, rgba('#6ca9ab', Math.min(1, 0.96 * op)));
  skyGrad.addColorStop(v.stopMidB, rgba('#a6c7b8', Math.min(1, 0.96 * op)));
  skyGrad.addColorStop(1, rgba('#e6c89a', Math.min(1, 0.96 * op)));
  x.fillStyle = skyGrad;
  x.fillRect(-size / 2, -size / 2, size, size);

  yield;
  // Organic watercolor sky washes + luminous apricot-ivory aura behind the sun.
  wc(x, r, bx - rx * r.U(0.32, 0.58), by - ry * r.U(0.28, 0.52), refR * r.U(0.74, 0.96), '#3d7f8d', { layers: 10, alpha: 0.066 * op, ir: 0.44, jitter: 0.24 });
  wc(x, r, bx + rx * r.U(0.32, 0.60), by - ry * r.U(0.22, 0.48), refR * r.U(0.70, 0.92), '#589b9f', { layers: 9, alpha: 0.060 * op, ir: 0.44, jitter: 0.22 });
  wc(x, r, bx - rx * r.U(0.10, 0.36), by + ry * r.U(0.26, 0.48), refR * r.U(0.68, 0.88), '#e2bd8c', { layers: 9, alpha: 0.064 * op, ir: 0.42, jitter: 0.22 });
  wc(x, r, bx + rx * r.U(0.20, 0.48), by + ry * r.U(0.26, 0.46), refR * r.U(0.64, 0.86), '#dfbe92', { layers: 8, alpha: 0.060 * op, ir: 0.44 });
  wc(x, r, sx, sy, refR * r.U(0.56, 0.74), '#f4e4c4', { layers: 9, alpha: r.U(0.062, 0.092) * gOp, ir: 0.36 });

  drawSunRays(x, r, sx, sy, refR * r.U(0.92, 1.12), '#fffaf0', r.U(0.15, 0.25) * gOp, v.scaleCount(18, 12, 24));

  yield;
  // Airy white daytime cloud-scrolls flanking the lower horizon (varied count & placement).
  const cloudCount = v.scaleCount(3, 2, 4);
  for (let i = 0; i < cloudCount; i++) {
    const side = i % 2 === 0 ? -v.lightSide : v.lightSide;
    const cxOff = side * rx * r.U(0.36, 0.76);
    const cyOff = ry * r.U(0.34, 0.56);
    drawCloudScroll(x, r, bx + cxOff, by + cyOff, rx * r.U(0.52, 0.82), ry * r.U(0.14, 0.24), '#fdfaf0', r.U(0.38, 0.58) * op);
  }

  yield;
  // Subtle white astrolabe arc with ticks + dashed ecliptic wave.
  drawArcWithTicks(
    x,
    sx,
    sy,
    rx * r.U(0.84, 0.98),
    ry * r.U(0.52, 0.64),
    r.U(-0.30, -0.12),
    0,
    TAU,
    '#fffdf4',
    lw,
    r.U(0.26, 0.42) * gOp,
    r.U(0.20, 0.34),
    refR * r.U(0.014, 0.021)
  );
  x.save();
  x.strokeStyle = rgba('#fff9e8', r.U(0.28, 0.44) * gOp);
  x.lineWidth = lw * r.U(0.82, 1.08);
  x.setLineDash([lw * r.U(3.2, 5.4), lw * r.U(4.8, 7.6)]);
  const wavePh = v.phase + r.U(-0.5, 0.5);
  const waveAmp = ry * r.U(0.14, 0.26);
  const waveY = by - ry * r.U(0.12, 0.32);
  x.beginPath();
  for (let i = 0; i <= 48; i++) {
    const f = i / 48;
    const px = lerp(bx - rx * 1.04, bx + rx * 1.04, f);
    const py = waveY + Math.sin(f * TAU + wavePh) * waveAmp;
    if (i === 0) x.moveTo(px, py); else x.lineTo(px, py);
  }
  x.stroke();
  x.setLineDash([]);
  x.restore();

  yield;
  // Shooting stars (variable count & positions) + crescent moon (cohesive light side) + alchemy glyphs.
  const shootCount = v.scaleCount(2, 1, 3);
  for (let i = 0; i < shootCount; i++) {
    const side = i % 2 === 0 ? -v.lightSide : v.lightSide;
    const sx0 = bx + side * rx * r.U(0.38, 0.88);
    const sy0 = by - ry * r.U(0.36, 0.72);
    const dx = -side * rx * r.U(0.26, 0.44);
    const dy = ry * r.U(0.10, 0.22);
    drawShootingStar(x, sx0, sy0, sx0 + dx, sy0 + dy, refR * r.U(0.020, 0.034), '#fffef7', r.U(0.68, 0.94) * gOp);
  }
  drawCrescent(
    x,
    bx + v.lightSide * rx * r.U(0.56, 0.82),
    by - ry * r.U(0.08, 0.42),
    refR * r.U(0.042, 0.064),
    r.U(-0.52, 0.52),
    '#fffdf5',
    r.U(0.76, 0.94) * gOp
  );
  const glyphKinds = ['sun', 'compass', 'diamond'];
  const glyphCount = v.scaleCount(3, 2, 4);
  for (let i = 0; i < glyphCount; i++) {
    const ga = (i / glyphCount) * TAU + r.U(-0.45, 0.45);
    const gd = r.U(0.52, 0.82);
    drawAlchemyGlyph(
      x,
      bx + Math.cos(ga) * rx * gd,
      by + Math.sin(ga) * ry * gd * 0.82,
      refR * r.U(0.020, 0.032),
      glyphKinds[Math.floor(r.R() * glyphKinds.length)],
      r.R() < 0.35 ? '#fff6dc' : '#fffdf5',
      r.U(0.54, 0.78) * gOp,
      lw * r.U(0.88, 1.12)
    );
  }

  yield;
  // Esoteric constellation figures (variable count, sectors, and vertex counts).
  const constCount = v.scaleCount(3, 2, 4);
  const constBase = v.phase;
  for (let ci = 0; ci < constCount; ci++) {
    const ca = constBase + (ci / constCount) * TAU + r.U(-0.35, 0.35);
    const cr = r.U(0.52, 0.76);
    const cx0 = bx + Math.cos(ca) * rx * cr;
    const cy0 = by + Math.sin(ca) * ry * cr * 0.74 - ry * 0.10;
    const vCount = Math.round(r.U(3, 5));
    const pts = [];
    for (let vi = 0; vi < vCount; vi++) {
      const va = ca + (vi - (vCount - 1) * 0.5) * r.U(0.45, 0.85) + r.U(-0.22, 0.22);
      const vd = r.U(0.10, 0.24);
      pts.push([
        clamp(cx0 + Math.cos(va) * rx * vd, bx - rx * 0.90, bx + rx * 0.90),
        clamp(cy0 + Math.sin(va) * ry * vd, by - ry * 0.84, by + ry * 0.42),
        refR * r.U(0.018, 0.034),
        vi === 0 || r.R() < 0.38,
      ]);
    }
    drawConstellation(x, pts, r.R() < 0.4 ? '#fff8e2' : '#fffdf8', r.U(0.66, 0.86) * gOp, lw * r.U(0.84, 1.04));
  }

  yield;
  // Hero white gouache stars scattered organically per cluster.
  const heroCount = v.scaleCount(11, 8, 15);
  for (let i = 0; i < heroCount; i++) {
    const ha = (i / heroCount) * TAU + r.U(-0.32, 0.32);
    const hd = r.U(0.36, 0.92);
    const px = bx + Math.cos(ha) * rx * hd;
    const py = by + Math.sin(ha) * ry * hd * 0.90 - ry * 0.06;
    const sr = refR * r.U(0.020, 0.036);
    const roll = r.R();
    if (roll < 0.28) drawSixPointStar(x, px, py, sr, '#fffef7', r.U(0.76, 0.94) * gOp, r.U(0, 0.5));
    else if (roll < 0.54) drawGouacheStar(x, px, py, sr, '#fffef7', r.U(0.80, 0.96) * gOp, r.U(-0.12, 0.12), 8, 0.18, true);
    else drawGouacheStar(x, px, py, sr, '#fffef7', r.U(0.80, 0.96) * gOp, r.U(-0.22, 0.22), 4, 0.22, true);
  }
  drawStarDust(x, r, bx, by - ry * 0.08, rx * 1.12, ry * 1.06, '#fffef8', v.scaleCount(168, 118, 215), refR * 0.0022, refR * 0.0076, 0.40 * gOp, 0.94 * gOp, refR * 0.24, sx, sy);
  drawStarDust(x, r, bx, by - ry * 0.06, rx * 1.02, ry * 0.96, '#f8e6b8', v.scaleCount(42, 28, 58), refR * 0.0020, refR * 0.0060, 0.34 * gOp, 0.78 * gOp, refR * 0.26, sx, sy);
  drawStarDust(x, r, bx, by, rx * 0.96, ry * 0.74, '#1f1c19', v.scaleCount(26, 16, 36), refR * 0.0018, refR * 0.0048, 0.08 * op, 0.28 * op, 0);
}

function paintSun(g, r, sunR) {
  // Golden-amber watercolor wash + calligraphic sumi-e enso with continuous per-cluster variation.
  const bodyRot = r.U(0, TAU);
  const bodySx = r.U(0.92, 1.10);
  const bodySy = 1 / bodySx;
  const bleedAng = r.U(0, TAU);
  const bleedDist = r.U(0.05, 0.22) * sunR;
  const midAng = r.U(0, TAU);
  const midDist = r.U(0.03, 0.14) * sunR;
  const poolAng = r.U(0, TAU);
  const poolDist = r.U(0.14, 0.36) * sunR;

  wc(g, r, Math.cos(bleedAng) * bleedDist, Math.sin(bleedAng) * bleedDist, sunR * r.U(1.28, 1.52), '#d8aa54', {
    layers: 11,
    alpha: r.U(0.056, 0.080),
    ir: r.U(0.36, 0.48),
    jitter: r.U(0.18, 0.30),
    verts: Math.round(r.U(10, 16)),
    sx: r.U(0.90, 1.16),
    sy: r.U(0.86, 1.12),
    rot: bleedAng,
  });
  wc(g, r, Math.cos(midAng) * midDist, Math.sin(midAng) * midDist, sunR * r.U(1.06, 1.24), '#dfb460', {
    layers: 8,
    alpha: r.U(0.045, 0.072),
    ir: r.U(0.32, 0.44),
    jitter: r.U(0.16, 0.28),
    verts: Math.round(r.U(10, 15)),
    sx: r.U(0.92, 1.12),
    sy: r.U(0.90, 1.10),
    rot: midAng,
  });
  const corePts = wc(g, r, 0, 0, sunR * r.U(0.86, 0.98), '#ce8e34', {
    layers: 12,
    alpha: r.U(0.115, 0.142),
    ir: r.U(0.28, 0.40),
    jitter: r.U(0.16, 0.26),
    verts: Math.round(r.U(11, 17)),
    sx: bodySx,
    sy: bodySy,
    rot: bodyRot,
    edge: r.U(0.16, 0.30),
    edgeCol: '#8a5b1e',
    edgeW: Math.max(1.0, sunR * r.U(0.018, 0.032)),
  });

  // Clipped internal pooling wash, warm highlight pocket, and mineral granulation.
  g.save();
  g.rotate(bodyRot);
  g.scale(bodySx, bodySy);
  smoothClosedPath(g, corePts);
  g.clip();
  g.scale(1 / bodySx, 1 / bodySy);
  g.rotate(-bodyRot);
  wc(g, r, Math.cos(poolAng) * poolDist, Math.sin(poolAng) * poolDist, sunR * r.U(0.46, 0.70), '#9c621c', {
    layers: 6,
    alpha: r.U(0.055, 0.105),
    ir: r.U(0.30, 0.42),
    jitter: r.U(0.16, 0.28),
    verts: Math.round(r.U(9, 13)),
  });
  wc(g, r, -Math.cos(poolAng) * poolDist * 0.85, -Math.sin(poolAng) * poolDist * 0.85, sunR * r.U(0.44, 0.66), '#efd07a', {
    layers: 7,
    alpha: r.U(0.085, 0.135),
    ir: r.U(0.30, 0.42),
    jitter: r.U(0.14, 0.24),
    verts: Math.round(r.U(8, 12)),
  });
  pigmentGranulation(
    g,
    r,
    0,
    0,
    sunR * 0.95,
    sunR * 0.95,
    '#8c5a18',
    Math.round(r.U(20, 38)),
    r.U(0.07, 0.11),
    r.U(0.20, 0.28),
    Math.max(0.7, sunR * r.U(0.010, 0.015)),
    Math.max(1.8, sunR * r.U(0.026, 0.040))
  );
  g.restore();

  const ensoA0 = r.U(-Math.PI, Math.PI);
  const ensoSpan = TAU - r.U(0.36, 0.96);
  const ensoR = sunR * r.U(0.95, 1.06);
  dryEnso(g, r, 0, 0, ensoR, '#191614', {
    a0: ensoA0,
    span: ensoSpan,
    width: sunR * r.U(0.14, 0.22),
    bristles: Math.round(r.U(6, 10)),
    alpha: r.U(0.80, 0.94),
  });
  // Delicate echoing brush flick across the enso gap or rim.
  const flickA0 = ensoA0 + ensoSpan + r.U(0.08, 0.55);
  nibEllipseArc(
    g,
    r.G() * sunR * 0.03,
    r.G() * sunR * 0.03,
    ensoR * bodySx * r.U(1.04, 1.15),
    ensoR * bodySy * r.U(1.02, 1.13),
    bodyRot + r.U(-0.25, 0.25),
    flickA0,
    flickA0 + r.U(0.45, 1.35),
    '#221d1a',
    {
      steps: 20,
      lw: Math.max(0.8, sunR * r.U(0.022, 0.042)),
      alpha: r.U(0.24, 0.46),
      wobble: r.U(0.028, 0.062),
      breakChance: r.U(0.08, 0.24),
      ph1: r.U(0, TAU),
      ph2: r.U(0, TAU),
      gapPh: r.U(0, TAU),
    }
  );
  brushSplatter(
    g,
    r,
    0,
    0,
    sunR * r.U(1.48, 1.88),
    sunR * r.U(1.22, 1.56),
    '#1a1715',
    Math.round(r.U(14, 32)),
    Math.max(0.7, sunR * r.U(0.010, 0.015)),
    Math.max(2.0, sunR * r.U(0.034, 0.048)),
    r.U(0.16, 0.24),
    r.U(0.46, 0.62)
  );
}

function paintPlanet(g, r, rad, baseCol, featured) {
  const isLight = hexLum(baseCol) > 0.78;
  const isDark = hexLum(baseCol) < 0.20;
  // Subtle pigment pooling shadow keeps the configured hue intact across all styles.
  const shadowCol = isLight ? '#4b5058' : isDark ? '#141517' : mix(baseCol, '#1c1816', 0.36);
  const paperLight = mix(baseCol, '#f7f3ea', isLight ? 0.18 : 0.30);

  // Continuous per-planet blot geometry (no discrete variants/templates).
  const bodyRot = r.U(0, TAU);
  const bodySx = r.U(0.90, 1.12);
  const bodySy = 1 / bodySx;
  const bodyVerts = Math.round(r.U(10, 17));
  const bodyJitter = r.U(0.15, 0.28);
  const bodyIr = r.U(0.28, 0.42);

  // Outer bleeding watercolor halos shifted along unique continuous wash directions.
  const bleedAng = r.U(0, TAU);
  const bleedDist = r.U(0.06, 0.24) * rad;
  wc(g, r, Math.cos(bleedAng) * bleedDist, Math.sin(bleedAng) * bleedDist, rad * r.U(1.44, 1.66), baseCol, {
    layers: 9,
    alpha: (isLight ? 0.036 : 0.048) * r.U(0.86, 1.14),
    ir: r.U(0.36, 0.50),
    jitter: r.U(0.20, 0.34),
    verts: Math.round(r.U(10, 16)),
    sx: r.U(0.88, 1.18),
    sy: r.U(0.84, 1.14),
    rot: bleedAng,
  });
  const midAng = r.U(0, TAU);
  const midDist = r.U(0.03, 0.16) * rad;
  wc(g, r, Math.cos(midAng) * midDist, Math.sin(midAng) * midDist, rad * r.U(1.16, 1.34), baseCol, {
    layers: 7,
    alpha: (isLight ? 0.055 : 0.068) * r.U(0.85, 1.16),
    ir: r.U(0.34, 0.46),
    jitter: r.U(0.18, 0.31),
    verts: Math.round(r.U(10, 15)),
    sx: r.U(0.90, 1.14),
    sy: r.U(0.88, 1.12),
    rot: midAng,
  });

  // Core torn watercolor blot + dried backrun rim (light-angle-independent so orbiting never flickers or snaps).
  const corePts = wc(g, r, 0, 0, rad * r.U(0.91, 1.01), baseCol, {
    layers: 11,
    alpha: (isLight ? 0.24 : 0.19) * r.U(0.90, 1.10),
    ir: bodyIr,
    jitter: bodyJitter,
    verts: bodyVerts,
    sx: bodySx,
    sy: bodySy,
    rot: bodyRot,
    edge: isLight ? r.U(0.30, 0.44) : r.U(0.19, 0.36),
    edgeCol: shadowCol,
    edgeW: Math.max(0.85, rad * r.U(0.036, 0.060)),
  });

  // Internal uneven water-flow pooling & mineral granulation clipped inside the planet blot.
  const poolAng = r.U(0, TAU);
  const poolDist = r.U(0.14, 0.42) * rad;
  g.save();
  g.rotate(bodyRot);
  g.scale(bodySx, bodySy);
  smoothClosedPath(g, corePts);
  g.clip();
  g.scale(1 / bodySx, 1 / bodySy);
  g.rotate(-bodyRot);
  wc(g, r, Math.cos(poolAng) * poolDist, Math.sin(poolAng) * poolDist, rad * r.U(0.46, 0.72), shadowCol, {
    layers: 5,
    alpha: isLight ? r.U(0.04, 0.08) : r.U(0.05, 0.11),
    ir: r.U(0.30, 0.44),
    jitter: r.U(0.18, 0.30),
    verts: Math.round(r.U(9, 13)),
  });
  wc(g, r, -Math.cos(poolAng) * poolDist * 0.85, -Math.sin(poolAng) * poolDist * 0.85, rad * r.U(0.40, 0.64), paperLight, {
    layers: 4,
    alpha: r.U(0.045, 0.11),
    ir: r.U(0.28, 0.40),
    jitter: r.U(0.14, 0.26),
    verts: Math.round(r.U(8, 12)),
  });
  pigmentGranulation(
    g,
    r,
    0,
    0,
    rad * 0.94,
    rad * 0.94,
    shadowCol,
    Math.round(r.U(12, 26)),
    r.U(0.06, 0.10),
    r.U(0.18, 0.27),
    Math.max(0.55, rad * r.U(0.015, 0.022)),
    Math.max(1.4, rad * r.U(0.038, 0.058))
  );
  g.restore();

  // Unique sumi-e ink strokes per planet (continuous angle, span, wobble, weight, and dry-brush breaks).
  if (featured) {
    dryEnso(g, r, 0, 0, rad * r.U(1.03, 1.11), '#1c1917', {
      a0: r.U(-Math.PI, Math.PI),
      span: TAU - r.U(0.72, 1.38),
      width: Math.max(1.5, rad * r.U(0.082, 0.112)),
      bristles: Math.round(r.U(3, 6)),
      alpha: r.U(0.58, 0.74),
      steps: 56,
    });
  } else {
    const strokeCol = isLight ? '#3d414a' : '#1e1a18';
    const a0 = r.U(0, TAU);
    const span = TAU * r.U(0.56, 0.90);
    const nibRx = rad * bodySx * r.U(0.95, 1.04);
    const nibRy = rad * bodySy * r.U(0.95, 1.04);
    nibEllipseArc(g, 0, 0, nibRx, nibRy, bodyRot, a0, a0 + span, strokeCol, {
      steps: 32,
      lw: Math.max(0.75, rad * r.U(0.028, 0.050)),
      alpha: isLight ? r.U(0.36, 0.54) : r.U(0.40, 0.66),
      wobble: r.U(0.026, 0.068),
      breakChance: r.U(0.05, 0.18),
      ph1: r.U(0, TAU),
      ph2: r.U(0, TAU),
      gapPh: r.U(0, TAU),
    });
    const flickStart = a0 + span + r.U(0.18, 0.85);
    const flickSpan = r.U(0.55, 1.55);
    nibEllipseArc(
      g,
      r.G() * rad * 0.04,
      r.G() * rad * 0.04,
      nibRx * r.U(1.03, 1.13),
      nibRy * r.U(1.02, 1.11),
      bodyRot + r.U(-0.22, 0.22),
      flickStart,
      flickStart + flickSpan,
      strokeCol,
      {
        steps: 18,
        lw: Math.max(0.6, rad * r.U(0.018, 0.032)),
        alpha: isLight ? r.U(0.18, 0.34) : r.U(0.20, 0.38),
        wobble: r.U(0.030, 0.070),
        breakChance: r.U(0.08, 0.24),
        ph1: r.U(0, TAU),
        ph2: r.U(0, TAU),
        gapPh: r.U(0, TAU),
      }
    );
  }

  // Feather mask guarantees ragged watercolor lobes never hit a hard sprite edge.
  const maxR = rad * 2.9;
  g.save();
  g.globalCompositeOperation = 'destination-in';
  const mask = g.createRadialGradient(0, 0, rad * 2.05, 0, 0, maxR);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.68, 'rgba(0,0,0,0.72)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = mask;
  g.fillRect(-maxR, -maxR, maxR * 2, maxR * 2);
  g.restore();
}

function paintShadow(g, r, rad, baseCol) {
  const isLight = hexLum(baseCol) > 0.78;
  const isDark = hexLum(baseCol) < 0.20;
  const shadowCol = isLight ? '#4b5058' : isDark ? '#141517' : mix(baseCol, '#1c1816', 0.36);
  g.save();
  g.beginPath();
  g.arc(0, 0, rad * 0.92, 0, TAU);
  g.clip();
  // Local +X points away from the central sun when rotated by darkAng.
  wc(g, r, rad * 0.46, 0, rad * 0.72, shadowCol, {
    layers: 6,
    alpha: isLight ? 0.068 : 0.105,
    ir: 0.34,
    jitter: 0.16,
  });
  g.restore();
}

/* ───────── anillos y órbitas, a plumilla ───────── */

function drawRingHalf(x, rad, col, tilt, seed, back) {
  const f1 = frac(seed * 7.31), f2 = frac(seed * 11.17), f3 = frac(seed * 5.93), f4 = frac(seed * 17.41);
  const ph1 = (seed * 6.2831) % TAU, ph2 = (seed * 13.71) % TAU, gapPh = (seed * 9.13) % TAU, a0 = back ? Math.PI : 0;
  const rx = rad * (1.82 + f1 * 0.20), ry = rad * (0.43 + f2 * 0.14);
  nibEllipseArc(x, 0, 0, rx, ry, tilt, a0, a0 + Math.PI, '#1e1a18', {
    steps: 28, lw: Math.max(0.9, rad * (back ? 0.036 + f4 * 0.014 : 0.042 + f4 * 0.016)), alpha: back ? 0.48 + f2 * 0.12 : 0.66 + f2 * 0.14,
    wobble: 0.024 + f3 * 0.022, breakChance: back ? 0.07 + f1 * 0.09 : 0.04 + f1 * 0.08, ph1, ph2, gapPh,
  });
  nibEllipseArc(x, 0, 0, rad * (1.53 + f3 * 0.19), ry * (0.78 + f4 * 0.12), tilt + (f2 - 0.5) * 0.06, a0 + 0.06 + f3 * 0.08, a0 + Math.PI - 0.06 - f4 * 0.08, hexLum(col) > 0.78 ? '#4b5058' : mix(col, '#221e1c', 0.46), {
    steps: 24, lw: Math.max(0.68, rad * (back ? 0.026 + f1 * 0.010 : 0.030 + f1 * 0.012)), alpha: back ? 0.28 + f3 * 0.12 : 0.38 + f3 * 0.14,
    wobble: 0.022 + f4 * 0.020, breakChance: back ? 0.10 + f2 * 0.10 : 0.07 + f2 * 0.09, ph1: ph1 + 1.1, ph2: ph2 + 0.8, gapPh: gapPh + 1.6,
  });
}

const orbitsId = (s) => (s.id ??= s.rings.map((o) => Math.round(o.rx * 1e4)).join());
// Media vuelta de todas las órbitas de un proyecto: la de detrás del sol o la de delante
function paintOrbits(x, { rings, tilt }, R, seed, back, thinnest) {
  const base = (seed % 1000) / 1000, a0 = back ? Math.PI : 0;
  rings.forEach((o, i) => {
    const f = rings.length > 1 ? i / (rings.length - 1) : 0;
    nibEllipseArc(x, 0, 0, o.rx * R, o.ry * R, tilt, a0, a0 + Math.PI, '#221f1c', {
      steps: back ? 44 : 52, lw: Math.max(thinnest * (back ? 0.83 : 1), R * (back ? 0.0014 : 0.0019)), alpha: back ? lerp(0.44, 0.28, f) : lerp(0.62, 0.42, f),
      wobble: 0.012, breakChance: back ? 0.08 : 0.06, ph1: base * TAU + i * 1.7, ph2: base * 11.3 + i * 2.9, gapPh: base * 7.9 + i * 2.1,
    });
  });
}
function drawOrbits({ ctx, sprite, dpr }, c, back) {
  const { rings, sunX, sunY } = c.solar, { R, Rt } = c, box = (rings.at(-1).rx * Rt + 40) * 2;
  const s = sprite(`solar:orbits:${c.seed}:${orbitsId(c.solar)}:${Rt}:${back}`, box, box, (x, q) => paintOrbits(x, c.solar, Rt, hashStr(c.seed), back, (1.15 * dpr) / q), 1.6, R / Rt, true);
  if (s) stamp(ctx, s, c.x + sunX * R, c.y + sunY * R, 1, R / Rt);
}

/* ───────── cometa: una pincelada seca con la punta ocre ───────── */

function paintComet(x, [p0, p1, p2], R, seed) {
  const N = 64, maxW = R * (0.024 + frac(seed * 7.3) * 0.010), bristles = 4 + Math.floor(frac(seed * 11.1) * 3), pts = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N, u = 1 - f, on = (k) => (u * u * p0[k] + 2 * u * f * p1[k] + f * f * p2[k]) * R;
    const dx = u * (p1[0] - p0[0]) + f * (p2[0] - p1[0]), dy = u * (p1[1] - p0[1]) + f * (p2[1] - p1[1]), l = Math.hypot(dx, dy) || 1;
    pts.push({ f, x: on(0), y: on(1), nx: -dy / l, ny: dx / l, env: Math.sin(Math.PI * f ** 0.72) ** 0.85 * (0.28 + 0.72 * f) });
  }
  const side = (p, off) => [p.x + p.nx * off, p.y + p.ny * off], half = (p) => maxW * p.env * (1 + 0.08 * Math.sin(p.f * 27 + seed * 12)) * 0.5;
  const line = (list) => { x.beginPath(); list.forEach((q, i) => (i ? x.lineTo(...q) : x.moveTo(...q))); };
  x.lineCap = 'round';
  x.fillStyle = rgba('#201d1b', 0.44);
  line([...pts.map((p) => side(p, half(p))), ...pts.toReversed().map((p) => side(p, -half(p)))]); x.closePath(); x.fill();
  for (let b = 0; b < bristles; b++) {
    const bf = b / (bristles - 1) - 0.5, from = Math.abs(bf) > 0.25 ? 0.14 : 0.02, to = b === bristles - 1 ? 0.92 : 0.99;
    x.strokeStyle = rgba('#1c1917', 0.24 + (1 - Math.abs(bf)) * 0.22); x.lineWidth = Math.max(0.6, maxW * 0.13);
    x.beginPath();
    let pen = false;
    for (const p of pts) {
      if (p.f < from || p.f > to || (p.f < 0.26 && Math.sin(p.f * 50 + b * 2.1 + seed * 9) > 0.25)) { pen = false; continue; }
      const q = side(p, bf * maxW * (0.34 + p.env * 0.85));
      if (pen) x.lineTo(...q); else x.moveTo(...q);
      pen = true;
    }
    x.stroke();
  }
  x.strokeStyle = rgba('#221f1c', 0.34); x.lineWidth = Math.max(0.65, maxW * 0.11);
  line(pts.slice(4, 61).map((p) => side(p, maxW * 0.92 + Math.sin(p.f * 5 + seed * 4) * maxW * 0.18))); x.stroke();
  const dot = (p, r, col) => { x.fillStyle = col; x.beginPath(); x.arc(p.x, p.y, r, 0, TAU); x.fill(); };
  dot(pts[61], maxW * 0.44, rgba('#c88c34', 0.34));
  dot(pts[N], maxW * 0.24, rgba('#201d1b', 0.42));
}
function drawComet({ ctx, t, sprite }, c) {
  const { R, Rt } = c, seed = (hashStr(c.seed) % 1000) / 1000;
  const s = sprite(`solar:comet:${c.seed}:${orbitsId(c.solar)}:${Rt}`, Rt * 3, Rt * 3, (x) => paintComet(x, c.solar.comet, Rt, seed), 1.6, R / Rt);
  if (!s) return;
  const breath = Math.sin(t * (0.26 + frac(seed * 3.7) * 0.24) + seed * TAU) * (0.009 + frac(seed * 5.9) * 0.012);
  stamp(ctx, s, c.x + breath * 0.5 * R, c.y + breath * 0.3 * R, 1, R / Rt, breath * 0.4);
}

/* ───────── estrellas y polvo que derivan por delante ───────── */

function dustOf(c) {
  if (c.dust) return c.dust;
  const v = clusterVariation(c.seed), r = rngf(hashStr('solfg:' + c.seed));
  return (c.dust = Array.from({ length: v.scaleCount(22, 14, 30) }, (_, i) => {
    const m = { a: r.U(0, TAU), spin: r.U(0.012, 0.044) * v.animSpeed * (i % 2 ? v.driftDir : -v.driftDir), d: r.U(0.24, 0.96), bob: r.U(0.25, 0.68) * v.animSpeed, amp: r.U(0.005, 0.016), size: r.U(0.0014, 0.0036), kind: r.R() };
    if (m.kind >= 0.36) return { ...m, alpha: r.U(0.06, 0.18) };
    return { ...m, star: true, tw: r.U(0.75, 2.2) * v.animSpeed, ph: r.U(0, TAU), alpha: r.U(0.32, 0.74) * v.glowScale, col: r.R() < 0.35 ? '#f8e6b8' : '#fffef8', glow: r.U(2.8, 4.6), glint: r.U(2.2, 3.6) };
  }));
}
function paintGlow(x, col) {
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, rgba(col, 0.72)); g.addColorStop(1, rgba(col, 0));
  x.fillStyle = g; x.fillRect(-1, -1, 2, 2);
}
function drawDust({ ctx, t, px, sprite }, c) {
  const { R } = c, phase = clusterVariation(c.seed).phase, near = clamp(R * px / 60 - 0.5, 0, 1); // de lejos no llega a un píxel
  if (!near) return;
  ctx.save();
  dustOf(c).forEach((m, i) => {
    const a = m.a + t * m.spin, x = c.x + Math.cos(a) * m.d * R, y = c.y + Math.sin(a) * m.d * R * 0.72 + Math.sin(t * m.bob + i * 1.9 + phase) * R * m.amp, s = Math.max(0.7, R * m.size);
    const light = m.star ? 0.70 + 0.30 * Math.sin(t * m.tw + m.ph) : 1;
    ctx.globalAlpha = clamp(m.alpha * light, 0, 1) * near;
    if (m.star) {
      const g = sprite(`solar:glow:${m.col}`, 2, 2, (q) => paintGlow(q, m.col), 48, s * m.glow);
      if (g) ctx.drawImage(g, x - s * m.glow, y - s * m.glow, s * m.glow * 2, s * m.glow * 2);
    }
    ctx.fillStyle = m.star ? m.col : '#221f1c';
    ctx.beginPath(); ctx.arc(x, y, m.star ? s * 1.25 : s, 0, TAU); ctx.fill();
    if (m.star && m.kind < 0.14 && light > 0.86) {
      const l = s * m.glint * light;
      ctx.strokeStyle = '#fffef8'; ctx.lineWidth = Math.max(0.6, s * 0.42); ctx.globalAlpha *= 0.72;
      ctx.beginPath(); ctx.moveTo(x - l, y); ctx.lineTo(x + l, y); ctx.moveTo(x, y - l); ctx.lineTo(x, y + l); ctx.stroke();
    }
  });
  ctx.restore();
}

/* ───────── planeta y escena ───────── */

const isMajor = (e) => e.level === 0 || hashStr(e.id) % 3 === 0; // los agentes y uno de cada tres hilos: más grandes y con anillo
function drawPlanet(view, e, u, a) {
  const { ctx, sprite } = view, c = e.cluster, tint = SOLAR_COLOR[e.paint], rad = c.solar.orbits.get(e.id).rNorm * c.R;
  const bin = Math.round(Math.log2(rad) * 4), r0 = 2 ** (bin / 4), k = rad / r0;
  e.hit = [0, 0, rad * 1.12, rad * 1.12];
  // anillo por detrás, planeta y anillo por delante, en un solo dibujo
  const body = sprite(`solar:planet:${e.id}:${e.paint}:${bin}`, r0 * 6, r0 * 6, (x) => {
    const h = hashStr(e.id), ringed = isMajor(e), tilt = -0.14 - (h % 32) / 100;
    if (ringed) drawRingHalf(x, r0, tint, tilt, e.hid, true);
    paintPlanet(x, rngf(h + 17), r0, tint, e.level === 0);
    filmGrain(x, 0.67);
    if (ringed) drawRingHalf(x, r0, tint, tilt, e.hid, false);
  }, 6, k);
  if (!body) return false;
  stamp(ctx, body, e.x, e.y, a, k);
  // la cara contraria al sol, en sombra
  const shade = sprite(`solar:shade:${e.paint}:${bin}`, r0 * 2.2, r0 * 2.2, (x) => paintShadow(x, rngf(hashStr(e.paint) + 89), r0, tint), 6, k);
  if (shade) stamp(ctx, shade, e.x, e.y, a, k, Math.atan2(e.y - (c.y + c.solar.sunY * c.R), e.x - (c.x + c.solar.sunX * c.R)));
  return true;
}
function drawSun({ ctx, sprite }, c) {
  const { R, Rt, solar: s } = c, r0 = s.sunR * Rt;
  const sun = sprite(`solar:sun:${c.seed}:${Math.round(r0)}`, r0 * 4.2, r0 * 4.2, (x) => { paintSun(x, rngf(hashStr(c.seed) + 31), r0); filmGrain(x, 0.67); }, 4, R / Rt);
  if (sun) stamp(ctx, sun, c.x + s.sunX * R, c.y + s.sunY * R, 1, R / Rt);
}

// Un planeta que deja su órbita a plumilla hacia donde está su proyecto
function paintNotice(x, r, col) {
  x.lineCap = 'round';
  for (const [y, far, w] of [[-4.5, 33, 0.9], [0, 40, 1.3], [4.5, 31, 0.8]]) {
    x.strokeStyle = 'rgba(48,44,42,0.6)'; x.lineWidth = w; x.setLineDash([7, 2.5, 3, 2.5]);
    x.beginPath(); x.moveTo(6, y); x.quadraticCurveTo(20, y * 1.1, far, y * 0.25); x.stroke();
  }
  x.setLineDash([]);
  drawRingHalf(x, 9, col, -0.3, 0.4, true);
  paintPlanet(x, r, 9, col, true);
  drawRingHalf(x, 9, col, -0.3, 0.4, false);
}

export const solar = {
  scale: 1,
  colors: SOLAR_COLOR,
  rim: 'rgba(38,84,92,0.30)',
  fallback: 'rgba(84,132,140,0.22)',
  clip: true,
  arrange(c) {
    const items = c.items.map((e) => ({ id: e.id, u: e.u, isMajor: isMajor(e), parentId: e.parent?.cluster === c ? e.parent.id : null }));
    return (c.solar = solveSolarOrbits({ edt: c.edt, items, key: c.seed, Rt: c.Rt }));
  },
  place(e, t) {
    const o = e.cluster.solar.orbits.get(e.id), a = o.ang0 + t * o.omega;
    e.depth = Math.sin(a); // por detrás o por delante del sol
    return solarOrbitPoint(o.sunX, o.sunY, o.rx, o.ry, o.tilt, a);
  },
  reach: (e) => e.cluster.solar.orbits.get(e.id).rNorm * e.cluster.R * 3,
  paintStain,
  drawItem: drawPlanet,
  // aviso del borde, apuntando a la derecha: al estamparlo se gira hacia su proyecto
  paintNotice,
  drawScene(view, c, item) {
    const items = c.items.slice().sort((a, b) => a.depth - b.depth);
    drawOrbits(view, c, true);
    for (const e of items) if (e.depth < 0) item(e);
    drawSun(view, c);
    drawOrbits(view, c, false);
    drawComet(view, c);
    for (const e of items) if (e.depth >= 0) item(e);
    drawDust(view, c);
  },
};

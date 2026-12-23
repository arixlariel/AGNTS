import { TAU, clamp, lerp, frac, hexLum, rgba, mix, hashStr, rngf, mkCanvas, smoothClosedPath, deformClamped, clusterBackdropVariation, clusterAnimVariation } from './math-art.js';

function wc(x, r, cx, cy, rad, col, o = {}) {
  const L0 = o.layers || 16, L = Math.max(4, Math.min(L0, 12));
  const al0 = o.alpha || 0.04, al = Math.min(0.65, 1 - Math.pow(1 - al0, L0 / L));
  const ir = Math.min(0.46, (o.ir ?? 0.28) * 1.22);
  const sx = o.sx || 1, sy = o.sy || 1, rot = o.rot || 0;
  const n = o.verts || 14;
  const ph2 = r.U(0, TAU), ph3 = r.U(0, TAU);
  let base = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const lobe = 1 + Math.sin(a * 2 + ph2) * 0.14 + Math.sin(a * 3 + ph3) * 0.09;
    const rr = rad * lobe * (1 + clamp(r.G(), -1.35, 1.35) * (o.jitter ?? 0.16));
    base.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  for (let k = 0; k < (o.subdiv ?? 2); k++) base = deformClamped(r, base, ir * 0.56, 1.75);
  let lastPts = base;
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.scale(sx, sy);
  for (let l = 0; l < L; l++) {
    const p = deformClamped(r, base, ir * 0.78, 1.75);
    lastPts = p;
    x.save();
    x.translate(r.G() * rad * 0.032, r.G() * rad * 0.032);
    x.rotate(r.G() * 0.16);
    smoothClosedPath(x, p);
    x.fillStyle = rgba(col, al);
    x.fill();
    if (l === L - 1 && o.edge) {
      x.strokeStyle = rgba(o.edgeCol || mix(col, '#1c1816', 0.4), o.edge);
      x.lineWidth = o.edgeW || 1.3;
      x.lineJoin = 'round';
      x.stroke();
    }
    x.restore();
  }
  x.restore();
  return lastPts;
}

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

export function solarMetrics(R, profile) {
  if (!profile) return { bx: 0, by: 0, rx: R * 0.96, ry: R * 0.88 };
  const bx = ((profile.minX + profile.maxX) * 0.5) * R;
  const by = ((profile.minTopY + profile.maxBotY) * 0.5) * R;
  const rx = Math.max(0.55, (profile.maxX - profile.minX) * 0.5) * R;
  const ry = Math.max(0.55, (profile.maxBotY - profile.minTopY) * 0.5) * R;
  return { bx, by, rx, ry };
}

export function paintSolarStain(x, r, R, size, bgOpacity = 1, opts = {}) {
  const { bx, by, rx, ry } = solarMetrics(R, opts.profile);
  const v = clusterBackdropVariation(opts.clusterKey, r);
  const op = Math.min(1.18, bgOpacity);
  const gOp = op * v.glowScale;
  const refR = (rx + ry) * 0.5;
  const sx = clamp((opts.sunX || 0) * R, bx - rx * 0.35, bx + rx * 0.35);
  const sy = clamp((opts.sunY || 0) * R, by - ry * 0.35, by + ry * 0.35);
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

  // Organic watercolor sky washes + luminous apricot-ivory aura behind the sun.
  wc(x, r, bx - rx * r.U(0.32, 0.58), by - ry * r.U(0.28, 0.52), refR * r.U(0.74, 0.96), '#3d7f8d', { layers: 10, alpha: 0.066 * op, ir: 0.44, jitter: 0.24 });
  wc(x, r, bx + rx * r.U(0.32, 0.60), by - ry * r.U(0.22, 0.48), refR * r.U(0.70, 0.92), '#589b9f', { layers: 9, alpha: 0.060 * op, ir: 0.44, jitter: 0.22 });
  wc(x, r, bx - rx * r.U(0.10, 0.36), by + ry * r.U(0.26, 0.48), refR * r.U(0.68, 0.88), '#e2bd8c', { layers: 9, alpha: 0.064 * op, ir: 0.42, jitter: 0.22 });
  wc(x, r, bx + rx * r.U(0.20, 0.48), by + ry * r.U(0.26, 0.46), refR * r.U(0.64, 0.86), '#dfbe92', { layers: 8, alpha: 0.060 * op, ir: 0.44 });
  wc(x, r, sx, sy, refR * r.U(0.56, 0.74), '#f4e4c4', { layers: 9, alpha: r.U(0.062, 0.092) * gOp, ir: 0.36 });

  drawSunRays(x, r, sx, sy, refR * r.U(0.92, 1.12), '#fffaf0', r.U(0.15, 0.25) * gOp, v.scaleCount(18, 12, 24));

  // Airy white daytime cloud-scrolls flanking the lower horizon (varied count & placement).
  const cloudCount = v.scaleCount(3, 2, 4);
  for (let i = 0; i < cloudCount; i++) {
    const side = i % 2 === 0 ? -v.lightSide : v.lightSide;
    const cxOff = side * rx * r.U(0.36, 0.76);
    const cyOff = ry * r.U(0.34, 0.56);
    drawCloudScroll(x, r, bx + cxOff, by + cyOff, rx * r.U(0.52, 0.82), ry * r.U(0.14, 0.24), '#fdfaf0', r.U(0.38, 0.58) * op);
  }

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

export function paintSolarSun(g, r, sunR) {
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

export function paintSolarPlanet(g, r, rad, baseCol, opts = {}) {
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
  if (opts.featured) {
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

export function paintSolarShadow(g, r, rad, baseCol) {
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

export function drawSolarRingHalf(ctx, x, y, rad, ringTilt, baseCol, alpha, seed, half) {
  if (alpha < 0.02) return;
  const a0 = half === 'back' ? Math.PI : 0;
  const a1 = half === 'back' ? TAU : Math.PI;
  const isBack = half === 'back';
  const fract = (v) => v - Math.floor(v);
  const f1 = fract(seed * 7.31);
  const f2 = fract(seed * 11.17);
  const f3 = fract(seed * 5.93);
  const f4 = fract(seed * 17.41);
  const ph1 = (seed * 6.2831) % TAU;
  const ph2 = (seed * 13.71) % TAU;
  const gapPh = (seed * 9.13) % TAU;
  const outerRx = rad * (1.82 + f1 * 0.20);
  const outerRy = rad * (0.43 + f2 * 0.14);
  const innerRx = rad * (1.53 + f3 * 0.19);
  const innerRy = outerRy * (0.78 + f4 * 0.12);
  const accentCol = hexLum(baseCol) > 0.78 ? '#4b5058' : mix(baseCol, '#221e1c', 0.46);
  nibEllipseArc(ctx, x, y, outerRx, outerRy, ringTilt, a0, a1, '#1e1a18', {
    steps: 28,
    lw: Math.max(0.90, rad * (isBack ? 0.036 + f4 * 0.014 : 0.042 + f4 * 0.016)),
    alpha: alpha * (isBack ? 0.48 + f2 * 0.12 : 0.66 + f2 * 0.14),
    wobble: 0.024 + f3 * 0.022,
    breakChance: isBack ? 0.07 + f1 * 0.09 : 0.04 + f1 * 0.08,
    ph1,
    ph2,
    gapPh,
  });
  nibEllipseArc(ctx, x, y, innerRx, innerRy, ringTilt + (f2 - 0.5) * 0.06, a0 + 0.06 + f3 * 0.08, a1 - 0.06 - f4 * 0.08, accentCol, {
    steps: 24,
    lw: Math.max(0.68, rad * (isBack ? 0.026 + f1 * 0.010 : 0.030 + f1 * 0.012)),
    alpha: alpha * (isBack ? 0.28 + f3 * 0.12 : 0.38 + f3 * 0.14),
    wobble: 0.022 + f4 * 0.020,
    breakChance: isBack ? 0.10 + f2 * 0.10 : 0.07 + f2 * 0.09,
    ph1: ph1 + 1.1,
    ph2: ph2 + 0.8,
    gapPh: gapPh + 1.6,
  });
}

const orbitCache = new Map();

export function drawSolarOrbits(ctx, cx, cy, rings, tilt, R, alpha, keySeed, half, camZ = 1) {
  if (alpha < 0.02 || !rings || !rings.length) return;
  const isBack = half === 'back';
  const rBin = Math.max(1, Math.round(R / 24));
  const zBin = Math.max(1, Math.round(Math.log2(Math.max(0.05, camZ)) * 2));
  const maxRx = rings[rings.length - 1].rx;
  const sig = `${keySeed}:${half}:${rings.length}:${Math.round(maxRx * 100)}:${rBin}:${zBin}`;
  let entry = orbitCache.get(sig);
  if (!entry) {
    const refR = rBin * 24;
    const pad = Math.max(24, refR * 0.08);
    const halfW = Math.ceil(maxRx * refR + pad);
    const maxPx = 760;
    const sc = Math.min(1.0, maxPx / (halfW * 2));
    const cv = mkCanvas(halfW * 2 * sc, halfW * 2 * sc);
    const g = cv.getContext('2d');
    g.scale(sc, sc);
    g.translate(halfW, halfW);
    const a0 = isBack ? Math.PI : 0;
    const a1 = isBack ? TAU : Math.PI;
    const base = (keySeed % 1000) / 1000;
    const n = rings.length;
    const invZ = 1 / Math.max(0.05, camZ);
    rings.forEach((o, i) => {
      const f = n > 1 ? i / (n - 1) : 0;
      const al = isBack ? lerp(0.44, 0.28, f) : lerp(0.62, 0.42, f);
      nibEllipseArc(g, 0, 0, o.rx * refR, o.ry * refR, tilt, a0, a1, '#221f1c', {
        steps: isBack ? 44 : 52,
        lw: Math.max((isBack ? 0.95 : 1.15) * invZ, refR * (isBack ? 0.0014 : 0.0019)),
        alpha: al,
        wobble: 0.012,
        breakChance: isBack ? 0.08 : 0.06,
        ph1: base * TAU + i * 1.7,
        ph2: base * 11.3 + i * 2.9,
        gapPh: base * 7.9 + i * 2.1,
      });
    });
    entry = { cv, halfW, refR };
    if (orbitCache.size > 48) {
      const oldKey = orbitCache.keys().next().value;
      const old = orbitCache.get(oldKey);
      if (old?.cv) { old.cv.width = 0; old.cv.height = 0; }
      orbitCache.delete(oldKey);
    }
    orbitCache.set(sig, entry);
  }
  const drawHalf = entry.halfW * (R / entry.refR);
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.drawImage(entry.cv, cx - drawHalf, cy - drawHalf, drawHalf * 2, drawHalf * 2);
  ctx.restore();
}

export function drawSolarComet(ctx, cx, cy, R, cometSpec, alpha, t, seed) {
  if (alpha < 0.02 || !cometSpec) return;
  const [p0n, p1n, p2n] = cometSpec;
  const frac = (v) => v - Math.floor(v);
  const breatheFreq = 0.26 + frac(seed * 3.7) * 0.24;
  const breatheAmp = 0.009 + frac(seed * 5.9) * 0.012;
  const breathe = Math.sin(t * breatheFreq + seed * TAU) * breatheAmp;
  const p0 = [cx + (p0n[0] + breathe * 0.4) * R, cy + p0n[1] * R];
  const p1 = [cx + p1n[0] * R, cy + (p1n[1] + breathe) * R];
  const p2 = [cx + (p2n[0] + breathe * 0.6) * R, cy + (p2n[1] - breathe * 0.3) * R];
  const maxW = Math.max(3.5, R * (0.024 + frac(seed * 7.3) * 0.010));
  const bristles = 4 + Math.floor(frac(seed * 11.1) * 3);
  const steps = 64;

  const evalQ = (f) => {
    const u = 1 - f;
    return [
      u * u * p0[0] + 2 * u * f * p1[0] + f * f * p2[0],
      u * u * p0[1] + 2 * u * f * p1[1] + f * f * p2[1],
    ];
  };
  const evalN = (f) => {
    const dx = 2 * (1 - f) * (p1[0] - p0[0]) + 2 * f * (p2[0] - p1[0]);
    const dy = 2 * (1 - f) * (p1[1] - p0[1]) + 2 * f * (p2[1] - p1[1]);
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };

  ctx.save();
  ctx.lineCap = 'round';
  const Lo = [], Li = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const [px, py] = evalQ(f);
    const [nx, ny] = evalN(f);
    const env = Math.pow(Math.sin(Math.PI * Math.pow(f, 0.72)), 0.85) * (0.28 + 0.72 * f);
    const wd = maxW * env * (1 + 0.08 * Math.sin(f * 27 + seed * 12));
    Lo.push([px + nx * wd * 0.5, py + ny * wd * 0.5]);
    Li.push([px - nx * wd * 0.5, py - ny * wd * 0.5]);
  }
  ctx.fillStyle = rgba('#201d1b', 0.44 * alpha);
  ctx.beginPath();
  Lo.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  for (let i = steps; i >= 0; i--) ctx.lineTo(Li[i][0], Li[i][1]);
  ctx.closePath();
  ctx.fill();

  // Split dry bristles along the comet body.
  for (let b = 0; b < bristles; b++) {
    const bf = bristles > 1 ? b / (bristles - 1) - 0.5 : 0;
    const startF = Math.abs(bf) > 0.25 ? 0.14 : 0.02;
    const endF = b === bristles - 1 ? 0.92 : 0.99;
    ctx.strokeStyle = rgba('#1c1917', (0.24 + (1 - Math.abs(bf)) * 0.22) * alpha);
    ctx.lineWidth = Math.max(0.6, maxW * 0.13);
    let pen = false;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      if (f < startF || f > endF || (f < 0.26 && Math.sin(f * 50 + b * 2.1 + seed * 9) > 0.25)) {
        pen = false;
        continue;
      }
      const [px, py] = evalQ(f);
      const [nx, ny] = evalN(f);
      const env = Math.pow(Math.sin(Math.PI * Math.pow(f, 0.72)), 0.85) * (0.28 + 0.72 * f);
      const off = bf * maxW * (0.34 + env * 0.85);
      const qx = px + nx * off, qy = py + ny * off;
      if (!pen) { ctx.moveTo(qx, qy); pen = true; } else ctx.lineTo(qx, qy);
    }
    ctx.stroke();
  }

  // Companion hairline stroke (signature echo of sistema-solar.png).
  ctx.strokeStyle = rgba('#221f1c', 0.34 * alpha);
  ctx.lineWidth = Math.max(0.65, maxW * 0.11);
  ctx.beginPath();
  for (let i = Math.ceil(0.06 * steps); i <= Math.floor(0.95 * steps); i++) {
    const f = i / steps;
    const [px, py] = evalQ(f);
    const [nx, ny] = evalN(f);
    const sep = maxW * 0.92 + Math.sin(f * 5 + seed * 4) * maxW * 0.18;
    if (i === Math.ceil(0.06 * steps)) ctx.moveTo(px + nx * sep, py + ny * sep);
    else ctx.lineTo(px + nx * sep, py + ny * sep);
  }
  ctx.stroke();

  // Feathered wet ochre tip merged seamlessly onto the brush head (no floating dot).
  const [hx, hy] = evalQ(0.95);
  ctx.fillStyle = rgba('#c88c34', 0.34 * alpha);
  ctx.beginPath();
  ctx.arc(hx, hy, maxW * 0.44, 0, TAU);
  ctx.fill();
  ctx.fillStyle = rgba('#201d1b', 0.42 * alpha);
  ctx.beginPath();
  ctx.arc(p2[0], p2[1], maxW * 0.24, 0, TAU);
  ctx.fill();
  ctx.restore();
}

const starGlowSprites = new Map();
function getStarGlow(col) {
  let sp = starGlowSprites.get(col);
  if (sp) return sp;
  const N = 24, h = N * 0.5;
  sp = mkCanvas(N, N);
  const g = sp.getContext('2d');
  const gr = g.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, rgba(col, 0.72));
  gr.addColorStop(1, rgba(col, 0));
  g.fillStyle = gr;
  g.fillRect(0, 0, N, N);
  starGlowSprites.set(col, sp);
  return sp;
}

const solarFgCache = new Map();

export function drawSolarForeground(ctx, cx, cy, R, alpha, t, key) {
  if (alpha < 0.02) return;
  const k = String(key || 'k');
  let spec = solarFgCache.get(k);
  if (!spec) {
    const v = clusterAnimVariation(k);
    const r = rngf(hashStr('solfg:' + k));
    const count = v.scaleCount(22, 14, 30);
    const items = [];
    for (let i = 0; i < count; i++) {
      const a0 = r.U(0, TAU), aSpd = r.U(0.012, 0.044) * v.animSpeed * (i % 2 ? v.driftDir : -v.driftDir);
      const d = r.U(0.24, 0.96), bobFreq = r.U(0.25, 0.68) * v.animSpeed, bobAmp = r.U(0.005, 0.016);
      const sN = r.U(0.0014, 0.0036), kind = r.R();
      if (kind < 0.36) {
        items.push({
          star: true, a0, aSpd, d, bobFreq, bobAmp, sN, kind,
          twFreq: r.U(0.75, 2.2) * v.animSpeed, twPh: r.U(0, TAU),
          baseA: r.U(0.32, 0.74) * v.glowScale,
          glowCol: r.R() < 0.35 ? '#f8e6b8' : '#fffef8',
          glowMul: r.U(2.8, 4.6), glintF: r.U(2.2, 3.6),
        });
      } else {
        items.push({ star: false, a0, aSpd, d, bobFreq, bobAmp, sN, dustA: r.U(0.06, 0.18) });
      }
    }
    spec = { v, items };
    if (solarFgCache.size > 64) solarFgCache.delete(solarFgCache.keys().next().value);
    solarFgCache.set(k, spec);
  }
  const { v, items } = spec;
  ctx.save();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const a = it.a0 + t * it.aSpd;
    const d = it.d * R;
    const px = cx + Math.cos(a) * d;
    const py = cy + Math.sin(a) * d * 0.72 + Math.sin(t * it.bobFreq + i * 1.9 + v.phase) * R * it.bobAmp;
    const s = Math.max(0.7, R * it.sN);
    if (it.star) {
      const tw = 0.40 + 0.60 * (0.5 + 0.5 * Math.sin(t * it.twFreq + it.twPh));
      const baseA = it.baseA * tw * alpha;
      const glowR = s * it.glowMul;
      const sp = getStarGlow(it.glowCol);
      ctx.globalAlpha = clamp(baseA, 0, 1);
      ctx.drawImage(sp, px - glowR, py - glowR, glowR * 2, glowR * 2);
      ctx.globalAlpha = 1;
      ctx.fillStyle = rgba(it.glowCol, baseA);
      ctx.beginPath();
      ctx.arc(px, py, s * 1.25, 0, TAU);
      ctx.fill();
      if (it.kind < 0.14 && tw > 0.72) {
        const cr = s * it.glintF * tw;
        ctx.strokeStyle = rgba('#fffef8', baseA * 0.72);
        ctx.lineWidth = Math.max(0.6, s * 0.42);
        ctx.beginPath();
        ctx.moveTo(px - cr, py); ctx.lineTo(px + cr, py);
        ctx.moveTo(px, py - cr); ctx.lineTo(px, py + cr);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = rgba('#221f1c', it.dustA * alpha);
      ctx.beginPath();
      ctx.arc(px, py, s, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

import { TAU, clamp, lerp, rgba, mix, det01, smoothClosedPath, clusterBackdropVariation, clusterAnimVariation, hashStr as hashSeed } from './math-art.js';

function basinMetrics(R, profile) {
  if (!profile) return { bx: 0, by: 0, rx: R * 1.0, ry: R * 0.88 };
  const bx = ((profile.minX + profile.maxX) * 0.5) * R;
  const by = ((profile.minTopY + profile.maxBotY) * 0.5) * R;
  const rx = Math.max(0.55, (profile.maxX - profile.minX) * 0.5) * R;
  const ry = Math.max(0.55, (profile.maxBotY - profile.minTopY) * 0.5) * R;
  return { bx, by, rx, ry };
}

function wcBlob(g, r, cx, cy, rx, ry, col, layers, alpha, ir = 0.28) {
  for (let l = 0; l < layers; l++) {
    const n = 24, ph2 = r.U(0, TAU), ph3 = r.U(0, TAU), ph5 = r.U(0, TAU);
    const sc = 1 + r.G() * 0.03, ox = r.G() * rx * 0.04, oy = r.G() * ry * 0.04;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const m = 1 + Math.sin(a * 2 + ph2) * ir * 0.32 + Math.sin(a * 3 + ph3) * ir * 0.28 + Math.sin(a * 5 + ph5) * ir * 0.16;
      pts.push([cx + ox + Math.cos(a) * rx * sc * m, cy + oy + Math.sin(a) * ry * sc * m]);
    }
    smoothClosedPath(g, pts);
    g.fillStyle = rgba(col, alpha);
    g.fill();
  }
}

function drawRidge(g, r, bx, rx, ry, yBase, amp, freq, phase, col, rimCol, rimAlpha, blurPx) {
  g.save();
  const xMin = bx - rx * 1.55, xMax = bx + rx * 1.55, yMax = yBase + ry * 1.2;
  g.beginPath();
  g.moveTo(xMin, yMax);
  const pts = [];
  const step = Math.max(4, rx * 0.04);
  for (let x = xMin; x <= xMax; x += step) {
    const nx = (x - bx) / rx;
    const shelf = Math.sin(nx * freq + phase) * amp
      + Math.cos(nx * freq * 2.1 + phase * 1.4) * (amp * 0.42)
      + Math.sin(nx * 5.7 + phase * 2.3) * (amp * 0.18);
    const y = yBase + shelf + nx * nx * ry * 0.145 + r.G() * ry * 0.005;
    pts.push([x, y]);
    g.lineTo(x, y);
  }
  g.lineTo(xMax, yMax);
  g.closePath();
  const rg = g.createLinearGradient(0, yBase - amp * 1.4, 0, yBase + ry * 0.55);
  rg.addColorStop(0, col);
  rg.addColorStop(0.55, mix(col, '#030e1c', 0.55));
  rg.addColorStop(1, '#020b16');
  g.fillStyle = rg;
  g.fill();

  if (rimCol) {
    const lg = g.createLinearGradient(bx - rx * 0.72, 0, bx + rx * 0.72, 0);
    lg.addColorStop(0, rgba(rimCol, 0));
    lg.addColorStop(0.32, rgba(rimCol, rimAlpha * 0.68));
    lg.addColorStop(0.58, rgba(rimCol, rimAlpha));
    lg.addColorStop(1, rgba(rimCol, 0));
    g.strokeStyle = lg;
    g.lineWidth = Math.max(1.5, ry * 0.011);
    g.filter = `blur(${blurPx.toFixed(1)}px)`;
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.stroke();
    g.filter = 'none';
  }
  g.restore();
}

function drawSeaFan(g, bx, by, len, ang, col, alpha, depth) {
  if (depth <= 0 || len < 3) return;
  const x2 = bx + Math.cos(ang) * len;
  const y2 = by + Math.sin(ang) * len;
  const side = depth % 2 ? 1 : -1;
  const cx = (bx + x2) * 0.5 + Math.cos(ang + 1.57) * len * 0.16 * side;
  const cy = (by + y2) * 0.5 + Math.sin(ang + 1.57) * len * 0.16 * side;
  g.strokeStyle = rgba(col, alpha);
  g.lineWidth = Math.max(0.7, depth * len * 0.022);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(bx, by);
  g.quadraticCurveTo(cx, cy, x2, y2);
  g.stroke();
  const spread = 0.26 + depth * 0.04;
  drawSeaFan(g, x2, y2, len * 0.76, ang - spread, col, alpha * 0.88, depth - 1);
  drawSeaFan(g, x2, y2, len * 0.72, ang + spread * 0.92, col, alpha * 0.86, depth - 1);
}

function drawKelp(g, r, bx, by, h, lean, col, rimCol, alpha, ph) {
  const segs = 10;
  const pts = [[bx, by]];
  for (let i = 1; i <= segs; i++) {
    const f = i / segs;
    pts.push([bx + Math.sin(f * 3.8 + ph) * h * 0.08 * f + lean * f * h * 0.24, by - h * f]);
  }
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = rgba(col, alpha);
  g.lineWidth = Math.max(1.2, h * 0.013);
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.stroke();
  for (let i = 2; i < pts.length; i++) {
    const [px0, py0] = pts[i];
    const f = i / segs;
    const sides = i % 2 === 0 ? [1, -1] : [-1];
    for (const sd of sides) {
      const bl = h * (0.145 + 0.105 * Math.sin(f * Math.PI)) * r.U(0.76, 1.2);
      const ba = -Math.PI * 0.5 + sd * r.U(0.55, 1.05);
      const ex = px0 + Math.cos(ba) * bl;
      const ey = py0 + Math.sin(ba) * bl;
      const bw = bl * 0.22;
      const nx = -Math.sin(ba) * bw, ny = Math.cos(ba) * bw;
      g.fillStyle = rgba(mix(col, rimCol, 0.14 + f * 0.36), alpha * (0.54 + 0.28 * f));
      g.beginPath();
      g.moveTo(px0, py0);
      g.quadraticCurveTo((px0 + ex) * 0.5 + nx, (py0 + ey) * 0.5 + ny, ex, ey);
      g.quadraticCurveTo((px0 + ex) * 0.5 - nx * 0.7, (py0 + ey) * 0.5 - ny * 0.7, px0, py0);
      g.fill();
      g.strokeStyle = rgba(rimCol, alpha * 0.34);
      g.lineWidth = Math.max(0.65, h * 0.0042);
      g.beginPath();
      g.moveTo(px0, py0);
      g.quadraticCurveTo((px0 + ex) * 0.5 + nx, (py0 + ey) * 0.5 + ny, ex, ey);
      g.stroke();
    }
  }
  g.restore();
}

function drawFishSchool(g, r, cx, cy, count, col, rimCol, dirAng, spreadX, spreadY, alpha, refR) {
  g.save();
  g.globalCompositeOperation = 'screen';
  const ca = Math.cos(dirAng), sa = Math.sin(dirAng);
  for (let i = 0; i < count; i++) {
    const t = (i / Math.max(1, count - 1)) - 0.5;
    const along = t * spreadX + r.G() * spreadX * 0.18;
    const across = Math.sin(t * 4.2) * spreadY * 0.42 + r.G() * spreadY * 0.38;
    const fx = cx + along * ca - across * sa;
    const fy = cy + along * sa + across * ca;
    const sz = refR * r.U(0.0072, 0.0135) * (0.75 + 0.35 * (1 - Math.abs(t) * 1.4));
    const ang = dirAng + r.G() * 0.16;
    const a = alpha * r.U(0.45, 1);
    g.save();
    g.translate(fx, fy);
    g.rotate(ang);
    g.fillStyle = rgba(col, a * 0.09);
    g.beginPath(); g.ellipse(0, 0, sz * 1.35, sz * 0.72, 0, 0, TAU); g.fill();
    g.fillStyle = rgba(mix(col, rimCol, r.U(0.22, 0.65)), a * 0.92);
    g.beginPath();
    g.moveTo(sz * 0.9, 0);
    g.quadraticCurveTo(sz * 0.15, -sz * 0.38, -sz * 0.72, -sz * 0.08);
    g.lineTo(-sz * 1.18, -sz * 0.34);
    g.lineTo(-sz * 0.92, 0);
    g.lineTo(-sz * 1.18, sz * 0.34);
    g.lineTo(-sz * 0.72, sz * 0.08);
    g.quadraticCurveTo(sz * 0.15, sz * 0.38, sz * 0.9, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.restore();
}

export function paintReefStain(x, r, R, size, bgOpacity = 1, opts = {}) {
  const SC = opts.SC || 1;
  const { bx, by, rx, ry } = basinMetrics(R, opts.profile);
  const v = clusterBackdropVariation(opts.clusterKey, r);
  const refR = (rx + ry) * 0.5;
  // Convert normalized blur ratios into true device/canvas pixels (ctx.filter blur is NOT scaled by ctx.scale).
  const pxR = refR * SC;
  const op = Math.min(1.18, bgOpacity);
  const gOp = v.glowScale;

  // 1. Pelagic depth gradient (cohesive tilt & stops matching Solar variation profile)
  const gTilt = (v.lightBias * 0.9 + v.gradTilt * 0.5) * rx;
  const depthGrad = x.createLinearGradient(bx + gTilt, by - ry * r.U(1.06, 1.24), bx - gTilt, by + ry * r.U(1.06, 1.22));
  depthGrad.addColorStop(0, '#104467');
  depthGrad.addColorStop(v.stopMidA, '#092d4d');
  depthGrad.addColorStop(v.stopMidB, '#051930');
  depthGrad.addColorStop(1, '#020b18');
  x.fillStyle = depthGrad;
  x.fillRect(-size / 2, -size / 2, size, size);

  // 2. Sunlit turquoise water clearing pool (focal glow anchored to cohesive light side)
  const sunX = bx + v.lightBias * rx * 1.15;
  const sunY = by - ry * r.U(1.26, 1.50);
  const poolX = bx + v.lightBias * rx * 0.42;
  {
    const cg = x.createRadialGradient(
      poolX,
      by - ry * r.U(0.28, 0.42),
      refR * 0.04,
      poolX * 0.8 + bx * 0.2,
      by - ry * r.U(0.08, 0.20),
      refR * r.U(0.78, 0.96)
    );
    cg.addColorStop(0, `rgba(48,150,178,${clamp(0.40 * gOp, 0.24, 0.54).toFixed(3)})`);
    cg.addColorStop(0.35, `rgba(24,102,136,${clamp(0.24 * gOp, 0.14, 0.34).toFixed(3)})`);
    cg.addColorStop(0.7, 'rgba(10,48,82,0.09)');
    cg.addColorStop(1, 'rgba(3,14,28,0)');
    x.fillStyle = cg;
    x.fillRect(-size / 2, -size / 2, size, size);
  }

  // 3. Organic pigment blooms inside water (shifted organically per cluster)
  wcBlob(x, r, bx + rx * r.U(0.10, 0.36) * v.lightSide, by - ry * r.U(0.20, 0.38), rx * r.U(0.48, 0.62), ry * r.U(0.44, 0.56), '#1a7288', 10, 0.038 * op, 0.45);
  wcBlob(x, r, bx - rx * r.U(0.26, 0.52) * v.lightSide, by - ry * r.U(0.02, 0.22), rx * r.U(0.42, 0.58), ry * r.U(0.42, 0.56), '#0d305e', 10, 0.055 * op, 0.45);
  wcBlob(x, r, bx + rx * r.U(0.28, 0.54) * v.lightSide, by + ry * r.U(0.18, 0.38), rx * r.U(0.42, 0.56), ry * r.U(0.40, 0.52), '#104e60', 10, 0.042 * op, 0.45);
  wcBlob(x, r, bx - rx * r.U(0.12, 0.38), by + ry * r.U(0.30, 0.48), rx * r.U(0.46, 0.60), ry * r.U(0.38, 0.50), '#08203c', 10, 0.062 * op, 0.4);
  wcBlob(x, r, bx + rx * r.U(-0.14, 0.16), by + ry * r.U(-0.06, 0.16), rx * r.U(0.40, 0.52), ry * r.U(0.38, 0.50), '#176076', 8, 0.028 * op, 0.5);
  wcBlob(x, r, bx - rx * r.U(0.40, 0.66) * v.lightSide, by - ry * r.U(0.28, 0.52), rx * r.U(0.34, 0.48), ry * r.U(0.32, 0.44), '#152b54', 8, 0.048 * op, 0.4);

  // 4. Volumetric converging god rays (variable count, spread, angle, and intensity)
  x.save();
  x.globalCompositeOperation = 'screen';
  const rayCount = v.scaleCount(10, 7, 13);
  const rayBlur = clamp(pxR * 0.0125, 1.2, 9);
  const blurCore = clamp(pxR * 0.0046, 0.6, 3.8);
  const fanStart = -0.52 * v.lightSide;
  const fanSpan = 0.98 * v.lightSide;
  for (let ri = 0; ri < rayCount; ri++) {
    const f = rayCount > 1 ? ri / (rayCount - 1) : 0.5;
    const ang = fanStart + fanSpan * f + r.U(-0.045, 0.045);
    const spread = r.U(0.048, 0.122);
    const centerBias = 1 - Math.abs(f - 0.52) * 1.15;
    const str = r.U(0.16, 0.34) * (0.72 + Math.max(0, centerBias) * 0.65) * gOp;
    const lenF = r.U(0.62, 0.98);
    const a1 = Math.PI * 0.5 + ang - spread * 0.5;
    const a2 = Math.PI * 0.5 + ang + spread * 0.5;
    const d0 = ry * 0.20, d1 = ry * 2.15 * lenF;
    const x10 = sunX + Math.cos(a1) * d0, y10 = sunY + Math.sin(a1) * d0;
    const x20 = sunX + Math.cos(a2) * d0, y20 = sunY + Math.sin(a2) * d0;
    const x11 = sunX + Math.cos(a1) * d1, y11 = sunY + Math.sin(a1) * d1;
    const x21 = sunX + Math.cos(a2) * d1, y21 = sunY + Math.sin(a2) * d1;

    x.save();
    x.filter = `blur(${rayBlur.toFixed(1)}px)`;
    const lg = x.createLinearGradient((x10 + x20) * 0.5, (y10 + y20) * 0.5, (x11 + x21) * 0.5, (y11 + y21) * 0.5);
    lg.addColorStop(0, `rgba(175,240,255,${clamp(str * 0.48, 0, 0.68).toFixed(3)})`);
    lg.addColorStop(0.28, `rgba(145,228,248,${clamp(str * 0.36, 0, 0.52).toFixed(3)})`);
    lg.addColorStop(0.68, `rgba(92,195,220,${clamp(str * 0.12, 0, 0.24).toFixed(3)})`);
    lg.addColorStop(1, 'rgba(70,165,200,0)');
    x.fillStyle = lg;
    x.beginPath(); x.moveTo(x10, y10); x.lineTo(x20, y20); x.lineTo(x21, y21); x.lineTo(x11, y11); x.closePath(); x.fill();
    x.restore();

    x.save();
    x.filter = `blur(${blurCore.toFixed(1)}px)`;
    const ca = (a1 + a2) * 0.5, cs = spread * 0.20;
    const cx10 = sunX + Math.cos(ca - cs) * d0, cy10 = sunY + Math.sin(ca - cs) * d0;
    const cx20 = sunX + Math.cos(ca + cs) * d0, cy20 = sunY + Math.sin(ca + cs) * d0;
    const cx11 = sunX + Math.cos(ca - cs) * (d1 * 0.85), cy11 = sunY + Math.sin(ca - cs) * (d1 * 0.85);
    const cx21 = sunX + Math.cos(ca + cs) * (d1 * 0.85), cy21 = sunY + Math.sin(ca + cs) * (d1 * 0.85);
    const lg2 = x.createLinearGradient((cx10 + cx20) * 0.5, (cy10 + cy20) * 0.5, (cx11 + cx21) * 0.5, (cy11 + cy21) * 0.5);
    lg2.addColorStop(0, `rgba(226,250,255,${clamp(str * 0.62, 0, 0.78).toFixed(3)})`);
    lg2.addColorStop(0.48, `rgba(160,235,250,${clamp(str * 0.20, 0, 0.36).toFixed(3)})`);
    lg2.addColorStop(1, 'rgba(120,210,235,0)');
    x.fillStyle = lg2;
    x.beginPath(); x.moveTo(cx10, cy10); x.lineTo(cx20, cy20); x.lineTo(cx21, cy21); x.lineTo(cx11, cy11); x.closePath(); x.fill();
    x.restore();
  }

  // Surface caustic ripples along top water edge (variable count & shimmer)
  const causticCount = v.scaleCount(14, 10, 19);
  x.save();
  x.filter = `blur(${clamp(pxR * 0.008, 0.9, 6).toFixed(1)}px)`;
  x.strokeStyle = `rgba(198,246,255,${clamp(0.30 * gOp, 0.18, 0.44).toFixed(3)})`;
  for (let i = 0; i < causticCount; i++) {
    const f = causticCount > 1 ? i / (causticCount - 1) : 0.5;
    const cx0 = bx - rx * 0.56 + f * (rx * 1.18) + r.G() * rx * 0.032;
    const cy0 = by - ry * r.U(0.78, 0.89) + Math.sin(i * 0.7 + v.phase) * ry * 0.042 + r.G() * ry * 0.024;
    x.lineWidth = Math.max(1.0, refR * r.U(0.0042, 0.0115));
    x.beginPath();
    x.moveTo(cx0 - rx * r.U(0.045, 0.068), cy0 + r.U(-ry * 0.012, ry * 0.012));
    x.quadraticCurveTo(cx0, cy0 - ry * r.U(0.014, 0.038), cx0 + rx * r.U(0.045, 0.068), cy0 + r.U(-ry * 0.012, ry * 0.012));
    x.stroke();
  }
  x.restore();
  x.restore();

  // 5. Multi-plane sculpted seabed ridges (varied heights, frequencies, and phase)
  const ridgeBlur = clamp(pxR * 0.008, 1.0, 6);
  drawRidge(x, r, bx, rx, ry, by + ry * r.U(0.50, 0.62), ry * r.U(0.082, 0.118), r.U(2.2, 3.2), v.phase, '#082436', '#4ab8c8', 0.21 * gOp, ridgeBlur);
  drawRidge(x, r, bx, rx, ry, by + ry * r.U(0.66, 0.78), ry * r.U(0.062, 0.095), r.U(2.8, 4.0), v.phase + 1.4, '#041422', '#3094a8', 0.15 * gOp, ridgeBlur);

  // 6. Branching translucent gorgonian / sea fans (variable count & placement)
  const fanCount = v.scaleCount(3, 2, 5);
  const fanCols = ['#205a6c', '#266d78', '#1b4a5c'];
  x.save();
  for (let i = 0; i < fanCount; i++) {
    const fx = lerp(-0.62, 0.56, (i + r.U(0.18, 0.82)) / fanCount);
    const fy = r.U(0.80, 0.96);
    drawSeaFan(
      x,
      bx + rx * fx,
      by + ry * fy,
      ry * r.U(0.078, 0.118),
      r.U(-1.74, -1.42),
      fanCols[i % fanCols.length],
      r.U(0.24, 0.36),
      Math.round(r.U(4, 6))
    );
  }
  x.restore();

  // 7. Undulating leafy kelp stalks (variable back & front counts and positions)
  const kelpBackCount = v.scaleCount(4, 3, 6);
  const kelpBackCols = [['#0b2d40', '#489eb0'], ['#09283a', '#4296a6'], ['#0c3144', '#54aebc'], ['#0a2b3e', '#469eae']];
  for (let i = 0; i < kelpBackCount; i++) {
    const kx = lerp(-0.74, 0.66, (i + r.U(0.15, 0.85)) / kelpBackCount);
    const [kc, kh] = kelpBackCols[i % kelpBackCols.length];
    drawKelp(x, r, bx + rx * kx, by + ry * r.U(0.80, 0.96), ry * r.U(0.42, 0.66), r.U(-0.26, 0.26), kc, kh, r.U(0.30, 0.40), r.U(0.5, 9.5));
  }
  const kelpFrontCount = v.scaleCount(4, 3, 6);
  const kelpFrontCols = [['#061f2e', '#3e9ca6'], ['#062130', '#4aacb4'], ['#051a28', '#3892a0'], ['#051926', '#338496']];
  for (let i = 0; i < kelpFrontCount; i++) {
    const kx = lerp(-0.62, 0.68, (i + r.U(0.12, 0.88)) / kelpFrontCount);
    const [kc, kh] = kelpFrontCols[i % kelpFrontCols.length];
    drawKelp(x, r, bx + rx * kx, by + ry * r.U(0.86, 1.02), ry * r.U(0.34, 0.58), r.U(-0.24, 0.24), kc, kh, r.U(0.50, 0.68), r.U(0.5, 9.5));
  }

  // 8. Graceful tapered fish schools (variable count, positions, drift direction, and densities)
  const schoolCount = v.scaleCount(3, 2, 4);
  const schoolPalettes = [
    ['#4de2cc', '#c8fff5'],
    ['#f59586', '#ffd9cf'],
    ['#79d0f5', '#dff6ff'],
    ['#f4d48c', '#fff4d4'],
  ];
  for (let i = 0; i < schoolCount; i++) {
    const [fc, fh] = schoolPalettes[i % schoolPalettes.length];
    const sx0 = bx + rx * r.U(-0.56, 0.56);
    const sy0 = by + ry * lerp(-0.38, 0.46, (i + r.U(0.15, 0.85)) / schoolCount);
    const fCount = v.scaleCount(Math.round(r.U(14, 26)), 10, 32);
    const dirAng = v.driftDir > 0 ? r.U(-0.38, 0.22) : r.U(-0.22, 0.38);
    drawFishSchool(x, r, sx0, sy0, fCount, fc, fh, dirAng, rx * r.U(0.19, 0.34), ry * r.U(0.068, 0.102), r.U(0.46, 0.78), refR);
  }

  // 9. Bokeh marine snow, sunlit plankton, and rising bubble threads (scaled by density & glow)
  const bokehCount = v.scaleCount(22, 14, 30);
  x.save();
  x.globalCompositeOperation = 'screen';
  for (let i = 0; i < bokehCount; i++) {
    const px0 = bx + r.U(-rx * 0.85, rx * 0.85), py0 = by + r.U(-ry * 0.82, ry * 0.82), br = refR * r.U(0.020, 0.062);
    const bg = x.createRadialGradient(px0, py0, 0, px0, py0, br);
    bg.addColorStop(0, `rgba(175,235,250,${clamp(r.U(0.032, 0.075) * gOp, 0.02, 0.11).toFixed(3)})`);
    bg.addColorStop(0.7, `rgba(120,210,235,${clamp(r.U(0.014, 0.035) * gOp, 0.01, 0.06).toFixed(3)})`);
    bg.addColorStop(1, 'rgba(120,210,235,0)');
    x.fillStyle = bg;
    x.beginPath(); x.arc(px0, py0, br, 0, TAU); x.fill();
  }
  const plankCount = v.scaleCount(260, 180, 340);
  const beamCut = Math.round(plankCount * 0.42);
  for (let i = 0; i < plankCount; i++) {
    const inBeam = i < beamCut;
    const px0 = inBeam ? poolX + r.G() * rx * 0.37 : bx + r.U(-rx * 0.92, rx * 0.92);
    const py0 = inBeam ? by - ry * 0.34 + r.G() * ry * 0.48 : by + r.U(-ry * 0.9, ry * 0.9);
    const br = Math.max(0.5, refR * r.U(0.0011, inBeam ? 0.0039 : 0.0029));
    x.fillStyle = `rgba(215,245,255,${clamp(r.U(inBeam ? 0.2 : 0.08, inBeam ? 0.72 : 0.42) * gOp, 0.05, 0.90).toFixed(3)})`;
    x.beginPath(); x.arc(px0, py0, br, 0, TAU); x.fill();
  }
  const bubbleThreads = v.scaleCount(3, 2, 5);
  for (let ti = 0; ti < bubbleThreads; ti++) {
    const tx = bx + rx * lerp(-0.56, 0.58, (ti + r.U(0.18, 0.82)) / bubbleThreads);
    const ty = by + ry * r.U(0.42, 0.74);
    const bCount = Math.round(r.U(8, 14));
    for (let k = 0; k < bCount; k++) {
      const f = k / Math.max(1, bCount - 1);
      const px0 = tx + Math.sin(k * 0.9 + tx * 0.05) * rx * 0.027 * (0.4 + f);
      const py0 = ty - f * ry * r.U(0.34, 0.48);
      const br = Math.max(0.8, refR * lerp(0.0024, 0.0068, Math.sin(f * Math.PI) * 0.8 + 0.2) * r.U(0.7, 1.15));
      x.strokeStyle = `rgba(205,245,255,${clamp(0.45 * gOp * (1 - f * 0.65), 0.08, 0.65).toFixed(3)})`;
      x.lineWidth = Math.max(0.5, refR * 0.0016);
      x.beginPath(); x.arc(px0, py0, br, 0, TAU); x.stroke();
      x.fillStyle = `rgba(240,252,255,${clamp(0.55 * gOp * (1 - f * 0.65), 0.1, 0.72).toFixed(3)})`;
      x.beginPath(); x.arc(px0 - br * 0.32, py0 - br * 0.32, br * 0.26, 0, TAU); x.fill();
    }
  }
  x.restore();

  // 10. Mineral granulation speckles inside pool
  x.save();
  const grainSz = Math.max(1.2, refR * 0.0028);
  const grainCount = v.scaleCount(950, 680, 1220);
  for (let i = 0; i < grainCount; i++) {
    x.fillStyle = r.R() < 0.5
      ? `rgba(0,0,0,${r.U(0.025, 0.085).toFixed(3)})`
      : `rgba(180,225,245,${r.U(0.018, 0.055).toFixed(3)})`;
    x.fillRect(bx + r.U(-rx * 1.1, rx * 1.1), by + r.U(-ry * 1.1, ry * 1.1), grainSz, grainSz);
  }
  x.restore();
}

export function drawReefCurrent(ctx, x1, y1, x2, y2, cc, ck, R, w1, t, hid, importance = 0.62) {
  const dx = x2 - x1, dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist, ny = dx / dist;
  const arch = Math.min(R * 0.24, dist * 0.22) * lerp(0.84, 1.18, det01(hid, 1));
  const wave = (dx >= 0 ? -1 : 1) * arch;
  const c1x = x1 + dx * 0.32 + nx * wave * 0.55;
  const c1y = y1 + dy * 0.28 + ny * wave * 0.55 - arch * 0.48;
  const c2x = x1 + dx * 0.68 - nx * wave * 0.35;
  const c2y = y1 + dy * 0.72 - ny * wave * 0.35 - arch * 0.28;

  const wMul = lerp(0.72, 1.38, det01(hid, 2));
  const opMul = lerp(0.68, 1.22, det01(hid, 3));
  const swaySpd = lerp(0.32, 0.68, det01(hid, 4));
  const swayAmp = lerp(0.75, 1.35, det01(hid, 5));
  const dotSpd = lerp(0.11, 0.26, det01(hid, 6));

  const bez = (f) => {
    const u = 1 - f;
    return [
      u * u * u * x1 + 3 * u * u * f * c1x + 3 * u * f * f * c2x + f * f * f * x2,
      u * u * u * y1 + 3 * u * u * f * c1y + 3 * u * f * f * c2y + f * f * f * y2,
    ];
  };

  const gr = ctx.createLinearGradient(x1, y1, x2, y2);
  gr.addColorStop(0, rgba(cc, 0.85));
  gr.addColorStop(0.5, rgba(mix(cc, '#9ef5e8', 0.55), 0.9));
  gr.addColorStop(1, rgba(ck, 0.85));

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.lineCap = 'round';
  const N = 44;
  const ribbon = (offScale, width, alpha, stroke) => {
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const f = i / N, p = bez(f);
      const sway = Math.sin(f * TAU * 1.15 - t * swaySpd + hid * 6) * Math.max(2, R * 0.014) * offScale * swayAmp * Math.sin(Math.PI * f);
      const px = p[0] + nx * sway, py = p[1] + ny * sway;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.strokeStyle = stroke;
    ctx.globalAlpha = clamp(alpha * opMul * w1, 0, 1);
    ctx.lineWidth = width * wMul;
    ctx.stroke();
  };

  ribbon(0, Math.max(3.5, R * 0.015) * (0.65 + importance * 0.55), 0.16 * importance, gr);
  ribbon(1, Math.max(1.2, R * 0.0042) * (0.65 + importance * 0.55), 0.58 * importance, gr);
  ribbon(-0.85, Math.max(0.75, R * 0.0024) * (0.65 + importance * 0.55), 0.40 * importance, 'rgba(215,248,255,0.9)');

  const count = 4, spacing = lerp(0.024, 0.044, det01(hid, 7)), pause = lerp(0.08, 0.28, det01(hid, 8));
  const cycle = 1 + (count - 1) * spacing + pause;
  const head = (t * dotSpd + hid * cycle) % cycle;
  const smoothstep = (e0, e1, v) => {
    const x = clamp((v - e0) / (e1 - e0), 0, 1);
    return x * x * (3 - 2 * x);
  };
  for (let k = 0; k < count; k++) {
    const ft = head - k * spacing;
    if (ft <= 0 || ft >= 1) continue;
    const fadeIn = smoothstep(0, 0.09, ft);
    const fadeOut = smoothstep(1, 0.84, ft);
    const env = fadeIn * fadeOut;
    if (env < 0.01) continue;
    const dissolve = 1 - fadeOut;
    const p = bez(ft);
    const rad = Math.max(1.2, R * (0.0064 - k * 0.0013)) * (0.75 + 0.4 * importance) * (0.45 + 0.55 * fadeIn) * (1 - 0.35 * dissolve);
    const halo = rad * (2.8 + 1.1 * dissolve);
    const al = (0.92 - k * 0.21) * Math.min(1, importance + 0.28) * w1 * env;
    const sg = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], halo);
    sg.addColorStop(0, `rgba(255,255,255,${clamp(al, 0, 1).toFixed(3)})`);
    sg.addColorStop(0.4, rgba(mix(cc, '#b8fff2', 0.6), al * 0.45));
    sg.addColorStop(1, 'rgba(180,245,255,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(p[0], p[1], halo, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

export function drawReefForegroundRays(ctx, cx, cy, R, w1, t, profile = null, seed = 0) {
  const { bx, by, rx, ry } = basinMetrics(R, profile);
  const v = clusterAnimVariation(seed);
  const numSeed = typeof seed === 'number' ? seed : hashSeed(seed) / 4294967296;
  const refR = (rx + ry) * 0.5;
  const driftSpd = lerp(0.18, 0.34, det01(numSeed, 1)) * v.animSpeed;
  const pulseSpd = lerp(0.32, 0.62, det01(numSeed, 2)) * v.animSpeed;
  const pulseAmp = lerp(0.07, 0.14, det01(numSeed, 3));
  const veilBase = lerp(0.085, 0.132, det01(numSeed, 4)) * v.glowScale;
  const driftX = Math.sin(t * driftSpd + v.phase) * refR * 0.045 * v.driftDir;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  // Soft sunlit veil anchored to cohesive light side (NO harsh unblurred trapezoids).
  const gx = cx + bx + v.lightBias * rx * 0.72 + driftX, gy = cy + by - ry * 0.32;
  const mx = cx + bx + v.lightBias * rx * 0.48 + driftX * 0.6, my = cy + by - ry * 0.09;
  const pulse = (1 - pulseAmp) + pulseAmp * Math.sin(t * pulseSpd + v.phase);
  const beam = ctx.createRadialGradient(gx, gy, refR * 0.02, mx, my, refR * 0.72);
  beam.addColorStop(0, `rgba(180,242,255,${clamp(veilBase * w1 * pulse, 0, 0.32).toFixed(3)})`);
  beam.addColorStop(0.55, `rgba(115,212,235,${clamp(veilBase * 0.38 * w1 * pulse, 0, 0.16).toFixed(3)})`);
  beam.addColorStop(1, 'rgba(100,195,220,0)');
  ctx.fillStyle = beam;
  ctx.beginPath(); ctx.arc(mx, my, refR * 0.72, 0, TAU); ctx.fill();
  ctx.restore();
}

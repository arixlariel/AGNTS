// Arrecife: poza en penumbra con rayos de sol, crestas, algas y peces. Cada agente es una medusa y una corriente la une a sus hilos.
import { TAU, clamp, lerp, smoothstep, hash01, hashStr, rngf, rgba, mix, det01, mkCanvas, wc, wcBlob, stamp, filmGrain, softly, lightShaft, basinMetrics, clusterVariation } from './math-art.js';
import { REEF_COLOR } from '../../shared/palette.js';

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
    softly(g, blurPx, (h) => {
      h.strokeStyle = lg;
      h.lineWidth = Math.max(1.5, ry * 0.011);
      h.beginPath();
      pts.forEach((p, i) => (i ? h.lineTo(p[0], p[1]) : h.moveTo(p[0], p[1])));
      h.stroke();
    });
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

function* paintStain(x, r, R, size, op, q, { seed, profile }) {
  const { bx, by, rx, ry } = basinMetrics(R, profile);
  const v = clusterVariation(seed);
  const refR = (rx + ry) * 0.5, pxR = refR * q;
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

  yield;
  // 3. Organic pigment blooms inside water (shifted organically per cluster)
  wcBlob(x, r, bx + rx * r.U(0.10, 0.36) * v.lightSide, by - ry * r.U(0.20, 0.38), rx * r.U(0.48, 0.62), ry * r.U(0.44, 0.56), '#1a7288', 10, 0.038 * op, 0.45);
  wcBlob(x, r, bx - rx * r.U(0.26, 0.52) * v.lightSide, by - ry * r.U(0.02, 0.22), rx * r.U(0.42, 0.58), ry * r.U(0.42, 0.56), '#0d305e', 10, 0.055 * op, 0.45);
  wcBlob(x, r, bx + rx * r.U(0.28, 0.54) * v.lightSide, by + ry * r.U(0.18, 0.38), rx * r.U(0.42, 0.56), ry * r.U(0.40, 0.52), '#104e60', 10, 0.042 * op, 0.45);
  wcBlob(x, r, bx - rx * r.U(0.12, 0.38), by + ry * r.U(0.30, 0.48), rx * r.U(0.46, 0.60), ry * r.U(0.38, 0.50), '#08203c', 10, 0.062 * op, 0.4);
  wcBlob(x, r, bx + rx * r.U(-0.14, 0.16), by + ry * r.U(-0.06, 0.16), rx * r.U(0.40, 0.52), ry * r.U(0.38, 0.50), '#176076', 8, 0.028 * op, 0.5);
  wcBlob(x, r, bx - rx * r.U(0.40, 0.66) * v.lightSide, by - ry * r.U(0.28, 0.52), rx * r.U(0.34, 0.48), ry * r.U(0.32, 0.44), '#152b54', 8, 0.048 * op, 0.4);

  yield;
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
    const d0 = ry * 0.20, d1 = ry * 2.15 * lenF;
    lightShaft(x, sunX, sunY, ang, spread, d0, d1, rayBlur, [
      [0, `rgba(175,240,255,${clamp(str * 0.48, 0, 0.68).toFixed(3)})`],
      [0.28, `rgba(145,228,248,${clamp(str * 0.36, 0, 0.52).toFixed(3)})`],
      [0.68, `rgba(92,195,220,${clamp(str * 0.12, 0, 0.24).toFixed(3)})`],
      [1, 'rgba(70,165,200,0)'],
    ]);
    lightShaft(x, sunX, sunY, ang, spread * 0.4, d0, d1 * 0.85, blurCore, [
      [0, `rgba(226,250,255,${clamp(str * 0.62, 0, 0.78).toFixed(3)})`],
      [0.48, `rgba(160,235,250,${clamp(str * 0.20, 0, 0.36).toFixed(3)})`],
      [1, 'rgba(120,210,235,0)'],
    ]);
  }

  // Surface caustic ripples along top water edge (variable count & shimmer)
  const causticCount = v.scaleCount(14, 10, 19);
  softly(x, clamp(pxR * 0.008, 0.9, 6), (g) => {
    g.strokeStyle = `rgba(198,246,255,${clamp(0.30 * gOp, 0.18, 0.44).toFixed(3)})`;
    for (let i = 0; i < causticCount; i++) {
      const f = causticCount > 1 ? i / (causticCount - 1) : 0.5;
      const cx0 = bx - rx * 0.56 + f * (rx * 1.18) + r.G() * rx * 0.032;
      const cy0 = by - ry * r.U(0.78, 0.89) + Math.sin(i * 0.7 + v.phase) * ry * 0.042 + r.G() * ry * 0.024;
      g.lineWidth = Math.max(1.0, refR * r.U(0.0042, 0.0115));
      g.beginPath();
      g.moveTo(cx0 - rx * r.U(0.045, 0.068), cy0 + r.U(-ry * 0.012, ry * 0.012));
      g.quadraticCurveTo(cx0, cy0 - ry * r.U(0.014, 0.038), cx0 + rx * r.U(0.045, 0.068), cy0 + r.U(-ry * 0.012, ry * 0.012));
      g.stroke();
    }
  });
  x.restore();

  yield;
  // 5. Multi-plane sculpted seabed ridges (varied heights, frequencies, and phase)
  const ridgeBlur = clamp(pxR * 0.008, 1.0, 6);
  drawRidge(x, r, bx, rx, ry, by + ry * r.U(0.50, 0.62), ry * r.U(0.082, 0.118), r.U(2.2, 3.2), v.phase, '#082436', '#4ab8c8', 0.21 * gOp, ridgeBlur);
  drawRidge(x, r, bx, rx, ry, by + ry * r.U(0.66, 0.78), ry * r.U(0.062, 0.095), r.U(2.8, 4.0), v.phase + 1.4, '#041422', '#3094a8', 0.15 * gOp, ridgeBlur);

  yield;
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

  yield;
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

  yield;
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

  yield;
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

  yield;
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

/* ───────── corriente entre un hilo y su agente ───────── */

const DOTS = 4; // luces que recorren la corriente y se apagan una tras otra
function drawCurrent(view, x1, y1, x2, y2, from, to, R, hid, importance) {
  const { ctx, t, px } = view, dx = x2 - x1, dy = y2 - y1, dist = Math.hypot(dx, dy) || 1, nx = -dy / dist, ny = dx / dist;
  const arch = Math.min(R * 0.24, dist * 0.22) * lerp(0.84, 1.18, det01(hid, 1)), wave = (dx >= 0 ? -1 : 1) * arch;
  const c1x = x1 + dx * 0.32 + nx * wave * 0.55, c1y = y1 + dy * 0.28 + ny * wave * 0.55 - arch * 0.48;
  const c2x = x1 + dx * 0.68 - nx * wave * 0.35, c2y = y1 + dy * 0.72 - ny * wave * 0.35 - arch * 0.28;
  const width = lerp(0.72, 1.38, det01(hid, 2)) * (0.65 + importance * 0.55), opacity = lerp(0.68, 1.22, det01(hid, 3)) * importance;
  const speed = lerp(0.32, 0.68, det01(hid, 4)), sway = Math.max(2, R * 0.014) * lerp(0.75, 1.35, det01(hid, 5));
  const at = (f) => {
    const u = 1 - f, a = u * u * u, b = 3 * u * u * f, c = 3 * u * f * f, d = f * f * f;
    return [a * x1 + b * c1x + c * c2x + d * x2, a * y1 + b * c1y + c * c2y + d * y2];
  };
  const glow = mix(from, '#9ef5e8', 0.55), gr = ctx.createLinearGradient(x1, y1, x2, y2);
  gr.addColorStop(0, rgba(from, 0.85)); gr.addColorStop(0.5, rgba(glow, 0.9)); gr.addColorStop(1, rgba(to, 0.85));
  ctx.save();
  ctx.globalCompositeOperation = 'screen'; ctx.lineCap = 'round';
  const steps = clamp(Math.round(dist * px / 9), 10, 44);
  const ribbon = (side, w, alpha, stroke) => {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const f = i / steps, p = at(f), s = side && Math.sin(f * TAU * 1.15 - t * speed + hid * 6) * sway * side * Math.sin(Math.PI * f);
      if (i) ctx.lineTo(p[0] + nx * s, p[1] + ny * s); else ctx.moveTo(p[0], p[1]);
    }
    ctx.strokeStyle = stroke; ctx.globalAlpha = clamp(alpha * opacity, 0, 1); ctx.lineWidth = w * width;
    ctx.stroke();
  };
  ribbon(0, Math.max(3.5, R * 0.015), 0.16, gr);
  ribbon(1, Math.max(1.2, R * 0.0042), 0.58, gr);
  ribbon(-0.85, Math.max(0.75, R * 0.0024), 0.40, 'rgba(215,248,255,0.9)');

  const spacing = lerp(0.024, 0.044, det01(hid, 7)), cycle = 1 + (DOTS - 1) * spacing + lerp(0.08, 0.28, det01(hid, 8));
  const head = (t * lerp(0.11, 0.26, det01(hid, 6)) + hid * cycle) % cycle;
  for (let k = 0; k < DOTS; k++) {
    const f = head - k * spacing;
    if (f <= 0 || f >= 1) continue;
    const fadeIn = smoothstep(0, 0.09, f), fadeOut = smoothstep(1, 0.84, f), [cx, cy] = at(f);
    const rad = Math.max(1.2, R * (0.0064 - k * 0.0013)) * (0.75 + 0.4 * importance) * (0.45 + 0.55 * fadeIn) * (0.65 + 0.35 * fadeOut);
    const halo = rad * (3.9 - 1.1 * fadeOut), light = view.sprite(`reef:light:${from}`, 2, 2, (x) => paintLight(x, mix(from, '#b8fff2', 0.6)), 64, halo);
    if (light) stamp(ctx, light, cx, cy, (0.92 - k * 0.21) * Math.min(1, importance + 0.28) * fadeIn * fadeOut, halo);
  }
  ctx.restore();
}
function paintLight(x, col) {
  const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, rgba(col, 0.45)); g.addColorStop(1, 'rgba(180,245,255,0)');
  x.fillStyle = g; x.fillRect(-1, -1, 2, 2);
}

/* ───────── medusa ───────── */

// Unas nadan más cerca y otras más al fondo: cambia su tamaño, su luz y quién tapa a quién
const depthOf = (e) => (e.reefDepth ??= clamp(0.20 + 0.76 * hash01(e.id + ':z') ** 1.05, 0.2, 0.96));

function dome(x, r, cy, rad, col, layers, alpha, flat = 0.78) {
  x.fillStyle = rgba(col, alpha);
  for (let l = 0; l < layers; l++) {
    x.beginPath();
    for (let i = 0; i <= 26; i++) {
      const a = Math.PI + (i / 26) * Math.PI, px = Math.cos(a) * rad * (1 + r.G() * 0.035), py = cy + Math.sin(a) * rad * flat * (1 + r.G() * 0.035);
      if (i) x.lineTo(px, py); else x.moveTo(px, py);
    }
    for (let i = 0; i <= 9; i++) x.lineTo(rad * (1 - (i / 9) * 2), cy + Math.abs(Math.sin(i + l * 0.02)) * rad * 0.1 * (i % 2 ? 1 : -0.3) + r.G() * rad * 0.01);
    x.closePath(); x.fill();
  }
}
function paintBell(x, r, R, c0) {
  const c1 = mix(c0, '#ffffff', 0.18), c2 = mix(c0, '#ffffff', 0.6);
  const speck = (px, py, size, col) => { x.fillStyle = col; x.beginPath(); x.arc(px, py, size, 0, TAU); x.fill(); };
  wc(x, r, 0, -R * 0.05, R * 2.05, mix(c0, '#071c36', 0.44), { layers: 16, alpha: 0.021, ir: 0.46, edge: 0.05, edgeW: 1.5 });
  wc(x, r, R * 0.18, R * 0.14, R * 1.35, mix(c0, '#0b2442', 0.68), { layers: 10, alpha: 0.014, ir: 0.42 });
  for (let k = 0; k < 60; k++) { const a = r.U(0, TAU), d = Math.abs(r.G()) * R * 1.65, col = rgba(mix(c0, '#081c36', 0.45), r.U(0.025, 0.09)); speck(Math.cos(a) * d, Math.sin(a) * d * 0.85, r.U(0.5, 1.7), col); }
  x.save(); x.globalCompositeOperation = 'screen';
  wc(x, r, 0, 0, R * 2.15, c0, { layers: 8, alpha: 0.014, ir: 0.34 });
  dome(x, r, 0, R, c0, 36, 0.045); dome(x, r, R * 0.04, R * 0.82, c1, 16, 0.04, 0.74); dome(x, r, R * 0.05, R * 0.58, '#ffffff', 12, 0.035, 0.7); dome(x, r, 0, R * 1.12, c0, 8, 0.025);
  // nervios de la campana y su borde ondulado
  x.lineCap = 'round'; x.strokeStyle = rgba(c2, 0.16); x.lineWidth = Math.max(0.6, R * 0.012);
  for (let k = 0; k < 11; k++) { const f = (k / 10) * 2 - 1, ax = f * R * 0.95; x.beginPath(); x.moveTo(f * R * 0.15, -R * 0.72); x.quadraticCurveTo(ax * 0.9, -R * 0.45, ax, R * 0.02); x.stroke(); }
  x.strokeStyle = rgba(c2, 0.28); x.lineWidth = Math.max(0.7, R * 0.016); x.beginPath();
  for (let k = 0; k <= 26; k++) { const px = ((k / 26) * 2 - 1) * R * 1.02, py = R * 0.02 + Math.sin(k * 1.9) * R * 0.03; if (k) x.lineTo(px, py); else x.moveTo(px, py); }
  x.stroke();
  for (let k = 0; k < 180; k++) { const a = Math.PI + r.U(0, Math.PI), d = Math.sqrt(r.U(0, 1)) * R * 0.95, col = rgba(r.U(0, 1) < 0.5 ? '#ffffff' : c2, r.U(0.18, 0.6)); speck(Math.cos(a) * d, Math.sin(a) * d * 0.74 + R * 0.04, r.U(0.5, 1.8), col); }
  for (let k = 0; k < 90; k++) { const a = r.U(0, TAU), d = Math.sqrt(r.U(0, 1)) * R * 1.85, col = k % 2 ? rgba(c2, r.U(0.05, 0.16)) : rgba('#04101e', r.U(0.05, 0.14)); speck(Math.cos(a) * d, Math.sin(a) * d * 0.85 - R * 0.05, r.U(1.0, 2.4), col); }
  x.restore();
  filmGrain(x, 1);
}

// Motas de luz y huecos para que los tentáculos lleven el mismo grano que la campana
const grains = new Map();
function grainOf(ctx, col) {
  let p = grains.get(col);
  if (p) return p;
  const tile = mkCanvas(64, 64), g = tile.getContext('2d', { willReadFrequently: true }), r = rngf(hashStr(col));
  g.fillStyle = col; g.fillRect(0, 0, 64, 64);
  const im = g.getImageData(0, 0, 64, 64), d = im.data;
  for (let o = 0; o < d.length; o += 4) { const v = r.R(); d[o + 3] = v < 0.3 ? 40 + v * 300 : 255; if (v > 0.93) d[o] = d[o + 1] = d[o + 2] = 255; }
  g.putImageData(im, 0, 0);
  grains.set(col, p = ctx.createPattern(tile, 'repeat'));
  return p;
}

// Ocho tentáculos en tres grupos: de dónde salen, cuánto miden, cómo ondulan
const strandsOf = (e) => (e.strands ??= [[-0.58, 3], [0, 2], [0.58, 3]].flatMap(([gx, n]) => Array.from({ length: n }, (_, k) => [gx, n, k])).map(([gx, n, k], i) => {
  const s = i + 1;
  return {
    x: gx + (k - (n - 1) / 2) * 0.1, len: 0.82 + 0.18 * Math.sin(s * 2.3) + (n === 2 ? 0.08 : 0), amp: 0.2 + 0.05 * (s % 3), freq: 5.2 + (s % 3) * 0.6,
    width: 0.044 + 0.011 * ((s + 1) % 3), speed: 0.86 + ((s * 37 + Math.round(e.hid * 97)) % 17) / 16 * 0.28, phase: gx * 3.1 + e.hid * 7 + k * 0.55,
  };
}));
const SEGS = 30, PTS = 8 * (SEGS + 1);
const X = new Float32Array(PTS), Y = new Float32Array(PTS), NX = new Float32Array(PTS), NY = new Float32Array(PTS); // puntos y normales de los ocho
const profiles = Array.from({ length: SEGS + 1 }, (_, n) => Float32Array.from({ length: n + 1 }, (_, j) => Math.sin(Math.PI * j / n) ** 0.8));

function drawTentacles({ ctx, px }, e, R, L, col, light, alpha) {
  const strands = strandsOf(e), n = clamp(Math.round(L * px / 10), 8, SEGS), thick = profiles[n];
  strands.forEach((s, i) => {
    const o = i * (n + 1), amp = R * s.amp, time = e.swim * s.speed;
    for (let j = 0; j <= n; j++) {
      const f = j / n;
      X[o + j] = s.x * R * (1 + 0.12 * f) + Math.sin(f * s.freq - time + s.phase) * amp * Math.min(1, f * 2.2) + Math.sin(f * s.freq * 2.1 - time * 1.3 + s.phase * 2) * amp * 0.12 * f;
      Y[o + j] = R * -0.14 + f * L * s.len;
    }
    for (let j = 0; j <= n; j++) {
      const a = o + Math.max(0, j - 1), b = o + Math.min(n, j + 1), dx = X[b] - X[a], dy = Y[b] - Y[a], l = Math.hypot(dx, dy) || 1;
      NX[o + j] = -dy / l; NY[o + j] = dx / l;
    }
  });
  // los ocho de una vez: resplandor, cuerpo y nervio claro
  const layer = (grow, style, al) => {
    ctx.beginPath();
    strands.forEach((s, i) => {
      const o = i * (n + 1), half = R * s.width * grow;
      for (let j = 0; j <= n; j++) { const k = o + j, w = Math.max(0.25, half * thick[j]); if (j) ctx.lineTo(X[k] + NX[k] * w, Y[k] + NY[k] * w); else ctx.moveTo(X[k] + NX[k] * w, Y[k] + NY[k] * w); }
      for (let j = n; j >= 0; j--) { const k = o + j, w = Math.max(0.25, half * thick[j]); ctx.lineTo(X[k] - NX[k] * w, Y[k] - NY[k] * w); }
      ctx.closePath();
    });
    ctx.fillStyle = style; ctx.globalAlpha = al * alpha; ctx.fill();
  };
  layer(2.6, col, 0.13);
  layer(1, grainOf(ctx, col), 0.92);
  if (R * px > 14) layer(0.28, light, 0.48);
}

const ITEM_SCALE = 2.55;
function drawJelly(view, e, u, a) {
  const { ctx, t, px, sprite } = view, c0 = REEF_COLOR[e.paint], z = depthOf(e);
  // los hilos, legibles sin hacer sombra a los agentes; y en proyectos pequeños, ninguna más ancha que un quinto de la mancha
  const size = (e.level === 0 ? u : Math.max(u, 118 * ITEM_SCALE)) * (0.62 + 0.68 * z ** 1.12) * 1.08, R = Math.min(size, e.cluster.R * 0.22);
  const variant = hashStr(e.id) % 5, bin = Math.round(Math.log2(R) * 4), R0 = 2 ** (bin / 4);
  const bell = sprite(`reef:bell:${e.paint}:${variant}:${bin}`, R0 * 6.4, R0 * 5.6, (x) => paintBell(x, rngf(5100 + variant * 137), R0, c0), 1.6, R / R0);
  const pulse = 0.5 + 0.5 * Math.sin(e.beat + e.hid * 6.28), sx = 1 + 0.042 * pulse, sy = 1 - 0.068 * pulse;
  const hB = (e.hid * 13.7) % 1, hT = (e.hid * 29.3) % 1;
  const bob = Math.sin(t * (0.64 + hB * 0.38) + e.hid * 5) * u * (0.03 + hB * 0.025);
  const tilt = (e.hid * 2 - 1) * 0.25 + Math.sin(t * (0.42 + hT * 0.32) + e.hid * 6.28) * (0.024 + hT * 0.028);
  // se pulsa la campana y el arranque de los tentáculos, no la mancha que la rodea
  const up = R * 0.24 * sy;
  e.hit = [up * Math.sin(tilt), bob - up * Math.cos(tilt), R * 1.08 * sx, R * 0.82 * sy];
  if (!bell) return false;

  const alpha = clamp(a * lerp(0.68, 1, z), 0, 1), light = mix(c0, '#ffffff', 0.6);
  ctx.save();
  ctx.translate(e.x, e.y + bob); ctx.rotate(tilt);
  ctx.save(); ctx.scale(sx, sy); stamp(ctx, bell, 0, -R * 0.18, alpha * (0.88 + 0.12 * e.act), R / R0); ctx.restore();
  ctx.globalCompositeOperation = 'screen';
  drawTentacles(view, e, R, R * (2.6 + 2.8 * e.hid ** 1.15) * (z >= 0.74 ? 1.12 : 1), c0, light, alpha);
  // plancton que se le arremolina
  const seen = smoothstep(18, 40, R * px);
  if (seen > 0) for (let k = 0; k < 26; k++) {
    const speed = 0.11 + ((k * 23 + Math.round(e.hid * 61)) % 11) / 10 * 0.12, an = e.hid * 40 + k * 2.4 + t * speed * (0.8 + (k % 3) * 0.6), d = R * (0.8 + (k % 6) * 0.3);
    ctx.fillStyle = k % 3 ? mix(c0, '#ffffff', 0.18) : light; ctx.globalAlpha = (0.26 + 0.32 * (k % 4) / 3) * alpha * seen;
    ctx.beginPath(); ctx.ellipse(Math.cos(an) * d * 1.3, R * 0.9 + Math.sin(an * 1.3) * d * 0.8, Math.max(1.2, R * (0.02 + 0.02 * (k % 3))), Math.max(0.6, R * 0.012), 0.3 + k, 0, TAU); ctx.fill();
  }
  ctx.restore();
  return true;
}

/* ───────── escena ───────── */

// Velo de sol que respira por delante de todo, del lado de la luz de cada poza
function drawVeil({ ctx, t }, c) {
  const { bx, by, rx, ry } = basinMetrics(c.R, c.profile), v = clusterVariation(c.seed), seed = hashStr(c.seed) / 4294967296, refR = (rx + ry) * 0.5;
  const drift = Math.sin(t * lerp(0.18, 0.34, det01(seed, 1)) * v.animSpeed + v.phase) * refR * 0.045 * v.driftDir, amp = lerp(0.07, 0.14, det01(seed, 3));
  const pulse = 1 - amp + amp * Math.sin(t * lerp(0.32, 0.62, det01(seed, 2)) * v.animSpeed + v.phase), light = lerp(0.085, 0.132, det01(seed, 4)) * v.glowScale * pulse;
  const mx = c.x + bx + v.lightBias * rx * 0.48 + drift * 0.6, my = c.y + by - ry * 0.09;
  const g = ctx.createRadialGradient(c.x + bx + v.lightBias * rx * 0.72 + drift, c.y + by - ry * 0.32, refR * 0.02, mx, my, refR * 0.72);
  g.addColorStop(0, `rgba(180,242,255,${clamp(light, 0, 0.32).toFixed(3)})`);
  g.addColorStop(0.55, `rgba(115,212,235,${clamp(light * 0.38, 0, 0.16).toFixed(3)})`);
  g.addColorStop(1, 'rgba(100,195,220,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(mx, my, refR * 0.72, 0, TAU); ctx.fill();
  ctx.restore();
}

// Una medusa en su gota de agua, con los tentáculos hacia donde está su proyecto: cinco que ondulan a la vez, sin cruzarse, y se afinan hasta la punta
function paintNotice(x, r, col) {
  x.save(); x.rotate(-Math.PI / 2); // aquí, abajo es hacia donde señala
  x.save(); x.translate(0, 4); x.scale(0.94, 1.2);
  wc(x, r, 0, 0, 21, '#0b3350', { layers: 14, alpha: 0.12, ir: 0.2 });
  wc(x, r, 0, 0, 16, mix(col, '#0b3350', 0.55), { layers: 8, alpha: 0.05, ir: 0.28 });
  x.restore();
  x.translate(0, -8);
  const R = 12.5, beat = r.U(0, TAU), side = r.R() < 0.5 ? -1 : 1, pale = mix(col, '#ffffff', 0.35);
  const at = (i, f) => { const k = i / 2 - 1; return k * R * (0.66 - 0.1 * f) + side * Math.sin(f * 5.4 + beat + k * 0.9) * 2.7 * Math.min(1, f * 2); };
  for (const [grow, fill, alpha] of [[2.4, col, 0.16], [1, pale, 0.95]]) for (let i = 0; i < 5; i++) {
    const long = 37 - Math.abs(i - 2) * 4.2, pts = Array.from({ length: 25 }, (_, j) => [at(i, j / 24), j / 24 * long, (0.95 * (1 - j / 24) ** 0.8 + 0.16) * grow]);
    x.globalAlpha = alpha; x.fillStyle = fill; x.beginPath();
    for (const [px, py, w] of pts) x.lineTo(px - w, py);
    for (const [px, py, w] of pts.reverse()) x.lineTo(px + w, py);
    x.closePath(); x.fill();
  }
  x.globalAlpha = 1;
  dome(x, r, 1.5, R, col, 14, 0.12, 0.95); dome(x, r, 1, 9, pale, 9, 0.07, 0.85); dome(x, r, 0, 5, '#ffffff', 6, 0.07, 0.66);
  x.restore();
}

export const reef = {
  scale: ITEM_SCALE,
  colors: REEF_COLOR,
  dark: true,
  rim: 'rgba(2,9,20,0.48)',
  fallback: 'rgba(20,76,104,0.24)',
  clip: true,
  reach: (e) => e.cluster.R * 1.45, // hasta la punta del tentáculo más largo
  paintStain,
  drawItem: drawJelly,
  // aviso del borde, apuntando a la derecha: al estamparlo se gira hacia su proyecto
  paintNotice,
  drawLink(view, e, parent, importance) {
    drawCurrent(view, parent.x, parent.y - parent.u * 0.32, e.x, e.y - e.u * 0.32, REEF_COLOR[parent.cn], REEF_COLOR[e.cn], e.cluster.R, e.hid, 0.42 + 0.58 * importance);
  },
  drawScene(view, c, item, link) {
    link();
    for (const e of c.items.slice().sort((a, b) => depthOf(a) - depthOf(b))) item(e);
    drawVeil(view, c);
  },
};

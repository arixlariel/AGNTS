import { gardenHillY } from './item-layout.js';
import { TAU, clamp, rgba, mix, hashStr, rngf, mkCanvas, smoothClosedPath, clusterAnimVariation } from './math-art.js';

function wcBlob(g, r, cx, cy, rx, ry, col, layers, alpha, ir = 0.28) {
  for (let l = 0; l < layers; l++) {
    const n = 24, ph2 = r.U(0, TAU), ph3 = r.U(0, TAU), ph5 = r.U(0, TAU);
    const sc = 1 + r.G() * 0.035, ox = r.G() * rx * 0.045, oy = r.G() * ry * 0.045;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const m = 1 + Math.sin(a * 2 + ph2) * ir * 0.34 + Math.sin(a * 3 + ph3) * ir * 0.26 + Math.sin(a * 5 + ph5) * ir * 0.14;
      pts.push([cx + ox + Math.cos(a) * rx * sc * m, cy + oy + Math.sin(a) * ry * sc * m]);
    }
    smoothClosedPath(g, pts);
    g.fillStyle = rgba(col, alpha);
    g.fill();
  }
}

function drawMeadowRidge(x, r, R, yFn, colTop, colBot, rimCol, rimAlpha, blurPx) {
  x.save();
  const xMin = -R * 1.65, xMax = R * 1.65, yMax = R * 1.65;
  const pts = [];
  x.beginPath();
  x.moveTo(xMin, yMax);
  const step = Math.max(4, R * 0.03);
  for (let px = xMin; px <= xMax; px += step) {
    const py = yFn(px) + r.G() * R * 0.0022;
    pts.push([px, py]);
    x.lineTo(px, py);
  }
  x.lineTo(xMax, yMax);
  x.closePath();
  const rg = x.createLinearGradient(0, yFn(0) - R * 0.08, 0, yFn(0) + R * 0.85);
  rg.addColorStop(0, colTop);
  rg.addColorStop(1, colBot);
  x.fillStyle = rg;
  x.fill();

  if (rimCol && rimAlpha > 0) {
    const lg = x.createLinearGradient(-R * 0.9, 0, R * 0.9, 0);
    lg.addColorStop(0, rgba(rimCol, rimAlpha * 0.16));
    lg.addColorStop(0.55, rgba(rimCol, rimAlpha));
    lg.addColorStop(0.85, rgba(rimCol, rimAlpha * 0.72));
    lg.addColorStop(1, rgba(rimCol, 0));
    x.strokeStyle = lg;
    x.lineWidth = Math.max(1.8, R * 0.014);
    x.filter = `blur(${blurPx.toFixed(1)}px)`;
    x.beginPath();
    pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
    x.stroke();
    x.filter = 'none';
  }
  x.restore();
}

function drawArchedFern(x, bx, by, h, arch, col, rimCol, alpha) {
  const segs = 12;
  const pts = [[bx, by]];
  for (let i = 1; i <= segs; i++) {
    const f = i / segs;
    pts.push([bx + Math.pow(f, 1.55) * arch * h * 0.62, by - h * (f - 0.14 * f * f * Math.abs(arch))]);
  }
  x.save();
  x.lineCap = 'round';
  x.strokeStyle = rgba(col, alpha);
  x.lineWidth = Math.max(0.9, h * 0.013);
  x.beginPath();
  pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
  x.stroke();
  for (let i = 2; i < pts.length; i++) {
    const [px0, py0] = pts[i], [pxp, pyp] = pts[i - 1];
    const tang = Math.atan2(py0 - pyp, px0 - pxp);
    const f = i / segs;
    const bl = h * (0.20 * Math.sin(f * Math.PI * 0.92) + 0.03);
    for (const sd of [-1, 1]) {
      const ang = tang + sd * (0.88 - f * 0.22);
      const ex = px0 + Math.cos(ang) * bl, ey = py0 + Math.sin(ang) * bl;
      const nx = -Math.sin(ang) * bl * 0.21, ny = Math.cos(ang) * bl * 0.21;
      x.fillStyle = rgba(mix(col, rimCol, f * 0.5), alpha * 0.68);
      x.beginPath();
      x.moveTo(px0, py0);
      x.quadraticCurveTo((px0 + ex) * 0.5 + nx, (py0 + ey) * 0.5 + ny, ex, ey);
      x.quadraticCurveTo((px0 + ex) * 0.5 - nx * 0.65, (py0 + ey) * 0.5 - ny * 0.65, px0, py0);
      x.fill();
    }
  }
  x.restore();
}

function drawGracefulReed(x, bx, by, h, lean, col, tipCol, alpha) {
  const tx = bx + lean * h * 0.58, ty = by - h * 0.94;
  const cx = bx + lean * h * 0.15, cy = by - h * 0.58;
  x.save();
  x.lineCap = 'round';
  x.strokeStyle = rgba(col, alpha);
  x.lineWidth = Math.max(0.85, h * 0.012);
  x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(cx, cy, tx, ty); x.stroke();
  for (let k = 0; k < 9; k++) {
    const f = 0.70 + (k / 9) * 0.30;
    const a = (1 - f) * (1 - f), b = 2 * (1 - f) * f, c = f * f;
    const px = a * bx + b * cx + c * tx, py = a * by + b * cy + c * ty;
    const sd = k % 2 ? 1 : -1;
    const pl = h * (0.092 - (f - 0.70) * 0.18);
    x.fillStyle = rgba(tipCol, alpha * 0.72);
    x.beginPath();
    x.ellipse(px + sd * pl * 0.32, py - pl * 0.20, pl * 0.56, pl * 0.20, sd * 0.55 - 1.1 + lean * 0.4, 0, TAU);
    x.fill();
  }
  x.restore();
}

// Deterministic dandelion seed variants: A (gossamer backlit), C (golden-hour silk), D (cupped botanical pappus).
// Each seed draws from its own key-derived PRNG so appearance is 100% invariant across frames, reloads, and views.
function drawDandelionGossamer(ctx, r, rk, alpha, windDir) {
  const rays = Math.round(r.U(13, 18));
  const haloR = rk * r.U(1.32, 1.56);
  const halo = ctx.createRadialGradient(0, -rk * 0.26, rk * 0.05, 0, -rk * 0.26, haloR);
  halo.addColorStop(0, rgba('#fffdf2', 0.56 * alpha));
  halo.addColorStop(0.52, rgba('#fff7dd', 0.24 * alpha));
  halo.addColorStop(1, rgba('#fff7dd', 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, -rk * 0.26, haloR, 0, TAU);
  ctx.fill();

  const spread = r.U(1.04, 1.28);
  const sweep = windDir * r.U(0.02, 0.14);
  for (let i = 0; i < rays; i++) {
    const f = (i / (rays - 1)) * 2 - 1;
    const ang = -Math.PI / 2 + f * spread + sweep + r.U(-0.07, 0.07);
    const len = rk * (1.04 - Math.abs(f) * 0.22) * r.U(0.90, 1.10);
    const ex = Math.cos(ang) * len;
    const ey = Math.sin(ang) * len;
    const cx1 = Math.cos(ang - f * 0.18) * len * 0.52;
    const cy1 = Math.sin(ang) * len * 0.42 - rk * 0.10;
    const grad = ctx.createLinearGradient(0, 0, ex, ey);
    grad.addColorStop(0, rgba('#f4e2b8', 0.74 * alpha));
    grad.addColorStop(0.55, rgba('#fffdf6', 0.92 * alpha));
    grad.addColorStop(1, rgba('#ffffff', 0.16 * alpha));
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(0.5, rk * r.U(0.024, 0.032));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(cx1, cy1, ex, ey);
    ctx.stroke();

    if (rk > 12) {
      ctx.strokeStyle = rgba('#fffef9', 0.48 * alpha);
      ctx.lineWidth = Math.max(0.35, rk * 0.014);
      const blBase = rk * r.U(0.13, 0.18);
      for (let b = 0.36; b <= 0.88; b += 0.18) {
        const bx = 2 * (1 - b) * b * cx1 + b * b * ex;
        const by = 2 * (1 - b) * b * cy1 + b * b * ey;
        const bl = blBase * (1 - b * 0.34);
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(ang + s * 0.55) * bl, by + Math.sin(ang + s * 0.55) * bl);
          ctx.stroke();
        }
      }
    }
  }
  const stemCurve = rk * r.U(0.03, 0.09) * windDir;
  const stemLen = rk * r.U(0.80, 0.94);
  ctx.strokeStyle = rgba('#8f734e', 0.60 * alpha);
  ctx.lineWidth = Math.max(0.5, rk * 0.028);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(stemCurve, stemLen * 0.52, 0, stemLen);
  ctx.stroke();
  ctx.fillStyle = rgba('#fffef6', 0.90 * alpha);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.9, rk * 0.072), 0, TAU);
  ctx.fill();
  ctx.fillStyle = rgba('#82633e', 0.82 * alpha);
  ctx.beginPath();
  ctx.moveTo(0, stemLen - rk * 0.06);
  ctx.quadraticCurveTo(rk * 0.088, stemLen + rk * 0.09, 0, stemLen + rk * 0.22);
  ctx.quadraticCurveTo(-rk * 0.088, stemLen + rk * 0.09, 0, stemLen - rk * 0.06);
  ctx.fill();
}

function drawDandelionGoldenSilk(ctx, r, rk, alpha, windDir) {
  const rays = Math.round(r.U(14, 19));
  const haloR = rk * r.U(1.42, 1.66);
  const halo = ctx.createRadialGradient(rk * 0.08 * windDir, -rk * 0.28, rk * 0.04, 0, -rk * 0.22, haloR);
  halo.addColorStop(0, rgba('#ffeec2', 0.54 * alpha));
  halo.addColorStop(0.48, rgba('#fff8e6', 0.24 * alpha));
  halo.addColorStop(1, rgba('#fff8e6', 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, -rk * 0.22, haloR, 0, TAU);
  ctx.fill();

  const spread = r.U(0.80, 1.04);
  const lean = windDir * r.U(0.14, 0.28);
  for (let i = 0; i < rays; i++) {
    const f = (i / (rays - 1)) * 2 - 1;
    const ang = -Math.PI / 2 + f * spread - lean + r.U(-0.06, 0.06);
    const len = rk * (1.06 - Math.abs(f) * 0.16) * r.U(0.88, 1.14);
    const ex = Math.cos(ang) * len - windDir * rk * 0.16;
    const ey = Math.sin(ang) * len;
    const cx1 = ex * 0.42 + windDir * rk * r.U(0.10, 0.18);
    const cy1 = ey * 0.58 - rk * 0.08;
    const gr = ctx.createLinearGradient(0, 0, ex, ey);
    gr.addColorStop(0, rgba('#e6b963', 0.80 * alpha));
    gr.addColorStop(0.45, rgba('#fff2c9', 0.94 * alpha));
    gr.addColorStop(1, rgba('#ffffff', 0.24 * alpha));
    ctx.strokeStyle = gr;
    ctx.lineWidth = Math.max(0.55, rk * r.U(0.026, 0.036) * (1 - Math.abs(f) * 0.30));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(cx1, cy1, ex, ey);
    ctx.stroke();
  }
  ctx.fillStyle = rgba('#fff5d4', 0.95 * alpha);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.0, rk * 0.092), 0, TAU);
  ctx.fill();
  const endX = windDir * rk * r.U(0.04, 0.12);
  const stemLen = rk * r.U(0.84, 0.98);
  ctx.strokeStyle = rgba('#a87a34', 0.64 * alpha);
  ctx.lineWidth = Math.max(0.5, rk * 0.026);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(windDir * rk * 0.12, stemLen * 0.32, -windDir * rk * 0.08, stemLen * 0.66, endX, stemLen);
  ctx.stroke();
  ctx.fillStyle = rgba('#8c5f2a', 0.84 * alpha);
  ctx.beginPath();
  ctx.ellipse(endX, stemLen + rk * 0.07, rk * 0.075, rk * 0.16, -windDir * 0.22, 0, TAU);
  ctx.fill();
}

function drawDandelionCuppedBell(ctx, r, rk, alpha, windDir) {
  const rays = Math.round(r.U(15, 21));
  const cup = ctx.createRadialGradient(0, -rk * 0.42, rk * 0.05, 0, -rk * 0.38, rk * r.U(1.04, 1.22));
  cup.addColorStop(0, rgba('#fffdf5', 0.62 * alpha));
  cup.addColorStop(0.65, rgba('#f5ecd2', 0.28 * alpha));
  cup.addColorStop(1, rgba('#f5ecd2', 0));
  ctx.fillStyle = cup;
  ctx.beginPath();
  ctx.ellipse(0, -rk * 0.40, rk * 1.05, rk * 0.72, 0, 0, TAU);
  ctx.fill();

  const wSpan = r.U(0.82, 1.02);
  const cupH = r.U(0.68, 0.84);
  for (let i = 0; i < rays; i++) {
    const f = (i / (rays - 1)) * 2 - 1;
    const tx = f * rk * wSpan + r.U(-rk * 0.04, rk * 0.04);
    const ty = -rk * (cupH - f * f * 0.28) + r.U(-rk * 0.04, rk * 0.04);
    const cx1 = f * rk * 0.24 + windDir * rk * 0.04;
    const cy1 = -rk * 0.52;
    ctx.strokeStyle = rgba('#fffef9', (0.72 + (1 - Math.abs(f)) * 0.22) * alpha);
    ctx.lineWidth = Math.max(0.45, rk * r.U(0.022, 0.029));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(cx1, cy1, tx, ty);
    ctx.stroke();
    ctx.strokeStyle = rgba('#8d7352', r.U(0.28, 0.42) * alpha);
    ctx.lineWidth = Math.max(0.4, rk * 0.018);
    ctx.beginPath();
    ctx.moveTo(tx - (tx - cx1) * 0.13, ty - (ty - cy1) * 0.13);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }
  const stemLen = rk * r.U(0.78, 0.92);
  ctx.strokeStyle = rgba('#6b5338', 0.60 * alpha);
  ctx.lineWidth = Math.max(0.55, rk * 0.028);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-windDir * rk * 0.05, stemLen * 0.48, 0, stemLen);
  ctx.stroke();
  ctx.fillStyle = rgba('#7f603c', 0.84 * alpha);
  ctx.beginPath();
  ctx.ellipse(0, stemLen + rk * 0.09, rk * 0.072, rk * 0.16, 0, 0, TAU);
  ctx.fill();
}

function drawFeatheryDandelionSeed(ctx, px, py, rk, rot, alpha, seedId, windDir = 1) {
  const r = rngf(seedId);
  const styleRoll = r.R();
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(rot);
  ctx.lineCap = 'round';
  if (styleRoll < 0.36) drawDandelionGossamer(ctx, r, rk, alpha, windDir);
  else if (styleRoll < 0.70) drawDandelionGoldenSilk(ctx, r, rk, alpha, windDir);
  else drawDandelionCuppedBell(ctx, r, rk, alpha, windDir);
  ctx.restore();
}

export function paintGardenStain(x, r, R, size, bgOpacity = 1, opts = {}) {
  const SC = opts.SC || 1;
  // Convert normalized blur ratios into true offscreen canvas pixels (ctx.filter blur does not scale with ctx.scale).
  const pxR = R * SC;
  const op = Math.min(1.15, bgOpacity);

  // 1. Luminous Golden Hour sky wash
  const sky = x.createLinearGradient(-R * 0.50, -R * 1.18, R * 0.48, R * 0.44);
  sky.addColorStop(0, '#9fc4cb');
  sky.addColorStop(0.28, '#c2dbd9');
  sky.addColorStop(0.62, '#ece1c4');
  sky.addColorStop(1, '#f4d9a6');
  x.fillStyle = sky;
  x.fillRect(-size / 2, -size / 2, size, size);

  // 2. Warm morning sun clearing pool (upper-right focal key light)
  const sg = x.createRadialGradient(R * 0.36, -R * 0.72, R * 0.04, R * 0.20, -R * 0.34, R * 1.22);
  sg.addColorStop(0, 'rgba(255,250,224,0.92)');
  sg.addColorStop(0.32, 'rgba(254,234,180,0.58)');
  sg.addColorStop(0.68, 'rgba(240,210,162,0.20)');
  sg.addColorStop(1, 'rgba(240,210,162,0)');
  x.fillStyle = sg;
  x.fillRect(-size / 2, -size / 2, size, size);

  // 3. Soft sky pigment blooms and sunlit cumulus wisps
  wcBlob(x, r, -R * 0.48, -R * 0.58, R * 0.62, R * 0.42, '#82b1be', 9, 0.044 * op, 0.45);
  wcBlob(x, r, -R * 0.50, -R * 0.06, R * 0.54, R * 0.34, '#e6b8a6', 8, 0.043 * op, 0.45);
  wcBlob(x, r, R * 0.46, -R * 0.34, R * 0.58, R * 0.44, '#f5d08e', 8, 0.052 * op, 0.44);
  wcBlob(x, r, -R * 0.28, -R * 0.44, R * 0.42, R * 0.16, '#fff8e8', 7, 0.066 * op, 0.42);
  wcBlob(x, r, R * 0.14, -R * 0.64, R * 0.46, R * 0.15, '#fffaf0', 7, 0.060 * op, 0.44);
  wcBlob(x, r, -R * 0.58, -R * 0.22, R * 0.32, R * 0.12, '#fff5e4', 6, 0.050 * op, 0.42);

  // 4. Volumetric converging morning sunbeams (soft halo + core shafts)
  x.save();
  x.globalCompositeOperation = 'screen';
  const rays = [
    [-0.50, 0.085, 0.42, 0.96],
    [-0.33, 0.125, 0.58, 1.08],
    [-0.17, 0.072, 0.46, 0.98],
    [-0.04, 0.132, 0.62, 1.10],
    [0.10, 0.082, 0.48, 0.96],
    [0.24, 0.102, 0.38, 0.84],
  ];
  const rSrcX = R * 0.44, rSrcY = -R * 1.42;
  const bRay = clamp(pxR * 0.014, 1.4, 9.5);
  const bCore = clamp(pxR * 0.005, 0.7, 3.8);
  for (const [ang, spread, str, lenF] of rays) {
    const a1 = Math.PI * 0.5 + ang - spread * 0.5;
    const a2 = Math.PI * 0.5 + ang + spread * 0.5;
    const d0 = R * 0.22, d1 = R * 2.35 * lenF;
    const x10 = rSrcX + Math.cos(a1) * d0, y10 = rSrcY + Math.sin(a1) * d0;
    const x20 = rSrcX + Math.cos(a2) * d0, y20 = rSrcY + Math.sin(a2) * d0;
    const x11 = rSrcX + Math.cos(a1) * d1, y11 = rSrcY + Math.sin(a1) * d1;
    const x21 = rSrcX + Math.cos(a2) * d1, y21 = rSrcY + Math.sin(a2) * d1;

    x.save();
    x.filter = `blur(${bRay.toFixed(1)}px)`;
    const lg = x.createLinearGradient((x10 + x20) * 0.5, (y10 + y20) * 0.5, (x11 + x21) * 0.5, (y11 + y21) * 0.5);
    lg.addColorStop(0, `rgba(255,252,226,${(str * 0.62).toFixed(3)})`);
    lg.addColorStop(0.45, `rgba(255,242,196,${(str * 0.34).toFixed(3)})`);
    lg.addColorStop(1, 'rgba(255,236,184,0)');
    x.fillStyle = lg;
    x.beginPath(); x.moveTo(x10, y10); x.lineTo(x20, y20); x.lineTo(x21, y21); x.lineTo(x11, y11); x.closePath(); x.fill();
    x.restore();

    x.save();
    x.filter = `blur(${bCore.toFixed(1)}px)`;
    const ca = (a1 + a2) * 0.5, cs = spread * 0.18;
    const cx10 = rSrcX + Math.cos(ca - cs) * d0, cy10 = rSrcY + Math.sin(ca - cs) * d0;
    const cx20 = rSrcX + Math.cos(ca + cs) * d0, cy20 = rSrcY + Math.sin(ca + cs) * d0;
    const cx11 = rSrcX + Math.cos(ca - cs) * (d1 * 0.85), cy11 = rSrcY + Math.sin(ca - cs) * (d1 * 0.85);
    const cx21 = rSrcX + Math.cos(ca + cs) * (d1 * 0.85), cy21 = rSrcY + Math.sin(ca + cs) * (d1 * 0.85);
    const lg2 = x.createLinearGradient((cx10 + cx20) * 0.5, (cy10 + cy20) * 0.5, (cx11 + cx21) * 0.5, (cy11 + cy21) * 0.5);
    lg2.addColorStop(0, `rgba(255,254,238,${(str * 0.52).toFixed(3)})`);
    lg2.addColorStop(0.55, `rgba(255,244,204,${(str * 0.16).toFixed(3)})`);
    lg2.addColorStop(1, 'rgba(255,240,190,0)');
    x.fillStyle = lg2;
    x.beginPath(); x.moveTo(cx10, cy10); x.lineTo(cx20, cy20); x.lineTo(cx21, cy21); x.lineTo(cx11, cy11); x.closePath(); x.fill();
    x.restore();
  }
  x.restore();

  // 5. Three sculpted rolling watercolor hills (midground locked to exact gardenHillY horizon)
  const ridgeBlur = clamp(pxR * 0.009, 1.2, 6);
  drawMeadowRidge(
    x, r, R,
    (px) => (0.09 + Math.sin(px / R * 1.8 - 0.7) * 0.068 + Math.cos(px / R * 3.6) * 0.020) * R,
    '#b2c8b6', '#9bb5a3', '#fbf1d4', 0.44, ridgeBlur * 1.3,
  );
  drawMeadowRidge(
    x, r, R,
    (px) => gardenHillY(px / R) * R,
    '#9db886', '#7e9b6b', '#f8e69a', 0.54, ridgeBlur,
  );
  drawMeadowRidge(
    x, r, R,
    (px) => (gardenHillY(px / R) + 0.34 + Math.sin(px / R * 2.5 + 1.4) * 0.04) * R,
    '#829f6a', '#648254', '#e2e89c', 0.30, ridgeBlur,
  );

  // 6. Sun-dappled watercolor pools on meadow slope
  wcBlob(x, r, R * 0.24, R * 0.44, R * 0.58, R * 0.26, '#cde088', 7, 0.054 * op, 0.42);
  wcBlob(x, r, -R * 0.44, R * 0.62, R * 0.52, R * 0.28, '#54754c', 7, 0.054 * op, 0.40);
  wcBlob(x, r, R * 0.05, R * 0.84, R * 0.64, R * 0.28, '#4a6b44', 6, 0.048 * op, 0.40);

  // 7. Flank ferns, feathered reeds, meadow grass sweep, and distant cream flecks
  for (const [bx, hF, arch] of [[-0.74, 0.36, 0.48], [-0.62, 0.42, 0.34], [0.64, 0.40, -0.38], [0.76, 0.32, -0.48]]) {
    drawArchedFern(x, bx * R, (gardenHillY(bx) + 0.22) * R, R * hF, arch, '#55784e', '#adc47c', 0.44);
  }
  for (const [bx, hF, lean] of [[-0.56, 0.28, 0.28], [-0.44, 0.23, 0.18], [0.48, 0.26, -0.22], [0.60, 0.30, -0.30]]) {
    drawGracefulReed(x, bx * R, (gardenHillY(bx) + 0.08) * R, R * hF, lean, '#6c885c', '#e5d89e', 0.46);
  }
  x.save();
  x.lineCap = 'round';
  for (let i = 0; i < 110; i++) {
    const gx = r.U(-R * 0.85, R * 0.85);
    const gy = gardenHillY(gx / R) * R + r.U(0.02, 0.56) * R;
    const gh = R * r.U(0.028, 0.068);
    const lean = r.U(-0.38, 0.42) * gh;
    x.strokeStyle = rgba(i % 3 === 0 ? '#bdd07e' : i % 2 ? '#688a58' : '#4e6f46', r.U(0.24, 0.50));
    x.lineWidth = Math.max(0.7, R * r.U(0.0022, 0.0044));
    x.beginPath(); x.moveTo(gx, gy); x.quadraticCurveTo(gx + lean * 0.4, gy - gh * 0.55, gx + lean, gy - gh); x.stroke();
  }
  for (let i = 0; i < 36; i++) {
    const wx = r.U(-R * 0.78, R * 0.78);
    const wy = gardenHillY(wx / R) * R + r.U(0.04, 0.52) * R;
    x.fillStyle = `rgba(255,252,232,${r.U(0.28, 0.62).toFixed(3)})`;
    x.beginPath(); x.arc(wx, wy, Math.max(0.8, R * r.U(0.0028, 0.0055)), 0, TAU); x.fill();
  }
  x.restore();

  // 8. Sunlit golden pollen bokeh and beam motes
  x.save();
  x.globalCompositeOperation = 'screen';
  for (let i = 0; i < 20; i++) {
    const px0 = r.U(-R * 0.82, R * 0.88), py0 = r.U(-R * 0.88, R * 0.52), br = R * r.U(0.024, 0.062);
    const bg = x.createRadialGradient(px0, py0, 0, px0, py0, br);
    bg.addColorStop(0, `rgba(255,248,210,${r.U(0.09, 0.17).toFixed(3)})`);
    bg.addColorStop(1, 'rgba(255,248,210,0)');
    x.fillStyle = bg;
    x.beginPath(); x.arc(px0, py0, br, 0, TAU); x.fill();
  }
  for (let i = 0; i < 165; i++) {
    const inBeam = i < 85;
    const px0 = inBeam ? R * 0.14 + r.G() * R * 0.36 : r.U(-R * 0.92, R * 0.92);
    const py0 = inBeam ? -R * 0.25 + r.G() * R * 0.44 : r.U(-R * 0.92, R * 0.72);
    const br = Math.max(0.65, R * r.U(0.0015, inBeam ? 0.0048 : 0.0032));
    x.fillStyle = `rgba(255,250,218,${r.U(inBeam ? 0.36 : 0.14, inBeam ? 0.86 : 0.46).toFixed(3)})`;
    x.beginPath(); x.arc(px0, py0, br, 0, TAU); x.fill();
  }
  x.restore();

  // 9. Fine watercolor paper granulation
  const grainSz = Math.max(1.2, R * 0.0028);
  for (let i = 0; i < 720; i++) {
    x.fillStyle = r.R() < 0.5
      ? `rgba(74,64,46,${r.U(0.018, 0.052).toFixed(3)})`
      : `rgba(255,252,240,${r.U(0.025, 0.065).toFixed(3)})`;
    x.fillRect(r.U(-R * 1.1, R * 1.1), r.U(-R * 1.1, R * 1.1), grainSz, grainSz);
  }
}

const seedSprites = new Map();
function getDandelionSprite(variant, driftDir) {
  const k = `${variant}:${driftDir}`;
  let sp = seedSprites.get(k);
  if (sp) return sp;
  const S = 72, half = S * 0.5, rk = 18;
  sp = mkCanvas(S, S);
  drawFeatheryDandelionSeed(sp.getContext('2d'), half, half, rk, 0, 1, 1009 + variant * 131, driftDir);
  sp.rk = rk;
  seedSprites.set(k, sp);
  return sp;
}

const seedMetaCache = new Map();
const fgGrassCache = new Map();

export function drawGardenSkyAmbiance(ctx, cx, cy, R, w2, t, key, seeds) {
  if (!seeds || !seeds.length) return;
  const baseKey = String(key || 'garden');
  const cacheKey = `${baseKey}:${seeds.length}`;
  let meta = seedMetaCache.get(cacheKey);
  if (!meta) {
    const v = clusterAnimVariation(baseKey);
    const items = seeds.map((_, i) => {
      const seedId = hashStr(`${baseKey}:dand:${i}`);
      const sr = rngf(seedId + 101);
      return {
        fx: sr.U(0.16, 0.28) * v.animSpeed, px: sr.U(0, TAU), ax: sr.U(0.010, 0.020) * v.driftDir,
        fy: sr.U(0.12, 0.24) * v.animSpeed, py: sr.U(0, TAU), ay: sr.U(0.008, 0.016),
        rkF: sr.U(0.020, 0.038), rot0: sr.U(-0.38, 0.38), rf: sr.U(0.26, 0.44) * v.animSpeed,
        alphaBase: clamp(sr.U(0.56, 0.94) * v.glowScale, 0.42, 1.0),
        variant: i % 3,
      };
    });
    meta = { v, items };
    if (seedMetaCache.size > 64) seedMetaCache.delete(seedMetaCache.keys().next().value);
    seedMetaCache.set(cacheKey, meta);
  }
  const { v, items } = meta;
  ctx.save();
  for (let i = 0; i < seeds.length; i++) {
    const q = seeds[i], m = items[i];
    const px = cx + q[0] + Math.sin(t * m.fx + m.px) * R * m.ax;
    const py = cy + q[1] + Math.cos(t * m.fy + m.py) * R * m.ay;
    const sp = getDandelionSprite(m.variant, v.driftDir);
    const sc = (R * m.rkF) / sp.rk;
    const rot = m.rot0 + Math.sin(t * m.rf + i * 1.3 + v.phase) * 0.09;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.globalAlpha = m.alphaBase * w2;
    const drawS = sp.width * sc;
    ctx.drawImage(sp, -drawS * 0.5, -drawS * 0.5, drawS, drawS);
    ctx.restore();
  }
  ctx.restore();
}

// Blended F1+F2 moss ground trail: airy stepping tufts, clovers & dew over a whisper-light watercolor shadow wash.
export function drawGardenMossTrail(ctx, x1, y1, x2, y2, cc, ck, R, w2, t, hid, importance = 0.68) {
  const dx = x2 - x1, dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  if (dist < 4) return;
  const seed = Math.round((hid || 0) * 100000) ^ (Math.round(dist) * 31);
  const r = rngf(seed >>> 0);
  const sag = Math.min(R * 0.13, Math.max(R * 0.032, dist * 0.15));
  const wobble = r.U(-0.28, 0.28) * sag;
  const c1x = x1 + dx * 0.30 + wobble;
  const c1y = y1 + dy * 0.30 + sag * 0.72 + R * 0.010;
  const c2x = x1 + dx * 0.70 - wobble * 0.65;
  const c2y = y1 + dy * 0.70 + sag * 0.62 + R * 0.010;

  const pt = (f) => {
    const u = 1 - f;
    return [
      u * u * u * x1 + 3 * u * u * f * c1x + 3 * u * f * f * c2x + f * f * f * x2,
      u * u * u * y1 + 3 * u * u * f * c1y + 3 * u * f * f * c2y + f * f * f * y2,
    ];
  };
  const tan = (f) => {
    const u = 1 - f;
    const tx = 3 * u * u * (c1x - x1) + 6 * u * f * (c2x - c1x) + 3 * f * f * (x2 - c2x);
    const ty = 3 * u * u * (c1y - y1) + 6 * u * f * (c2y - c1y) + 3 * f * f * (y2 - c2y);
    const l = Math.hypot(tx, ty) || 1;
    return [tx / l, ty / l];
  };

  const alpha = clamp(w2 * (0.70 + importance * 0.30), 0, 1);
  const steps = Math.max(11, Math.min(36, Math.round(dist / (R * 0.052))));

  ctx.save();
  // F2: whisper-light continuous watercolor ground wash (no rope edge)
  ctx.lineCap = 'round';
  ctx.strokeStyle = rgba('#3b522e', 0.08 * alpha);
  ctx.lineWidth = R * 0.024;
  ctx.beginPath();
  for (let i = 0; i <= 28; i++) {
    const [x, y] = pt(i / 28);
    i ? ctx.lineTo(x, y + R * 0.003) : ctx.moveTo(x, y + R * 0.003);
  }
  ctx.stroke();

  // F1: soft radial soil blooms beneath stepping patches (zoom-safe)
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const [bx, by] = pt(f);
    const rad = R * (0.042 - 0.013 * f);
    const g = ctx.createRadialGradient(bx, by + rad * 0.12, 0, bx, by + rad * 0.12, rad);
    g.addColorStop(0, rgba('#3b522e', 0.09 * alpha));
    g.addColorStop(1, 'rgba(59,82,46,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(bx, by + rad * 0.12, rad * 1.15, rad * 0.56, 0, 0, TAU);
    ctx.fill();
  }

  // Balanced moss tufts, 3-leaf clovers & shimmering cream dew specks
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const [bx, by] = pt(f);
    const [tx, ty] = tan(f);
    const off = r.U(-1, 1) * R * 0.012 * Math.sin(Math.PI * f);
    const px = bx - ty * off, py = by + tx * off;
    const sz = R * (0.0155 - 0.0045 * f) * r.U(0.78, 1.22) * (0.90 + importance * 0.14);

    ctx.fillStyle = rgba(i % 2 === 0 ? '#4b6c39' : '#658949', 0.43 * alpha);
    ctx.beginPath();
    ctx.ellipse(px, py + sz * 0.21, sz * 1.40, sz * 0.61, r.U(-0.24, 0.24), 0, TAU);
    ctx.fill();

    if (i % 2 === 1) {
      for (let k = 0; k < 3; k++) {
        const ang = -Math.PI / 2 + (k - 1) * 0.9 + r.U(-0.2, 0.2);
        const lx = px + Math.cos(ang) * sz * 0.70;
        const ly = py + Math.sin(ang) * sz * 0.42 - sz * 0.10;
        ctx.fillStyle = rgba(k === 1 ? '#92b660' : '#557b40', 0.69 * alpha);
        ctx.beginPath();
        ctx.ellipse(lx, ly, sz * 0.38, sz * 0.27, ang, 0, TAU);
        ctx.fill();
      }
    } else {
      const shimmer = 0.88 + 0.12 * Math.sin(t * 0.9 + (hid || 0) * 8 + i * 1.4);
      ctx.fillStyle = rgba('#f8f3d4', 0.77 * alpha * shimmer);
      ctx.beginPath();
      ctx.arc(px + r.U(-sz * 0.35, sz * 0.35), py - sz * 0.14, Math.max(0.9, sz * 0.20), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawGardenForeground(ctx, cx, cy, R, w2, t, key) {
  const k = String(key || 'garden');
  let blades = fgGrassCache.get(k);
  if (!blades) {
    const r = rngf(hashStr(k) + 888);
    blades = [];
    for (let i = 0; i < 40; i++) {
      const gyN = r.U(0.56, 0.86);
      const maxW = Math.sqrt(Math.max(0.05, 0.82 - gyN * gyN * 0.92)) * 0.82;
      blades.push({
        gxN: r.U(-maxW, maxW),
        gyN,
        ghN: r.U(0.08, 0.18),
        lean0: r.U(-0.30, 0.30),
        col: i % 3 === 0 ? '#8eb064' : i % 2 ? '#4d7044' : '#3d5e38',
        lwN: r.U(0.0030, 0.0062),
      });
    }
    if (fgGrassCache.size > 64) fgGrassCache.delete(fgGrassCache.keys().next().value);
    fgGrassCache.set(k, blades);
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = 'round';
  for (let i = 0; i < blades.length; i++) {
    const b = blades[i];
    const gx = b.gxN * R, gy = b.gyN * R, gh = b.ghN * R;
    const lean = (b.lean0 + Math.sin(t * 0.65 + i * 0.7) * 0.05) * gh;
    ctx.strokeStyle = rgba(b.col, 0.58 * w2);
    ctx.lineWidth = Math.max(1.1, R * b.lwN);
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.quadraticCurveTo(gx + lean * 0.45, gy - gh * 0.56, gx + lean, gy - gh);
    ctx.stroke();
  }
  ctx.restore();

  // Soft sunlit foreground veil (Garden's daylight counterpart to drawReefForegroundRays)
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const pulse = 0.92 + 0.08 * Math.sin(t * 0.45);
  const beam = ctx.createRadialGradient(cx + R * 0.28, cy - R * 0.44, R * 0.04, cx + R * 0.16, cy - R * 0.14, R * 0.90);
  beam.addColorStop(0, `rgba(255,250,218,${(0.19 * w2 * pulse).toFixed(3)})`);
  beam.addColorStop(0.52, `rgba(252,238,186,${(0.072 * w2 * pulse).toFixed(3)})`);
  beam.addColorStop(1, 'rgba(252,238,186,0)');
  ctx.fillStyle = beam;
  ctx.beginPath(); ctx.arc(cx + R * 0.16, cy - R * 0.14, R * 0.90, 0, TAU); ctx.fill();
  ctx.restore();
}

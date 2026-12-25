// Jardín: cielo de hora dorada, tres colinas y dientes de león. Cada agente es una mata en flor y un sendero de musgo la une a sus hilos.
import { gardenHillY, gardenStemHeightFactor, sampleDist, solveGardenItems } from './item-layout.js';
import { FLORA_META, drawSpeciesHead, drawBaseLeaf } from './flora.js';
import { TAU, clamp, lerp, sstep, hexLum, rgba, mix, hashStr, rngf, mkCanvas, wc, wcBlob as bloom, stamp, softly, lightShaft, clusterVariation } from './math-art.js';
import { GARDEN_COLOR, ITEM_OPACITY } from '../../shared/palette.js';

const MEADOW = [0.035, 0.045, 0.34, 0.26, 0.14];
const wcBlob = (x, r, cx, cy, rx, ry, col, layers, alpha, ir) => bloom(x, r, cx, cy, rx, ry, col, layers, alpha, ir, MEADOW);

// feather: cuánto se funde la cresta con lo de detrás, en píxeles
function drawMeadowRidge(x, r, R, yFn, colTop, colBot, rimCol, rimAlpha, blurPx, feather) {
  x.save();
  const xMin = -R * 1.65, xMax = R * 1.65, yMax = R * 1.65;
  const pts = [];
  const step = Math.max(4, R * 0.03);
  for (let px = xMin; px <= xMax; px += step) pts.push([px, yFn(px) + r.G() * R * 0.0022]);
  const rg = x.createLinearGradient(0, yFn(0) - R * 0.08, 0, yFn(0) + R * 0.85);
  rg.addColorStop(0, colTop);
  rg.addColorStop(1, colBot);
  // los mismos puntos ya sorteados: el fundido no cambia la forma
  softly(x, feather, (g) => {
    g.fillStyle = rg;
    g.beginPath();
    g.moveTo(xMin, yMax);
    pts.forEach((p) => g.lineTo(p[0], p[1]));
    g.lineTo(xMax, yMax);
    g.closePath();
    g.fill();
  });

  if (rimCol && rimAlpha > 0) {
    const lg = x.createLinearGradient(-R * 0.9, 0, R * 0.9, 0);
    lg.addColorStop(0, rgba(rimCol, rimAlpha * 0.16));
    lg.addColorStop(0.55, rgba(rimCol, rimAlpha));
    lg.addColorStop(0.85, rgba(rimCol, rimAlpha * 0.72));
    lg.addColorStop(1, rgba(rimCol, 0));
    softly(x, blurPx, (g) => {
      g.strokeStyle = lg;
      g.lineWidth = Math.max(1.8, R * 0.014);
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.stroke();
    });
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

const SEED_KINDS = [drawDandelionGossamer, drawDandelionGoldenSilk, drawDandelionCuppedBell];
const SEED_RK = 18, SEED_BOX = SEED_RK * 4;
function paintSeed(x, kind, windDir) {
  const r = rngf(1009 + kind * 131);
  x.lineCap = 'round';
  SEED_KINDS[kind](x, r, SEED_RK, 1, windDir);
}

function* paintStain(x, r, R, size, op, q) {
  const pxR = R * q;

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

  yield;
  // 3. Soft sky pigment blooms and sunlit cumulus wisps
  wcBlob(x, r, -R * 0.48, -R * 0.58, R * 0.62, R * 0.42, '#82b1be', 9, 0.044 * op, 0.45);
  wcBlob(x, r, -R * 0.50, -R * 0.06, R * 0.54, R * 0.34, '#e6b8a6', 8, 0.043 * op, 0.45);
  wcBlob(x, r, R * 0.46, -R * 0.34, R * 0.58, R * 0.44, '#f5d08e', 8, 0.052 * op, 0.44);
  wcBlob(x, r, -R * 0.28, -R * 0.44, R * 0.42, R * 0.16, '#fff8e8', 7, 0.066 * op, 0.42);
  wcBlob(x, r, R * 0.14, -R * 0.64, R * 0.46, R * 0.15, '#fffaf0', 7, 0.060 * op, 0.44);
  wcBlob(x, r, -R * 0.58, -R * 0.22, R * 0.32, R * 0.12, '#fff5e4', 6, 0.050 * op, 0.42);

  yield;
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
    const d0 = R * 0.22, d1 = R * 2.35 * lenF;
    lightShaft(x, rSrcX, rSrcY, ang, spread, d0, d1, bRay, [
      [0, `rgba(255,252,226,${(str * 0.62).toFixed(3)})`],
      [0.45, `rgba(255,242,196,${(str * 0.34).toFixed(3)})`],
      [1, 'rgba(255,236,184,0)'],
    ]);
    lightShaft(x, rSrcX, rSrcY, ang, spread * 0.36, d0, d1 * 0.85, bCore, [
      [0, `rgba(255,254,238,${(str * 0.52).toFixed(3)})`],
      [0.55, `rgba(255,244,204,${(str * 0.16).toFixed(3)})`],
      [1, 'rgba(255,240,190,0)'],
    ]);
  }
  x.restore();

  yield;
  // 5. Three sculpted rolling watercolor hills (midground locked to exact gardenHillY horizon)
  const ridgeBlur = clamp(pxR * 0.009, 1.2, 6);
  drawMeadowRidge(
    x, r, R,
    (px) => (0.09 + Math.sin(px / R * 1.8 - 0.7) * 0.068 + Math.cos(px / R * 3.6) * 0.020) * R,
    '#b2c8b6', '#9bb5a3', '#fbf1d4', 0.44, ridgeBlur * 1.3, pxR * 0.035,
  );
  drawMeadowRidge(
    x, r, R,
    (px) => gardenHillY(px / R) * R,
    '#9db886', '#7e9b6b', '#f8e69a', 0.54, ridgeBlur, pxR * 0.014,
  );
  drawMeadowRidge(
    x, r, R,
    (px) => (gardenHillY(px / R) + 0.34 + Math.sin(px / R * 2.5 + 1.4) * 0.04) * R,
    '#829f6a', '#648254', '#e2e89c', 0.30, ridgeBlur, pxR * 0.01,
  );

  yield;
  // 6. Sun-dappled watercolor pools on meadow slope
  wcBlob(x, r, R * 0.24, R * 0.44, R * 0.58, R * 0.26, '#cde088', 7, 0.054 * op, 0.42);
  wcBlob(x, r, -R * 0.44, R * 0.62, R * 0.52, R * 0.28, '#54754c', 7, 0.054 * op, 0.40);
  wcBlob(x, r, R * 0.05, R * 0.84, R * 0.64, R * 0.28, '#4a6b44', 6, 0.048 * op, 0.40);

  yield;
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

  yield;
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

  yield;
  // 9. Fine watercolor paper granulation
  const grainSz = Math.max(1.2, R * 0.0028);
  for (let i = 0; i < 720; i++) {
    x.fillStyle = r.R() < 0.5
      ? `rgba(74,64,46,${r.U(0.018, 0.052).toFixed(3)})`
      : `rgba(255,252,240,${r.U(0.025, 0.065).toFixed(3)})`;
    x.fillRect(r.U(-R * 1.1, R * 1.1), r.U(-R * 1.1, R * 1.1), grainSz, grainSz);
  }
}

/* ───────── semillas de diente de león ─────────
   Todo en radios de la mancha. Cada semilla cae lo más lejos posible de las demás: reparto parejo, sin grupos ni huecos. */

const SEED_R = 0.021, SEED_ROOM = 0.084; // radio de una semilla y cielo que le toca a cada una
function seedsOf(c) {
  const grown = c.items.reduce((n, e) => n + growthStep(e), 0);
  if (c.sky && c.sky.meadow === c.meadow && c.sky.grown === grown) return c.sky;
  const pad = SEED_R * 1.15 + 0.012, edge = SEED_R * 2.3 + 0.02 + 0.019, top = c.profile.minTopY + SEED_R * 8; // arriba va el nombre
  const flora = c.items.map((e) => { const [hw, h] = reachOf(e, c.Rt); return [e.lg[0], e.lg[1] - h / 2, hw * 0.92 + pad, h * 0.46 + pad]; });
  const free = (x, y) => y > top && y < gardenHillY(x) - SEED_R * 2.2 && sampleDist(c.edt, x, y) >= edge
    && flora.every(([fx, fy, rx, ry]) => ((x - fx) / rx) ** 2 + ((y - fy) / ry) ** 2 >= 1);
  const CELL = 3 / 96, cells = [];
  for (let y = -1.5; y < 1.5; y += CELL) for (let x = -1.5; x < 1.5; x += CELL) if (free(x, y)) cells.push([x, y]);
  const v = clusterVariation(c.seed), r = rngf(hashStr(c.seed)), n = Math.min(22, Math.round(cells.length * CELL * CELL / SEED_ROOM)), seeds = [];
  for (let k = 0; k < n; k++) {
    let best = null, far = SEED_R * 5;
    for (let i = 0; i < 24; i++) {
      const [cx, cy] = cells[Math.floor(r.R() * cells.length)], x = cx + (r.R() - 0.5) * CELL, y = cy + (r.R() - 0.5) * CELL;
      if (!free(x, y)) continue;
      const d = Math.min(9, ...seeds.map((s) => Math.hypot(s.x - x, s.y - y)));
      if (d > far) { far = d; best = [x, y]; }
    }
    if (!best) continue;
    const q = rngf(hashStr(`${c.seed}:dand:${k}`) + 101);
    seeds.push({
      x: best[0], y: best[1], kind: k % 3,
      fx: q.U(0.16, 0.28) * v.animSpeed, px: q.U(0, TAU), ax: q.U(0.010, 0.020) * v.driftDir,
      fy: q.U(0.12, 0.24) * v.animSpeed, py: q.U(0, TAU), ay: q.U(0.008, 0.016),
      size: q.U(0.020, 0.038), turn: q.U(-0.38, 0.38), sway: q.U(0.26, 0.44) * v.animSpeed, alpha: clamp(q.U(0.56, 0.94) * v.glowScale, 0.42, 1),
    });
  }
  return (c.sky = { meadow: c.meadow, grown, seeds, before: c.sky?.seeds, born: null });
}
function drawSeeds({ ctx, t, sprite }, c) {
  const sky = seedsOf(c), v = clusterVariation(c.seed);
  sky.born ??= t;
  const shown = sstep(clamp((t - sky.born) / 1.6, 0, 1)); // si cambia el reparto, unas se van mientras llegan las otras
  if (shown === 1) sky.before = null;
  const draw = (m, i, alpha) => {
    const scale = c.R * m.size / SEED_RK, s = sprite(`garden:seed:${m.kind}:${v.driftDir}`, SEED_BOX, SEED_BOX, (x) => paintSeed(x, m.kind, v.driftDir), 16, scale);
    if (s) stamp(ctx, s, c.x + (m.x + Math.sin(t * m.fx + m.px) * m.ax) * c.R, c.y + (m.y + Math.cos(t * m.fy + m.py) * m.ay) * c.R, m.alpha * alpha, scale, m.turn + Math.sin(t * m.sway + i * 1.3 + v.phase) * 0.09);
  };
  sky.before?.forEach((m, i) => draw(m, i, 1 - shown));
  sky.seeds.forEach((m, i) => draw(m, i, shown));
}

/* ───────── sendero de musgo: matas sueltas, tréboles y rocío sobre una sombra muy leve ───────── */

function paintMoss(x, dx, dy, R, seed) {
  const dist = Math.hypot(dx, dy), r = rngf(seed), sag = clamp(dist * 0.15, R * 0.032, R * 0.13), wobble = r.U(-0.28, 0.28) * sag;
  const x1 = -dx / 2, y1 = -dy / 2, x2 = dx / 2, y2 = dy / 2;
  const c1x = x1 + dx * 0.30 + wobble, c1y = y1 + dy * 0.30 + sag * 0.72 + R * 0.010, c2x = x1 + dx * 0.70 - wobble * 0.65, c2y = y1 + dy * 0.70 + sag * 0.62 + R * 0.010;
  const at = (f) => {
    const u = 1 - f, a = u * u * u, b = 3 * u * u * f, c = 3 * u * f * f, d = f * f * f;
    return [a * x1 + b * c1x + c * c2x + d * x2, a * y1 + b * c1y + c * c2y + d * y2];
  };
  const along = (f) => {
    const u = 1 - f, tx = u * u * (c1x - x1) + 2 * u * f * (c2x - c1x) + f * f * (x2 - c2x), ty = u * u * (c1y - y1) + 2 * u * f * (c2y - c1y) + f * f * (y2 - c2y), l = Math.hypot(tx, ty) || 1;
    return [tx / l, ty / l];
  };
  const blot = (cx, cy, rx, ry, rot, style) => { x.fillStyle = style; x.beginPath(); x.ellipse(cx, cy, rx, ry, rot, 0, TAU); x.fill(); };
  const steps = clamp(Math.round(dist / (R * 0.052)), 11, 36);
  x.lineCap = 'round'; x.strokeStyle = rgba('#3b522e', 0.08); x.lineWidth = R * 0.024;
  x.beginPath();
  for (let i = 0; i <= 28; i++) { const [px, py] = at(i / 28); if (i) x.lineTo(px, py + R * 0.003); else x.moveTo(px, py + R * 0.003); }
  x.stroke();
  for (let i = 0; i <= steps; i++) {
    const f = i / steps, [bx, by] = at(f), rad = R * (0.042 - 0.013 * f), g = x.createRadialGradient(bx, by + rad * 0.12, 0, bx, by + rad * 0.12, rad);
    g.addColorStop(0, rgba('#3b522e', 0.09)); g.addColorStop(1, 'rgba(59,82,46,0)');
    blot(bx, by + rad * 0.12, rad * 1.15, rad * 0.56, 0, g);
  }
  for (let i = 1; i < steps; i++) {
    const f = i / steps, [bx, by] = at(f), [tx, ty] = along(f), off = r.U(-1, 1) * R * 0.012 * Math.sin(Math.PI * f);
    const px = bx - ty * off, py = by + tx * off, sz = R * (0.0155 - 0.0045 * f) * r.U(0.78, 1.22);
    blot(px, py + sz * 0.21, sz * 1.40, sz * 0.61, r.U(-0.24, 0.24), rgba(i % 2 ? '#658949' : '#4b6c39', 0.43));
    if (i % 2) for (let k = 0; k < 3; k++) {
      const an = -Math.PI / 2 + (k - 1) * 0.9 + r.U(-0.2, 0.2);
      blot(px + Math.cos(an) * sz * 0.70, py + Math.sin(an) * sz * 0.42 - sz * 0.10, sz * 0.38, sz * 0.27, an, rgba(k === 1 ? '#92b660' : '#557b40', 0.69));
    } else { const d = Math.max(0.9, sz * 0.20); blot(px + r.U(-sz * 0.35, sz * 0.35), py - sz * 0.14, d, d, 0, rgba('#f8f3d4', 0.72)); }
  }
}
function drawMoss({ ctx, sprite }, x1, y1, x2, y2, e, importance) {
  const { R, Rt } = e.cluster, k = Rt / R, dx = Math.round((x2 - x1) * k / 4) * 4, dy = Math.round((y2 - y1) * k / 4) * 4;
  if (Math.hypot(dx, dy) < 8) return;
  const pad = Rt * 0.2, seed = Math.round(e.hid * 1e5);
  const s = sprite(`garden:moss:${seed}:${dx}:${dy}:${Rt}`, Math.abs(dx) + pad, Math.abs(dy) + pad * 1.6, (x) => paintMoss(x, dx, dy, Rt, seed), 1.6, R / Rt);
  if (s) stamp(ctx, s, (x1 + x2) / 2, (y1 + y2) / 2, 0.86 + 0.14 * importance, R / Rt);
}

/* ───────── mata ───────── */

const ITEM_SCALE = 1.28, U0 = 192; // hojas y flores se pintan a tamaño de agente y luego se escalan
const HEAD_BOX = U0 * 4.4;

// Lo que distingue a cada mata: tallos, hojas y briznas, en unidades de su tamaño
function plantOf(e) {
  const { Rt } = e.cluster, was = e.plant;
  if (was && was.species === e.species && was.lg === e.lg && was.Rt === Rt) return was;
  const h = hashStr(e.id), n = FLORA_META[e.species].stemCounts[Math.min(3, e.level)], gap = e.species === 'iris' ? 0.68 : 0.72, wide = 1.2 + n * 0.42;
  const stems = Array.from({ length: n }, (_, k) => {
    const r = rngf(h + 40 + k), off = (k - (n - 1) / 2) * gap + r.G() * 0.1, tall = 0.76 + 0.40 * r.R(), turns = [0.42 + r.R() * 0.2, 0.72 + r.R() * 0.2];
    return {
      off, tall, turns, open: 0.85 + 0.25 * r.R(), side: k % 2 ? 1 : -1, leaf: (h + k) % 4, head: (h + k) % 3, solid: e.species !== 'cosmos' || k % 2 === 0,
      pairs: [0, 1, 2].map((p) => { const q = rngf(h + 95 + k * 11 + p); return [-q.U(0.68, 1.08), q.U(0.68, 1.08)]; }),
    };
  });
  const r = rngf(h + 501);
  const blades = Array.from({ length: 6 }, (_, i) => ({ x: (i / 5 - 0.5) * wide * 1.12 + r.G() * 0.14, h: r.U(0.50, 1.05), lean: r.U(-0.42, 0.42) }));
  for (const s of stems) s.top = roofOf(e, s);
  return (e.plant = { species: e.species, lg: e.lg, Rt, stems, blades, wide });
}
const nearness = (e) => lerp(0.88, 1.05, clamp(0.32 + (e.lg[1] - gardenHillY(e.lg[0])) * 1.12, 0.32, 1));
const stemHeight = (e, s, g) => Math.min(s.top, gardenStemHeightFactor(g, FLORA_META[e.species].heightMul) * s.tall * nearness(e));
// Hasta dónde puede subir un tallo sin que su flor asome fuera de la mancha
const CROWN = [[0, -1], [-0.7, -0.7], [0.7, -0.7], [-1, 0], [1, 0]];
function roofOf(e, s) {
  const { edt, Rt } = e.cluster, u = e.u * ITEM_SCALE / Rt, f = s.open * nearness(e), [bx, by, hw, hh] = headBox(e.species, s.head, s.solid).map((v) => v * f);
  const full = gardenStemHeightFactor(1, FLORA_META[e.species].heightMul) * s.tall * nearness(e), x = e.lg[0] + (s.off * 1.3 + bx) * u;
  let k = 1;
  for (; k > 0.4; k -= 0.04) {
    const y = e.lg[1] - (full * k - by * 0.86) * u;
    if (CROWN.every(([dx, dy]) => sampleDist(edt, x + dx * hw * u, y + dy * hh * 0.86 * u) > 0)) break;
  }
  return full * k;
}
// Sitio que llega a ocupar, en radios de la mancha: medio ancho y alto. Crece a saltos para que el cielo no baile
const growthStep = (e) => Math.ceil(e.g * 4);
function reachOf(e, Rt) {
  const u = e.u * ITEM_SCALE / Rt, near = nearness(e);
  let hw = 0, top = 0;
  for (const s of plantOf(e).stems) {
    hw = Math.max(hw, Math.abs(s.off) * 1.3 + 0.12 + 2.2 * near * s.open);
    top = Math.max(top, stemHeight(e, s, growthStep(e) / 4) + 1.9 * near * s.open);
  }
  return [hw * u, top * u];
}
function paintHead(x, species, kind, solid, tint) {
  const r = rngf(900 + kind * 89 + (solid ? 0 : 17));
  if (hexLum(tint) > 0.78) wc(x, r, 0, 0, U0 * 1.22, '#8b9db4', { layers: 5, alpha: 0.055, ir: 0.26 });
  drawSpeciesHead(x, r, U0, species, { tint, solid });
}
// Lo que ocupa cada flor, para saber dónde se puede pulsar. Se mide una vez en un lienzo diminuto
const headBoxes = new Map();
function headBox(species, kind, solid) {
  const key = `${species}:${kind}:${solid}`;
  let b = headBoxes.get(key);
  if (b) return b;
  const N = 48, x = mkCanvas(N, N).getContext('2d', { willReadFrequently: true });
  x.scale(N / HEAD_BOX, N / HEAD_BOX); x.translate(HEAD_BOX / 2, HEAD_BOX / 2);
  paintHead(x, species, kind, solid, '#000000');
  const d = x.getImageData(0, 0, N, N).data;
  let x0 = N, x1 = 0, y0 = N, y1 = 0;
  for (let i = 0; i < N * N; i++) if (d[i * 4 + 3] >= 60) { const cx = i % N, cy = (i / N) | 0; x0 = Math.min(x0, cx); x1 = Math.max(x1, cx + 1); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy + 1); }
  const k = 4.4 / N;
  headBoxes.set(key, b = [((x0 + x1) / 2 - N / 2) * k, ((y0 + y1) / 2 - N / 2) * k, (x1 - x0) / 2 * k, (y1 - y0) / 2 * k]);
  return b;
}

function drawPlant(view, e, u, a) {
  const { ctx, t, px, sprite } = view, { x, y, g } = e, { stems, blades, wide } = plantOf(e), tint = GARDEN_COLOR[e.paint], k0 = u / U0;
  const open = (0.38 + 0.62 * e.bloom) * nearness(e);
  const leaves = [0, 1, 2, 3].map((v) => sprite(`garden:leaf:${v}`, U0 * 4.4, U0 * 1.6, (c) => drawBaseLeaf(c, rngf(700 + v * 37), U0), 1.4, k0));
  let ready = leaves.every(Boolean), tall = 0, x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  const drawn = stems.map((s, k) => {
    const H = u * stemHeight(e, s, g), off = s.off * u, sway = Math.sin(t * 0.7 + e.hid * 6 + k * 1.3) * u * 0.12, spread = off * 0.30, f = open * s.open;
    const bx = x + off, tx = bx + sway + spread, ty = y - H, box = headBox(e.species, s.head, s.solid);
    const head = sprite(`garden:head:${e.species}:${e.paint}:${s.head}:${s.solid}`, HEAD_BOX, HEAD_BOX, (c) => paintHead(c, e.species, s.head, s.solid, tint), 2.4, k0 * f);
    if (!head) ready = false;
    tall = Math.max(tall, H);
    x0 = Math.min(x0, off, tx - x + (box[0] - box[2]) * u * f); x1 = Math.max(x1, off, tx - x + (box[0] + box[2]) * u * f);
    y0 = Math.min(y0, ty - y + (box[1] - box[3]) * u * f * 0.86); y1 = Math.max(y1, ty - y + (box[1] + box[3]) * u * f * 0.86);
    return { s, H, bx, tx, ty, head, f, cx: bx + sway * 0.22 + spread * 0.24, cy: y - H * 0.55 };
  });
  e.hit = [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(u * 0.9, (x1 - x0) / 2), Math.max(u * 0.9, (y1 - y0) / 2)];
  if (!ready) return false;

  const shade = sprite('garden:shade', 2, 2, paintShade, 96, u * wide);
  if (shade) { ctx.save(); ctx.translate(x, y + u * 0.08); ctx.scale(1, 0.2); stamp(ctx, shade, 0, 0, a, u * wide); ctx.restore(); }
  ctx.save();
  ctx.globalAlpha = a;
  const leaf = (s, lx, ly, ang, sc) => {
    const w = leaves[s].w * k0 * sc, h = leaves[s].h * k0 * sc;
    ctx.save(); ctx.translate(lx, ly); ctx.rotate(ang - Math.PI / 2); ctx.drawImage(leaves[s], -w / 2, -h / 2, w, h); ctx.restore();
  };
  for (const { s, bx } of drawn) s.turns.forEach((turn, i) => leaf(s.leaf, bx, y, (i ? -s.side : s.side) * turn, 0.92 + 0.3 * g));
  drawStems(ctx, drawn, y, tall, Math.max(1.5, u * 0.062), a, px);
  for (const { s, H, bx, cx, cy, tx, ty } of drawn) {
    const n = H > u * 4.8 ? 3 : H > u * 2.9 ? 2 : 1;
    for (let p = 0; p < n; p++) {
      const f = n === 3 ? 0.26 + p * 0.22 : 0.36 + p * 0.24, m = 1 - f, lx = m * m * bx + 2 * m * f * cx + f * f * tx, ly = m * m * y + 2 * m * f * cy + f * f * ty;
      for (const ang of s.pairs[p]) leaf(s.leaf, lx, ly, ang, (0.58 - p * 0.12) * (0.9 + 0.2 * g));
    }
  }
  drawn.forEach(({ bx, tx, ty, H, head, f }, k) => {
    const w = head.w * k0 * f;
    ctx.save(); ctx.translate(tx, ty); ctx.rotate(((tx - bx) / Math.max(1, H)) * 0.28 + Math.sin(t * 0.8 + e.hid + k) * 0.05); ctx.scale(1, 0.86);
    ctx.drawImage(head, -w / 2, -w / 2, w, w);
    ctx.restore();
  });
  ctx.lineCap = 'round'; ctx.lineWidth = Math.max(0.9, u * 0.034); ctx.globalAlpha = 0.68 * a;
  ['#4f7846', '#7ea460'].forEach((col, odd) => {
    ctx.strokeStyle = col; ctx.beginPath();
    blades.forEach((b, i) => {
      if (i % 2 !== odd) return;
      const gx = x + b.x * u, gh = b.h * u, lean = (b.lean + Math.sin(t * 0.75 + e.hid * 5 + i) * 0.08) * gh;
      ctx.moveTo(gx, y + u * 0.06); ctx.quadraticCurveTo(gx + lean * 0.4, y - gh * 0.55, gx + lean, y - gh);
    });
    ctx.stroke();
  });
  ctx.restore();
  return true;
}
function paintShade(x) {
  const g = x.createRadialGradient(0, 0, 0.03, 0, 0, 1);
  g.addColorStop(0, 'rgba(46,66,40,0.36)'); g.addColorStop(0.55, 'rgba(70,94,56,0.14)'); g.addColorStop(1, 'rgba(70,94,56,0)');
  x.fillStyle = g; x.fillRect(-1, -1, 2, 2);
}
// Todos los tallos de la mata de una vez, oscuros al pie y claros arriba; de lejos basta una línea
function drawStems(ctx, stems, y, tall, w, a, px) {
  const g = ctx.createLinearGradient(0, y, 0, y - tall);
  g.addColorStop(0, '#2e4730'); g.addColorStop(0.5, '#4d6c4d'); g.addColorStop(1, '#6f8e6f');
  ctx.save();
  ctx.globalAlpha = Math.min(1, a * 0.92 * ITEM_OPACITY);
  ctx.beginPath();
  if (w * px < 1.5) {
    for (const s of stems) { ctx.moveTo(s.bx, y); ctx.quadraticCurveTo(s.cx, s.cy, s.tx, s.ty); }
    ctx.strokeStyle = g; ctx.lineWidth = w * 0.84; ctx.stroke();
  } else {
    const n = clamp(Math.round(tall * px / 14), 6, 18);
    for (const s of stems) {
      const side = (sign, i) => {
        const f = i / n, m = 1 - f, dx = m * (s.cx - s.bx) + f * (s.tx - s.cx), dy = m * (s.cy - y) + f * (s.ty - s.cy), l = Math.hypot(dx, dy) || 1, h = sign * w * (1 - 0.32 * f) / 2;
        return [m * m * s.bx + 2 * m * f * s.cx + f * f * s.tx - dy / l * h, m * m * y + 2 * m * f * s.cy + f * f * s.ty + dx / l * h];
      };
      ctx.moveTo(...side(1, 0));
      for (let i = 1; i <= n; i++) ctx.lineTo(...side(1, i));
      for (let i = n; i >= 0; i--) ctx.lineTo(...side(-1, i));
      ctx.closePath();
    }
    ctx.fillStyle = g; ctx.fill();
  }
  ctx.restore();
}

/* ───────── escena ───────── */

// Hierba alta del primer plano y un velo de sol
const GRASS = ['#8eb064', '#4d7044', '#3d5e38'];
const grassOf = (c) => {
  if (c.grass) return c.grass;
  const r = rngf(hashStr(c.seed) + 888);
  return (c.grass = Array.from({ length: 40 }, (_, i) => {
    const y = r.U(0.56, 0.86), half = Math.sqrt(Math.max(0.05, 0.82 - y * y * 0.92)) * 0.82;
    return { x: r.U(-half, half), y, h: r.U(0.08, 0.18), lean: r.U(-0.30, 0.30), col: i % 3 === 0 ? 0 : i % 2 ? 1 : 2, w: r.U(0.0030, 0.0062) };
  }));
};
function drawForeground({ ctx, t, px }, c) {
  const { x, y, R } = c;
  ctx.save();
  ctx.lineCap = 'round'; ctx.globalAlpha = 0.58 * clamp(R * px / 60 - 0.5, 0, 1); // de lejos no llega a un píxel
  if (ctx.globalAlpha > 0) grassOf(c).forEach((b, i) => {
    const gx = x + b.x * R, gy = y + b.y * R, h = b.h * R, lean = (b.lean + Math.sin(t * 0.65 + i * 0.7) * 0.05) * h;
    ctx.strokeStyle = GRASS[b.col]; ctx.lineWidth = Math.max(1.1, R * b.w);
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.quadraticCurveTo(gx + lean * 0.45, gy - h * 0.56, gx + lean, gy - h); ctx.stroke();
  });
  const pulse = 0.92 + 0.08 * Math.sin(t * 0.45), beam = ctx.createRadialGradient(x + R * 0.28, y - R * 0.44, R * 0.04, x + R * 0.16, y - R * 0.14, R * 0.90);
  beam.addColorStop(0, `rgba(255,250,218,${(0.19 * pulse).toFixed(3)})`); beam.addColorStop(0.52, `rgba(252,238,186,${(0.072 * pulse).toFixed(3)})`); beam.addColorStop(1, 'rgba(252,238,186,0)');
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = beam;
  ctx.beginPath(); ctx.arc(x + R * 0.16, y - R * 0.14, R * 0.90, 0, TAU); ctx.fill();
  ctx.restore();
}

// Una flor cuyo tallo sale hacia donde está su proyecto
function paintNotice(x, r, col) {
  x.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    x.strokeStyle = rgba(i % 2 ? '#3e5e41' : '#6c926c', 0.5); x.lineWidth = r.U(1, 2);
    x.beginPath(); x.moveTo(0, r.G()); x.quadraticCurveTo(18, 5 + r.G(), 38, r.G() * 0.8); x.stroke();
  }
  for (const [px, py, turn] of [[17, 3, -0.7], [24, 2.6, 0.75]]) { x.save(); x.translate(px, py); x.rotate(turn); x.scale(0.62, 0.62); drawBaseLeaf(x, r, 13); x.restore(); }
  wc(x, r, 0, 0, 15, col, { layers: 8, alpha: 0.03, ir: 0.32 });
  drawSpeciesHead(x, r, 11, 'cosmos', { tint: col });
}

export const garden = {
  scale: ITEM_SCALE,
  colors: GARDEN_COLOR,
  rim: 'rgba(122,144,104,0.28)',
  fallback: 'rgba(130,174,116,0.22)',
  clip: true,
  flat: 0.52, // las ondas caen sobre el prado, visto en escorzo
  spot: 'lg',
  arrange(c, saved) {
    const items = c.items.map((e) => ({ id: e.id, u: e.u, heightMul: FLORA_META[e.species].heightMul, ltX: e.lt[0] }));
    return (c.meadow = solveGardenItems({ edt: c.edt, items, key: c.seed, Rt: c.Rt, scale: ITEM_SCALE, saved }));
  },
  place: (e) => e.lg,
  reach: (e) => Math.max(...reachOf(e, 1)),
  paintStain,
  drawItem: drawPlant,
  // aviso del borde, apuntando a la derecha: al estamparlo se gira hacia su proyecto
  paintNotice,
  drawLink(view, e, parent, importance) {
    const foot = (k) => k.y + k.u * 0.06;
    drawMoss(view, parent.x, foot(parent), e.x, foot(e), e, importance);
  },
  drawScene(view, c, item, link) {
    drawSeeds(view, c);
    link();
    for (const e of c.items.slice().sort((a, b) => a.y - b.y)) item(e);
    drawForeground(view, c);
  },
};

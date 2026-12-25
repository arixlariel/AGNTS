import { buildSilhouetteProfile, clusterToneShift } from './cluster-layout.js';
import { SIL_ALPHA_THR, SIL_SIZE, buildEDT } from './item-layout.js';
import { TAU, clamp, hashStr, mkCanvas, rngf, wc } from './math-art.js';
import { STAIN_OPACITY } from '../../shared/palette.js';

const N = 192;
const R0 = 480;
export const STAIN_SIZE = R0 * SIL_SIZE;
const EDGE = N / 110, RIM = N / 82;
export const CLIP = N / 44;
const ROUND = N / 40;

function blurred(src, sigma) {
  const reach = Math.ceil(sigma * 2.6), kernel = Float32Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  const total = kernel.reduce((a, b) => a + b, 0);
  const pass = (from, step, line) => {
    const out = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let sum = 0;
      for (let k = Math.max(-reach, -i); k <= reach && i + k < N; k++) sum += from[j * line + (i + k) * step] * kernel[k + reach];
      out[j * line + i * step] = sum / total;
    }
    return out;
  };
  return pass(pass(src, 1, N), N, 1);
}

export function shape(c) {
  const x = mkCanvas(N, N).getContext('2d', { willReadFrequently: true });
  for (let fit = 1; ; fit -= 0.06) {
    const r = rngf(hashStr(c.seed) + 17), k = N / STAIN_SIZE * fit;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, N, N);
    x.setTransform(k, 0, 0, k, N / 2, N / 2);
    for (let i = 0; i < c.lobes; i++) {
      const a = (i / c.lobes) * TAU + 0.6;
      wc(x, r, Math.cos(a) * R0 * 0.22, Math.sin(a) * R0 * 0.2, R0 * 0.94, '#000000', { layers: 20, alpha: 0.055, ir: 0.26 });
    }
    const d = x.getImageData(0, 0, N, N).data;
    const soft = blurred(Float32Array.from({ length: N * N }, (_, i) => d[i * 4 + 3]), ROUND);
    c.alpha = Uint8ClampedArray.from(soft, (a) => (a - 38) * 10);
    if (fit < 0.7 || !c.alpha.some((a, i) => a > 40 && Math.min(i % N, N - 1 - i % N, i / N | 0, N - 1 - (i / N | 0)) < 3)) break;
  }
  c.edt = buildEDT(c.alpha, N, SIL_SIZE, SIL_ALPHA_THR);
  c.profile = buildSilhouetteProfile(c.alpha, N, SIL_SIZE, 44);
  c.masks = new Map();
}

export function mask(c, sigma) {
  let cv = c.masks.get(sigma);
  if (cv) return cv;
  const soft = blurred(c.alpha, sigma);
  cv = mkCanvas(N, N);
  const x = cv.getContext('2d'), im = x.createImageData(N, N);
  for (let i = 0; i < N * N; i++) im.data[i * 4 + 3] = soft[i];
  x.putImageData(im, 0, 0);
  c.masks.set(sigma, cv);
  return cv;
}

export const paintStain = function* (x, q, c, style, kind) {
  const steps = style.paintStain(x, rngf(hashStr(c.seed) + kind * 97), R0, STAIN_SIZE, STAIN_OPACITY, q, c);
  if (steps) yield* steps;
  yield;
  const { width: w, height: h } = x.canvas, cover = (op, paint) => { x.globalCompositeOperation = op; paint(); };
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalAlpha = 1; x.imageSmoothingQuality = 'high';
  cover('destination-in', () => x.drawImage(mask(c, EDGE), 0, 0, w, h));
  if (style.rim) cover('source-atop', () => {
    const rim = mkCanvas(N, N), g = rim.getContext('2d');
    g.fillStyle = style.rim; g.fillRect(0, 0, N, N);
    g.globalCompositeOperation = 'destination-out'; g.drawImage(mask(c, RIM), 0, 0);
    x.drawImage(rim, 0, 0, w, h);
  });
  const tone = clusterToneShift(c.seed);
  cover('source-atop', () => { x.fillStyle = tone > 0 ? '#fff' : '#000'; x.globalAlpha = clamp(Math.abs(tone), 0, 1); x.fillRect(0, 0, w, h); });
}

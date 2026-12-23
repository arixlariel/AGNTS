// Siluetas de prueba, como las que canvas.js saca de cada mancha
import { SIL_SIZE } from '../../front/canvas/item-layout.js';

const mask = (N, inside) => Uint8Array.from({ length: N * N }, (_, i) => {
  const cell = SIL_SIZE / N;
  return inside((i % N + 0.5) * cell - SIL_SIZE / 2, (Math.floor(i / N) + 0.5) * cell - SIL_SIZE / 2) ? 255 : 0;
});
const ellipse = (x, y, [cx, cy, rx, ry]) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

export const blobMask = (N, lobes) => mask(N, (x, y) => lobes.some((l) => ellipse(x, y, l)));
export const peanutMask = (N) => blobMask(N, [[-0.42, -0.22, 0.68, 0.68], [0.38, 0.24, 0.72, 0.72]]);
export const crescentMask = (N) => mask(N, (x, y) => Math.hypot(x, y) <= 1.05 && Math.hypot(x - 0.68, y) > 0.58);

// Signed distance primitives and value noise: the vocabulary the islands are modelled with. Pure, runs in a worker.
const LATTICE = new Float32Array(32768);
for (let i = 0, s = 7; i < LATTICE.length; i++) { s = (s * 16807) % 2147483647; LATTICE[i] = (s / 2147483647) * 2 - 1; }

export function noise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w);
  const x0 = xi & 31, x1 = (xi + 1) & 31, y0 = (yi & 31) << 5, y1 = ((yi + 1) & 31) << 5, z0 = (zi & 31) << 10, z1 = ((zi + 1) & 31) << 10;
  const a = LATTICE[x0 + y0 + z0], b = LATTICE[x1 + y0 + z0], c = LATTICE[x0 + y1 + z0], d = LATTICE[x1 + y1 + z0];
  const e = LATTICE[x0 + y0 + z1], f = LATTICE[x1 + y0 + z1], g = LATTICE[x0 + y1 + z1], h = LATTICE[x1 + y1 + z1];
  const p = a + (b - a) * u, q = c + (d - c) * u, r = e + (f - e) * u, s = g + (h - g) * u;
  const m = p + (q - p) * v;
  return m + (r + (s - r) * v - m) * w;
}
export const fbm = (x, y, z) => noise(x, y, z) * 0.6 + noise(x * 2.13 + 11, y * 2.13, z * 2.13) * 0.28 + noise(x * 4.41, y * 4.41 + 5, z * 4.41) * 0.14;
export const rand = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export const max = Math.max, min = Math.min, abs = Math.abs, hypot2 = (a, b) => Math.sqrt(a * a + b * b);
export const hypot3 = (a, b, c) => Math.sqrt(a * a + b * b + c * c);
export const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };

export function box(x, y, z, hx, hy, hz, r = 0) {
  const dx = abs(x) - hx + r, dy = abs(y) - hy + r, dz = abs(z) - hz + r;
  return hypot3(max(dx, 0), max(dy, 0), max(dz, 0)) + min(max(dx, dy, dz), 0) - r;
}
/** A capsule from a to b whose radius goes from ra to rb. */
export function limb(x, y, z, a, b, ra, rb = ra) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = max(0, min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1)));
  return hypot3(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}
/** A pointed or round arched opening in the plane (u, v), standing on v = 0: half width w, height h. */
export function arch(u, v, w, h) {
  const spring = h - w * 1.15;
  if (v <= spring) return max(abs(u) - w, -v);
  return hypot2(abs(u) + w * 0.35, v - spring) - w * 1.35;
}
export const turn = (x, z, a) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];

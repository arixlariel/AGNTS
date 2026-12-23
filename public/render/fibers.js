// The web of light between islands, the tufts under them and the tethers: ribbons of triangles.
import { rand } from '../model/sdf.js';
import { cubic } from '../scene/scene.js';

/** The currents between the four islands of a reef, as the concept strings them. */
export const FLOWS = [
  [[520, 320], [640, 420], [690, 250], [790, 262]], [[500, 335], [590, 300], [700, 420], [800, 300]],
  [[470, 560], [600, 560], [640, 420], [780, 420]], [[465, 575], [590, 660], [690, 520], [790, 470]],
  [[540, 310], [640, 330], [700, 500], [770, 515]], [[455, 470], [560, 420], [640, 500], [760, 440]],
  [[500, 300], [560, 440], [640, 380], [740, 520]], [[440, 520], [580, 500], [650, 560], [790, 500]],
];
/** Where light gathers on the flanks of the islands. */
export const TUFTS = [[510, 545], [545, 500], [455, 322], [560, 325], [790, 292], [905, 300], [805, 455], [800, 505]];
const WARM = [1, 0.76, 0.42], COOL = [0.55, 0.88, 0.92], PALE = [0.82, 0.92, 0.95];

/** Appends a ribbon along `curve` into `out` (x, y, z, r, g, b, a, sway, phase); `side` of an edge is told by phase + 100. */
export function ribbon(out, at, curve, { width, color, alpha, sway = 0, phase = 0, z = 0, steps = 28, wave = 0 }) {
  let prev = null;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, p = cubic(curve, u), q = cubic(curve, Math.min(1, u + 0.02)), o = cubic(curve, Math.max(0, u - 0.02));
    const tx = q[0] - o[0], ty = q[1] - o[1], len = Math.hypot(tx, ty) || 1, nx = -ty / len, ny = tx / len, arc = Math.sin(u * Math.PI);
    const bend = Math.sin(u * 9 + phase * 3) * wave * arc;
    const x = p[0] + nx * bend, y = p[1] + ny * bend, a = alpha * (0.45 + 0.55 * arc);
    const now = [[x + nx * width, y + ny * width, a, sway * arc, phase + u * 3], [x - nx * width, y - ny * width, a, sway * arc, phase + u * 3 + 100]];
    if (prev) for (const v of [prev[0], prev[1], now[0], now[0], prev[1], now[1]]) { out.set([v[0], v[1], z, color[0], color[1], color[2], v[2], v[3], v[4]], at); at += 9; }
    prev = now;
  }
  return at;
}

/** Everything of a reef that never changes: currents and tufts. */
export function webOf() {
  const out = new Float32Array(400 * 28 * 54);
  let at = 0;
  FLOWS.forEach((flow, f) => {
    for (let s = 0; s < 9; s++) {
      const k = f * 17 + s, jit = (i, amp) => (rand(k * 5 + i) - 0.5) * amp;
      const curve = flow.map(([x, y], i) => [x + jit(i, i % 3 ? 70 : 22), y + jit(i + 4, i % 3 ? 62 : 22)]);
      at = ribbon(out, at, curve, { width: 0.34 + rand(k) * 0.34, color: s % 3 === 0 ? WARM : s % 3 === 1 ? COOL : PALE, alpha: (s % 3 === 0 ? 0.2 : 0.1) + rand(k + 2) * 0.2, sway: 1.5 + rand(k + 3) * 4, phase: k % 7, z: -30 + rand(k) * 60, wave: rand(k + 9) * 7 });
    }
  });
  TUFTS.forEach(([x, y], n) => {
    for (let s = 0; s < 14; s++) {
      const k = n * 31 + s, ex = x + (rand(k) - 0.5) * 105, ey = y + 18 + rand(k + 1) * 74;
      at = ribbon(out, at, [[x, y], [x + (rand(k + 2) - 0.5) * 30, y + 26], [ex, ey - 30], [ex + (rand(k + 3) - 0.5) * 24, ey]], { width: 0.3, color: n % 3 === 2 ? COOL : WARM, alpha: 0.16 + rand(k + 4) * 0.34, sway: 2.5, phase: k % 9, z: 40, steps: 14 });
    }
  });
  return out.slice(0, at);
}

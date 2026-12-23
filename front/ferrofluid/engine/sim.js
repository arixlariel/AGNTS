// The physics of a pool: a lattice of interacting peaks and a capillary wave field. No three, no DOM: both
// renderers draw from it.
import { KIND_COLOR } from '../core/status.js';

const SPACING = 0.235; // peak spacing in unit-disk coordinates (the capillary wavelength)
export const PEAK_R = 0.245; // support radius of a single peak
export const WAVE_N = 72;
export const LEAN = 0.34;

// Per status: field strength, spike height, swirl, jitter, ripple rings, and what the liquid is made of.
const shape = (field, height, swirl, jitter, rings, tint, rough = 0.08) => ({ field, height, swirl, jitter, rings, tint, rough });
const busy = (tint) => shape(0.9, 0.76, 0.2, 0.04, 0, tint, 0.06); // ferrofluid
export const PRESET = {
  done: shape(0.0, 0.1, 0.04, 0.0, 1, KIND_COLOR.done, 0.07), // still mercury
  working: busy(KIND_COLOR.working),
  check: busy(KIND_COLOR.check),
  ship: busy(KIND_COLOR.ship),
  context: shape(0.55, 0.74, 0.08, 0.0, 0, KIND_COLOR.context, 0.1),
  waiting: shape(0.5, 0.34, 0.0, 0.0, 0.4, KIND_COLOR.waiting),
  // tall and restless: the same liquid as the others, trembling
  quota: shape(0.95, 0.84, 0.06, 0.2, 0, KIND_COLOR.quota, 0.06),
  fault: shape(0.95, 0.84, -0.1, 0.28, 0, KIND_COLOR.fault, 0.07),
};
const NUMBERS = ['field', 'height', 'swirl', 'jitter', 'rings', 'rough'];

export class FerroSim {
  constructor() {
    this.peaks = [];
    const rows = Math.ceil(1 / (SPACING * 0.866));
    for (let j = -rows; j <= rows; j++) {
      for (let i = -8; i <= 8; i++) {
        const x = (i + (j & 1) * 0.5) * SPACING, z = j * SPACING * 0.866;
        if (Math.hypot(x, z) < 0.86) this.peaks.push({ x, z, vx: 0, vz: 0, a: 0, va: 0, seed: Math.random() * 100 });
      }
    }
    this.u = new Float32Array(WAVE_N * WAVE_N);
    this.uPrev = new Float32Array(WAVE_N * WAVE_N);
    this.magnet = { x: 0, z: 0, k: 0, target: 0 };
    this.kind = 'done';
    this.p = { ...PRESET.done };
    this.boost = 0;
    this.gain = 1;
    this.tension = 1;
    this.acc = 0;
    this.time = 0;
  }

  setKind(kind) { this.kind = PRESET[kind] ? kind : 'done'; }
  kick(amount = 1) { this.boost = Math.min(1.4, this.boost + amount); }

  // Impulse on the wave field at unit-disk coordinates.
  splash(x, z, strength = 1) {
    const cx = ((x + 1) / 2) * (WAVE_N - 1), cz = ((z + 1) / 2) * (WAVE_N - 1);
    for (let j = -4; j <= 4; j++) {
      for (let i = -4; i <= 4; i++) {
        const gx = Math.round(cx) + i, gz = Math.round(cz) + j;
        if (gx < 1 || gz < 1 || gx >= WAVE_N - 1 || gz >= WAVE_N - 1) continue;
        const d2 = (gx - cx) ** 2 + (gz - cz) ** 2;
        this.u[gz * WAVE_N + gx] -= 0.045 * strength * Math.exp(-d2 / 3.5);
      }
    }
  }

  stepWaves() {
    const u = this.u, p = this.uPrev, N = WAVE_N, c2 = 0.22 * this.tension;
    for (let j = 1; j < N - 1; j++) {
      for (let i = 1; i < N - 1; i++) {
        const k = j * N + i;
        p[k] = (2 * u[k] - p[k] + c2 * (u[k - 1] + u[k + 1] + u[k - N] + u[k + N] - 4 * u[k])) * 0.992;
      }
    }
    this.u = p; this.uPrev = u;
  }

  stepPeaks(dt, t) {
    const P = this.peaks, q = this.p, m = this.magnet;
    const spacing = SPACING * (0.92 + 0.08 * this.tension);
    const field = Math.min(1.15, q.field * this.gain + this.boost * 0.22);
    const reach = 0.12 + 0.8 * Math.min(1, field * 1.1);
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      const r = Math.hypot(a.x, a.z);
      let fx = -a.z * q.swirl * 0.9, fz = a.x * q.swirl * 0.9;
      // dipole-dipole repulsion keeps the hexagonal packing
      for (let j = i + 1; j < P.length; j++) {
        const b = P[j];
        const dx = a.x - b.x, dz = a.z - b.z, d2 = dx * dx + dz * dz;
        if (d2 >= spacing * spacing || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), f = (((spacing - d) / spacing) * 9) / d;
        fx += dx * f; fz += dz * f; b.vx -= dx * f * dt; b.vz -= dz * f * dt;
      }
      if (r > 0.8) { fx -= (a.x / r) * (r - 0.8) * 30; fz -= (a.z / r) * (r - 0.8) * 30; }
      fx -= a.x * 0.25; fz -= a.z * 0.25;
      let near = 0;
      if (m.k > 0.01) {
        const dx = m.x - a.x, dz = m.z - a.z, d2 = dx * dx + dz * dz;
        near = m.k * Math.exp(-d2 / 0.09);
        const pull = m.k * 2.6 * Math.exp(-d2 / 0.28);
        fx += dx * pull; fz += dz * pull;
      }
      if (q.jitter > 0.01) {
        fx += Math.sin(t * 13 + a.seed * 7) * q.jitter * 1.4;
        fz += Math.cos(t * 11 + a.seed * 3) * q.jitter * 1.4;
      }
      a.vx = (a.vx + fx * dt) * Math.exp(-5 * dt);
      a.vz = (a.vz + fz * dt) * Math.exp(-5 * dt);

      const fall = Math.max(0, 1 - (r / reach) ** 2);
      let target = field < 0.02 ? 0 : Math.pow(fall, 0.95) * Math.min(1, field * 1.15);
      target *= 1 + 0.09 * Math.sin(t * (this.kind === 'waiting' ? 1.1 : 2.6) + a.seed + r * 7);
      if (q.jitter > 0.1) target *= 0.88 + 0.24 * Math.abs(Math.sin(t * 5.3 + a.seed * 9));
      target = target * q.height + near * 0.52;
      // underdamped growth: peaks overshoot like the real instability
      a.va = (a.va + (target - a.a) * 70 * dt) * Math.exp(-7.5 * dt);
      a.a = Math.max(0, a.a + a.va * dt);
    }
    for (const a of P) { a.x += a.vx * dt; a.z += a.vz * dt; }
  }

  /** Moves the physics on by dt seconds, in fixed steps. */
  advance(dt, t) {
    this.time = t;
    const k = 1 - Math.exp(-2.6 * dt), want = PRESET[this.kind];
    for (const key of NUMBERS) this.p[key] += (want[key] - this.p[key]) * k;
    this.boost *= Math.exp(-1.4 * dt);
    this.magnet.k += (this.magnet.target - this.magnet.k) * (1 - Math.exp(-9 * dt));
    this.acc = Math.min(this.acc + dt, 0.05);
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      this.stepPeaks(1 / 60, t);
      this.stepWaves();
      this.stepWaves();
    }
  }
}

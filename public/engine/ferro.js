// Rosensweig ferrofluid: a lattice of interacting peaks plus a capillary wave field, baked into a displaced disk mesh.
import * as THREE from 'three/webgpu';
import { KIND_COLOR } from '../core/status.js';

const SPACING = 0.235; // peak spacing in unit-disk coordinates (the capillary wavelength)
const PEAK_R = 0.245; // support radius of a single peak
const WAVE_N = 72;
const LEAN = 0.34;

// Per status: field strength, spike height, swirl, jitter, ripple rings, and what the liquid is made of.
const shape = (field, height, swirl, jitter, rings, tint, rough = 0.08) => ({ field, height, swirl, jitter, rings, tint, rough });
const busy = (tint) => shape(0.9, 0.76, 0.2, 0.04, 0, tint, 0.06); // ferrofluid
const PRESET = {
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

export class Ferro {
  constructor({ radius = 1, segments = 190 } = {}) {
    this.radius = radius;
    this.n = segments + 1;
    this.peaks = [];
    const rows = Math.ceil(1 / (SPACING * 0.866));
    for (let j = -rows; j <= rows; j++) {
      for (let i = -8; i <= 8; i++) {
        const x = (i + (j & 1) * 0.5) * SPACING, z = j * SPACING * 0.866;
        if (Math.hypot(x, z) < 0.86) this.peaks.push({ x, z, vx: 0, vz: 0, a: 0, va: 0, seed: Math.random() * 100 });
      }
    }
    this.h = new Float32Array(this.n * this.n);
    this.u = new Float32Array(WAVE_N * WAVE_N);
    this.uPrev = new Float32Array(WAVE_N * WAVE_N);
    this.magnet = { x: 0, z: 0, k: 0, target: 0 };
    this.kind = 'done';
    this.p = { ...PRESET.done };
    this.tint = new THREE.Color();
    this.boost = 0;
    this.gain = 1;
    this.tension = 1;
    this.acc = 0;
    this.#buildMesh();
  }

  #buildMesh() {
    const n = this.n;
    const pos = new Float32Array(n * n * 3);
    const nor = new Float32Array(n * n * 3);
    this.edge = new Uint8Array(n * n);
    this.grid = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        let x = (i / (n - 1)) * 2 - 1, z = (j / (n - 1)) * 2 - 1;
        const r = Math.hypot(x, z);
        if (r > 1) { x /= r; z /= r; this.edge[k] = 1; }
        this.grid[k * 2] = x; this.grid[k * 2 + 1] = z;
        pos[k * 3] = x * this.radius; pos[k * 3 + 2] = z * this.radius;
        nor[k * 3 + 1] = 1;
      }
    }
    const idx = [];
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        if (!(this.edge[a] && this.edge[c] && this.edge[b])) idx.push(a, c, b);
        if (!(this.edge[b] && this.edge[c] && this.edge[d])) idx.push(b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.radius * 1.5);

    const m = new THREE.MeshPhysicalNodeMaterial({ color: new THREE.Color(PRESET.done.tint), roughness: PRESET.done.rough, metalness: 1, envMapIntensity: 1.9 });
    this.material = m;
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  still = 0;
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

  #stepWaves() {
    const u = this.u, p = this.uPrev, N = WAVE_N, c2 = 0.22 * this.tension;
    for (let j = 1; j < N - 1; j++) {
      for (let i = 1; i < N - 1; i++) {
        const k = j * N + i;
        p[k] = (2 * u[k] - p[k] + c2 * (u[k - 1] + u[k + 1] + u[k - N] + u[k + N] - 4 * u[k])) * 0.992;
      }
    }
    this.u = p; this.uPrev = u;
  }

  #stepPeaks(dt, t) {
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

  #bake() {
    const n = this.n, h = this.h, cell = 2 / (n - 1);
    h.fill(0);
    // roundness runs from needle (-1) through the natural peak (0) to soft dome (1)
    const round = (this.tension - 1) / 0.6, needle = Math.max(0, -round), soft = Math.max(0, round);
    const R = PEAK_R * (1 - 0.18 * needle + 0.22 * soft), tall = 1 + 0.45 * needle - 0.3 * soft;
    const eps = 0.045, e1 = Math.sqrt(1 + eps * eps) - eps;
    for (const p of this.peaks) {
      if (p.a < 0.004) continue;
      const i0 = Math.max(0, Math.ceil((p.x - R + 1) / cell)), i1 = Math.min(n - 1, Math.floor((p.x + R + 1) / cell));
      const j0 = Math.max(0, Math.ceil((p.z - R + 1) / cell)), j1 = Math.min(n - 1, Math.floor((p.z + R + 1) / cell));
      for (let j = j0; j <= j1; j++) {
        const dz = j * cell - 1 - p.z;
        for (let i = i0; i <= i1; i++) {
          const dx = i * cell - 1 - p.x;
          const q = Math.sqrt(dx * dx + dz * dz) / R;
          if (q >= 1) continue;
          const s = 1 - (Math.sqrt(q * q + eps * eps) - eps) / e1; // rounded apex, concave flanks
          let shape = s * s * (0.35 + 0.65 * s);
          if (needle) shape += (s * s * s * s - shape) * needle;
          else if (soft) shape += ((1 - q * q) ** 2 - shape) * soft;
          const v = p.a * tall * shape;
          h[j * n + i] += v * v * v; // p-norm blend: smooth saddles between neighbours
        }
      }
    }
    const u = this.u, W = WAVE_N, dome = this.p.field * 0.045, rings = this.p.rings * 0.0065, phase = this.time * 2.2;
    for (let k = 0; k < n * n; k++) {
      const x = this.grid[k * 2], z = this.grid[k * 2 + 1];
      const r2 = x * x + z * z, r = Math.sqrt(r2);
      const gx = (x + 1) * 0.5 * (W - 1), gz = (z + 1) * 0.5 * (W - 1);
      const ix = Math.min(W - 2, gx | 0), iz = Math.min(W - 2, gz | 0), ax = gx - ix, az = gz - iz, w = iz * W + ix;
      const wave = (u[w] * (1 - ax) + u[w + 1] * ax) * (1 - az) + (u[w + W] * (1 - ax) + u[w + W + 1] * ax) * az;
      const edge = Math.max(0, 1 - (1 - r) * 16);
      const ring = rings > 0.0001 ? Math.sin(r * 34 - phase) * rings * (1 - r) * Math.min(1, r * 4) : 0;
      h[k] = this.edge[k] ? 0.03 : Math.cbrt(h[k]) + wave * (1 - edge) + ring + dome * (1 - r2) + 0.03 * edge * edge;
    }
  }

  // Spikes follow the field lines, which fan out from the magnet under the middle: the higher a point of the surface
  // and the farther from the centre, the more it leans outwards.
  #upload() {
    const n = this.n, h = this.h, g = this.mesh.geometry, R = this.radius, grid = this.grid;
    const pos = g.attributes.position.array, nor = g.attributes.normal.array;
    for (let k = 0; k < n * n; k++) {
      const v = h[k], x = grid[k * 2], z = grid[k * 2 + 1];
      const lean = this.edge[k] ? 0 : LEAN * v * v * Math.max(0, 1 - (x * x + z * z) * 0.6);
      pos[k * 3] = x * (1 + lean) * R;
      pos[k * 3 + 1] = v * R;
      pos[k * 3 + 2] = z * (1 + lean) * R;
    }
    // normals from the displaced surface itself, so reflections stay true where it leans
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i, w = (i > 0 ? k - 1 : k) * 3, e = (i < n - 1 ? k + 1 : k) * 3;
        const s = (j > 0 ? k - n : k) * 3, f = (j < n - 1 ? k + n : k) * 3;
        const ax = pos[e] - pos[w], ay = pos[e + 1] - pos[w + 1], az = pos[e + 2] - pos[w + 2];
        const bx = pos[f] - pos[s], by = pos[f + 1] - pos[s + 1], bz = pos[f + 2] - pos[s + 2];
        const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz); // not hypot: this runs for every vertex, every frame
        if (l > 1e-12) { nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l; }
        else { nor[k * 3] = 0; nor[k * 3 + 1] = 1; nor[k * 3 + 2] = 0; }
      }
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
  }

  update(dt, t) {
    this.time = t;
    const k = 1 - Math.exp(-2.6 * dt), want = PRESET[this.kind];
    for (const key of NUMBERS) this.p[key] += (want[key] - this.p[key]) * k;
    this.material.color.lerp(this.tint.set(want.tint), k);
    this.material.roughness = this.p.rough;
    this.boost *= Math.exp(-1.4 * dt);
    this.magnet.k += (this.magnet.target - this.magnet.k) * (1 - Math.exp(-9 * dt));
    this.acc = Math.min(this.acc + dt, 0.05);
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      this.#stepPeaks(1 / 60, t);
      this.#stepWaves();
      this.#stepWaves();
    }
    // a calm mirror barely changes: redraw it 15 times a second instead of every frame
    this.still += dt;
    if (this.kind === 'done' && this.boost < 0.05 && this.magnet.k < 0.02 && this.still < 1 / 15) return;
    this.still = 0;
    this.#bake();
    this.#upload();
  }
}

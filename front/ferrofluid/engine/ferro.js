// The raster pool (used where there is no WebGPU): the physics of sim.js baked into a displaced disk mesh.
import * as THREE from 'three/webgpu';
import { FerroSim, PRESET, PEAK_R, WAVE_N, LEAN } from './sim.js';

export class Ferro extends FerroSim {
  constructor({ radius = 1, segments = 190 } = {}) {
    super();
    this.radius = radius;
    this.n = segments + 1;
    this.h = new Float32Array(this.n * this.n);
    this.tint = new THREE.Color();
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
    this.advance(dt, t);
    const want = PRESET[this.kind];
    this.material.color.lerp(this.tint.set(want.tint), 1 - Math.exp(-2.6 * dt));
    this.material.roughness = this.p.rough;
    // a calm mirror barely changes: redraw it 15 times a second instead of every frame
    this.still += dt;
    if (this.kind === 'done' && this.boost < 0.05 && this.magnet.k < 0.02 && this.still < 1 / 15) return;
    this.still = 0;
    this.#bake();
    this.#upload();
  }
}

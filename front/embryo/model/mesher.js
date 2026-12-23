// Surface nets over a list of parts, skipping empty blocks, with normals, ambient occlusion and soft shadow baked per vertex.
import { MATERIALS } from './islands.js';
import { fbm } from './sdf.js';

/** Distance to the union of parts; boxes far away are never evaluated. */
export function field(parts) {
  return (x, y, z, out) => {
    let best = 1e9, who = null;
    for (const p of parts) {
      const dx = Math.max(p.min[0] - x, x - p.max[0], 0), dy = Math.max(p.min[1] - y, y - p.max[1], 0), dz = Math.max(p.min[2] - z, z - p.max[2], 0);
      const gap = dx * dx + dy * dy + dz * dz;
      if (gap > 0) { const g = Math.sqrt(gap) + 1; if (g < best) { best = g; who = p; } continue; }
      const d = p.f(x, y, z);
      if (d < best) { best = d; who = p; }
    }
    if (out) out.part = who;
    return best;
  };
}

const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
export const LIGHT = [-0.45, 0.72, 0.53];

export function mesh(parts, voxel, { shadows = true } = {}) {
  const f = field(parts), lo = [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.min[k])) - voxel * 2), hi = [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.max[k])) + voxel * 2);
  const [nx, ny, nz] = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / voxel) + 1);
  const grid = new Float32Array(nx * ny * nz), B = 6;
  for (let bz = 0; bz < nz; bz += B) for (let by = 0; by < ny; by += B) for (let bx = 0; bx < nx; bx += B) {
    const mid = f(lo[0] + (bx + B / 2) * voxel, lo[1] + (by + B / 2) * voxel, lo[2] + (bz + B / 2) * voxel);
    const empty = Math.abs(mid) > B * voxel * 1.45;
    for (let z = bz; z < Math.min(nz, bz + B); z++) for (let y = by; y < Math.min(ny, by + B); y++) for (let x = bx; x < Math.min(nx, bx + B); x++) {
      grid[x + nx * (y + ny * z)] = empty ? mid : f(lo[0] + x * voxel, lo[1] + y * voxel, lo[2] + z * voxel);
    }
  }
  const cell = new Int32Array(nx * ny * nz).fill(-1), verts = [], tris = [];
  const corner = new Float32Array(8), step = [1, nx, nx * ny];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const at = x + nx * (y + ny * z);
    let mask = 0;
    for (let i = 0; i < 8; i++) { corner[i] = grid[at + (i & 1) + ((i >> 1) & 1) * nx + (i >> 2) * nx * ny]; if (corner[i] < 0) mask |= 1 << i; }
    if (!mask || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const t = corner[a] / (corner[a] - corner[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++;
    }
    cell[at] = verts.length / 3;
    verts.push(lo[0] + (x + sx / n) * voxel, lo[1] + (y + sy / n) * voxel, lo[2] + (z + sz / n) * voxel);
    // one quad around every grid edge that leaves this cell's corner and crosses the surface
    for (let axis = 0; axis < 3; axis++) {
      const u = step[(axis + 1) % 3], v = step[(axis + 2) % 3], p = [x, y, z];
      if (!p[(axis + 1) % 3] || !p[(axis + 2) % 3]) continue;
      const inside = mask & 1, other = (mask >> (1 << axis)) & 1;
      if (inside === other) continue;
      const a = cell[at], b = cell[at - u], c = cell[at - u - v], d = cell[at - v];
      if (b < 0 || c < 0 || d < 0) continue;
      if (inside) tris.push(a, b, c, a, c, d); else tris.push(a, c, b, a, d, c);
    }
  }

  const count = verts.length / 3, data = new Float32Array(count * 11), hit = {}, e = voxel * 0.6, l = Math.hypot(...LIGHT);
  for (let i = 0; i < count; i++) {
    const x = verts[i * 3], y = verts[i * 3 + 1], z = verts[i * 3 + 2];
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const len = Math.hypot(gx, gy, gz) || 1; gx /= len; gy /= len; gz /= len;
    f(x, y, z, hit);
    const part = hit.part, name = part?.matAt ? part.matAt(x, y, z) : part?.mat || 'rock';
    let occ = 0;
    for (const [d, w] of [[3, 0.42], [8, 0.3], [18, 0.2], [34, 0.12]]) occ += Math.max(0, d - f(x + gx * d, y + gy * d, z + gz * d)) / d * w;
    let lit = 1;
    if (shadows) for (let t = 4, k = 0; k < 14 && t < 220 && lit > 0.05; k++) {
      const d = f(x + gx * 1.5 + (LIGHT[0] / l) * t, y + gy * 1.5 + (LIGHT[1] / l) * t, z + gz * 1.5 + (LIGHT[2] / l) * t);
      lit = Math.min(lit, Math.max(0, (d * 9) / t));
      t += Math.max(3.5, d * 0.8);
    }
    const tone = 1 + fbm(x * 0.035, y * 0.035, z * 0.035) * 0.38, base = MATERIALS[name];
    data.set([x, y, z, gx, gy, gz, base[0] * tone, base[1] * tone, base[2] * tone, Math.max(0, 1 - occ), lit], i * 11);
  }
  return { data, indices: new Uint32Array(tris) };
}

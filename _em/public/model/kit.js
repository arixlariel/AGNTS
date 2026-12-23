// Parts islands are assembled from. A part is { min, max, mat, f(x, y, z) }: a distance field inside a box.
import { abs, arch, box, fbm, hypot2, hypot3, limb, max, min, noise, rand, turn } from './sdf.js';

export const part = (mat, lo, hi, f) => ({ mat, min: lo, max: hi, f });
const around = (mat, c, hx, hy, hz, f) => part(mat, [c[0] - hx, c[1] - hy, c[2] - hz], [c[0] + hx, c[1] + hy, c[2] + hz], f);

/** The floating rock: an irregular plateau at y = 0 tapering into a porous, stepped underside. */
export function rock({ rx, rz, depth, seed, mat = 'rock', top = 'ground' }) {
  const profile = [1, 1.01, 0.95, 0.88, 0.76, 0.63, 0.48, 0.31, 0.12];
  const radius = (t) => { const k = max(0, min(0.999, t)) * (profile.length - 1), i = k | 0; return profile[i] + (profile[i + 1] - profile[i]) * (k - i); };
  // the coastline, different at every height
  const coast = (a, t) => 1 + noise(Math.cos(a) * 3.1 + seed, Math.sin(a) * 3.1, t * 1.4) * 0.17 + noise(Math.cos(a) * 8 + seed, Math.sin(a) * 8, t * 3) * 0.07;
  // tunnels bored into the flanks, most on the side that faces the eye, kept apart so each mouth reads
  const holes = [];
  for (let i = 0; i < 90 && holes.length < 17; i++) {
    const front = holes.length < 13, a = Math.PI / 2 + (rand(seed + i) - 0.5) * Math.PI * (front ? 1.15 : 2), t = 0.19 + rand(seed + i * 3.1) * 0.5;
    const R = 9 + rand(seed + i * 7.7) ** 1.4 * rx * 0.1, r = radius(t) * coast(a, t), at = (k, dy = 0) => [Math.cos(a) * rx * r * k, -t * depth + dy, Math.sin(a) * rz * r * k];
    const mouth = at(1.25);
    if (holes.every((h) => hypot3(mouth[0] - h[0][0], mouth[1] - h[0][1], mouth[2] - h[0][2]) > (R + h[2]) * 1.1)) holes.push([mouth, at(0.74, 6), R]);
  }
  const cave = (x, y, z, [a, b, R]) => limb(x, y, z, a, b, R * 1.15, R * 0.6);
  const f = (x, y, z) => {
    const t = -y / depth, a = Math.atan2(z / rz, x / rx);
    const flat = (hypot2(x / rx, z / rz) - radius(t) * coast(a, t)) * min(rx, rz);
    const ground = y - noise(x * 0.045 + seed, 0, z * 0.045) * 3.5;
    let d = max(flat * 0.85, ground, -y - depth);
    // boulder-like bulges below, then roughness
    if (y < -12) d += noise(x * 0.028 + seed, y * 0.034, z * 0.028) * 17 * min(1, (-y - 12) / 24);
    d += fbm(x * 0.065, y * 0.1 + seed, z * 0.065) * (y < -6 ? 6 : 1.4);
    // strata: thin ledges around the rim
    if (y > -46) d -= max(0, Math.sin(y * 0.42 + noise(x * 0.03, 0, z * 0.03) * 2)) * 2.6 * min(1, -y / 6);
    // a lip of flat slab around the rim
    d = min(d, max((flat - 5) * 0.85, ground, -y - 11 - noise(x * 0.07, 0, z * 0.07) * 5));
    for (const h of holes) d = max(d, -cave(x, y, z, h) - noise(x * 0.12, y * 0.12, z * 0.12) * 3);
    return d;
  };
  const p = part(mat, [-rx * 1.25, -depth - 12, -rz * 1.25], [rx * 1.25, 8, rz * 1.25], f);
  p.matAt = (x, y, z) => (y > -4 ? top : holes.some((h) => cave(x, y, z, h) < 3) ? 'cave' : mat);
  return p;
}

/** Hanging roots and stalactites under a rock. */
export function drips({ rx, rz, depth, seed, mat = 'rock', n = 9 }) {
  return Array.from({ length: n }, (_, i) => {
    const a = rand(seed + i * 1.7) * Math.PI * 2, r = rand(seed + i * 5.3) * 0.55, x = Math.cos(a) * rx * r, z = Math.sin(a) * rz * r;
    const y0 = -depth * (0.45 + rand(seed + i) * 0.25), y1 = -depth * (0.85 + rand(seed + i * 9) * 0.32), w = 6 + rand(seed + i * 2) * rx * 0.07;
    return part(mat, [x - w - 8, y1 - w, z - w - 8], [x + w + 8, y0 + w, z + w + 8], (px, py, pz) => limb(px, py, pz, [x, y0, z], [x + (rand(i) - 0.5) * 14, y1, z], w, 1.5) + noise(px * 0.14, py * 0.14, pz * 0.14) * 3);
  });
}

/** A tapering hollow tower with arched openings on every face, and a ruined crown. */
export function tower({ at, w, d = w, h, taper = 0.62, turnY = 0, windows = [], mat, seed = 1, wear = 1.4, round = 0.35, flare = 0.25 }) {
  const reach = max(w, d) * 1.6;
  return around(mat, [at[0], at[1] + h / 2, at[2]], reach, h / 2 + 10, reach, (px, py, pz) => {
    const y = py - at[1], [x, z] = turn(px - at[0], pz - at[2], turnY), t = max(0, min(1, y / h));
    const s = 1 - (1 - taper) * t + flare * max(0, 1 - t * 7) ** 2;
    const hw = w * s, hd = d * s;
    let out = box(x, y - h / 2, z, hw, h / 2, hd, min(hw, hd) * round);
    // jagged top and hollow inside
    out = max(out, y - h + noise(x * 0.13 + seed, 0, z * 0.13) * 5);
    out = max(out, -box(x, y - h / 2 - 8, z, hw * 0.6, h / 2, hd * 0.6, hw * 0.2));
    for (const [wy, wh, ww, face = 'fs', off = 0] of windows) {
      const v = y - wy * h;
      if (v < -8 || v > wh * h + 8) continue;
      const W = ww * w;
      if (face.includes('f')) out = max(out, -max(arch(x - off * w, v, W, wh * h), -z));
      if (face.includes('s')) out = max(out, -arch(z, v, W * 0.85, wh * h));
      // a moulding framing the front opening
      if (face.includes('f')) { const rim = max(abs(arch(x - off * w, v, W + 3, wh * h + 3)) - 2.2, abs(z - hd) - 3.4, -v); out = min(out, rim); }
    }
    return out + noise(x * 0.09, y * 0.06 + seed, z * 0.09) * wear;
  });
}

/** A curved wall following an ellipse, pierced by a row of arches, with a ledge on top. */
export function arcade({ at, rx, rz, from, to, h, thick = 7, bays, mat, open = 0.62, rail = true }) {
  const step = (to - from) / bays;
  return part(mat, [at[0] - rx - thick - 6, at[1] - 4, at[2] - rz - thick - 6], [at[0] + rx + thick + 6, at[1] + h + 10, at[2] + rz + thick + 6], (px, py, pz) => {
    const x = px - at[0], y = py - at[1], z = pz - at[2], a = Math.atan2(z / rz, x / rx), r = hypot2(x / rx, z / rz), radial = (r - 1) * (rx + rz) * 0.5;
    const mid = (from + to) / 2, da = Math.atan2(Math.sin(a - mid), Math.cos(a - mid)), along = da - (from - mid);
    const beyond = max(abs(da) - (to - from) / 2, 0) * rx;
    let out = max(abs(radial) - thick, y - h, -y - 3, beyond);
    const cell = ((along % step) + step) % step - step / 2, len = hypot2(rx * Math.sin(a), rz * Math.cos(a));
    const half = (step * len * open) / 2;
    out = max(out, -arch(cell * len, y - 3, half, h * 0.72));
    out = min(out, max(abs(arch(cell * len, y - 3, half + 2.4, h * 0.72 + 2.4)) - 1.9, abs(radial) - thick - 1.8, 3 - y, beyond));
    if (rail) out = min(out, max(abs(radial) - thick - 2.6, abs(y - h) - 2.6, beyond));
    return out + noise(px * 0.11, py * 0.11, pz * 0.11) * 0.35;
  });
}

/** A terrace: an elliptical floor at height y, open in its middle. `inner` is the share of the radius left empty. */
export function deck({ at, rx, rz, y, inner = 0.6, mat }) {
  const r = (rx + rz) / 2;
  return part(mat, [at[0] - rx - 6, y - 8, at[2] - rz - 6], [at[0] + rx + 6, y + 8, at[2] + rz + 6], (px, py, pz) => {
    const n = hypot2((px - at[0]) / rx, (pz - at[2]) / rz);
    return max((n - 1.03) * r, (inner - n) * r, abs(py - y) - 3.4) + noise(px * 0.09, py * 0.09, pz * 0.09) * 1.2;
  });
}

/** A straight flight of steps from a to b (both on the walking surface). */
export function stairs({ a, b, w, n = 9, mat }) {
  const dx = b[0] - a[0], dz = b[2] - a[2], len = hypot2(dx, dz) || 1, ux = dx / len, uz = dz / len, rise = (b[1] - a[1]) / n;
  return part(mat, [min(a[0], b[0]) - w - 5, min(a[1], b[1]) - 8, min(a[2], b[2]) - w - 5], [max(a[0], b[0]) + w + 5, max(a[1], b[1]) + 9, max(a[2], b[2]) + w + 5], (px, py, pz) => {
    const x = px - a[0], z = pz - a[2], u = x * ux + z * uz, v = x * -uz + z * ux;
    const i = max(0, min(n - 1, Math.floor((u / len) * n))), top = a[1] + rise * (i + 1);
    const step = box(u - ((i + 0.5) * len) / n, py - (top + a[1] - 6) / 2, v, len / n / 2 + 0.3, (top - a[1] + 6) / 2, w, 0.6);
    const slope = a[1] + (max(0, min(len, u)) / len) * (b[1] - a[1]);
    const rail = max(abs(abs(v) - w - 2) - 2.2, abs(py - slope - 3) - 4.5, -u, u - len);
    return min(step, rail);
  });
}

/** Branching coral as a tree of tapered limbs. */
export function coral({ at, size, seed, mat = 'coralPale', branches = 3, depth = 3, spread = 0.8 }) {
  const segs = [];
  const grow = (from, dir, len, r, level, s) => {
    const to = [from[0] + dir[0] * len, from[1] + dir[1] * len, from[2] + dir[2] * len];
    segs.push([from, to, r, r * 0.72]);
    if (level <= 0) return;
    for (let i = 0; i < branches; i++) {
      const k = s * 7.3 + i * 3.7 + level, d = [dir[0] + (rand(k) - 0.5) * spread * 2, dir[1] + rand(k + 1) * 0.35, dir[2] + (rand(k + 2) - 0.5) * spread * 1.3];
      const n = hypot3(...d);
      const at_ = [from[0] + dir[0] * len * (0.45 + 0.55 * rand(k + 3)), from[1] + dir[1] * len * (0.45 + 0.55 * rand(k + 3)), from[2] + dir[2] * len * (0.45 + 0.55 * rand(k + 3))];
      grow(at_, [d[0] / n, d[1] / n, d[2] / n], len * 0.66, r * 0.7, level - 1, k);
    }
  };
  grow(at, [0, 1, 0], size * 0.5, max(2.3, size * 0.09), depth - 1, seed);
  const lo = [0, 1, 2].map((k) => min(...segs.map((s) => min(s[0][k], s[1][k]) - s[2]))), hi = [0, 1, 2].map((k) => max(...segs.map((s) => max(s[0][k], s[1][k]) + s[2])));
  return part(mat, lo, hi, (x, y, z) => { let d = 1e9; for (const [a, b, ra, rb] of segs) d = min(d, limb(x, y, z, a, b, ra, rb)); return d + noise(x * 0.5, y * 0.5, z * 0.5) * 0.7; });
}

/** Small growths scattered at the given spots: branching tufts and pocked heads. */
export function garden({ spots, seed, mats, size = 28 }) {
  return spots.flatMap(([x, z, y = -2], i) => {
    const k = seed + i * 13, s = size * (0.7 + rand(k) * 0.7), mat = mats[i % mats.length];
    const tuft = coral({ at: [x, y, z], size: s, seed: k, mat, branches: 5, depth: 3, spread: 1.25 });
    return i % 3 ? [tuft] : [tuft, dome({ at: [x + s * 0.6, y + 3, z + 4], r: s * 0.36, mat: mats[(i + 1) % mats.length] })];
  });
}

/** A cluster of open tube sponges. */
export function tubes({ at, n, h, r, seed, mat }) {
  return Array.from({ length: n }, (_, i) => {
    const x = at[0] + (rand(seed + i) - 0.5) * r * n * 1.3, z = at[2] + (rand(seed + i * 2) - 0.5) * r * n, th = h * (0.55 + rand(seed + i * 3) * 0.6), rr = r * (0.75 + rand(seed + i * 4) * 0.5);
    const top = [x + (rand(i + seed) - 0.5) * 8, at[1] + th, z];
    return part(mat, [x - rr - 8, at[1] - 4, z - rr - 8], [x + rr + 8, at[1] + th + rr, z + rr + 8], (px, py, pz) => max(abs(limb(px, py, pz, [x, at[1], z], top, rr * 1.1, rr * 0.85)) - rr * 0.28, py - top[1]) + noise(px * 0.3, py * 0.3, pz * 0.3) * 0.8);
  });
}

/** A pocked dome: brain coral or anemone. */
export const dome = ({ at, r, mat, pits = 0.22 }) => around(mat, at, r + 4, r + 4, r + 4, (x, y, z) => {
  const d = hypot3(x - at[0], (y - at[1]) * 1.35, z - at[2]) - r;
  if (d > 6) return d;
  const k = Math.PI / (r * pits * 1.6);
  return max(d, -(y - at[1]) - 2) + max(0, Math.sin((x - at[0]) * k) * Math.sin((y - at[1]) * k) * Math.sin((z - at[2]) * k + 1.3)) * r * 0.2;
});

/** Loose rubble and pebbles over the plateau. */
export function rubble({ rx, rz, n, seed, mat, size = 6, y = 0 }) {
  return Array.from({ length: n }, (_, i) => {
    const a = rand(seed + i) * Math.PI * 2, r = 0.25 + rand(seed + i * 2) * 0.68, c = [Math.cos(a) * rx * r, y + 1, Math.sin(a) * rz * r], s = size * (0.4 + rand(seed + i * 3));
    return around(mat, c, s * 2, s * 2, s * 2, (px, py, pz) => { const [x, z] = turn(px - c[0], pz - c[2], rand(i) * 3); return box(x, py - c[1], z, s, s * 0.55, s * 0.7, s * 0.3) + noise(px * 0.25, py * 0.25, pz * 0.25) * s * 0.3; });
  });
}

/** A tube along points, with knuckles: ribs and spines. */
export function bone({ pts, r0, r1 = r0, knots = 0, mat }) {
  const lo = [0, 1, 2].map((k) => min(...pts.map((p) => p[k])) - r0 * 2.2), hi = [0, 1, 2].map((k) => max(...pts.map((p) => p[k])) + r0 * 2.2), n = pts.length - 1;
  return part(mat, lo, hi, (x, y, z) => {
    let d = 1e9;
    for (let i = 0; i < n; i++) {
      const ra = r0 + (r1 - r0) * (i / n), rb = r0 + (r1 - r0) * ((i + 1) / n);
      d = min(d, limb(x, y, z, pts[i], pts[i + 1], ra, rb));
      if (knots && i && i % knots === 0) d = min(d, hypot3(x - pts[i][0], y - pts[i][1], z - pts[i][2]) - ra * 1.55);
    }
    return d + noise(x * 0.16, y * 0.16, z * 0.16) * 0.8;
  });
}

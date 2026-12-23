// The four reefs of the concept, modelled. Local space: x right, y up, z towards the viewer; plateau at y = 0, concept pixels.
import { arcade, bone, coral, deck, dome, drips, garden, part, rock, rubble, stairs, tower, tubes } from './kit.js';
import { abs, arch, box, fbm, hypot2, hypot3, max, min, noise, rand } from './sdf.js';

/** Base colour of each material (linear-ish RGB). */
export const MATERIALS = {
  cave: [0.045, 0.065, 0.08],
  rock: [0.33, 0.3, 0.25], ground: [0.52, 0.48, 0.4], porcelain: [0.64, 0.64, 0.61], porcelainRock: [0.42, 0.41, 0.37], porcelainGround: [0.46, 0.45, 0.41],
  chitinRock: [0.3, 0.31, 0.3], chitinGround: [0.5, 0.49, 0.43], chitin: [0.6, 0.6, 0.54],
  stoneRock: [0.17, 0.19, 0.2], stoneGround: [0.32, 0.33, 0.31], stone: [0.3, 0.32, 0.32],
  vaultRock: [0.14, 0.13, 0.13], vaultGround: [0.27, 0.27, 0.27], basalt: [0.25, 0.255, 0.265], ember: [0.52, 0.17, 0.09],
  coralPale: [0.72, 0.75, 0.73], coralIce: [0.48, 0.7, 0.76], coralTeal: [0.24, 0.56, 0.6], coralRust: [0.5, 0.2, 0.12], coralSand: [0.66, 0.45, 0.24], coralRose: [0.45, 0.22, 0.24], sponge: [0.16, 0.14, 0.13], brain: [0.6, 0.47, 0.4],
};

function bonePorcelain() {
  const m = 'porcelain', base = { rx: 182, rz: 112, depth: 170, seed: 3 };
  return [
    rock({ ...base, mat: 'porcelainRock', top: 'porcelainGround' }), ...drips({ ...base, mat: 'porcelainRock', n: 7 }),
    // the great tower, three storeys
    tower({ at: [-58, 0, -30], w: 46, d: 40, h: 116, taper: 0.8, mat: m, windows: [[0.08, 0.6, 0.44], [0.7, 0.24, 0.16, 'f', -0.45], [0.7, 0.24, 0.16, 'f', 0.45]], seed: 2 }),
    tower({ at: [-62, 108, -30], w: 33, d: 30, h: 92, taper: 0.82, flare: 0.14, mat: m, windows: [[0.12, 0.66, 0.2, 'fs', -0.42], [0.16, 0.66, 0.2, 'f', 0.45]], seed: 3 }),
    tower({ at: [-65, 194, -30], w: 29, d: 26, h: 46, taper: 0.86, flare: 0, mat: m, windows: [[0.16, 0.62, 0.3, 'fs']], seed: 4, wear: 1 }),
    tower({ at: [-128, 0, -6], w: 19, h: 118, taper: 0.66, mat: m, windows: [[0.55, 0.2, 0.34, 'f']], seed: 5, turnY: 0.3 }),
    tower({ at: [18, 0, -52], w: 18, h: 150, taper: 0.7, mat: m, windows: [[0.62, 0.14, 0.3, 'f']], seed: 6, turnY: -0.25 }),
    tower({ at: [-100, 0, 18], w: 15, h: 74, taper: 0.75, mat: m, seed: 7 }),
    tower({ at: [52, 0, -46], w: 26, d: 13, h: 70, taper: 0.9, mat: m, windows: [[0.3, 0.55, 0.52, 'f']], seed: 8 }),
    tower({ at: [-52, 0, 58], w: 12, h: 58, taper: 0.72, mat: m, seed: 9, turnY: 0.5 }),
    // terraces: an upper gallery, the ring court and the front arcade
    arcade({ at: [-46, 0, -6], rx: 74, rz: 46, from: 0.35, to: 2.9, h: 46, bays: 6, mat: m }),
    arcade({ at: [52, 0, 2], rx: 56, rz: 40, from: -3.6, to: 1.2, h: 26, bays: 9, mat: m, thick: 6 }),
    arcade({ at: [-8, 0, 30], rx: 108, rz: 52, from: 0.3, to: 2.84, h: 45, bays: 9, open: 0.62, thick: 8, mat: m }),
    // a dark wall behind the arches, so their openings read
    arcade({ at: [-8, 0, 30], rx: 80, rz: 38, from: 0.2, to: 2.94, h: 42, bays: 9, open: 0.3, rail: false, mat: 'cave' }),
    arcade({ at: [70, 0, 6], rx: 72, rz: 42, from: -0.35, to: 0.95, h: 24, bays: 5, mat: m, thick: 5 }),
    // the terrace over the front arcade, and the two flights that climb it
    deck({ at: [-8, 0, 30], rx: 108, rz: 52, y: 45, inner: 0.7, mat: m }),
    stairs({ a: [70, 0, 102], b: [48, 48, 68], w: 11, n: 10, mat: m }),
    stairs({ a: [30, 46, 50], b: [-26, 72, 0], w: 13, n: 9, mat: m }),
    coral({ at: [-160, -2, 4], size: 62, seed: 2, mat: 'coralIce', branches: 4 }), coral({ at: [132, -2, -26], size: 92, seed: 5, mat: 'coralIce', branches: 4 }),
    coral({ at: [150, -2, 24], size: 42, seed: 8, mat: 'coralRust' }), coral({ at: [134, -2, 42], size: 30, seed: 9, mat: 'coralTeal', branches: 4 }),
    coral({ at: [-118, -2, 62], size: 22, seed: 4, mat: 'coralTeal' }),
    ...garden({ spots: [[-168, 26], [-146, 52], [-96, 80], [122, 58], [146, 8], [108, 74], [-176, -18], [160, -28]], seed: 201, mats: ['coralIce', 'coralPale', 'coralTeal', 'coralRust'] }),
    ...rubble({ rx: 180, rz: 110, n: 30, seed: 11, mat: 'ground' }),
  ];
}

function chitinCore() {
  const m = 'chitin', base = { rx: 108, rz: 70, depth: 98, seed: 21 };
  const parts = [rock({ ...base, mat: 'chitinRock', top: 'chitinGround' }), ...drips({ ...base, mat: 'chitinRock', n: 6 })];
  // a ribcage: pointed arches shrinking towards the back, tied by a knuckled spine
  const spine = [];
  for (let i = 0; i < 7; i++) {
    const k = i / 6, z = 40 - i * 17, cx = -14 + i * 2, h = 96 + Math.sin(k * 2.6 + 0.35) * 40, w = 46 + Math.sin(k * 2.8 + 0.3) * 14;
    for (const s of [-1, 1]) {
      const pts = [];
      for (let j = 0; j <= 9; j++) { const t = j / 9, a = t * Math.PI * 0.5; pts.push([cx + s * w * Math.cos(a * (0.9 + 0.1 * t)) * (1 + Math.sin(t * Math.PI) * 0.12), h * Math.sin(a) ** 0.82, z + Math.sin(t * Math.PI) * 4]); }
      parts.push(bone({ pts, r0: 5.2, r1: 2.6, knots: 0, mat: m }));
    }
    spine.push([cx, h, z]);
    parts.push(bone({ pts: [[cx, h - 2, z], [cx + (rand(i) - 0.5) * 9, h + 16, z + 3]], r0: 4.6, r1: 1.5, mat: m }));
  }
  parts.push(bone({ pts: spine, r0: 5.4, knots: 1, mat: m }));
  for (const y of [0.45, 0.72]) for (const s of [-1, 1]) parts.push(bone({ pts: spine.map(([x, h, z], i) => [x + s * (46 + Math.sin((i / 6) * 2.8 + 0.3) * 14) * Math.sqrt(1 - y * y) * 1.02, h * y, z]), r0: 1.9, mat: m }));
  parts.push(
    bone({ pts: [[36, 0, 46], [42, 34, 46], [40, 60, 44]], r0: 7, r1: 2.5, mat: m }), bone({ pts: [[60, 0, 24], [68, 30, 20], [64, 50, 18]], r0: 5.5, r1: 2, mat: m }),
    stairs({ a: [20, 0, 58], b: [-14, 22, 14], w: 19, n: 6, mat: 'chitinGround' }),
    coral({ at: [-78, -2, 14], size: 46, seed: 31 }), coral({ at: [74, -2, 6], size: 52, seed: 33 }),
    coral({ at: [72, -2, 36], size: 22, seed: 35, mat: 'coralRust' }), coral({ at: [88, -2, 24], size: 18, seed: 36, mat: 'coralTeal' }),
    ...garden({ spots: [[-92, 26], [-70, 46], [-40, 62], [62, 48], [92, 4], [80, -24], [-86, -22]], seed: 231, mats: ['coralIce', 'coralPale', 'coralTeal', 'coralSand'], size: 25 }),
    ...rubble({ rx: 104, rz: 66, n: 22, seed: 41, mat: 'chitinGround', size: 4.5 }),
  );
  return parts;
}

function stoneReliquary() {
  const m = 'stone', base = { rx: 108, rz: 70, depth: 100, seed: 51 };
  const block = (at, w, d, h, extra = {}) => tower({ at, w, d, h, taper: 0.88, flare: 0.05, round: 0.08, wear: 1.7, mat: m, seed: at[0], ...extra });
  return [
    rock({ ...base, mat: 'stoneRock', top: 'stoneGround' }), ...drips({ ...base, mat: 'stoneRock', n: 6 }),
    block([2, 0, -18], 40, 32, 62, { windows: [[0.04, 0.74, 0.38, 'f']] }),
    block([0, 58, -20], 30, 24, 52, { windows: [[0.14, 0.66, 0.24, 'f']] }),
    block([-1, 106, -20], 24, 20, 40, { taper: 0.72 }),
    block([38, 0, -26], 15, 17, 94, { turnY: 0.1 }), block([-36, 0, -24], 13, 14, 66, {}),
    block([-62, 0, 0], 8, 9, 66, { turnY: 0.3 }), block([68, 0, -6], 9, 8, 58, { turnY: -0.4 }), block([30, 0, 22], 8, 7, 26, {}), block([-28, 0, 24], 7, 8, 30, {}),
    stairs({ a: [-24, 0, 66], b: [0, 30, 14], w: 22, n: 9, mat: 'stoneGround' }),
    coral({ at: [-80, -2, 18], size: 52, seed: 61, mat: 'coralPale', branches: 4 }), coral({ at: [82, -2, 30], size: 24, seed: 62, mat: 'coralIce', branches: 4 }),
    ...garden({ spots: [[-96, 4], [-70, 42], [-48, 58], [56, 52], [90, 20], [-80, -26]], seed: 261, mats: ['coralPale', 'coralIce', 'coralSand'], size: 25 }),
    ...rubble({ rx: 104, rz: 66, n: 34, seed: 63, mat: 'stone', size: 7 }),
  ];
}

function abyssalVault() {
  const m = 'basalt', base = { rx: 196, rz: 116, depth: 180, seed: 71 };
  const shard = (at, w, h, extra = {}) => tower({ at, w, d: w * 0.85, h, taper: 0.55, flare: 0.3, round: 0.1, wear: 3.4, mat: m, seed: at[0] + h, ...extra });
  const under = rock({ ...base, mat: 'vaultRock', top: 'vaultGround' });
  const stone = under.matAt;
  under.matAt = (x, y, z) => { const at = stone(x, y, z); return at === 'vaultRock' && x > 30 + fbm(x * 0.03, y * 0.03, 0) * 60 && y < -40 ? 'ember' : at; };
  return [
    under, ...drips({ ...base, mat: 'vaultRock', n: 12 }),
    shard([74, 0, -38], 34, 236, { windows: [[0.06, 0.36, 0.5, 'f'], [0.56, 0.2, 0.22, 'f']], turnY: 0.12 }),
    shard([42, 0, -30], 17, 172, { turnY: -0.2 }), shard([112, 0, -34], 20, 150, { turnY: 0.35 }), shard([10, 0, -40], 14, 122, { windows: [[0.1, 0.4, 0.4, 'f']] }),
    shard([134, 0, 8], 10, 66), shard([-22, 0, -52], 10, 52),
    // the bridge and the undercroft
    part(m, [-92, -4, -16], [42, 48, 22], (x, y, z) => {
      const deck = 38 - ((x + 25) / 70) ** 2 * 26;
      return max(box(x + 25, y - 20, z - 3, 64, 24, 13, 2), y - deck, -arch(x + 25, y + 2, 34, deck - 9)) + noise(x * 0.1, y * 0.1, z * 0.1) * 2;
    }),
    arcade({ at: [30, 0, 18], rx: 92, rz: 54, from: 0.35, to: 2.5, h: 46, bays: 7, open: 0.64, thick: 8, mat: m }),
    arcade({ at: [30, 0, 18], rx: 68, rz: 40, from: 0.25, to: 2.6, h: 43, bays: 6, open: 0.3, rail: false, mat: 'cave' }),
    deck({ at: [30, 0, 18], rx: 92, rz: 54, y: 46, inner: 0.55, mat: 'vaultGround' }),
    stairs({ a: [-52, 0, 70], b: [-28, 30, 22], w: 17, n: 7, mat: 'vaultGround' }),
    stairs({ a: [-12, 22, 8], b: [34, 54, -16], w: 12, n: 8, mat: 'vaultGround' }),
    ...tubes({ at: [-132, -2, 2], n: 6, h: 66, r: 8, seed: 81, mat: 'sponge' }),
    coral({ at: [-64, -2, -34], size: 62, seed: 83, mat: 'coralSand' }), coral({ at: [152, -2, -12], size: 112, seed: 85 }),
    coral({ at: [168, -2, 30], size: 38, seed: 87, mat: 'coralRose', branches: 4 }), coral({ at: [-120, -2, 44], size: 24, seed: 89, mat: 'coralPale', branches: 5 }),
    coral({ at: [-86, -2, 52], size: 22, seed: 90, mat: 'coralTeal', branches: 5 }), coral({ at: [-20, -2, 78], size: 26, seed: 91, mat: 'coralTeal', branches: 5 }),
    coral({ at: [128, -2, 56], size: 26, seed: 92, mat: 'coralRose', branches: 5 }),
    dome({ at: [62, 6, 68], r: 30, mat: 'brain' }), dome({ at: [104, 2, 48], r: 14, mat: 'brain' }),
    ...[[-150, 34, 'coralPale'], [-104, 72, 'coralIce'], [-58, 84, 'coralIce'], [8, 92, 'coralTeal'], [104, 76, 'coralRose'], [160, 4, 'coralIce']].map(([x, z, mat], i) => coral({ at: [x, -2, z], size: 22, seed: 120 + i, mat, branches: 5, spread: 1.2 })),
    ...garden({ spots: [[-172, 8], [-138, 50], [-92, 82], [-40, 96], [44, 98], [132, 36], [176, -8], [-112, -46], [-168, -28]], seed: 291, mats: ['coralIce', 'coralPale', 'coralRose', 'coralTeal'], size: 34 }),
    ...rubble({ rx: 190, rz: 112, n: 36, seed: 93, mat: 'vaultGround', size: 7 }),
  ];
}

/** Brass cage of the warning lantern, along x, radius 1 ≈ 36 px. */
function lantern() {
  const ring = (x, R, t, wide = 1.6) => part('brass', [x - t * wide - 1, -R - t - 1, -R - t - 1], [x + t * wide + 1, R + t + 1, R + t + 1], (px, y, z) => hypot2(hypot2(y, z) - R, max(abs(px - x) - t * wide, 0)) - t);
  const parts = [ring(-36, 36, 4.6, 1.3), ring(37, 36, 4.6, 1.3), ring(-29, 40, 2), ring(30, 40, 2), ring(-47, 24, 3.4), ring(48, 24, 3.4)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.35, y = Math.cos(a) * 40, z = Math.sin(a) * 40;
    parts.push(bone({ pts: [[-37, y, z], [38, y, z]], r0: 2.5, mat: 'brass' }));
    parts.push(bone({ pts: [[-48, y * 0.6, z * 0.6], [-37, y * 0.9, z * 0.9]], r0: 2, mat: 'brass' }), bone({ pts: [[49, y * 0.6, z * 0.6], [38, y * 0.9, z * 0.9]], r0: 2, mat: 'brass' }));
    for (const x of [-30, 31]) parts.push(part('brass', [x - 3.5, y * 1.09 - 3.5, z * 1.09 - 3.5], [x + 3.5, y * 1.09 + 3.5, z * 1.09 + 3.5], (px, py, pz) => hypot3(px - x, py - y * 1.09, pz - z * 1.09) - 2.7));
  }
  return parts;
}
MATERIALS.brass = [0.55, 0.38, 0.16];

export const MODELS = [bonePorcelain, chitinCore, stoneReliquary, abyssalVault, lantern];

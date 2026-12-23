// The WGSL of the path tracer. Everything in the scene is analytic (planes, a slab with holes, tori, height fields
// and distance fields), so there is no triangle and no acceleration structure: each ray is solved exactly.
import { PEAK_R, WAVE_N } from '../sim.js';
import { SX, SZ, Z0, GRID } from './layout.js';

export const TILE = 256;

// One quad per peak, added up into the splat atlas as v^3 (the same p-norm blend as the raster pool).
export const SPLAT = /* wgsl */`
struct Atlas { size: vec2f, pad: vec2f }
@group(0) @binding(0) var<uniform> atlas: Atlas;
struct Out { @builtin(position) pos: vec4f, @location(0) d: vec2f, @location(1) @interpolate(flat) amp: f32, @location(2) @interpolate(flat) form: vec2f }
fn toClip(px: vec2f) -> vec4f { return vec4f(px.x / atlas.size.x * 2.0 - 1.0, 1.0 - px.y / atlas.size.y * 2.0, 0.0, 1.0); }
const CORNERS = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1));
// a: tile origin in pixels, centre in the unit disk; b: amplitude, radius, needle, soft
@vertex fn vs(@builtin(vertex_index) v: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> Out {
  let k = CORNERS[v];
  let p = a.zw + k * b.y;
  var o: Out;
  o.pos = toClip(a.xy + (p + 1.0) * 0.5 * ${TILE}.0);
  o.d = k;
  o.amp = b.x;
  o.form = b.zw;
  return o;
}
@fragment fn fs(i: Out) -> @location(0) vec4f {
  let q = length(i.d);
  if (q >= 1.0) { discard; }
  let eps = 0.085;
  let s = 1.0 - (sqrt(q * q + eps * eps) - eps) / (sqrt(1.0 + eps * eps) - eps);
  var h = s * s * (0.35 + 0.65 * s);
  if (i.form.x > 0.0) { h = mix(h, s * s * s * s, i.form.x); }
  if (i.form.y > 0.0) { h = mix(h, (1.0 - q * q) * (1.0 - q * q), i.form.y); }
  let v = i.amp * h;
  return vec4f(v * v * v, 0, 0, 0);
}
@vertex fn vsClear(@builtin(vertex_index) v: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> @builtin(position) vec4f {
  return toClip(a.xy + (CORNERS[v] + 1.0) * 0.5 * ${TILE}.0);
}
@fragment fn fsClear() -> @location(0) vec4f { return vec4f(0); }
`;
export { PEAK_R };

// Peaks, waves, rings and the dome into one height per texel, with its slope: what the rays march against.
export const COMBINE = /* wgsl */`
struct Tile { origin: vec2u, layer: u32, pad: u32, field: f32, rings: f32, time: f32, pad2: f32 }
@group(0) @binding(0) var splat: texture_2d<f32>;
@group(0) @binding(1) var<storage, read> waves: array<f32>;
@group(0) @binding(2) var out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var<uniform> tile: Tile;
const W = ${WAVE_N}u;
fn height(t: vec2i) -> f32 {
  let c = clamp(t, vec2i(0), vec2i(${TILE - 1}));
  let p = (vec2f(c) + 0.5) / ${TILE}.0 * 2.0 - 1.0;
  let r = length(p);
  if (r >= 0.985) { return 0.03; }
  let peaks = pow(max(textureLoad(splat, vec2i(tile.origin) + c, 0).r, 0.0), 1.0 / 3.0);
  let g = (p + 1.0) * 0.5 * f32(W - 1u);
  let i = min(vec2u(g), vec2u(W - 2u));
  let f = g - vec2f(i);
  let w = tile.layer * W * W + i.y * W + i.x;
  let wave = mix(mix(waves[w], waves[w + 1u], f.x), mix(waves[w + W], waves[w + W + 1u], f.x), f.y);
  let edge = max(0.0, 1.0 - (1.0 - r) * 16.0);
  let ring = sin(r * 34.0 - tile.time * 2.2) * tile.rings * 0.0065 * (1.0 - r) * min(1.0, r * 4.0);
  return peaks + wave * (1.0 - edge) + ring + tile.field * 0.045 * (1.0 - r * r) + 0.03 * edge * edge;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let t = vec2i(id.xy);
  let h = height(t);
  // slope per unit of the disk, from the texels around
  let k = ${TILE}.0 / 4.0;
  let dx = (height(t + vec2i(1, 0)) - height(t - vec2i(1, 0))) * k;
  let dz = (height(t + vec2i(0, 1)) - height(t - vec2i(0, 1))) * k;
  textureStore(out, vec2i(tile.origin) + t, vec4f(h, dx, dz, 0.0));
}
`;

// ---------------------------------------------------------------------------------------------------- the tracer
export const TRACE = /* wgsl */`
struct Frame {
  camPos: vec4f, camF: vec4f, camR: vec4f, camU: vec4f, camMap: vec4f,
  prevPos: vec4f, prevF: vec4f, prevR: vec4f, prevU: vec4f, prevMap: vec4f,
  res: vec4f,      // width, height, frame, time
  cnt: vec4f,      // pools, clusters, lights, drops
  flags: vec4f,    // camera still, dispersion, ceiling, floor
  table: vec4f,    // min x, max x, min z, max z
  atlas: vec4f,    // atlas width, height, -, -
  walls: array<vec4f, 5>,  // normal x, z, a point x, z
  tones: array<vec4f, 5>,
  reach: vec4f,    // height of the tallest thing standing in a pool
}
struct Light { c: vec4f, e1: vec4f, e2: vec4f, r: vec4f }
struct Pool { at: vec4f, liquid: vec4f, glow: vec4f, tile: vec4f } // x, z, radius, hmax | rgb, metal | rgb, power | u, v, rough, ring
struct Blob { p: vec4f, tint: vec4f, more: vec4f } // xyz, r | rgb, film | spike
struct Cluster { s: vec4f, n: vec4u } // bounding sphere | first blob, blobs, first link, links
struct Scene { pools: array<Pool, 36>, blobs: array<Blob, 64>, links: array<vec4u, 48>, clusters: array<Cluster, 36>, drops: array<vec4f, 96>, lights: array<Light, 16>, grid: array<i32, 437> }

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> S: Scene;
@group(0) @binding(2) var heights: texture_2d<f32>;
@group(0) @binding(3) var linear: sampler;
@group(0) @binding(4) var outSpec: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var outDiff: texture_storage_2d<rgba16float, write>;
@group(0) @binding(6) var outAlb: texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var outPos: texture_storage_2d<rgba32float, write>;
@group(0) @binding(8) var outNor: texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var oldPos: texture_2d<f32>;
@group(0) @binding(10) var oldSpec: texture_2d<f32>;

const PI = 3.14159265;
const SURF = -0.07;
const FAR = 1e4;

var<private> seed: u32;
fn rand() -> f32 {
  seed = seed * 747796405u + 2891336453u;
  let w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u;
  return f32((w >> 22u) ^ w) / 4294967295.0;
}
fn hash3(p: vec3f) -> f32 {
  var q = fract(p * 0.3183099 + vec3f(0.1, 0.2, 0.3));
  q *= 17.0;
  return fract(q.x * q.y * q.z * (q.x + q.y + q.z));
}
fn noise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3f(1, 0, 0)), u.x), mix(hash3(i + vec3f(0, 1, 0)), hash3(i + vec3f(1, 1, 0)), u.x), u.y),
             mix(mix(hash3(i + vec3f(0, 0, 1)), hash3(i + vec3f(1, 0, 1)), u.x), mix(hash3(i + vec3f(0, 1, 1)), hash3(i + vec3f(1, 1, 1)), u.x), u.y), u.z);
}
fn fbm(p: vec3f) -> f32 { return noise(p) * 0.55 + noise(p * 2.7) * 0.3 + noise(p * 7.9) * 0.15; }

struct Hit {
  t: f32,
  n: vec3f,
  albedo: vec3f, // what scatters
  f0: vec3f,     // what mirrors, head on
  rough: f32,
  emit: vec3f,
  id: f32,       // which thing, so history is never borrowed from another
}

fn lightHit(ro: vec3f, rd: vec3f, h: ptr<function, Hit>) {
  for (var i = 0u; i < u32(F.cnt.z); i++) {
    let l = S.lights[i];
    let n = cross(l.e1.xyz, l.e2.xyz);
    let d = dot(rd, n);
    if (d >= -1e-6) { continue; }
    let t = dot(l.c.xyz - ro, n) / d;
    if (t <= 0.001 || t >= (*h).t) { continue; }
    let p = ro + rd * t - l.c.xyz;
    let u = dot(p, l.e1.xyz) / dot(l.e1.xyz, l.e1.xyz);
    let v = dot(p, l.e2.xyz) / dot(l.e2.xyz, l.e2.xyz);
    if (u < 0.0 || u > 1.0 || v < 0.0 || v > 1.0) { continue; }
    // a soft box is a little brighter in the middle
    let edge = smoothstep(0.0, 0.06, min(u, 1.0 - u)) * smoothstep(0.0, 0.12, min(v, 1.0 - v));
    let hot = 1.0 - 0.3 * (pow(2.0 * u - 1.0, 2.0) + pow(2.0 * v - 1.0, 2.0)) * 0.5;
    (*h).t = t; (*h).n = normalize(n); (*h).emit = l.r.rgb * mix(0.55, 1.0, edge) * hot;
    (*h).albedo = vec3f(0); (*h).f0 = vec3f(0); (*h).id = 1.0;
  }
}

fn roomHit(ro: vec3f, rd: vec3f, h: ptr<function, Hit>) {
  var t = FAR;
  var which = -1;
  for (var i = 0; i < 5; i++) {
    let w = F.walls[i];
    let n = vec3f(w.x, 0.0, w.y);
    let d = dot(rd, n);
    if (d < -1e-6) {
      let s = max(0.0, dot(ro - vec3f(w.z, 0.0, w.w), n) / -d);
      if (s < t) { t = s; which = i; }
    }
  }
  if (rd.y < -1e-6) { let s = (F.flags.w - ro.y) / rd.y; if (s > 0.0 && s < t) { t = s; which = 5; } }
  if (rd.y > 1e-6) { let s = (F.flags.z - ro.y) / rd.y; if (s > 0.0 && s < t) { t = s; which = 6; } }
  if (t >= (*h).t || which < 0) { return; }
  let p = ro + rd * t;
  (*h).t = t; (*h).emit = vec3f(0); (*h).f0 = vec3f(0); (*h).rough = 1.0;
  if (which < 5) {
    let w = F.walls[which];
    (*h).n = vec3f(w.x, 0.0, w.y);
    // panels of fine plaster, with their joints and a skirting
    let along = dot(p.xz - w.zw, vec2f(w.y, -w.x));
    let joint = smoothstep(0.006, 0.016, abs(fract(along / 2.9) - 0.5) * 2.9);
    var a = F.tones[which].rgb * (0.94 + 0.12 * fbm(p * 3.1)) * mix(0.6, 1.0, joint);
    if (p.y < F.flags.w + 0.22) { a = vec3f(0.012); }
    if (p.y > F.flags.z - 0.38 && p.y < F.flags.z - 0.22) { a = vec3f(0.006); }
    (*h).albedo = a; (*h).id = 2.0 + f32(which) * 0.1;
  } else if (which == 5) {
    // polished concrete in large slabs
    let cell = abs(fract(p.xz / 3.2) - 0.5) * 3.2;
    let joint = smoothstep(0.006, 0.018, min(cell.x, cell.y));
    let cloud = fbm(p * 0.9);
    (*h).n = vec3f(0, 1, 0);
    (*h).albedo = vec3f(0.17, 0.172, 0.18) * (0.72 + 0.6 * cloud) * (0.93 + 0.14 * noise(p * 38.0)) * mix(0.45, 1.0, joint);
    (*h).f0 = vec3f(0.04) * joint;
    (*h).rough = 0.16 + 0.2 * noise(p * 2.3 + 7.0);
    (*h).id = 3.0;
  } else {
    let cell = abs(fract(p.xz / 2.4) - 0.5) * 2.4;
    (*h).n = vec3f(0, -1, 0);
    (*h).albedo = vec3f(0.3) * mix(0.6, 1.0, smoothstep(0.006, 0.02, min(cell.x, cell.y)));
    (*h).id = 4.0;
  }
}

/** The pool of a cell of the lattice, or -1. */
fn poolIn(col: i32, row: i32) -> i32 {
  if (abs(col) > ${GRID.cols >> 1} || abs(row) > ${GRID.rows >> 1}) { return -1; }
  return S.grid[(row + ${GRID.rows >> 1}) * ${GRID.cols} + col + ${GRID.cols >> 1}];
}

/** The pool a point of the table top is over, or -1. */
fn holeAt(p: vec2f) -> i32 {
  // pools only sit on cells where column + row is odd, so only one can be this near
  let col = i32(round(p.x / ${SX}));
  let v = (p.y - ${Z0}) / ${SZ};
  var row = i32(floor(v));
  if (((col + row) & 1) == 0) { row += 1; }
  let i = poolIn(col, row);
  if (i < 0) { return -1; }
  let a = S.pools[i].at;
  let d = p - a.xy;
  return select(-1, i, dot(d, d) < a.z * a.z * 1.0816);
}

fn stone(p: vec3f) -> vec3f {
  let vein = smoothstep(0.55, 0.75, fbm(p * 1.3 + fbm(p * 0.6) * 3.0));
  return vec3f(0.07, 0.072, 0.078) * (0.85 + 0.35 * fbm(p * 14.0)) + vec3f(0.018) * vein;
}

fn tableHit(ro: vec3f, rd: vec3f, h: ptr<function, Hit>) {
  let lo = vec3f(F.table.x, -1.5, F.table.z);
  let hi = vec3f(F.table.y, 0.0, F.table.w);
  if (ro.y > 0.0 && rd.y < -1e-6) {
    let t = -ro.y / rd.y;
    let p = ro + rd * t;
    if (t < (*h).t && p.x > lo.x && p.x < hi.x && p.z > lo.z && p.z < hi.z && holeAt(p.xz) < 0) {
      let edge = min(min(p.x - lo.x, hi.x - p.x), min(p.z - lo.z, hi.z - p.z));
      (*h).t = t; (*h).emit = vec3f(0); (*h).id = 5.0;
      (*h).n = normalize(vec3f((noise(p * 60.0) - 0.5) * 0.008, 1.0, (noise(p * 60.0 + 9.0) - 0.5) * 0.008));
      (*h).albedo = stone(p); (*h).f0 = vec3f(0.045);
      (*h).rough = 0.2 + 0.14 * fbm(p * 3.0) - select(0.0, 0.14, edge < 0.02);
    }
  }
  // the four sides
  for (var i = 0; i < 4; i++) {
    let axis = i / 2;
    let side = f32(i % 2);
    var n = vec3f(0);
    var at: f32;
    var t: f32;
    if (axis == 0) { n.x = side * 2.0 - 1.0; at = select(lo.x, hi.x, side > 0.5); if (rd.x * n.x >= 0.0) { continue; } t = (at - ro.x) / rd.x; }
    else { n.z = side * 2.0 - 1.0; at = select(lo.z, hi.z, side > 0.5); if (rd.z * n.z >= 0.0) { continue; } t = (at - ro.z) / rd.z; }
    if (t <= 0.001 || t >= (*h).t) { continue; }
    let p = ro + rd * t;
    let along = select(p.z, p.x, axis == 1);
    let inside = select((p.z > lo.z) && (p.z < hi.z), (p.x > lo.x) && (p.x < hi.x), axis == 1);
    if (!inside || p.y > 0.0 || p.y < -1.5) { continue; }
    (*h).t = t; (*h).n = n; (*h).id = 6.0 + f32(i) * 0.1; (*h).emit = vec3f(0);
    (*h).albedo = stone(p) * 0.9; (*h).f0 = vec3f(0.04); (*h).rough = 0.34;
    // a line of light under the top edge, joints and a dark foot: what makes the sides a piece of furniture
    let joint = abs(fract(along / 2.15) - 0.5) * 2.15;
    if (p.y < -1.3 || (p.y < -0.22 && joint > 1.069)) { (*h).albedo = vec3f(0.004); (*h).f0 = vec3f(0.01); }
    if (abs(p.y + 0.2) < 0.007) { (*h).emit = vec3f(0.55, 0.57, 0.6); (*h).albedo = vec3f(0); (*h).f0 = vec3f(0); }
  }
}

fn heightAt(i: i32, p: vec2f) -> vec3f {
  let pool = S.pools[i];
  let r = pool.at.z * 0.985;
  let local = clamp((p - pool.at.xy) / r * 0.5 + 0.5, vec2f(0.002), vec2f(0.998));
  let uv = (pool.tile.xy + local * ${TILE}.0) / F.atlas.xy;
  return textureSampleLevel(heights, linear, uv, 0.0).xyz;
}

/** The liquid of one pool: a height field inside a cylinder. */
fn liquidHit(i: i32, ro: vec3f, rd: vec3f, h: ptr<function, Hit>) {
  let pool = S.pools[i];
  let c = pool.at.xy;
  let r = pool.at.z * 0.985;
  let top = SURF + pool.at.w * pool.at.z * 0.985 + 0.01;
  let o = ro.xz - c;
  let a = dot(rd.xz, rd.xz);
  var t0 = 0.001;
  var t1 = (*h).t;
  if (a > 1e-9) {
    let b = dot(o, rd.xz);
    let d = b * b - a * (dot(o, o) - r * r);
    if (d <= 0.0) { return; }
    t0 = max(t0, (-b - sqrt(d)) / a);
    t1 = min(t1, (-b + sqrt(d)) / a);
  } else if (dot(o, o) > r * r) { return; }
  if (abs(rd.y) > 1e-6) {
    let ya = (top - ro.y) / rd.y;
    let yb = (SURF - 0.06 - ro.y) / rd.y;
    t0 = max(t0, min(ya, yb));
    t1 = min(t1, max(ya, yb));
  } else if (ro.y > top) { return; }
  if (t1 <= t0) { return; }
  var t = t0;
  var prev = t0;
  var found = false;
  let scale = r;
  for (var k = 0; k < 72; k++) {
    let p = ro + rd * t;
    let gap = p.y - (SURF + heightAt(i, p.xz).x * scale);
    if (gap < 0.0) { found = true; break; }
    prev = t;
    if (t >= t1) { break; }
    // never further than a needle is wide
    t = min(t1, t + clamp(gap * 0.4, 0.006, 0.06));
  }
  if (!found) { return; }
  var lo = prev;
  var hi = t;
  for (var k = 0; k < 6; k++) {
    let m = (lo + hi) * 0.5;
    let p = ro + rd * m;
    if (p.y - (SURF + heightAt(i, p.xz).x * scale) < 0.0) { hi = m; } else { lo = m; }
  }
  t = lo;
  if (t >= (*h).t) { return; }
  let p = ro + rd * t;
  let s = heightAt(i, p.xz);
  (*h).t = t; (*h).n = normalize(vec3f(-s.y, 1.0, -s.z)); (*h).emit = vec3f(0);
  // busy liquid is a black oil with the colour of what is going on in it; calm liquid is mercury
  let tint = pool.liquid.rgb;
  let metal = pool.liquid.a;
  (*h).f0 = mix(mix(vec3f(0.045), tint, 0.42), tint * 0.9 + 0.04, metal);
  (*h).albedo = tint * 0.075 * (1.0 - metal);
  (*h).rough = pool.tile.z;
  (*h).id = 20.0 + f32(i);
}

/** Rim, dish and the ring of light inside it. */
fn vesselHit(i: i32, ro: vec3f, rd: vec3f, h: ptr<function, Hit>) {
  let pool = S.pools[i];
  let c = pool.at.xy;
  let R = pool.at.z;
  let o = ro.xz - c;
  let a = dot(rd.xz, rd.xz);
  let b = dot(o, rd.xz);
  if (a > 1e-9 && dot(o, o) - b * b / a > R * R * 1.32) { return; }

  // inside of the dish
  let wr = R * 1.04;
  if (a > 1e-9) {
    let d = b * b - a * (dot(o, o) - wr * wr);
    if (d > 0.0) {
      let t = (-b + sqrt(d)) / a;
      let p = ro + rd * t;
      if (t > 0.001 && t < (*h).t && p.y < 0.0 && p.y > -0.32) {
        let n = -normalize(vec3f(p.x - c.x, 0.0, p.z - c.y));
        (*h).t = t; (*h).n = n; (*h).emit = vec3f(0); (*h).albedo = vec3f(0);
        (*h).f0 = vec3f(0.32, 0.33, 0.35); (*h).rough = 0.18; (*h).id = 7.0;
        if (p.y > -0.052 && p.y < -0.02) { (*h).emit = pool.glow.rgb * pool.glow.a; (*h).f0 = vec3f(0); }
      }
    }
  }
  if (rd.y < -1e-6) {
    let t = (-0.32 - ro.y) / rd.y;
    let p = ro + rd * t;
    if (t > 0.001 && t < (*h).t && distance(p.xz, c) < wr) {
      (*h).t = t; (*h).n = vec3f(0, 1, 0); (*h).emit = vec3f(0); (*h).albedo = vec3f(0.01); (*h).f0 = vec3f(0.2); (*h).rough = 0.3; (*h).id = 7.0;
    }
  }

  // the rim: a flattened torus, marched only where the ray crosses its slab
  var t0 = 0.001;
  var t1 = (*h).t;
  if (abs(rd.y) > 1e-6) {
    let ya = (0.046 - ro.y) / rd.y;
    let yb = (-0.04 - ro.y) / rd.y;
    t0 = max(t0, min(ya, yb));
    t1 = min(t1, max(ya, yb));
  } else if (abs(ro.y) > 0.046) { return; }
  if (a > 1e-9) {
    let outer = R * 1.14;
    let d = b * b - a * (dot(o, o) - outer * outer);
    if (d <= 0.0) { return; }
    t0 = max(t0, (-b - sqrt(d)) / a);
    t1 = min(t1, (-b + sqrt(d)) / a);
  }
  if (t1 <= t0) { return; }
  let ring = R * 1.072;
  let tube = R * 0.062;
  var t = t0;
  // the open middle of the ring is crossed in one step
  var in0 = FAR;
  var in1 = -FAR;
  if (a > 1e-9) {
    let inner = R * 1.0;
    let d = b * b - a * (dot(o, o) - inner * inner);
    if (d > 0.0) { in0 = (-b - sqrt(d)) / a; in1 = (-b + sqrt(d)) / a; }
  }
  for (var k = 0; k < 32; k++) {
    if (t > in0 && t < in1) { t = in1; }
    if (t > t1) { return; }
    let p = ro + rd * t;
    let q = vec2f(length(p.xz - c) - ring, (p.y - 0.004) / 0.62);
    let d = (length(q) - tube) * 0.62;
    if (d < 0.0004) {
      if (t < (*h).t) {
        let dir = normalize(p.xz - c);
        let n = normalize(vec3f(dir.x * q.x, q.y / 0.62, dir.y * q.x));
        // brushed round its length: tiny scratches that only show in the highlights
        let grain = noise(vec3f(length(p.xz - c) * 900.0, atan2(dir.y, dir.x) * 3.0, p.y * 900.0));
        (*h).t = t; (*h).n = n; (*h).emit = vec3f(0); (*h).albedo = vec3f(0);
        (*h).f0 = vec3f(0.91, 0.92, 0.93); (*h).rough = 0.07 + 0.07 * grain; (*h).id = 8.0 + f32(i) * 0.01;
      }
      return;
    }
    t += max(d, 0.0015);
    if (t > t1) { return; }
  }
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * h * k / 6.0;
}

/** The molecule of one project: its spheres and the filaments between them. */
fn molecule(p: vec3f, c: Cluster) -> f32 {
  var d = 10.0;
  for (var i = c.n.x; i < c.n.x + c.n.y; i++) {
    let b = S.blobs[i];
    let rel = p - b.p.xyz;
    let dist = length(rel);
    let near = dist - b.p.w;
    if (near > 0.3) { d = min(d, near); continue; }
    let wob = sin(rel.y * 9.0 + F.res.w * 2.0 + f32(i)) * sin(rel.x * 8.0 - F.res.w * 1.6) * 0.0022;
    var peak = 0.0;
    if (b.more.x > 0.001) {
      // Rosensweig bristles on the twelve icosahedron axes, slowly tumbling
      let turn = F.res.w * 0.7 + f32(i);
      let co = cos(turn);
      let si = sin(turn);
      let n = abs(vec3f(rel.x * co - rel.z * si, rel.y, rel.x * si + rel.z * co) / max(dist, 1e-4));
      let axis = max(max(dot(n, vec3f(0, 0.526, 0.851)), dot(n, vec3f(0.526, 0.851, 0))), dot(n, vec3f(0.851, 0, 0.526)));
      peak = pow(axis, 30.0) * b.more.x;
    }
    d = smin(d, (near - peak + wob) * select(1.0, 0.6, peak > 0.0), 0.04);
  }
  for (var i = c.n.z; i < c.n.z + c.n.w; i++) {
    let l = S.links[i];
    let a = S.blobs[l.x].p.xyz;
    let ba = S.blobs[l.y].p.xyz - a;
    let rel = p - a;
    let h = clamp(dot(rel, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
    let neck = 1.0 - h * (1.0 - h) * 2.6;
    // one smooth drop travelling along each filament
    let bead = smoothstep(0.09, 0.0, abs(h - fract(F.res.w * 0.22 + f32(i) * 0.37))) * 0.014;
    d = smin(d, length(rel - ba * h) - (neck * 0.036 + bead), 0.085);
  }
  return d;
}

fn spheresHit(ro: vec3f, rd: vec3f, h: ptr<function, Hit>) {
  for (var ci = 0u; ci < u32(F.cnt.y); ci++) {
    let c = S.clusters[ci];
    let oc = ro - c.s.xyz;
    let b = dot(oc, rd);
    if (b * b - dot(oc, oc) + c.s.w * c.s.w <= 0.0) { continue; }
    var t = FAR;
    var end = 0.0;
    for (var i = c.n.x; i < c.n.x + c.n.y; i++) {
      let s = S.blobs[i];
      let o = ro - s.p.xyz;
      let bb = dot(o, rd);
      let grown = s.p.w * 1.25 + s.more.x + 0.05;
      let d = bb * bb - dot(o, o) + grown * grown;
      if (d > 0.0) { t = min(t, -bb - sqrt(d)); end = max(end, -bb + sqrt(d)); }
    }
    for (var i = c.n.z; i < c.n.z + c.n.w; i++) {
      // where the ray passes closest to the filament
      let a = S.blobs[S.links[i].x].p.xyz;
      let ba = S.blobs[S.links[i].y].p.xyz - a;
      let w = ro - a;
      let along = dot(rd, ba);
      let len = max(dot(ba, ba), 1e-4);
      let u = clamp((dot(ba, w) - along * dot(rd, w)) / max(len - along * along, 1e-5), 0.0, 1.0);
      let near = dot(a + ba * u - ro, rd);
      let gap = ro + rd * near - (a + ba * u);
      if (dot(gap, gap) < 0.012) { t = min(t, near - 0.2); end = max(end, near + 0.2); }
    }
    if (end <= t) { continue; }
    t = max(0.001, t);
    end = min(end, (*h).t);
    var hit = false;
    for (var k = 0; k < 56; k++) {
      if (t >= end) { break; }
      let d = molecule(ro + rd * t, c);
      if (d < 0.0006) { hit = true; break; }
      t += d * 0.85;
    }
    if (!hit) { continue; }
    let p = ro + rd * t;
    let e = vec2f(1.0, -1.0) * 0.0008;
    let n = normalize(e.xyy * molecule(p + e.xyy, c) + e.yyx * molecule(p + e.yyx, c) + e.yxy * molecule(p + e.yxy, c) + e.xxx * molecule(p + e.xxx, c));
    // what each nearby sphere is made of, by how close it is
    var tint = vec3f(0);
    var oil = 0.0;
    var sum = 1e-4;
    for (var i = c.n.x; i < c.n.x + c.n.y; i++) {
      let s = S.blobs[i];
      let w = 1.0 / pow(max(length(p - s.p.xyz) - s.p.w, 0.004), 2.0);
      tint += s.tint.rgb * w;
      oil += s.tint.a * w;
      sum += w;
    }
    tint /= sum;
    oil /= sum;
    var f0 = tint * 0.82 + 0.03;
    // thin film: on the fullest context, and on everything when the rainbow dial is turned up
    let nv = max(dot(n, -rd), 0.0);
    let sheen = cos((vec3f(0, 0.33, 0.67) + pow(1.0 - nv, 3.0) * 1.4 + n.y * 0.55 + n.x * 0.25) * PI * 2.0) * 0.5 + 0.55;
    f0 = mix(f0, sheen * 1.1, oil * 0.8 * clamp(F.flags.y, 0.0, 1.0));
    f0 = mix(f0, sheen, clamp(F.flags.y - 1.0, 0.0, 0.8));
    (*h).t = t; (*h).n = n; (*h).f0 = f0; (*h).albedo = vec3f(0); (*h).emit = vec3f(0); (*h).rough = 0.025; (*h).id = 60.0 + f32(ci);
  }
  for (var i = 0u; i < u32(F.cnt.w); i++) {
    let s = S.drops[i];
    let oc = ro - s.xyz;
    let b = dot(oc, rd);
    let disc = b * b - dot(oc, oc) + s.w * s.w;
    if (disc <= 0.0) { continue; }
    let t = -b - sqrt(disc);
    if (t <= 0.001 || t >= (*h).t) { continue; }
    (*h).t = t; (*h).n = normalize(oc + rd * t); (*h).f0 = vec3f(0.78, 0.8, 0.84); (*h).albedo = vec3f(0); (*h).emit = vec3f(0); (*h).rough = 0.04; (*h).id = 99.0;
  }
}

/** Only what is big enough to send light back: the room and the table. */
fn traceRoom(ro: vec3f, rd: vec3f) -> Hit {
  var h: Hit;
  h.t = FAR; h.id = 0.0; h.emit = vec3f(0); h.albedo = vec3f(0); h.f0 = vec3f(0); h.n = -rd; h.rough = 1.0;
  roomHit(ro, rd, &h);
  tableHit(ro, rd, &h);
  return h;
}

/** Asks only the pools under the stretch of the ray that runs at their height. */
fn poolsHit(ro: vec3f, rd: vec3f, h: ptr<function, Hit>) {
  var t0 = 0.0;
  var t1 = (*h).t;
  let top = F.reach.x;
  if (abs(rd.y) > 1e-6) {
    let ya = (top - ro.y) / rd.y;
    let yb = (-0.33 - ro.y) / rd.y;
    t0 = max(t0, min(ya, yb));
    t1 = min(t1, max(ya, yb));
  } else if (ro.y > top || ro.y < -0.33) { return; }
  if (t1 <= t0) { return; }
  let pa = ro.xz + rd.xz * t0;
  let pb = ro.xz + rd.xz * t1;
  // a pool reaches 1.14 radii out: 0.48 of a column and 0.68 of a row
  let lo = (min(pa, pb) - vec2f(0.0, ${Z0})) / vec2f(${SX}, ${SZ}) - vec2f(0.48, 0.68);
  let hi = (max(pa, pb) - vec2f(0.0, ${Z0})) / vec2f(${SX}, ${SZ}) + vec2f(0.48, 0.68);
  let first = max(vec2i(ceil(lo)), vec2i(-${GRID.cols >> 1}, -${GRID.rows >> 1}));
  let last = min(vec2i(floor(hi)), vec2i(${GRID.cols >> 1}, ${GRID.rows >> 1}));
  for (var row = first.y; row <= last.y; row++) {
    for (var col = first.x + (1 - ((first.x + row) & 1)); col <= last.x; col += 2) {
      let i = poolIn(col, row);
      if (i < 0) { continue; }
      let pool = S.pools[i];
      let o = ro.xz - pool.at.xy;
      let a = dot(rd.xz, rd.xz);
      let b = dot(o, rd.xz);
      if (a > 1e-9 && dot(o, o) - b * b / a > pool.at.z * pool.at.z * 1.32) { continue; }
      vesselHit(i, ro, rd, h);
      liquidHit(i, ro, rd, h);
    }
  }
}

fn trace(ro: vec3f, rd: vec3f) -> Hit {
  var h: Hit;
  h.t = FAR; h.id = 0.0; h.emit = vec3f(0); h.albedo = vec3f(0); h.f0 = vec3f(0); h.n = -rd; h.rough = 1.0;
  roomHit(ro, rd, &h);
  lightHit(ro, rd, &h);
  tableHit(ro, rd, &h);
  poolsHit(ro, rd, &h);
  spheresHit(ro, rd, &h);
  return h;
}

/** 0 if something stands between a point and a light. Spheres and the table are what cast the shadows that matter. */
fn visible(ro: vec3f, rd: vec3f, far: f32) -> f32 {
  for (var ci = 0u; ci < u32(F.cnt.y); ci++) {
    let c = S.clusters[ci];
    let oc = ro - c.s.xyz;
    let b = dot(oc, rd);
    if (b * b - dot(oc, oc) + c.s.w * c.s.w <= 0.0) { continue; }
    for (var i = c.n.x; i < c.n.x + c.n.y; i++) {
      let s = S.blobs[i].p;
      let o = ro - s.xyz;
      let bb = dot(o, rd);
      let d = bb * bb - dot(o, o) + s.w * s.w;
      if (d > 0.0) { let t = -bb - sqrt(d); if (t > 0.001 && t < far) { return 0.0; } }
    }
  }
  // the table over the floor and the lower walls
  if (ro.y < -0.001 && rd.y > 0.0) {
    let t = -ro.y / rd.y;
    let p = ro + rd * t;
    if (ro.y < -0.4 && p.x > F.table.x && p.x < F.table.y && p.z > F.table.z && p.z < F.table.w) { return 0.0; }
  }
  if (ro.y <= F.flags.w + 0.01) {
    let lo = vec3f(F.table.x, -1.5, F.table.z);
    let hi = vec3f(F.table.y, -0.001, F.table.w);
    let inv = 1.0 / rd;
    let a = (lo - ro) * inv;
    let b = (hi - ro) * inv;
    let n = min(a, b);
    let f = max(a, b);
    let tn = max(max(n.x, n.y), n.z);
    let tf = min(min(f.x, f.y), f.z);
    if (tf > max(tn, 0.001) && tn < far) { return 0.0; }
  }
  return 1.0;
}

/** The exact light a rectangle sends to a flat point (Lambert's polygon formula), divided by pi. */
fn rectLight(p: vec3f, n: vec3f, l: Light) -> vec3f {
  let ln = cross(l.e1.xyz, l.e2.xyz);
  if (dot(p - l.c.xyz, ln) <= 0.0) { return vec3f(0); }
  let v0 = normalize(l.c.xyz - p);
  let v1 = normalize(l.c.xyz + l.e1.xyz - p);
  let v2 = normalize(l.c.xyz + l.e1.xyz + l.e2.xyz - p);
  let v3 = normalize(l.c.xyz + l.e2.xyz - p);
  var s = vec3f(0);
  let q = array<vec3f, 5>(v0, v1, v2, v3, v0);
  for (var i = 0; i < 4; i++) {
    let c = cross(q[i], q[i + 1]);
    let len = length(c);
    if (len > 1e-6) { s += c / len * acos(clamp(dot(q[i], q[i + 1]), -1.0, 1.0)); }
  }
  return l.r.rgb * max(0.0, abs(dot(s, n))) * select(0.0, 1.0, dot(l.c.xyz + (l.e1.xyz + l.e2.xyz) * 0.5 - p, n) > 0.0) / (2.0 * PI);
}

/** The glow of the ring of light inside the pools, as it falls on what is near. */
fn poolGlow(p: vec3f, n: vec3f) -> vec3f {
  var sum = vec3f(0);
  // the rings within two radii: two columns and at most three rows of the lattice
  let at = (p.xz - vec2f(0.0, ${Z0})) / vec2f(${SX}, ${SZ});
  let col0 = i32(floor(at.x));
  for (var col = col0; col <= col0 + 1; col++) {
    for (var row = i32(ceil(at.y - 1.18)); row <= i32(floor(at.y + 1.18)); row++) {
      if (((col + row) & 1) == 0) { continue; }
      let i = poolIn(col, row);
      if (i < 0) { continue; }
      let pool = S.pools[i];
      let d = p.xz - pool.at.xy;
      let r = length(d);
      if (r > pool.at.z * 2.0) { continue; }
      // nearest point of the ring
      let q = vec3f(pool.at.x, -0.036, pool.at.y) + vec3f(d.x, 0.0, d.y) * (pool.at.z * 1.0 / max(r, 1e-3));
      let v = q - p;
      let dist2 = dot(v, v);
      let facing = max(0.0, dot(n, v) / sqrt(dist2 + 1e-5));
      sum += pool.glow.rgb * pool.glow.a * facing * 0.016 / (dist2 + 0.016);
    }
  }
  return sum;
}

/** The same, near enough, for what is only seen second-hand: each rectangle as a disc seen from its middle. */
fn roughly(p: vec3f, n: vec3f) -> vec3f {
  var e = vec3f(0);
  for (var i = 0u; i < u32(F.cnt.z); i++) {
    let l = S.lights[i];
    let v = l.c.xyz + (l.e1.xyz + l.e2.xyz) * 0.5 - p;
    let d2 = dot(v, v);
    let face = cross(l.e1.xyz, l.e2.xyz);
    let area = length(face);
    let cs = max(0.0, dot(n, v)) * max(0.0, -dot(face, v)) / (area * d2);
    e += l.r.rgb * cs * area / (PI * d2 + area);
  }
  return e + poolGlow(p, n);
}

/** Direct light with soft shadows: the exact unshadowed amount, times whether one light drawn by its share is seen. */
fn direct(p: vec3f, n: vec3f) -> vec3f {
  var e: array<vec3f, 16>;
  var total = vec3f(0);
  var weight = 0.0;
  let count = u32(F.cnt.z);
  for (var i = 0u; i < count; i++) {
    e[i] = rectLight(p, n, S.lights[i]);
    total += e[i];
    weight += dot(e[i], vec3f(0.333));
  }
  var vis = 1.0;
  if (weight > 1e-5) {
    var pick = rand() * weight;
    var i = 0u;
    for (; i + 1u < count; i++) { pick -= dot(e[i], vec3f(0.333)); if (pick <= 0.0) { break; } }
    let l = S.lights[i];
    let q = l.c.xyz + l.e1.xyz * rand() + l.e2.xyz * rand();
    let d = q - p;
    let far = length(d);
    vis = visible(p + n * 0.002, d / far, far - 0.01);
  }
  return total * vis + poolGlow(p, n);
}

fn basis(n: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}
fn cosineDir(n: vec3f) -> vec3f {
  let r = sqrt(rand());
  let a = rand() * 2.0 * PI;
  return basis(n) * vec3f(r * cos(a), r * sin(a), sqrt(max(0.0, 1.0 - r * r)));
}
/** A facet of a GGX surface as this direction sees it (visible normals). */
fn facet(n: vec3f, v: vec3f, rough: f32) -> vec3f {
  let a = rough * rough;
  if (a < 0.003) { return n; }
  let m = basis(n);
  let lv = vec3f(dot(v, m[0]), dot(v, m[1]), dot(v, n));
  let vh = normalize(vec3f(a * lv.x, a * lv.y, max(lv.z, 1e-4)));
  let len = vh.x * vh.x + vh.y * vh.y;
  var t1 = vec3f(1, 0, 0);
  if (len > 0.0) { t1 = vec3f(-vh.y, vh.x, 0.0) / sqrt(len); }
  let t2 = cross(vh, t1);
  let r = sqrt(rand());
  let phi = 2.0 * PI * rand();
  let p1 = r * cos(phi);
  let s = 0.5 * (1.0 + vh.z);
  let p2 = (1.0 - s) * sqrt(max(0.0, 1.0 - p1 * p1)) + s * r * sin(phi);
  let nh = p1 * t1 + p2 * t2 + sqrt(max(0.0, 1.0 - p1 * p1 - p2 * p2)) * vh;
  return normalize(m * vec3f(a * nh.x, a * nh.y, max(1e-4, nh.z)));
}
fn fresnel(f0: vec3f, c: f32) -> vec3f {
  let k = pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
  // a surface that barely mirrors head on mirrors everything at grazing
  return f0 + (1.0 - f0) * k;
}

/** Whether the ray of a pixel passes through the space where some molecule floats. */
fn nearSpheres(px: vec2u) -> bool {
  let uv = (vec2f(px) + 0.5) / F.res.xy;
  let rd = normalize(F.camF.xyz + F.camR.xyz * (uv.x * F.camMap.x + F.camMap.y) + F.camU.xyz * (uv.y * F.camMap.z + F.camMap.w));
  for (var i = 0u; i < u32(F.cnt.y); i++) {
    let s = S.clusters[i].s;
    let oc = F.camPos.xyz - s.xyz;
    let b = dot(oc, rd);
    if (b * b - dot(oc, oc) + s.w * s.w > 0.0) { return true; }
  }
  return false;
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2u(F.res.xy);
  if (id.x >= size.x || id.y >= size.y) { return; }
  // what does not move and has been looked at long enough is only looked at again one frame in four
  if (F.flags.x > 0.5) {
    let was = textureLoad(oldPos, vec2i(id.xy), 0).w;
    let seen = textureLoad(oldSpec, vec2i(id.xy), 0).a;
    // and what moves, every other frame, in a checkerboard
    let rest = was > 0.0 && was < 20.0 && seen > 40.0 && ((id.x + 2u * id.y + u32(F.res.z)) & 3u) != 0u;
    let turn = was >= 20.0 && was < 60.0 && seen > 2.0 && ((id.x + id.y + u32(F.res.z)) & 1u) != 0u;
    // a sphere that bobs over a still background would leave a dotted trail: near one, every frame counts
    if (turn || (rest && !nearSpheres(id.xy))) {
      textureStore(outSpec, vec2i(id.xy), vec4f(0));
      return;
    }
  }
  seed = (id.x * 1973u) ^ (id.y * 9277u) ^ (u32(F.res.z) * 26699u);
  rand();
  let jitter = vec2f(rand(), rand()) - 0.5;
  let uv = (vec2f(id.xy) + 0.5 + jitter) / F.res.xy;
  let ndc = vec2f(uv.x * F.camMap.x + F.camMap.y, uv.y * F.camMap.z + F.camMap.w);
  var ro = F.camPos.xyz;
  var rd = normalize(F.camF.xyz + F.camR.xyz * ndc.x + F.camU.xyz * ndc.y);
  if (F.camPos.w > 0.0) {
    // a real lens: sharp at the distance of what is looked at
    let focal = ro + rd * (F.camF.w / dot(rd, F.camF.xyz));
    let r = sqrt(rand()) * F.camPos.w;
    let a = rand() * 2.0 * PI;
    ro += normalize(F.camR.xyz) * r * cos(a) + normalize(F.camU.xyz) * r * sin(a);
    rd = normalize(focal - ro);
  }

  var h = trace(ro, rd);
  let first = h;
  let firstPos = ro + rd * h.t;
  var spec = h.emit;
  var diff = vec3f(0);
  var albedo = vec3f(0);
  var through = vec3f(1);

  if (h.id != 1.0) {
    let p = firstPos;
    var n = h.n;
    if (dot(n, rd) > 0.0) { n = -n; }
    let nv = max(dot(n, -rd), 1e-4);
    if (h.albedo.x + h.albedo.y + h.albedo.z > 0.0) {
      albedo = h.albedo * (1.0 - fresnel(h.f0, nv));
      diff = direct(p + n * 0.001, n);
      // one bounce of the light that the room sends back
      let d = cosineDir(n);
      let g = traceRoom(p + n * 0.002, d);
      var back = vec3f(0);
      if (g.albedo.x + g.albedo.y + g.albedo.z > 0.0) {
        let q = p + n * 0.002 + d * g.t;
        var gn = g.n;
        if (dot(gn, d) > 0.0) { gn = -gn; }
        back = g.albedo * (roughly(q + gn * 0.002, gn) + 0.07);
      }
      // what the later bounces would add, as an even glow
      diff += min(back, vec3f(2.5)) + vec3f(0.07);
    }
  }

  // follow the mirror: up to three bounces, enough for spike to see spike
  var o = ro;
  var dir = rd;
  for (var bounce = 0; bounce < 2; bounce++) {
    // past the first mirror only what is bright is worth following
    if (bounce > 0 && max(through.x, max(through.y, through.z)) < 0.06) { break; }
    if (h.id == 1.0 || h.f0.x + h.f0.y + h.f0.z <= 0.0) { break; }
    let p = o + dir * h.t;
    var n = h.n;
    if (dot(n, dir) > 0.0) { n = -n; }
    let rough = h.rough;
    var m = facet(n, -dir, rough);
    var next = reflect(dir, m);
    if (dot(next, n) <= 0.0) { next = reflect(dir, n); m = n; }
    through *= fresnel(h.f0, max(dot(m, -dir), 0.0));
    if (max(through.x, max(through.y, through.z)) < 0.015) { through = vec3f(0); break; }
    o = p + n * 0.0015;
    dir = next;
    // a blurred reflection does not need the small things
    if (rough > 0.12) { h = traceRoom(o, dir); lightHit(o, dir, &h); h.emit = min(h.emit, vec3f(3.5)); } else { h = trace(o, dir); }
    spec += through * h.emit;
    if (h.albedo.x + h.albedo.y + h.albedo.z > 0.0) {
      var hn = h.n;
      if (dot(hn, dir) > 0.0) { hn = -hn; }
      let q = o + dir * h.t;
      // what many more bounces would add to what is seen second-hand: most on the ceiling, little inside a pool
      let after = select(select(select(0.07, 0.12, h.id < 6.0), 0.3, h.id < 4.5), 1.2, h.id >= 4.0 && h.id < 4.5);
      spec += through * h.albedo * (1.0 - h.f0) * (roughly(q + hn * 0.002, hn) + after);
    }
  }
  // what is still bouncing sees a dim room
  if (h.id != 1.0 && h.f0.x + h.f0.y + h.f0.z > 0.0) { spec += through * h.f0 * 0.12; }

  let px = vec2i(id.xy);
  textureStore(outSpec, px, vec4f(min(spec, vec3f(14.0)), 1.0));
  textureStore(outDiff, px, vec4f(min(diff, vec3f(12.0)), 1.0));
  textureStore(outAlb, px, vec4f(albedo, first.rough));
  textureStore(outPos, px, vec4f(firstPos, first.id));
  textureStore(outNor, px, vec4f(select(first.n, -first.n, dot(first.n, rd) > 0.0), 0.0));
}
`;

// History: each pixel finds where its point was on screen a frame ago and averages with what it saw there.
export const TEMPORAL = /* wgsl */`
struct Frame {
  camPos: vec4f, camF: vec4f, camR: vec4f, camU: vec4f, camMap: vec4f,
  prevPos: vec4f, prevF: vec4f, prevR: vec4f, prevU: vec4f, prevMap: vec4f,
  res: vec4f, cnt: vec4f, flags: vec4f, table: vec4f,
  atlas: vec4f,    // atlas width, height, width and height of the history
}
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var curSpec: texture_2d<f32>;
@group(0) @binding(2) var curDiff: texture_2d<f32>;
@group(0) @binding(3) var curPos: texture_2d<f32>;
@group(0) @binding(4) var curAlb: texture_2d<f32>;
@group(0) @binding(5) var oldSpec: texture_2d<f32>;
@group(0) @binding(6) var oldDiff: texture_2d<f32>;
@group(0) @binding(7) var oldPos: texture_2d<f32>;
@group(0) @binding(8) var outSpec: texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var outDiff: texture_storage_2d<rgba16float, write>;
@group(0) @binding(10) var oldAlb: texture_2d<f32>;
@group(0) @binding(11) var outAlb: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(F.res.xy);
  let px = vec2i(id.xy);
  if (px.x >= size.x || px.y >= size.y) { return; }
  let pos = textureLoad(curPos, px, 0);
  let lit = textureLoad(curSpec, px, 0);
  if (lit.a == 0.0) {
    textureStore(outSpec, px, textureLoad(oldSpec, px, 0));
    textureStore(outDiff, px, textureLoad(oldDiff, px, 0));
    textureStore(outAlb, px, textureLoad(oldAlb, px, 0));
    return;
  }
  let spec = lit.rgb;
  let diff = textureLoad(curDiff, px, 0).rgb;
  let alb = textureLoad(curAlb, px, 0);
  let rough = alb.a;
  var ha = vec3f(0);
  let still = F.flags.x > 0.5;
  var hs = vec3f(0);
  var hd = vec3f(0);
  var ns = 0.0;
  var nd = 0.0;
  var w = 0.0;
  if (still) {
    let old = textureLoad(oldPos, px, 0);
    // the same pixel. On an edge the jitter lands now on one thing and now on the other: history is kept when what
    // was seen there is still seen right beside it, which is what smooths the edge
    var same = old.w == pos.w;
    // what moves only trusts its own history, or it would leave a trail
    let fixed = old.w < 20.0 && pos.w < 20.0;
    for (var y = -2; y <= 2 && !same && fixed; y++) {
      for (var x = -2; x <= 2 && !same; x++) {
        same = textureLoad(curPos, clamp(px + vec2i(x, y), vec2i(0), size - 1), 0).w == old.w;
      }
    }
    if (same) {
      let a = textureLoad(oldSpec, px, 0);
      let b = textureLoad(oldDiff, px, 0);
      hs = a.rgb; ns = a.a; hd = b.rgb; nd = b.a; ha = textureLoad(oldAlb, px, 0).rgb; w = 1.0;
    }
  } else {
    let d = pos.xyz - F.prevPos.xyz;
    let z = dot(d, F.prevF.xyz);
    if (z > 0.01) {
      let ndc = vec2f(dot(d, F.prevR.xyz) / dot(F.prevR.xyz, F.prevR.xyz), dot(d, F.prevU.xyz) / dot(F.prevU.xyz, F.prevU.xyz)) / z;
      let uv = (ndc - F.prevMap.yw) / F.prevMap.xz;
      let at = uv * F.atlas.zw - 0.5;
      let was = vec2i(F.atlas.zw);
      let base = vec2i(floor(at));
      let f = at - vec2f(base);
      for (var j = 0; j < 4; j++) {
        let k = vec2i(j & 1, j >> 1);
        let q = base + k;
        if (q.x < 0 || q.y < 0 || q.x >= was.x || q.y >= was.y) { continue; }
        let old = textureLoad(oldPos, q, 0);
        if (old.w != pos.w || distance(old.xyz, pos.xyz) > 0.02 + 0.006 * z) { continue; }
        let wk = select(1.0 - f.x, f.x, k.x == 1) * select(1.0 - f.y, f.y, k.y == 1);
        let a = textureLoad(oldSpec, q, 0);
        let b = textureLoad(oldDiff, q, 0);
        hs += a.rgb * wk; ns += a.a * wk; hd += b.rgb * wk; nd += b.a * wk; ha += textureLoad(oldAlb, q, 0).rgb * wk; w += wk;
      }
      if (w > 0.05) { hs /= w; hd /= w; ha /= w; ns /= w; nd /= w; }
    }
  }
  if (w <= 0.05) { ns = 0.0; nd = 0.0; }

  // things that move keep a short memory; what stands still keeps a long one
  let moving = (pos.w >= 20.0);
  var capS = select(select(24.0, 48.0, rough > 0.12), 400.0, !moving);
  var capD = select(24.0, 400.0, !moving);
  if (!still) { capS = select(8.0, 20.0, rough > 0.12); capD = 32.0; }
  // bright neighbours limit how far a mirror may lag behind what it mirrors
  if (moving || !still) {
    var lo = spec;
    var hi = spec;
    for (var y = -1; y <= 1; y++) {
      for (var x = -1; x <= 1; x++) {
        let c = textureLoad(curSpec, clamp(px + vec2i(x, y), vec2i(0), size - 1), 0);
        if (c.a == 0.0) { continue; }
        lo = min(lo, c.rgb);
        hi = max(hi, c.rgb);
      }
    }
    let room = (hi - lo) * select(0.6, 0.15, !still) + 0.02;
    hs = clamp(hs, lo - room, hi + room);
  }
  let s = min(ns + 1.0, capS);
  let n = min(nd + 1.0, capD);
  textureStore(outSpec, px, vec4f(mix(hs, spec, 1.0 / s), s));
  textureStore(outDiff, px, vec4f(mix(hd, diff, 1.0 / n), n));
  // the colour of what is there is averaged too, or its edges would stay as jagged as one sample
  textureStore(outAlb, px, vec4f(mix(ha, alb.rgb, 1.0 / n), 1.0));
}
`;

// Edge-aware à-trous on the scattered light only: it is smooth by nature, so this removes noise without blur.
export const DENOISE = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var pos: texture_2d<f32>;
@group(0) @binding(2) var nor: texture_2d<f32>;
@group(0) @binding(3) var out: texture_storage_2d<rgba16float, write>;
struct Step { size: vec2u, step: i32, pad: i32 }
@group(0) @binding(4) var<uniform> U: Step;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let px = vec2i(id.xy);
  if (id.x >= U.size.x || id.y >= U.size.y) { return; }
  let c = textureLoad(src, px, 0);
  let p = textureLoad(pos, px, 0);
  let n = textureLoad(nor, px, 0).xyz;
  // the longer a pixel has been looked at, the less it needs its neighbours
  let trust = clamp(c.a / 48.0, 0.0, 1.0);
  let reach = i32(round(f32(U.step) * (1.0 - trust * 0.8)));
  if (reach < 1) { textureStore(out, px, c); return; }
  var sum = vec3f(0);
  var total = 0.0;
  let l = dot(c.rgb, vec3f(0.299, 0.587, 0.114));
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let q = clamp(px + vec2i(x, y) * reach, vec2i(0), vec2i(U.size) - 1);
      let pq = textureLoad(pos, q, 0);
      if (pq.w != p.w) { continue; }
      let cq = textureLoad(src, q, 0).rgb;
      let k = array<f32, 3>(0.375, 0.25, 0.0625);
      var w = k[abs(x)] * k[abs(y)];
      w *= pow(max(dot(n, textureLoad(nor, q, 0).xyz), 0.0), 64.0);
      w *= exp(-abs(dot(pq.xyz - p.xyz, n)) * 40.0);
      w *= exp(-abs(dot(cq, vec3f(0.299, 0.587, 0.114)) - l) / (0.25 + l * (1.2 - trust)));
      sum += cq * w;
      total += w;
    }
  }
  textureStore(out, px, vec4f(select(c.rgb, sum / total, total > 1e-4), c.a));
}
`;

// Puts the two halves of the light back together.
export const COMPOSE = /* wgsl */`
@group(0) @binding(0) var spec: texture_2d<f32>;
@group(0) @binding(1) var diff: texture_2d<f32>;
@group(0) @binding(2) var alb: texture_2d<f32>;
@group(0) @binding(3) var out: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let px = vec2i(id.xy);
  let c = textureLoad(spec, px, 0).rgb + textureLoad(diff, px, 0).rgb * textureLoad(alb, px, 0).rgb;
  textureStore(out, px, vec4f(c, 1.0));
}
`;

export const BLUR = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var linear: sampler;
@group(0) @binding(2) var out: texture_storage_2d<rgba16float, write>;
// down: a soft 13-tap; the first level also keeps only what is brighter than white
fn down(uv: vec2f, t: vec2f) -> vec3f {
  var c = textureSampleLevel(src, linear, uv, 0.0).rgb * 0.25;
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1) * 2.0 - 1.0);
    c += textureSampleLevel(src, linear, uv + o * t, 0.0).rgb * 0.125;
    c += textureSampleLevel(src, linear, uv + o * t * 2.0, 0.0).rgb * 0.0625;
  }
  return c;
}
@compute @workgroup_size(8, 8) fn bright(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2f(textureDimensions(out));
  let c = down((vec2f(id.xy) + 0.5) / size, 1.0 / vec2f(textureDimensions(src)));
  textureStore(out, vec2i(id.xy), vec4f(max(c - 1.1, vec3f(0)), 1.0));
}
@compute @workgroup_size(8, 8) fn reduce(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2f(textureDimensions(out));
  textureStore(out, vec2i(id.xy), vec4f(down((vec2f(id.xy) + 0.5) / size, 1.0 / vec2f(textureDimensions(src))), 1.0));
}
`;

// The photograph: lens fringes, glow, film curve, vignette and grain, upscaled with a sharp bicubic.
export const PRESENT = /* wgsl */`
struct Look { size: vec2f, time: f32, exposure: f32, fringe: f32, pad0: f32, pad1: f32, pad2: f32 }
@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var b0: texture_2d<f32>;
@group(0) @binding(2) var b1: texture_2d<f32>;
@group(0) @binding(3) var b2: texture_2d<f32>;
@group(0) @binding(4) var b3: texture_2d<f32>;
@group(0) @binding(5) var linear: sampler;
@group(0) @binding(6) var<uniform> L: Look;
struct Out { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: Out;
  o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}
fn sharp(uv: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(hdr));
  let at = uv * size;
  let c = floor(at - 0.5) + 0.5;
  let f = at - c;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let p0 = (c - 1.0) / size;
  let p3 = (c + 2.0) / size;
  let p12 = (c + w2 / w12) / size;
  var s = textureSampleLevel(hdr, linear, vec2f(p12.x, p0.y), 0.0).rgb * w12.x * w0.y;
  s += textureSampleLevel(hdr, linear, vec2f(p0.x, p12.y), 0.0).rgb * w0.x * w12.y;
  s += textureSampleLevel(hdr, linear, p12, 0.0).rgb * w12.x * w12.y;
  s += textureSampleLevel(hdr, linear, vec2f(p3.x, p12.y), 0.0).rgb * w3.x * w12.y;
  s += textureSampleLevel(hdr, linear, vec2f(p12.x, p3.y), 0.0).rgb * w12.x * w3.y;
  let total = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(s / total, vec3f(0));
}
fn aces(x: vec3f) -> vec3f {
  // the fitted ACES curve with its input and output matrices
  let i = mat3x3f(vec3f(0.59719, 0.07600, 0.02840), vec3f(0.35458, 0.90834, 0.13383), vec3f(0.04823, 0.01566, 0.83777));
  let o = mat3x3f(vec3f(1.60475, -0.10208, -0.00327), vec3f(-0.53108, 1.10813, -0.07276), vec3f(-0.07367, -0.00605, 1.07602));
  let v = i * x;
  let a = v * (v + 0.0245786) - 0.000090537;
  let b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(o * (a / b), vec3f(0), vec3f(1));
}
@fragment fn fs(i: Out) -> @location(0) vec4f {
  let off = i.uv - 0.5;
  // colour fringes only when the prism knob asks for them
  let spread = off * dot(off, off) * L.fringe;
  var c = sharp(i.uv);
  if (L.fringe > 0.0) { c = vec3f(sharp(i.uv - spread).r, c.g, sharp(i.uv + spread).b); }
  let glow = textureSampleLevel(b0, linear, i.uv, 0.0).rgb * 0.45 + textureSampleLevel(b1, linear, i.uv, 0.0).rgb * 0.3
    + textureSampleLevel(b2, linear, i.uv, 0.0).rgb * 0.2 + textureSampleLevel(b3, linear, i.uv, 0.0).rgb * 0.15;
  c += glow * 0.12;
  let vignette = smoothstep(1.2, 0.3, length(off * vec2f(1.0, 1.1))) * 0.24 + 0.76;
  c = aces(c * L.exposure * vignette);
  c = select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
  let grain = fract(52.9829189 * fract(dot(i.pos.xy + fract(L.time) * 1000.0, vec2f(0.06711056, 0.00583715)))) - 0.5;
  return vec4f(c + grain * 0.012, 1.0);
}
`;

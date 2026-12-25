const FRAME = `
struct Frame {
  eye: vec4f,
  ahead: vec4f,
  right: vec4f,
  up: vec4f,
  sun: vec4f,
  sunLight: vec4f,
  sky: vec4f,
  ground: vec4f,
  size: vec4u,
  band: vec4u,
};`;

export const TRACE = `${FRAME}
struct Node { lo: vec3f, first: u32, hi: vec3f, count: u32 };
struct Tri { a: vec4f, e1: vec4f, e2: vec4f };
struct Attr { n0: vec4f, n1: vec4f, n2: vec4f, v: vec4f };
struct Material { color: vec3f, rough: f32, emit: vec3f, metal: f32, tex: f32, normals: f32, depth: f32, pad: f32 };
struct Light { cdf: f32, tri: u32 };

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> attrs: array<Attr>;
@group(0) @binding(4) var<storage, read> materials: array<Material>;
@group(0) @binding(5) var<storage, read> lights: array<Light>;
@group(0) @binding(6) var colours: texture_2d_array<f32>;
@group(0) @binding(7) var reliefs: texture_2d_array<f32>;
@group(0) @binding(8) var smooth_: sampler;
@group(0) @binding(9) var<storage, read_write> sum: array<vec4f>;
@group(0) @binding(10) var<storage, read_write> paint: array<vec4f>;
@group(0) @binding(11) var<storage, read_write> facing: array<vec4f>;

const PI = 3.14159265;
var<private> seed: u32;
fn rnd() -> f32 {
  seed = seed * 747796405u + 2891336453u;
  let w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u;
  return f32((w >> 22u) ^ w) * 2.3283064e-10;
}

struct Hit { t: f32, tri: u32, u: f32, v: f32 };

fn slab(lo: vec3f, hi: vec3f, o: vec3f, inv: vec3f, far: f32) -> f32 {
  let a = (lo - o) * inv;
  let b = (hi - o) * inv;
  let near = max(max(min(a.x, b.x), min(a.y, b.y)), max(min(a.z, b.z), 0.0));
  let end = min(min(max(a.x, b.x), max(a.y, b.y)), min(max(a.z, b.z), far));
  return select(1e30, near, near <= end);
}

fn trace(o: vec3f, d: vec3f, far: f32, any: bool) -> Hit {
  var hit = Hit(far, 0xffffffffu, 0.0, 0.0);
  let inv = 1.0 / select(d, vec3f(1e-8), abs(d) < vec3f(1e-8));
  var stack: array<u32, 40>;
  var top = 0;
  var at = 0u;
  if (slab(nodes[0].lo, nodes[0].hi, o, inv, far) > 1e29) { return hit; }
  loop {
    let node = nodes[at];
    if (node.count > 0u) {
      for (var i = node.first; i < node.first + node.count; i++) {
        let T = tris[i];
        let p = cross(d, T.e2.xyz);
        let det = dot(T.e1.xyz, p);
        if (abs(det) < 1e-12) { continue; }
        let s = o - T.a.xyz;
        let u = dot(s, p) / det;
        if (u < 0.0 || u > 1.0) { continue; }
        let q = cross(s, T.e1.xyz);
        let v = dot(d, q) / det;
        if (v < 0.0 || u + v > 1.0) { continue; }
        let t = dot(T.e2.xyz, q) / det;
        if (t > 1e-4 && t < hit.t) { hit = Hit(t, i, u, v); if (any) { return hit; } }
      }
    } else {
      var a = node.first;
      var b = node.first + 1u;
      var na = slab(nodes[a].lo, nodes[a].hi, o, inv, hit.t);
      var nb = slab(nodes[b].lo, nodes[b].hi, o, inv, hit.t);
      if (nb < na) { let x = a; a = b; b = x; let y = na; na = nb; nb = y; }
      if (na < 1e29) {
        at = a;
        if (nb < 1e29 && top < 40) { stack[top] = b; top++; }
        continue;
      }
    }
    if (top == 0) { break; }
    top--;
    at = stack[top];
  }
  return hit;
}

struct Surface { p: vec3f, n: vec3f, g: vec3f, albedo: vec3f, rough: f32, metal: f32, emit: vec3f };

fn basis(n: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}

fn mottle(p: vec3f) -> f32 {
  return sin(p.x * 1.7 + sin(p.z * 2.3)) * sin(p.z * 1.3 + sin(p.y * 2.9)) * sin(p.y * 2.1 + sin(p.x * 1.1));
}

fn surface(o: vec3f, d: vec3f, hit: Hit) -> Surface {
  var s: Surface;
  let T = tris[hit.tri];
  let A = attrs[hit.tri];
  let M = materials[u32(A.v.w)];
  let w = 1.0 - hit.u - hit.v;
  s.p = o + d * hit.t;
  s.g = normalize(cross(T.e1.xyz, T.e2.xyz));
  s.n = normalize(A.n0.xyz * w + A.n1.xyz * hit.u + A.n2.xyz * hit.v);
  if (dot(s.g, d) > 0.0) { s.g = -s.g; }
  if (dot(s.n, s.g) < 0.0) { s.n = -s.n; }
  s.albedo = M.color;
  s.emit = M.emit;
  s.rough = M.rough;
  s.metal = M.metal;
  let uv0 = vec2f(A.n0.w, A.v.x);
  let uv1 = vec2f(A.n1.w, A.v.y);
  let uv2 = vec2f(A.n2.w, A.v.z);
  let uv = uv0 * w + uv1 * hit.u + uv2 * hit.v;
  if (M.tex >= 0.0) {
    let c = textureSampleLevel(colours, smooth_, uv, i32(M.tex), 0.0).rgb;
    s.albedo *= c;
    s.emit *= c;
  }
  if (M.normals >= 0.0) {
    let m = textureSampleLevel(reliefs, smooth_, uv, i32(M.normals), 0.0).xy * 2.0 - 1.0;
    let d1 = uv1 - uv0;
    let d2 = uv2 - uv0;
    let det = d1.x * d2.y - d2.x * d1.y;
    if (abs(det) > 1e-12) {
      var t = (T.e1.xyz * d2.y - T.e2.xyz * d1.y) / det;
      t = normalize(t - s.n * dot(s.n, t));
      let b = cross(s.n, t) * sign(det);
      s.n = normalize(s.n + (t * m.x + b * m.y) * M.depth);
    }
  }
  let uneven = mottle(s.p * 1.9);
  if (M.metal > 0.5) { s.rough = clamp(M.rough * (1.0 + 0.6 * uneven), 0.12, 0.7); s.albedo *= 1.0 - 0.12 * max(0.0, mottle(s.p * 4.3)); }
  else { s.albedo *= 1.0 + 0.045 * uneven; }
  return s;
}

fn sheet(o: vec3f, d: vec3f, t: f32) -> Surface {
  var s: Surface;
  s.p = o + d * t;
  s.n = vec3f(0.0, 1.0, 0.0);
  s.g = s.n;
  let uv = s.p.xz * 0.11;
  s.albedo = F.ground.rgb * textureSampleLevel(colours, smooth_, uv, 0, 0.0).rgb;
  let m = textureSampleLevel(reliefs, smooth_, uv, 0, 0.0).xy * 2.0 - 1.0;
  s.n = normalize(vec3f(m.x * 0.16, 1.0, -m.y * 0.16));
  s.rough = 1.0;
  s.metal = 0.0;
  s.emit = vec3f(0.0);
  return s;
}

fn fresnel(f0: vec3f, c: f32) -> vec3f { return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }
fn lambda(c: f32, a2: f32) -> f32 { return (sqrt(1.0 + a2 * (1.0 - c * c) / max(c * c, 1e-6)) - 1.0) * 0.5; }

fn brdf(s: Surface, v: vec3f, l: vec3f) -> vec3f {
  let nl = dot(s.n, l);
  let nv = max(dot(s.n, v), 1e-3);
  if (nl <= 0.0) { return vec3f(0.0); }
  let h = normalize(v + l);
  let nh = max(dot(s.n, h), 0.0);
  let a = max(s.rough * s.rough, 0.02);
  let a2 = a * a;
  let k = nh * nh * (a2 - 1.0) + 1.0;
  let D = a2 / (PI * k * k);
  let G = 1.0 / (1.0 + lambda(nv, a2) + lambda(nl, a2));
  let Fr = fresnel(mix(vec3f(0.03), s.albedo, s.metal), dot(v, h));
  let spec = Fr * D * G / (4.0 * nv * nl);
  let dif = s.albedo * (1.0 - s.metal) * (1.0 - Fr) / PI;
  return (dif + spec) * nl;
}

fn visible(p: vec3f, l: vec3f, far: f32) -> bool {
  return trace(p, l, far, true).tri == 0xffffffffu;
}

fn direct(s: Surface, v: vec3f) -> vec3f {
  let origin = s.p + s.g * 0.0015;
  var out = vec3f(0.0);
  let c = mix(1.0, F.sun.w, rnd());
  let r = sqrt(max(0.0, 1.0 - c * c));
  let phi = 2.0 * PI * rnd();
  let l = basis(F.sun.xyz) * vec3f(r * cos(phi), r * sin(phi), c);
  let f = brdf(s, v, l);
  if (dot(f, f) > 0.0 && dot(s.g, l) > 0.0 && visible(origin, l, 1e9)) { out += f * F.sunLight.rgb; }
  if (F.size.w > 0u) {
    let pick = rnd();
    var a = 0u;
    var b = F.size.w - 1u;
    while (a < b) { let m = (a + b) / 2u; if (lights[m].cdf < pick) { a = m + 1u; } else { b = m; } }
    let i = lights[a].tri;
    let T = tris[i];
    var u = rnd();
    var w = rnd();
    if (u + w > 1.0) { u = 1.0 - u; w = 1.0 - w; }
    let q = T.a.xyz + T.e1.xyz * u + T.e2.xyz * w;
    let to = q - origin;
    let d2 = dot(to, to);
    let dist = sqrt(d2);
    let dir = to / dist;
    let ln = normalize(cross(T.e1.xyz, T.e2.xyz));
    let fl = brdf(s, v, dir);
    if (dot(fl, fl) > 0.0 && dot(s.g, dir) > 0.0 && visible(origin, dir, dist - 0.004)) {
      let A = attrs[i];
      let M = materials[u32(A.v.w)];
      var Le = M.emit;
      if (M.tex >= 0.0) {
        let uv = vec2f(A.n0.w, A.v.x) * (1.0 - u - w) + vec2f(A.n1.w, A.v.y) * u + vec2f(A.n2.w, A.v.z) * w;
        Le *= textureSampleLevel(colours, smooth_, uv, i32(M.tex), 0.0).rgb;
      }
      let pdf = dot(M.emit, vec3f(0.21, 0.72, 0.07)) / F.sky.w;
      out += min(fl * Le * abs(dot(ln, dir)) / max(d2 * pdf, 0.02 * pdf), vec3f(6.0));
    }
  }
  return out;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let px = vec2u(id.x, id.y + F.band.x);
  if (px.x >= F.size.x || px.y >= F.size.y) { return; }
  let i = px.y * F.size.x + px.x;
  seed = i * 1973u + F.size.z * 9277u + 26699u;
  rnd();

  let jitter = vec2f(rnd(), rnd());
  let ndc = (vec2f(px) + jitter) / vec2f(F.size.xy) * 2.0 - 1.0;
  var d = normalize(F.ahead.xyz + F.right.xyz * ndc.x - F.up.xyz * ndc.y);
  var o = F.eye.xyz;
  let focus = o + d * (F.ahead.w / dot(d, F.ahead.xyz));
  let lr = sqrt(rnd()) * F.eye.w;
  let lp = 2.0 * PI * rnd();
  o += normalize(F.right.xyz) * (lr * cos(lp)) + normalize(F.up.xyz) * (lr * sin(lp));
  d = normalize(focus - o);

  var through = vec3f(1.0);
  var light = vec3f(0.0);
  var sharp = true;
  var seenAlbedo = vec3f(1.0);
  var seenNormal = vec3f(0.0, 1.0, 0.0);
  var seenDepth = 1e6;
  for (var bounce = 0u; bounce < 4u; bounce++) {
    let floorT = select(1e30, (F.sunLight.w - o.y) / d.y, d.y < -1e-5);
    let hit = trace(o, d, floorT, false);
    var s: Surface;
    if (hit.tri != 0xffffffffu) { s = surface(o, d, hit); }
    else if (floorT < 1e29) { s = sheet(o, d, floorT); }
    else { light += through * F.sky.rgb; break; }
    let v = -d;
    if (bounce == 0u) {
      seenNormal = s.n;
      seenDepth = select(floorT, hit.t, hit.tri != 0xffffffffu);
      seenAlbedo = mix(s.albedo, vec3f(1.0), s.metal * 0.5) + min(s.emit, vec3f(1.0));
    }
    if (sharp) { light += through * s.emit; }
    var add = through * direct(s, v);
    if (bounce > 0u) { add = min(add, vec3f(5.0)); }
    light += add;

    let nv = max(dot(s.n, v), 1e-3);
    let f0 = mix(vec3f(0.03), s.albedo, s.metal);
    let pSpec = mix(clamp(dot(fresnel(f0, nv), vec3f(0.333)) * (1.5 - s.rough), 0.06, 0.5), 1.0, s.metal);
    var l: vec3f;
    if (rnd() < pSpec) {
      let a = max(s.rough * s.rough, 0.02);
      let m = basis(s.n);
      let ve = normalize((transpose(m) * v) * vec3f(a, a, 1.0));
      let t1 = select(vec3f(1.0, 0.0, 0.0), normalize(cross(vec3f(0.0, 0.0, 1.0), ve)), ve.z < 0.9999);
      let t2 = cross(ve, t1);
      let r = sqrt(rnd());
      let phi = 2.0 * PI * rnd();
      let x = r * cos(phi);
      let k = 0.5 * (1.0 + ve.z);
      let y = (1.0 - k) * sqrt(max(0.0, 1.0 - x * x)) + k * r * sin(phi);
      let nh = t1 * x + t2 * y + ve * sqrt(max(0.0, 1.0 - x * x - y * y));
      let h = normalize(m * vec3f(nh.x * a, nh.y * a, max(nh.z, 0.0)));
      l = reflect(-v, h);
      let nl = dot(s.n, l);
      if (nl <= 0.0 || dot(s.g, l) <= 0.0) { break; }
      let a2 = a * a;
      through *= fresnel(f0, dot(v, h)) * (1.0 + lambda(nv, a2)) / (1.0 + lambda(nv, a2) + lambda(nl, a2)) / pSpec;
      sharp = s.rough < 0.45;
    } else {
      let r = sqrt(rnd());
      let phi = 2.0 * PI * rnd();
      l = basis(s.n) * vec3f(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - r * r)));
      if (dot(s.g, l) <= 0.0) { break; }
      through *= s.albedo * (1.0 - s.metal) / (1.0 - pSpec);
      sharp = false;
    }
    o = s.p + s.g * 0.0015;
    d = l;
    if (bounce >= 1u) {
      let keep = clamp(max(through.r, max(through.g, through.b)), 0.05, 1.0);
      if (rnd() > keep) { break; }
      through /= keep;
    }
  }
  if (!(dot(light, vec3f(1.0)) < 1e5)) { light = vec3f(0.0); }
  light = max(light, vec3f(0.0));

  if (F.size.z == 0u) {
    sum[i] = vec4f(light, 1.0);
    paint[i] = vec4f(seenAlbedo, seenDepth);
    facing[i] = vec4f(seenNormal, 0.0);
  } else {
    let k = 1.0 / (sum[i].w + 1.0);
    sum[i] += vec4f(light, 1.0);
    paint[i] = mix(paint[i], vec4f(seenAlbedo, seenDepth), k);
    facing[i] = mix(facing[i], vec4f(seenNormal, 0.0), k);
  }
}`;

export const DENOISE = `${FRAME}
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> noisy: array<vec4f>;
@group(0) @binding(2) var<storage, read> paint: array<vec4f>;
@group(0) @binding(3) var<storage, read> facing: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> into: array<vec4f>;

fn lit(i: u32) -> vec3f { return noisy[i].rgb / noisy[i].w / (paint[i].rgb + 0.02); }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2i(F.size.xy);
  let p = vec2i(id.xy);
  if (p.x >= size.x || p.y >= size.y) { return; }
  let i = u32(p.y * size.x + p.x);
  let c = lit(i);
  let cl = dot(c, vec3f(0.21, 0.72, 0.07));
  let n = facing[i].xyz;
  let z = paint[i].w;
  let slack = (0.04 + 1.6 / sqrt(f32(F.band.z))) * (cl + 0.15);
  var total = vec3f(0.0);
  var weight = 0.0;
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let q = clamp(p + vec2i(x, y) * i32(F.band.y), vec2i(0), size - 1);
      let j = u32(q.y * size.x + q.x);
      let v = lit(j);
      var w = exp(-f32(x * x + y * y) * 0.25);
      w *= pow(max(dot(n, facing[j].xyz), 0.0), 24.0);
      w *= exp(-abs(z - paint[j].w) / (0.006 * z + 0.02));
      w *= exp(-abs(cl - dot(v, vec3f(0.21, 0.72, 0.07))) / slack);
      total += v * w;
      weight += w;
    }
  }
  let out = select(c, total / weight, weight > 1e-5);
  into[i] = vec4f(out * (paint[i].rgb + 0.02), 1.0);
}`;

export const PRESENT = `${FRAME}
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> sum: array<vec4f>;
@group(0) @binding(2) var<storage, read> clean: array<vec4f>;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0);
}

fn at(p: vec2i) -> vec3f {
  let q = clamp(p, vec2i(0), vec2i(F.size.xy) - 1);
  let i = u32(q.y) * F.size.x + u32(q.x);
  return mix(clean[i].rgb, sum[i].rgb / sum[i].w, smoothstep(24.0, 300.0, sum[i].w));
}

fn develop(c: vec3f) -> vec3f {
  let x = min(c.r, min(c.g, c.b));
  let offset = select(0.04, x - 6.25 * x * x, x < 0.08);
  var col = c - offset;
  let peak = max(col.r, max(col.g, col.b));
  if (peak < 0.76) { return col; }
  let d = 0.24;
  let newPeak = 1.0 - d * d / (peak + d - 0.76);
  col *= newPeak / peak;
  let g = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);
  return mix(col, vec3f(newPeak), g);
}

@fragment fn fs(@builtin(position) xy: vec4f) -> @location(0) vec4f {
  let p = vec2i(xy.xy);
  var c = at(p);
  let band = smoothstep(0.24, 0.55, abs(xy.y / f32(F.size.y) - 0.53));
  if (band > 0.0) {
    let reach = band * f32(F.size.y) * 0.0062;
    var soft = c;
    for (var k = 1; k <= 18; k++) {
      let a = f32(k) * 2.399963;
      let o = vec2f(cos(a), sin(a)) * reach * sqrt(f32(k) / 18.0);
      soft += at(p + vec2i(round(o)));
    }
    c = soft / 19.0;
  }
  var glow = vec3f(0.0);
  let r = i32(max(3.0, f32(F.size.y) / 150.0));
  for (var k = 0; k < 8; k++) {
    let a = f32(k) * 0.785398;
    let o = vec2i(vec2f(cos(a), sin(a)) * f32(r));
    glow += max(at(p + o) - 1.4, vec3f(0.0)) + max(at(p + o * 2) - 1.4, vec3f(0.0)) * 0.5;
  }
  c += glow * 0.035;
  let uv = xy.xy / vec2f(F.size.xy);
  c *= mix(1.04, 0.84, smoothstep(0.25, 1.15, distance(uv, vec2f(0.32, 0.22))));
  c = develop(max(c, vec3f(0.0)));
  c = clamp(mix(vec3f(dot(c, vec3f(0.21, 0.72, 0.07))), c, 1.12), vec3f(0.0), vec3f(1.0));
  var out = select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
  let h = fract(sin(dot(xy.xy, vec2f(12.9898, 78.233))) * 43758.5453);
  let h2 = fract(sin(dot(xy.xy, vec2f(39.3468, 11.135))) * 24634.6345);
  out += (h + h2 - 1.0) * 0.012;
  return vec4f(out, 1.0);
}`;

// What moves is drawn by itself onto a clear sheet, hidden where the traced picture is nearer.
export const LIVELY = `${FRAME}
struct Body { model: mat4x4f, color: vec4f, emit: vec4f };
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> paint: array<vec4f>;
@group(1) @binding(0) var<storage, read> bodies: array<Body>;

struct Out { @builtin(position) xy: vec4f, @location(0) world: vec3f, @location(1) color: vec3f, @location(2) emit: vec3f };

@vertex fn vs(@location(0) p: vec3f, @builtin(instance_index) n: u32) -> Out {
  let B = bodies[n];
  let w = (B.model * vec4f(p, 1.0)).xyz;
  let r = w - F.eye.xyz;
  let z = dot(r, F.ahead.xyz);
  let x = dot(r, F.right.xyz) / dot(F.right.xyz, F.right.xyz);
  let y = dot(r, F.up.xyz) / dot(F.up.xyz, F.up.xyz);
  return Out(vec4f(x, y, z - 1.0, z), w, B.color.rgb, B.emit.rgb);
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let i = u32(in.xy.y) * F.size.x + u32(in.xy.x);
  if (distance(in.world, F.eye.xyz) > paint[i].w + 0.05) { discard; }
  var n = normalize(cross(dpdx(in.world), dpdy(in.world)));
  if (dot(n, F.eye.xyz - in.world) < 0.0) { n = -n; }
  // darker close to the ground, where less of the sky reaches
  let open = mix(0.6, 1.0, smoothstep(0.0, 0.22, in.world.y - F.sunLight.w));
  var c = in.color * (F.sunLight.rgb * max(dot(n, F.sun.xyz), 0.0) / 3.14159 + F.sky.rgb * (0.75 + 0.25 * n.y) * open) + in.emit;
  c = c / max(1.0, max(c.r, max(c.g, c.b)));
  c = clamp(mix(vec3f(dot(c, vec3f(0.21, 0.72, 0.07))), c, 1.1), vec3f(0.0), vec3f(1.0));
  return vec4f(select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)), 1.0);
}`;

// The sun's shadow of each moving thing, taken as a box, laid on the ground the picture shows.
export const SHADOWS = `${FRAME}
struct Cast { at: vec4f, size: vec4f };
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> paint: array<vec4f>;
@group(0) @binding(2) var<storage, read> casts: array<Cast>;

struct Out { @builtin(position) xy: vec4f, @location(0) world: vec3f, @location(1) @interpolate(flat) n: u32 };

@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) n: u32) -> Out {
  let c = casts[n];
  let fall = -F.sun.xz / F.sun.y * c.size.y;
  let reach = length(c.size.xz) + 0.06;
  let lo = c.at.xz + min(fall, vec2f(0.0)) - reach;
  let hi = c.at.xz + max(fall, vec2f(0.0)) + reach;
  let corner = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1))[v];
  let q = mix(lo, hi, corner);
  let w = vec3f(q.x, c.at.y + 0.004, q.y);
  let r = w - F.eye.xyz;
  let z = dot(r, F.ahead.xyz);
  let x = dot(r, F.right.xyz) / dot(F.right.xyz, F.right.xyz);
  let y = dot(r, F.up.xyz) / dot(F.up.xyz, F.up.xyz);
  return Out(vec4f(x, y, 0.5 * z, z), w, n);
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let i = u32(in.xy.y) * F.size.x + u32(in.xy.x);
  // only on what is really the ground there, not on a roof or a wall in front of it
  if (abs(distance(in.world, F.eye.xyz) - paint[i].w) > 0.14) { discard; }
  let c = casts[in.n];
  let co = cos(c.at.w);
  let si = sin(c.at.w);
  let rel = in.world - c.at.xyz;
  let o = vec3f(rel.x * co - rel.z * si, rel.y, rel.x * si + rel.z * co);
  var d = vec3f(F.sun.x * co - F.sun.z * si, F.sun.y, F.sun.x * si + F.sun.z * co);
  d = select(d, vec3f(1e-5), abs(d) < vec3f(1e-5));
  let a = (vec3f(-c.size.x, 0.0, -c.size.z) - o) / d;
  let b = (vec3f(c.size.x, c.size.y, c.size.z) - o) / d;
  let near = min(a, b);
  let far = max(a, b);
  let into = max(max(near.x, near.y), near.z);
  let leave = min(min(far.x, far.y), far.z);
  let inside = smoothstep(-0.02, 0.03, leave - max(into, 0.0));
  let under = length(max(abs(o.xz) - c.size.xz, vec2f(0.0)));
  let contact = 1.0 - smoothstep(0.0, 0.07, under);
  let k = max(inside * 0.34, contact * 0.22);
  if (k <= 0.005) { discard; }
  return vec4f(vec3f(1.0 - k, 1.0 - k, 1.0 - k * 0.82), 1.0);
}`;

// The moving sheet goes over the picture with the same miniature blur the picture has.
export const VEIL = `${FRAME}
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var sheet: texture_2d<f32>;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0);
}
fn at(p: vec2i) -> vec4f { return textureLoad(sheet, clamp(p, vec2i(0), vec2i(F.size.xy) - 1), 0); }

@fragment fn fs(@builtin(position) xy: vec4f) -> @location(0) vec4f {
  let p = vec2i(xy.xy);
  var c = at(p);
  // a light softening everywhere takes the stair steps off the edges
  let band = smoothstep(0.24, 0.55, abs(xy.y / f32(F.size.y) - 0.53));
  let reach = max(0.9, band * f32(F.size.y) * 0.0062);
  var soft = c * 2.0;
  for (var k = 1; k <= 12; k++) {
    let a = f32(k) * 2.399963;
    soft += at(p + vec2i(round(vec2f(cos(a), sin(a)) * reach * sqrt(f32(k) / 12.0))));
  }
  c = soft / 14.0;
  return c;
}`;

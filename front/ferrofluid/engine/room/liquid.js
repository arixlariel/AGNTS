// Everything that lives on the benches: the dishes, the liquid in them (a height field per dish, baked on the GPU
// from the physics of sim.js), the spheres that float over it, the threads between them and the drops that fall.
import * as THREE from '/vendor/three/build/three.module.js';
import { PEAK_R, WAVE_N } from '../sim.js';
import { MAX_POOLS, TRAY_R, POOL_R } from './layout.js';
import { COMMON } from './shaders.js';

const TILE = 192, COLS = 6, ROWS = Math.ceil(MAX_POOLS / COLS), PEAKS_MAX = MAX_POOLS * 64;
export const LIMITS = { blobs: 64, links: 48, drops: 96 };
const HEIGHT = 0.8;

const FULL_VS = `void main() { gl_Position = vec4(position.xy, 0., 1.); }`;
const material = (opts) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, ...opts });
const out = (fs) => `precision highp float; out vec4 outColor;\n${fs.replaceAll('gl_FragColor', 'outColor')}`;

function heights(renderer) {
  const make = () => new THREE.WebGLRenderTarget(COLS * TILE, ROWS * TILE, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  const splat = make(), height = make();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // one quad per peak, added up as v^3: the same blend that gives smooth saddles between neighbours
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  const a = new THREE.InstancedBufferAttribute(new Float32Array(PEAKS_MAX * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(PEAKS_MAX * 4), 4);
  a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage);
  quad.setAttribute('a', a); quad.setAttribute('b', b);
  const splatMesh = new THREE.Mesh(quad, material({
    depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: `in vec4 a, b; out vec2 d; flat out vec3 form;
      void main() {
        vec2 p = a.zw + position.xy * b.y;
        vec2 px = a.xy + (p + 1.) * .5 * ${TILE}.;
        d = position.xy; form = b.xzw;
        gl_Position = vec4(px / vec2(${COLS * TILE}., ${ROWS * TILE}.) * 2. - 1., 0., 1.);
      }`,
    fragmentShader: out(`in vec2 d; flat in vec3 form;
      void main() {
        float q = length(d);
        if (q >= 1.) discard;
        float eps = .085, s = 1. - (sqrt(q * q + eps * eps) - eps) / (sqrt(1. + eps * eps) - eps);
        float h = s * s * (.35 + .65 * s);
        if (form.y > 0.) h = mix(h, s * s * s * s, form.y);
        if (form.z > 0.) h = mix(h, (1. - q * q) * (1. - q * q), form.z);
        float v = form.x * h;
        gl_FragColor = vec4(v * v * v, 0., 0., 0.);
      }`),
  }));
  splatMesh.frustumCulled = false;

  // peaks, waves, rings and the dome into one height per texel, with its slope
  const waves = new THREE.DataTexture(new Float32Array(COLS * WAVE_N * ROWS * WAVE_N), COLS * WAVE_N, ROWS * WAVE_N, THREE.RedFormat, THREE.FloatType);
  const uniforms = { splat: { value: splat.texture }, waves: { value: waves }, origin: { value: new THREE.Vector2() }, cell: { value: new THREE.Vector2() }, field: { value: 0 }, rings: { value: 0 }, time: { value: 0 } };
  const combine = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material({
    depthTest: false, depthWrite: false, uniforms, vertexShader: FULL_VS,
    fragmentShader: out(`uniform sampler2D splat, waves; uniform vec2 origin, cell; uniform float field, rings, time;
      float height(ivec2 t) {
        ivec2 c = clamp(t, ivec2(0), ivec2(${TILE - 1}));
        vec2 p = (vec2(c) + .5) / ${TILE}. * 2. - 1.;
        float r = length(p);
        if (r >= .985) return .03;
        float peaks = pow(max(texelFetch(splat, ivec2(origin) + c, 0).r, 0.), 1. / 3.);
        vec2 g = (p + 1.) * .5 * float(${WAVE_N - 1});
        ivec2 i = min(ivec2(g), ivec2(${WAVE_N - 2})), w = ivec2(cell) + i;
        vec2 f = g - vec2(i);
        float wave = mix(mix(texelFetch(waves, w, 0).r, texelFetch(waves, w + ivec2(1, 0), 0).r, f.x), mix(texelFetch(waves, w + ivec2(0, 1), 0).r, texelFetch(waves, w + ivec2(1, 1), 0).r, f.x), f.y);
        float edge = max(0., 1. - (1. - r) * 16.);
        float ring = sin(r * 34. - time * 2.2) * rings * .0065 * (1. - r) * min(1., r * 4.);
        return peaks + wave * (1. - edge) + ring + field * .045 * (1. - r * r) + .03 * edge * edge;
      }
      void main() {
        ivec2 t = ivec2(gl_FragCoord.xy) - ivec2(origin);
        float k = ${TILE}. / 4.;
        gl_FragColor = vec4(height(t), (height(t + ivec2(1, 0)) - height(t - ivec2(1, 0))) * k, (height(t + ivec2(0, 1)) - height(t - ivec2(0, 1))) * k, 0.);
      }`),
  }));
  combine.frustumCulled = false;

  const tile = (seat) => [(seat % COLS) * TILE, Math.floor(seat / COLS) * TILE];
  const clearColor = new THREE.Color(0, 0, 0);

  /** Bakes the pools in `dirty`, each { seat, sim }. */
  function bake(dirty) {
    if (!dirty.length) return;
    let n = 0;
    const was = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setClearColor(clearColor, 0);
    splat.scissorTest = true;
    for (const { seat, sim } of dirty) {
      const [ox, oy] = tile(seat);
      splat.scissor.set(ox, oy, TILE, TILE);
      renderer.setRenderTarget(splat);
      renderer.clear(true, false, false);
      // roundness runs from needle (-1) through the natural peak (0) to soft dome (1)
      const round = (sim.tension - 1) / 0.6, needle = Math.max(0, -round), soft = Math.max(0, round);
      const R = PEAK_R * (1 - 0.18 * needle + 0.22 * soft), tall = 1 + 0.45 * needle - 0.3 * soft;
      for (const p of sim.peaks) {
        if (p.a < 0.004 || n >= PEAKS_MAX) continue;
        // spikes follow the field lines, which fan out from the magnet under the middle
        const lean = 1 + 0.16 * p.a * Math.max(0, 1 - (p.x * p.x + p.z * p.z) * 0.6);
        a.array.set([ox, oy, p.x * lean, p.z * lean], n * 4);
        b.array.set([p.a * tall * HEIGHT, R, needle, soft], n * 4);
        n++;
      }
      const cx = (seat % COLS) * WAVE_N, cy = Math.floor(seat / COLS) * WAVE_N, data = waves.image.data, row = COLS * WAVE_N;
      for (let j = 0; j < WAVE_N; j++) data.set(sim.u.subarray(j * WAVE_N, (j + 1) * WAVE_N), (cy + j) * row + cx);
    }
    waves.needsUpdate = true;
    quad.instanceCount = n;
    for (const at of [a, b]) { at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = true; }
    splat.scissorTest = false;
    renderer.setRenderTarget(splat);
    if (n) renderer.render(splatMesh, cam);
    height.scissorTest = true;
    for (const { seat, sim } of dirty) {
      const [ox, oy] = tile(seat);
      height.viewport.set(ox, oy, TILE, TILE);
      height.scissor.set(ox, oy, TILE, TILE);
      renderer.setRenderTarget(height);
      uniforms.origin.value.set(ox, oy);
      uniforms.cell.value.set((seat % COLS) * WAVE_N, Math.floor(seat / COLS) * WAVE_N);
      uniforms.field.value = sim.p.field; uniforms.rings.value = sim.p.rings; uniforms.time.value = sim.time;
      renderer.render(combine, cam);
    }
    renderer.setRenderTarget(null);
    renderer.setClearColor(was, alpha);
  }
  return { bake, texture: height.texture, tile };
}

// ---- the looks of what lives on the bench ----------------------------------------------------------------------
// every one of these takes its soft light from the number measured on the bench under it (aLight)
const LIT = `
  ${COMMON}
  // a glossy body: a little of its own colour, the sun and the room in its skin
  vec3 glossy(vec3 p, vec3 N, vec3 V, vec3 diffuse, vec3 f0, float rough, vec3 light, float sun, float open) {
    vec3 E = light * clamp(dot(irradiance(N), vec3(.2126, .7152, .0722)) / max(dot(irradiance(vec3(0., 1., 0.)), vec3(.2126, .7152, .0722)), 1e-4), .35, 1.8);
    vec3 c = diffuse * (E * open + sunColor * max(dot(N, sunDir), 0.) * sun / PI);
    c += sunSpecular(N, V, f0, rough) * sun;
    vec3 R = reflect(-V, N);
    float nv = max(dot(N, V), .02);
    vec2 ab = envBRDF(nv, rough);
    c += envFrom(p, R, rough) * (f0 * ab.x + ab.y) * open;
    return c;
  }`;

const LIQUID_VS = `
uniform sampler2D heightMap;
in vec2 disk;
in vec4 aPlace;   // centre x, y, z, radius
in vec4 aTile;    // origin in the atlas (texels), roughness, metal
in vec3 aTint, aLight;
out vec3 vP, vTint, vLight;
out vec2 vDisk;
flat out vec4 vTile, vPlace;
const vec2 ATLAS = vec2(${COLS * TILE}., ${ROWS * TILE}.);
void main() {
  vec2 uv = (aTile.xy + clamp((disk + 1.) * .5 * ${TILE}., .5, ${TILE}. - .5)) / ATLAS;
  float h = textureLod(heightMap, uv, 0.).r;
  vP = aPlace.xyz + vec3(disk.x, h, disk.y) * aPlace.w;
  vTint = aTint; vLight = aLight; vDisk = disk; vTile = aTile; vPlace = aPlace;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;

const LIQUID_FS = `${LIT}
uniform sampler2D heightMap;
in vec3 vP, vTint, vLight;
in vec2 vDisk;
flat in vec4 vTile, vPlace;
const vec2 ATLAS = vec2(${COLS * TILE}., ${ROWS * TILE}.);
vec3 field(vec2 p) { return texture(heightMap, (vTile.xy + clamp((p + 1.) * .5 * ${TILE}., .5, ${TILE}. - .5)) / ATLAS).rgb; }
// how much of the way towards d the liquid itself is in: the spikes shade and mirror one another
float blocked(vec2 p, float h, vec3 d, float far) {
  float shut = 0.;
  for (int i = 1; i <= 10; i++) {
    float t = far * pow(float(i) / 10., 1.5);
    vec2 q = p + d.xz * t;
    if (dot(q, q) > 1.) break;
    shut = max(shut, smoothstep(-.012, .025, field(q).r - (h + d.y * t) - .004));
  }
  return shut;
}
void main() {
  vec3 f = field(vDisk);
  vec3 N = normalize(vec3(-f.g, 1., -f.b));
  vec3 V = normalize(cameraPosition - vP);
  if (dot(N, V) < .02) N = normalize(N + V * (.02 - dot(N, V)));
  float around = 0.;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * .785398 + .3;
    around += max(field(vDisk + vec2(cos(a), sin(a)) * .13).r - f.r, 0.);
  }
  float open = clamp(1. - around / 8. * 4.5, .12, 1.);
  float metal = vTile.w, rough = vTile.z;
  // black ferrofluid at rest; at work it takes the colour of what it is doing
  vec3 f0 = mix(vTint * .55 + .025, vec3(.055), metal);
  vec3 diffuse = mix(vTint * .045, vec3(.004), metal);
  float sun = sunShadow(vec3(vP.x, vPlace.y + .05, vP.z), vec3(0., 1., 0.), gl_FragCoord.xy);
  if (sun > 0.) sun *= 1. - blocked(vDisk, f.r, sunDir, .7);
  vec3 R = reflect(-V, N);
  float twice = blocked(vDisk, f.r, R, .55);
  vec3 c = glossy(vP, N, V, diffuse, f0, rough, vLight, sun, open);
  // where the mirrored ray meets the liquid again it sees black liquid lit by the room, not the room itself
  vec3 R2 = reflect(R, normalize(vec3(-R.x, .6, -R.z)));
  c = mix(c, c * .15 + envDir(R2, .25) * f0 * f0 * 1.4, twice * .85);
  gl_FragColor = vec4(c, 1.);
}`;

const DISH_VS = `
in vec4 aPlace; in vec3 aLight;
out vec3 vP, vN, vLight; out vec2 vLocal;
void main() {
  vP = position + aPlace.xyz; vN = normal; vLight = aLight; vLocal = position.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;
const DISH_FS = `${LIT}
in vec3 vP, vN, vLight; in vec2 vLocal;
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
  if (!gl_FrontFacing) N = -N;
  float r = length(vLocal) / ${TRAY_R};
  float speck = fract(sin(dot(floor((vP.xz) * 900.), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 glaze = vec3(.70, .68, .63) * (1. - .06 * step(.985, speck));
  float open = mix(.45, 1., smoothstep(.55, .92, r));
  float sun = sunShadow(vP, N, gl_FragCoord.xy);
  gl_FragColor = vec4(glossy(vP, N, V, glaze, vec3(.04), .10, vLight, sun, open), 1.);
}`;

const BODY_VS = `
in vec3 aTint, aLight; in vec3 aForm;   // thorns, film, glow
out vec3 vP, vN, vTint, vLight, vForm;
void main() {
  vec3 p = position, n = normal;
  if (aForm.x > 0.) {
    float k = pow(max(sin(p.x * 11.) * sin(p.y * 11. + 1.7) * sin(p.z * 11. + .6), 0.), .7);
    p += n * k * aForm.x * 2.2;
  }
  vec4 w = instanceMatrix * vec4(p, 1.);
  vP = w.xyz; vN = normalize(mat3(instanceMatrix) * n); vTint = aTint; vLight = aLight; vForm = aForm;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const BODY_FS = `${LIT}
in vec3 vP, vN, vTint, vLight, vForm;
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
  float nv = max(dot(N, V), .02);
  vec3 tint = vTint;
  if (vForm.y > 0.) tint = mix(tint, .5 + .5 * cos(6.2831 * (nv * 1.6 + vec3(0., .33, .67))), vForm.y * .7);
  float sun = sunShadow(vP, N, gl_FragCoord.xy);
  // lacquered metal: the room in its skin, tinted, and a little light of its own deep inside
  vec3 c = glossy(vP, N, V, tint * .025, tint * .82 + .03, .055, vLight, sun, 1.);
  c += tint * vForm.z * nv * nv * .5;
  // the bench under it sends some light back up
  c += tint * vLight * max(-N.y, 0.) * .25;
  gl_FragColor = vec4(c, 1.);
}`;

const RING_VS = `
in vec3 aTint;
out vec3 vTint;
void main() { vTint = aTint; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }`;
const RING_FS = `precision highp float; in vec3 vTint; void main() { gl_FragColor = vec4(vTint, 1.); }`;

/** shared: the uniforms of the room (env, shadow, sun); lightAt(x, z) gives the soft light on a bench there. */
export function createLife(renderer, shared, lightAt) {
  const atlas = heights(renderer);
  const group = new THREE.Group();
  const shader = (vertexShader, fragmentShader, uniforms = {}, extra = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader: out(fragmentShader.replace('precision highp float;', '')), uniforms: { ...shared, ...uniforms }, side: THREE.DoubleSide, ...extra });
  const attr = (geometry, name, size, count) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const keep = (mesh) => { mesh.frustumCulled = false; group.add(mesh); return mesh; };

  // the liquid: a disk cut fine, one copy per dish
  const N = 150;
  const disk = [], index = [];
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      let x = (i / N) * 2 - 1, z = (j / N) * 2 - 1;
      const r = Math.hypot(x, z);
      if (r > 1) { x /= r; z /= r; }
      disk.push(x, z);
    }
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; index.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
  const lg = new THREE.InstancedBufferGeometry();
  lg.setIndex(index);
  lg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((disk.length / 2) * 3), 3));
  lg.setAttribute('disk', new THREE.Float32BufferAttribute(disk, 2));
  const L = { place: attr(lg, 'aPlace', 4, MAX_POOLS), tile: attr(lg, 'aTile', 4, MAX_POOLS), tint: attr(lg, 'aTint', 3, MAX_POOLS), light: attr(lg, 'aLight', 3, MAX_POOLS) };
  keep(new THREE.Mesh(lg, shader(LIQUID_VS, LIQUID_FS, { heightMap: { value: atlas.texture } })));

  // the dishes: glazed porcelain, turned on a lathe
  const R = TRAY_R, profile = [[0.001, 0.005], [POOL_R - 0.004, 0.005], [POOL_R + 0.003, 0.008], [R - 0.016, 0.026], [R - 0.011, 0.0315], [R - 0.005, 0.033], [R, 0.030], [R - 0.001, 0.024], [R - 0.02, 0.008], [R - 0.045, 0.002], [R - 0.05, 0]].map(([x, y]) => new THREE.Vector2(x, y));
  const lathe = new THREE.LatheGeometry(profile.reverse(), 96);
  const dg = new THREE.InstancedBufferGeometry();
  dg.setIndex(lathe.index);
  dg.setAttribute('position', lathe.attributes.position);
  dg.setAttribute('normal', lathe.attributes.normal);
  const D = { place: attr(dg, 'aPlace', 4, MAX_POOLS), light: attr(dg, 'aLight', 3, MAX_POOLS) };
  const dishes = keep(new THREE.Mesh(dg, shader(DISH_VS, DISH_FS)));

  // a lamp of the colour of its state round the foot of each dish
  const torus = new THREE.TorusGeometry(TRAY_R - 0.028, 0.0032, 8, 96).rotateX(Math.PI / 2);
  const rings = new THREE.InstancedMesh(torus, shader(RING_VS, RING_FS), MAX_POOLS);
  const ringTint = attr(torus, 'aTint', 3, MAX_POOLS);
  keep(rings);

  // spheres, drops and threads
  const body = (geometry, count) => {
    const mesh = new THREE.InstancedMesh(geometry, shader(BODY_VS, BODY_FS), count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return { mesh: keep(mesh), tint: attr(geometry, 'aTint', 3, count), light: attr(geometry, 'aLight', 3, count), form: attr(geometry, 'aForm', 3, count) };
  };
  const balls = body(new THREE.IcosahedronGeometry(1, 24), LIMITS.blobs);
  const drops = body(new THREE.IcosahedronGeometry(1, 3), LIMITS.drops);
  const links = body(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0), LIMITS.links * 8);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), from = new THREE.Vector3(), to = new THREE.Vector3(), size = new THREE.Vector3(), dir = new THREE.Vector3();
  const flag = (...list) => { for (const a of list) a.needsUpdate = true; };

  /** s: { pools, blobs, links, drops, dirty } */
  function update(s) {
    atlas.bake(s.dirty);
    s.pools.forEach((p, i) => {
      const [u, v] = atlas.tile(p.seat), light = lightAt(p.seat);
      L.place.array.set([p.x, p.y, p.z, p.r], i * 4);
      L.tile.array.set([u, v, p.rough, p.metal], i * 4);
      L.tint.array.set(p.liquid, i * 3);
      L.light.array.set(light, i * 3);
      D.place.array.set([p.x, p.y - 0.008, p.z, 0], i * 4);
      D.light.array.set(light, i * 3);
      ringTint.array.set(p.glow, i * 3);
      rings.setMatrixAt(i, m.makeTranslation(p.x, p.y - 0.004, p.z));
    });
    lg.instanceCount = dg.instanceCount = rings.count = s.pools.length;
    flag(L.place, L.tile, L.tint, L.light, D.place, D.light, ringTint, rings.instanceMatrix);

    s.blobs.forEach((b, i) => {
      balls.mesh.setMatrixAt(i, m.compose(from.set(b.x, b.y, b.z), q.identity(), size.setScalar(b.r)));
      balls.tint.array.set(b.tint, i * 3);
      balls.light.array.set(b.light, i * 3);
      balls.form.array.set([b.spike / Math.max(b.r, 1e-4), b.film, b.glow], i * 3);
    });
    balls.mesh.count = s.blobs.length;

    s.drops.forEach((d, i) => {
      drops.mesh.setMatrixAt(i, m.compose(from.set(d.p[0], d.p[1], d.p[2]), q.identity(), size.set(d.r, d.r * 1.35, d.r)));
      drops.tint.array.set(d.tint, i * 3);
      drops.light.array.set(d.light, i * 3);
      drops.form.array.set([0, 0, 0], i * 3);
    });
    drops.mesh.count = s.drops.length;

    // a thread sags from one sphere to the other, thin in the middle
    let n = 0;
    for (const [i, j] of s.links) {
      const A = s.blobs[i], B = s.blobs[j], sag = 0.012;
      const at = (t, v) => v.set(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t - Math.sin(t * Math.PI) * sag, A.z + (B.z - A.z) * t);
      for (let k = 0; k < 8 && n < LIMITS.links * 8; k++, n++) {
        at(k / 8, from); at((k + 1) / 8, to);
        const len = dir.subVectors(to, from).length(), thick = 0.0045 * (1 - 0.65 * Math.sin(((k + 0.5) / 8) * Math.PI));
        links.mesh.setMatrixAt(n, m.compose(from, q.setFromUnitVectors(up, dir.normalize()), size.set(thick, len, thick)));
        links.tint.array.set(A.tint, n * 3);
        links.light.array.set(A.light, n * 3);
        links.form.array.set([0, 0, 0], n * 3);
      }
    }
    links.mesh.count = n;
    for (const set of [balls, drops, links]) flag(set.mesh.instanceMatrix, set.tint, set.light, set.form);
  }

  return { group, update, dishes };
}

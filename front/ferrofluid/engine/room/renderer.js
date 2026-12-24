// Draws the workshop: loads what tools/ferrofluid/room.py baked, then each frame a mirror for the floor, the room
// with everything on the benches, a touch of glare and Blender's own development curve.
import * as THREE from '/vendor/three/build/three.module.js';
import { COMMON, SURFACE_VS, SURFACE_FS, DEPTH_VS, DEPTH_FS, ENV_LODS } from './shaders.js';
import { createLife } from './liquid.js';
import { SEATS, TABLES, MAX_POOLS, TOP } from './layout.js';

const ASSETS = new URL('../../assets/', import.meta.url);
export const EXPOSURE = 3.0;

async function bitmap(file) {
  const res = await fetch(new URL(file, ASSETS));
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' });
}
function pixelsOf(image) {
  const c = new OffscreenCanvas(image.width, image.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  return g.getImageData(0, 0, image.width, image.height).data;
}

async function loadRoom(renderer) {
  const res = await fetch(new URL('room.json', ASSETS));
  if (!res.ok) throw new Error(`room.json: ${res.status}`);
  const room = await res.json();
  const chunks = await Promise.all(Array.from({ length: room.chunks }, async (_, i) => {
    const r = await fetch(new URL(`geo-${i}.bin`, ASSETS));
    if (!r.ok) throw new Error(`geo-${i}.bin: ${r.status}`);
    return r.arrayBuffer();
  }));
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  chunks.reduce((at, c) => { bytes.set(new Uint8Array(c), at); return at + c.byteLength; }, 0);

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures = new Map();
  const texture = (file, { srgb = false, repeat = true } = {}) => {
    if (!textures.has(file)) {
      textures.set(file, bitmap(file).then((image) => {
        const t = new THREE.Texture(image);
        t.flipY = false;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        t.generateMipmaps = repeat;
        t.minFilter = repeat ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
        t.anisotropy = repeat ? aniso : 1;
        t.needsUpdate = true;
        return t;
      }));
    }
    return textures.get(file);
  };
  return { room, bytes: bytes.buffer, texture };
}

/** The picture of the room, decoded, each level blurrier than the last, and its soft light in nine numbers. */
function environment(image, top) {
  let w = image.width, h = image.height;
  const src = pixelsOf(image);
  let level = new Float32Array(w * h * 4);
  for (let i = 0; i < level.length; i += 4) {
    for (let c = 0; c < 3; c++) level[i + c] = (src[i + c] / 255) ** 3 * top;
    level[i + 3] = 1;
  }
  const sh = Array.from({ length: 9 }, () => [0, 0, 0]);
  const band = [Math.PI, (2 * Math.PI) / 3, (2 * Math.PI) / 3, (2 * Math.PI) / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4];
  for (let j = 0; j < h; j += 4) {
    const lat = ((j + 0.5) / h - 0.5) * Math.PI, y = Math.sin(lat), c = Math.cos(lat);
    const solid = c * ((Math.PI * 4) / h) * ((Math.PI * 2 * 4) / w);
    for (let i = 0; i < w; i += 4) {
      const lon = ((i + 0.5) / w - 0.5) * Math.PI * 2, x = Math.sin(lon) * c, z = -Math.cos(lon) * c;
      const basis = [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
      const at = (j * w + i) * 4;
      for (let k = 0; k < 9; k++) for (let q = 0; q < 3; q++) sh[k][q] += level[at + q] * basis[k] * solid * band[k] / Math.PI;
    }
  }
  const half = (a) => { const out = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) out[i] = THREE.DataUtils.toHalfFloat(Math.min(a[i], 60000)); return out; };
  const mips = [{ data: half(level), width: w, height: h }];
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), next = new Float32Array(nw * nh * 4);
    // a tent over the four by four texels around, so the blur stays round rather than square
    const k = [1, 3, 3, 1];
    for (let j = 0; j < nh; j++) {
      for (let i = 0; i < nw; i++) {
        const out = (j * nw + i) * 4;
        for (let b = 0; b < 4; b++) {
          const y = Math.min(h - 1, Math.max(0, j * 2 + b - 1));
          for (let a = 0; a < 4; a++) {
            const x = (i * 2 + a - 1 + w) % w, from = (y * w + x) * 4, f = (k[a] * k[b]) / 64;
            for (let c = 0; c < 4; c++) next[out + c] += level[from + c] * f;
          }
        }
      }
    }
    level = next; w = nw; h = nh;
    mips.push({ data: half(level), width: w, height: h });
  }
  const t = new THREE.DataTexture(mips[0].data, mips[0].width, mips[0].height, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mipmaps = mips;
  t.generateMipmaps = false;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return { texture: t, sh: sh.map((v) => new THREE.Vector3(...v)) };
}

const FULL_VS = 'out vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms, vertexShader: FULL_VS, fragmentShader: `precision highp float; in vec2 v; out vec4 outColor;\n${fragmentShader}` });

/** Null where this browser cannot draw it at all. */
export async function createRenderer(canvas) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch { return null; }
  if (!renderer.extensions.has('EXT_color_buffer_float')) return null;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  const errors = [];
  renderer.debug.onShaderError = (gl, program, vs, fs) => { const log = `${gl.getProgramInfoLog(program)} ${gl.getShaderInfoLog(vs)} ${gl.getShaderInfoLog(fs)}`; errors.push(log); console.error(log); };

  const { room, bytes, texture } = await loadRoom(renderer);
  const [envImage, lut] = await Promise.all([bitmap(room.env.f), texture('lut.png', { repeat: false })]);
  const env = environment(envImage, room.env.x);
  const [x0, x1, z0, z1, H] = room.room;
  const sunDir = new THREE.Vector3(...room.sun.dir);

  // ---- the sun's view of the room, redrawn only when a bench or a dish comes or goes
  const sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
  const middle = new THREE.Vector3((x0 + x1) / 2, H / 2, (z0 + z1) / 2);
  sunCam.position.copy(sunDir).multiplyScalar(16).add(middle);
  sunCam.lookAt(middle);
  sunCam.updateMatrixWorld();
  {
    const box = new THREE.Box3(), p = new THREE.Vector3();
    for (const x of [x0 - 0.5, x1]) for (const y of [0, H]) for (const z of [z0, z1]) box.expandByPoint(p.set(x, y, z).applyMatrix4(sunCam.matrixWorldInverse));
    Object.assign(sunCam, { left: box.min.x, right: box.max.x, bottom: box.min.y, top: box.max.y, near: -box.max.z - 1, far: -box.min.z + 1 });
    sunCam.updateProjectionMatrix();
  }
  const shadowSize = Math.min(4096, renderer.capabilities.maxTextureSize);
  const shadow = new THREE.WebGLRenderTarget(shadowSize, shadowSize, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });

  const shared = {
    envMap: { value: env.texture }, shadowMap: { value: shadow.texture },
    sunMatrix: { value: new THREE.Matrix4().multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse) },
    sunDir: { value: sunDir }, sunColor: { value: new THREE.Vector3(...room.sun.color) }, sh: { value: env.sh },
    roomBox: { value: new THREE.Vector4(x0, x1, z0, z1) }, winBox: { value: new THREE.Vector4(room.window.y0, room.window.y1, room.window.z0, room.window.z1) }, roomHeight: { value: H }, envTop: { value: room.env.x }, envAt: { value: new THREE.Vector3(...room.env.at) },
  };
  const bench = {
    trays: { value: Array.from({ length: MAX_POOLS }, () => new THREE.Vector4()) }, trayCount: { value: 0 },
    balls: { value: Array.from({ length: 64 }, () => new THREE.Vector4()) }, ballCount: { value: 0 },
  };
  const floor = {
    shadeOn: { value: TABLES.map(() => 0) }, tableAt: { value: TABLES.map(([x, z]) => new THREE.Vector2(x, z)) },
    mirrorMap: { value: null }, resolution: { value: new THREE.Vector2(1, 1) }, shadeMap: { value: await texture('l_shade.jpg', { repeat: false }) },
  };

  // ---- what stands still
  const scene = new THREE.Scene(), shadowScene = new THREE.Scene();
  const meshes = [];
  const lightmaps = {};
  await Promise.all(Object.entries(room.light).map(async ([name, l]) => { lightmaps[name] = { texture: await texture(l.f, { repeat: false }), top: l.x }; }));
  const empty = new THREE.Texture();
  // where the bulb of each desk lamp is: the middle of the part of the model that is its light
  const lamps = TABLES.map(([x, z]) => new THREE.Vector3(x, TOP + 0.45, z));
  for (const e of room.meshes) {
    if (e.mat !== 'desk_lamp_arm_01_light') continue;
    const n = Number(e.group.slice(1)), box = new THREE.Box3().setFromArray(new Float32Array(bytes, ...e.p));
    box.getCenter(lamps[n]);
  }
  for (const e of room.meshes) {
    // the wall of the old yard gave way to a garden
    if (e.group === 'out' && e.mat === 'outside') continue;
    const m = room.materials[e.mat];
    const glow = /_glass$/.test(e.mat) ? [2.6, 1.5, 0.62] : /_light$/.test(e.mat) ? [1.5, 0.95, 0.45] : null;
    const g = new THREE.BufferGeometry();
    const view = (Type, [at, n]) => new Type(bytes, at, n);
    g.setAttribute('position', new THREE.BufferAttribute(view(Float32Array, e.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(view(Int8Array, e.n), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(view(Float32Array, e.uv), 2));
    if (e.lm) g.setAttribute('lm', new THREE.BufferAttribute(view(Uint16Array, e.lm), 2, true));
    else {
      // half floats as they are where the browser has the type, unpacked where it does not
      const vl = typeof Float16Array === 'function' ? view(Float16Array, e.vl) : Float32Array.from(view(Uint16Array, e.vl), (v) => THREE.DataUtils.fromHalfFloat(v));
      g.setAttribute('vlight', new THREE.BufferAttribute(vl, 4));
    }
    g.setIndex(new THREE.BufferAttribute(view(Uint32Array, e.i), 1));
    g.computeBoundingSphere();

    const lit = lightmaps[e.group];
    const isFloor = e.group === 'floor', isTop = e.group.startsWith('top');
    const defines = { ...(e.lm && { LIGHTMAP: 1 }), ...(m.d && { USE_TEX: 1 }), ...(m.n && { USE_NR: 1 }), ...(m.m && { USE_METAL: 1 }), ...(m.alpha && { CUTOUT: 1 }), ...(isFloor && { FLOOR: 1 }), ...(isTop && { BENCH: 1 }), ...(glow && { EMIT: 1 }), ...(e.group === 'out' && e.mat === 'ground' && { YARD: 1 }) };
    const [map, nrMap, metalMap] = await Promise.all([m.d ? texture(m.d, { srgb: true }) : empty, m.n ? texture(m.n) : empty, m.m ? texture(m.m) : empty]);
    const material = new THREE.ShaderMaterial({
      defines, side: THREE.DoubleSide, vertexShader: SURFACE_VS, fragmentShader: SURFACE_FS(MAX_POOLS),
      uniforms: {
        ...shared, ...(isTop && { ...bench, lampAt: { value: lamps[+e.group.slice(3)] } }), ...(glow && { glow: { value: new THREE.Vector3(...glow) } }), ...(isFloor && floor), mirrored: { value: 0 },
        map: { value: map }, nrMap: { value: nrMap }, metalMap: { value: metalMap }, tint: { value: new THREE.Vector3(...m.color) }, roughness: { value: m.rough }, metalness: { value: m.metal },
        lightMap: { value: lit?.texture || empty }, lightTop: { value: lit?.top || 1 },
      },
    });
    const mesh = new THREE.Mesh(g, material);
    mesh.matrixAutoUpdate = false;
    mesh.userData.group = e.group;
    scene.add(mesh);
    let depth = null;
    if (e.group !== 'out' && !glow) {
      depth = new THREE.Mesh(g, new THREE.ShaderMaterial({ defines: m.alpha ? { CUTOUT: 1 } : {}, side: THREE.DoubleSide, vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, uniforms: { map: { value: map } } }));
      shadowScene.add(depth);
    }
    meshes.push({ mesh, depth, group: e.group });
  }

  // ---- the soft light on the benches where each dish stands, read from their lightmaps
  const trayLight = await (async () => {
    const out = [];
    const read = new Map();
    for (const [seat, s] of SEATS.entries()) {
      const name = `top${s.table}`, l = room.light[name];
      if (!read.has(name)) {
        const image = await bitmap(l.f);
        const top = meshes.find((x) => x.group === name).mesh.geometry;
        const P = top.attributes.position.array, N = top.attributes.normal, T = top.attributes.lm;
        const box = [1e9, -1e9, 1e9, -1e9], uv = [1, 0, 1, 0];
        for (let i = 0; i < N.count; i++) {
          if (N.getY(i) < 0.99 || Math.abs(P[i * 3 + 1] - room.top) > 0.002) continue;
          box[0] = Math.min(box[0], P[i * 3]); box[1] = Math.max(box[1], P[i * 3]); box[2] = Math.min(box[2], P[i * 3 + 2]); box[3] = Math.max(box[3], P[i * 3 + 2]);
          uv[0] = Math.min(uv[0], T.getX(i)); uv[1] = Math.max(uv[1], T.getX(i)); uv[2] = Math.min(uv[2], T.getY(i)); uv[3] = Math.max(uv[3], T.getY(i));
        }
        read.set(name, { data: pixelsOf(image), w: image.width, h: image.height, box, uv, top: l.x });
      }
      const { data, w, h, box, uv, top } = read.get(name);
      const light = [0, 0, 0];
      let count = 0;
      // around the dish, not under it: there it is its own shadow
      for (let a = 0; a < 16; a++) {
        const x = s.x + Math.cos(a * 0.3927) * 0.3, z = s.z + Math.sin(a * 0.3927) * 0.3;
        const u = uv[0] + ((x - box[0]) / (box[1] - box[0])) * (uv[1] - uv[0]);
        const v = uv[2] + ((box[3] - z) / (box[3] - box[2])) * (uv[3] - uv[2]);
        if (u < uv[0] || u > uv[1] || v < uv[2] || v > uv[3]) continue;
        const at = (Math.min(h - 1, (v * h) | 0) * w + Math.min(w - 1, (u * w) | 0)) * 4;
        for (let c = 0; c < 3; c++) light[c] += (data[at + c] / 255) ** 3 * top;
        count++;
      }
      out[seat] = light.map((v) => (count ? v / count : 0.05));
    }
    return out;
  })();

  const life = createLife(renderer, shared, (seat) => trayLight[seat]);
  scene.add(life.group);
  const dishDepth = new THREE.Mesh(life.dishes.geometry, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'in vec4 aPlace; out vec2 vUv; void main() { vUv = vec2(0.); gl_Position = projectionMatrix * viewMatrix * vec4(position + aPlace.xyz, 1.); }',
    fragmentShader: DEPTH_FS, uniforms: { map: { value: empty } },
  }));
  dishDepth.frustumCulled = false;
  shadowScene.add(dishDepth);

  // ---- what is outside: a photograph of a garden (Poly Haven, studio_garden, CC0), infinitely far away
  const photo = await texture('garden.jpg', { repeat: false });
  const garden = new THREE.Mesh(new THREE.SphereGeometry(30, 48, 24), new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.BackSide, depthWrite: false, uniforms: { map: { value: photo } },
    vertexShader: 'out vec3 d; void main() { d = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); }',
    fragmentShader: `precision highp float; uniform sampler2D map; in vec3 d; out vec4 outColor;
      void main() {
        vec3 n = normalize(d);
        // the cut of the photograph holds 216 degrees round and from 58 above to 50 below
        float u = .30 + atan(-n.z, -n.x) / 6.2831853, v = .5 - asin(clamp(n.y, -1., 1.)) / 3.1415927;
        vec3 c = texture(map, vec2(u / .6, 1. - (v - .18) / .6)).rgb;
        outColor = vec4(pow(c, vec3(2.2)) * .42, 1.);
      }`,
  }));
  garden.frustumCulled = false;
  garden.renderOrder = 1;
  scene.add(garden);

  // ---- the window glass: it only reflects
  const win = room.window;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(win.z1 - win.z0, win.y1 - win.y0).rotateY(Math.PI / 2), new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: shared,
    vertexShader: 'out vec3 p; void main() { p = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }',
    fragmentShader: `${COMMON.replace('precision highp float;', 'precision highp float; out vec4 outColor;')}
      in vec3 p;
      void main() {
        vec3 V = normalize(cameraPosition - p), N = vec3(sign(V.x), 0., 0.);
        float f = .04 + .96 * pow(1. - abs(dot(N, V)), 5.);
        outColor = vec4(envFrom(p + N * .05, reflect(-V, N), .03) * f, 1.);
      }`,
  }));
  glass.position.set(x0 - win.deep + 0.05, (win.y0 + win.y1) / 2, (win.z0 + win.z1) / 2);
  scene.add(glass);

  // ---- picture
  const make = (opts) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, ...opts });
  const main = make({ samples: 4 });
  const mirror = make({ samples: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const bloomA = make({ depthBuffer: false }), bloomB = make({ depthBuffer: false });
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), flatScene = new THREE.Scene(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  flatScene.add(quad);
  const draw = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(flatScene, flat); };
  const bright = pass('uniform sampler2D a; uniform vec2 d; uniform float e; void main() { vec3 c = vec3(0.); for (int i = 0; i < 4; i++) c += texture(a, v + d * vec2(i < 2 ? -1. : 1., (i & 1) == 0 ? -1. : 1.)).rgb; outColor = vec4(min(c * .25 * e, vec3(12.)), 1.); }', { a: { value: null }, d: { value: new THREE.Vector2() }, e: { value: EXPOSURE } });
  const blur = pass('uniform sampler2D a; uniform vec2 d; void main() { vec3 c = texture(a, v).rgb * .14; float s = .14; for (int i = 1; i < 8; i++) { float f = float(i) * 1.5, w = .14 * exp(-f * f * .03); c += (texture(a, v + d * f).rgb + texture(a, v - d * f).rgb) * w; s += 2. * w; } outColor = vec4(c / s, 1.); }', { a: { value: null }, d: { value: new THREE.Vector2() } });
  const develop = pass(`uniform sampler2D a, b, lut; uniform float e, t, asp;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec3 look(vec3 c) {
      const float N = 33.;
      vec3 x = clamp((log2(max(c, 1e-6)) + 10.) / 16., 0., 1.) * (N - 1.);
      float s = floor(x.b), f = x.b - s;
      vec2 at = vec2((x.r + .5) / (N * N), (x.g + .5) / N);
      return mix(texture(lut, at + vec2(s / N, 0.)).rgb, texture(lut, at + vec2(min(s + 1., N - 1.) / N, 0.)).rgb, f);
    }
    void main() {
      vec2 q = (v - .5) * vec2(asp, 1.);
      float r = dot(q, q);
      vec2 d = (v - .5) * r * .0014;
      vec3 c = vec3(texture(a, v + d).r, texture(a, v).g, texture(a, v - d).b) * e;
      c = mix(c, texture(b, v).rgb, .035);
      c *= 1. - .26 * smoothstep(.15, 1.3, r);
      c = look(c);
      float g = hash(gl_FragCoord.xy + t) + hash(gl_FragCoord.xy + t + 71.3) - 1.;
      outColor = vec4(c + g * (.022 - .014 * dot(c, vec3(.33))), 1.);
    }`, { a: { value: main.texture }, b: { value: bloomA.texture }, lut: { value: lut }, e: { value: EXPOSURE }, t: { value: 0 }, asp: { value: 1 } });

  const camera = new THREE.PerspectiveCamera(40, 1, 0.03, 60), mirrorCam = new THREE.PerspectiveCamera();
  mirrorCam.matrixAutoUpdate = false;
  mirrorCam.matrixWorldAutoUpdate = false;
  const sky = new THREE.Color(...room.sky);
  let width = 0, height = 0, shown = '', frame = 0;

  function size(w, h) {
    if (w === width && h === height) return;
    width = w; height = h;
    main.setSize(w, h);
    mirror.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    bloomA.setSize(Math.max(2, w >> 3), Math.max(2, h >> 3));
    bloomB.setSize(Math.max(2, w >> 3), Math.max(2, h >> 3));
    floor.resolution.value.set(w, h);
  }

  const setMirrored = (on) => { for (const { mesh } of meshes) mesh.material.uniforms.mirrored.value = on; };
  const seatsKey = (s) => `${s.tables}|${s.pools.map((p) => `${p.seat}:${p.r.toFixed(2)}`)}`;

  /**
   * s: { pools, blobs, links, drops, dirty, tables, time }
   * cam: { pos, fwd, up, frustum: [left, right, top, bottom] at one metre }
   */
  function render(s, cam, w, h, canvasW, canvasH) {
    if (canvas.width !== canvasW || canvas.height !== canvasH) renderer.setSize(canvasW, canvasH, false);
    size(w, h);
    life.update(s);
    // benches that are not needed are not there
    for (const x of meshes) {
      const n = /^(?:top|t)(\d)$/.exec(x.group)?.[1];
      if (n === undefined) continue;
      x.mesh.visible = s.tables.includes(+n);
      if (x.depth) x.depth.visible = x.mesh.visible;
    }
    TABLES.forEach((_, i) => { floor.shadeOn.value[i] = s.tables.includes(i) ? 1 : 0; });
    bench.trayCount.value = s.pools.length;
    s.pools.forEach((p, i) => bench.trays.value[i].set(p.x, p.z, p.r * (0.215 / 0.188), 0));
    bench.ballCount.value = Math.min(64, s.blobs.length);
    s.blobs.forEach((b, i) => { if (i < 64) bench.balls.value[i].set(b.x, b.y, b.z, b.r); });

    const key = seatsKey(s);
    if (key !== shown) {
      shown = key;
      renderer.setRenderTarget(shadow);
      renderer.setClearColor(0xffffff, 1);
      renderer.clear();
      renderer.render(shadowScene, sunCam);
    }

    camera.position.set(...cam.pos);
    camera.up.set(...cam.up);
    camera.lookAt(cam.pos[0] + cam.fwd[0], cam.pos[1] + cam.fwd[1], cam.pos[2] + cam.fwd[2]);
    // the window onto the room need not be centred: the stage may be a part of the canvas
    const near = 0.03, [left, right, top, bottom] = cam.frustum;
    camera.projectionMatrix.makePerspective(left * near, right * near, top * near, bottom * near, near, 60);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();

    // the floor's mirror: the same view, upside down through the ground
    mirrorCam.matrixWorld.makeScale(1, -1, 1).multiply(camera.matrixWorld);
    mirrorCam.matrixWorldInverse.copy(mirrorCam.matrixWorld).invert();
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    const floors = meshes.filter((x) => x.group === 'floor');
    for (const f of floors) f.mesh.visible = false;
    glass.visible = false;
    setMirrored(1);
    floor.mirrorMap.value = null;
    renderer.setRenderTarget(mirror);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, mirrorCam);
    setMirrored(0);
    for (const f of floors) f.mesh.visible = true;
    glass.visible = true;
    floor.mirrorMap.value = mirror.texture;

    renderer.setRenderTarget(main);
    renderer.setClearColor(sky, 1);
    renderer.clear();
    renderer.render(scene, camera);

    bright.uniforms.a.value = main.texture;
    bright.uniforms.d.value.set(2 / w, 2 / h);
    draw(bright, bloomA);
    for (const k of [1, 2.4]) {
      blur.uniforms.a.value = bloomA.texture; blur.uniforms.d.value.set((k * 8) / w, 0); draw(blur, bloomB);
      blur.uniforms.a.value = bloomB.texture; blur.uniforms.d.value.set(0, (k * 8) / h); draw(blur, bloomA);
    }
    develop.uniforms.t.value = s.time ? (frame++ % 61) * 7 : 0;
    develop.uniforms.asp.value = w / h;
    draw(develop, null);
  }

  const lost = new Promise((resolve) => canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); resolve({ message: 'GPU' }); }, { once: true }));
  return { render, errors, lost, info: () => renderer.info, light: (seat) => trayLight[seat], ENV_LODS };
}

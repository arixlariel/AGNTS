import * as THREE from 'three/webgpu';
import { FLOOR, SKY, SUN, COLORS } from '../../data/look.js';
import { arrange, collect } from './collect.js';
import { DENOISE, LIVELY, PRESENT, SHADOWS, TRACE, VEIL } from './shaders.js';

// the slice of tracing per frame stays above one screen refresh, or it shrinks to nothing waiting for it
const TEXTURE = 1024, ENOUGH = 420, BUDGET = 24;
const LENS = 0.0036;

export async function createPhoto(canvas, images) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter || adapter.limits.maxStorageBuffersPerShaderStage < 8) return null;
  const want = Math.min(10, adapter.limits.maxStorageBuffersPerShaderStage);
  const device = await adapter.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: want, maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize } });
  const context = canvas.getContext('webgpu');
  if (!context || want < 8) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });
  const B = GPUBufferUsage;

  const shader = async (code) => {
    const module = device.createShaderModule({ code });
    const bad = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (bad.length) throw new Error(bad.map((m) => `${m.lineNum}: ${m.message}`).join(' | '));
    return module;
  };
  const [traceM, denoiseM, presentM, livelyM, shadowM, veilM] = await Promise.all([TRACE, DENOISE, PRESENT, LIVELY, SHADOWS, VEIL].map(shader));
  const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
  const darken = { color: { srcFactor: 'dst', dstFactor: 'zero' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  const [tracer, filter, present, lively, shadow, veil] = await Promise.all([
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: traceM } }),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: denoiseM } }),
    device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: presentM }, fragment: { module: presentM, targets: [{ format }] } }),
    device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: livelyM, buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] }, fragment: { module: livelyM, targets: [{ format: 'rgba8unorm' }] }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } }),
    device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: shadowM }, fragment: { module: shadowM, targets: [{ format, blend: darken }] } }),
    device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: veilM }, fragment: { module: veilM, targets: [{ format, blend: over }] } }),
  ]);
  const CASTS = 320, casts = device.createBuffer({ size: CASTS * 32, usage: B.STORAGE | B.COPY_DST });

  const layers = (list, srgb) => {
    const texture = device.createTexture({ size: [TEXTURE, TEXTURE, list.length], format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    const sheet = new OffscreenCanvas(TEXTURE, TEXTURE), g = sheet.getContext('2d');
    list.forEach((image, z) => {
      g.fillStyle = srgb ? '#fff' : '#8080ff'; g.fillRect(0, 0, TEXTURE, TEXTURE);
      g.setTransform(1, 0, 0, -1, 0, TEXTURE);
      if (image) g.drawImage(image, 0, 0, TEXTURE, TEXTURE);
      g.setTransform(1, 0, 0, 1, 0, 0);
      device.queue.copyExternalImageToTexture({ source: sheet }, { texture, origin: [0, 0, z] }, [TEXTURE, TEXTURE]);
    });
    return texture.createView({ dimension: '2d-array' });
  };
  const colours = layers(images.colours, true), reliefs = layers(images.reliefs, false);
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });

  const uniform = () => device.createBuffer({ size: 160, usage: B.UNIFORM | B.COPY_DST });
  const frameU = uniform(), steps = [uniform(), uniform(), uniform()];
  const words = new ArrayBuffer(160), F = new Float32Array(words), N = new Uint32Array(words);
  const upload = (data) => { const buffer = device.createBuffer({ size: Math.max(48, Math.ceil(data.byteLength / 16) * 16), usage: B.STORAGE | B.COPY_DST }); device.queue.writeBuffer(buffer, 0, data); return buffer; };

  let world = null, worldBinds = null, screen = null, mark = null, wanted = 0, triangles = 0;
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), pending = new Map();
  worker.onmessage = ({ data }) => { pending.get(data.id)?.(data); pending.delete(data.id); };

  let row = 0, pass = 0, band = 64, inFlight = false, width = 0, height = 0, view = '', shown = false, lost = false;
  const restart = () => { row = 0; pass = 0; shown = false; };
  device.lost.then(() => { lost = true; canvas.style.opacity = 0; });
  const fail = (e) => { console.warn('No path-traced frame:', e.message || e.error?.message); lost = true; canvas.style.opacity = 0; };
  worker.onerror = fail; device.onuncapturederror = fail;

  let latest = null, building = false;
  async function setScene(scene) {
    const found = collect(scene);
    if (found.mark === mark) return;
    mark = found.mark;
    triangles = found.pos.length / 9;
    latest = found; world = null; restart();
    if (building) return;
    building = true;
    while (latest) {
      const next = latest;
      if (lost) break;
      latest = null;
      if (next.pos.length / 9 > 1_600_000) { canvas.style.opacity = 0; continue; }
      const id = ++wanted, pos = next.pos.slice(), built = await new Promise((done) => { pending.set(id, done); worker.postMessage({ id, pos }, [pos.buffer]); });
      if (!latest) take(next, built);
    }
    building = false;
  }
  function take(found, built) {
    const data = arrange(found, built.order);
    for (const old of worldBinds || []) old.destroy();
    worldBinds = [upload(built.nodes), upload(data.tri), upload(data.attr), upload(found.materials), upload(data.lights)];
    world = { lights: data.lightCount, power: data.power };
    if (screen) bind();
    restart();
  }

  function resize(w, h) {
    if (w === width && h === height) return;
    width = w; height = h; canvas.width = w; canvas.height = h;
    canvas.style.opacity = 0;
    for (const b of screen?.buffers || []) b.destroy();
    screen?.layer.destroy(); screen?.depth.destroy();
    const make = () => device.createBuffer({ size: w * h * 16, usage: B.STORAGE });
    const [sum, paint, facing, a, b] = [make(), make(), make(), make(), make()];
    const sheet = (format, usage) => device.createTexture({ size: [w, h], format, usage });
    const layer = sheet('rgba8unorm', GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING), depth = sheet('depth24plus', GPUTextureUsage.RENDER_ATTACHMENT);
    screen = { buffers: [sum, paint, facing, a, b], sum, paint, facing, a, b, layer, depth };
    if (worldBinds) bind();
    restart();
  }

  function bind() {
    const { sum, paint, facing, a, b } = screen;
    const group = (pipeline, list, index = 0) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(index), entries: list.map((r, binding) => ({ binding, resource: r instanceof GPUBuffer ? { buffer: r } : r })) });
    screen.trace = group(tracer, [frameU, ...worldBinds, colours, reliefs, sampler, sum, paint, facing]);
    screen.filter = [group(filter, [steps[0], sum, paint, facing, a]), group(filter, [steps[1], a, paint, facing, b]), group(filter, [steps[2], b, paint, facing, a])];
    screen.present = group(present, [frameU, sum, a]);
    screen.lively = group(lively, [frameU, paint]);
    screen.shadow = group(shadow, [frameU, paint, casts]);
    screen.veil = group(veil, [frameU, screen.layer.createView()]);
  }

  // what moves: its triangles kept on the card, one or many at a time, placed again for every frame
  const bodies = new Map();
  function body(mesh) {
    const many = mesh.isInstancedMesh, room = many ? mesh.instanceMatrix.count : 1;
    let kept = bodies.get(mesh);
    if (!kept) {
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry, p = new Float32Array(g.attributes.position.array);
      const vertices = device.createBuffer({ size: p.byteLength, usage: B.VERTEX | B.COPY_DST }), places = device.createBuffer({ size: room * 96, usage: B.STORAGE | B.COPY_DST });
      device.queue.writeBuffer(vertices, 0, p);
      kept = { vertices, places, data: new Float32Array(room * 24), count: p.length / 3, group: device.createBindGroup({ layout: lively.getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer: places } }] }) };
      bodies.set(mesh, kept);
    }
    const m = mesh.material, e = m.emissive || { r: 0, g: 0, b: 0 }, glows = m.isMeshBasicMaterial, n = many ? mesh.count : 1, tint = mesh.instanceColor?.array, data = kept.data;
    if (!many) mesh.updateMatrixWorld();
    for (let i = 0; i < n; i++) {
      const at = i * 24, r = tint ? tint[i * 3] : 1, g = tint ? tint[i * 3 + 1] : 1, b = tint ? tint[i * 3 + 2] : 1;
      data.set(many ? mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16) : mesh.matrixWorld.elements, at);
      data.set(glows ? [0, 0, 0, 1, m.color.r * r, m.color.g * g, m.color.b * b, 0] : [m.color.r * r, m.color.g * g, m.color.b * b, 1, e.r, e.g, e.b, 0], at + 16);
    }
    if (n) device.queue.writeBuffer(kept.places, 0, data, 0, n * 24);
    kept.n = n;
    return kept;
  }
  const forget = () => { for (const k of bodies.values()) { k.vertices.destroy(); k.places.destroy(); } bodies.clear(); };

  const right = new THREE.Vector3(), up = new THREE.Vector3(), ahead = new THREE.Vector3();
  function aim(camera, distance) {
    const e = camera.matrixWorld.elements, tan = Math.tan((camera.fov * Math.PI) / 360);
    right.set(e[0], e[1], e[2]).multiplyScalar(tan * camera.aspect); up.set(e[4], e[5], e[6]).multiplyScalar(tan); ahead.set(-e[8], -e[9], -e[10]);
    const sun = new THREE.Vector3(...SUN.from).normalize(), tint = new THREE.Color(SUN.color).multiplyScalar(SUN.strength), ground = new THREE.Color(COLORS.ground);
    F.set([e[12], e[13], e[14], distance * LENS, ahead.x, ahead.y, ahead.z, distance, right.x, right.y, right.z, 0, up.x, up.y, up.z, 0,
      sun.x, sun.y, sun.z, Math.cos(0.0175), tint.r, tint.g, tint.b, FLOOR, ...SKY, world.power || 1, ground.r, ground.g, ground.b, 0]);
  }

  function draw(encoder, moving, cast) {
    const layer = encoder.beginRenderPass({
      colorAttachments: [{ view: screen.layer.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: screen.depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 },
    });
    layer.setPipeline(lively); layer.setBindGroup(0, screen.lively);
    for (const mesh of moving) {
      const k = body(mesh);
      if (!k.n) continue;
      layer.setBindGroup(1, k.group); layer.setVertexBuffer(0, k.vertices); layer.draw(k.count, k.n);
    }
    layer.end();
    const out = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
    out.setPipeline(present); out.setBindGroup(0, screen.present); out.draw(3);
    const shaded = Math.min(CASTS, cast?.shaded || 0);
    if (shaded) {
      device.queue.writeBuffer(casts, 0, cast.shadows, 0, shaded * 8);
      out.setPipeline(shadow); out.setBindGroup(0, screen.shadow); out.draw(6, shaded);
    }
    out.setPipeline(veil); out.setBindGroup(0, screen.veil); out.draw(3);
    out.end();
  }

  return {
    setScene,
    resize,
    forget,
    get covering() { return shown && !lost; },
    get triangles() { return triangles; },
    get refining() { return !lost && Boolean(world) && pass < ENOUGH; },
    get samples() { return pass; },
    hide() { canvas.style.opacity = 0; restart(); view = ''; },
    frame(camera, distance, moving, cast) {
      if (lost) return;
      const now = camera.matrixWorld.elements.join() + camera.aspect;
      if (now !== view) { view = now; restart(); canvas.style.opacity = 0; }
      if (!world || !screen || inFlight) return;
      aim(camera, distance);
      N.set([width, height, pass, world.lights], 32);
      N.set([row, 1, pass + 1, 0], 36);
      device.queue.writeBuffer(frameU, 0, words);
      const encoder = device.createCommandEncoder(), tracing = pass < ENOUGH;
      let finished = false, rows = 0;
      if (tracing) {
        rows = Math.min(height - row, band);
        const c = encoder.beginComputePass();
        c.setPipeline(tracer); c.setBindGroup(0, screen.trace);
        c.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(rows / 8));
        c.end();
        row += rows;
        if (row >= height) { row = 0; pass++; finished = true; }
      }
      if (finished && pass >= 2 && (pass <= 16 || pass % 8 === 0) && pass < 320) {
        steps.forEach((buffer, i) => { N.set([0, 1 << i, pass, 0], 36); device.queue.writeBuffer(buffer, 0, words); });
        const c = encoder.beginComputePass();
        c.setPipeline(filter);
        for (const g of screen.filter) { c.setBindGroup(0, g); c.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8)); }
        c.end();
        shown = true;
      }
      if (shown) { draw(encoder, moving, cast); canvas.style.opacity = 1; }
      device.queue.submit([encoder.finish()]);
      if (!rows) return;
      inFlight = true;
      const started = performance.now();
      device.queue.onSubmittedWorkDone().then(() => {
        inFlight = false;
        const took = performance.now() - started;
        band = Math.max(48, Math.min(2048, Math.round((band * Math.min(1.4, Math.max(0.6, BUDGET / Math.max(1, took)))) / 8) * 8));
      }, () => { inFlight = false; });
    },
  };
}

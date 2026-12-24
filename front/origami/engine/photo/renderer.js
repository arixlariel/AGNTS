// The photograph: once the camera rests, the same scene is path traced over the drawn one and keeps getting cleaner.
// It needs WebGPU; without it, or while anything is being moved, the drawn picture is what there is.
import * as THREE from 'three/webgpu';
import { FLOOR, SKY, SUN, COLORS } from '../../data/look.js';
import { arrange, collect } from './collect.js';
import { DENOISE, LIVELY, PRESENT, TRACE } from './shaders.js';

const TEXTURE = 1024, ENOUGH = 420, BUDGET = 26;
/** The lens, as a part of the distance to what is looked at. */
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
  const [traceM, denoiseM, presentM, livelyM] = await Promise.all([TRACE, DENOISE, PRESENT, LIVELY].map(shader));
  const [tracer, filter, present, lively] = await Promise.all([
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: traceM } }),
    device.createComputePipelineAsync({ layout: 'auto', compute: { module: denoiseM } }),
    device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: presentM }, fragment: { module: presentM, targets: [{ format }] } }),
    device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: livelyM, buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] }, fragment: { module: livelyM, targets: [{ format }] }, primitive: { cullMode: 'none' } }),
  ]);

  const layers = (list, srgb) => {
    const texture = device.createTexture({ size: [TEXTURE, TEXTURE, list.length], format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    const sheet = new OffscreenCanvas(TEXTURE, TEXTURE), g = sheet.getContext('2d');
    list.forEach((image, z) => {
      g.fillStyle = srgb ? '#fff' : '#8080ff'; g.fillRect(0, 0, TEXTURE, TEXTURE);
      // bottom row first, as the drawn picture reads them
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
  // without the worker or with a card that complains there is no photograph, only the drawn picture
  const fail = (e) => { console.warn('Sin foto trazada:', e.message || e.error?.message); lost = true; canvas.style.opacity = 0; };
  worker.onerror = fail; device.onuncapturederror = fail;

  let latest = null, building = false;
  /** Takes the still part of the scene. Nothing is rebuilt when it shows the same as before. */
  async function setScene(scene) {
    const found = collect(scene);
    if (found.mark === mark) return;
    mark = found.mark;
    triangles = found.pos.length / 9;
    // until the new one is ready the last photograph stays up, unless the camera moves
    latest = found; world = null; restart();
    // while one hierarchy is being built only the newest world waits: the ones in between are never built
    if (building) return;
    building = true;
    while (latest) {
      const next = latest;
      if (lost) break;
      latest = null;
      // a world too big to trace stays drawn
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
    canvas.style.opacity = 0; // a canvas that changes size is blank until something is drawn on it
    for (const b of screen?.buffers || []) b.destroy();
    const make = () => device.createBuffer({ size: w * h * 16, usage: B.STORAGE });
    const [sum, paint, facing, a, b] = [make(), make(), make(), make(), make()];
    screen = { buffers: [sum, paint, facing, a, b], sum, paint, facing, a, b };
    if (worldBinds) bind();
    restart();
  }

  function bind() {
    const { sum, paint, facing, a, b } = screen;
    const group = (pipeline, list, index = 0) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(index), entries: list.map((r, binding) => ({ binding, resource: r instanceof GPUBuffer ? { buffer: r } : r })) });
    screen.trace = group(tracer, [frameU, ...worldBinds, colours, reliefs, sampler, sum, paint, facing]);
    // sum -> a -> b -> a: three passes, each reaching twice as far
    screen.filter = [group(filter, [steps[0], sum, paint, facing, a]), group(filter, [steps[1], a, paint, facing, b]), group(filter, [steps[2], b, paint, facing, a])];
    screen.present = group(present, [frameU, sum, a]);
    screen.lively = group(lively, [frameU, paint]);
  }

  const bodies = new Map();
  /** A moving piece: its shape, kept on the card, and where it is now. */
  function body(mesh) {
    let kept = bodies.get(mesh);
    if (!kept) {
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry, p = new Float32Array(g.attributes.position.array);
      const vertices = device.createBuffer({ size: p.byteLength, usage: B.VERTEX | B.COPY_DST }), u = device.createBuffer({ size: 96, usage: B.UNIFORM | B.COPY_DST });
      device.queue.writeBuffer(vertices, 0, p);
      kept = { vertices, u, count: p.length / 3, group: device.createBindGroup({ layout: lively.getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer: u } }] }) };
      bodies.set(mesh, kept);
    }
    const m = mesh.material, e = m.emissive || { r: 0, g: 0, b: 0 }, glows = m.isMeshBasicMaterial;
    mesh.updateMatrixWorld();
    device.queue.writeBuffer(kept.u, 0, new Float32Array([...mesh.matrixWorld.elements, ...(glows ? [0, 0, 0] : [m.color.r, m.color.g, m.color.b]), 1, ...(glows ? [m.color.r, m.color.g, m.color.b] : [e.r, e.g, e.b]), 0]));
    return kept;
  }
  const forget = () => { for (const k of bodies.values()) { k.vertices.destroy(); k.u.destroy(); } bodies.clear(); };

  const right = new THREE.Vector3(), up = new THREE.Vector3(), ahead = new THREE.Vector3();
  function aim(camera, distance) {
    const e = camera.matrixWorld.elements, tan = Math.tan((camera.fov * Math.PI) / 360);
    right.set(e[0], e[1], e[2]).multiplyScalar(tan * camera.aspect); up.set(e[4], e[5], e[6]).multiplyScalar(tan); ahead.set(-e[8], -e[9], -e[10]);
    const sun = new THREE.Vector3(...SUN.from).normalize(), tint = new THREE.Color(SUN.color).multiplyScalar(SUN.strength), ground = new THREE.Color(COLORS.ground);
    F.set([e[12], e[13], e[14], distance * LENS, ahead.x, ahead.y, ahead.z, distance, right.x, right.y, right.z, 0, up.x, up.y, up.z, 0,
      sun.x, sun.y, sun.z, Math.cos(0.0175), tint.r, tint.g, tint.b, FLOOR, ...SKY, world.power || 1, ground.r, ground.g, ground.b, 0]);
  }

  function draw(encoder, moving) {
    const target = context.getCurrentTexture().createView();
    const out = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }] });
    out.setPipeline(present); out.setBindGroup(0, screen.present); out.draw(3);
    if (moving.length) {
      out.setPipeline(lively); out.setBindGroup(0, screen.lively);
      for (const mesh of moving) { const k = body(mesh); out.setBindGroup(1, k.group); out.setVertexBuffer(0, k.vertices); out.draw(k.count); }
    }
    out.end();
  }

  return {
    setScene,
    resize,
    forget,
    /** True once the traced picture covers the drawn one. */
    get covering() { return shown && !lost; },
    get triangles() { return triangles; },
    get refining() { return !lost && Boolean(world) && pass < ENOUGH; },
    get samples() { return pass; },
    hide() { canvas.style.opacity = 0; restart(); view = ''; },
    /** One turn: some more rows of samples, and the picture so far with the moving pieces over it. */
    frame(camera, distance, moving) {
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
      // the filter is worth its cost while the picture is still noisy, and less often as it settles
      if (finished && pass >= 2 && (pass <= 16 || pass % 8 === 0) && pass < 320) {
        steps.forEach((buffer, i) => { N.set([0, 1 << i, pass, 0], 36); device.queue.writeBuffer(buffer, 0, words); });
        const c = encoder.beginComputePass();
        c.setPipeline(filter);
        for (const g of screen.filter) { c.setBindGroup(0, g); c.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8)); }
        c.end();
        shown = true;
      }
      if (shown) { draw(encoder, moving); canvas.style.opacity = 1; }
      device.queue.submit([encoder.finish()]);
      if (!rows) return;
      inFlight = true;
      const started = performance.now();
      device.queue.onSubmittedWorkDone().then(() => {
        inFlight = false;
        const took = performance.now() - started;
        // as many rows next time as fit in a turn, without swinging
        band = Math.max(8, Math.min(2048, Math.round((band * Math.min(1.4, Math.max(0.6, BUDGET / Math.max(1, took)))) / 8) * 8));
      }, () => { inFlight = false; });
    },
  };
}

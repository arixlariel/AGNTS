// The WebGPU side: takes the scene as plain numbers and draws it. Each frame bakes the height of the pools that
// moved, traces one path per pixel, adds it to what was already seen there, cleans the scattered light and develops.
import { SPLAT, COMBINE, TRACE, TEMPORAL, DENOISE, COMPOSE, BLUR, PRESENT, TILE } from './shaders.js';
import { PEAK_R, WAVE_N } from '../sim.js';
import { MAX_POOLS, SX, SZ, Z0, GRID } from './layout.js';

export const LIMITS = { blobs: 64, links: 48, drops: 96, lights: 16 };
const COLS = 6, ROWS = Math.ceil(MAX_POOLS / COLS);
// where each list starts in the scene buffer, in floats, matching the WGSL struct
const AT = { pools: 0 };
AT.blobs = AT.pools + MAX_POOLS * 16;
AT.links = AT.blobs + LIMITS.blobs * 12;
AT.clusters = AT.links + LIMITS.links * 4;
AT.drops = AT.clusters + MAX_POOLS * 8;
AT.lights = AT.drops + LIMITS.drops * 4;
AT.grid = AT.lights + LIMITS.lights * 16;
// the struct is rounded up to 16 bytes
const SCENE_FLOATS = AT.grid + Math.ceil((GRID.cols * GRID.rows) / 4) * 4;
const FRAME_FLOATS = 26 * 4;
const PEAKS_MAX = MAX_POOLS * 64;
// cones a little lower than the raster room's: traced, their real flanks and reflections show
const HEIGHT = 0.74;

/** Null where this browser cannot do it, so the page can fall back to the raster room. */
export async function createRenderer(canvas) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter || adapter.limits.maxStorageTexturesPerShaderStage < 5) return null;
  const device = await adapter.requestDevice({ requiredLimits: { maxStorageTexturesPerShaderStage: 5 } });
  const context = canvas.getContext('webgpu');
  if (!context) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });
  const errors = [];
  device.addEventListener('uncapturederror', (e) => { errors.push(e.error.message); console.error(e.error.message); });

  const U = GPUBufferUsage, T = GPUTextureUsage;
  const buffer = (size, usage) => device.createBuffer({ size, usage: usage | U.COPY_DST });
  const module = async (code, label) => {
    const m = device.createShaderModule({ code, label });
    const bad = (await m.getCompilationInfo()).messages.filter((x) => x.type === 'error');
    if (bad.length) throw new Error(`${label}: ${bad.map((x) => `${x.lineNum}:${x.linePos} ${x.message}`).join(' | ')}`);
    return m;
  };
  const compute = (m, entryPoint = 'main') => device.createComputePipelineAsync({ layout: 'auto', compute: { module: m, entryPoint } });
  const [splatM, combineM, traceM, temporalM, denoiseM, composeM, blurM, presentM] = await Promise.all(
    [[SPLAT, 'splat'], [COMBINE, 'combine'], [TRACE, 'trace'], [TEMPORAL, 'temporal'], [DENOISE, 'denoise'], [COMPOSE, 'compose'], [BLUR, 'blur'], [PRESENT, 'present']].map(([c, l]) => module(c, l)));

  const instanceLayout = [{ arrayStride: 32, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }];
  const splatBind = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: {} }] });
  const splatLayout = device.createPipelineLayout({ bindGroupLayouts: [splatBind] });
  const splatPipe = (vs, fs, blend) => device.createRenderPipeline({
    layout: splatLayout,
    vertex: { module: splatM, entryPoint: vs, buffers: instanceLayout },
    fragment: { module: splatM, entryPoint: fs, targets: [{ format: 'rgba16float', ...(blend && { blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } }) }] },
  });
  const clearPipe = splatPipe('vsClear', 'fsClear', false), addPipe = splatPipe('vs', 'fs', true);
  const [combinePipe, tracePipe, temporalPipe, denoisePipe, composePipe, brightPipe, reducePipe, presentPipe] = await Promise.all([
    compute(combineM), compute(traceM), compute(temporalM), compute(denoiseM), compute(composeM), compute(blurM, 'bright'), compute(blurM, 'reduce'),
    device.createRenderPipelineAsync({ layout: 'auto', vertex: { module: presentM, entryPoint: 'vs' }, fragment: { module: presentM, entryPoint: 'fs', targets: [{ format }] } }),
  ]);

  const linear = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const frameData = new Float32Array(FRAME_FLOATS), sceneData = new Float32Array(SCENE_FLOATS), sceneInts = new Uint32Array(sceneData.buffer);
  const frameBuf = buffer(FRAME_FLOATS * 4, U.UNIFORM), sceneBuf = buffer(SCENE_FLOATS * 4, U.STORAGE);
  const lookData = new Float32Array(8), lookBuf = buffer(32, U.UNIFORM);
  const bind = (pipeline, list) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: list.map((resource, binding) => (resource === null ? null : { binding, resource: resource instanceof GPUBuffer ? { buffer: resource } : resource })).filter(Boolean) });

  // ---- the pools' height fields ----
  const atlasSize = [COLS * TILE, ROWS * TILE];
  const splatTex = device.createTexture({ size: atlasSize, format: 'rgba16float', usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
  const heightTex = device.createTexture({ size: atlasSize, format: 'rgba16float', usage: T.STORAGE_BINDING | T.TEXTURE_BINDING });
  const splatView = splatTex.createView(), heightView = heightTex.createView();
  const atlasBuf = buffer(16, U.UNIFORM);
  device.queue.writeBuffer(atlasBuf, 0, new Float32Array([...atlasSize, 0, 0]));
  const splatGroup = device.createBindGroup({ layout: splatBind, entries: [{ binding: 0, resource: { buffer: atlasBuf } }] });
  const peakData = new Float32Array(PEAKS_MAX * 8), peakBuf = buffer(peakData.byteLength, U.VERTEX);
  const clearData = new Float32Array(MAX_POOLS * 8), clearBuf = buffer(clearData.byteLength, U.VERTEX);
  const waveBuf = buffer(MAX_POOLS * WAVE_N * WAVE_N * 4, U.STORAGE);
  const tileData = new ArrayBuffer(32), tileU = new Uint32Array(tileData), tileF = new Float32Array(tileData);
  const tiles = Array.from({ length: MAX_POOLS }, (_, n) => {
    const uni = buffer(32, U.UNIFORM);
    return { uni, group: bind(combinePipe, [splatView, waveBuf, heightView, uni]) };
  });
  const tileOrigin = (seat) => [(seat % COLS) * TILE, Math.floor(seat / COLS) * TILE];

  /** Bakes the pools in `dirty` (each { seat, sim }). */
  function bake(encoder, dirty) {
    if (!dirty.length) return;
    let peaks = 0;
    dirty.forEach(({ seat, sim }, i) => {
      const [ox, oy] = tileOrigin(seat);
      clearData.set([ox, oy, 0, 0, 0, 0, 0, 0], i * 8);
      // roundness runs from needle (-1) through the natural peak (0) to soft dome (1)
      const round = (sim.tension - 1) / 0.6, needle = Math.max(0, -round), soft = Math.max(0, round);
      const R = PEAK_R * (1 - 0.18 * needle + 0.22 * soft), tall = 1 + 0.45 * needle - 0.3 * soft;
      for (const p of sim.peaks) {
        if (p.a < 0.004 || peaks >= PEAKS_MAX) continue;
        // spikes follow the field lines, which fan out from the magnet under the middle
        const lean = 1 + 0.16 * p.a * Math.max(0, 1 - (p.x * p.x + p.z * p.z) * 0.6);
        peakData.set([ox, oy, p.x * lean, p.z * lean, p.a * tall * HEIGHT, R, needle, soft], peaks++ * 8);
      }
      device.queue.writeBuffer(waveBuf, seat * WAVE_N * WAVE_N * 4, sim.u);
      tileU.set([ox, oy, seat, 0]);
      tileF.set([sim.p.field, sim.p.rings, sim.time, 0], 4);
      device.queue.writeBuffer(tiles[seat].uni, 0, tileData);
    });
    device.queue.writeBuffer(clearBuf, 0, clearData, 0, dirty.length * 8);
    if (peaks) device.queue.writeBuffer(peakBuf, 0, peakData, 0, peaks * 8);
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: splatView, loadOp: 'load', storeOp: 'store' }] });
    pass.setBindGroup(0, splatGroup);
    pass.setPipeline(clearPipe); pass.setVertexBuffer(0, clearBuf); pass.draw(6, dirty.length);
    if (peaks) { pass.setPipeline(addPipe); pass.setVertexBuffer(0, peakBuf); pass.draw(6, peaks); }
    pass.end();
    const c = encoder.beginComputePass();
    c.setPipeline(combinePipe);
    for (const { seat } of dirty) { c.setBindGroup(0, tiles[seat].group); c.dispatchWorkgroups(TILE / 8, TILE / 8); }
    c.end();
  }

  // ---- screen-sized targets ----
  // Two resolutions take turns: a light one while the camera moves and a fine one once it rests. A change of size
  // hands the history over, so the picture sharpens instead of starting again.
  let set = null, retired = null, flip = 0, fresh = true;
  const stepBufs = [1, 3].map(() => buffer(16, U.UNIFORM));
  function makeSet(w, h) {
    const all = [];
    const tex = (fmt, tw = w, th = h, extra = 0) => { const t = device.createTexture({ size: [tw, th], format: fmt, usage: T.STORAGE_BINDING | T.TEXTURE_BINDING | extra }); all.push(t); return t; };
    const view = (...a) => tex(...a).createView();
    const pair = (fmt) => [view(fmt), view(fmt)];
    const spec = view('rgba16float'), diff = view('rgba16float'), alb = view('rgba16float'), nor = view('rgba16float');
    const pos = tex('rgba32float', w, h, T.COPY_SRC), posOld = tex('rgba32float', w, h, T.COPY_DST);
    const histSpec = pair('rgba16float'), histDiff = pair('rgba16float'), histAlb = pair('rgba16float'), clean = pair('rgba16float'), hdr = view('rgba16float');
    const bloom = [1, 2, 3, 4].map((i) => view('rgba16float', Math.max(1, w >> i), Math.max(1, h >> i)));
    return { w, h, all, spec, diff, alb, nor, pos, posOld, posView: pos.createView(), oldView: posOld.createView(), histSpec, histDiff, histAlb, clean, hdr, bloom };
  }
  function groupsFor(t, from, f) {
    return {
      trace: bind(tracePipe, [frameBuf, sceneBuf, heightView, linear, t.spec, t.diff, t.alb, t.posView, t.nor, t.oldView, t.histSpec[1 - f]]),
      temporal: bind(temporalPipe, [frameBuf, t.spec, t.diff, t.posView, t.alb, from.histSpec[1 - f], from.histDiff[1 - f], from.oldView, t.histSpec[f], t.histDiff[f], from.histAlb[1 - f], t.histAlb[f]]),
      denoise: [[t.histDiff[f], t.clean[0]], [t.clean[0], t.clean[1]]].map(([src, to], i) => bind(denoisePipe, [src, t.posView, t.nor, to, stepBufs[i]])),
      compose: bind(composePipe, [t.histSpec[f], t.clean[1], t.histAlb[f], t.hdr]),
    };
  }
  function allocate(w, h) {
    if (set?.w === w && set.h === h) return;
    retired?.all.forEach((t) => t.destroy());
    retired = set;
    set = makeSet(w, h);
    fresh = !retired;
    [1, 3].forEach((s, i) => device.queue.writeBuffer(stepBufs[i], 0, new Int32Array([w, h, s, 0])));
    set.groups = [0, 1].map((f) => groupsFor(set, set, f));
    set.bloomGroups = [bind(brightPipe, [set.hdr, linear, set.bloom[0]]), ...[1, 2, 3].map((i) => bind(reducePipe, [set.bloom[i - 1], linear, set.bloom[i]]))];
    set.present = bind(presentPipe, [set.hdr, ...set.bloom, linear, lookBuf]);
    set.sizes = set.bloom.map((_, i) => [Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))]);
  }

  function writeScene(s) {
    sceneData.fill(0);
    s.pools.forEach((p, i) => {
      const [u, v] = tileOrigin(p.seat);
      sceneData.set([p.x, p.z, p.r, p.hmax, ...p.liquid, p.metal, ...p.glow, u, v, p.rough, 0], AT.pools + i * 16);
    });
    s.blobs.forEach((b, i) => sceneData.set([b.x, b.y, b.z, b.r, ...b.tint, b.film, b.spike, 0, 0, 0], AT.blobs + i * 12));
    s.links.forEach(([a, b], i) => sceneInts.set([a, b, 0, 0], AT.links + i * 4));
    s.clusters.forEach((c, i) => {
      sceneData.set(c.sphere, AT.clusters + i * 8);
      sceneInts.set([c.first, c.count, c.link, c.links], AT.clusters + i * 8 + 4);
    });
    s.drops.forEach((d, i) => sceneData.set(d, AT.drops + i * 4));
    s.lights.forEach((l, i) => sceneData.set([...l.c, 0, ...l.e1, 0, ...l.e2, 0, ...l.r, 0], AT.lights + i * 16));
    // which pool is in each cell of the lattice, so a ray only asks the ones it passes over
    sceneInts.fill(0xffffffff, AT.grid, AT.grid + GRID.cols * GRID.rows);
    s.pools.forEach((p, i) => {
      const col = Math.round(p.x / SX) + (GRID.cols >> 1), row = Math.round((p.z - Z0) / SZ) + (GRID.rows >> 1);
      sceneInts[AT.grid + row * GRID.cols + col] = i;
    });
    device.queue.writeBuffer(sceneBuf, 0, sceneData);
  }

  let frame = 0, prev = null;
  /**
   * s: { pools, blobs, links, clusters, drops, lights, table, room, dirty, time, dispersion, exposure }
   * cam: { pos, fwd, right, up, map, aperture, focus, still }
   */
  function render(s, cam, width, height) {
    allocate(width, height);
    const handOver = retired && !fresh;
    frame = (frame + 1) % 1e6;
    flip = 1 - flip;
    writeScene(s);
    const walls = s.room.walls.flatMap((w) => [w.nx, w.nz, w.ax, w.az]);
    const still = cam.still && !fresh && !handOver;
    const view = (c) => [...c.pos, 0, ...c.fwd, 0, ...c.right, 0, ...c.up, 0, ...c.map];
    const last = fresh || !prev ? cam : prev;
    frameData.set([
      ...cam.pos, cam.aperture, ...cam.fwd, cam.focus, ...cam.right, 0, ...cam.up, 0, ...cam.map,
      ...view(last),
      set.w, set.h, frame, s.time,
      s.pools.length, s.clusters.length, s.lights.length, s.drops.length,
      still ? 1 : 0, s.dispersion, s.room.ceiling, s.room.floor,
      s.table.minX, s.table.maxX, s.table.minZ, s.table.maxZ,
      ...atlasSize, ...(handOver ? [retired.w, retired.h] : [set.w, set.h]),
      ...walls,
      ...s.tones.flatMap((t) => [...t, 0]),
      // how high anything of any pool reaches
      Math.max(0.05, ...s.pools.map((p) => -0.06 + p.hmax * p.r * 0.985)), 0, 0, 0,
    ]);
    device.queue.writeBuffer(frameBuf, 0, frameData);
    lookData.set([context.canvas.width, context.canvas.height, s.time, s.exposure, Math.max(0, s.dispersion - 1) * 0.008, 0, 0, 0]);
    device.queue.writeBuffer(lookBuf, 0, lookData);
    prev = cam;

    const encoder = device.createCommandEncoder();
    bake(encoder, s.dirty);
    const g = handOver ? groupsFor(set, retired, flip) : set.groups[flip];
    const pass = encoder.beginComputePass();
    const run = (pipeline, group, w = set.w, h = set.h) => { pass.setPipeline(pipeline); pass.setBindGroup(0, group); pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8)); };
    run(tracePipe, g.trace);
    run(temporalPipe, g.temporal);
    g.denoise.forEach((group) => run(denoisePipe, group));
    run(composePipe, g.compose);
    set.bloomGroups.forEach((group, i) => run(i ? reducePipe : brightPipe, group, ...set.sizes[i]));
    pass.end();
    encoder.copyTextureToTexture({ texture: set.pos }, { texture: set.posOld }, [set.w, set.h]);
    const out = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    out.setPipeline(presentPipe);
    out.setBindGroup(0, set.present);
    out.draw(3);
    out.end();
    device.queue.submit([encoder.finish()]);
    fresh = false;
    if (retired) { retired.all.forEach((t) => t.destroy()); retired = null; }
  }

  return {
    render,
    errors,
    lost: device.lost,
    /** Resolves when the GPU has finished what was sent: how long a frame really takes. */
    done: () => device.queue.onSubmittedWorkDone(),
  };
}

// Paints a scene with WebGL2: water, currents, modelled reefs, glass and life inside it, sparks and glow.
import { tileOffset } from '../data/world.js';
import { rand } from '../model/sdf.js';
import { H, W } from '../scene/concept.js';
import { bobCapsule, bobIsland, cubic, tethersOf } from '../scene/scene.js';
import { FLOWS, ribbon, TUFTS, webOf } from './fibers.js';
import { mesh, program, target } from './gl.js';
import { BLUR, BRIGHT, CAPSULE, COMPOSE, LAYER, MODEL, MOTE, STRAND, WATER } from './shaders.js';

const EYE = 2600;
/** Where each island's plateau sits on the concept, how it is tipped towards the eye and how far into the haze. */
export const PLACE = [
  { at: [384, 492], size: 1, yaw: 0.06, tilt: 0.5, haze: 0 }, { at: [508, 289], size: 1, yaw: -0.5, tilt: 0.42, haze: 0.12 },
  { at: [848, 260], size: 1, yaw: 0.16, tilt: 0.42, haze: 0.12 }, { at: [975, 484], size: 1, yaw: -0.08, tilt: 0.48, haze: 0 },
];
const rotX = (a) => [1, 0, 0, 0, Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a)];
const rotY = (a) => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];
const rotZ = (a) => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];
/** Column-major a·b. */
const mul = (a, b) => [0, 1, 2].flatMap((c) => [0, 1, 2].map((r) => a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2]));

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('webgl2');
  const P = Object.fromEntries(Object.entries({ water: WATER, model: MODEL, capsule: CAPSULE, strand: STRAND, mote: MOTE, bright: BRIGHT, blur: BLUR, layer: LAYER, compose: COMPOSE }).map(([k, v]) => [k, program(gl, v)]));
  const models = [[], [], [], [], []];
  const webMesh = mesh(gl, [3, 4, 2], webOf());
  const tetherData = new Float32Array(120 * 28 * 54), tetherMesh = mesh(gl, [3, 4, 2], null);
  const moteData = new Float32Array(3000 * 7), moteMesh = mesh(gl, [2, 4, 1], null);
  const empty = gl.createVertexArray(), maxSamples = gl.getParameter(gl.MAX_SAMPLES);
  let targets = null, cam = [W / 2, H / 2, 1, EYE], motesAt = 0, drawn = 0, painted = '', paintedScene = null, meshes = 0;

  const use = (p) => { gl.useProgram(p.p); if (p.u.uCam) gl.uniform4fv(p.u.uCam, cam); if (p.u.uRes) gl.uniform2f(p.u.uRes, canvas.width, canvas.height); };
  const full = () => { gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const light = (x, y, color, alpha, size) => { if (motesAt + 7 <= moteData.length) { moteData.set([x, y, color[0], color[1], color[2], alpha, size], motesAt); motesAt += 7; } };

  function drawModel(m, origin, rot, { scale = 1, haze = 0, metal = 0, glow = 0, detail = 1.3, lamps = [] } = {}) {
    const u = P.model.u;
    gl.uniform3fv(u.uOrigin, origin); gl.uniformMatrix3fv(u.uRot, false, rot); gl.uniform1f(u.uScale, scale);
    gl.uniform1f(u.uHaze, haze); gl.uniform1f(u.uMetal, metal); gl.uniform1f(u.uGlow, glow); gl.uniform1f(u.uDetail, detail);
    const pos = new Float32Array(16), col = new Float32Array(12);
    lamps.slice(0, 4).forEach((l, i) => { pos.set(l.pos, i * 4); col.set(l.color, i * 3); });
    gl.uniform4fv(u.uLampPos, pos); gl.uniform3fv(u.uLampColor, col);
    m.draw(); drawn++;
  }

  function resize(width, height, dpr) {
    canvas.width = Math.max(1, Math.round(width * dpr)); canvas.height = Math.max(1, Math.round(height * dpr));
    if (targets) Object.values(targets).flat().forEach((t) => t.free());
    const w = canvas.width, h = canvas.height, pair = (d) => [0, 1].map(() => target(gl, Math.max(1, w >> d), Math.max(1, h >> d)));
    const samples = Math.min(dpr > 1.2 ? 2 : 4, maxSamples);
    targets = { land: target(gl, w, h, samples), scene: target(gl, w, h, 2), behind: target(gl, w, h, 2), small: pair(2), wide: pair(3) };
    painted = '';
  }

  /** The reefs, into their own layer: the costly part, redone only when something about it changes. */
  function paintLand(reefs, level, hover) {
    targets.land.bind();
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    use(P.model);
    let lastTile = null;
    for (const reef of reefs) {
      const place = PLACE[reef.island], m = models[reef.island][level] || models[reef.island][1 - level];
      if (!m) continue;
      // each tile is painted over the one before, so their depths never mix
      if (reef.tile !== lastTile) { gl.clear(gl.DEPTH_BUFFER_BIT); lastTile = reef.tile; }
      const lamps = reef.capsules.map((c) => ({ pos: [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, 95, c.alert ? 1.7 : 0.22], color: c.color }));
      drawModel(m, [place.at[0] + reef.shift[0], place.at[1] + reef.shift[1], 0], mul(rotX(place.tilt), rotY(place.yaw)),
        { scale: place.size, haze: place.haze, lamps, glow: hover?.reef === reef && !hover.capsule ? 0.18 : 0, detail: [0.6, 0.8, 1.4, 1.5][reef.island] * (level ? 1 : 0.4) });
    }
    targets.land.resolve();
  }

  function bloom(source) {
    gl.disable(gl.BLEND);
    for (const [from, [a, b]] of [[source, targets.small], [targets.small[0], targets.wide]]) {
      a.bind(); use(P.bright); gl.bindTexture(gl.TEXTURE_2D, from.tex); gl.uniform2f(P.bright.u.uStep, 2 / from.w, 2 / from.h); full();
      use(P.blur);
      b.bind(); gl.bindTexture(gl.TEXTURE_2D, a.tex); gl.uniform2f(P.blur.u.uStep, 1 / a.w, 0); full();
      a.bind(); gl.bindTexture(gl.TEXTURE_2D, b.tex); gl.uniform2f(P.blur.u.uStep, 0, 1 / a.h); full();
    }
  }

  return {
    gl,
    resize,
    /** A mesh built by a worker; level 0 is coarse, 1 fine. */
    setModel(id, level, { data, indices }) { models[id][level] = mesh(gl, [3, 3, 3, 2], data, indices); meshes++; },
    get ready() { return models.every((m) => m[0] || m[1]); },
    /** camera: {x, y, s} with s in device pixels per scene unit. anim is 0 to hold everything still. */
    draw(scene, camera, t, anim, hover) {
      cam = [camera.x, camera.y, camera.s, EYE]; motesAt = 0; drawn = 0;
      const time = t * anim;
      const span = [canvas.width / camera.s, canvas.height / camera.s];
      const near = (x, y, margin) => Math.abs(x - camera.x) < span[0] / 2 + margin && Math.abs(y - camera.y) < span[1] / 2 + margin;
      const reefs = scene.reefs.filter((r) => near(PLACE[r.island].at[0] + r.shift[0], PLACE[r.island].at[1] + r.shift[1], 320));
      // back islands first, so the near ones overlap the far ones as in the concept
      reefs.sort((a, b) => a.tile - b.tile || [2, 0, 1, 3][a.island] - [2, 0, 1, 3][b.island]);
      const perTile = new Map();
      for (const r of scene.reefs) perTile.set(r.tile, (perTile.get(r.tile) || 0) + 1);
      const webbed = scene.tall ? [] : [...perTile].filter(([, n]) => n > 1).map(([tile]) => tileOffset(tile)).filter(([x, y]) => near(x + W / 2, y + H / 2, 700));
      // far away, the coarse mesh looks the same and costs a tenth
      const level = camera.s < 0.55 || reefs.length > 12 ? 0 : 1;

      const key = `${camera.x.toFixed(2)} ${camera.y.toFixed(2)} ${camera.s.toFixed(4)} ${level} ${meshes} ${hover?.capsule ? '' : hover?.reef?.at}`;
      if (key !== painted || scene !== paintedScene) { painted = key; paintedScene = scene; paintLand(reefs, level, hover); }

      targets.behind.bind();
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      use(P.water); gl.uniform1f(P.water.u.uTime, time); full();
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      use(P.strand); gl.uniform1f(P.strand.u.uTime, time);
      for (const [ox, oy] of webbed) { gl.uniform3f(P.strand.u.uShift, ox, oy, 0); webMesh.draw(); }

      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      use(P.layer); gl.bindTexture(gl.TEXTURE_2D, targets.land.tex); gl.uniform2f(P.layer.u.uStep, 0, bobIsland(null, time) * camera.s / canvas.height); full();
      targets.behind.resolve();

      // the glass refracts what is behind it: copy that, then draw the capsules over it
      targets.scene.bind();
      gl.disable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
      use(P.blur); gl.bindTexture(gl.TEXTURE_2D, targets.behind.tex); gl.uniform2f(P.blur.u.uStep, 0, 0); full();
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      let at = 0;
      for (const reef of reefs) for (const { curve } of tethersOf(reef, time)) {
        if (at + 3 * 28 * 54 > tetherData.length) break;
        at = ribbon(tetherData, at, curve, { width: 0.75, color: [0.66, 0.86, 0.9], alpha: 0.55, z: 70, sway: 0.8 * anim });
        at = ribbon(tetherData, at, curve.map(([x, y], i) => [x + (i % 3 ? 7 : 0), y + (i % 3 ? 5 : 2)]), { width: 0.45, color: [0.6, 0.8, 0.86], alpha: 0.34, z: 70, sway: 1.6 * anim, phase: 2 });
        at = ribbon(tetherData, at, curve.map(([x, y], i) => [x - (i % 3 ? 6 : 0), y + (i % 3 ? -3 : -1)]), { width: 0.3, color: [0.85, 0.82, 0.66], alpha: 0.24, z: 70, sway: 2.4 * anim, phase: 4 });
        const u = (t * 0.16 + rand(at)) % 1, [px, py] = cubic(curve, u);
        light(px, py, [0.75, 0.95, 1], anim * Math.sin(u * Math.PI) * 0.8, 5);
      }
      if (at) { use(P.strand); gl.uniform3f(P.strand.u.uShift, 0, 0, 0); gl.uniform1f(P.strand.u.uTime, time); tetherMesh.fill(tetherData, at); tetherMesh.draw(); }

      const capsules = reefs.flatMap((r) => r.capsules);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      use(P.capsule); gl.bindTexture(gl.TEXTURE_2D, targets.behind.tex);
      const u = P.capsule.u;
      for (const c of capsules) {
        const [dx, dy] = bobCapsule(c, time), x = (c.a[0] + c.b[0]) / 2 + dx, y = (c.a[1] + c.b[1]) / 2 + dy;
        const ax = c.b[0] - c.a[0], ay = c.b[1] - c.a[1], len = Math.hypot(ax, ay) || 1;
        const kind = c.art === 'brass' ? 2 : c.art === 'volt' ? 1 : 0;
        gl.uniform3f(u.uCenter, x, y, 0); gl.uniform4f(u.uAxis, ax / len, ay / len, len / 2 * (kind === 2 ? 1.12 : 1), c.r * (kind === 2 ? 0.86 : 1));
        gl.uniform3fv(u.uColor, c.color); gl.uniform1f(u.uTime, time); gl.uniform1f(u.uPhase, c.phase); gl.uniform1i(u.uKind, kind);
        // the bell heads the way the concept has it: left on the low glass, right on the far right ones
        gl.uniform1f(u.uFlip, ['amber1', 'teal2b', 'teal2', 'amber2', 'teal4', 'teal1'].includes(c.home) ? -1 : 1);
        const beat = c.alert ? (0.5 + 0.5 * Math.sin(t * 3.2 + c.phase)) * 0.22 * anim + 0.12 : 0;
        gl.uniform1f(u.uGlow, beat + (hover?.capsule === c ? 0.3 : 0));
        gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); drawn++;
        if (c.agent.state === 'working') for (let i = 0; i < 5; i++) {
          const k = (t * 0.2 + rand(c.phase + i)) % 1;
          light(x + Math.sin(k * 9 + i) * c.r * 0.8, y - c.r * 0.7 - k * 52, c.color, anim * (1 - k) * 0.6, 3.2);
        }
      }

      const lantern = models[4][1] || models[4][0];
      if (lantern) {
        gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
        use(P.model);
        for (const c of capsules) if (c.art === 'brass') {
          const [dx, dy] = bobCapsule(c, time), angle = Math.atan2(c.b[1] - c.a[1], c.b[0] - c.a[0]);
          const centre = [(c.a[0] + c.b[0]) / 2 + dx, (c.a[1] + c.b[1]) / 2 + dy, 0];
          // nearly side on, so the eye sees along the bars and into the furnace
          drawModel(lantern, centre, mul(rotZ(-angle), rotY(Math.sin(c.phase) * 0.22 + 0.18)),
            { scale: c.r / 37, metal: 1, detail: 0.25, lamps: [{ pos: [centre[0], centre[1], 0, 3], color: c.color }] });
        }
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
      }

      gl.blendFunc(gl.ONE, gl.ONE);
      // marine snow, wrapped around the view so it is everywhere at any zoom
      const wrap = (v, size, mid) => mid - size / 2 + ((((v - mid + size / 2) % size) + size) % size);
      for (let i = 0; i < 260; i++) light(wrap(rand(i) * 2600 + Math.sin(t * 0.2 + i) * 14 * anim, span[0] + 80, camera.x), wrap(rand(i + 0.5) * 1600 - time * (3 + rand(i + 0.7) * 7), span[1] + 80, camera.y), [0.5, 0.75, 0.82], 0.08 + rand(i + 0.2) * 0.3 * (0.6 + 0.4 * Math.sin(time + i)), 1.4 + rand(i + 0.9) ** 3 * 4);
      for (const [ox, oy] of webbed) {
        for (let i = 0; i < 150; i++) {
          const k = (rand(i + 3.1) + time * (0.018 + rand(i) * 0.04)) % 1, [x, y] = cubic(FLOWS[i % FLOWS.length], k);
          light(x + ox + (rand(i + 9) - 0.5) * 36, y + oy + (rand(i + 11) - 0.5) * 36, i % 3 ? [0.5, 0.95, 0.92] : [1, 0.84, 0.48], Math.sin(k * Math.PI) * (i % 5 ? 0.75 : 1), i % 5 ? 3.5 + rand(i + 2) * 3.5 : 10);
        }
        TUFTS.forEach(([x, y], n) => {
          for (let i = 0; i < 26; i++) {
            const k = n * 40 + i;
            light(x + ox + (rand(k) - 0.5) * 50, y + oy + rand(k + 1) ** 2 * 46 - 6, n % 3 === 2 ? [0.55, 0.9, 0.95] : [1, 0.8, 0.45], (0.2 + 0.5 * rand(k + 2)) * (0.7 + 0.3 * Math.sin(time * 2 + k)), 1.4 + rand(k + 3) * 2.6);
          }
        });
      }
      use(P.mote); moteMesh.fill(moteData, motesAt); moteMesh.draw(gl.POINTS);
      targets.scene.resolve();

      bloom(targets.scene);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      use(P.compose);
      for (const [unit, name, tex] of [[1, 'uSmall', targets.small[0].tex], [2, 'uWide', targets.wide[0].tex], [0, 'uTex', targets.scene.tex]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(P.compose.u[name], unit); }
      gl.uniform1f(P.compose.u.uTime, time); full();
      return drawn;
    },
  };
}

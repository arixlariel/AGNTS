// Paints a scene with WebGL2: water, snow, the web between islands, islands, tethers, capsules and lights.
import { H, W, CAPSULES, ISLANDS, STRAYS } from './concept.js';
import { mesh, program, texture } from './gl.js';
import { bobCapsule, bobIsland, cubic, tethersOf } from './scene.js';
import { MOTE, SPRITE, WATER } from './shaders.js';
import { tileOffset } from '../data/world.js';

// the currents the lights travel along, traced over the web between the islands
const FLOWS = [
  [[520, 320], [640, 420], [690, 250], [790, 262]], [[500, 335], [590, 300], [700, 420], [800, 300]],
  [[470, 560], [600, 560], [640, 420], [780, 420]], [[465, 575], [590, 660], [690, 520], [790, 470]],
  [[540, 310], [640, 330], [700, 500], [770, 515]], [[455, 470], [560, 420], [640, 500], [760, 440]],
  [[500, 300], [560, 440], [640, 380], [740, 520]], [[440, 520], [580, 500], [650, 560], [790, 500]],
];
const rand = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

export function createRenderer(canvas, atlas, image) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false });
  if (!gl) throw new Error('webgl2');
  const water = program(gl, WATER), sprite = program(gl, SPRITE), mote = program(gl, MOTE);
  const quadData = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const waterQuad = mesh(gl, water, [['aPos', 2]], gl.STATIC_DRAW), spriteQuad = mesh(gl, sprite, [['aPos', 2]], gl.STATIC_DRAW);
  waterQuad.fill(quadData); spriteQuad.fill(quadData);
  const motes = mesh(gl, mote, [['aPos', 2], ['aColor', 4], ['aSize', 1]]);
  const moteData = new Float32Array(2400 * 7);
  const tex = texture(gl, image), [aw, ah] = atlas.size;
  let view = [W / 2, H / 2, 2 / W, -2 / H], scale = 1, drawn = 0;

  const rectOf = (name) => { const [x, y, w, h] = atlas.rects[name]; return [x / aw, y / ah, w / aw, h / ah]; };

  function drawSprite(name, corners, { mode = 0, tint = null, glow = 0, alpha = 1, phase = 0, axis = [0, 0, 1, 0] } = {}) {
    const [, , w, h] = atlas.rects[name];
    gl.uniform2fv(sprite.u.uCorner, corners);
    gl.uniform4fv(sprite.u.uRect, rectOf(name));
    gl.uniform2f(sprite.u.uBox, w, h);
    gl.uniform4f(sprite.u.uTint, ...(tint ? [...tint, 1] : [0, 0, 0, 0]));
    gl.uniform4fv(sprite.u.uAxis, axis);
    gl.uniform1i(sprite.u.uMode, mode);
    gl.uniform1f(sprite.u.uGlow, glow); gl.uniform1f(sprite.u.uAlpha, alpha); gl.uniform1f(sprite.u.uPhase, phase);
    spriteQuad.draw(gl.TRIANGLE_STRIP, 4);
    drawn++;
  }
  /** The sprite where the concept has it, moved by (dx, dy). */
  const placed = (name, dx, dy, opts) => {
    const [, , , , x, y, w, h] = atlas.rects[name];
    drawSprite(name, [x + dx, y + dy, x + w + dx, y + dy, x + dx, y + h + dy, x + w + dx, y + h + dy], opts);
  };
  /** A capsule sprite mapped so that its own axis lands on the slot's. */
  function drawCapsule(c, [dx, dy], opts) {
    const [, , , , x, y, w, h] = atlas.rects[c.sprite], src = CAPSULES[c.sprite];
    const sm = [(src.a[0] + src.b[0]) / 2, (src.a[1] + src.b[1]) / 2], dm = [(c.a[0] + c.b[0]) / 2 + dx, (c.a[1] + c.b[1]) / 2 + dy];
    let turn = Math.atan2(c.b[1] - c.a[1], c.b[0] - c.a[0]) - Math.atan2(src.b[1] - src.a[1], src.b[0] - src.a[0]);
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(turn) > Math.PI / 2) turn -= Math.sign(turn) * Math.PI; // glass is symmetric: never hang it upside down
    const k = c.native ? 1 : (c.r / src.r), cos = Math.cos(turn) * k, sin = Math.sin(turn) * k;
    const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].flatMap(([px, py]) => [dm[0] + (px - sm[0]) * cos - (py - sm[1]) * sin, dm[1] + (px - sm[0]) * sin + (py - sm[1]) * cos]);
    drawSprite(c.sprite, corners, { ...opts, axis: [sm[0] - x, sm[1] - y, src.b[0] - src.a[0] + (src.b[0] - src.a[0]) * 0.35, src.b[1] - src.a[1] + (src.b[1] - src.a[1]) * 0.35] });
  }

  let motesAt = 0;
  const light = (x, y, color, alpha, size) => { if (motesAt + 7 <= moteData.length) { moteData.set([x, y, color[0], color[1], color[2], alpha, size], motesAt); motesAt += 7; } };
  function flushMotes() {
    if (!motesAt) return;
    gl.useProgram(mote.p); gl.uniform4fv(mote.u.uView, view); gl.uniform1f(mote.u.uScale, scale);
    motes.fill(moteData, motesAt); motes.draw(gl.POINTS, motesAt / 7);
    motesAt = 0;
  }

  return {
    gl,
    resize(width, height, dpr) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); gl.viewport(0, 0, canvas.width, canvas.height); },
    /** camera: {x, y, s} with s in device pixels per world unit. anim is 0 to reproduce the still concept. */
    draw(scene, camera, t, anim, hover) {
      scale = camera.s; drawn = 0;
      view = [camera.x, camera.y, (2 * camera.s) / canvas.width, (-2 * camera.s) / canvas.height];
      const seen = (ox, oy) => Math.abs(ox + W / 2 - camera.x) * camera.s < (W * camera.s + canvas.width) / 2 + 200 && Math.abs(oy + H / 2 - camera.y) * camera.s < (H * camera.s + canvas.height) / 2 + 200;
      const reefs = scene.reefs.filter((r) => scene.tall || seen(...tileOffset(r.tile)));
      gl.disable(gl.BLEND); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.useProgram(water.p);
      gl.uniform4fv(water.u.uView, view); gl.uniform4fv(water.u.uRect, rectOf('water')); gl.uniform2f(water.u.uSize, W, H); gl.uniform1f(water.u.uTime, t);
      waterQuad.draw(gl.TRIANGLE_STRIP, 4);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      // marine snow, wrapped around the view so it is everywhere at any zoom
      const span = [canvas.width / camera.s + 80, canvas.height / camera.s + 80], wrap = (v, size, mid) => mid - size / 2 + ((((v - mid + size / 2) % size) + size) % size);
      for (let i = 0; i < 150; i++) light(wrap(rand(i) * 2600 + Math.sin(t * 0.2 + i) * 14, span[0], camera.x), wrap(rand(i + 0.5) * 1600 - t * (3 + rand(i + 0.7) * 7), span[1], camera.y), [0.45, 0.7, 0.78], 0.1 + rand(i + 0.2) * 0.22 * (0.6 + 0.4 * Math.sin(t + i)), 1.6 + rand(i + 0.9) * 3);
      flushMotes();

      gl.useProgram(sprite.p);
      gl.uniform4fv(sprite.u.uView, view); gl.uniform1f(sprite.u.uTime, t); gl.uniform1f(sprite.u.uAnim, anim);
      gl.uniform1f(sprite.u.uSharp, camera.s > 1.15 ? Math.min(0.55, (camera.s - 1.15) * 0.45) : 0);
      for (const [i, [x, y, w, h]] of STRAYS.entries()) {
        const drift = anim * t, dx = Math.sin(drift * 0.11 + i * 2) * 22 - Math.sin(i * 2) * 22, dy = Math.sin(drift * 0.17 + i) * 14 - Math.sin(i) * 14;
        gl.blendFunc(gl.ONE, gl.ONE);
        drawSprite(`stray${i}`, [x + dx, y + dy, x + w + dx, y + dy, x + dx, y + h + dy, x + w + dx, y + h + dy], {});
      }
      // the web needs two reefs of a tile to join
      const perTile = new Map();
      for (const r of reefs) perTile.set(r.tile, (perTile.get(r.tile) || 0) + 1);
      const webbed = scene.tall ? [] : [...perTile].filter(([, n]) => n > 1).map(([tile]) => tileOffset(tile));
      for (const [ox, oy] of webbed) placed('web', ox, oy, { mode: 3 });
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      // back islands first, then their capsules, so the near ones overlap the far ones as in the concept
      const order = [...reefs].sort((a, b) => a.tile - b.tile || [2, 0, 1, 3][a.island] - [2, 0, 1, 3][b.island]);
      const tethers = order.map((r) => tethersOf(r, t * anim));
      for (const reef of order) placed(`island${reef.island}`, reef.shift[0], reef.shift[1] + bobIsland(reef, t * anim), { glow: hover?.reef === reef && !hover.capsule ? 0.12 : 0 });
      gl.blendFunc(gl.ONE, gl.ONE);
      tethers.forEach((list, n) => list.forEach(({ index, move }) => {
        const [, , , , x, y, w, h] = atlas.rects[`tether${index}`], [sx, sy] = order[n].shift;
        drawSprite(`tether${index}`, [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].flatMap(([px, py]) => { const [dx, dy] = move(px, py); return [px + sx + dx, py + sy + dy]; }), {});
      }));
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const reef of order) for (const c of reef.capsules) {
        const jelly = c.art === 'teal' || c.art === 'amber';
        // tint only what differs from the colour the glass was painted with
        const painted = c.art === 'brass' ? '#ff4236' : c.art === 'volt' ? null : c.art === 'amber' ? '#ffd43b' : c.sprite.startsWith('amber') ? '#ffd43b' : '#38ccff';
        const hex = `#${c.color.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
        const tint = c.art === 'volt' || hex === painted ? null : c.color;
        const beat = c.alert ? (0.5 + 0.5 * Math.sin(t * 3.2 + c.phase)) * 0.2 * anim : 0;
        drawCapsule(c, bobCapsule(c, t * anim), { mode: jelly ? 1 : c.art === 'volt' ? 2 : 0, tint, phase: c.phase, glow: beat + (hover?.capsule === c ? 0.22 : 0) });
      }

      // lights: currents between islands, sparks along tethers and the breath of each capsule
      gl.blendFunc(gl.ONE, gl.ONE);
      for (const [ox, oy] of webbed) for (let i = 0; i < 72; i++) {
        const u = (rand(i + 3.1) + t * (0.025 + rand(i) * 0.05)) % 1, [x, y] = cubic(FLOWS[i % FLOWS.length], u);
        light(x + ox + (rand(i + 9) - 0.5) * 22, y + oy + (rand(i + 11) - 0.5) * 22, i % 3 ? [0.45, 0.95, 0.9] : [1, 0.82, 0.45], anim * Math.sin(u * Math.PI) * 0.75, 4 + rand(i + 2) * 5);
      }
      tethers.forEach((list, n) => list.forEach(({ curve, color }, i) => {
        const u = (t * 0.16 + rand(n * 31 + i)) % 1;
        light(...cubic(curve, u), color, anim * Math.sin(u * Math.PI) * 0.8, 6);
      }));
      for (const reef of order) for (const c of reef.capsules) {
        const [dx, dy] = bobCapsule(c, t * anim), x = (c.a[0] + c.b[0]) / 2 + dx, y = (c.a[1] + c.b[1]) / 2 + dy;
        const breath = anim * (c.alert ? 0.12 + 0.1 * Math.sin(t * 3.2 + c.phase) : 0.045 + 0.03 * Math.sin(t * 1.9 + c.phase));
        light(x, y, c.color, Math.max(0, breath + (hover?.capsule === c ? 0.14 : 0)), c.r * 4.6);
        if (c.agent.state === 'working') for (let i = 0; i < 4; i++) {
          const u = (t * 0.22 + rand(c.phase + i)) % 1;
          light(x + Math.sin(u * 9 + i) * c.r * 0.7, y - c.r * 0.6 - u * 46, c.color, anim * (1 - u) * 0.55, 3.5);
        }
      }
      flushMotes();
      return drawn;
    },
  };
}

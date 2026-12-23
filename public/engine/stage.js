// The 3D observatory: layout, camera, reactions to store events, particles, post-processing.
import { t as tr } from '../core/i18n.js';
import * as THREE from 'three/webgpu';
import {
  float, mx_noise_float, pass, renderOutput, screenCoordinate, screenUV, smoothstep, time, uniform, uv, vec2, vec3, vec4,
  interleavedGradientNoise, convertToTexture,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { buildEnvironment, buildStage } from './studio.js';
import { Vessel } from './vessel.js';
import { createCluster, MAX_BLOBS } from './mercury.js';
import { createParticles } from './particles.js';
import { createArcs, createConduits, createFieldStreams, createGimbals, createWand } from './effects.js';
import * as store from '../core/store.js';
import { contextFill } from '../core/status.js';

const SLOTS = [{ x: 0, z: 0.15, r: 1.18 }];
for (const [deg, d] of [[62, 2.95], [-62, 2.95], [112, 3.05], [-112, 3.05], [0, 2.95], [180, 2.75]]) {
  const a = (deg * Math.PI) / 180;
  SLOTS.push({ x: Math.sin(a) * d * 1.05, z: Math.cos(a) * d * 0.92, r: 0.8 });
}
const HOME = { az: 0, el: 0.6, dist: 12.2, target: new THREE.Vector3(0, 0.25, 0.55) };
const DAY = 86_400_000;
// A droplet is someone in the room: busy, waiting on you, broken, or seen in the last day. The rest are in the lists.
const inRoom = (s) => ['waiting', 'fault'].includes(store.sessionKind(s)) || s.state === 'working' || Date.now() - (s.lastActive || 0) < DAY;
const URGENCY = { waiting: 5, fault: 4, working: 3, context: 2, idle: 1 };

export async function createStage(canvas) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', forceWebGL: new URLSearchParams(location.search).has('gl') });
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  
  const scene = new THREE.Scene();
  const envTex = buildEnvironment(renderer);
  scene.environment = envTex;
  buildStage(scene);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

  // ---- vessels, clusters, particles -------------------------------------------------------------
  const uPrism = uniform(1);
  const slots = SLOTS.map((s, i) => {
    const vessel = new Vessel({ radius: s.r });
    vessel.group.position.set(s.x, 0, s.z);
    scene.add(vessel.group);
    const cluster = createCluster(envTex, new THREE.Vector3(s.r * 1.15, 0.85, s.r * 1.15), uPrism);
    cluster.center.value.set(s.x, 1.25, s.z);
    cluster.mesh.position.copy(cluster.center.value);
    scene.add(cluster.mesh);
    const slot = { i, ...s, vessel, cluster, project: null, agents: new Map() };
    vessel.hit.userData.slot = slot;
    vessel.setKind('idle');
    return slot;
  });
  const fx = createParticles(scene, envTex);
  const conduits = createConduits(scene, slots);
  const streams = createFieldStreams(scene, slots);
  const arcs = createArcs(scene, slots);
  const gimbals = createGimbals(scene);
  const wand = createWand(scene);
  const fire = (slot) => { if (slot.i === 0) conduits.forEach((c) => c.fire()); else conduits[slot.i - 1].fire(); };

  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 3.2, 96, 1, true), new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  const beamColor = uniform(new THREE.Color('#58e1ff'));
  const beamPower = uniform(0);
  const streak = mx_noise_float(vec3(uv().x.mul(60), uv().y.mul(2).sub(time.mul(0.5)), 0)).mul(0.5).add(0.75);
  beam.material.colorNode = beamColor.mul(beamPower).mul(float(1).sub(uv().y).pow(3)).mul(streak).mul(0.11);
  scene.add(beam);

  // Seven chambers, any number of projects: the most urgent and most recent get one, and so does whatever is selected.
  // what is happening today comes before an alert nobody has touched in days
  const today = (p) => Date.now() - p.lastActive < DAY;
  const rank = (a, b) => (today(b) - today(a)) || (URGENCY[b.kind] - URGENCY[a.kind]) || (b.lastActive - a.lastActive);
  function assign() {
    const present = new Map(store.state.projects.map((p) => [p.name, p]));
    const sel = store.state.selection;
    const wanted = sel?.type === 'project' ? sel.id : sel ? store.findSession(sel.id)?.project : null;
    const top = [...present.values()].sort((a, b) => (b.name === wanted) - (a.name === wanted) || rank(a, b)).slice(0, slots.length);
    const keep = new Set(top.map((p) => p.name));
    for (const s of slots) {
      if (!s.project) continue;
      if (keep.has(s.project.name)) s.project = present.get(s.project.name);
      else { s.project = null; s.agents.clear(); }
    }
    const shown = new Set(slots.map((s) => s.project?.name));
    for (const p of top) {
      if (shown.has(p.name)) continue;
      const slot = slots.find((s) => !s.project);
      slot.project = p;
      slot.agents.clear();
    }
    for (const s of slots) {
      const p = s.project;
      s.vessel.setKind(p ? p.kind : 'idle');
      s.vessel.plate(p ? p.name : tr('standby', 'libre'), p ? `${p.sessions.length} ${p.sessions.length === 1 ? tr('agent', 'agente') : tr('agents', 'agentes')} · ${p.working} ${tr('active', p.working === 1 ? 'activo' : 'activos')}` : `${tr('basin', 'hueco')} ${s.i + 1}`);
      const list = p ? p.sessions.filter((x) => inRoom(x) || x.id === store.state.selection?.id).sort((a, b) => (b.id === store.state.selection?.id) - (a.id === store.state.selection?.id) || store.bySalience(a, b)).slice(0, MAX_BLOBS - 1) : [];
      const ids = new Set(list.map((x) => x.id));
      for (const [id, a] of s.agents) if (!ids.has(id)) a.leaving = true;
      for (const session of list) {
        let a = s.agents.get(session.id);
        if (!a) {
          const used = new Set([...s.agents.values()].map((v) => v.seat));
          let seat = 0; while (used.has(seat)) seat++;
          a = { seat, grow: 0, radius: 0, pos: new THREE.Vector3(s.x, 0.25, s.z), vel: new THREE.Vector3(), seed: seat * 2.399 + s.i, drip: Math.random() * 2 };
          s.agents.set(session.id, a);
        }
        a.leaving = false;
        a.session = session;
        a.kind = store.sessionKind(session);
      }
    }
  }
  store.on('change', assign);
  store.on('mode', () => { slots.forEach((s) => { s.project = null; s.agents.clear(); }); });
  if (store.state.snapshot) assign();

  function locate(sessionId) {
    for (const s of slots) if (s.agents.has(sessionId)) return { slot: s, agent: s.agents.get(sessionId) };
    return null;
  }
  function dripFrom(slot, agent, count = 1) {
    for (let i = 0; i < count; i++) fx.drop(agent.pos, slot, i * 0.07);
  }
  store.on('event', (ev) => {
    const found = ev.session && locate(ev.session.id);
    if (!found) return;
    const { slot, agent } = found;
    fire(slot);
    if (ev.type === 'activity') dripFrom(slot, agent, 2);
    if (ev.type === 'spawn') { dripFrom(slot, agent, 5); slot.vessel.ferro.kick(0.9); }
    if (ev.type === 'compact') { // the droplet collapses into its pool and reforms smaller
      dripFrom(slot, agent, 14);
      agent.grow = 0.25;
      slot.vessel.ferro.splash(0, 0, 3);
      shock(slot, store.KIND_COLOR.context);
    }
    if (ev.type === 'status') {
      dripFrom(slot, agent, 8);
      slot.vessel.ferro.kick(1.2);
      shock(slot, store.KIND_COLOR[ev.kind]);
    }
  });
  store.on('pulse', ({ project }) => {
    for (const s of slots) if (!project || s.project?.name === project) { s.vessel.ferro.kick(1.2); s.vessel.ferro.splash(0, 0, 3); shock(s, `#${s.vessel.target.getHexString()}`); }
  });

  // expanding floor shockwaves
  const waves = Array.from({ length: 10 }, () => {
    const u = { color: uniform(new THREE.Color()), power: uniform(0) };
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    m.colorNode = u.color.mul(u.power);
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 160), m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, u, age: 9, r: 1 };
  });
  let waveHead = 0;
  function shock(slot, hex) {
    const w = waves[waveHead++ % waves.length];
    w.age = 0; w.r = slot.r;
    w.u.color.value.set(hex);
    w.mesh.position.set(slot.x, 0.012 + (waveHead % 10) * 0.0004, slot.z);
    w.mesh.visible = true;
  }

  // ---- camera -----------------------------------------------------------------------------------
  const cam = { az: HOME.az - 0.5, el: 1.0, dist: 17, target: HOME.target.clone() };
  const goal = { az: HOME.az, el: HOME.el, dist: HOME.dist, target: HOME.target.clone() };
  let idleFor = 0;
  function focus(slot) {
    if (!slot) { goal.target.copy(HOME.target); goal.dist = HOME.dist; goal.el = HOME.el; goal.az = HOME.az; return; }
    goal.target.set(slot.x, 0.7, slot.z);
    goal.dist = 4.4 + slot.r * 1.6;
    goal.el = 0.46;
    goal.az = THREE.MathUtils.clamp(Math.atan2(slot.x, slot.z + 5) * 0.7, -0.7, 0.7);
  }
  const selectedSlot = () => {
    const sel = store.state.selection;
    if (!sel) return null;
    return sel.type === 'project' ? slots.find((s) => s.project?.name === sel.id) || null : locate(sel.id)?.slot || null;
  };
  store.on('select', () => { assign(); focus(selectedSlot()); });
  const resetCamera = () => { store.select(null); focus(null); };

  // ---- pointer: orbit, magnet wand, picking -----------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2(9, 9);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.34);
  const onPlane = new THREE.Vector3();
  let drag = null, hover = null;
  const setNdc = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  function pick() {
    ray.setFromCamera(ndc, camera);
    let best = null, bestD = Infinity;
    for (const slot of slots) {
      for (const [id, a] of slot.agents) {
        const d = ray.ray.distanceToPoint(a.pos);
        const depth = a.pos.distanceTo(ray.ray.origin);
        if (d < a.radius * 1.35 && depth < bestD) { bestD = depth; best = { type: 'session', id }; }
      }
    }
    if (best) return best;
    const hit = ray.intersectObjects(slots.map((s) => s.vessel.hit), false)[0];
    const p = hit?.object.userData.slot.project;
    return p ? { type: 'project', id: p.name } : null;
  }
  function fluidAt() {
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(plane, onPlane)) return null;
    for (const s of slots) {
      const x = (onPlane.x - s.x) / s.r, z = (onPlane.z - s.z) / s.r;
      if (x * x + z * z < 0.98) return { slot: s, x, z };
    }
    return null;
  }
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    setNdc(e);
    idleFor = 0;
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.moved || Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        drag.x = e.clientX; drag.y = e.clientY;
        goal.az = THREE.MathUtils.clamp(goal.az - dx * 0.005, -1.3, 1.3);
        goal.el = THREE.MathUtils.clamp(goal.el + dy * 0.004, 0.16, 1.35);
      }
    }
    const f = fluidAt();
    if (hover && hover !== f?.slot) hover.vessel.ferro.magnet.target = 0;
    hover = f?.slot || null;
    if (f) wand.show(onPlane.x, onPlane.z, 0.72); else wand.hide();
    if (f) {
      const m = f.slot.vessel.ferro.magnet;
      m.x = f.x; m.z = f.z; m.target = 1;
    }
    canvas.style.cursor = drag?.moved ? 'grabbing' : pick() ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', () => { wand.hide(); if (hover) hover.vessel.ferro.magnet.target = 0; hover = null; });
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) {
      setNdc(e);
      const f = fluidAt();
      if (f) { f.slot.vessel.ferro.splash(f.x, f.z, 2.6); fx.burst(onPlane, 26, `#${f.slot.vessel.target.getHexString()}`); }
      store.select(pick());
    }
    drag = null;
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); idleFor = 0; goal.dist = THREE.MathUtils.clamp(goal.dist * Math.exp(e.deltaY * 0.001), 3.6, 19); }, { passive: false });
  canvas.addEventListener('dblclick', resetCamera);

  // ---- post -------------------------------------------------------------------------------------
  const post = new THREE.RenderPipeline(renderer);
  post.outputColorTransform = false;
  const scenePass = pass(scene, camera);
  const uFocus = uniform(HOME.dist);
  const uBokeh = uniform(0.6);
  const soft = dof(scenePass.getTextureNode(), scenePass.getViewZNode(), uFocus, float(4.2), uBokeh);
  const lit = soft.add(bloom(soft, 0.17, 0.4, 1.5));
  const graded = convertToTexture(smaa(renderOutput(lit)));
  const fromCentre = screenUV.sub(0.5);
  const spread = fromCentre.mul(fromCentre.dot(fromCentre)).mul(uPrism.mul(0.0055));
  const rgb = vec3(graded.sample(screenUV.sub(spread)).r, graded.sample(screenUV).g, graded.sample(screenUV.add(spread)).b);
  const vignette = smoothstep(1.05, 0.3, fromCentre.mul(vec2(1.0, 1.1)).length()).mul(0.45).add(0.55);
  const grain = interleavedGradientNoise(screenCoordinate.add(time.fract().mul(1000))).sub(0.5).mul(0.028);
  post.outputNode = vec4(rgb.mul(vignette).add(grain), 1);

  // ---- resize + loop ----------------------------------------------------------------------------
  let w = 1, h = 1, shift = 0;
  function resize() {
    const r = canvas.parentElement.getBoundingClientRect();
    w = Math.max(1, Math.floor(r.width)); h = Math.max(1, Math.floor(r.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep the whole ring in frame on narrow screens
    camera.fov = THREE.MathUtils.clamp(2 * Math.atan(Math.tan((30 * Math.PI) / 360) * Math.max(1, 1.3 / camera.aspect)) * (180 / Math.PI), 30, 70);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);
  resize();

  const frameFns = new Set();
  let last = performance.now(), t = 0, frames = 0, acc = 0;
  const api = {
    fps: 60,
    resetCamera,
    onFrame: (fn) => { frameFns.add(fn); return () => frameFns.delete(fn); },
    anchors() {
      const v = new THREE.Vector3();
      return slots.filter((s) => s.project).map((s) => {
        // the front chamber keeps its label low, otherwise it floats over the central one
        v.set(s.x, s.i === 0 ? 1.75 : s.z > 2 ? 0.45 : 2.2, s.z).project(camera);
        return { name: s.project.name, kind: s.project.kind, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 };
      });
    },
  };

  const tmp = new THREE.Vector3();
  function updateCluster(slot, dt) {
    const { cluster } = slot;
    const sel = store.state.selection;
    const n = slot.agents.size;
    let i = 1;
    const coreY = 1.22 + Math.sin(t * 0.8 + slot.i) * 0.04;
    cluster.blobs[0].set(slot.x, coreY, slot.z, n ? 0.12 + Math.min(n, 8) * 0.012 : 0);
    cluster.tints[0].copy(slot.vessel.color).multiplyScalar(0.5);
    for (const [id, a] of slot.agents) {
      // the shader has a fixed number of droplets: one still merging back gives up its place to a newcomer
      if (i >= MAX_BLOBS) { if (a.leaving) slot.agents.delete(id); continue; }
      const total = Math.max(3, n);
      const spin = a.kind === 'waiting' ? 0 : a.kind === 'working' ? 0.22 : 0.05;
      a.orbit = (a.orbit ?? (a.seat / total) * Math.PI * 2 + slot.i) + spin * dt;
      const reach = slot.r * (0.58 + (a.seat % 3) * 0.12);
      tmp.set(
        slot.x + Math.cos(a.orbit) * reach,
        1.2 + Math.sin(a.seat * 2.1 + slot.i) * 0.28 + Math.sin(t * 1.3 + a.seed) * 0.05 + (a.kind === 'waiting' ? 0.3 : a.kind === 'idle' ? -0.3 : 0),
        slot.z + Math.sin(a.orbit) * reach,
      );
      if (a.kind === 'fault') { tmp.x += Math.sin(t * 17 + a.seed) * 0.035; tmp.y += Math.cos(t * 21 + a.seed) * 0.035; }
      if (a.leaving) tmp.set(slot.x, 0.15, slot.z);
      // damped spring so droplets wobble into place
      a.vel.addScaledVector(tmp.sub(a.pos), 9 * dt).multiplyScalar(Math.exp(-3.4 * dt));
      a.pos.addScaledVector(a.vel, dt);
      a.grow += ((a.leaving ? 0 : 1) - a.grow) * (1 - Math.exp(-2.5 * dt));
      if (a.leaving && a.grow < 0.04) { slot.agents.delete(id); slot.vessel.ferro.splash(0, 0, 2); continue; }
      const used = contextFill(a.session)?.ratio ?? 0.15;
      const picked = sel?.type === 'session' && sel.id === id;
      // finished more than an hour ago: smaller, so the ones at work stand out
      const resting = a.session.state !== 'working' && a.kind !== 'waiting' && Date.now() - (a.session.lastActive || 0) > DAY / 24;
      a.radius = (0.095 + used * 0.075) * (resting ? 0.7 : 1) * a.grow * (picked ? 1.35 + Math.sin(t * 5) * 0.04 : 1) * Math.min(1, slot.r + 0.1);
      cluster.blobs[i].set(a.pos.x, a.pos.y, a.pos.z, a.radius);
      const bristle = a.kind === 'fault' ? 0.55 : a.kind === 'working' ? 0.03 + 0.5 * Math.max(0, 1 - (Date.now() - (a.session.lastActive || 0)) / 2500) : a.kind === 'context' ? 0.16 : 0;
      a.bristle = (a.bristle || 0) + (bristle - (a.bristle || 0)) * (1 - Math.exp(-4 * dt));
      cluster.spikes[i] = a.bristle * a.radius;
      cluster.tints[i].set(store.KIND_COLOR[a.kind]).multiplyScalar(a.kind === 'idle' ? 0.12 : a.kind === 'working' ? 0.55 : resting ? 0.4 : 1);
      if (picked) cluster.tints[i].multiplyScalar(2);
      // working agents bleed into their vessel
      a.drip -= dt;
      if (a.kind === 'working' && a.drip <= 0) { a.drip = 0.9 + Math.random() * 2.2; dripFrom(slot, a); }
      if (a.kind === 'fault' && Math.random() < dt * 5) fx.burst(a.pos, 3, store.KIND_COLOR.fault);
      i++;
    }
    cluster.count.value = i;
    cluster.mesh.visible = n > 0;
  }

  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now; t += dt; acc += dt; frames++; idleFor += dt;
    if (acc > 0.5) { api.fps = Math.round(frames / acc); acc = 0; frames = 0; }

    const sel = selectedSlot();
    uPrism.value = store.state.knobs.dispersion;
    const k = 1 - Math.exp(-3.2 * dt);
    cam.az += (goal.az - cam.az) * k;
    cam.el += (goal.el - cam.el) * k;
    cam.dist += (goal.dist - cam.dist) * k;
    cam.target.lerp(goal.target, k);
    const drift = Math.min(1, Math.max(0, idleFor - 3) / 4);
    const az = cam.az + Math.sin(t * 0.09) * 0.14 * drift;
    const el = Math.min(1.35, cam.el + Math.sin(t * 0.063) * 0.03 * drift + Math.max(0, 1 - camera.aspect) * 0.9);
    camera.position.set(
      cam.target.x + Math.sin(az) * Math.cos(el) * cam.dist,
      cam.target.y + Math.sin(el) * cam.dist,
      cam.target.z + Math.cos(az) * Math.cos(el) * cam.dist,
    );
    camera.lookAt(cam.target);
    // the inspector sheet covers the right side of the stage: slide the framing so the subject stays clear of it
    shift += ((sel && w > 820 ? 180 : 0) - shift) * k;
    if (shift > 0.5) camera.setViewOffset(w, h, shift, 0, w, h); else camera.clearViewOffset();
    camera.updateMatrixWorld();
    uFocus.value = camera.position.distanceTo(cam.target);
    uBokeh.value += ((sel ? 1.7 : 0.55) - uBokeh.value) * k; // shallow depth of field only in close-ups

    for (const s of slots) {
      const f = s.vessel.ferro;
      f.gain = store.state.knobs.flux;
      f.tension = store.state.knobs.tension;
      s.vessel.update(dt, t, s === sel);
      updateCluster(s, dt);
      if (Math.random() < dt * 0.35) f.splash(Math.random() * 1.2 - 0.6, Math.random() * 1.2 - 0.6, 0.5);
    }

    beamPower.value += ((sel ? 1 : 0) - beamPower.value) * k;
    if (sel) { beam.position.set(sel.x, 1.85, sel.z); beam.scale.set(sel.r * 1.22, 1, sel.r * 1.22); beamColor.value.copy(sel.vessel.color); }
    beam.visible = beamPower.value > 0.02;

    for (const wave of waves) {
      if (!wave.mesh.visible) continue;
      wave.age += dt;
      wave.mesh.scale.setScalar(wave.r * (1.25 + wave.age * 1.7));
      wave.u.power.value = Math.max(0, 1 - wave.age / 1.6) ** 2 * 1.4;
      if (wave.age > 1.6) wave.mesh.visible = false;
    }
    fx.update(dt, t);
    for (const c of conduits) c.update(dt);
    streams.update(dt, t);
    arcs.update(dt);
    gimbals.update(dt, t, slots);
    wand.update(t);
    for (const fn of frameFns) fn(dt, t);
    window.__stats = { fps: api.fps, webgpu: !!renderer.backend.isWebGPUBackend };
    post.render();
  });

  return api;
}

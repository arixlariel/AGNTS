// The sheet everything floats over: light, shadows, contact shading, the threads between clusters and the render loop.
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, vec4, vec3, mix, float } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { cellOf, SPACING } from '../data/world.js';
import { buildCluster, HALF } from './cluster.js';
import { AZIMUTH, createCamera } from './camera.js';
import { Bag, fence, plane, seal, thread } from './kit.js';
import { createMaterials } from './materials.js';

const LIFT = 0.7; // how far the slabs float over the sheet
const PAPER = '#efece6';

export async function createStage(canvas, { still = false, forceWebGL = false } = {}) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', forceWebGL });
  await renderer.init();
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), cam = createCamera(), m = createMaterials();
  scene.background = new THREE.Color(PAPER);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.34;
  scene.add(new THREE.HemisphereLight('#ffffff', '#cfc8bb', 1.5));
  const sun = new THREE.DirectionalLight('#fff1dc', 1.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.radius = 9; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.12; sun.shadow.intensity = 0.62;
  scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: '#f8f6f1', emissive: '#3b3934' }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.35 - LIFT; floor.receiveShadow = true;
  scene.add(floor);

  const world = new THREE.Group(), links = new THREE.Group();
  scene.add(world, links);
  let clusters = [], lively = [], picks = [], bridges = [], outline = [[0, 0, 0]];

  const post = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, cam.camera);
  scenePass.setMRT(mrt({ output, normal: normalView }));
  const colour = scenePass.getTextureNode('output'), shade = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), cam.camera);
  shade.resolutionScale = 1;
  shade.radius.value = 0.9; shade.thickness.value = 0.6; shade.distanceExponent.value = 1.6; shade.scale.value = 1.15; shade.samples.value = 16;
  // the shading is warm, as paper shades: never a grey film
  const lit = vec4(colour.rgb.mul(mix(vec3(0.62, 0.55, 0.45), vec3(float(1)), shade.getTextureNode().r)), 1);
  post.outputColorTransform = false;
  post.outputNode = smaa(lit.renderOutput());

  const drop = (group) => { group.traverse((o) => o.geometry?.dispose()); group.clear(); };
  /** `list` holds one entry per project: { project, place, seats, resting }. */
  function setWorld(list) {
    drop(world); drop(links);
    lively = []; picks = []; bridges = [];
    clusters = list.map((entry) => {
      const [cx, cz] = cellOf(entry.place.slot), origin = [cx * SPACING, 0, cz * SPACING];
      const built = buildCluster(m, entry.seats, { variant: entry.place.variant, resting: entry.resting, working: entry.project.working, agents: entry.project.agents.length });
      built.group.position.set(...origin);
      world.add(built.group);
      for (const box of built.picks) box.userData.key = entry.project.key;
      picks.push(...built.picks);
      for (const item of built.lively) lively.push({ ...item, origin });
      const spot = (name) => { const p = built.spots.get(name); return p && [p[0] + origin[0], p[1], p[2] + origin[2]]; };
      return { ...entry, cell: [cx, cz], origin, half: built.half, alerts: built.alerts || [], spot };
    });
    connectClusters();
    outline = clusters.flatMap(({ origin: [x, , z], half }) => [[x - half, 4, z - half], [x + half, -2, z + half], [x - half, -1, z + half], [x + half, 1, z - half]]);
    if (!outline.length) outline = [[-HALF, 0, -HALF], [HALF, 0, HALF]];
    lightUp();
  }

  /** Red threads run between neighbours; the one that waits for you unfolds a paper bridge with its wax seal. */
  function connectClusters() {
    const bag = new Bag(), at = new Map(clusters.map((c) => [c.cell.join(), c])), used = new Set();
    for (const c of clusters) {
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const next = at.get(`${c.cell[0] + dx},${c.cell[1] + dz}`);
        if (!next || c.resting || next.resting) continue;
        // from edge to edge, along the side of the diamond
        const edge = (from, sign, side) => [from.origin[0] + (dx ? sign * (from.half - 0.3) : side), 0, from.origin[2] + (dz ? sign * (from.half - 0.3) : side)];
        const waiting = [c, next].find((n) => !used.has(n) && n.alerts.some((s) => s.status === 'waiting'));
        for (const side of waiting ? [3.6] : [-2.4, 2.4]) {
          const a = edge(c, 1, side), b = edge(next, -1, side);
          fence(bag, m, [a]); fence(bag, m, [b]);
          thread(bag, m, [a[0], 0.85, a[2]], [b[0], 0.85, b[2]], 0.7, 0.035);
        }
        if (waiting) { used.add(waiting); bridge(bag, edge(c, 1, -4.1), edge(next, -1, -4.1), waiting); }
        else if (c.project.working || next.project.working) {
          const mesh = new THREE.Mesh(plane(), m.paperShade);
          mesh.castShadow = true; mesh.scale.setScalar(1.7); links.add(mesh);
          lively.push({ kind: 'courier', mesh, from: edge(c, 1, dx ? -0.4 : 0.4), to: edge(next, -1, dx ? -0.4 : 0.4), phase: (c.cell[0] * 3 + c.cell[1] * 5 + dz) * 1.3 });
        }
      }
    }
    // a waiting project with no neighbour still shows its seal, over its own slab
    for (const c of clusters) if (!used.has(c) && c.alerts.some((s) => s.status === 'waiting')) sealAt([c.origin[0] - 2, 4.6, c.origin[2] + 1], c, true);
    links.add(bag.build());
  }
  function bridge(bag, a, b, owner) {
    const n = 9, side = new THREE.Vector3(b[2] - a[2], 0, a[0] - b[0]).normalize().multiplyScalar(1.35);
    const at = (i, s) => [a[0] + ((b[0] - a[0]) * i) / n + side.x * s, 0.05 + Math.sin((i / n) * Math.PI) * 2.3 + (i % 2 ? 0.42 : 0), a[2] + ((b[2] - a[2]) * i) / n + side.z * s];
    const tris = [];
    for (let i = 0; i < n; i++) tris.push([at(i, -1), at(i + 1, -1), at(i + 1, 1)], [at(i, -1), at(i + 1, 1), at(i, 1)]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3)); g.computeVertexNormals();
    bag.add(m.paper, g);
    sealAt([(a[0] + b[0]) / 2, 2.8, (a[2] + b[2]) / 2], owner, false);
  }
  function sealAt(at, owner, floating) {
    const group = seal(m.wax), agent = owner.alerts.find((s) => s.status === 'waiting');
    group.position.set(...at); group.scale.setScalar(1.7);
    const box = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.8, 12), m.hidden);
    box.userData = { id: agent.id, key: owner.project.key };
    group.add(box); picks.push(box); links.add(group);
    bridges.push({ at: [at[0], at[1] + 0.4, at[2]], agent, key: owner.project.key });
    if (floating) lively.push({ kind: 'hover', mesh: group, at, phase: 0 });
  }

  /** The sun covers everything there is, so it is moved and its shadows redrawn only when the world changes. */
  function lightUp() {
    const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[2]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, r = Math.max(14, Math.hypot(Math.max(...xs) - cx, Math.max(...zs) - cz) + 8);
    // high, from the left of the screen, a little behind
    const side = new THREE.Vector3(-Math.cos(AZIMUTH), 1.45, Math.sin(AZIMUTH) * 0.25).normalize();
    sun.target.position.set(cx, 0, cz); sun.position.set(cx, 0, cz).addScaledVector(side, r * 2.5);
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 6 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  function animate(t) {
    for (const l of lively) {
      const s = t + l.phase;
      if (l.kind === 'crane') { l.mesh.position.y = l.at[1] + 0.04 + Math.sin(s * 2.1) * 0.05; l.mesh.rotation.y = -0.6 + Math.sin(s * 0.5) * 0.5; }
      else if (l.kind === 'dart') { l.mesh.position.y = l.at[1] + Math.sin(s * 1.6) * 0.12; l.mesh.rotation.set(0, s * 0.7, 0.18); }
      else if (l.kind === 'flag') { l.mesh.position.y = l.at[1] + Math.abs(Math.sin(s * 2.4)) * 0.28; l.mesh.rotation.y = s * 1.4; }
      else if (l.kind === 'hover') l.mesh.position.y = l.at[1] + Math.sin(s * 1.8) * 0.2;
      else if (l.kind === 'spark') { const k = (s * 1.3) % 1, [dx, dy, dz] = l.mesh.userData.dir; l.mesh.position.set(l.at[0] + dx * k * 2.2, l.at[1] + dy * k * 1.8 - k * k * 1.4, l.at[2] + dz * k * 2.2); l.mesh.scale.setScalar(1 - k); l.mesh.castShadow = false; }
      else {
        // there and back, turning at each end
        const k = (s * 0.11) % 2, forth = k < 1, u = forth ? k : 2 - k;
        l.mesh.position.set(l.from[0] + (l.to[0] - l.from[0]) * u, 1.5 + Math.sin(u * Math.PI) * 1.1, l.from[2] + (l.to[2] - l.from[2]) * u);
        l.mesh.rotation.y = Math.atan2(-(l.to[2] - l.from[2]), l.to[0] - l.from[0]) + (forth ? 0 : Math.PI);
      }
    }
  }

  const ray = new THREE.Raycaster();
  return {
    cam,
    setWorld,
    get clusters() { return clusters; },
    get seals() { return bridges; },
    get backend() { return renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2'; },
    resize(vw, vh, dpr) { renderer.setPixelRatio(dpr); renderer.setSize(vw, vh, false); cam.frame(vw, vh, outline); },
    refit() { cam.frame(cam.vw, cam.vh, outline); },
    /** What is under a pixel: an agent before the slab that carries it. */
    hit(px, py) {
      ray.setFromCamera({ x: (px / cam.vw) * 2 - 1, y: 1 - (py / cam.vh) * 2 }, cam.camera);
      const found = ray.intersectObjects(picks, false);
      return (found.find((f) => f.object.userData.id) || found[0])?.object.userData || null;
    },
    draw(t) { animate(still ? 0 : t); post.render(); },
  };
}

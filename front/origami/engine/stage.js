// The sheet everything floats over: light, shadows, contact shading, the threads between clusters and the render loop.
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, vec4, vec3, mix, float, screenUV, smoothstep, hash, screenCoordinate } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { cellOf, SPACING } from '../data/world.js';
import { buildCluster, HALF } from './cluster.js';
import { createCamera } from './camera.js';
import { Bag, facets, fence, plane, seal, thread } from './kit.js';
import { createMaterials } from './materials.js';
import { createPhoto } from './photo/renderer.js';
import { town, traffic } from './detail.js';
import { FLOOR, PAPER, SKY, SUN } from '../data/look.js';


export async function createStage(canvas, { still = false, forceWebGL = false, photoCanvas } = {}) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', forceWebGL });
  await renderer.init();
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), cam = createCamera(), m = await createMaterials(renderer);
  // the traced photograph, where this machine can take it; the drawn picture is enough without
  const photo = forceWebGL || !photoCanvas ? null : await createPhoto(photoCanvas, m.images).catch((e) => { console.warn('Sin foto trazada:', e.message); return null; });
  scene.background = new THREE.Color(PAPER);
  const sun = new THREE.DirectionalLight(SUN.color, SUN.strength);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.radius = 5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);
  const sheet = new THREE.MeshStandardNodeMaterial({ color: PAPER, roughness: 1 });
  sheet.lightMapNode = vec3(...SKY).mul(Math.PI);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), sheet);
  floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR; floor.receiveShadow = true; floor.userData.ground = true;
  scene.add(floor);

  const world = new THREE.Group(), links = new THREE.Group();
  scene.add(world, links);
  let clusters = [], lively = [], moving = [], picks = [], bridges = [], outline = [[0, 0, 0]];

  const post = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, cam.camera);
  scenePass.setMRT(mrt({ output, normal: normalView }));
  const colour = scenePass.getTextureNode('output'), shade = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), cam.camera);
  shade.resolutionScale = 1;
  // only a touch of contact shading: the still pieces already carry theirs, baked
  shade.radius.value = 0.35; shade.thickness.value = 0.4; shade.distanceExponent.value = 1.6; shade.scale.value = 0.8; shade.samples.value = 12;
  const lit = colour.rgb.mul(mix(vec3(0.82, 0.78, 0.72), vec3(float(1)), shade.getTextureNode().r));
  const glow = bloom(vec4(lit, 1), 0.22, 0.45, 1.25);
  // the light falls off softly away from the top left, as on a photographed table
  const falloff = mix(float(1), float(0.86), smoothstep(0.35, 1.15, screenUV.sub(vec3(0.3, 0.2, 0).xy).length()));
  post.outputColorTransform = false;
  const developed = vec4(lit.add(glow.rgb).mul(falloff), 1).renderOutput();
  post.outputNode = vec4(smaa(developed).rgb.add(hash(screenCoordinate.x.add(screenCoordinate.y.mul(4099))).sub(0.5).mul(0.012)), 1);

  /* past this many clusters the small things are left out, to keep the page quick */
  const DETAILED = 16;
  const drop = (group) => { group.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); group.clear(); };
  /** `list` holds one entry per project: { project, place, seats, resting }. */
  function setWorld(list) {
    drop(world); drop(links);
    lively = []; picks = []; bridges = [];
    clusters = list.map((entry) => {
      const [cx, cz] = cellOf(entry.place.slot), origin = [cx * SPACING, 0, cz * SPACING];
      const built = buildCluster(m, entry.seats, { variant: entry.place.variant, resting: entry.resting, working: entry.project.working, agents: entry.project.agents.length, detail: list.length <= DETAILED });
      built.group.position.set(...origin);
      world.add(built.group);
      for (const box of built.picks) box.userData.key = entry.project.key;
      picks.push(...built.picks);
      for (const item of built.lively) lively.push({ ...item, origin });
      const spot = (name) => { const p = built.spots.get(name); return p && [p[0] + origin[0], p[1], p[2] + origin[2]]; };
      return { ...entry, cell: [cx, cz], origin, half: built.half, alerts: built.alerts || [], spot };
    });
    connectClusters();
    if (clusters.length && clusters.length <= DETAILED) {
      const slabs = clusters.map((c) => [c.origin[0], c.origin[2], c.half]);
      links.add(town(m, slabs, SPACING, 97));
      for (const item of traffic(m, slabs, SPACING, 131)) { links.add(item.mesh); lively.push(item); }
    }
    // every mesh that moves, for the photograph to lay over itself
    moving = lively.flatMap((l) => (l.mesh.isMesh ? [l.mesh] : l.mesh.children));
    outline = clusters.flatMap(({ origin: [x, , z], half }) => [[x - half, 4, z - half], [x + half, -2, z + half], [x - half, -1, z + half], [x + half, 1, z - half]]);
    if (!outline.length) outline = [[-HALF, 0, -HALF], [HALF, 0, HALF]];
    lightUp();
    photo?.forget();
    photo?.setScene(scene);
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
        if (waiting) { used.add(waiting); bridge(bag, edge(c, 1, -4), edge(next, -1, -4), waiting); }
        else if (c.project.working || next.project.working) {
          const mesh = new THREE.Mesh(plane(), m.paperShade);
          mesh.castShadow = true; mesh.scale.setScalar(1.45); mesh.userData.live = true; links.add(mesh);
          lively.push({ kind: 'courier', mesh, from: edge(c, 1, dx ? -0.4 : 0.4), to: edge(next, -1, dx ? -0.4 : 0.4), phase: (c.cell[0] * 3 + c.cell[1] * 5 + dz) * 1.3 });
        }
      }
    }
    // a waiting project with no neighbour still shows its seal, over its own slab
    for (const c of clusters) if (!used.has(c) && c.alerts.some((s) => s.status === 'waiting')) sealAt([c.origin[0] - 2, 4.6, c.origin[2] + 1], c, true);
    links.add(bag.build());
  }
  /** A strip of paper folded like a fan, laid from slab to slab, the seal resting in its middle. */
  function bridge(bag, a, b, owner) {
    const n = 8, side = new THREE.Vector3(b[2] - a[2], 0, a[0] - b[0]).normalize();
    const at = (i, s) => {
      const u = i / n, peak = i % 2, wide = peak ? 1.3 : 0.9;
      return [a[0] + (b[0] - a[0]) * u + side.x * s * wide, 0.45 + Math.sin(u * Math.PI) * 0.35 + (peak ? (s ? 0.75 : 0.45) : 0), a[2] + (b[2] - a[2]) * u + side.z * s * wide];
    };
    const tris = [];
    for (let i = 0; i < n; i++) {
      const mid = [(at(i, 0)[0] + at(i + 1, 0)[0]) / 2, (at(i, 0)[1] + at(i + 1, 0)[1]) / 2 - 0.08, (at(i, 0)[2] + at(i + 1, 0)[2]) / 2];
      tris.push([at(i, -1), at(i + 1, -1), mid], [at(i + 1, -1), at(i + 1, 1), mid], [at(i + 1, 1), at(i, 1), mid], [at(i, 1), at(i, -1), mid]);
    }
    bag.add(m.paperShade, facets(tris));
    sealAt([(a[0] + b[0]) / 2, 1.85, (a[2] + b[2]) / 2], owner, false);
  }
  function sealAt(at, owner, floating) {
    const group = seal(m.wax), agent = owner.alerts.find((s) => s.status === 'waiting');
    group.position.set(...at); group.scale.setScalar(1.35);
    const box = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 1, 12), m.hidden);
    box.userData = { id: agent.id, key: owner.project.key };
    group.add(box); picks.push(box); links.add(group);
    bridges.push({ at: [at[0], at[1] + 0.4, at[2]], agent, key: owner.project.key });
  }

  /** The sun covers everything there is, so it is moved and its shadows redrawn only when the world changes. */
  function lightUp() {
    const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[2]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, r = Math.max(14, Math.hypot(Math.max(...xs) - cx, Math.max(...zs) - cz) + 8);
    const side = new THREE.Vector3(...SUN.from).normalize();
    sun.target.position.set(cx, 0, cz); sun.position.set(cx, 0, cz).addScaledVector(side, r * 2.5);
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 6 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  function animate(t) {
    for (const l of lively) {
      const s = t + l.phase;
      if (l.kind === 'spark') { const k = (s * 1.3) % 1, [dx, dy, dz] = l.mesh.userData.dir; l.mesh.position.set(l.at[0] + dx * k * 2.2, l.at[1] + dy * k * 1.8 - k * k * 1.4, l.at[2] + dz * k * 2.2); l.mesh.scale.setScalar(1 - k); l.mesh.castShadow = false; }
      else if (l.kind === 'drive' || l.kind === 'walk') {
        // cars go round and come back in at the start; people turn and walk back
        const k = l.phase + t * l.speed, forth = l.kind === 'drive' || k % 2 < 1, u = l.kind === 'drive' ? k % 1 : forth ? k % 2 : 2 - (k % 2);
        const dx = l.to[0] - l.from[0], dz = l.to[1] - l.from[1];
        l.mesh.position.set(l.from[0] + dx * u, l.y, l.from[1] + dz * u);
        l.mesh.rotation.y = Math.atan2(-dz, dx) + (forth ? 0 : Math.PI);
        if (l.kind === 'walk') l.mesh.position.y += Math.abs(Math.sin(t * 7 + l.phase * 9)) * 0.025;
      }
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
    scene,
    onLost(then) { renderer.onDeviceLost = then; canvas.addEventListener('webglcontextlost', then); },
    setWorld,
    get clusters() { return clusters; },
    get seals() { return bridges; },
    get backend() { return renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2'; },
    resize(vw, vh, dpr) {
      renderer.setPixelRatio(dpr); renderer.setSize(vw, vh, false); cam.frame(vw, vh, outline);
      const sharp = Math.min(dpr, 1.5);
      photo?.resize(Math.round(vw * sharp), Math.round(vh * sharp));
    },
    /** Whether the photograph is still getting cleaner, so that the page keeps asking for turns. */
    get refining() { return photo?.refining || false; },
    get samples() { return photo?.samples ?? 0; },
    get triangles() { return photo?.triangles ?? 0; },
    refit() { cam.frame(cam.vw, cam.vh, outline); },
    /** What is under a pixel: an agent before the slab that carries it. */
    hit(px, py) {
      ray.setFromCamera({ x: (px / cam.vw) * 2 - 1, y: 1 - (py / cam.vh) * 2 }, cam.camera);
      const found = ray.intersectObjects(picks, false);
      return (found.find((f) => f.object.userData.id) || found[0])?.object.userData || null;
    },
    draw(t) {
      animate(still ? 0 : t);
      photo?.frame(cam.camera, cam.d, moving);
      if (!photo?.covering) post.render();
    },
  };
}

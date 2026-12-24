// Paper, concrete, wood, brass, copper, wax and lamp light. What stands still is lit by the lightmaps baked in
// Blender (tools/origami); what moves or changes is lit by an even sky. The sun is live for both.
import * as THREE from 'three/webgpu';
import { float, mix, normalWorld, texture, uv, vec3 } from 'three/tsl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BAKED, COLORS, LAMP, RANGE, SKY } from '../data/look.js';

const ASSETS = new URL('../assets/', import.meta.url);
/** What an even sky above and the lit paper below send to a face, by how much it looks up. */
const ambient = () => mix(vec3(0.49, 0.47, 0.43), vec3(...SKY), normalWorld.y.mul(0.5).add(0.5)).mul(Math.PI);

/** Washi stretched on a frame of thin slats. */
function washi() {
  const el = document.createElement('canvas'); el.width = el.height = 128;
  const g = el.getContext('2d'), glow = g.createRadialGradient(64, 70, 4, 64, 64, 96);
  glow.addColorStop(0, '#ffffff'); glow.addColorStop(0.55, '#f2e2c4'); glow.addColorStop(1, '#a98c62');
  g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Loads the grain, the lightmaps and where each corner lands on them. Without them the page still draws, unbaked. */
export async function createMaterials(renderer) {
  const loader = new THREE.TextureLoader(), at = (name) => new URL(name, ASSETS).href;
  const load = async (name, { colour = false, repeat = false } = {}) => {
    const t = await loader.loadAsync(at(name)).catch(() => null);
    if (!t) return null;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const [paperMap, paperN, stoneMap, stoneN, woodMap] = await Promise.all([
    load('paper.jpg', { colour: true, repeat: true }), load('paper_n.jpg', { repeat: true }),
    load('concrete.jpg', { colour: true, repeat: true }), load('concrete_n.jpg', { repeat: true }), load('wood.jpg', { colour: true, repeat: true }),
  ]);
  const baked = await fetch(at('bake.json')).then((r) => r.json()).catch(() => ({}));
  const kinds = await Promise.all([0, 1, 2].map(async (v) => {
    const [sky, lamps, floor, corners] = await Promise.all([load(`${v}-sky.png`), load(`${v}-lamps.png`), load(`${v}-floor.png`), fetch(at(`${v}-uv.bin`)).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)]);
    const lm = {};
    if (corners && baked[v]) {
      let offset = 0;
      for (const [name, vertices] of baked[v].parts) { lm[name] = new Uint16Array(corners, offset, vertices * 2); offset += vertices * 4; }
    }
    return { sky, lamps, floor, uv: lm };
  }));

  const pmrem = new THREE.PMREMGenerator(renderer), room = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const lanternMap = washi();
  const std = (color, extra) => {
    const m = new THREE.MeshStandardNodeMaterial({ color, roughness: 0.92, metalness: 0, ...extra });
    m.lightMapNode = ambient();
    return m;
  };
  const grain = { paper: [paperMap, paperN, 0.5], paperShade: [paperMap, paperN, 0.5], slab: [paperMap, paperN, 0.4], concrete: [stoneMap, stoneN, 0.7], concreteDark: [stoneMap, stoneN, 0.7], wood: [woodMap, null, 0] };
  const grained = (name, extra) => {
    const [map, normalMap, depth] = grain[name], paper = name.startsWith('paper');
    const made = std(COLORS[name], { map, normalMap, normalScale: new THREE.Vector2(depth, depth), flatShading: false, side: paper ? THREE.DoubleSide : THREE.FrontSide, roughness: name === 'wood' ? 0.5 : 0.85, ...extra });
    // which layers of the tracer's textures hold the same grain
    const tex = name === 'wood' ? 2 : name.startsWith('concrete') ? 1 : 0;
    made.userData.photo = { tex, normals: tex === 2 ? -1 : tex, depth: tex === 1 ? 1 : depth * 2.8 };
    return made;
  };
  const metal = (color, roughness) => std(color, { metalness: 1, roughness, envMap: room, envMapIntensity: 0.75 });
  const lamp = (color, name, extra) => {
    const [r, g, b, strength] = LAMP[name];
    return std(color, { emissive: new THREE.Color(r, g, b), emissiveIntensity: strength, ...extra });
  };
  const all = {
    paper: grained('paper'), paperShade: grained('paperShade'), slab: grained('slab'), concrete: grained('concrete'), concreteDark: grained('concreteDark'), wood: grained('wood'),
    brass: metal(COLORS.brass, 0.3), copper: metal(COLORS.copper, 0.24), thread: std(COLORS.thread, { roughness: 0.6 }),
    wax: std('#86141a', { roughness: 0.26, envMap: room, envMapIntensity: 0.25 }), ink: std('#4a4741'),
    lantern: lamp('#8a7350', 'lantern', { map: lanternMap, emissiveMap: lanternMap }), bulb: lamp('#fff0d0', 'bulb'), glow: lamp('#c9a56c', 'glow'),
    lanternOff: std('#d8cbb0', { map: lanternMap }),
    spark: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9a2e').multiplyScalar(5) }),
    hidden: new THREE.MeshBasicMaterial({ visible: false }),
  };

  for (const [name, m] of Object.entries(all)) if (m.isMaterial) m.name = name;
  all.lantern.userData.photo = { tex: 3 };
  all.images = { colours: [paperMap?.image, stoneMap?.image, woodMap?.image, lanternMap.image], reliefs: [paperN?.image, stoneN?.image] };
  const sets = new Map();
  /** The materials of the still part of one kind of cluster, with its lamps on or off. */
  all.arch = (variant, lit) => {
    const key = `${variant} ${lit}`;
    if (sets.has(key)) return sets.get(key);
    const { sky, lamps, uv: corners } = kinds[variant], set = { ...all, uv: corners };
    if (sky && lamps) {
      const square = (map) => texture(map, uv(1)).rgb.pow(2);
      const light = square(sky).mul(RANGE.sky).add(square(lamps).mul(float(lit ? RANGE.lamps : 0))).mul(Math.PI);
      for (const name of BAKED) { const m = grained(name); m.name = name; m.lightMapNode = light; set[name] = m; }
    }
    if (!lit) Object.assign(set, { lantern: all.lanternOff, bulb: all.lanternOff, glow: all.paperShade });
    sets.set(key, set);
    return set;
  };

  const shades = new Map();
  /** How much of the sky the floor under a slab still sees, to multiply the sheet with. */
  all.shade = (variant) => {
    const map = kinds[variant].floor;
    if (!map) return null;
    if (!shades.has(variant)) {
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.MultiplyBlending, premultipliedAlpha: true, toneMapped: false });
      m.colorNode = mix(vec3(1), texture(map).rgb.pow(2), 0.62);
      m.name = 'shade';
      shades.set(variant, m);
    }
    return shades.get(variant);
  };

  const toys = new Map();
  /** Painted card for the small things of the model. */
  all.toy = (hex, roughness = 0.9) => {
    const key = `${hex} ${roughness}`;
    if (!toys.has(key)) { const m = std(hex, { roughness, flatShading: true }); m.name = 'toy'; toys.set(key, m); }
    return toys.get(key);
  };

  const tinted = new Map();
  /** Paper dyed with a status colour: `strength` of the colour over cream. */
  all.dye = (hex, strength = 0.85) => {
    const key = `${hex} ${strength}`;
    if (!tinted.has(key)) { const m = grained('paper', { color: new THREE.Color(COLORS.paper).lerp(new THREE.Color(hex), strength), flatShading: true }); m.name = 'dye'; tinted.set(key, m); }
    return tinted.get(key);
  };
  return all;
}

// The room of the concept, closed on every side: two walls meeting in a corner behind a slab with four pools sunk into
// it, two side walls, a fourth with the door, floor and ceiling.
// The same room is rendered once into the reflection map, so the metal mirrors what is really around it.
import * as THREE from 'three/webgpu';
import { float, min, mx_noise_float, positionWorld, smoothstep, uv, vec2, vec3 } from 'three/tsl';

export const POOL_R = 1.06;
// front, left, right, back
export const POOLS = [{ x: 0, z: 1.95 }, { x: -2.55, z: 0.1 }, { x: 2.55, z: 0.1 }, { x: 0, z: -1.65 }];
const SLAB = { w: 8.6, front: 3.75, back: -3.1, h: 1.5 };

// The floor plan, going round: the corner of the concept at the back, then right, front and left. Convex, so the camera
// stays inside it as long as it is on the inner side of every wall.
const PLAN = [[0.1, -9.4], [11.18, -2.6], [11.18, 13.2], [-10.98, 13.2], [-10.98, -2.6]];
export const ROOM = {
  floor: -SLAB.h,
  ceiling: 9.5,
  // each wall as a point on it and its normal towards the inside
  walls: PLAN.map(([ax, az], i) => {
    const [bx, bz] = PLAN[(i + 1) % PLAN.length], len = Math.hypot(bx - ax, bz - az);
    return { ax, az, bx, bz, len, nx: -(bz - az) / len, nz: (bx - ax) / len };
  }),
};
const TALL = ROOM.ceiling - ROOM.floor;
/** How far a ray from `from` along `dir` can go and still be `margin` away from every wall, the floor and the ceiling. */
export function reach(from, dir, margin = 0.5) {
  let far = Infinity;
  const stop = (room, toward) => { if (toward < -1e-6) far = Math.min(far, Math.max(0, room - margin) / -toward); };
  for (const w of ROOM.walls) stop((from.x - w.ax) * w.nx + (from.z - w.az) * w.nz, dir.x * w.nx + dir.z * w.nz);
  stop(from.y - ROOM.floor, dir.y);
  stop(ROOM.ceiling - from.y, -dir.y);
  return far;
}

function paint(hex, { rough = 0.95, speckle = 0.05, scale = 26 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: rough, metalness: 0, envMapIntensity: 0.35 });
  const c = new THREE.Color(hex);
  m.colorNode = vec3(c.r, c.g, c.b).mul(mx_noise_float(positionWorld.mul(scale)).mul(speckle).add(1));
  return m;
}
// walls light themselves: an even studio grey that falls off towards the floor and the ceiling and into the corners,
// with the joints of its panels, whatever the lamps do
function wall(hex, len) {
  const c = new THREE.Color(hex);
  const m = new THREE.MeshBasicNodeMaterial();
  const x = uv().x.mul(len), y = positionWorld.y;
  const fall = smoothstep(ROOM.floor, 3, y).mul(0.35).add(0.65).mul(smoothstep(ROOM.ceiling, 3.6, y).mul(0.4).add(0.6));
  const corners = smoothstep(0, 2.4, min(x, float(len).sub(x))).mul(0.22).add(0.78);
  const panels = Math.max(1, Math.round(len / 2.9));
  const joint = smoothstep(0.004, 0.014, uv().x.mul(panels).fract().sub(0.5).abs().oneMinus().sub(0.5).mul(len / panels)).mul(0.16).add(0.84);
  m.colorNode = vec3(c.r, c.g, c.b).mul(fall).mul(corners).mul(joint).mul(mx_noise_float(positionWorld.mul(9)).mul(0.012).add(1));
  return m;
}
function softbox(intensity) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const d = uv().sub(0.5).abs().mul(2);
  m.colorNode = vec3(intensity).mul(smoothstep(1.0, 0.93, d.x).mul(smoothstep(1.0, 0.8, d.y)).mul(0.35).add(0.65));
  return m;
}

// polished concrete: large slabs, darker against the walls and where the table stands on it
function concrete() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.62, metalness: 0, envMapIntensity: 0.45 });
  const c = new THREE.Color('#55575b'), p = positionWorld.xz;
  const near = ROOM.walls.map((w) => p.x.sub(w.ax).mul(w.nx).add(p.y.sub(w.az).mul(w.nz))).reduce((a, b) => min(a, b));
  const walls = smoothstep(0, 2.2, near).mul(0.32).add(0.68);
  const half = vec2(SLAB.w / 2, (SLAB.front - SLAB.back) / 2);
  const table = p.sub(vec2(0, (SLAB.front + SLAB.back) / 2)).abs().sub(half).max(0).length();
  const contact = smoothstep(0, 1.3, table).mul(0.45).add(0.55);
  const cell = p.div(3.2).fract().sub(0.5).abs().oneMinus().sub(0.5).mul(3.2);
  const joint = smoothstep(0.006, 0.02, min(cell.x, cell.y)).mul(0.22).add(0.78);
  const cloud = mx_noise_float(positionWorld.mul(0.7)).mul(0.09).add(mx_noise_float(positionWorld.mul(26)).mul(0.04)).add(1);
  m.colorNode = vec3(c.r, c.g, c.b).mul(walls).mul(contact).mul(joint).mul(cloud);
  return m;
}
function ceilingPaint() {
  const m = new THREE.MeshBasicNodeMaterial();
  const c = new THREE.Color('#3b3d41'), p = positionWorld.xz;
  const near = ROOM.walls.map((w) => p.x.sub(w.ax).mul(w.nx).add(p.y.sub(w.az).mul(w.nz))).reduce((a, b) => min(a, b));
  const cell = p.div(2.4).fract().sub(0.5).abs().oneMinus().sub(0.5).mul(2.4);
  const joint = smoothstep(0.006, 0.02, min(cell.x, cell.y)).mul(0.25).add(0.75);
  // the glow the lamps leave round themselves, strongest over the table
  const glow = smoothstep(9, 0, p.length()).mul(0.35).add(0.85);
  m.colorNode = vec3(c.r, c.g, c.b).mul(smoothstep(0, 1.8, near).mul(0.35).add(0.65)).mul(joint).mul(glow);
  return m;
}
const plain = (hex) => new THREE.MeshBasicNodeMaterial({ color: hex });
const box = (w, h, d, material, x, y, z) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); mesh.position.set(x, y, z); return mesh; };
function flat(material, y, down) {
  const shape = new THREE.Shape(PLAN.map(([x, z]) => new THREE.Vector2(x, down ? z : -z)));
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
  mesh.rotation.x = down ? Math.PI / 2 : -Math.PI / 2;
  mesh.position.y = y;
  return mesh;
}

export function buildRoom(scene, { forReflection = false } = {}) {
  // in PLAN order: the two walls of the concept's corner (the first one in shade), with the door wall in the middle
  const tones = ['#45474c', '#5c5f63', '#4a4c50', '#7b7e82', '#96989a'];
  const lamp = (w, h, intensity, x, y) => {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), softbox(intensity));
    panel.material.side = THREE.FrontSide;
    panel.position.set(x, y, 0.06);
    return panel;
  };
  ROOM.walls.forEach((w, i) => {
    // local axes of a wall: x along it (0 in its middle), y up, z into the room
    const g = new THREE.Group();
    g.position.set((w.ax + w.bx) / 2, 0, (w.az + w.bz) / 2);
    g.rotation.y = Math.atan2(w.nx, w.nz);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w.len, TALL), wall(tones[i], w.len));
    plane.position.y = ROOM.floor + TALL / 2;
    g.add(plane,
      box(w.len, 0.22, 0.07, plain('#1b1c1f'), 0, ROOM.floor + 0.11, 0.035), // skirting
      box(w.len, 0.16, 0.05, plain('#141517'), 0, ROOM.ceiling - 0.3, 0.025)); // shadow gap under the ceiling
    // the two walls of the corner carry the strips of the concept, a stone's throw from where they meet
    const fromCorner = (metres) => (i === 0 ? -w.len / 2 + metres : w.len / 2 - metres);
    if (i === 0) g.add(lamp(7, 0.85, forReflection ? 9 : 1.6, fromCorner(4.6), 3.2));
    else if (i === 4) g.add(lamp(7, 0.85, forReflection ? 9 : 2.2, fromCorner(4.6), 3.2));
    else if (i === 2) { // the way in
      g.add(box(2.5, 4.3, 0.1, plain('#232428'), 0, ROOM.floor + 2.15, 0.03),
        box(1.1, 4.1, 0.06, plain('#56585d'), -0.56, ROOM.floor + 2.05, 0.09),
        box(1.1, 4.1, 0.06, plain('#53555a'), 0.56, ROOM.floor + 2.05, 0.09),
        box(0.05, 0.9, 0.08, plain('#c9ccd1'), -0.14, ROOM.floor + 2, 0.14),
        box(0.05, 0.9, 0.08, plain('#c9ccd1'), 0.14, ROOM.floor + 2, 0.14),
        lamp(2.5, 0.12, 2.4, 0, ROOM.floor + 4.5));
      for (const x of [-6.5, 6.5]) g.add(lamp(0.3, 4.6, forReflection ? 5 : 1.5, x, 1.9));
    } else { // side walls: slim slots of light
      for (const x of [-3.2, 0, 3.2]) g.add(lamp(0.3, 4.6, forReflection ? 4 : 1.5, x, 1.9));
    }
    scene.add(g);
  });
  const floor = flat(concrete(), ROOM.floor, false);
  floor.receiveShadow = true;
  scene.add(floor, flat(ceilingPaint(), ROOM.ceiling, true));
  // three long softboxes overhead, each in a dark tray
  for (const x of [-4.6, 0, 4.6]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 7), softbox(x ? 1.5 : 2));
    panel.rotation.x = Math.PI / 2;
    panel.position.set(x, ROOM.ceiling - 0.14, 1);
    scene.add(box(1.3, 0.1, 7.3, plain('#17181a'), x, ROOM.ceiling - 0.06, 1), panel);
  }
}

export function buildSlab(scene) {
  const shape = new THREE.Shape();
  const w = SLAB.w / 2;
  // drawn in the XY plane, then laid flat: shape y is -z
  shape.moveTo(-w, -SLAB.front); shape.lineTo(w, -SLAB.front); shape.lineTo(w, -SLAB.back); shape.lineTo(-w, -SLAB.back); shape.closePath();
  for (const p of POOLS) shape.holes.push(new THREE.Path().absarc(p.x, -p.z, POOL_R * 1.04, 0, Math.PI * 2, true));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: SLAB.h, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 96 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -SLAB.h - 0.015, 0);
  const slab = new THREE.Mesh(geo, paint('#2b2d31', { rough: 0.78, speckle: 0 }));
  slab.receiveShadow = true;
  slab.castShadow = true;
  scene.add(slab);
  // what makes its sides a piece of furniture: a line of light under the top edge, joints, and a dark foot
  const deep = SLAB.front - SLAB.back, mid = (SLAB.front + SLAB.back) / 2;
  const light = plain('#9a9da3'), dark = plain('#141518');
  for (const [len, x, z, turned] of [[SLAB.w, 0, SLAB.front + 0.02, false], [SLAB.w, 0, SLAB.back - 0.02, false], [deep, -w - 0.02, mid, true], [deep, w + 0.02, mid, true]]) {
    const face = new THREE.Group();
    face.position.set(x, 0, z);
    face.rotation.y = turned ? Math.PI / 2 : 0;
    face.add(box(len, 0.018, 0.012, light, 0, -0.2, 0), box(len + 0.03, 0.2, 0.014, dark, 0, -SLAB.h + 0.1, 0));
    const parts = Math.round(len / 2.15);
    for (let i = 1; i < parts; i++) face.add(box(0.012, SLAB.h - 0.2, 0.008, dark, -len / 2 + (len * i) / parts, -0.2 - (SLAB.h - 0.2) / 2, 0));
    scene.add(face);
  }
}

export function buildLights(scene) {
  scene.add(new THREE.HemisphereLight('#ffffff', '#3a3b3f', 0.7));
  const key = new THREE.SpotLight('#ffffff', 190, 30, 0.8, 0.9, 2);
  key.position.set(-2.5, 7.5, 3.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 3;
  key.shadow.bias = -0.0002;
  key.shadow.normalBias = 0.02;
  key.shadow.camera.near = 3;
  key.shadow.camera.far = 20;
  scene.add(key);
  const fill = new THREE.DirectionalLight('#dfe6f2', 0.7);
  fill.position.set(5, 4, 1);
  scene.add(fill);
}

export function buildEnvironment(renderer) {
  const env = new THREE.Scene();
  buildRoom(env, { forReflection: true });
  buildSlab(env);
  env.add(new THREE.HemisphereLight('#ffffff', '#222326', 1.6));
  // what is behind the camera shows in every sphere: two tall strips in front of the door wall
  for (const [x, i] of [[-5, 7], [6, 3.5]]) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 6), softbox(i));
    s.position.set(x, 2.5, 8); s.lookAt(0, 1, 0);
    env.add(s);
  }
  const top = new THREE.Mesh(new THREE.PlaneGeometry(9, 3.5), softbox(3.2));
  top.position.set(-1, 7, 0); top.rotation.x = Math.PI / 2;
  env.add(top);
  // the pools themselves, or the spheres would mirror four dark holes in the slab
  for (const p of POOLS) {
    const liquid = new THREE.Mesh(new THREE.CircleGeometry(POOL_R, 48), new THREE.MeshStandardMaterial({ color: '#8b8e94', metalness: 0.9, roughness: 0.12 }));
    liquid.rotation.x = -Math.PI / 2;
    liquid.position.set(p.x, -0.06, p.z);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(POOL_R * 1.07, 0.05, 8, 64), softbox(1.6));
    lip.rotation.x = Math.PI / 2;
    lip.position.set(p.x, 0.02, p.z);
    env.add(liquid, lip);
  }
  // thin bright tubes and black flags all round: reflections need hard edges to describe a shape
  const tube = new THREE.CylinderGeometry(0.05, 0.05, 6.4, 8);
  const flag = new THREE.PlaneGeometry(0.85, 6.2);
  const black = new THREE.MeshBasicNodeMaterial({ color: '#050506', side: THREE.DoubleSide });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    if (i % 2) {
      const lamp = new THREE.Mesh(tube, softbox(i % 4 === 1 ? 5 : 2.4));
      lamp.position.set(Math.sin(a) * 5.1, 1.7, Math.cos(a) * 5.1);
      env.add(lamp);
    } else {
      const f = new THREE.Mesh(flag, black);
      f.position.set(Math.sin(a) * 5.2, 1.6, Math.cos(a) * 5.2);
      f.lookAt(0, 1.5, 0);
      env.add(f);
    }
  }
  for (const [r, y, i] of [[5.15, 0.35, 2.2], [4.4, 4.6, 4]]) { // a horizon line and a ring overhead
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.06, 6, 128), softbox(i));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    env.add(ring);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0, 0.1, 100, { size: 1024, position: new THREE.Vector3(0, 1.3, 0.2) });
  pmrem.dispose();
  return rt.texture;
}

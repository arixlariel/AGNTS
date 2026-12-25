// Everything that moves in the town, as a few instanced meshes: vehicles by kind, people, dogs, birds and the lamps of
// the traffic lights. The three.js picture draws and shadows them as usual; the path-traced photograph leaves them
// out, and they are laid over it with the shadows given here.
import * as THREE from 'three/webgpu';
import { FLOOR } from '../data/look.js';
import { KINDS, light, seeded } from '../data/city.js';
import { Bag } from './kit.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const wheel = new THREE.CylinderGeometry(1, 1, 1, 10);
const ball = new THREE.IcosahedronGeometry(1, 0);
const cone = new THREE.ConeGeometry(1, 1, 6);
const TOP = 160;

/** Each vehicle as boxes and wheels, nose towards +x, standing on y = 0. */
function shapeOf(kind, m) {
  const bag = new Bag(), { length: L } = KINDS[kind];
  const paint = m.toy('#ffffff', 0.35), glass = m.toy('#3d4650', 0.12), rubber = m.toy('#2f2d2a', 0.7), trim = m.toy('#f3efe4', 0.6), red = m.toy('#c0372c', 0.4), metal = m.toy('#a9a9a2', 0.45);
  const b = (mat, x, y, z, w, h, d) => bag.add(mat, box, { at: [x, y, z], size: [w, h, d] });
  const wheels = (xs, half, r = 0.065) => { for (const x of xs) for (const z of [-half, half]) { bag.add(rubber, wheel, { at: [x, r, z], size: [r, 0.05, r], tilt: [Math.PI / 2, 0] }); bag.add(metal, wheel, { at: [x, r, z * 1.18], size: [r * 0.45, 0.012, r * 0.45], tilt: [Math.PI / 2, 0] }); } };
  const lamps = (front, back, z, y = 0.15) => { for (const s of [-z, z]) { b(trim, front, y, s, 0.012, 0.035, 0.06); b(red, back, y, s, 0.012, 0.035, 0.06); } };
  if (kind === 'sedan' || kind === 'taxi' || kind === 'hatch') {
    const cab = kind === 'hatch' ? { x: -0.04, w: 0.32 } : { x: -0.04, w: 0.33 };
    b(paint, 0, 0.14, 0, L, 0.13, 0.32);
    b(glass, cab.x, 0.245, 0, cab.w, 0.085, 0.29);
    b(paint, cab.x - 0.01, 0.305, 0, cab.w - 0.06, 0.035, 0.28);
    for (const z of [-0.147, 0.147]) b(paint, cab.x - 0.01, 0.245, z, 0.025, 0.085, 0.008);
    if (kind === 'taxi') { b(trim, -0.05, 0.35, 0, 0.09, 0.045, 0.13); b(rubber, 0, 0.15, 0.162, L * 0.7, 0.025, 0.006); b(rubber, 0, 0.15, -0.162, L * 0.7, 0.025, 0.006); }
    wheels([-L * 0.31, L * 0.31], 0.155);
    lamps(L / 2, -L / 2, 0.11);
  } else if (kind === 'van' || kind === 'repair') {
    b(paint, -0.08, 0.27, 0, L - 0.2, 0.34, 0.34);
    b(paint, L / 2 - 0.11, 0.17, 0, 0.22, 0.16, 0.34);
    b(glass, L / 2 - 0.12, 0.31, 0, 0.17, 0.12, 0.31);
    b(trim, -0.08, 0.3, 0.172, L * 0.45, 0.07, 0.006); b(trim, -0.08, 0.3, -0.172, L * 0.45, 0.07, 0.006);
    if (kind === 'repair') { for (const z of [-0.1, 0.1]) b(metal, -0.1, 0.46, z, L * 0.62, 0.015, 0.018); for (let x = -0.3; x < 0.16; x += 0.1) b(metal, x, 0.466, 0, 0.018, 0.012, 0.2); }
    wheels([-L * 0.3, L * 0.3], 0.165, 0.072);
    lamps(L / 2, -L / 2, 0.12);
  } else if (kind === 'truck') {
    b(rubber, -0.05, 0.14, 0, L - 0.1, 0.06, 0.28);
    b(paint, L / 2 - 0.16, 0.31, 0, 0.3, 0.33, 0.36);
    b(glass, L / 2 - 0.08, 0.38, 0, 0.16, 0.13, 0.365);
    b(paint, L / 2 - 0.19, 0.495, 0, 0.24, 0.035, 0.34);
    b(trim, -0.2, 0.37, 0, 0.76, 0.4, 0.4);
    b(paint, -0.2, 0.36, 0.202, 0.6, 0.08, 0.006); b(paint, -0.2, 0.36, -0.202, 0.6, 0.08, 0.006);
    wheels([-0.42, -0.2, 0.42], 0.18, 0.085);
    lamps(L / 2 - 0.01, -L / 2 + 0.02, 0.13);
  } else if (kind === 'bus') {
    b(paint, 0, 0.17, 0, L, 0.18, 0.38);
    b(glass, 0, 0.33, 0, L - 0.02, 0.15, 0.37);
    b(paint, 0, 0.43, 0, L, 0.055, 0.38);
    b(trim, 0, 0.47, 0, L - 0.16, 0.03, 0.3);
    for (let x = -L / 2 + 0.02; x < L / 2; x += 0.245) for (const z of [-0.188, 0.188]) b(paint, x, 0.33, z, 0.03, 0.15, 0.008);
    b(rubber, L * 0.22, 0.24, 0.192, 0.13, 0.3, 0.006);
    b(trim, L / 2 + 0.002, 0.41, 0, 0.006, 0.05, 0.24);
    wheels([-L * 0.32, L * 0.32], 0.19, 0.085);
    lamps(L / 2, -L / 2, 0.13, 0.13);
  } else if (kind === 'rubbish') {
    b(rubber, 0, 0.14, 0, L - 0.08, 0.06, 0.28);
    b(trim, L / 2 - 0.14, 0.31, 0, 0.26, 0.31, 0.36);
    b(glass, L / 2 - 0.07, 0.38, 0, 0.14, 0.12, 0.365);
    b(paint, -0.16, 0.36, 0, 0.6, 0.38, 0.4);
    for (let x = -0.38; x < 0.1; x += 0.14) for (const z of [-0.203, 0.203]) b(rubber, x, 0.36, z, 0.018, 0.34, 0.006);
    b(metal, -L / 2 + 0.03, 0.24, 0, 0.08, 0.2, 0.36);
    wheels([-0.3, -0.12, 0.34], 0.18, 0.082);
    lamps(L / 2, -L / 2, 0.13);
  } else if (kind === 'post') {
    for (const x of [-0.14, 0.14]) bag.add(rubber, wheel, { at: [x, 0.065, 0], size: [0.065, 0.045, 0.065], tilt: [Math.PI / 2, 0] });
    b(paint, 0, 0.12, 0, 0.28, 0.06, 0.1); b(paint, 0.13, 0.2, 0, 0.04, 0.16, 0.09); b(rubber, 0.13, 0.29, 0, 0.025, 0.02, 0.17);
    b(paint, -0.14, 0.24, 0, 0.15, 0.13, 0.17); b(trim, -0.14, 0.24, 0.087, 0.08, 0.05, 0.004);
  } else {
    const thin = kind === 'bike', r = thin ? 0.08 : 0.065;
    for (const x of [-0.14, 0.14]) bag.add(rubber, wheel, { at: [x, r, 0], size: [r, thin ? 0.018 : 0.045, r], tilt: [Math.PI / 2, 0] });
    if (thin) { b(paint, 0, 0.14, 0, 0.26, 0.018, 0.018); b(paint, -0.06, 0.13, 0, 0.018, 0.1, 0.018); b(paint, 0.13, 0.17, 0, 0.018, 0.14, 0.018); b(rubber, -0.06, 0.19, 0, 0.07, 0.018, 0.035); b(rubber, 0.12, 0.245, 0, 0.018, 0.018, 0.13); }
    else { b(paint, -0.02, 0.12, 0, 0.26, 0.08, 0.1); b(paint, 0.12, 0.19, 0, 0.04, 0.14, 0.09); b(rubber, -0.07, 0.175, 0, 0.14, 0.03, 0.08); b(rubber, 0.12, 0.28, 0, 0.025, 0.02, 0.17); }
  }
  return bag.build().children.map((mesh) => ({ material: mesh.material, geometry: mesh.geometry, tinted: mesh.material === paint }));
}

export function createMovers(m, city) {
  const group = new THREE.Group(), batches = [], rnd = seeded(505);
  const batch = (geometry, material, capacity, tinted, { shade = true } = {}) => {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.userData.live = true; mesh.frustumCulled = false; mesh.castShadow = shade; mesh.receiveShadow = shade; mesh.count = 0;
    if (tinted) mesh.setColorAt(0, new THREE.Color('#ffffff'));
    group.add(mesh); batches.push(mesh);
    return mesh;
  };
  const kinds = new Map();
  for (const kind of new Set(city.vehicles.map((v) => v.kind))) {
    const capacity = city.vehicles.filter((v) => v.kind === kind).length;
    kinds.set(kind, shapeOf(kind, m).map((p) => batch(p.geometry, p.material, capacity, p.tinted)));
  }
  const white = m.toy('#ffffff', 0.8), skin = m.toy('#e3bd97'), dark = m.toy('#44403a'), fur = m.toy('#8a6a47'), card = m.toy('#c7a377'), paper = m.toy('#f6f2e8', 0.7);
  const torso = batch(cone, white, TOP, true), head = batch(ball, skin, TOP, false), legs = batch(box, dark, TOP * 2, false);
  const dogs = batch(box, fur, TOP, false), crates = batch(box, card, 24, false);
  const glow = (hex) => new THREE.MeshBasicNodeMaterial({ color: hex });
  const posts = city.plan.signals.flatMap((node) => [...node.arms.keys()].map((arm) => {
    const d = arm.split(',').map((v) => -Number(v));
    return { node, axis: d[0] ? 0 : 1, at: [node.at[0] - d[0] * 0.86 - d[1] * 0.9, node.at[1] - d[1] * 0.86 + d[0] * 0.9] };
  }));
  const signals = batch(ball, glow('#ffffff'), Math.max(1, posts.length), true, { shade: false });
  const beacons = batch(box, glow('#ffa21f'), 4, false, { shade: false });
  const wings = (() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0.07, 0, 0, -0.05, 0, 0, -0.02, 0, 0.16], 3));
    g.computeVertexNormals();
    return batch(g, paper, 64, false, { shade: false });
  })();
  paper.side = THREE.DoubleSide;
  const flock = Array.from({ length: 18 }, (_, i) => ({ orbit: i % 2, lag: rnd() * 1.6, out: (rnd() - 0.5) * 1.6, up: (rnd() - 0.5) * 0.7, beat: 7 + rnd() * 3 }));
  const span = city.plan.edges.flatMap((e) => [e.a.at, e.b.at]);
  const middle = [0, 1].map((k) => (Math.min(...span.map((p) => p[k])) + Math.max(...span.map((p) => p[k]))) / 2);

  // shadows for the laid-over picture: x, y, z, heading, half length, height, half width, spare
  const shadows = new Float32Array((TOP * 2) * 8);
  let shaded = 0;
  const shade = (x, y, z, yaw, hx, h, hz) => { if (shaded < TOP * 2) shadows.set([x, y, z, yaw, hx, h, hz, 0], shaded++ * 8); };

  const dummy = new THREE.Object3D(), colour = new THREE.Color();
  const put = (mesh, x, y, z, yaw, sx = 1, sy = 1, sz = 1, roll = 0, pitch = 0, tint) => {
    const i = mesh.count;
    if (i >= mesh.instanceMatrix.count) return;
    dummy.position.set(x, y, z); dummy.rotation.set(roll, yaw, pitch, 'YXZ'); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (tint) mesh.setColorAt(i, colour.set(tint));
    mesh.count = i + 1;
  };
  function figure(x, y, z, yaw, coat, stride, seated) {
    const c = Math.cos(yaw), s = Math.sin(yaw), bob = seated ? 0 : Math.abs(Math.sin(stride)) * 0.012;
    put(torso, x, y + (seated ? 0.25 : 0.27) + bob, z, yaw, 0.09, 0.27, 0.075, 0, 0, coat);
    put(head, x, y + (seated ? 0.43 : 0.45) + bob, z, yaw, 0.058, 0.062, 0.058);
    for (const side of [-1, 1]) {
      const swing = seated ? 1.45 : Math.sin(stride) * 0.55 * side;
      put(legs, x + side * 0.036 * s + Math.sin(swing) * 0.07 * c, y + 0.14 - Math.cos(swing) * 0.07, z + side * 0.036 * c - Math.sin(swing) * 0.07 * s, yaw, 0.045, 0.15, 0.05, 0, swing);
    }
  }

  return {
    group, batches, shadows,
    get shaded() { return shaded; },
    update() {
      const t = city.time;
      for (const mesh of batches) mesh.count = 0;
      shaded = 0;
      for (const v of city.vehicles) {
        const yaw = Math.atan2(-v.heading[1], v.heading[0]), [x, z] = v.at, y = FLOOR + 0.014;
        for (const mesh of kinds.get(v.kind)) put(mesh, x, y, z, yaw, 1, 1, 1, 0, 0, mesh.instanceColor ? v.colour : null);
        const tall = v.kind === 'bus' || v.kind === 'truck' || v.kind === 'rubbish' ? 0.5 : v.kind === 'van' || v.kind === 'repair' ? 0.43 : v.kind === 'bike' || v.kind === 'scooter' || v.kind === 'post' ? 0.2 : 0.3;
        shade(x, y, z, yaw, v.length / 2, tall, v.kind === 'bike' ? 0.03 : v.kind === 'scooter' || v.kind === 'post' ? 0.06 : 0.17);
        if (v.rider && (v.kind === 'bike' || v.kind === 'scooter' || v.kind === 'post')) figure(x - Math.cos(yaw) * 0.04, y + 0.07, z + Math.sin(yaw) * 0.04, yaw, v.driver || '#3d6c8f', v.kind === 'bike' ? v.s * 16 : 0, v.kind !== 'bike' || v.v < 0.05);
        if (v.beacon && Math.sin(t * 9) > 0) put(beacons, x, y + 0.5, z, yaw, 0.07, 0.05, 0.14);
        if (v.load && v.state === 'parked') for (let k = 0; k < 3; k++) put(crates, x - Math.cos(yaw) * 0.72 + Math.sin(yaw) * (k - 1) * 0.17, y + 0.07, z + Math.sin(yaw) * 0.72 + Math.cos(yaw) * (k - 1) * 0.17, yaw + k, 0.14, 0.13, 0.14);
      }
      for (const p of city.people) {
        if (p.state === 'there') continue;
        const yaw = Math.atan2(-p.heading[1], p.heading[0]), [x, z] = p.at, y = FLOOR + 0.045, seated = p.state === 'sitting';
        const still = seated || p.state === 'waiting-bus' || p.pausing;
        figure(x, y, z, yaw, p.coat, still ? 0 : p.stride, seated);
        shade(x, y, z, yaw, 0.045, 0.46, 0.04);
        if (p.dog && !seated) {
          const dx = x - p.heading[0] * 0.24 + p.heading[1] * 0.12, dz = z - p.heading[1] * 0.24 - p.heading[0] * 0.12;
          put(dogs, dx, y + 0.09, dz, yaw, 0.16, 0.07, 0.07);
          put(dogs, dx + p.heading[0] * 0.1, y + 0.14, dz + p.heading[1] * 0.1, yaw, 0.07, 0.07, 0.06);
          for (const k of [-0.05, 0.05]) put(dogs, dx + p.heading[0] * k, y + 0.03, dz + p.heading[1] * k, yaw, 0.022, 0.06, 0.05);
          shade(dx, y, dz, yaw, 0.08, 0.13, 0.035);
        }
      }
      for (const post of posts) {
        const colourNow = light(post.node, post.axis, t), height = colourNow === 'red' ? 0.83 : colourNow === 'yellow' ? 0.76 : 0.69;
        put(signals, post.at[0], FLOOR + height, post.at[1], 0, 0.056, 0.042, 0.056, 0, 0, colourNow === 'red' ? '#ff3020' : colourNow === 'yellow' ? '#ffc21a' : '#2fe06a');
      }
      for (const [i, b] of flock.entries()) {
        const a = t * 0.11 * (b.orbit ? -1 : 1) + b.lag * 0.12 + b.orbit * 2.6, r = 9 + b.orbit * 7 + b.out;
        const x = middle[0] + Math.cos(a) * r, z = middle[1] + Math.sin(a) * r, y = 3.6 + b.orbit * 1.4 + b.up + Math.sin(t * 0.6 + i) * 0.2;
        const yaw = Math.atan2(-Math.cos(a) * (b.orbit ? -1 : 1), -Math.sin(a) * (b.orbit ? -1 : 1)), flap = Math.sin(t * b.beat + i) * 0.7;
        put(wings, x, y, z, yaw, 1.3, 1.3, 1.3, -flap);
        put(wings, x, y, z, yaw, 1.3, 1.3, -1.3, flap);
      }
      for (const mesh of batches) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
    },
    dispose() { for (const mesh of batches) { mesh.geometry !== box && mesh.geometry !== ball && mesh.geometry !== cone && mesh.geometry.dispose(); mesh.dispose(); } group.removeFromParent(); },
  };
}

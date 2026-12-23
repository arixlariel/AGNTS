// The room of the concept: two walls meeting in a corner, ceiling softboxes, and a slab with four pools sunk into it.
// The same room is rendered once into the reflection map, so the metal mirrors what is really around it.
import * as THREE from 'three/webgpu';
import { mx_noise_float, positionWorld, smoothstep, uv, vec3 } from 'three/tsl';

export const POOL_R = 1.06;
// front, left, right, back
export const POOLS = [{ x: 0, z: 1.95 }, { x: -2.55, z: 0.1 }, { x: 2.55, z: 0.1 }, { x: 0, z: -1.65 }];
const SLAB = { w: 8.6, front: 3.75, back: -3.1, h: 1.5 };

function paint(hex, { rough = 0.95, speckle = 0.05, scale = 26 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: rough, metalness: 0, envMapIntensity: 0.35 });
  const c = new THREE.Color(hex);
  m.colorNode = vec3(c.r, c.g, c.b).mul(mx_noise_float(positionWorld.mul(scale)).mul(speckle).add(1));
  return m;
}
// walls light themselves: an even studio grey that falls off towards the floor, whatever the lamps do
function wall(hex, lift) {
  const c = new THREE.Color(hex);
  const m = new THREE.MeshBasicNodeMaterial();
  const fall = smoothstep(-1.5, lift, positionWorld.y).mul(0.35).add(0.65);
  m.colorNode = vec3(c.r, c.g, c.b).mul(fall).mul(mx_noise_float(positionWorld.mul(9)).mul(0.012).add(1));
  return m;
}
function softbox(intensity) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const d = uv().sub(0.5).abs().mul(2);
  m.colorNode = vec3(intensity).mul(smoothstep(1.0, 0.93, d.x).mul(smoothstep(1.0, 0.8, d.y)).mul(0.35).add(0.65));
  return m;
}

export function buildRoom(scene, { forReflection = false } = {}) {
  // two walls meeting in a corner behind the slab; `dir` says which side of the corner each one runs to
  const corner = new THREE.Vector3(0.1, 0, -6.4);
  const side = (dir, hex, lamp) => {
    const g = new THREE.Group();
    g.position.copy(corner);
    g.rotation.y = -dir * 0.55;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(18, 14), wall(hex, 3)); // one-sided: from behind it is not there
    plane.position.set(dir * 9, 3, 0);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 0.7), softbox(forReflection ? 9 : lamp));
    panel.position.set(dir * 3.4, 3.0, 0.04);
    if (!forReflection) panel.material.side = THREE.FrontSide;
    g.add(plane, panel);
    scene.add(g);
  };
  side(-1, '#96989a', 2.2); // left wall, lit
  side(1, '#45474c', 1.6); // right wall, in shade
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), paint('#55575b'));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -SLAB.h;
  floor.receiveShadow = true;
  scene.add(floor);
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
  // what is behind the camera shows in every sphere: a dim wall with two tall strips
  const behind = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), wall('#4a4c50', 4));
  behind.position.set(0, 3, 9); behind.rotation.y = Math.PI;
  env.add(behind);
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
  const tube = new THREE.CylinderGeometry(0.07, 0.07, 9, 8);
  const flag = new THREE.PlaneGeometry(1.3, 9);
  const black = new THREE.MeshBasicNodeMaterial({ color: '#050506', side: THREE.DoubleSide });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    if (i % 2) {
      const lamp = new THREE.Mesh(tube, softbox(i % 4 === 1 ? 5 : 2.4));
      lamp.position.set(Math.sin(a) * 7.5, 2, Math.cos(a) * 7.5);
      env.add(lamp);
    } else {
      const f = new THREE.Mesh(flag, black);
      f.position.set(Math.sin(a) * 8.5, 1.5, Math.cos(a) * 8.5);
      f.lookAt(0, 1.5, 0);
      env.add(f);
    }
  }
  for (const [r, y, i] of [[7.8, 0.35, 2.2], [6, 5.2, 4]]) { // a horizon line and a ring overhead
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

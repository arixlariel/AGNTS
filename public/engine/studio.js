// The photographic studio: a procedural HDR environment for reflections, polished stone floor, lights and backdrop.
import * as THREE from 'three/webgpu';
import { cameraPosition, color, float, mix, mx_noise_float, positionWorld, reflector, smoothstep, uv, vec3 } from 'three/tsl';
import { hashBlur } from 'three/addons/tsl/display/hashBlur.js';

function softbox(scene, { w, h, pos, intensity, tint = '#ffffff', falloff = 0.55 }) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const d = uv().sub(0.5).abs().mul(2);
  const edge = smoothstep(1, 1 - falloff, d.x).mul(smoothstep(1, 1 - falloff, d.y));
  const hot = float(1).sub(uv().sub(0.5).length().mul(0.9));
  m.colorNode = color(tint).mul(intensity).mul(edge).mul(hot);
  m.transparent = true;
  m.blending = THREE.AdditiveBlending;
  m.depthWrite = false;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.position.set(...pos);
  mesh.lookAt(0, 0, 0);
  scene.add(mesh);
}

export function buildEnvironment(renderer) {
  const env = new THREE.Scene();
  const dome = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  const y = positionWorld.normalize().y;
  dome.colorNode = mix(vec3(0.004, 0.004, 0.006), vec3(0.035, 0.042, 0.058), smoothstep(-0.1, 0.9, y))
    .add(vec3(0.09, 0.1, 0.13).mul(smoothstep(0.22, 0.0, y.abs())));
  env.add(new THREE.Mesh(new THREE.SphereGeometry(30, 48, 24), dome));

  softbox(env, { w: 9, h: 4, pos: [-2, 13, 1], intensity: 4 }); // overhead key
  softbox(env, { w: 14, h: 0.7, pos: [0, 5, 13], intensity: 3.5, tint: '#dfe9ff' }); // front low strip
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + 0.31; softbox(env, { w: 0.35, h: 5, pos: [Math.sin(a) * 14, 3, Math.cos(a) * 14], intensity: 3, falloff: 0.3, tint: i % 3 ? '#b9ceff' : '#ffe0c0' }); }
  softbox(env, { w: 2.2, h: 15, pos: [-12, 5, 3], intensity: 9, tint: '#cfe4ff', falloff: 0.3 }); // left strip
  softbox(env, { w: 1.2, h: 13, pos: [11, 4, -5], intensity: 8, tint: '#ffd9b0', falloff: 0.35 }); // warm strip
  softbox(env, { w: 16, h: 0.9, pos: [0, 3.2, -14], intensity: 6, tint: '#9fc4ff' }); // horizon rim
  softbox(env, { w: 5, h: 3, pos: [7, 8, 8], intensity: 2.2 });
  softbox(env, { w: 0.5, h: 9, pos: [-6, 4, -11], intensity: 10, falloff: 0.2 });
  softbox(env, { w: 0.5, h: 9, pos: [5, 5, 12], intensity: 4, falloff: 0.2 });

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0, 0.1, 100);
  pmrem.dispose();
  return rt.texture;
}

export function buildStage(scene) {
  // Polished black stone with a real planar reflection, blurred and broken up by the grain of the stone.
  const mirror = reflector({ resolutionScale: 0.5 });
  mirror.target.rotateX(-Math.PI / 2);
  scene.add(mirror.target);
  const floorMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.34, metalness: 0.1, envMapIntensity: 0.12 });
  const p = positionWorld.xz;
  const grain = mx_noise_float(p.mul(38)).mul(0.14).add(mx_noise_float(p.mul(90)).mul(0.08));
  const vein = smoothstep(0.035, 0.0, mx_noise_float(p.mul(0.55).add(mx_noise_float(p.mul(1.7)).mul(0.6))).abs());
  floorMat.colorNode = vec3(0.011, 0.012, 0.015).mul(grain.add(1.2)).add(vec3(0.008, 0.009, 0.012).mul(vein));
  floorMat.roughnessNode = float(0.42).add(grain.mul(0.2));
  const fade = smoothstep(11, 2.5, p.length());
  const fresnel = float(1).sub(cameraPosition.sub(positionWorld).normalize().y.clamp(0, 1)).pow(3).mul(0.3).add(0.07);
  floorMat.emissiveNode = hashBlur(mirror, float(0.008), { repeats: float(14), premultipliedAlpha: false }).rgb.mul(fresnel).mul(fade);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(16, 128), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Etched calibration rings in the stone.
  const ringMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  ringMat.colorNode = color('#6f86a8').mul(0.16);
  for (const [r, w] of [[1.55, 0.006], [3.95, 0.008], [4.02, 0.003], [5.4, 0.004]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + w, 256), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.002;
    scene.add(ring);
  }
  const tickGeo = new THREE.PlaneGeometry(0.006, 1);
  tickGeo.rotateX(-Math.PI / 2);
  const ticks = new THREE.InstancedMesh(tickGeo, ringMat, 240);
  const o = new THREE.Object3D();
  for (let i = 0; i < 240; i++) {
    const a = (i / 240) * Math.PI * 2, len = i % 10 === 0 ? 0.22 : 0.07;
    o.position.set(Math.sin(a) * (4.1 + len / 2), 0.002, Math.cos(a) * (4.1 + len / 2));
    o.rotation.y = a;
    o.scale.z = len;
    o.updateMatrix();
    ticks.setMatrixAt(i, o.matrix);
  }
  scene.add(ticks);

  // Infinite backdrop: deep gradient with a faint horizon glow.
  const sky = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false });
  const ny = positionWorld.sub(cameraPosition).normalize().y;
  sky.colorNode = mix(vec3(0.016, 0.022, 0.036), vec3(0.0012, 0.0014, 0.0024), smoothstep(-0.02, 0.3, ny));
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), sky));
  scene.fog = new THREE.Fog(new THREE.Color('#090c13'), 14, 30);

  const key = new THREE.SpotLight('#fff1df', 260, 30, 0.72, 0.85, 2);
  key.position.set(-3.5, 9, 4.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 6;
  key.shadow.bias = -0.0002;
  key.shadow.normalBias = 0.015;
  key.shadow.camera.near = 3;
  key.shadow.camera.far = 20;
  scene.add(key);
  const rim = new THREE.DirectionalLight('#7fa8ff', 0.45);
  rim.position.set(5, 3, -7);
  scene.add(rim);
}

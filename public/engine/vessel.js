// One project = one electromagnet vessel: machined collar, copper windings, status LEDs, engraved name plate.
import * as THREE from 'three/webgpu';
import { atan, float, fract, mx_noise_float, positionLocal, smoothstep, time, uniform, vec3 } from 'three/tsl';
import { Ferro } from './ferro.js';
import { KIND_COLOR } from '../core/store.js';

function machinedMetal(tint, rough, aniso = 0.7) {
  const m = new THREE.MeshPhysicalNodeMaterial({ color: new THREE.Color(tint), metalness: 1, roughness: rough, anisotropy: aniso });
  // lathe marks: concentric micro grooves modulate the roughness
  const r = positionLocal.xz.length();
  m.roughnessNode = float(rough).add(mx_noise_float(vec3(r.mul(260), positionLocal.y.mul(260), 0)).mul(0.09));
  return m;
}

const lathe = (points, seg = 160) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg);

export class Vessel {
  constructor({ radius }) {
    this.radius = radius;
    this.group = new THREE.Group();
    this.color = new THREE.Color(KIND_COLOR.idle);
    this.target = new THREE.Color(KIND_COLOR.idle);
    this.black = new THREE.Color(0, 0, 0);
    const R = radius, H = 0.3; // fluid surface height
    this.surfaceY = H;

    const steel = machinedMetal('#62666f', 0.4);
    const dark = machinedMetal('#2a2d35', 0.36, 0.4);
    const copper = machinedMetal('#c77a45', 0.27);
    const add = (geo, mat, y = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y;
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };

    // foot, coil core, top collar with a chamfered lip
    add(lathe([[0, 0], [R * 1.2, 0], [R * 1.22, 0.015], [R * 1.22, 0.05], [R * 1.19, 0.066], [R * 1.05, 0.07]]), dark);
    add(lathe([[R * 1.02, 0.06], [R * 1.02, H - 0.06]]), dark);
    add(lathe([[R * 1.0, H - 0.075], [R * 1.17, H - 0.07], [R * 1.19, H - 0.055], [R * 1.19, H + 0.035], [R * 1.16, H + 0.064], [R * 1.085, H + 0.075], [R * 1.035, H + 0.06], [R * 1.005, H + 0.03], [R * 1.0, H - 0.02], [R * 0.99, H - 0.09]]), steel);
    const wire = new THREE.TorusGeometry(R * 1.07, 0.017, 10, 160);
    wire.rotateX(Math.PI / 2);
    for (let i = 0; i < 5; i++) add(wire, copper, 0.083 + i * 0.033);

    // knurled grip teeth on the collar
    const teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.011, 0.055, 0.02), steel, 180);
    const o = new THREE.Object3D();
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * Math.PI * 2;
      o.position.set(Math.sin(a) * R * 1.192, H - 0.02, Math.cos(a) * R * 1.192);
      o.rotation.set(0, a, 0.5);
      o.updateMatrix();
      teeth.setMatrixAt(i, o.matrix);
    }
    this.group.add(teeth);

    // clamps with hex bolts
    const clamp = new THREE.BoxGeometry(0.1, H - 0.02, 0.07);
    const bolt = new THREE.CylinderGeometry(0.024, 0.024, 0.03, 6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.52;
      const c = add(clamp, dark, (H - 0.02) / 2);
      c.position.x = Math.sin(a) * R * 1.19; c.position.z = Math.cos(a) * R * 1.19; c.rotation.y = a;
      const b = add(bolt, steel, H + 0.012);
      b.position.x = c.position.x; b.position.z = c.position.z;
    }

    // status light ring, segmented, with a travelling comet
    this.uColor = uniform(this.color);
    this.uPower = uniform(1);
    this.uSpeed = uniform(0.1);
    const led = new THREE.MeshBasicNodeMaterial();
    const ang = atan(positionLocal.z, positionLocal.x).div(Math.PI * 2);
    const seg = smoothstep(0.08, 0.14, fract(ang.mul(48))).mul(smoothstep(0.92, 0.86, fract(ang.mul(48))));
    const comet = fract(ang.sub(time.mul(this.uSpeed))).pow(5).mul(2.6).add(0.45);
    led.colorNode = this.uColor.mul(this.uPower).mul(seg).mul(comet);
    const ledGeo = new THREE.TorusGeometry(R * 1.225, 0.008, 8, 384);
    ledGeo.rotateX(Math.PI / 2);
    const ledMesh = new THREE.Mesh(ledGeo, led);
    ledMesh.position.y = 0.062;
    this.group.add(ledMesh);
    const inner = new THREE.TorusGeometry(R * 1.0, 0.0045, 6, 256);
    inner.rotateX(Math.PI / 2);
    const innerMat = new THREE.MeshBasicNodeMaterial();
    innerMat.colorNode = this.uColor.mul(this.uPower.mul(1.6));
    const innerMesh = new THREE.Mesh(inner, innerMat);
    innerMesh.position.y = H + 0.034;
    this.group.add(innerMesh);

    this.light = new THREE.PointLight(this.color, 1, R * 4.5, 2);
    this.light.position.y = H + 0.75;
    this.group.add(this.light);

    this.ferro = new Ferro({ radius: R * 0.992, segments: R > 1 ? 270 : 180 });
    this.ferro.mesh.position.y = H;
    this.group.add(this.ferro.mesh);

    // fault: crimson obsidian crystals push up through the fluid around the rim
    const glass = new THREE.MeshPhysicalNodeMaterial({ color: new THREE.Color('#5a0914'), emissive: new THREE.Color('#2a0207'), metalness: 0.75, roughness: 0.09, clearcoat: 1, flatShading: true });
    this.shards = new THREE.InstancedMesh(new THREE.ConeGeometry(0.075, 0.5, 5), glass, 14);
    this.shards.castShadow = true;
    for (let i = 0; i < 14; i++) {
      const a = i * 2.399, d = R * (0.8 + ((i * 7) % 5) * 0.035), size = 0.95 + ((i * 11) % 7) * 0.15;
      o.position.set(Math.sin(a) * d, 0.2 * size * R, Math.cos(a) * d);
      o.rotation.set(Math.cos(a) * 0.38, a, -Math.sin(a) * 0.38); // lean outwards
      o.scale.setScalar(size * R);
      o.updateMatrix();
      this.shards.setMatrixAt(i, o.matrix);
    }
    this.shards.position.y = H - 0.05;
    this.shards.scale.y = 0.001;
    this.shards.visible = false;
    this.group.add(this.shards);

    // engraved name plate on the floor
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024; this.canvas.height = 192;
    this.canvas.getContext('2d'); // a canvas without a context cannot be uploaded as a texture
    this.plateTex = new THREE.CanvasTexture(this.canvas);
    this.plateTex.colorSpace = THREE.SRGBColorSpace;
    this.plateTex.anisotropy = 8;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.7, R * 1.7 * 0.1875), new THREE.MeshBasicNodeMaterial({ map: this.plateTex, transparent: true, depthWrite: false }));
    plate.rotation.x = -Math.PI / 2;
    plate.position.set(0, 0.006, R * 1.46);
    this.group.add(plate);

    this.hit = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.2, R * 1.2, H + 0.1, 32), new THREE.MeshBasicNodeMaterial());
    this.hit.visible = false;
    this.hit.position.y = (H + 0.1) / 2;
    this.group.add(this.hit);
    this.plateText = '';
  }

  plate(title, sub) {
    const key = `${title}|${sub}|${this.target.getHexString()}`;
    if (key === this.plateText) return;
    this.plateText = key;
    const c = this.canvas.getContext('2d');
    c.clearRect(0, 0, 1024, 192);
    c.textAlign = 'center';
    c.fillStyle = 'rgba(232,238,250,0.92)';
    c.font = '600 72px ui-monospace, Menlo, monospace';
    c.letterSpacing = '12px';
    c.fillText(title.toUpperCase().slice(0, 18), 512, 88);
    c.font = '400 38px ui-monospace, Menlo, monospace';
    c.letterSpacing = '8px';
    c.fillStyle = `#${this.target.getHexString()}`;
    c.fillText(sub.toUpperCase(), 512, 152);
    this.plateTex.needsUpdate = true;
  }

  setKind(kind) {
    this.kind = kind;
    this.target.set(KIND_COLOR[kind]);
    this.ferro.setKind(kind);
  }

  update(dt, t, selected) {
    this.color.lerp(this.target, 1 - Math.exp(-3 * dt));
    const alarm = this.kind === 'fault' ? 0.6 + 0.4 * Math.sin(t * 9) : this.kind === 'waiting' ? 0.55 + 0.45 * Math.sin(t * 3) : 1;
    const level = this.kind === 'idle' ? 0.35 : 1.15;
    this.uPower.value = level * alarm * (selected ? 1.9 : 1) + this.ferro.boost;
    this.uSpeed.value = this.kind === 'working' ? 0.45 : this.kind === 'fault' ? 1.2 : 0.08;
    this.light.color.copy(this.color);
    this.light.intensity = (this.kind === 'idle' ? 0.25 : 1.5) * alarm + this.ferro.boost * 1.5 + (selected ? 0.8 : 0);
    const grown = this.shards.scale.y + ((this.kind === 'fault' ? 1 : 0) - this.shards.scale.y) * (1 - Math.exp(-2.2 * dt));
    this.shards.scale.y = Math.max(0.001, grown);
    this.shards.visible = grown > 0.02;
    this.ferro.update(dt, t, this.kind === 'idle' ? this.black : this.color);
  }
}

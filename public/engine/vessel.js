// One project = one pool sunk into the slab: a thin chrome rim, a steel dish and the liquid in it.
import * as THREE from 'three/webgpu';
import { Ferro } from './ferro.js';
import { POOL_R } from './studio.js';

const lathe = (points, mat, seg = 160) => new THREE.Mesh(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg), mat);

export class Vessel {
  constructor() {
    const R = POOL_R;
    this.radius = R;
    this.surfaceY = -0.07;
    this.group = new THREE.Group();
    this.kind = 'done';

    const chrome = new THREE.MeshPhysicalNodeMaterial({ color: '#ffffff', metalness: 1, roughness: 0.07, envMapIntensity: 1.45 });
    const steel = new THREE.MeshPhysicalNodeMaterial({ color: '#55585d', metalness: 1, roughness: 0.2, side: THREE.DoubleSide });
    // round in section, so it always carries one hard highlight
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R * 1.072, R * 0.062, 24, 200), chrome);
    rim.rotation.x = Math.PI / 2;
    rim.scale.z = 0.62; // flattened: the torus lies flat, so its own z is our height
    rim.position.y = 0.004;
    const dish = lathe([[0, -0.32], [R * 0.9, -0.3], [R * 0.985, -0.08]], steel);
    rim.receiveShadow = rim.castShadow = true;
    this.group.add(rim, dish);

    this.ferro = new Ferro({ radius: R * 0.985, segments: 280 });
    this.ferro.mesh.position.y = this.surfaceY;
    this.group.add(this.ferro.mesh);

    // fault: crimson obsidian breaks up through the liquid
    const glass = new THREE.MeshPhysicalNodeMaterial({ color: '#30333a', emissive: '#050506', metalness: 0.7, roughness: 0.04, clearcoat: 1, envMapIntensity: 2, flatShading: true });
    const count = 46;
    this.shards = new THREE.InstancedMesh(new THREE.ConeGeometry(0.11, 0.5, 5), glass, count);
    this.shards.castShadow = true;
    const o = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = i * 2.399, d = R * 0.84 * Math.sqrt((i + 0.6) / count);
      const size = (0.55 + ((i * 11) % 7) * 0.17) * (1.25 - d * 0.55);
      o.position.set(Math.sin(a) * d, 0.17 * size, Math.cos(a) * d);
      o.rotation.set(Math.cos(a) * 0.55 * d, a * 3, -Math.sin(a) * 0.55 * d); // the outer ones lean out
      o.scale.set(size, size * (0.8 + ((i * 5) % 4) * 0.18), size);
      o.updateMatrix();
      this.shards.setMatrixAt(i, o.matrix);
    }
    this.shards.position.y = this.surfaceY - 0.04;
    this.shards.scale.y = 0.001;
    this.shards.visible = false;
    this.group.add(this.shards);

    this.hit = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.1, R * 1.1, 0.4, 32), new THREE.MeshBasicNodeMaterial());
    this.hit.visible = false;
    this.group.add(this.hit);
  }

  setKind(kind) {
    this.kind = kind;
    this.ferro.setKind(kind);
  }

  update(dt, t) {
    const grown = this.shards.scale.y + ((this.kind === 'fault' || this.kind === 'quota' ? 1 : 0) - this.shards.scale.y) * (1 - Math.exp(-2.2 * dt));
    this.shards.scale.y = Math.max(0.001, grown);
    this.shards.visible = grown > 0.02;
    this.ferro.update(dt, t);
  }
}

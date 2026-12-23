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

    this.hit = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.1, R * 1.1, 0.4, 32), new THREE.MeshBasicNodeMaterial());
    this.hit.visible = false;
    this.group.add(this.hit);
  }

  setKind(kind) {
    this.kind = kind;
    this.ferro.setKind(kind);
  }

  update(dt, t) {
    this.ferro.update(dt, t);
  }
}

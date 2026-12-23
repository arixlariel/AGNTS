// Falling mercury beads, splash crowns, status sparks and drifting studio dust.
import * as THREE from 'three/webgpu';

const POOL = 700;

export function createParticles(scene, envTex) {
  const o = new THREE.Object3D();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  function pool(material, size) {
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(size, 2), material, POOL);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    const items = Array.from({ length: POOL }, (_, i) => { mesh.setMatrixAt(i, zero); return { i, life: 0, delay: 0, p: new THREE.Vector3(), v: new THREE.Vector3() }; });
    let head = 0;
    scene.add(mesh);
    return { mesh, items, next: () => items[(head = (head + 1) % POOL)] };
  }

  const beads = pool(new THREE.MeshPhysicalNodeMaterial({ color: '#d9dde6', metalness: 1, roughness: 0.05, envMap: envTex }), 0.019);
  const sparks = pool(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffffff' }), 0.009);
  const white = new THREE.Color('#ffffff');
  for (let i = 0; i < POOL; i++) sparks.mesh.setColorAt(i, white);
  const col = new THREE.Color();

  function drop(from, slot, delay = 0) {
    const b = beads.next();
    b.p.copy(from);
    b.p.y -= 0.08;
    b.v.set((Math.random() - 0.5) * 0.35, -0.1, (Math.random() - 0.5) * 0.35);
    b.life = 3; b.delay = delay; b.slot = slot; b.scale = 0.7 + Math.random() * 0.8; b.crown = false;
  }
  function burst(at, n, hex) {
    col.set(hex).multiplyScalar(3.5);
    for (let k = 0; k < n; k++) {
      const s = sparks.next();
      s.p.copy(at);
      const a = Math.random() * Math.PI * 2, sp = 0.3 + Math.random() * 1.3;
      s.v.set(Math.cos(a) * sp * 0.6, 0.4 + Math.random() * 1.5, Math.sin(a) * sp * 0.6);
      s.life = 0.5 + Math.random() * 0.7;
      sparks.mesh.setColorAt(s.i, col);
    }
    sparks.mesh.instanceColor.needsUpdate = true;
  }

  function stepPool(P, dt, gravity, onMove) {
    for (const it of P.items) {
      if (it.life <= 0) continue;
      if (it.delay > 0) { it.delay -= dt; continue; }
      it.life -= dt;
      it.v.y -= gravity * dt;
      it.p.addScaledVector(it.v, dt);
      onMove?.(it);
      if (it.life <= 0) { P.mesh.setMatrixAt(it.i, zero); continue; }
      o.position.copy(it.p);
      const stretch = 1 + Math.min(1.6, Math.abs(it.v.y) * 0.42);
      const s = (it.scale || 1) * Math.min(1, it.life * 4);
      o.scale.set(s / Math.sqrt(stretch), s * stretch, s / Math.sqrt(stretch));
      o.updateMatrix();
      P.mesh.setMatrixAt(it.i, o.matrix);
    }
    P.mesh.instanceMatrix.needsUpdate = true;
  }

  const land = (b) => {
    const slot = b.slot;
    if (!slot || b.v.y > 0) return;
    const x = (b.p.x - slot.x) / slot.r, z = (b.p.z - slot.z) / slot.r;
    const inside = x * x + z * z < 0.95;
    if (b.p.y > (inside ? slot.vessel.surfaceY + 0.03 : 0.02)) return;
    b.life = 0;
    if (!inside || b.crown) return;
    slot.vessel.ferro.splash(x, z, 1.1 * b.scale);
    for (let k = 0; k < 4; k++) {
      const c = beads.next();
      if (c === b) continue;
      const a = Math.random() * Math.PI * 2;
      c.p.copy(b.p); c.p.y += 0.02;
      c.v.set(Math.cos(a) * 0.35, 0.6 + Math.random() * 0.5, Math.sin(a) * 0.35);
      c.life = 1.2; c.delay = 0; c.slot = slot; c.scale = 0.28 + Math.random() * 0.25; c.crown = true;
    }
  };

  // dust motes hanging in the key light
  const dustMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#8fa4c8', opacity: 0.22 });
  const dust = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.0035, 0), dustMat, 420);
  for (let i = 0; i < 420; i++) {
    o.position.set((Math.random() - 0.5) * 14, Math.random() * 5, (Math.random() - 0.5) * 12);
    o.scale.setScalar(0.3 + Math.random() ** 3 * 2);
    o.updateMatrix();
    dust.setMatrixAt(i, o.matrix);
  }
  scene.add(dust);

  return {
    drop,
    burst,
    update(dt, t) {
      stepPool(beads, dt, 3.2, land);
      stepPool(sparks, dt, 2.4);
      dust.position.set(Math.sin(t * 0.05) * 0.3, Math.sin(t * 0.11) * 0.12, Math.cos(t * 0.04) * 0.3);
    },
  };
}

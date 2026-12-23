// Falling mercury beads and the little crowns they raise where they land.
import * as THREE from 'three/webgpu';

const POOL = 500;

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
  function drop(from, slot, delay = 0) {
    const b = beads.next();
    b.p.copy(from);
    b.p.y -= 0.08;
    b.v.set((Math.random() - 0.5) * 0.35, -0.1, (Math.random() - 0.5) * 0.35);
    b.life = 3; b.delay = delay; b.slot = slot; b.scale = 0.7 + Math.random() * 0.8; b.crown = false;
  }
  function stepPool(P, dt, gravity, onMove) {
    let moved = false;
    for (const it of P.items) {
      if (it.life <= 0) continue;
      moved = true;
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
    if (moved) P.mesh.instanceMatrix.needsUpdate = true;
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

  return { drop, update: (dt) => stepPool(beads, dt, 3.2, land) };
}

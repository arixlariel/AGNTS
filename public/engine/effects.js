// Reactive hardware around the vessels: floor conduits, field-line streams, fault arcs, approval gimbals, magnet wand.
import * as THREE from 'three/webgpu';
import { float, fract, smoothstep, uniform, uv } from 'three/tsl';

const additive = (extra = {}) => new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...extra });

// Cables on the stone from the central vessel to each satellite; packets of light travel along them on every event.
export function createConduits(scene, slots) {
  const hub = slots[0];
  return slots.slice(1).map((s) => {
    const a = new THREE.Vector3(hub.x, 0.02, hub.z), b = new THREE.Vector3(s.x, 0.02, s.z);
    const dir = b.clone().sub(a).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    a.addScaledVector(dir, hub.r * 1.2);
    b.addScaledVector(dir, -s.r * 1.2);
    const mid = a.clone().lerp(b, 0.5).addScaledVector(side, 0.22);
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);

    const jacket = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.022, 10), new THREE.MeshPhysicalNodeMaterial({ color: '#15171d', metalness: 0.9, roughness: 0.3 }));
    jacket.receiveShadow = true;
    scene.add(jacket);

    const color = uniform(new THREE.Color('#58e1ff'));
    const flow = uniform(0), power = uniform(0.2), burst = uniform(0);
    const m = additive();
    const packets = fract(uv().x.mul(5).sub(flow)).pow(14);
    const surge = smoothstep(0.16, 0.0, uv().x.sub(burst).abs()).mul(smoothstep(0, 0.05, burst)).mul(smoothstep(1.1, 0.9, burst));
    m.colorNode = color.mul(packets.mul(power).mul(2.2).add(surge.mul(5)).add(float(0.015)));
    const glow = new THREE.Mesh(new THREE.TubeGeometry(curve, 128, 0.027, 8), m);
    scene.add(glow);

    let pending = -1;
    return {
      slot: s,
      fire() { pending = 0; },
      update(dt) {
        const kind = s.project ? s.project.kind : 'idle';
        const speed = kind === 'working' ? 0.9 : kind === 'fault' ? 2.4 : kind === 'waiting' ? 0 : 0.15;
        flow.value = (flow.value + dt * speed) % 1000;
        power.value = kind === 'idle' ? 0.05 : kind === 'waiting' ? 0.25 : 0.6;
        color.value.copy(s.vessel.color);
        if (pending >= 0) { pending += dt * 1.6; burst.value = pending; if (pending > 1.15) { pending = -1; burst.value = 0; } }
      },
    };
  });
}

// Motes riding dipole field lines from the collar up to the core droplet: visible magnetic field over busy vessels.
export function createFieldStreams(scene, slots) {
  const PER = 260;
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.0065, 0), additive(), PER * slots.length);
  mesh.frustumCulled = false;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const col = new THREE.Color();
  for (let i = 0; i < PER * slots.length; i++) { mesh.setMatrixAt(i, zero); mesh.setColorAt(i, col); }
  const seeds = Array.from({ length: PER }, (_, i) => ({ line: i % 18, u: Math.random(), off: Math.random() * 0.03 }));
  const strength = slots.map(() => 0);
  const o = new THREE.Object3D(), ahead = new THREE.Vector3();
  scene.add(mesh);

  function point(s, seed, u, t, out) {
    const a = (seed.line / 18) * Math.PI * 2 + t * 0.06 + seed.off * 3;
    const theta = u * Math.PI * 0.5;
    const radius = s.r * (1.05 * Math.cos(theta) + 0.06) + Math.sin(u * Math.PI) * s.r * 0.22;
    out.set(s.x + Math.cos(a) * radius, 0.38 + Math.sin(theta) * 0.84 + seed.off, s.z + Math.sin(a) * radius);
  }

  return {
    update(dt, t) {
      for (let v = 0; v < slots.length; v++) {
        const s = slots[v];
        const kind = s.project?.kind || 'idle';
        const want = kind === 'working' ? 1 : kind === 'fault' ? 0.9 : kind === 'context' ? 0.5 : kind === 'waiting' ? 0.25 : 0;
        strength[v] += (want + s.vessel.ferro.boost - strength[v]) * (1 - Math.exp(-2 * dt));
        const speed = kind === 'fault' ? 0.75 : kind === 'working' ? 0.32 : 0.1;
        for (let i = 0; i < PER; i++) {
          const k = v * PER + i, seed = seeds[i];
          if (strength[v] < 0.03) { mesh.setMatrixAt(k, zero); continue; }
          const u = (seed.u + t * speed) % 1;
          point(s, seed, u, t, o.position);
          point(s, seed, Math.min(1, u + 0.02), t, ahead);
          o.lookAt(ahead);
          const fade = Math.sin(u * Math.PI);
          const size = fade * Math.min(1, strength[v]);
          o.scale.set(size * 0.7, size * 0.7, size * 5);
          o.updateMatrix();
          mesh.setMatrixAt(k, o.matrix);
          mesh.setColorAt(k, col.copy(s.vessel.color).multiplyScalar(0.9 * fade * strength[v]));
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    },
  };
}

// Jagged electric arcs on faulted vessels, re-struck several times a second.
export function createArcs(scene, slots) {
  const SEG = 14, ARCS = 3, total = slots.length * ARCS * SEG;
  const geo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
  geo.translate(0, 0.5, 0);
  geo.rotateX(Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, additive({ color: new THREE.Color(5, 0.9, 1.4) }), total);
  mesh.frustumCulled = false;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < total; i++) mesh.setMatrixAt(i, zero);
  scene.add(mesh);
  const o = new THREE.Object3D(), from = new THREE.Vector3(), to = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
  let clock = 0;

  return {
    update(dt) {
      clock += dt;
      if (clock < 0.06) return;
      clock = 0;
      let k = 0;
      for (const s of slots) {
        const faulty = s.project?.kind === 'fault';
        const agents = faulty ? [...s.agents.values()].filter((a) => a.kind === 'fault') : [];
        for (let n = 0; n < ARCS; n++) {
          const strike = faulty && Math.random() < 0.45;
          const ang = Math.random() * Math.PI * 2;
          from.set(s.x + Math.cos(ang) * s.r * 1.08, 0.38, s.z + Math.sin(ang) * s.r * 1.08);
          const target = agents[n % Math.max(1, agents.length)];
          if (target) to.copy(target.pos);
          else to.set(s.x + (Math.random() - 0.5) * s.r, 0.5 + Math.random() * 0.4, s.z + (Math.random() - 0.5) * s.r);
          p.copy(from);
          for (let i = 1; i <= SEG; i++, k++) {
            if (!strike) { mesh.setMatrixAt(k, zero); continue; }
            const u = i / SEG, jag = Math.sin(u * Math.PI) * 0.13;
            q.lerpVectors(from, to, u);
            q.x += (Math.random() - 0.5) * jag; q.y += (Math.random() - 0.5) * jag + Math.sin(u * Math.PI) * 0.2; q.z += (Math.random() - 0.5) * jag;
            o.position.copy(p);
            o.lookAt(q);
            const w = 0.0045 * (1 - u * 0.6);
            o.scale.set(w, w, p.distanceTo(q));
            o.updateMatrix();
            mesh.setMatrixAt(k, o.matrix);
            p.copy(q);
          }
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// Three counter-rotating rings around a droplet that is waiting for a human.
export function createGimbals(scene) {
  const mat = additive({ color: new THREE.Color(3.2, 0.9, 0.25) });
  const ring = (r, w, arc) => new THREE.Mesh(new THREE.TorusGeometry(r, w, 6, 96, arc), mat);
  const pool = Array.from({ length: 6 }, () => {
    const g = new THREE.Group();
    g.add(ring(1.7, 0.028, Math.PI * 1.6), ring(2.1, 0.018, Math.PI * 2), ring(2.55, 0.035, Math.PI * 0.5));
    g.visible = false;
    scene.add(g);
    return g;
  });
  return {
    update(dt, t, slots) {
      let n = 0;
      for (const s of slots) {
        for (const a of s.agents.values()) {
          if (a.kind !== 'waiting' || n >= pool.length) continue;
          const g = pool[n++];
          g.visible = true;
          g.position.copy(a.pos);
          g.scale.setScalar(a.radius * (1 + 0.06 * Math.sin(t * 4)));
          g.children[0].rotation.set(t * 1.3, t * 0.4, 0);
          g.children[1].rotation.set(0.4, t * 0.9, t * 0.6);
          g.children[2].rotation.set(Math.PI / 2, 0, -t * 2.2);
        }
      }
      for (; n < pool.length; n++) pool[n].visible = false;
    },
  };
}

// The pointer is a magnet: a small reticle hovers over the fluid it is pulling.
export function createWand(scene) {
  const mat = additive({ color: new THREE.Color(1.4, 1.8, 2.4) });
  const g = new THREE.Group();
  for (const [r, w, arc] of [[0.09, 0.004, Math.PI * 2], [0.14, 0.003, Math.PI * 0.6], [0.14, 0.003, Math.PI * 0.6]]) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, w, 6, 64, arc), mat);
    m.rotation.x = Math.PI / 2;
    g.add(m);
  }
  g.visible = false;
  scene.add(g);
  return {
    show(x, z, y) { g.visible = true; g.position.set(x, y, z); },
    hide() { g.visible = false; },
    update(t) { g.children[1].rotation.z = t * 3; g.children[2].rotation.z = t * 3 + Math.PI; },
  };
}

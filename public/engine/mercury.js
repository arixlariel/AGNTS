// Agents as liquid mercury: one raymarched metaball cluster per project, joined by pinching filaments.
import * as THREE from 'three/webgpu';
import {
  Break, Discard, Fn, If, Loop, cameraFar, cameraNear, cameraPosition, cameraViewMatrix, dot, float, int, length,
  max, min, mix, normalize, pmremTexture, positionWorld, reflect, smoothstep, sin, time, uniform, uniformArray, vec2, vec3, vec4,
  viewZToPerspectiveDepth,
} from 'three/tsl';

export const MAX_BLOBS = 9; // index 0 is the project core

export function createCluster(envTex, halfExtent, uPrism) {
  const blobs = Array.from({ length: MAX_BLOBS }, () => new THREE.Vector4(0, -50, 0, 0));
  const tints = Array.from({ length: MAX_BLOBS }, () => new THREE.Color(0, 0, 0));
  const uBlobs = uniformArray(blobs);
  const uTints = uniformArray(tints, 'color');
  const spikes = new Array(MAX_BLOBS).fill(0);
  const uSpikes = uniformArray(spikes, 'float');
  const uCount = uniform(1, 'int');
  const uCenter = uniform(new THREE.Vector3());
  const uHalf = uniform(halfExtent);

  const smin = (a, b, k) => {
    const h = max(float(k).sub(a.sub(b).abs()), 0).div(k);
    return min(a, b).sub(h.mul(h).mul(h).mul(k).div(6));
  };

  const map = Fn(([p]) => {
    const core = uBlobs.element(0);
    const d = length(p.sub(core.xyz)).sub(core.w).toVar();
    Loop({ start: int(1), end: uCount, type: 'int', condition: '<' }, ({ i }) => {
      const b = uBlobs.element(i);
      const rel = p.sub(b.xyz);
      const wob = sin(rel.y.mul(38).add(time.mul(5)).add(float(i))).mul(sin(rel.x.mul(31).sub(time.mul(4)))).mul(0.0028);
      // Rosensweig bristles: peaks on the twelve icosahedron axes, slowly tumbling
      const dist = length(rel);
      const turn = time.mul(0.7).add(float(i));
      const c = turn.cos(), s = turn.sin();
      const n = vec3(rel.x.mul(c).sub(rel.z.mul(s)), rel.y, rel.x.mul(s).add(rel.z.mul(c))).div(max(dist, 0.0001)).abs();
      const axis = max(max(dot(n, vec3(0, 0.526, 0.851)), dot(n, vec3(0.526, 0.851, 0))), dot(n, vec3(0.851, 0, 0.526)));
      const peak = axis.pow(30).mul(uSpikes.element(i));
      d.assign(smin(d, dist.sub(b.w).sub(peak).add(wob).mul(0.8), 0.09));
      // filament to the core, thinning in the middle and carrying travelling beads
      const ba = core.xyz.sub(b.xyz);
      const h = dot(rel, ba).div(max(dot(ba, ba), 0.0001)).clamp(0, 1);
      const neck = float(1).sub(h.mul(float(1).sub(h)).mul(3.2));
      const bead = sin(h.mul(34).sub(time.mul(6)).add(float(i).mul(2))).mul(0.5).add(0.5).pow(6).mul(0.011);
      const r = neck.mul(0.022).add(0.005).add(bead);
      d.assign(smin(d, length(rel.sub(ba.mul(h))).sub(r), 0.075));
    });
    return d;
  });

  const march = Fn(() => {
    const ro = cameraPosition;
    const rd = normalize(positionWorld.sub(cameraPosition));
    const inv = vec3(1).div(rd);
    const t0 = uCenter.sub(uHalf).sub(ro).mul(inv);
    const t1 = uCenter.add(uHalf).sub(ro).mul(inv);
    const tn = min(t0, t1), tf = max(t0, t1);
    const tEnter = max(max(tn.x, tn.y), max(tn.z, 0));
    const tExit = min(tf.x, min(tf.y, tf.z));
    const t = tEnter.toVar();
    const hit = float(-1).toVar();
    Loop(96, () => {
      const d = map(ro.add(rd.mul(t)));
      If(d.lessThan(0.0012), () => { hit.assign(t); Break(); });
      t.addAssign(d.mul(0.85));
      If(t.greaterThan(tExit), () => { Break(); });
    });
    return hit;
  });

  const tHit = march();

  const shade = Fn(() => {
    If(tHit.lessThan(0), () => { Discard(); });
    const rd = normalize(positionWorld.sub(cameraPosition));
    const p = cameraPosition.add(rd.mul(tHit));
    const e = vec2(1, -1).mul(0.0016);
    const n = normalize(
      e.xyy.mul(map(p.add(e.xyy))).add(e.yyx.mul(map(p.add(e.yyx))))
        .add(e.yxy.mul(map(p.add(e.yxy)))).add(e.xxx.mul(map(p.add(e.xxx)))),
    );
    // inverse-distance blend of the status tints of nearby blobs
    const tint = vec3(0).toVar();
    const wsum = float(0.0001).toVar();
    Loop({ start: int(0), end: uCount, type: 'int', condition: '<' }, ({ i }) => {
      const b = uBlobs.element(i);
      const w = float(1).div(max(length(p.sub(b.xyz)).sub(b.w), 0.004).pow(2));
      tint.addAssign(uTints.element(i).mul(w));
      wsum.addAssign(w);
    });
    tint.divAssign(wsum);
    const nv = max(dot(n, rd.negate()), 0);
    const fres = float(1).sub(nv).pow(3);
    const refl = reflect(rd, n);
    const env = pmremTexture(envTex, refl, float(0.015)).rgb;
    const metal = mix(vec3(0.62, 0.64, 0.68), vec3(1), fres);
    // the floor and vessels bounce darkness from below
    const ground = smoothstep(-0.75, 0.05, refl.y).mul(0.82).add(0.18);
    const inner = tint.mul(fres.mul(1.1).add(smoothstep(0.55, 1.0, nv).mul(0.04)));
    // thin-film oil sheen on the skin, driven by the prism knob
    const film = vec3(0, 0.33, 0.67).add(fres.mul(1.7)).add(n.y.mul(0.35)).mul(Math.PI * 2).cos().mul(0.5).add(0.5);
    const skin = mix(vec3(1), film.mul(1.7), uPrism.sub(0.6).mul(0.55).clamp(0, 0.9).mul(fres.add(0.25).min(1)));
    return vec4(env.mul(metal).mul(ground).mul(skin).add(inner), 1);
  });

  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false });
  mat.colorNode = shade();
  mat.depthNode = Fn(() => {
    const rd = normalize(positionWorld.sub(cameraPosition));
    const p = cameraPosition.add(rd.mul(tHit));
    const viewZ = cameraViewMatrix.mul(vec4(p, 1)).z;
    return viewZToPerspectiveDepth(viewZ, cameraNear, cameraFar);
  })();

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(halfExtent.x * 2, halfExtent.y * 2, halfExtent.z * 2), mat);
  return { mesh, blobs, tints, spikes, count: uCount, center: uCenter };
}

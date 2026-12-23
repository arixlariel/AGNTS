// Agents as one floating molecule of liquid metal: a raymarched sphere per agent, joined by drawn-out filaments.
import * as THREE from 'three/webgpu';
import {
  Break, Discard, Fn, If, Loop, cameraFar, cameraNear, cameraPosition, cameraViewMatrix, dot, float, int, length,
  max, min, mix, normalize, pmremTexture, positionWorld, reflect, sin, time, uniform, uniformArray, vec2, vec3, vec4,
  viewZToPerspectiveDepth,
} from 'three/tsl';

export const MAX_BLOBS = 9;
export const MAX_LINKS = 9;

export function createCluster(envTex, centre, halfExtent, uPrism) {
  const blobs = Array.from({ length: MAX_BLOBS }, () => new THREE.Vector4(0, -50, 0, 0));
  const tints = Array.from({ length: MAX_BLOBS }, () => new THREE.Color(1, 1, 1));
  const ends = Array.from({ length: MAX_LINKS * 2 }, () => new THREE.Vector4(0, -50, 0, 0));
  const uBlobs = uniformArray(blobs);
  const uTints = uniformArray(tints, 'color');
  const uEnds = uniformArray(ends);
  const spikes = new Array(MAX_BLOBS).fill(0);
  const uSpikes = uniformArray(spikes, 'float');
  const film = new Array(MAX_BLOBS).fill(0);
  const uFilm = uniformArray(film, 'float');
  const uLinks = uniform(0, 'int');
  const uCenter = uniform(centre.clone());
  const uHalf = uniform(halfExtent);

  const smin = (a, b, k) => {
    const h = max(float(k).sub(a.sub(b).abs()), 0).div(k);
    return min(a, b).sub(h.mul(h).mul(h).mul(k).div(6));
  };

  const map = Fn(([p]) => {
    const d = float(10).toVar();
    // empty seats have radius zero and sit far below the floor
    Loop({ start: int(0), end: int(MAX_BLOBS), type: 'int', condition: '<' }, ({ i }) => {
      const b = uBlobs.element(i);
      const rel = p.sub(b.xyz);
      const wob = sin(rel.y.mul(30).add(time.mul(4)).add(float(i))).mul(sin(rel.x.mul(24).sub(time.mul(3)))).mul(0.002);
      // Rosensweig bristles: peaks on the twelve icosahedron axes, slowly tumbling
      const dist = length(rel);
      const turn = time.mul(0.7).add(float(i));
      const c = turn.cos(), s = turn.sin();
      const n = vec3(rel.x.mul(c).sub(rel.z.mul(s)), rel.y, rel.x.mul(s).add(rel.z.mul(c))).div(max(dist, 0.0001)).abs();
      const axis = max(max(dot(n, vec3(0, 0.526, 0.851)), dot(n, vec3(0.526, 0.851, 0))), dot(n, vec3(0.851, 0, 0.526)));
      const peak = axis.pow(30).mul(uSpikes.element(i));
      d.assign(smin(d, dist.sub(b.w).sub(peak).add(wob).mul(0.8), 0.05));
    });
    // filaments, thinner in the middle, flaring into the spheres they join
    Loop({ start: int(0), end: uLinks, type: 'int', condition: '<' }, ({ i }) => {
      const a = uEnds.element(i.mul(2)), z = uEnds.element(i.mul(2).add(1));
      const rel = p.sub(a.xyz), ba = z.xyz.sub(a.xyz);
      const h = dot(rel, ba).div(max(dot(ba, ba), 0.0001)).clamp(0, 1);
      const neck = float(1).sub(h.mul(float(1).sub(h)).mul(2.4));
      const bead = sin(h.mul(30).sub(time.mul(5)).add(float(i).mul(2))).mul(0.5).add(0.5).pow(8).mul(0.009);
      const r = neck.mul(0.04).add(bead);
      d.assign(smin(d, length(rel.sub(ba.mul(h))).sub(r).mul(0.9), 0.13));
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
    Loop(110, () => {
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
    // inverse-distance blend of what each nearby sphere is made of
    const tint = vec3(0).toVar();
    const oil = float(0).toVar();
    const wsum = float(0.0001).toVar();
    Loop({ start: int(0), end: int(MAX_BLOBS), type: 'int', condition: '<' }, ({ i }) => {
      const b = uBlobs.element(i);
      const w = float(1).div(max(length(p.sub(b.xyz)).sub(b.w), 0.004).pow(2));
      tint.addAssign(uTints.element(i).mul(w));
      oil.addAssign(uFilm.element(i).mul(w));
      wsum.addAssign(w);
    });
    tint.divAssign(wsum);
    oil.divAssign(wsum);
    const nv = max(dot(n, rd.negate()), 0);
    const fres = float(1).sub(nv).pow(3);
    const env = pmremTexture(envTex, reflect(rd, n), float(0.02)).rgb.mul(1.35).add(0.015);
    const metal = mix(tint.mul(0.82), vec3(1), fres.mul(0.7));
    // thin film: full colour on an agent whose context is filling up, a hint of it everywhere with the prism knob
    const sheen = vec3(0, 0.33, 0.67).add(fres.mul(1.4)).add(n.y.mul(0.55)).add(n.x.mul(0.25)).mul(Math.PI * 2).cos().mul(0.5).add(0.55);
    const amount = oil.mul(0.85).add(uPrism.sub(1).mul(0.5).mul(fres)).clamp(0, 0.9);
    return vec4(env.mul(metal).mul(mix(vec3(1), sheen.mul(1.45), amount)), 1);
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
  mesh.position.copy(centre);
  return { mesh, blobs, tints, spikes, film, ends, links: uLinks };
}

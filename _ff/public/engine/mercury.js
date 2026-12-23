// Agents as one floating molecule of liquid metal: a raymarched sphere per agent, joined by drawn-out filaments.
import * as THREE from 'three/webgpu';
import {
  Break, Discard, Fn, If, Loop, cameraFar, cameraNear, cameraPosition, cameraViewMatrix, dot, float, int, length,
  max, min, mix, normalize, pmremTexture, positionWorld, reflect, sin, smoothstep, uniform, uniformArray, vec2, vec3, vec4,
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
  const uHalf = uniform(halfExtent.clone());
  const uTime = uniform(0);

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
      const dist = length(rel);
      const near = dist.sub(b.w);
      // far from a sphere its distance is enough: the swell and the bristles are only worked out up close
      If(near.greaterThan(0.45), () => { d.assign(min(d, near.mul(0.8))); }).Else(() => {
        // a slow swell, long enough to keep the surface a clean curve
        const wob = sin(rel.y.mul(9).add(uTime.mul(2)).add(float(i))).mul(sin(rel.x.mul(8).sub(uTime.mul(1.6)))).mul(0.0025);
        const peak = float(0).toVar();
        If(uSpikes.element(i).greaterThan(0.001), () => {
          // Rosensweig bristles: peaks on the twelve icosahedron axes, slowly tumbling
          const turn = uTime.mul(0.7).add(float(i));
          const c = turn.cos(), s = turn.sin();
          const n = vec3(rel.x.mul(c).sub(rel.z.mul(s)), rel.y, rel.x.mul(s).add(rel.z.mul(c))).div(max(dist, 0.0001)).abs();
          const axis = max(max(dot(n, vec3(0, 0.526, 0.851)), dot(n, vec3(0.526, 0.851, 0))), dot(n, vec3(0.851, 0, 0.526)));
          peak.assign(axis.pow(30).mul(uSpikes.element(i)));
        });
        d.assign(smin(d, near.sub(peak).add(wob).mul(0.8), 0.05));
      });
    });
    // filaments, thinner in the middle, flaring into the spheres they join
    Loop({ start: int(0), end: uLinks, type: 'int', condition: '<' }, ({ i }) => {
      const a = uEnds.element(i.mul(2)), z = uEnds.element(i.mul(2).add(1));
      const rel = p.sub(a.xyz), ba = z.xyz.sub(a.xyz);
      const h = dot(rel, ba).div(max(dot(ba, ba), 0.0001)).clamp(0, 1);
      const neck = float(1).sub(h.mul(float(1).sub(h)).mul(2.4));
      // one smooth drop travelling along each filament
      const bead = smoothstep(0.09, 0.0, h.sub(uTime.mul(0.22).add(float(i).mul(0.37)).fract()).abs()).mul(0.018);
      const r = neck.mul(0.036).add(bead);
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
      If(d.lessThan(0.0007), () => { hit.assign(t); Break(); });
      t.addAssign(d.mul(0.8));
      If(t.greaterThan(tExit), () => { Break(); });
    });
    return hit;
  });

  const tHit = march();

  const shade = Fn(() => {
    If(tHit.lessThan(0), () => { Discard(); });
    const rd = normalize(positionWorld.sub(cameraPosition));
    const p = cameraPosition.add(rd.mul(tHit));
    const e = vec2(1, -1).mul(0.0007);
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
    const env = pmremTexture(envTex, reflect(rd, n), float(0)).rgb.mul(1.25).add(0.01);
    const metal = mix(tint.mul(0.82), vec3(1), fres.mul(0.7));
    // thin film: on the agent whose context is fullest, and on everything when the rainbow dial is turned up
    const sheen = vec3(0, 0.33, 0.67).add(fres.mul(1.4)).add(n.y.mul(0.55)).add(n.x.mul(0.25)).mul(Math.PI * 2).cos().mul(0.5).add(0.55);
    // below 1 even the fullest sphere loses it; above 1 every sphere turns to oil on water, whatever its colour
    const film = mix(vec3(1), sheen.mul(1.45), oil.mul(0.85).mul(uPrism.clamp(0, 1)));
    const all = uPrism.sub(1).clamp(0, 0.8);
    return vec4(env.mul(mix(metal.mul(film), sheen.mul(1.15), all)), 1);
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
  // The ray only marches inside the box that holds what is there now, not the whole space the molecule may use.
  const lo = new THREE.Vector3(), hi = new THREE.Vector3(), v = new THREE.Vector3();
  function fit() {
    lo.setScalar(Infinity); hi.setScalar(-Infinity);
    for (const b of blobs) {
      if (b.w <= 0) continue;
      const r = b.w * 1.35 + 0.1;
      lo.min(v.set(b.x - r, b.y - r, b.z - r)); hi.max(v.set(b.x + r, b.y + r, b.z + r));
    }
    if (lo.x > hi.x) return;
    uCenter.value.copy(lo).add(hi).multiplyScalar(0.5);
    uHalf.value.copy(hi).sub(lo).multiplyScalar(0.5);
    mesh.position.copy(uCenter.value);
    mesh.scale.copy(uHalf.value).divide(halfExtent);
  }
  return { mesh, blobs, tints, spikes, film, ends, links: uLinks, clock: uTime, fit };
}

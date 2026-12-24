// Reads what the page is showing as plain numbers for the tracer: every still triangle and what it is made of.
import * as THREE from 'three/webgpu';

export const MATERIAL_FLOATS = 12;

/** Returns positions (9 per triangle), attributes (16 per triangle), the materials and a mark that changes with them. */
export function collect(scene) {
  const meshes = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o.material;
    if (o.isMesh && m.visible !== false && m.name !== 'shade' && !o.userData.live && !o.userData.ground) meshes.push(o);
  });
  let triangles = 0;
  for (const { geometry: g } of meshes) triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
  const pos = new Float32Array(triangles * 9), attr = new Float32Array(triangles * 16), materials = [], seen = new Map();
  const v = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  let at = 0, mark = triangles;
  for (const mesh of meshes) {
    const m = mesh.material, g = mesh.geometry;
    let id = seen.get(m);
    if (id === undefined) {
      id = seen.size; seen.set(m, id);
      const { tex = -1, normals = -1, depth = 0 } = m.userData.photo || {};
      const e = m.emissive, k = m.emissiveIntensity ?? 0;
      materials.push(m.color.r, m.color.g, m.color.b, m.roughness ?? 1, (e?.r || 0) * k, (e?.g || 0) * k, (e?.b || 0) * k, m.metalness ?? 0, tex, normals, depth, 0);
      for (const x of materials.slice(-MATERIAL_FLOATS)) mark = (mark * 31 + x * 1000) % 1e9;
    }
    const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, index = g.index;
    normalMatrix.getNormalMatrix(mesh.matrixWorld);
    const corners = index ? index.count : p.count;
    for (let c = 0; c < corners; c += 3, at++) {
      for (let k = 0; k < 3; k++) {
        const i = index ? index.getX(c + k) : c + k;
        v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
        v.toArray(pos, at * 9 + k * 3);
        v.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize();
        v.toArray(attr, at * 16 + k * 4);
        attr[at * 16 + k * 4 + 3] = t ? t.getX(i) : 0;
        attr[at * 16 + 12 + k] = t ? t.getY(i) : 0;
      }
      attr[at * 16 + 15] = id;
    }
  }
  for (let i = 0; i < pos.length; i += 97) mark = (mark * 31 + pos[i] * 1000) % 1e9;
  return { pos, attr, materials: new Float32Array(materials), mark };
}

/** Puts the triangles in the hierarchy's order and lists those that give light, weighed by how much. */
export function arrange({ pos, attr, materials }, order) {
  const count = order.length, tri = new Float32Array(count * 12), sorted = new Float32Array(count * 16), lights = [];
  let power = 0;
  for (let i = 0; i < count; i++) {
    const s = order[i] * 9, p = pos.subarray(s, s + 9);
    tri.set([p[0], p[1], p[2], 0, p[3] - p[0], p[4] - p[1], p[5] - p[2], 0, p[6] - p[0], p[7] - p[1], p[8] - p[2], 0], i * 12);
    const a = attr.subarray(order[i] * 16, order[i] * 16 + 16);
    sorted.set(a, i * 16);
    const m = a[15] * MATERIAL_FLOATS, strength = materials[m + 4] * 0.21 + materials[m + 5] * 0.72 + materials[m + 6] * 0.07;
    if (strength <= 0) continue;
    const e1 = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], e2 = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const area = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2;
    power += area * strength;
    lights.push(power, i);
  }
  const words = new Float32Array(Math.max(2, lights.length)), ids = new Uint32Array(words.buffer);
  for (let i = 0; i < lights.length; i += 2) { words[i] = lights[i] / power; ids[i + 1] = lights[i + 1]; }
  return { tri, attr: sorted, lights: words, lightCount: lights.length / 2, power };
}

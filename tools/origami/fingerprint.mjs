// A short name for the shape of a cluster's still part: if the code that folds it changes, its lightmaps are stale.
import { createHash } from 'node:crypto';

export function fingerprint(group) {
  const hash = createHash('sha256');
  for (const { material, geometry } of group.children) {
    hash.update(material.name);
    hash.update(Int32Array.from(geometry.attributes.position.array, (v) => Math.round(v * 1000)));
  }
  return hash.digest('hex').slice(0, 16);
}

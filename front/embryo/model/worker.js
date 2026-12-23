// Builds models off the main thread: first a coarse one so the scene appears at once, then the fine one.
import { MODELS } from './islands.js';
import { mesh } from './mesher.js';

self.onmessage = ({ data: { id, voxel, level } }) => {
  const out = mesh(MODELS[id](), voxel, { shadows: level > 0 });
  self.postMessage({ id, level, ...out }, [out.data.buffer, out.indices.buffer]);
};

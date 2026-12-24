// Builds the hierarchy off the page's thread, so that a new world does not stop the page.
import { buildBVH } from './bvh.js';

onmessage = ({ data: { id, pos } }) => {
  const { nodes, order } = buildBVH(pos);
  postMessage({ id, nodes, order }, [nodes.buffer, order.buffer]);
};

import { buildBVH } from './bvh.js';

onmessage = ({ data: { id, pos } }) => {
  const { nodes, order } = buildBVH(pos);
  postMessage({ id, nodes, order }, [nodes.buffer, order.buffer]);
};

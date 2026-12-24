// A bounding volume hierarchy over triangles, split by surface area in bins. Plain numbers in, plain numbers out.
const BINS = 14, LEAF = 4;

/** `pos` holds nine numbers per triangle. Returns 8 words per node (min, first, max, count) and the triangles' new order. */
export function buildBVH(pos) {
  const count = pos.length / 9, order = new Uint32Array(count);
  const lo = new Float32Array(count * 3), hi = new Float32Array(count * 3), mid = new Float32Array(count * 3);
  for (let t = 0; t < count; t++) {
    order[t] = t;
    for (let a = 0; a < 3; a++) {
      const p = pos[t * 9 + a], q = pos[t * 9 + 3 + a], r = pos[t * 9 + 6 + a], k = t * 3 + a;
      lo[k] = Math.min(p, q, r); hi[k] = Math.max(p, q, r); mid[k] = (lo[k] + hi[k]) / 2;
    }
  }
  const store = new ArrayBuffer(Math.max(1, count * 2) * 32), f = new Float32Array(store), u = new Uint32Array(store);
  let used = 1;
  const binN = new Uint32Array(BINS), box = new Float32Array(BINS * 6), sweepA = new Float32Array(BINS), sweepN = new Uint32Array(BINS), acc = new Float32Array(6);
  const clear = (b, o) => { b[o] = b[o + 1] = b[o + 2] = Infinity; b[o + 3] = b[o + 4] = b[o + 5] = -Infinity; };
  const grow = (b, o, s, i, t, j) => { for (let a = 0; a < 3; a++) { b[o + a] = Math.min(b[o + a], s[i + a]); b[o + 3 + a] = Math.max(b[o + 3 + a], t[j + a]); } };
  const area = (b, o) => { const x = b[o + 3] - b[o], y = b[o + 4] - b[o + 1], z = b[o + 5] - b[o + 2]; return x < 0 ? 0 : x * y + y * z + z * x; };
  const todo = [[0, 0, count]];
  while (todo.length) {
    const [node, first, n] = todo.pop();
    const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], centres = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = first; i < first + n; i++) { const k = order[i] * 3; grow(bounds, 0, lo, k, hi, k); grow(centres, 0, mid, k, mid, k); }
    f.set(bounds.slice(0, 3), node * 8); f.set(bounds.slice(3), node * 8 + 4);
    let split = -1;
    if (n > LEAF) {
      let best = Infinity, axis = 0, cut = 0;
      for (let a = 0; a < 3; a++) {
        const from = centres[a], size = centres[a + 3] - from;
        if (size < 1e-6) continue;
        binN.fill(0);
        for (let b = 0; b < BINS; b++) clear(box, b * 6);
        for (let i = first; i < first + n; i++) {
          const k = order[i] * 3, b = Math.min(BINS - 1, ((mid[k + a] - from) / size * BINS) | 0);
          binN[b]++; grow(box, b * 6, lo, k, hi, k);
        }
        clear(acc, 0);
        for (let b = BINS - 1, sum = 0; b > 0; b--) { sum += binN[b]; grow(acc, 0, box, b * 6, box, b * 6 + 3); sweepA[b] = area(acc, 0); sweepN[b] = sum; }
        clear(acc, 0);
        for (let b = 0, sum = 0; b < BINS - 1; b++) {
          sum += binN[b]; grow(acc, 0, box, b * 6, box, b * 6 + 3);
          const cost = sum * area(acc, 0) + sweepN[b + 1] * sweepA[b + 1];
          if (sum && sweepN[b + 1] && cost < best) { best = cost; axis = a; cut = b; }
        }
      }
      if (best < Infinity) {
        const from = centres[axis], size = centres[axis + 3] - from;
        let i = first, j = first + n - 1;
        while (i <= j) {
          if (Math.min(BINS - 1, ((mid[order[i] * 3 + axis] - from) / size * BINS) | 0) <= cut) i++;
          else { const t = order[i]; order[i] = order[j]; order[j--] = t; }
        }
        split = i - first;
      } else split = n >> 1;
    }
    if (split > 0 && split < n) {
      u[node * 8 + 3] = used; u[node * 8 + 7] = 0;
      todo.push([used, first, split], [used + 1, first + split, n - split]);
      used += 2;
    } else { u[node * 8 + 3] = first; u[node * 8 + 7] = n; }
  }
  return { nodes: new Uint32Array(store, 0, used * 8).slice(), order };
}

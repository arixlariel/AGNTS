// Where everything stands: one pool per project on a staggered lattice that fills from the middle out, a table that
// grows to hold them and a room that grows with the table. Pure: no DOM, no GPU.

export const POOL_R = 1.06;
export const MAX_POOLS = 36;
/** Half the distance between pools: across and in depth. Pools only sit where i + j is odd, so none touch. */
export const SX = 2.55, SZ = 1.8, Z0 = 0.15;
/** The cells of the lattice: columns -9..9 and rows -11..11. The shaders look pools up by cell. */
export const GRID = { cols: 19, rows: 23 };
export const SLAB_H = 1.5;

/** The places of the lattice, nearest to the middle first: front, back, left, right, and then ring after ring. */
export const SEATS_OF_TABLE = (() => {
  const all = [];
  for (let i = -(GRID.cols >> 1); i <= GRID.cols >> 1; i++) {
    for (let j = -(GRID.rows >> 1); j <= GRID.rows >> 1; j++) {
      if ((i + j) % 2 === 0) continue;
      const x = i * SX, z = j * SZ;
      // wider than deep, like the screen it is seen on
      all.push({ x, z: z + Z0, d: Math.hypot(x * 0.82, z), a: Math.atan2(x, z) });
    }
  }
  return all.sort((p, q) => p.d - q.d || Math.abs(p.a) - Math.abs(q.a) || q.a - p.a).slice(0, MAX_POOLS).map(({ x, z }) => ({ x, z }));
})();

/**
 * Gives every project a place that it keeps: `kept` maps a key to the place it had last time. New ones take the free
 * place nearest to the middle. Returns the new map, in the same shape.
 */
export function assignSeats(keys, kept = {}) {
  const out = {}, used = new Set();
  for (const key of keys) {
    const n = kept[key];
    if (Number.isInteger(n) && n >= 0 && n < MAX_POOLS && !used.has(n)) { out[key] = n; used.add(n); }
  }
  let free = 0;
  for (const key of keys) {
    if (key in out) continue;
    while (used.has(free)) free++;
    if (free >= MAX_POOLS) break;
    out[key] = free;
    used.add(free);
  }
  return out;
}

/** The table that holds those places: never smaller than the one with four pools. */
export function tableFor(places) {
  let minX = -4.3, maxX = 4.3, minZ = -3.1, maxZ = 3.75;
  for (const n of places) {
    const p = SEATS_OF_TABLE[n];
    minX = Math.min(minX, p.x - 1.75); maxX = Math.max(maxX, p.x + 1.75);
    minZ = Math.min(minZ, p.z - 1.8); maxZ = Math.max(maxZ, p.z + 1.8);
  }
  // wide sideways, so the middle stays the middle
  const half = Math.max(-minX, maxX);
  return { minX: -half, maxX: half, minZ, maxZ };
}

/** The room of the concept, pushed out as far as the table has grown, with room for the camera to step back. */
export function roomFor(table) {
  const dx = Math.max(0, table.maxX - 4.3), front = Math.max(0, table.maxZ - 3.75), back = Math.max(0, -3.1 - table.minZ);
  const step = front + dx * 2.2;
  const plan = [[0.1, -9.4 - back], [11.18 + dx, -2.6 - back], [11.18 + dx, 13.2 + step], [-10.98 - dx, 13.2 + step], [-10.98 - dx, -2.6 - back]];
  return {
    floor: -SLAB_H,
    ceiling: 9.5 + 1.5 * Math.max(dx, (front + back) * 0.6),
    walls: plan.map(([ax, az], i) => {
      const [bx, bz] = plan[(i + 1) % plan.length], len = Math.hypot(bx - ax, bz - az);
      return { ax, az, bx, bz, len, nx: -(bz - az) / len, nz: (bx - ax) / len };
    }),
  };
}

/** How far a ray from `from` along `dir` can go and still be `margin` away from every wall, the floor and the ceiling. */
export function reachIn(room, from, dir, margin = 0.5) {
  let far = Infinity;
  const stop = (space, toward) => { if (toward < -1e-6) far = Math.min(far, Math.max(0, space - margin) / -toward); };
  for (const w of room.walls) stop((from.x - w.ax) * w.nx + (from.z - w.az) * w.nz, dir.x * w.nx + dir.z * w.nz);
  stop(from.y - room.floor, dir.y);
  stop(room.ceiling - from.y, -dir.y);
  return far;
}

/** The softboxes: three over the table and the strips on the walls, as rectangles of light. */
export function lightsFor(table, room) {
  const out = [];
  // corner, two edges and radiance: what faces a ray is edge1 x edge2
  const add = (c, e1, e2, r) => out.push({ c, e1, e2, r });
  const y = room.ceiling - 0.14;
  const span = Math.max(3.9, table.maxX * 0.82), deep = Math.max(6, table.maxZ - table.minZ), mz = (table.minZ + table.maxZ) / 2;
  // one broad box right over the table does the lighting; two narrow ones draw the long highlights
  add([-1.6, y, mz - deep * 0.34], [3.2, 0, 0], [0, 0, deep * 0.68], [15, 15, 15.2]);
  for (const x of [-span, span]) add([x - 0.45, y, mz - deep / 2 + 0.4], [0.9, 0, 0], [0, 0, deep], [11, 11, 11.3]);
  room.walls.forEach((w, i) => {
    const ux = (w.bx - w.ax) / w.len, uz = (w.bz - w.az) / w.len;
    // a strip of `wide` x `tall` centred `along` metres from the start of the wall, facing into the room
    const strip = (along, wide, height, tall, i2) => add(
      [w.ax + ux * (along - wide / 2) + w.nx * 0.07, height - tall / 2, w.az + uz * (along - wide / 2) + w.nz * 0.07],
      [ux * wide, 0, uz * wide], [0, tall, 0], [i2, i2, i2 * 1.03]);
    // the two walls of the corner carry the long strips of the concept; the sides, one slim slot each
    if (i === 0) strip(4.6, 7, 3.2, 0.85, 5);
    else if (i === 4) strip(w.len - 4.6, 7, 3.2, 0.85, 7);
    else if (i !== 2) strip(w.len * 0.55, 0.45, 2, 4.8, 5);
    // behind the camera: what every sphere mirrors
    else { for (const t of [0.14, 0.86]) strip(w.len * t, 1.1, 2.8, 5.2, 7); strip(w.len * 0.5, 7, 4.6, 2.4, 1.4); }
  });
  return out;
}

// Where everything stands in the workshop: six benches, six trays on each, the walls the camera stays inside and the
// seat every project keeps. Pure: no DOM, no GPU. The same numbers as tools/ferrofluid/room.py, in metres.

export const ROOM = { x0: -4.6, x1: 5.4, z0: -4.4, z1: 4.6, height: 3.5 };
export const TOP = 0.9;
export const TABLES = [[0, 0], [0, -2.1], [0, 2.1], [2.95, 0], [2.95, -2.1], [2.95, 2.1]];
/** Places on a bench, in the order they are filled: none touches another. */
export const TRAYS = [[0, 0.25], [0, -0.27], [-0.6, 0.25], [0.6, -0.27], [0.6, 0.25], [-0.6, -0.27]];
/** Outer radius of a dish, and radius of the liquid in it. */
export const TRAY_R = 0.215, POOL_R = 0.188;
export const MAX_POOLS = TABLES.length * TRAYS.length;

export const SEATS = TABLES.flatMap(([tx, tz], table) => TRAYS.map(([x, z]) => ({ x: tx + x, z: tz + z, table })));

/**
 * Gives every project a place that it keeps: `kept` maps a key to the place it had last time. New ones take the first
 * free place, so a bench fills before the next one comes in. Returns the new map, in the same shape.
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

/** The benches that are in the room for those places. The first one is always there. */
export const tablesFor = (seats) => [...new Set([0, ...seats.map((n) => SEATS[n].table)])].sort((a, b) => a - b);

/** How far a ray from `from` along `dir` can go before it is closer than `margin` to a wall, the floor or the beams. */
export function reachIn(from, dir, margin = 0.3) {
  let far = Infinity;
  const stop = (space, toward) => { if (toward > 1e-6) far = Math.min(far, Math.max(0, space - margin) / toward); };
  stop(from.x - ROOM.x0, -dir.x); stop(ROOM.x1 - from.x, dir.x);
  stop(from.z - ROOM.z0, -dir.z); stop(ROOM.z1 - from.z, dir.z);
  stop(from.y, -dir.y); stop(ROOM.height - 0.2 - from.y, dir.y);
  return far;
}

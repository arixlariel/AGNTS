import test from 'node:test';
import assert from 'node:assert/strict';
import { POOL_R, MAX_POOLS, SEATS_OF_TABLE, assignSeats, tableFor, roomFor, lightsFor, reachIn } from '../../front/ferrofluid/engine/rt/layout.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);

test('no two pools of the table touch, and the first four are the diamond of the concept', () => {
  assert.equal(SEATS_OF_TABLE.length, MAX_POOLS);
  for (const [i, a] of SEATS_OF_TABLE.entries()) for (const b of SEATS_OF_TABLE.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > POOL_R * 2.3);
  const four = SEATS_OF_TABLE.slice(0, 4);
  assert.equal(four.filter((p) => Math.abs(p.x) < 0.01).length, 2);
});

test('a project keeps its place while others come and go', () => {
  const first = assignSeats(['a', 'b', 'c']);
  const next = assignSeats(['c', 'd', 'a'], first);
  assert.equal(next.a, first.a);
  assert.equal(next.c, first.c);
  assert.equal(next.d, first.b);
  assert.equal(Object.keys(assignSeats(upTo(50).map(String))).length, MAX_POOLS);
});

test('the table grows to hold every pool and the room grows with it', () => {
  let last = tableFor([]);
  for (let n = 1; n <= MAX_POOLS; n++) {
    const table = tableFor(upTo(n));
    for (const p of SEATS_OF_TABLE.slice(0, n)) {
      assert.ok(p.x - POOL_R > table.minX && p.x + POOL_R < table.maxX, `pool across, ${n}`);
      assert.ok(p.z - POOL_R > table.minZ && p.z + POOL_R < table.maxZ, `pool in depth, ${n}`);
    }
    assert.ok(table.maxX >= last.maxX && table.maxZ >= last.maxZ && table.minZ <= last.minZ);
    const room = roomFor(table);
    for (const x of [table.minX, table.maxX]) for (const z of [table.minZ, table.maxZ])
      for (const w of room.walls) assert.ok((x - w.ax) * w.nx + (z - w.az) * w.nz > 0.5, `corner inside the walls, ${n}`);
    last = table;
  }
});

test('every light faces into the room', () => {
  for (const n of [1, 6, 36]) {
    const table = tableFor(upTo(n)), room = roomFor(table);
    for (const { c, e1, e2 } of lightsFor(table, room)) {
      const face = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const to = [-c[0], 1 - c[1], (table.minZ + table.maxZ) / 2 - c[2]];
      assert.ok(face[0] * to[0] + face[1] * to[1] + face[2] * to[2] > 0);
    }
  }
});

test('the camera of the grown room stops short of its walls, floor and ceiling', () => {
  const room = roomFor(tableFor(upTo(20)));
  const from = { x: 0, y: 0.5, z: 0.3 };
  for (let az = 0; az < Math.PI * 2; az += 0.2) for (let el = -1.5; el <= 1.55; el += 0.15) {
    const dir = { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: Math.cos(az) * Math.cos(el) };
    const far = reachIn(room, from, dir), at = { x: from.x + dir.x * far, y: from.y + dir.y * far, z: from.z + dir.z * far };
    assert.ok(Number.isFinite(far) && far > 0.5);
    assert.ok(at.y >= room.floor + 0.49 && at.y <= room.ceiling - 0.49);
    for (const w of room.walls) assert.ok((at.x - w.ax) * w.nx + (at.z - w.az) * w.nz >= 0.49);
  }
});

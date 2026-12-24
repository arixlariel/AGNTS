import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROOM, TOP, TABLES, TRAYS, TRAY_R, POOL_R, MAX_POOLS, SEATS, assignSeats, tablesFor, reachIn } from '../../front/ferrofluid/engine/room/layout.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => String(i));
const baked = JSON.parse(readFileSync(new URL('../../front/ferrofluid/assets/room.json', import.meta.url)));

test('the page and the bake agree on where the benches and dishes are', () => {
  assert.deepEqual(baked.tables, TABLES);
  assert.deepEqual(baked.trays, TRAYS);
  assert.equal(baked.trayR, TRAY_R);
  assert.equal(baked.top, TOP);
});

test('every dish has its own place on a bench, and none touch', () => {
  assert.equal(SEATS.length, MAX_POOLS);
  assert.ok(TRAY_R > POOL_R);
  for (const [i, a] of SEATS.entries()) {
    for (const b of SEATS.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > TRAY_R * 2, `seats ${i}`);
    const [x, z] = TABLES[a.table];
    assert.ok(Math.abs(a.x - x) + TRAY_R < baked.table[0] / 2 && Math.abs(a.z - z) + TRAY_R < baked.table[1] / 2, `on its bench ${i}`);
  }
});

test('a project keeps its place while others come and go', () => {
  const first = assignSeats(['a', 'b', 'c']);
  const next = assignSeats(['c', 'd', 'a'], first);
  assert.equal(next.a, first.a);
  assert.equal(next.c, first.c);
  assert.equal(next.d, first.b);
  assert.equal(Object.keys(assignSeats(upTo(50))).length, MAX_POOLS);
});

test('a remembered place that does not exist is not used', () => {
  const seats = assignSeats(['a', 'b'], { a: 999, b: -1 });
  for (const s of Object.values(seats)) assert.ok(s >= 0 && s < MAX_POOLS);
  assert.notEqual(seats.a, seats.b);
});

test('benches come in as projects are added', () => {
  assert.deepEqual(tablesFor([]), [0]);
  let last = 1;
  for (let n = 1; n <= MAX_POOLS; n++) {
    const benches = tablesFor(Object.values(assignSeats(upTo(n))));
    assert.ok(benches.length >= last && benches.length === Math.ceil(n / TRAYS.length), `${n}: ${benches}`);
    last = benches.length;
  }
  assert.equal(last, TABLES.length);
});

test('the camera stops short of the walls, floor and ceiling', () => {
  for (const [x, z] of TABLES) {
    const from = { x, y: TOP + 0.1, z };
    for (let az = 0; az < Math.PI * 2; az += 0.2) {
      for (let el = -1.5; el <= 1.55; el += 0.15) {
        const dir = { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: Math.cos(az) * Math.cos(el) };
        const far = reachIn(from, dir);
        assert.ok(Number.isFinite(far) && far > 0);
        const at = { x: from.x + dir.x * far, y: from.y + dir.y * far, z: from.z + dir.z * far };
        assert.ok(at.x >= ROOM.x0 && at.x <= ROOM.x1 && at.z >= ROOM.z0 && at.z <= ROOM.z1 && at.y >= 0 && at.y <= ROOM.height, `${x},${z} ${az} ${el}`);
      }
    }
  }
});

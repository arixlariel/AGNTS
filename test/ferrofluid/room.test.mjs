import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

// studio.js imports three by the names the page's import map gives it, so this needs the package to be installed
const installed = existsSync(new URL('../node_modules/three', import.meta.url));
test('the camera can never be taken through a wall, the floor or the ceiling', { skip: !installed }, async () => {
  const { reach, ROOM } = await import('../../front/ferrofluid/engine/studio.js');
  const from = { x: 0, y: 0.42, z: 0.25 };
  for (let az = 0; az < Math.PI * 2; az += 0.13) for (let el = -1.5; el <= 1.55; el += 0.1) {
    const dir = { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: Math.cos(az) * Math.cos(el) };
    const far = reach(from, dir), at = { x: from.x + dir.x * far, y: from.y + dir.y * far, z: from.z + dir.z * far };
    assert.ok(Number.isFinite(far) && far > 0.5);
    assert.ok(at.y >= ROOM.floor + 0.49 && at.y <= ROOM.ceiling - 0.49);
    for (const w of ROOM.walls) assert.ok((at.x - w.ax) * w.nx + (at.z - w.az) * w.nz >= 0.49, `${az} ${el}`);
  }
});

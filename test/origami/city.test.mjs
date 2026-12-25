// The town's life over a long run: nothing jumps, appears or vanishes on the road, nobody gets stuck, lights are obeyed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCity, light } from '../../front/origami/data/city.js';

const S = 17, block = (x, z) => [x * S, z * S, 5.4];
const four = [block(0, 0), block(1, 0), block(1, 1), block(0, 1)];
const busy = [{ working: 2 }, { working: 1, error: true }, { working: 0, waiting: true }, { resting: true }];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function run(slabs, seconds, activity = busy) {
  const city = createCity(slabs, S, { activity }), dt = 0.05;
  const log = { jumps: 0, popped: 0, trips: 0, overlap: 0, red: 0, stuck: 0, kinds: new Set(), walked: 0, called: new Set() };
  const was = new Map(), walkers = new Map(), count = city.vehicles.length;
  const places = [...city.plan.doors, ...city.plan.stops, ...city.plan.bays, ...city.plan.benches];
  for (let step = 0; step < seconds / dt; step++) {
    city.step(dt);
    assert.equal(city.vehicles.length, count);
    for (const v of city.vehicles) {
      const b = was.get(v.id), moving = v.state === 'leaving' || v.state === 'driving';
      if (b) {
        if (gap(b.at, v.at) > v.speed * dt * 1.6 + 0.01) log.jumps++;
        if (b.state === 'leaving' && v.state === 'parked') { log.trips++; if (v.bay.cluster >= 0) log.called.add(`${v.use} ${v.bay.cluster}`); }
        if (b.junction !== undefined && moving && v.path.junctions[v.junction]) {
          const j = v.path.junctions[v.junction];
          if (b.s <= j.s - v.length / 2 - 0.04 && v.s > j.s - v.length / 2 + 0.05 && light(j.node, j.axis, city.time) === 'red' && v.stuck === 0) log.red++;
        }
      }
      if (moving) { log.kinds.add(v.kind); if (v.stuck > 14) log.stuck++; }
      was.set(v.id, { at: v.at.slice(), state: v.state, s: v.s, junction: v.junction });
    }
    if (step % 20 === 0) {
      const road = city.vehicles.filter((v) => v.state === 'driving' || (v.state === 'leaving' && !v.reversing));
      for (let i = 0; i < road.length; i++) for (let k = i + 1; k < road.length; k++) if (gap(road[i].at, road[k].at) < 0.18) log.overlap++;
    }
    const now = new Set();
    for (const p of city.people) {
      now.add(p.id);
      const b = walkers.get(p.id);
      if (!b) { if (!places.some((x) => gap(x.at, p.at) < 0.6)) log.popped++; }
      else if (p.state === 'walking' && b.state === 'walking' && gap(b.at, p.at) > 0.08) log.jumps++;
      walkers.set(p.id, { at: p.at.slice(), state: p.state });
      if (p.state === 'walking') log.walked++;
    }
  }
  return { city, log, count };
}

test('the town runs for ten minutes without jumps, pops, red lights run or jams', () => {
  const { log, count } = run(four, 600);
  assert.equal(log.jumps, 0);
  assert.equal(log.popped, 0);
  assert.equal(log.red, 0);
  assert.equal(log.stuck, 0);
  assert.ok(log.trips > 150, `trips ${log.trips}`);
  assert.ok(log.overlap < 12, `overlaps ${log.overlap}`);
  assert.ok(count > 30);
  assert.ok(log.kinds.size >= 9, [...log.kinds].join());
  assert.ok(log.walked > 1000);
});

test('what the agents do calls the vans, and a project at rest gets no visitors', () => {
  const { log, city } = run(four, 300);
  assert.ok(log.called.has('repair 1'), [...log.called].join());
  assert.ok(log.called.has('post 2'), [...log.called].join());
  assert.ok([...log.called].some((c) => c === 'freight 0' || c === 'freight 1'), [...log.called].join());
  assert.ok(![...log.called].some((c) => c.endsWith(' 3')), [...log.called].join());
  city.setActivity([{}, {}, {}, {}]);
  city.step(0.5);
});

test('one project alone and a long thin town both keep moving', () => {
  for (const slabs of [[block(0, 0)], [0, 1, 2, 3, 4, 5].map((i) => block(i, 0))]) {
    const { log } = run(slabs, 240, slabs.map(() => ({ working: 1 })));
    assert.equal(log.jumps, 0);
    assert.equal(log.stuck, 0);
    assert.ok(log.trips > 20, `trips ${log.trips}`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { demoSnapshot, DEMO_PLACES } from '../../front/origami/data/demo.js';
import { arrange, cellOf, figureOf, isResting, MINIS, projects, SEATS, seatsOf, storeKey } from '../../front/origami/data/world.js';

const NOW = 1_800_000_000_000;
const talk = (id, project, extra = {}) => ({ id, project, cwd: `/x/${project}`, kind: 'agent', title: id, state: 'idle', lastActive: NOW - 1000, ...extra });

test('one cluster per project, the four of the concept in a diamond', () => {
  const list = projects(demoSnapshot(NOW).sessions);
  assert.deepEqual(list.map((p) => p.name), ['core', 'refactor', 'atelier', 'mirror']);
  const { places, changes } = arrange(list, DEMO_PLACES);
  assert.deepEqual(changes, {});
  assert.deepEqual([0, 1, 2, 3].map(cellOf), [[0, 0], [1, 0], [1, 1], [0, 1]]);
  assert.equal(new Set([...places.values()].map((p) => cellOf(p.slot).join())).size, 4);
});

test('place and architecture are for life; newcomers take a free place and the next architecture', () => {
  const first = arrange(projects([talk('a', 'one'), talk('b', 'two')]));
  const saved = first.changes;
  const later = arrange(projects([talk('c', 'zero', { lastActive: NOW }), talk('b', 'two'), talk('a', 'one')]), saved);
  for (const [key, place] of first.places) assert.deepEqual(later.places.get(key), place);
  assert.deepEqual(later.places.get('/x/zero'), { slot: 2, variant: 2 });
  assert.deepEqual(Object.keys(later.changes), ['origami1:dir:/x/zero']);
  // a saved place of a project that is not here now is not handed out again
  assert.equal(arrange(projects([talk('d', 'new')]), saved).places.get('/x/new').slot, 2);
});

test('saved by the folder where it is now', () => {
  const [p] = projects([talk('a', 'one', { origin: '/old/one' })]);
  assert.deepEqual([p.key, storeKey(p)], ['/old/one', 'origami1:dir:/x/one']);
});

test('who waits or works gets a desk first; subagents sit beside theirs; the rest is counted', () => {
  const many = [...Array.from({ length: 20 }, (_, i) => talk(`t${i}`, 'big')), talk('waits', 'big', { status: 'waiting', lastActive: NOW - 5 * 86_400_000 }),
    ...Array.from({ length: 9 }, (_, i) => talk(`m${i}`, 'big', { parentId: 'waits', kind: 'thread', state: 'working' }))];
  const [p] = projects(many), { seats, minis, more } = seatsOf(p, NOW);
  assert.equal(seats[0].id, 'waits');
  assert.equal(seats.length, SEATS);
  assert.ok(minis.length <= MINIS);
  assert.equal(seats.length + minis.length + more, many.length);
});

test('figures say the state, and a project nobody touched for a week rests', () => {
  assert.deepEqual([{ state: 'working' }, {}, { status: 'waiting' }, { status: 'error' }, { status: 'shipped' }, { status: 'debug' }, { status: 'context' }].map(figureOf), ['crane', 'box', 'envelope', 'crumple', 'plane', 'beetle', 'star']);
  assert.equal(isResting([talk('a', 'old', { lastActive: NOW - 8 * 86_400_000 })], NOW), true);
  assert.equal(isResting([talk('a', 'new')], NOW), false);
});

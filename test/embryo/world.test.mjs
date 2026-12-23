import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PLACES, demoSnapshot } from '../../front/embryo/data/demo.js';
import { artOf, bySalience, codeOf, colorOf, isAlert, slug } from '../../front/embryo/data/status.js';
import { fillSlots, keyOf, placeProjects, projectsOf, SLOTS, tileOffset } from '../../front/embryo/data/world.js';
import { CAPSULES, ISLANDS, TETHERS } from '../../front/embryo/scene/concept.js';
import { buildScene, hit, tethersOf } from '../../front/embryo/scene/scene.js';

const now = 1_800_000_000_000;
const agent = (over) => ({ id: Math.random().toString(36), project: 'p', cwd: '/x/p', state: 'idle', lastActive: now, ...over });

test('every status takes the colour and the art of Agent Canvas', () => {
  const cases = [['waiting', '#ff4236', 'brass'], ['quota', '#ff4eb8', 'brass'], ['error', '#6c717a', 'brass'], ['loop', '#6c717a', 'brass'], ['collision', '#6c717a', 'brass'], ['context', '#6478ff', 'volt'], ['security', '#eef4ff', 'teal'], ['shipped', '#ffd43b', 'amber']];
  for (const [status, color, art] of cases) assert.deepEqual([colorOf({ status }), artOf({ status })], [color, art], status);
  assert.equal(colorOf({ state: 'working', status: 'working' }), '#38ccff');
  assert.equal(colorOf({ state: 'idle' }), '#74d68c');
  assert.equal(codeOf({ status: 'waiting' }), 'WARN_CORAL');
});

test('only red, pink and grey alert, and they sort first', () => {
  assert.deepEqual(['waiting', 'quota', 'error', 'context', 'shipped'].map((status) => isAlert({ status })), [true, true, true, false, false]);
  const list = [agent({ status: 'context' }), agent({ state: 'working' }), agent({ status: 'waiting' })].sort(bySalience);
  assert.equal(list[0].status, 'waiting');
});

test('slug cuts at a word and never comes out empty', () => {
  assert.equal(slug('Arregla el menú radial de la aplicación', 16), 'ARREGLA_EL_MENÚ');
  assert.equal(slug(''), 'SIN_NOMBRE');
  assert.ok(slug('x'.repeat(100)).length <= 22);
});

test('a moved folder keeps its key', () => {
  assert.equal(keyOf({ cwd: '/new', origin: '/old' }), '/old');
  assert.equal(projectsOf([agent({ cwd: '/a' }), agent({ cwd: '/b', origin: '/a' })]).length, 1);
});

test('saved places win and new projects take the lowest free one', () => {
  const projects = projectsOf(['a', 'b', 'c'].map((n) => agent({ cwd: `/${n}`, project: n })));
  const places = placeProjects(projects, { '/b': 5, '/gone': 0 });
  assert.deepEqual(places, { '/b': 5, '/a': 0, '/c': 1 });
  assert.deepEqual(placeProjects(projects, places), places);
  assert.equal(new Set(Object.values(placeProjects(projects, { '/a': 1, '/b': 1 }))).size, 3);
});

test('the spiral never repeats a tile', () => {
  const seen = new Set(Array.from({ length: 60 }, (_, i) => tileOffset(i).join()));
  assert.equal(seen.size, 60);
  assert.deepEqual(tileOffset(0), [0, 0]);
});

test('slots: capped, unique, and an idle island keeps its latest agent', () => {
  const many = Array.from({ length: 20 }, () => agent({ state: 'working' }));
  for (let island = 0; island < 4; island++) {
    const filled = fillSlots(many, island, now);
    assert.equal(filled.length, SLOTS[island].length);
    assert.equal(new Set(filled.map((f) => f.slot)).size, filled.length);
  }
  const old = [agent({ lastActive: now - 30 * 86_400_000 }), agent({ lastActive: now - 20 * 86_400_000 })];
  assert.deepEqual(fillSlots(old, 0, now).map((f) => f.agent), [old[1]]);
});

test('the demo is the concept: eleven capsules, each the very piece the concept has there', () => {
  const snap = demoSnapshot(now), projects = projectsOf(snap.sessions), scene = buildScene(projects, placeProjects(projects, DEMO_PLACES), now);
  const capsules = scene.reefs.flatMap((r) => r.capsules);
  assert.equal(capsules.length, Object.keys(CAPSULES).length);
  assert.deepEqual(capsules.map((c) => c.sprite).sort(), Object.keys(CAPSULES).sort());
  assert.ok(capsules.every((c) => c.native));
  assert.equal(scene.reefs.flatMap((r) => tethersOf(r, 0)).length, TETHERS.length);
});

test('tethers leave with their capsules and rest where the concept drew them', () => {
  const projects = projectsOf([agent({ state: 'working' })]), scene = buildScene(projects, placeProjects(projects), now);
  const list = tethersOf(scene.reefs[0], 0);
  assert.ok(list.length > 0 && list.every((t) => TETHERS[t.index].of.every((n) => n === 'teal1')));
  assert.deepEqual(list[0].curve.map((p) => p.map(Math.round)), TETHERS[list[0].index].c.map((p) => p.map(Math.round)));
});

test('hit testing finds capsules, then islands, then water', () => {
  const projects = projectsOf(demoSnapshot(now).sessions), scene = buildScene(projects, placeProjects(projects, DEMO_PLACES), now);
  const c = scene.reefs[0].capsules[0];
  assert.equal(hit(scene, (c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2).capsule, c);
  assert.equal(hit(scene, 320, 470).reef.island, 0);
  assert.equal(hit(scene, 672, 700), null);
  assert.equal(ISLANDS.length, 4);
});

test('a tall screen stacks the islands without overlap', () => {
  const projects = projectsOf(demoSnapshot(now).sessions), scene = buildScene(projects, placeProjects(projects, DEMO_PLACES), now, true);
  const boxes = scene.reefs.map((r) => { const ys = ISLANDS[r.island].poly.map((p) => p[1] + r.shift[1]); return [Math.min(...ys), Math.max(...ys)]; }).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] >= boxes[i - 1][1], `islands ${i - 1} and ${i} overlap`);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { search: '' };
const store = await import('../../front/ferrofluid/core/store.js');
const seen = [];
store.on('event', (e) => seen.push(e.type));
const snap = (sessions) => ({ sessions });
const s = (extra) => ({ id: 'a', project: 'p', state: 'working', lastActive: 1000, ...extra });

test('turns snapshot differences into events', () => {
  store.ingest(snap([s({ ctx: { used: 300_000 } })]));
  assert.deepEqual(seen.splice(0), []); // the first picture is not news
  store.ingest(snap([s({ ctx: { used: 40_000 } })]));
  store.ingest(snap([s({ ctx: { used: 41_000 }, lastActive: 9000 })]));
  store.ingest(snap([s({ status: 'error', lastActive: 9000 }), { id: 'b', project: 'p' }]));
  store.ingest(snap([]));
  assert.deepEqual(seen, ['compact', 'activity', 'status', 'spawn', 'exit', 'exit']);
});

test('a project wears the most urgent colour among its agents, as in Agent Canvas', () => {
  store.ingest(snap([s({}), s({ id: 'b', status: 'context', state: 'idle' })]));
  assert.equal(store.state.projects[0].kind, 'context');
});

test('survives rubbish', () => {
  store.ingest({ sessions: [null, {}, { id: 'z' }] });
  assert.equal(store.state.sessions.length, 1);
  assert.equal(store.state.projects[0].name, 'workspace');
});

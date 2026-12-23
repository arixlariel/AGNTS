import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextFill, sessionKind, statusText } from '../public/core/status.js';
import { fixture } from './fake-canvas.mjs';

test('the kind follows the backend status, with no thresholds of its own', () => {
  assert.equal(sessionKind({ ctx: { used: 900_000, max: 1_000_000 }, state: 'idle' }), 'idle');
  assert.equal(sessionKind({ status: 'context' }), 'context');
  for (const status of ['error', 'loop', 'collision', 'quota']) assert.equal(sessionKind({ status }), 'fault');
  assert.equal(sessionKind({ status: 'build', state: 'working' }), 'working');
  assert.equal(sessionKind({ status: 'error', hitlPending: { toolName: 'Bash' } }), 'waiting');
});

test('an old large context or guessed question is no longer an alert', () => {
  const lastActive = Date.now() - 2 * 86_400_000;
  assert.equal(sessionKind({ status: 'context', lastActive }), 'idle');
  assert.equal(sessionKind({ status: 'waiting', waitingFor: 'answer', lastActive }), 'idle');
  assert.equal(sessionKind({ status: 'waiting', waitingFor: 'approval', lastActive }), 'waiting');
  assert.equal(sessionKind({ status: 'context', lastActive: Date.now() }), 'context');
});

test('context fill is only given when the harness says where it ends', () => {
  assert.equal(contextFill({ ctx: { used: 10 } }), null);
  assert.equal(contextFill({}), null);
  assert.deepEqual(contextFill({ ctx: { used: 50, max: 200 }, compact: { at: 100 } }), { used: 50, at: 100, ratio: 0.5, compacts: true });
  assert.equal(contextFill({ ctx: { used: 500, max: 200 } }).ratio, 1);
});

test('every awkward session gets a phrase', () => {
  for (const s of fixture().sessions) assert.ok(statusText(s).length > 3);
  assert.match(statusText({ status: 'quota', events: [] }), /agotado/);
  assert.match(statusText({ status: 'waiting', waitingFor: 'answer' }), /respuesta/);
});

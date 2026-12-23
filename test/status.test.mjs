import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALERT_KINDS, contextFill, sessionKind, statusText } from '../public/core/status.js';
import { fixture } from './fake-canvas.mjs';

test('the kind and its colour follow the backend status, as in Agent Canvas', () => {
  assert.equal(sessionKind({ ctx: { used: 900_000, max: 1_000_000 }, state: 'idle' }), 'done');
  assert.equal(sessionKind({ state: 'working' }), 'working');
  const expected = { waiting: 'waiting', quota: 'quota', error: 'fault', loop: 'fault', collision: 'fault', context: 'context', debug: 'check', security: 'check', seo: 'check', shipped: 'ship', build: 'ship', deploy: 'ship' };
  for (const [status, kind] of Object.entries(expected)) assert.equal(sessionKind({ status, state: 'working', lastActive: 1 }), kind, status);
  assert.equal(sessionKind({ status: 'error', hitlPending: { toolName: 'Bash' } }), 'waiting');
  assert.deepEqual(ALERT_KINDS, ['waiting', 'quota', 'fault']);
});

test('context fill is only given when the harness says where it ends', () => {
  assert.equal(contextFill({ ctx: { used: 10 } }), null);
  assert.equal(contextFill({}), null);
  assert.deepEqual(contextFill({ ctx: { used: 50, max: 200 }, compact: { at: 100 } }), { used: 50, at: 100, ratio: 0.5, compacts: true });
  assert.equal(contextFill({ ctx: { used: 500, max: 200 } }).ratio, 1);
});

test('every awkward session gets a phrase', () => {
  for (const s of fixture().sessions) assert.ok(statusText(s).length > 3);
  assert.match(statusText({ status: 'quota', events: [] }), /Límite de uso/);
  assert.match(statusText({ status: 'waiting', waitingFor: 'answer' }), /respuesta/);
});

test('phrases read as on Agent Canvas', () => {
  const now = 10_000_000;
  assert.equal(statusText({ state: 'working', events: [{ kind: 'tool', text: 'Edit app.js', t: now }] }, now), 'Editando app.js');
  assert.equal(statusText({ state: 'working', events: [{ kind: 'tool', text: 'Bash cd "/a b" && npm test --silent', t: now }] }, now), 'Ejecutando npm test');
  assert.equal(statusText({ state: 'idle', lastActive: now - 7_200_000 }, now), 'Terminó hace 2h');
  assert.equal(statusText({ status: 'context', ctx: { used: 150_000, max: 200_000 } }, now), 'Contexto al 75% de su límite');
});

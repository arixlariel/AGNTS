import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ALERT_KINDS, contextFill, describe, sessionKind, statusText } from '../public/core/status.js';
import { fixture } from './fake-canvas.mjs';

test('the kind and its colour follow the backend status, as in Agent Canvas', () => {
  assert.equal(sessionKind({ ctx: { used: 900_000, max: 1_000_000 }, state: 'idle' }), 'done');
  assert.equal(sessionKind({ state: 'working' }), 'working');
  const expected = { waiting: 'waiting', quota: 'quota', error: 'fault', loop: 'fault', collision: 'fault', context: 'context', debug: 'check', security: 'check', seo: 'check', shipped: 'ship', build: 'ship', deploy: 'ship' };
  for (const [status, kind] of Object.entries(expected)) assert.equal(sessionKind({ status, state: 'working', lastActive: 1 }), kind, status);
  assert.deepEqual(ALERT_KINDS, ['waiting', 'quota', 'fault']);
});

test('context fill is only given when the harness says where it ends', () => {
  assert.equal(contextFill({ ctx: { used: 10 } }), null);
  assert.equal(contextFill({}), null);
  assert.deepEqual(contextFill({ ctx: { used: 50, max: 200 }, compact: { at: 100 } }), { used: 50, at: 100, ratio: 0.5, compacts: true });
  assert.equal(contextFill({ ctx: { used: 500, max: 200 } }).ratio, 1);
});

test('every awkward session gets a phrase', () => {
  for (const s of fixture().sessions) assert.ok(statusText(s).length > 1);
  assert.match(statusText({ status: 'quota', events: [] }), /Límite de uso/);
  assert.match(statusText({ status: 'waiting', waitingFor: 'answer' }), /respuesta/);
});

test('phrases read as on Agent Canvas', () => {
  const now = 10_000_000;
  assert.equal(statusText({ state: 'working', events: [{ kind: 'tool', text: 'Edit app.js', t: now }] }, now), 'Editando app.js');
  assert.equal(statusText({ state: 'working', events: [{ kind: 'tool', text: 'Bash cd "/a b" && npm test --silent', t: now }] }, now), 'Ejecutando npm test');
  assert.equal(statusText({ state: 'idle', lastActive: now - 7_200_000 }, now), '2h');
  assert.equal(statusText({ status: 'context', ctx: { used: 150_000, max: 200_000 } }, now), 'Contexto al 75%');
});

// word for word against the Agent Canvas next door, when there is one: a change there shows up here
const theirs = new URL('../../Agent%20Canvas/public/', import.meta.url);
test('phrases and activity lines match the Agent Canvas next door', { skip: !existsSync(new URL('status.js', theirs)) }, async () => {
  const { statusPhrase } = await import(new URL('status.js', theirs));
  const their = await import(new URL('tools.js', theirs));
  const now = Date.now();
  const tool = (text) => ({ kind: 'tool', text, t: now });
  const sessions = [
    ...fixture(now).sessions,
    { state: 'idle', lastActive: now }, { state: 'idle', lastActive: now - 5 * 86_400_000 },
    { status: 'context', ctx: { used: 130_000, max: 200_000 } }, { status: 'context', ctx: { used: 150_000 } }, { ctx: { used: 196_000, max: 200_000 } },
    ...[0, 3_600_000, 26 * 3_600_000, 3 * 86_400_000, 40 * 86_400_000].map((later) => ({ status: 'quota', events: [{ kind: 'quota', text: 'Límite de 5h', until: now + later }] })),
    ...['shipped', 'build', 'deploy', 'security', 'seo', 'debug'].map((status) => ({ status, state: 'working', project: 'p', branch: 'main' })),
    ...['Read a/b.js', 'Grep x', 'WebFetch u', 'Agent y', 'AskUserQuestion z', 'ExitPlanMode', 'TodoWrite', 'Sleep 1', 'generate_image', 'mcp.thing q'].map((text) => ({ state: 'working', events: [tool(text)] })),
  ];
  // a session with no time at all is the one thing not copied: the office does not count days since 1970
  for (const s of sessions.filter((x) => x.lastActive !== 0)) assert.equal(statusText(s, now), statusPhrase(s, {}, now).text, JSON.stringify(s).slice(0, 200));
  const events = [...['Edit app.js', 'Bash npm test', 'AskUserQuestion z', 'ExitPlanMode plan', 'thing q'].map(tool), ...['user', 'say', 'err', 'done', 'note', 'ask'].map((kind) => ({ kind, text: 'algo', t: now }))];
  for (const e of events) for (const child of [false, true]) assert.equal(describe(e, child), their.describe(e, child).join(' ').trim(), `${e.kind} ${e.text}`);
});

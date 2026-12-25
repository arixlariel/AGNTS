import test from 'node:test';
import assert from 'node:assert/strict';
import { activityRows, detailHTML } from '../../front/canvas/panel.js';

const now = Date.now();
const session = (more) => ({ id: 'claude:1', tool: 'claude', title: 'Ajuste', project: 'app', cwd: '/r/app', model: 'claude-opus-5-5', steps: 12, lastActive: now, state: 'working', events: [], ...more });
const cfg = { contextWarnTokens: 125_000 };
const html = (more, opts) => detailHTML(session(more), { cfg, color: '#00b8ff', ...opts });

test('panel: context, git and actions, the same for every harness', () => {
  const full = html({ tool: 'antigravity', effort: 'xhigh', ctx: { used: 80_000, max: 200_000 }, compact: { at: 167_000, label: 'default' }, cache: { read: 64_000, write: 6000, input: 10_000, ratio: 0.8 }, git: { branch: 'main', dirty: 2, ahead: 1, behind: 0 } });
  for (const text of ['Now', 'Compacts', 'Warning', 'Limit', 'Effort very high', 'Cache 80%', '16k new', 'Open in editor', '2 changes', '⎇ main']) assert.ok(full.includes(text), text);
  assert.ok(!/ ago|read tokens|Finder|See all|default of/.test(full));
  assert.ok(!/resume|class="blot"|reef|garden|solar system/i.test(full));
  assert.ok(!html({ ctx: { used: 180_000, max: 200_000 } }).includes('Warns here'), 'Claude compacts on its own');
  const bare = html({ tool: 'antigravity' });
  assert.ok(bare.includes('Open in editor') && !bare.includes('ctxbox'));
});

test('panel: a claim says what it covers and how long is left', () => {
  const claims = [{ agent: 'codex', scope: '*', note: '', expiresInMin: 12 }, { agent: 'claude', scope: 'src/auth', note: 'login', expiresInMin: 5 }];
  const out = html({}, { claims }).replace(/<[^>]+>/g, '');
  for (const text of ['Claim · codexwhole project · 12m left', 'Claim · claudesrc/auth: login · 5m left']) assert.ok(out.includes(text), text);
});

test('panel: nothing an agent writes can sneak in as code', () => {
  const bad = '<img src=x onerror=alert(1)>"\'';
  const nasty = { title: bad, project: bad, cwd: bad, model: bad, branch: bad, status: 'loop', loop: { reason: 'repeat', target: bad, count: 3 }, collision: { count: 2, peers: [{ id: bad, title: bad }] }, events: [{ t: now, kind: 'tool', text: bad, file: bad }], compact: { at: 1, label: bad }, ctx: { used: 1, max: 2 }, effort: bad };
  const out = activityRows(session(nasty), { cfg }).join('') + html(nasty, { claims: [{ agent: bad, scope: bad, note: bad, expiresInMin: 3 }], openText: bad });
  assert.ok(!out.includes('<img') && !/"[^"<>]*onerror=alert\(1\)>"'/.test(out));
});

test('panel: each action has its time, latest first, and the day when it changes', () => {
  const t = new Date(2026, 11, 23, 0, 2).getTime(), MIN = 60_000, say = (at, text) => ({ t: at, kind: 'say', text });
  const live = [say(t - MIN, 'c'), say(t, 'd')], detail = { events: [say(t - 5 * MIN, 'a'), say(t - 5 * MIN, 'b'), say(t - MIN, 'c')] };
  const rows = activityRows(session({ events: live }), { cfg, detail }).map((r) => r.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  assert.deepEqual([rows.length, rows[1], rows[2], ...rows.slice(4)], [6, '0:02 d', '0:01 c', '23:57 b', '23:57 a']);
  assert.equal(activityRows(session({}), { cfg }).length, 1);
});

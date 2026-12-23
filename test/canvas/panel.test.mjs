import test from 'node:test';
import assert from 'node:assert/strict';
import { activityRows, detailHTML } from '../../front/canvas/panel.js';

const now = Date.now();
const session = (more) => ({ id: 'claude:1', tool: 'claude', title: 'Ajuste', project: 'app', cwd: '/r/app', model: 'claude-opus-5-5', steps: 12, lastActive: now, state: 'working', events: [], ...more });
const cfg = { contextWarnTokens: 125_000 };
const html = (more, opts) => detailHTML(session(more), { cfg, color: '#00b8ff', ...opts });

test('panel: contexto, git y acciones, igual en todos los editores', () => {
  const full = html({ effort: 'xhigh', ctx: { used: 80_000, max: 200_000 }, compact: { at: 167_000, label: 'por defecto' }, cache: { read: 64_000, write: 6000, input: 10_000, ratio: 0.8 }, git: { branch: 'main', dirty: 2, ahead: 1, behind: 0 } });
  for (const text of ['Ahora', 'Compacta', 'Aviso', 'Límite', 'Esfuerzo muy alto', 'Caché 80%', '16k nuevos', 'Abrir en editor', '2 cambios', '⎇ main']) assert.ok(full.includes(text), text);
  assert.ok(!/Hace |leídos|Finder|Ver todo|por defecto de/.test(full));
  assert.ok(!/resume|class="blot"|arrecife|jardín|sistema solar/i.test(full));
  const bare = html({ tool: 'antigravity' });
  assert.ok(bare.includes('Abrir en editor') && !bare.includes('ctxbox'));
});

test('panel: una reserva dice de qué es y cuánto le queda', () => {
  const claims = [{ agent: 'codex', scope: '*', note: '', expiresInMin: 12 }, { agent: 'claude', scope: 'src/auth', note: 'acceso', expiresInMin: 5 }];
  const out = html({}, { claims }).replace(/<[^>]+>/g, '');
  for (const text of ['Reserva · codextodo el proyecto · quedan 12m', 'Reserva · claudesrc/auth: acceso · quedan 5m']) assert.ok(out.includes(text), text);
});

test('panel: nada de lo que escribe un agente puede colarse como código', () => {
  const bad = '<img src=x onerror=alert(1)>"\'';
  const nasty = { title: bad, project: bad, cwd: bad, model: bad, branch: bad, status: 'loop', loop: { reason: 'repeat', target: bad, count: 3 }, collision: { count: 2, peers: [{ id: bad, title: bad }] }, events: [{ t: now, kind: 'tool', text: bad, file: bad }], compact: { at: 1, label: bad }, ctx: { used: 1, max: 2 }, effort: bad };
  const out = activityRows(session(nasty), { cfg }).join('') + html(nasty, { claims: [{ agent: bad, scope: bad, note: bad, expiresInMin: 3 }], openText: bad });
  assert.ok(!out.includes('<img') && !/"[^"<>]*onerror=alert\(1\)>"'/.test(out));
});

test('panel: cada acción lleva su hora, lo último primero, y el día cuando cambia', () => {
  const t = new Date(2026, 11, 23, 0, 2).getTime(), MIN = 60_000, say = (at, text) => ({ t: at, kind: 'say', text });
  const live = [say(t - MIN, 'c'), say(t, 'd')], detail = { events: [say(t - 5 * MIN, 'a'), say(t - 5 * MIN, 'b'), say(t - MIN, 'c')] };
  const rows = activityRows(session({ events: live }), { cfg, detail }).map((r) => r.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  assert.deepEqual([rows.length, rows[1], rows[2], ...rows.slice(4)], [6, '0:02 d', '0:01 c', '23:57 b', '23:57 a']);
  assert.equal(activityRows(session({}), { cfg }).length, 1);
});

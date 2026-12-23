import { HOME, iso, jsonl, project, put } from './home.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { collectSessions, eventsOf, sessionDetail } from '../../backend/lib/sessions.mjs';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const now = Date.now(), app = project('mi-app');
beforeEach(() => {
  const clear = () => { for (const d of ['.claude', '.codex', '.gemini']) fs.rmSync(path.join(HOME, d), { recursive: true, force: true }); };
  clear();
  for (const d of ['.claude/projects', '.codex/sessions']) fs.mkdirSync(path.join(HOME, d), { recursive: true });
  read(); // que olvide los archivos de la prueba anterior: Linux da a los nuevos el mismo número interno
  clear();
});
const read = (t = now) => collectSessions(t).sessions;
const kinds = (s) => eventsOf(s).map((e) => e.kind);

/* ───────── Claude Code ───────── */
let n = 0;
const claude = (name, lines) => put(`.claude/projects/-p/${name}.jsonl`, jsonl(lines));
const says = (t, content, more = {}) => ({ type: 'assistant', cwd: app, timestamp: iso(t), message: { id: `m${++n}`, model: 'claude-opus-5-5', content, stop_reason: 'end_turn', ...more } });
const uses = (t, id, name, input, more) => says(t, [{ type: 'tool_use', id, name, input }], { stop_reason: 'tool_use', ...more });
const answers = (t, id, content = 'ok', is_error = false) => ({ type: 'user', timestamp: iso(t), message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });
const asks = (t, text, more) => ({ type: 'user', cwd: app, timestamp: iso(t), message: { content: text }, ...more });
const usage = (input, read, write, out) => ({ input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: out });

test('Claude: la app de escritorio dice cómo se llama cada conversación y si está archivada', () => {
  const root = { win32: 'AppData/Roaming', darwin: 'Library/Application Support' }[process.platform] || '.config';
  for (const [id, title, isArchived] of [['viva', 'Mi nombre', false], ['guardada', 'Local session 3', true]]) {
    claude(id, [asks(now - 5 * MIN, `Tarea ${id}`), says(now - 2 * MIN, [{ type: 'text', text: 'Hecho.' }])]);
    put(`${root}/Claude/claude-code-sessions/a/b/local_${id}.json`, JSON.stringify({ cliSessionId: id, title, isArchived }));
  }
  const by = Object.fromEntries(read().map((s) => [s.id, s]));
  assert.deepEqual([by['claude:viva'].title, Boolean(by['claude:viva'].archived)], ['Mi nombre', false]);
  assert.deepEqual([by['claude:guardada'].title, by['claude:guardada'].archived], ['Tarea guardada', true], 'un nombre genérico no tapa lo que se pidió');
});

test('Claude: lee contexto, caché, pasos, archivos y título', () => {
  const file = path.join(app, 'src', 'app.js');
  claude('s1', [asks(now - 5 * MIN, 'Arregla el menú'), uses(now - 4 * MIN, 't1', 'Edit', { file_path: file }, { usage: usage(1000, 8000, 1000, 300) }), answers(now - 3 * MIN, 't1'), says(now - 2 * MIN, [{ type: 'text', text: 'Hecho.' }])]);
  const [s] = read();
  assert.deepEqual([s.id, s.tool, s.kind, s.project, s.title, s.steps, s.state], ['claude:s1', 'claude', 'agent', 'mi-app', 'Arregla el menú', 1, 'idle']);
  assert.deepEqual(s.ctx, { used: 10_300, max: 1_000_000 });
  assert.equal(s.cache.ratio, 0.8);
  assert.deepEqual([s.firstActive, s.lastActive], [now - 5 * MIN, now - 2 * MIN]);
  assert.deepEqual(kinds(s), ['user', 'tool', 'say']);
  const d = sessionDetail(s.id, s);
  assert.deepEqual(d.files, ['app.js']);
  assert.equal(d.events[1].file, file);
});

test('Claude: una respuesta repartida en varias líneas cuenta sus tokens una sola vez, también si la conversación se bifurca', () => {
  const same = [1, 2, 3].map((i) => says(now - MIN, [{ type: 'text', text: `parte ${i}` }], { id: 'repetido', usage: usage(10, 90, 0, i) }));
  claude('a', same);
  claude('b', [...same, says(now, [{ type: 'text', text: 'sigo' }], { usage: usage(0, 100, 0, 5) })]);
  assert.deepEqual(read().map((s) => s.usage.h5).sort((x, y) => x - y), [5, 13]);
  assert.equal(read()[0].usage.input, 100);
});

test('Claude: el modelo y el esfuerzo son los de la última respuesta, no los del principio', () => {
  const turn = (t, model, effort) => ({ ...says(t, [{ type: 'text', text: 'x' }], { id: `m${t}`, model }), effort });
  claude('s', [turn(now - 3 * MIN, 'claude-sonnet-5-6', 'medium'), turn(now - 2 * MIN, 'claude-opus-5-6', 'max'), turn(now - MIN, '<synthetic>')]);
  const [s] = read();
  assert.deepEqual([s.model, s.effort], ['claude-opus-5-6', 'max']);
});

test('Claude: consumo exacto de 5 horas y 7 días', () => {
  claude('s', [[8 * DAY, 1], [6 * DAY, 10], [6 * HOUR, 100], [HOUR, 1000]].map(([age, out]) => says(now - age, [{ type: 'text', text: 'x' }], { usage: usage(0, 0, 0, out) })));
  const { h5, d7 } = read()[0].usage;
  assert.deepEqual([h5, d7], [1000, 1110]);
});

test('Claude: tras compactar, el contexto baja y se recuerda dónde compactó', () => {
  const compact = { type: 'system', subtype: 'compact_boundary', timestamp: iso(now - MIN), compactMetadata: { trigger: 'auto', preTokens: 367_100, postTokens: 30_000 } };
  claude('s', [says(now - 2 * MIN, [{ type: 'text', text: 'x' }], { usage: usage(0, 366_000, 0, 900) }), compact]);
  const [s] = read();
  assert.equal(s.ctx.used, 30_000);
  assert.equal(s.compacted.at, 367_100);
});

test('Claude: límite de uso con su hora de renovación, y errores de la API', () => {
  const resetsAt = Math.round((now + HOUR) / 1000), synthetic = (text, more) => ({ ...says(now, [{ type: 'text', text }], { model: '<synthetic>', stop_reason: 'stop_sequence' }), isApiErrorMessage: true, ...more });
  claude('limite', [asks(now - MIN, 'sigue'), synthetic("You've hit your 5-hour limit", { error: 'rate_limit', quotaLimits: { status: 'rejected', resetsAt, rateLimitType: 'five_hour' } })]);
  claude('red', [asks(now - MIN, 'sigue'), synthetic("API Error: Can't reach the API server", { error: 'server_error' })]);
  const by = Object.fromEntries(read().map((s) => [s.id, s]));
  assert.deepEqual(by['claude:limite'].events.at(-1), { t: now, kind: 'quota', text: 'Límite de 5h', end: true, until: resetsAt * 1000 });
  assert.equal(by['claude:limite'].limits.h5.pct, 100);
  assert.equal(by['claude:red'].events.at(-1).kind, 'err');
  assert.equal(by['claude:limite'].model, '', 'el modelo sintético no cuenta');
});

test('Claude: qué espera de ti, sin confundirlo con un comando lento', () => {
  const started = (id) => ({ type: 'call-started', timestamp: iso(now - 9 * MIN), toolUseId: id });
  claude('permiso', [uses(now - 10 * MIN, 'a', 'Bash', { command: 'rm -rf dist' })]);
  claude('lento', [uses(now - 10 * MIN, 'b', 'Bash', { command: 'npm test' }), started('b')]);
  claude('lento2', [started('c'), uses(now - 10 * MIN, 'c', 'Bash', { command: 'npm test' })]);
  claude('pregunta', [uses(now, 'd', 'AskUserQuestion', { questions: [] })]);
  claude('plan', [uses(now, 'e', 'ExitPlanMode', { plan: 'x' })]);
  claude('respondida', [uses(now - 10 * MIN, 'f', 'Bash', { command: 'ls' }), answers(now - 9 * MIN, 'f')]);
  claude('dejalo', [uses(now - 10 * MIN, 'g', 'Bash', { command: 'ls' }), asks(now - 9 * MIN, 'déjalo')]);
  const waits = Object.fromEntries(read().map((s) => [s.id.slice(7), s.waitingFor]));
  assert.deepEqual(waits, { permiso: 'approval', lento: '', lento2: '', pregunta: 'answer', plan: 'approval', respondida: '', dejalo: '' });
});

test('Claude: la ficha de cada sesión abierta dice si trabaja, y una cerrada ya no espera nada', () => {
  const open = [uses(now - 10 * MIN, 'a', 'Bash', { command: 'rm x' })];
  for (const id of ['ocupada', 'parada', 'cerrada', 'espera']) claude(id, open);
  const card = (name, sessionId, status, more) => put(`.claude/sessions/${name}.json`, JSON.stringify({ pid: process.pid, sessionId, status, updatedAt: Date.now(), ...more }));
  card(1, 'ocupada', 'busy'); card(2, 'parada', 'idle'); card(4, 'espera', 'busy', { waitingFor: 'permission' });
  card(3, 'cerrada', 'busy', { pid: 2 ** 22 + 1 }); // proceso que ya no existe
  put('.claude/sessions/1.key', 'secreto');
  const by = Object.fromEntries(read().map((s) => [s.id.slice(7), [s.state, s.waitingFor, s.closed]]));
  // ocupada: lleva más de 150 s sin empezar la acción que pidió
  assert.deepEqual(by, { ocupada: ['idle', 'approval', false], parada: ['idle', '', false], cerrada: ['idle', '', true], espera: ['idle', 'approval', false] });
  claude('otra', [uses(now - MIN, 'a', 'Bash', { command: 'rm x' })]); card(5, 'otra', 'busy');
  assert.equal(read().find((s) => s.id === 'claude:otra').state, 'working');
});

test('Claude: rechazos, interrupciones y textos del sistema no son errores ni mensajes tuyos', () => {
  claude('s', [
    asks(now - 9 * MIN, '<command-name>/model</command-name>'), asks(now - 9 * MIN, 'Resumen…', { isCompactSummary: true }), asks(now - 8 * MIN, 'Limpia el repo'),
    uses(now - 7 * MIN, 'a', 'Bash', { command: 'rm -rf x' }), answers(now - 6 * MIN, 'a', "The user doesn't want to proceed with this tool use.", true),
    uses(now - 5 * MIN, 'b', 'Bash', { command: 'false' }), answers(now - 4 * MIN, 'b', 'Exit code 1\nno se puede', true), asks(now - 3 * MIN, '[Request interrupted by user]'),
  ]);
  const [s] = read();
  assert.deepEqual(eventsOf(s).map((e) => [e.kind, e.text]), [['user', 'Limpia el repo'], ['tool', 'Bash rm -rf x'], ['note', 'Rechazaste Bash rm -rf x'], ['tool', 'Bash false'], ['err', 'no se puede'], ['done', 'Interrumpido']]);
  assert.equal(eventsOf(s)[4].of, 'Bash false');
});

test('Claude: en los hilos de un proyecto se lee lo que escribiste, no el envoltorio', () => {
  const wake = (id, text) => `<wake reason="mention">\n  <message from="human" id="${id}">${text}</message>\n</wake>`;
  claude('hilo', [asks(now - MIN, '<relay from="coordinator">nota interna</relay>'), asks(now, wake('a', 'quita &lt;b&gt; &amp; listo'))]);
  const [s] = read();
  assert.deepEqual([s.title, eventsOf(s).map((e) => e.text)], ['quita <b> & listo', ['quita <b> & listo']]);
});

test('Claude: subagentes con su padre y su encargo; fuera las copias huérfanas y las conversaciones sueltas', () => {
  claude('padre', [asks(now, 'construye')]);
  put('.claude/projects/-p/padre/subagents/agent-a1.jsonl', jsonl([asks(now, 'explora', { sessionId: 'padre', isSidechain: true })]));
  put('.claude/projects/-p/padre/subagents/agent-a1.meta.json', JSON.stringify({ agentType: 'Explore', description: 'Explorar el repo', finished: true }));
  claude('padre.orphaned-12-x', [asks(now, 'construye')]);
  put('.claude/projects/-p/padre/tool-results/otro.jsonl', jsonl([asks(now, 'no es una conversación')]));
  claude('suelta', [{ type: 'user', timestamp: iso(now), message: { content: 'hola' } }]);
  claude('personal', [asks(now, 'hola', { cwd: HOME })]);
  const list = read();
  assert.deepEqual(list.map((s) => s.id).sort(), ['claude:padre', 'claude:sub:a1']);
  const sub = list.find((s) => s.kind === 'thread');
  assert.deepEqual([sub.parentId, sub.title, sub.state], ['claude:padre', 'Explorar el repo', 'idle']);
});

test('títulos y acciones: una sola línea y sin códigos que una terminal pueda obedecer', () => {
  claude('esc', [asks(now - 9000, 'Hola\u001b]52;c;ZXZpbA==\u0007\nadiós'), { type: 'custom-title', customTitle: `\u001b[2J${'x'.repeat(500)}` }]);
  const [s] = read();
  assert.doesNotMatch(JSON.stringify([s.title, eventsOf(s)]), /\\u00[01]|\\n/);
  assert.equal(s.title.length, 200);
});

test('registros: una línea con otra forma se salta, y releer no apunta nada dos veces', () => {
  const file = claude('raro', [asks(now - 9000, 'Uno'), { type: 'assistant', cwd: app, timestamp: iso(now - 8000), message: { content: [null] } }, says(now - 7000, [{ type: 'text', text: 'Dos' }])]);
  for (let i = 0; i < 3; i++) assert.deepEqual(eventsOf(read()[0]).map((e) => e.text), ['Uno', 'Dos']);
  fs.appendFileSync(file, jsonl([asks(now - 6000, 'Tres')]));
  assert.deepEqual(eventsOf(read()[0]).map((e) => e.text), ['Uno', 'Dos', 'Tres']);
});

test('registros: CRLF, líneas dañadas, una línea a medias, archivo recortado y líneas enormes', () => {
  const line = JSON.stringify(uses(now, 'a', 'Bash', { command: 'uno' }));
  const file = put('.claude/projects/-p/s.jsonl', `${line}\r\n{"roto":\n\n${line.slice(0, 60)}`);
  assert.equal(read()[0].steps, 1);
  fs.appendFileSync(file, `${line.slice(60)}\n`);
  assert.equal(read()[0].steps, 2, 'la línea a medias se lee cuando se completa');
  fs.writeFileSync(file, `${JSON.stringify(uses(now, 'z', 'Bash', { command: 'dos' }))}\n`);
  assert.deepEqual([read()[0].steps, read()[0].events[0].text], [1, 'Bash dos'], 'si se recorta, se empieza de nuevo');
  fs.appendFileSync(file, `${JSON.stringify(uses(now, 'y', 'Write', { file_path: '/x/a.js', content: 'é'.repeat(5 << 20) }))}\n${line}\n`);
  assert.equal(read()[0].steps, 3, 'una línea mayor que el trozo de lectura');
  assert.equal(read()[0].events.at(-2).text, 'Write a.js');
});

/* ───────── Codex ───────── */
const codex = (name, lines) => put(`.codex/sessions/2026/12/20/rollout-${name}.jsonl`, jsonl(lines.map(([t, type, payload]) => ({ timestamp: iso(t), type, payload }))));
const meta = (id, more) => [now - HOUR, 'session_meta', { id, cwd: app, ...more }];
const ev = (t, type, more) => [t, 'event_msg', { type, ...more }];
const count = (t, total, more = {}) => ev(t, 'token_count', { info: { model_context_window: 258_400, last_token_usage: { input_tokens: 10_000, cached_input_tokens: 7500, total_tokens: 10_200 }, total_token_usage: { total_tokens: total, input_tokens: total, cached_input_tokens: total / 2 } }, ...more });
const call = (t, id, name, args) => [t, 'response_item', { type: 'function_call', name, call_id: id, arguments: JSON.stringify(args) }];
const output = (t, id) => [t, 'response_item', { type: 'function_call_output', call_id: id, output: 'x' }];
const ran = (t, command, status = 'completed', more) => ev(t, 'item_completed', { item: { type: 'CommandExecution', id: 'i', command: ['/bin/zsh', '-lc', command], status, ...more } });

test('Codex: un cambio de modelo o de esfuerzo cuenta en cuanto se hace', () => {
  codex('1', [meta('x'), [now - 9 * MIN, 'turn_context', { model: 'gpt-a', effort: 'low' }], ev(now - 8 * MIN, 'thread_settings_applied', { thread_settings: { model: 'gpt-b', reasoning_effort: 'high' } })]);
  const [s] = read();
  assert.deepEqual([s.model, s.effort], ['gpt-b', 'high']);
});

test('Codex: límites, contexto, caché y consumo sin contar lo heredado de la conversación original', () => {
  codex('1', [meta('x', { forked_from_id: 'original', git: { branch: 'dev' } }), count(now - 50 * MIN, 23_132), ev(now - 49 * MIN, 'task_started', {}), count(now - 48 * MIN, 25_132),
    count(now - 47 * MIN, 30_132, { rate_limits: { primary: { used_percent: 42, window_minutes: 300, resets_at: 9 }, secondary: { used_percent: 18, window_minutes: 10_080 } } }), ev(now - 46 * MIN, 'task_complete', { last_agent_message: 'Listo' })]);
  put('.codex/session_index.jsonl', jsonl([{ id: 'x', thread_name: 'Primer nombre' }, { id: 'x', thread_name: 'Nombre nuevo' }]));
  const [s] = read();
  assert.deepEqual([s.title, s.parentId, s.branch, s.usage.h5], ['Nombre nuevo', 'codex:original', 'dev', 3500], 'lo releído de la caché no cuenta');
  assert.deepEqual([s.ctx, s.cache.ratio], [{ used: 10_200, max: 258_400 }, 0.75]);
  assert.deepEqual([s.limits.h5.pct, s.limits.h5.resetsAt, s.limits.week.pct], [42, 9000, 18]);
});

test('Codex: el comando de verdad sustituye al programa que lo lanza, y un servidor cerrado al acabar no es un error', () => {
  codex('1', [meta('x'), ev(now - 9 * MIN, 'task_started', {}), call(now - 8 * MIN, 'c1', 'exec', { input: 'await run(...)' }), ran(now - 7 * MIN, 'npm test', 'failed', { exit_code: 1, aggregated_output: 'a\n2 failing\n' }), output(now - 7 * MIN, 'c1'),
    ev(now - 6 * MIN, 'item_completed', { item: { type: 'FileChange', id: 'f', changes: { [path.join(app, 'a.js')]: {} }, status: 'completed' } }),
    [now - 5 * MIN, 'response_item', { type: 'message', role: 'assistant', content: [{ text: '¿Lo subo?' }] }], ev(now - 5 * MIN, 'task_complete', { last_agent_message: '¿Lo subo?' }), ran(now - 4 * MIN, 'npm run dev', 'failed', { exit_code: 143 })]);
  const [s] = read();
  assert.deepEqual(eventsOf(s).map((e) => [e.kind, e.text]), [['tool', 'exec npm test'], ['err', '2 failing'], ['tool', 'apply_patch a.js'], ['say', '¿Lo subo?']]);
  assert.deepEqual([eventsOf(s)[0].open, eventsOf(s)[0].task, eventsOf(s)[3].ask, s.state, s.steps], [undefined, 'debug', true, 'idle', 1]);
});

test('Codex: límite agotado, pregunta pendiente, revisiones internas y carpetas de usar y tirar', () => {
  const limits = { rate_limits: { primary: { used_percent: 100, window_minutes: 300, resets_at: 5000 }, secondary: { used_percent: 60, window_minutes: 10_080, resets_at: 9000 } } };
  codex('1', [meta('limite'), ev(now - 9 * MIN, 'task_started', {}), count(now - 8 * MIN, 10, limits), ev(now - 7 * MIN, 'task_complete', { error: { message: 'x', codex_error_info: 'usage_limit_exceeded' } })]);
  codex('2', [meta('pregunta'), ev(now - 9 * MIN, 'task_started', {}), call(now - 8 * MIN, 'q', 'request_user_input', {})]);
  codex('3', [meta('interna', { thread_source: 'guardian_review' })]);
  codex('4', [meta('suelta', { cwd: path.join(HOME, 'Documents', 'Codex', '2026-12-20', 'charla') })]);
  codex('5', [meta('personal', { cwd: HOME })]);
  const by = Object.fromEntries(read().map((s) => [s.id, s]));
  assert.deepEqual(Object.keys(by).sort(), ['codex:limite', 'codex:pregunta']);
  assert.deepEqual([by['codex:limite'].events.at(-1).text, by['codex:limite'].events.at(-1).until], ['Límite de 5h', 5_000_000]);
  assert.deepEqual([by['codex:pregunta'].waitingFor, by['codex:pregunta'].state], ['answer', 'idle']);
});

/* ───────── Antigravity ───────── */
const varint = (v) => { const out = []; do { out.push((v % 128) + (v >= 128 ? 128 : 0)); v = Math.floor(v / 128); } while (v); return out; };
/** Mensaje protobuf a partir de { campo: número | texto | { … } }. */
const proto = (o) => Buffer.concat(Object.entries(o).map(([f, v]) => {
  if (typeof v === 'number') return Buffer.from([...varint(f * 8), ...varint(v)]);
  const b = typeof v === 'string' ? Buffer.from(v) : proto(v);
  return Buffer.concat([Buffer.from([...varint(f * 8 + 2), ...varint(b.length)]), b]);
}));
const secs = (t) => Math.floor(t / 1000);
function antigravity(rows) {
  const dir = path.join(HOME, '.gemini', 'antigravity');
  fs.mkdirSync(path.join(dir, 'conversations'), { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'conversation_summaries.db'));
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, preview TEXT, step_count INTEGER, last_modified_time TEXT, workspace_uris TEXT, status TEXT, agent_name TEXT, parent_conversation_id TEXT)');
  for (const { id, age = 0, dirs = [app], title = id, parent = '', role = '' } of rows) db.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,?,?,?)').run(id, title, '', 3, iso(now - age), JSON.stringify(dirs.map((d) => pathToFileURL(d).href)), 'CASCADE_RUN_STATUS_IDLE', role, parent);
  db.close();
}
function conversation(id, steps, gen) {
  const db = new DatabaseSync(path.join(HOME, '.gemini', 'antigravity', 'conversations', `${id}.db`));
  db.exec('CREATE TABLE IF NOT EXISTS steps (idx INTEGER, step_type INTEGER, status INTEGER, metadata BLOB, error_details BLOB, step_payload BLOB); CREATE TABLE IF NOT EXISTS gen_metadata (idx INTEGER, data BLOB, size INTEGER)');
  for (const [idx, type, status, meta, body = {}, err = {}] of steps) db.prepare('INSERT INTO steps VALUES (?,?,?,?,?,?)').run(idx, type, status, proto(meta), proto(err), proto(body));
  if (gen) db.prepare('INSERT INTO gen_metadata VALUES (0,?,0)').run(proto(gen));
  db.close();
}

test('Antigravity: todas las conversaciones de 60 días, en su carpeta de proyecto', () => {
  const p = (name) => path.join(HOME, 'code', name);
  antigravity([...Array.from({ length: 65 }, (_, i) => ({ id: `r${i}`, age: i * MIN })), { id: '10d', age: 10 * DAY, dirs: [p('diez')] }, { id: '40d', age: 40 * DAY, dirs: [HOME, p('cuarenta')] }, { id: '90d', age: 90 * DAY, dirs: [p('noventa')] },
    { id: 'hija-vieja', age: 80 * DAY, parent: '10d' }, { id: 'suelta', dirs: [] }]);
  const list = read();
  assert.equal(list.length, 68);
  assert.deepEqual([...new Set(list.map((s) => s.project))].sort(), ['cuarenta', 'diez', 'mi-app']);
  assert.equal(list.find((s) => s.id === 'antigravity:hija-vieja').parentId, 'antigravity:10d');
});

test('Antigravity: los subagentes con el mismo papel se distinguen por su encargo', () => {
  const kid = { title: '', role: 'browser', parent: 'padre' }, task = (words) => [[0, 101, 3, { 1: { 1: secs(now - HOUR) } }, { 114: { 2: { 10: { 1: words } } } }]];
  antigravity([{ id: 'padre' }, { id: 'h1', ...kid }, { id: 'h2', ...kid }, { id: 'h3', ...kid }]);
  conversation('h1', task('Comprueba el menú')); conversation('h2', task('Mira la portada')); conversation('h3', []);
  const by = Object.fromEntries(read().map((s) => [s.id.slice(12), s]));
  assert.deepEqual(['h1', 'h2', 'h3'].map((id) => [by[id].title, by[id].parentId]), [['Comprueba el menú', 'antigravity:padre'], ['Mira la portada', 'antigravity:padre'], ['browser', 'antigravity:padre']]);
});

test('ficha: todo lo de sus últimas 24 h, contadas desde lo último que hizo', () => {
  const end = now - 3 * DAY;
  claude('s', Array.from({ length: 300 }, (_, i) => uses(end - (299 - i) * 6 * MIN, `t${i}`, 'Bash', { command: `echo ${i}` })));
  const [s] = read(), { events } = sessionDetail(s.id, s);
  assert.deepEqual([events.length, events.at(-1).t - events[0].t], [241, DAY]);
});

test('Antigravity: contexto, modelo, acciones, errores y límites de cada conversación', () => {
  const t = secs(now - HOUR), at = (more) => ({ 1: { 1: t }, ...more });
  antigravity([{ id: 'a' }, { id: 'sin-creditos' }, { id: 'agotada' }, { id: 'rota' }, { id: 'doble' }, { id: 'medio' }]);
  for (const [id, model, label] of [['doble', 'gemini-4-neon-tiered-high', 'Gemini Neon (High)'], ['medio', 'claude-sonnet-5-5-medium', 'Claude Sonnet (Medium)']]) conversation(id, [[0, 14, 3, at(), { 19: { 2: 'Hola' } }]], { 1: { 19: model, 21: label } });
  conversation('a', [
    [0, 14, 3, at(), { 19: { 2: 'Haz el menú' } }],
    [1, 15, 3, at({ 9: { 2: 100, 3: 20, 5: 900 } }), { 20: { 1: 'Voy' } }],
    [2, 132, 3, at({ 4: { 2: 'edit_file', 3: JSON.stringify({ Path: path.join(app, 'menu.js'), Replacement: 'secreto' }) } })],
    [3, 132, 7, at({ 4: { 2: 'run_command', 3: JSON.stringify({ CommandLine: 'npm test' }) } }), {}, { 3: 'Falló' }],
  ], { 1: { 9: { 10: { 1: 150_000, 4: 512_000 } }, 19: 'gemini-4', 21: 'Gemini Helium (High)' } });
  conversation('sin-creditos', [[0, 17, 3, at(), { 24: { 3: { 10: '[{"reason":"INSUFFICIENT_G1_CREDITS_BALANCE"}]' } } }]]);
  conversation('agotada', [[0, 17, 3, at(), { 24: { 3: { 10: JSON.stringify({ reason: 'QUOTA_EXHAUSTED', metadata: { quotaResetTimeStamp: iso(secs(now + HOUR) * 1000) } }) } } }]]);
  put('.gemini/antigravity/conversations/rota.db', 'esto no es una base de datos');
  const by = Object.fromEntries(read().map((s) => [s.id.slice(12), s])), { a } = by;
  assert.deepEqual([a.ctx, a.model, a.effort, a.steps, a.cache.ratio, a.usage.h5], [{ used: 150_000, max: 512_000 }, 'gemini-4', 'high', 2, 0.9, 120]);
  assert.deepEqual([by.doble, by.medio].map((s) => [s.model, s.effort]), [['gemini-4-neon', 'high'], ['claude-sonnet-5-5', 'medium']], 'el esfuerzo no se repite en el modelo');
  assert.deepEqual(eventsOf(a).map((e) => [e.kind, e.text]), [['user', 'Haz el menú'], ['say', 'Voy'], ['tool', 'edit_file menu.js'], ['tool', 'run_command npm test'], ['err', 'Falló']]);
  assert.equal(by['sin-creditos'].events[0].text, 'Sin créditos de Google API');
  assert.equal(by.agotada.events[0].until, secs(now + HOUR) * 1000);
  assert.deepEqual([by.rota.title, by.rota.steps], ['rota', 3], 'si no se puede leer, queda lo del índice');
  conversation('a', [[4, 14, 3, at(), { 19: { 2: 'Otra cosa' } }], [5, 132, 9, at({ 4: { 2: 'run_command', 3: '{}' } })]]);
  const next = read().find((s) => s.id === 'antigravity:a');
  assert.deepEqual([kinds(next), next.waitingFor, next.steps], [['user', 'say', 'tool', 'tool', 'err', 'user', 'tool'], 'approval', 3]);
  assert.deepEqual(fs.readdirSync(path.join(HOME, '.gemini', 'antigravity', 'conversations')).filter((f) => !f.endsWith('.db')), [], 'no deja archivos al lado');
});

test('sin carpetas de ninguna herramienta no falla ni las da por instaladas', () => {
  const { found, sessions } = collectSessions(now);
  assert.deepEqual([found, sessions], [{ claude: false, codex: false, antigravity: false }, []]);
});

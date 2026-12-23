import './home.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { event, taskOf, toolEvent } from '../../backend/lib/events.mjs';
import { createSignals, detectCollisions, detectLoop } from '../../backend/lib/signals.mjs';
import { statusPhrase } from '../../shared/status.js';
import { untilText } from '../../shared/format.js';
import { actOf } from '../../shared/tools.js';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, now = Date.now();
const signals = createSignals({ get: () => ({ contextWarnTokens: 125_000 }) });
const session = (events, more) => ({ id: 'c:1', tool: 'claude', kind: 'agent', project: 'app', cwd: '/r/app', state: 'idle', lastActive: events.at(-1)?.t ?? now, events, ...more });
const one = (events, more) => signals([session(events, more)], now)[0];
const status = (events, more) => one(events, more).status ?? null;
const phrase = (events, more, max) => statusPhrase(one(events, more), {}, now, max).text;
const old = now - 20 * DAY, done = event(now - DAY, 'say', 'Listo', { end: true });
const bash = (command, t = old, more) => ({ ...toolEvent(t, 'Bash', { command }), ...more });
const working = { state: 'working' };

test('ningún estado caduca por tiempo y todos acaban al resolverse', () => {
  const err = event(old, 'err', 'Falló', { of: 'Bash npm run lint -- --fix' });
  assert.equal(status([bash('npm run lint'), err]), 'error');
  assert.equal(phrase([bash('npm run lint'), err]), 'Error en npm run lint');
  assert.equal(status([err, done]), null);
  assert.equal(status([err], working), null, 'si sigue trabajando, ya lo está resolviendo');
  assert.equal(status([event(old, 'err', 'Sin conexión', { end: true })], working), 'error');

  const ask = event(old, 'say', '¿Sigo?', { end: true, ask: true });
  assert.equal(status([ask]), 'waiting');
  assert.equal(phrase([ask]), 'Espera tu respuesta');
  assert.equal(status([ask, event(now, 'user', 'sí')]), null);
  assert.equal(status([bash('rm x')], { waitingFor: 'approval' }), 'waiting');
  assert.equal(phrase([bash('rm x')], { waitingFor: 'approval' }), 'Necesita tu aprobación');

  assert.equal(status([bash('git push')]), 'shipped');
  assert.equal(status([bash('git push'), done]), null);
  assert.equal(status([bash('git push')], { closed: true }), null, 'una conversación cerrada no deja nada a medias');
  assert.equal(status([done], { ctx: { used: 125_000, max: 1e6 } }), 'context');
  assert.equal(status([done], { ctx: { used: 124_999, max: 1e6 } }), null);
});

test('límite de uso: hasta su hora de renovación, hasta que la cuenta tenga margen o hasta que vuelva a trabajar', () => {
  const hit = (more) => event(now - HOUR, 'quota', 'Límite de 5h', more), until = now + HOUR;
  assert.equal(status([hit({ until })]), 'quota');
  assert.equal(phrase([hit({ until })]), `Límite de 5h hasta ${untilText(until, now)}`);
  assert.equal(status([hit({ until: now - 1 })]), null);
  assert.equal(status([hit({ until }), bash('ls', now), done]), null);
  const limits = (pct, resetsAt) => ({ limits: { h5: { pct, resetsAt }, updatedAt: now } });
  assert.equal(status([hit()], limits(100, until)), 'quota');
  assert.equal(status([hit()], limits(12, until)), null);
  const other = session([event(now - 5 * MIN, 'say', 'ya puedo')], { id: 'c:2' });
  assert.equal(signals([session([hit()]), other], now)[0].status, undefined, 'otra conversación de la cuenta ya trabaja');
  assert.equal(signals([session([hit()]), { ...other, tool: 'codex' }], now)[0].status, 'quota');
});

test('bucles: la misma llamada exacta tres veces o tres errores; ni comandos parecidos ni esperas', () => {
  const at = (list) => list.map((e, i) => ({ ...e, t: now - (9 - i) * MIN }));
  const same = at([bash('npm run lint'), bash('npm run lint'), bash('npm run lint')]);
  assert.deepEqual(detectLoop(same), { reason: 'repeat', target: 'Bash npm run lint', count: 3 });
  assert.equal(phrase(same, working), 'En bucle, repite npm run lint');
  assert.equal(status([...same, done]), null);
  const long = 'cd "/una/carpeta/con/un/nombre/larguísimo/para/llenar/la/línea" && ';
  assert.equal(detectLoop([1, 2, 3].map((i) => bash(`${long}node paso${i}.mjs`))), null);
  assert.equal(detectLoop([1, 2, 3].map(() => toolEvent(now, 'TaskOutput', { id: 1 }))), null);
  assert.equal(detectLoop([1, 2, 3].map(() => toolEvent(now, 'computer', { action: 'wait', duration: 5 }))), null);
  const errs = at([event(0, 'err', 'ECONNREFUSED'), bash('ls'), event(0, 'err', 'ECONNREFUSED'), event(0, 'err', 'ECONNREFUSED')]);
  assert.equal(detectLoop(errs).reason, 'errors');
  assert.equal(phrase(errs, working), 'En bucle, 3 errores seguidos');
});

test('colisiones: conversaciones distintas en la misma carpeta, nunca un agente con sus subagentes', () => {
  const s = (id, more) => ({ id, title: id, tool: 'claude', kind: 'agent', cwd: '/r/app', state: 'working', lastActive: now, events: [], ...more });
  const family = [s('p'), s('hijo', { kind: 'thread', parentId: 'p' })];
  assert.equal(detectCollisions(family, now).size, 0);
  assert.equal(detectCollisions(['a', 'b'].map((n) => s(n, { parentId: 'fuera' })), now).size, 0, 'hermanos cuyo padre no está a la vista');
  const hits = detectCollisions([...family, s('x', { tool: 'codex' })], now);
  assert.deepEqual([hits.get('x').count, hits.get('x').peers.map((p) => p.id), hits.get('hijo').peers.map((p) => p.id)], [2, ['p'], ['x']]);
  assert.equal(detectCollisions([s('a'), s('b', { state: 'idle' })], now).size, 0);
  assert.equal(detectCollisions([s('a'), s('b', { cwd: '/r/otra' })], now).size, 0);
  assert.deepEqual(signals([s('a'), s('b')], now).map((x) => [x.status, statusPhrase(x).text]), [['collision', 'Coincide con otro agente'], ['collision', 'Coincide con otro agente']]);
});

test('tipo de tarea: cuenta el programa que se lanza, no las palabras que nombra', () => {
  for (const [command, task] of [
    ['cd app && git commit -m "arregla el build"', 'shipped'], ['npm test 2>&1 | tail -5', 'debug'], ['CI=1 npx playwright test', 'debug'], ['node --test', 'debug'], ['pnpm run build', 'build'], ['npm test && git push', 'shipped'],
    ['vercel --prod', 'deploy'], ['docker build -t x .', 'build'], ['npm audit', 'security'], ['npx lighthouse http://localhost', 'seo'], ['python3 -m pytest', 'debug'],
    ['grep -rn "npm test|git push" .', undefined], ["cat > a.sh <<'EOF'\ngit push\nEOF", undefined], ['cat <<EOF > a.txt && npm test\ngit push\nEOF', 'debug'], ['grep x <<< foo && npm run build', 'build'], ['echo "git push', undefined], ['echo git push', undefined], ['ls make', undefined], ['git status', undefined], ['makeup', undefined], ['', undefined],
  ]) assert.equal(taskOf(command), task, command);
});

test('textos enormes y repetitivos: no dejan pensando al servidor', () => {
  const t0 = performance.now();
  for (const bit of ['a', ' ', '\n', '\\', '\\"', '"', "'", '<<a', '<<a\n', '[', '[a](', '**a', 'a/', 'A=1 ', 'cd a && ']) {
    for (const head of ['', 'cmd:"', 'node ']) {
      const text = head + bit.repeat(100_000 / bit.length);
      toolEvent(1, 'Bash', { command: text }); toolEvent(1, 'exec', text); toolEvent(1, 'apply_patch', text); event(1, 'say', text);
    }
  }
  assert.ok(performance.now() - t0 < 8000, `${Math.round(performance.now() - t0)} ms`);
});

test('frases: dicen qué hace cada herramienta y caben en una línea', () => {
  const doing = (name, input, more) => phrase([toolEvent(now, name, input)], { ...working, ...more });
  assert.equal(doing('Edit', { file_path: '/r/app/menu.js' }), 'Editando menu.js');
  assert.equal(doing('read_file', { Path: 'C:\\r\\menu.js' }), 'Leyendo menu.js');
  assert.equal(doing('Bash', { command: 'cd "/r/app" && node scripts/una-ruta-larga/compilar.mjs --rapido' }), 'Ejecutando node compilar.mjs');
  assert.equal(doing('mcp__servidor__accion', {}), 'Usando servidor.accion');
  assert.equal(doing('Bash', { command: 'npm test' }), 'Pasando los tests de app');
  assert.equal(phrase([toolEvent(now - 5 * MIN, 'Read', { file_path: '/a.js' })], working), 'Pensando');
  assert.equal(phrase([{ ...bash('sleep 900', now - 5 * MIN), open: true }], working), 'Ejecutando sleep 900');
  assert.equal(phrase([event(now - 3 * HOUR, 'say', 'x', { end: true })]), 'Hace 3 horas');
  assert.equal(phrase([event(now, 'quota', 'Límite semanal', { until: now + 3 * DAY })], {}, 24), 'Límite semanal');
  assert.equal(phrase([done], { ctx: { used: 200_000, max: 1e6 }, compact: { at: 400_000 } }), 'Contexto al 50%');
  assert.equal(phrase([done], { ctx: { used: 200_000, max: 1e6 } }), 'Contexto al 20%', 'el mismo texto si no se sabe cuándo compactará');
  assert.equal(phrase([done], { ctx: { used: 390_000, max: 1e6 }, compact: { at: 400_000 } }), 'A punto de compactar');
  assert.deepEqual(['Edit', 'apply_patch', 'grep_search', 'exec_command', 'invoke_subagent', 'otra'].map(actOf), ['edit', 'edit', 'search', 'run', 'agent', 'use']);
});

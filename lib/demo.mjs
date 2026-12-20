// Datos sintéticos para ver la lienzo en acción sin sesiones reales.
import { SEC, MIN } from './util.mjs';

const TOOLS = {
  local: ['generate', 'embed', 'chat', 'tool_call'],
  claude: ['Read', 'Edit', 'Bash', 'Grep', 'Write', 'Task', 'WebFetch'],
  codex: ['shell', 'apply_patch', 'read_file', 'update_plan'],
  antigravity: ['browser', 'run_command', 'write_to_file', 'view_file'],
};
const FILES = ['server.mjs', 'App.tsx', 'schema.sql', 'app.js', 'router.ts', 'Dockerfile', 'README.md', 'tests/api.spec.ts', 'theme.css', 'agent.py'];
const SAYS = ['Voy a refactorizar el módulo antes de tocar los tests.', 'Los tests pasan. Siguiente: revisar la migración.', 'Encontré la causa: una condición de carrera en el watcher.', 'Plan listo, empiezo por la capa de datos.', 'Compilación limpia. Preparando el resumen.'];
// [tool, título, proyecto (null = conversación suelta), modelo, tipo, padre(índice)]
const SEED = [
  ['claude', 'Rediseñar el dashboard de facturación', 'billing-web', 'claude-opus-5-5'],
  ['claude', 'Revisar PR de pagos', 'billing-web', 'claude-sonnet-5-5'],
  ['codex', 'Arreglar flaky tests de e2e', 'billing-web', 'gpt-5.5-codex'],
  ['claude', 'subagente: auditar migraciones', 'billing-web', 'claude-haiku-5-5', 'thread', 0],
  ['claude', 'Migrar auth a passkeys', 'identity', 'claude-opus-5-5'],
  ['codex', 'Endpoint de webhooks', 'identity', 'gpt-5.5-codex'],
  ['codex', 'API de verificación', 'identity', 'gpt-5.5-codex', 'api', 4],
  ['claude', 'Portfolio: animaciones del hero', 'Portfolio', 'claude-sonnet-5-5'],
  ['codex', 'Revisar portfolio y experiencia', 'Portfolio', 'gpt-5.5-codex'],
  ['antigravity', 'Prototipo de onboarding', 'Portfolio', 'gemini-3-pro'],
  ['antigravity', 'subagente: navegador', 'Portfolio', 'gemini-3-pro', 'thread', 9],
  ['local', 'Ollama · llama3 resumen', 'Portfolio', 'llama3:8b', 'local', 7],
  ['antigravity', 'Island Visuals And Initial Setup', 'flags.flags', 'gemini-3-pro'],
  ['antigravity', 'subagente: browser', 'flags.flags', 'gemini-3-flash', 'thread', 12],
  ['codex', 'Modulariza la escena demo', 'flags.flags', 'gpt-5.5-codex'],
  ['claude', 'Optimizar consultas del feed', 'feed-api', 'claude-opus-5-5'],
  ['local', 'Embeddings locales', 'feed-api', 'nomic-embed', 'local', 15],
  ['antigravity', 'Investigar caída de latencia', 'edge-proxy', 'gemini-3-flash'],
  ['codex', 'Script de importación CSV', 'ops-tools', 'gpt-5.5-codex'],
  ['claude', 'Escribir docs del SDK', 'sdk-js', 'claude-haiku-5-5'],
  ['claude', 'Limpiar flags obsoletos', null, 'claude-sonnet-5-5'],
  ['antigravity', 'Mapa de arquitectura', null, 'gemini-3-pro'],
  ['codex', 'Configura notificaciones', null, 'gpt-5.5-codex'],
  ['claude', 'Idea: agente de revisión nocturna', null, 'claude-opus-5-5'],
];
const rnd = (a) => a[Math.floor(Math.random() * a.length)];

export function createDemo() {
  const t0 = Date.now();
  const list = SEED.map(([tool, title, project, model, kind, parent], i) => {
    const mode = ['work', 'work', 'idle', 'work', 'idle', 'away', 'work', 'idle', 'work', 'away', 'idle', 'work', 'work', 'idle', 'away', 'idle', 'work', 'idle', 'away', 'idle', 'away', 'work', 'idle', 'away'][i];
    return { id: `${tool}:demo-${i}`, kind: kind || 'agent', parentId: parent != null ? `${SEED[parent][0]}:demo-${parent}` : null, tool, title, project: project || '', cwd: project ? `/Users/you/code/${project}` : '', model, mode, steps: 20 + Math.floor(Math.random() * 300), ctx: tool === 'antigravity' ? null : { used: 20000 + Math.random() * 140000, max: 200000 }, status: null, archived: i % 8 === 7, events: [], pulses: [], last: t0 - (mode === 'work' ? 2 * SEC : mode === 'idle' ? 3 * MIN : 40 * MIN) };
  });
  const push = (s, kind, text, t) => { s.events.push({ t, kind, text }); s.events = s.events.slice(-14); s.pulses.push(t); s.pulses = s.pulses.slice(-500); };
  // historial para la línea de tiempo
  for (const s of list) for (let k = 0; k < 40; k++) { const t = t0 - Math.random() * 55 * MIN; s.pulses.push(t); }
  let tick = 0;
  return function snapshot(now = Date.now()) {
    tick++;
    for (const s of list) {
      if (Math.random() < 0.025) s.status = rnd([null, null, 'waiting', 'error', 'done', 'shipped', 'context', 'quota', 'debug', 'build']);
      if (Math.random() < 0.02) s.mode = rnd(['work', 'work', 'idle', 'away']);
      if (s.mode === 'work' && Math.random() < 0.5) {
        const tool = rnd(TOOLS[s.tool]);
        push(s, Math.random() < 0.15 ? 'say' : 'tool', Math.random() < 0.15 ? rnd(SAYS) : `${tool} ${rnd(FILES)}`, now);
        s.steps++; s.last = now;
        if (s.ctx) s.ctx.used = Math.min(s.ctx.max * 0.97, s.ctx.used + Math.random() * 3000);
      } else if (s.mode === 'idle') s.last = Math.min(s.last, now - 30 * SEC);
      else if (s.mode === 'away') s.last = Math.min(s.last, now - 30 * MIN);
    }
    return list.map((s) => ({
      id: s.id, kind: s.kind, parentId: s.parentId, tool: s.tool, title: s.title, project: s.project, cwd: s.cwd, model: s.model, ctx: s.ctx && { ...s.ctx },
      steps: s.steps, status: s.status, archived: s.archived, lastActive: s.archived ? t0 - 9 * 864e5 : s.last, events: s.events.slice(), pulses: s.pulses.slice(),
      activity: s.events.length ? s.events[s.events.length - 1].text : '',
      state: s.mode === 'work' ? 'working' : s.mode === 'idle' ? 'idle' : 'away',
    }));
  };
}

// Datos sintéticos para ver el lienzo en acción sin sesiones reales.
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
  ['claude', 'Auditar migraciones', 'billing-web', 'claude-haiku-5-5', 'thread', 0],
  ['claude', 'Migrar auth a passkeys', 'identity', 'claude-opus-5-5'],
  ['codex', 'Endpoint de webhooks', 'identity', 'gpt-5.5-codex'],
  ['codex', 'API de verificación', 'identity', 'gpt-5.5-codex', 'api', 4],
  ['claude', 'Portfolio: animaciones del hero', 'Portfolio', 'claude-sonnet-5-5'],
  ['codex', 'Revisar portfolio y experiencia', 'Portfolio', 'gpt-5.5-codex'],
  ['antigravity', 'Prototipo de onboarding', 'Portfolio', 'gemini-3-pro'],
  ['antigravity', 'Navegador', 'Portfolio', 'gemini-3-pro', 'thread', 9],
  ['local', 'Ollama · llama3 resumen', 'Portfolio', 'llama3:8b', 'local', 7],
  ['antigravity', 'Island Visuals And Initial Setup', 'flags.flags', 'gemini-3-pro'],
  ['antigravity', 'Browser', 'flags.flags', 'gemini-3-flash', 'thread', 12],
  ['codex', 'Modulariza la escena demo', 'flags.flags', 'gpt-5.5-codex'],
  ['claude', 'Optimizar consultas del feed', 'feed-api', 'claude-opus-5-5'],
  ['local', 'Embeddings locales', 'feed-api', 'nomic-embed', 'local', 15],
  ['antigravity', 'Investigar caída de latencia', 'edge-proxy', 'gemini-3-flash'],
  ['codex', 'Script de importación CSV', 'ops-tools', 'gpt-5.5-codex'],
  ['claude', 'Escribir docs del SDK', 'sdk-js', 'claude-haiku-5-5'],
];
const DEMO_GIT = {
  'billing-web': { isRepo: true, branch: 'feat/billing-v2', dirty: 4, staged: 1, unstaged: 2, untracked: 1, ahead: 2, behind: 0 },
  identity: { isRepo: true, branch: 'feat/passkeys', dirty: 2, staged: 0, unstaged: 2, untracked: 0, ahead: 1, behind: 0 },
  Portfolio: { isRepo: true, branch: 'main', dirty: 3, staged: 1, unstaged: 2, untracked: 0, ahead: 0, behind: 0 },
  'flags.flags': { isRepo: true, branch: 'dev/islands', dirty: 1, staged: 0, unstaged: 1, untracked: 0, ahead: 3, behind: 0 },
  'feed-api': { isRepo: true, branch: 'perf/queries', dirty: 0, staged: 0, unstaged: 0, untracked: 0, ahead: 0, behind: 1 },
  'edge-proxy': { isRepo: true, branch: 'fix/latency', dirty: 1, staged: 0, unstaged: 1, untracked: 0, ahead: 0, behind: 0 },
  'ops-tools': { isRepo: true, branch: 'main', dirty: 0, staged: 0, unstaged: 0, untracked: 0, ahead: 0, behind: 0 },
  'sdk-js': { isRepo: true, branch: 'docs/sdk', dirty: 2, staged: 2, unstaged: 0, untracked: 0, ahead: 1, behind: 0 },
};
const rnd = (a) => a[Math.floor(Math.random() * a.length)];

export function createDemo() {
  const t0 = Date.now();
  const list = SEED.map(([tool, title, project, model, kind, parent], i) => {
    const mode = ['work', 'work', 'idle', 'work', 'idle', 'away', 'work', 'work', 'work', 'away', 'idle', 'work', 'work', 'idle', 'away', 'idle', 'work', 'idle', 'away', 'idle'][i] || 'idle';
    const hasCtx = tool === 'claude' || tool === 'codex';
    const max = tool === 'codex' ? 258_400 : 200_000;
    const used = hasCtx ? Math.round(28_000 + ((i * 23_700) % 135_000)) : 0;
    const cacheRatio = tool === 'claude' ? 0.84 : tool === 'codex' ? 0.72 : 0;
    const readTok = Math.round(used * cacheRatio);
    return {
      id: `${tool}:demo-${i}`,
      kind: kind || 'agent',
      parentId: parent != null ? `${SEED[parent][0]}:demo-${parent}` : null,
      tool,
      title,
      project: project || '',
      cwd: project ? `/Users/demo/code/${project}` : '',
      branch: DEMO_GIT[project]?.branch || '',
      git: DEMO_GIT[project] || null,
      model,
      mode,
      steps: 20 + Math.floor(Math.random() * 300),
      ctx: hasCtx ? { used, max } : null,
      cache: hasCtx ? { read: readTok, write: Math.round(used * 0.08), input: Math.max(0, used - readTok), ratio: cacheRatio } : null,
      usage5h: hasCtx ? { tokens: used * 3, cacheRead: readTok * 3, cacheTotal: used * 3 } : null,
      usage24h: hasCtx ? { tokens: used * 5, cacheRead: readTok * 5, cacheTotal: used * 5 } : null,
      usage7d: hasCtx ? { tokens: used * 9, cacheRead: readTok * 9, cacheTotal: used * 9 } : null,
      rateLimits: tool === 'codex' ? { primary: { pct: 46, windowMin: 300, resetsAt: t0 + 2 * 3600e3 }, secondary: { pct: 28, windowMin: 10080, resetsAt: t0 + 4 * 86400e3 }, updatedAt: t0 } : null,
      status: null,
      archived: i % 8 === 7,
      events: [],
      pulses: [],
      last: t0 - (mode === 'work' ? 2 * SEC : mode === 'idle' ? 3 * MIN : 40 * MIN),
    };
  });
  const push = (s, kind, text, t) => { s.events.push({ t, kind, text }); s.events = s.events.slice(-14); s.pulses.push(t); s.pulses = s.pulses.slice(-500); };
  for (const s of list) for (let k = 0; k < 40; k++) { const t = t0 - Math.random() * 55 * MIN; s.pulses.push(t); }
  // Simula un bucle en la sesión de identity/codex para que se aprecie en demo
  const loopDemo = list[5];
  if (loopDemo) {
    for (let k = 0; k < 4; k++) push(loopDemo, 'tool', 'shell npm test tests/webhooks.spec.ts', t0 - (4 - k) * 8 * SEC);
    push(loopDemo, 'err', 'Error: ECONNREFUSED 127.0.0.1:5432', t0 - 2 * SEC);
    loopDemo.last = t0 - 2 * SEC;
  }
  return function snapshot(now = Date.now()) {
    for (const s of list) {
      if (Math.random() < 0.015) s.status = rnd([null, null, 'waiting', 'error', 'done', 'shipped', 'context', 'quota', 'debug', 'build']);
      if (Math.random() < 0.015) s.mode = rnd(['work', 'work', 'idle', 'away']);
      if (s.mode === 'work' && Math.random() < 0.5) {
        const tool = rnd(TOOLS[s.tool]);
        push(s, Math.random() < 0.15 ? 'say' : 'tool', Math.random() < 0.15 ? rnd(SAYS) : `${tool} ${rnd(FILES)}`, now);
        s.steps++; s.last = now;
        if (s.ctx) s.ctx.used = Math.min(s.ctx.max * 0.97, s.ctx.used + Math.random() * 3000);
      } else if (s.mode === 'idle') s.last = Math.min(s.last, now - 30 * SEC);
      else if (s.mode === 'away') s.last = Math.min(s.last, now - 30 * MIN);
    }
    return list.map((s) => ({
      id: s.id, kind: s.kind, parentId: s.parentId, tool: s.tool, title: s.title, project: s.project, cwd: s.cwd,
      branch: s.branch, git: s.git, model: s.model, ctx: s.ctx && { ...s.ctx }, cache: s.cache && { ...s.cache },
      usage5h: s.usage5h, usage24h: s.usage24h, usage7d: s.usage7d, rateLimits: s.rateLimits,
      steps: s.steps, status: s.status, archived: s.archived, lastActive: s.archived ? t0 - 9 * 864e5 : s.last,
      events: s.events.slice(), pulses: s.pulses.slice(),
      activity: s.events.length ? s.events[s.events.length - 1].text : '',
      state: s.mode === 'work' ? 'working' : s.mode === 'idle' ? 'idle' : 'away',
    }));
  };
}

// Todas las conversaciones de proyecto, con la misma forma vengan de donde vengan.
import { collectAntigravity } from './antigravity.mjs';
import { collectClaude } from './claude.mjs';
import { collectCodex } from './codex.mjs';
import { filesIn, publicEvents } from './events.mjs';
import { titleOf } from './names.mjs';
import { usageOf } from './logs.mjs';
import { DAY, base, clip, isProjectDir } from './util.mjs';

const MAX_AGE = 60 * DAY;
const MAX_SHOWN = 1500; // acciones que se mandan a la ficha
const READERS = { claude: collectClaude, codex: collectCodex, antigravity: collectAntigravity };
const books = new Map(); // id -> libro
const dirs = new Map();  // carpeta -> ¿es de proyecto?
const inProject = (cwd) => { if (!dirs.has(cwd)) dirs.set(cwd, isProjectDir(cwd)); return dirs.get(cwd); };

/** { sessions, found: { claude, codex, antigravity } }, con detalles internos que `snapshot` quita al enviarlas. */
export function collectSessions(now = Date.now()) {
  const found = {}, sessions = [];
  books.clear();
  for (const [tool, collect] of Object.entries(READERS)) {
    let list = null;
    try { list = collect(now, now - MAX_AGE); } catch (e) { console.error(`No se pudo leer ${tool}:`, e.message); }
    found[tool] = Boolean(list);
    for (const { b, working, ...s } of list || []) {
      if (books.has(s.id) || !inProject(s.cwd)) continue;
      books.set(s.id, b);
      sessions.push({
        ...s, state: working ? 'working' : 'idle', project: base(s.cwd), title: clip(titleOf(s.id, s.title), 200), model: clip(s.model, 80), effort: clip(b.effort, 20), branch: clip(b.branch, 120), ctx: b.ctx, cache: b.cache, limits: b.limits, compacted: b.compacted,
        steps: b.steps, firstActive: b.first || s.lastActive, usage: usageOf(b, now), events: b.events.slice(-14),
        kind: s.parentId ? 'thread' : 'agent',
      });
    }
  }
  return { found, sessions };
}

/** Todo lo que se recuerda de un agente: sus últimas 24 h, o sus últimas 100 acciones si hizo menos. */
export const eventsOf = (s) => books.get(s.id)?.events || s.events || [];

export function sessionDetail(id, session) {
  const all = eventsOf(session || { id }), since = (all.at(-1)?.t || 0) - DAY; // sus últimas 24 h, aunque lleve días parado
  const events = all.slice(Math.max(all.length - MAX_SHOWN, all.findIndex((e) => e.t >= since)));
  return { id, events: publicEvents(events, MAX_SHOWN, 140), files: filesIn(events) };
}

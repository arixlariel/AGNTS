// Foto del estado de todos los agentes. La comparten el servidor web, la vista embebida y la terminal.
import { TOOL_NAME, isAlertStatus } from '../public/palette.js';
import { listClaims } from './claims.mjs';
import { createCompaction } from './compaction.mjs';
import { createDemo } from './demo.mjs';
import { publicEvents } from './events.mjs';
import { createGitMonitor } from './git.mjs';
import { localModels } from './local.mjs';
import { createProjectResolver } from './projects.mjs';
import { calledApis, configuredApis } from './providers.mjs';
import { collectSessions } from './sessions.mjs';
import { createSignals, latestLimits } from './signals.mjs';
import { pathKey } from './util.mjs';

const PUBLIC = ['id', 'tool', 'kind', 'parentId', 'title', 'project', 'cwd', 'branch', 'model', 'state', 'status', 'waitingFor', 'steps', 'ctx', 'compact', 'cache', 'loop', 'collision', 'hitlPending', 'git', 'firstActive', 'lastActive', 'archived'];
const publicSession = (s) => ({ ...Object.fromEntries(PUBLIC.filter((k) => s[k]).map((k) => [k, s[k]])), events: publicEvents(s.events, 14, 110) });

function harnessOf(id, sessions, found, limits, now) {
  const mine = sessions.filter((s) => s.tool === id && s.kind !== 'api'), used = mine.filter((s) => s.usage);
  const sum = (k) => used.reduce((n, s) => n + s.usage[k], 0), input = sum('input');
  // pasada la hora de renovación el límite vuelve a cero; Claude solo informa cuando se agota, así que entonces no se sabe
  const quota = (w) => (!w ? null : !(w.resetsAt <= now) ? w : id === 'claude' ? null : { pct: 0, resetsAt: null });
  return {
    id, label: TOOL_NAME[id], active: Boolean(found[id] || mine.length), sessions: mine.length,
    working: mine.filter((s) => s.state === 'working').length, alerts: mine.filter((s) => isAlertStatus(s.status)).length,
    quota5h: quota(limits[id]?.h5), quotaWeek: quota(limits[id]?.week),
    tokens5h: used.length ? sum('h5') : null, tokens7d: used.length ? sum('d7') : null, cacheHitPct: input ? Math.round((sum('read') / input) * 100) : null,
  };
}

/** Cada petición de permiso va a su conversación; si aún no se conoce, a las de Claude en la misma carpeta. */
function attachHitl(sessions, pending) {
  for (const h of pending) {
    const own = sessions.filter((s) => s.id === h.sessionId);
    for (const s of own.length ? own : sessions.filter((s) => s.tool === 'claude' && h.cwd && pathKey(s.cwd) === pathKey(h.cwd))) s.hitlPending ??= h;
  }
  return sessions;
}

export function createSnapshot({ dir, config, forceDemo = false, hitl = null }) {
  const demo = createDemo(), resolveProjects = createProjectResolver(dir), addSignals = createSignals(config), addCompaction = createCompaction(), pollGit = createGitMonitor();
  return function snapshot(now = Date.now()) {
    const { found, sessions } = forceDemo ? { found: {}, sessions: [] } : collectSessions(now);
    const real = forceDemo ? [] : [...sessions, ...localModels(now), ...configuredApis()], isDemo = !real.length;
    const pending = hitl?.list() || [];
    let list = addSignals(addCompaction(attachHitl(isDemo ? demo(now) : resolveProjects(real, now), pending), now), now);
    if (!isDemo) {
      const git = pollGit(list.map((s) => s.cwd), now);
      list = [...list, ...calledApis(list, now)].map((s) => (git[s.cwd] ? { ...s, git: git[s.cwd], branch: git[s.cwd].branch || s.branch } : s));
    }
    const limits = latestLimits(list);
    return {
      now, demo: isDemo, harnesses: Object.keys(TOOL_NAME).map((id) => harnessOf(id, list, found, limits, now)),
      hitl: pending, claims: listClaims(dir, now), sessions: list.sort((a, b) => b.lastActive - a.lastActive).map(publicSession),
    };
  };
}

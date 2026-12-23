// Consultas para agentes: qué hacen los demás, ficha de un proyecto y relevo de una conversación. Las usan cli.mjs y mcp.mjs.
import { isAlertStatus } from '../../shared/palette.js';
import { claim, claimIsFor, listClaims, moveClaims, release } from './claims.mjs';
import { createFolders } from './folders.mjs';
import { isRaw, setName } from './names.mjs';
import { matchProjectFocus } from './projects.mjs';
import { eventsOf, sessionDetail } from './sessions.mjs';
import { clip, isVirtualCwd, pathKey } from './util.mjs';

const pick = (o, keys) => (o ? Object.fromEntries(keys.map((k) => [k, o[k] ?? null])) : null);
const gitOf = (g) => pick(g, ['branch', 'dirty', 'staged', 'unstaged', 'untracked', 'ahead', 'behind']);
const isAlert = (s) => isAlertStatus(s.status);
const count = (list, test) => list.filter(test).length;
const working = (s) => s.state === 'working';
const agents = (snap) => snap.sessions.filter((s) => s.kind !== 'api');
const has = (text, part) => String(text || '').toLowerCase().includes(String(part).toLowerCase());

const alertOf = (s) => pick(s, ['id', 'tool', 'project', 'title', 'state', 'status', 'loop', 'collision']);
const summary = (s) => ({
  ...alertOf(s), ...pick(s, ['kind', 'parentId', 'cwd', 'branch', 'model', 'effort', 'steps', 'lastActive']),
  ctx: s.ctx?.max ? { used: s.ctx.used, max: s.ctx.max, pct: Math.round((s.ctx.used / s.ctx.max) * 100), compactAt: s.compact?.at ?? null } : null,
  cacheHitPct: s.cache ? Math.round(s.cache.ratio * 100) : null,
  lastEvent: pick(s.events.at(-1), ['t', 'kind', 'text']),
});

function status(snap, { tool = '', project = '', onlyActive = false } = {}) {
  const list = agents(snap).filter((s) => (!tool || s.tool === tool) && (!project || has(s.project, project) || has(s.cwd, project)) && (!onlyActive || working(s) || isAlert(s)));
  const groups = Object.values(Object.groupBy(list, (s) => (isVirtualCwd(s.cwd) ? s.project : pathKey(s.cwd))));
  const projects = groups.map((l) => ({
    project: l[0].project, cwd: isVirtualCwd(l[0].cwd) ? null : l[0].cwd, sessions: l.length, working: count(l, working), alerts: count(l, isAlert),
    tools: [...new Set(l.map((s) => s.tool))], git: gitOf(l[0].git), claims: count(snap.claims, (c) => claimIsFor(c, l[0])), lastActive: Math.max(...l.map((s) => s.lastActive)),
  })).sort((a, b) => b.working - a.working || b.alerts - a.alerts || b.lastActive - a.lastActive);
  const alerts = list.filter(isAlert).map(alertOf);
  return {
    now: snap.now, demo: snap.demo,
    totals: { sessions: list.length, working: count(list, working), alerts: alerts.length, projects: projects.length, claims: snap.claims.length },
    harnesses: snap.harnesses.filter((h) => h.active && (!tool || h.id === tool)).map(({ active, ...h }) => h),
    projects, alerts, claims: snap.claims,
  };
}

/** Conversaciones de un proyecto, la más reciente primero: por su ruta, por su nombre o por parte de él. */
function inProject(snap, { cwd, project }) {
  const all = agents(snap), hint = String(cwd || project || '').trim();
  if (!hint) return [];
  const focus = matchProjectFocus(all, hint, false);
  const list = focus ? all.filter((s) => pathKey(s.cwd) === pathKey(focus.cwd)) : all.filter((s) => has(s.project, hint) || has(s.cwd, hint));
  return list.sort((a, b) => b.lastActive - a.lastActive);
}

function brief(snap, { project = '', cwd = null } = {}) {
  const list = inProject(snap, { project, cwd }), at = list[0] || { project, cwd };
  const sessions = list.map(summary), alerts = sessions.filter(isAlert), claims = snap.claims.filter((c) => claimIsFor(c, at));
  const files = new Set(list.slice(0, 3).flatMap((s) => sessionDetail(s.id, s).files));
  return {
    found: list.length > 0, now: snap.now, project: at.project, cwd: at.cwd, git: gitOf(at.git),
    counts: { total: list.length, working: count(list, working), alerts: alerts.length, claims: claims.length },
    sessions, recentFiles: [...files].slice(0, 30), alerts, claims,
  };
}

function handoff(snap, { id = '', project, cwd, limit = 25 } = {}) {
  const all = agents(snap), s = id ? all.find((x) => x.id === id) : inProject(snap, { project, cwd })[0];
  if (!s) return { found: false, error: id ? `sesión no encontrada: ${id}` : 'no se encontró ninguna sesión para ese proyecto' };
  const { events, files } = sessionDetail(s.id, s), brief = (x) => pick(x, ['id', 'title', 'tool', 'state', 'status']);
  return {
    found: true, now: snap.now, session: summary(s), git: gitOf(s.git),
    hierarchy: { parent: brief(all.find((x) => x.id === s.parentId)), children: all.filter((x) => x.parentId === s.id).map(brief) },
    claims: snap.claims.filter((c) => claimIsFor(c, s)), files,
    timeline: events.slice(-Math.max(1, Math.min(100, Number(limit) || 25))).map((e) => pick(e, ['t', 'kind', 'text'])),
  };
}

/** Conversaciones sin un nombre de verdad, con lo que se pidió en ellas, para que un agente se lo ponga. */
function unnamed(snap) {
  const list = agents(snap).filter((s) => s.kind === 'agent' && isRaw(s.title));
  return { ok: true, sessions: list.map((s) => ({ ...pick(s, ['id', 'project', 'title']), asked: eventsOf(s).filter((e) => e.kind === 'user').slice(0, 5).map((e) => clip(e.text, 300)) })) };
}
function rename(snap, { id = '', name = '' }) {
  const s = agents(snap).find((x) => x.id === id);
  return s ? setName(id, name, s.title) : { ok: false, error: `sesión no encontrada: ${id}` };
}

/** Operaciones disponibles, iguales desde la terminal y desde MCP. */
export function createOffice({ dir, snapshot }) {
  const folders = createFolders(dir);
  const today = (a = {}) => ({ ...a, ...(a.cwd && { cwd: folders.now(a.cwd) }), ...(a.project && { project: folders.now(a.project) }) });
  const settle = () => { for (const { cwd } of listClaims(dir)) if (cwd && folders.now(cwd) !== cwd) moveClaims(dir, cwd, folders.now(cwd)); };
  return {
    status: (a) => status(snapshot(), a),
    brief: (a) => brief(snapshot(), today(a)),
    handoff: (a) => handoff(snapshot(), today(a)),
    claim: (a) => { settle(); return claim(dir, today(a)); },
    release: (a) => { settle(); return release(dir, today(a)); },
    unnamed: () => unnamed(snapshot()),
    rename: (a) => rename(snapshot(), a),
    claims: () => { settle(); return { ok: true, claims: listClaims(dir) }; },
  };
}

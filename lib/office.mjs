// Oficina de agentes para agentes: consultas compactas (status, brief, handoff) y reservas efímeras compartidas (claims).
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { pathKey, isVirtualCwd, base } from './util.mjs';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';
import { readSessionDetail } from './collectors.mjs';
import { matchProjectFocus } from './projects.mjs';

const CLAIMS_FILE = 'canvas.claims.json';
const DEFAULT_TTL_MIN = 30;
const MIN_TTL_MIN = 1;
const MAX_TTL_MIN = 240;
const MAX_CLAIMS = 200;
const ALERT_SET = new Set(['waiting', 'error', 'loop', 'collision', 'quota', 'context']);

function normText(v, max = 200) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function normScope(scope) {
  const s = normText(scope, 200).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  return s || '*';
}

export function scopesOverlap(a, b) {
  const na = normScope(a).toLowerCase();
  const nb = normScope(b).toLowerCase();
  if (na === '*' || nb === '*' || na === 'all' || nb === 'all') return true;
  if (na === nb) return true;
  return na.startsWith(nb + '/') || nb.startsWith(na + '/');
}

function targetKeyOf({ cwd, project }) {
  if (cwd && !isVirtualCwd(cwd)) return 'cwd:' + pathKey(cwd);
  return 'proj:' + normText(project, 160).toLowerCase();
}

export function claimMatchesTarget(claim, { cwd, project }) {
  if (claim.cwd && cwd && !isVirtualCwd(claim.cwd) && !isVirtualCwd(cwd)) {
    return pathKey(claim.cwd) === pathKey(cwd);
  }
  if (claim.project && project) {
    return claim.project.toLowerCase() === String(project).toLowerCase();
  }
  if (claim.cwd && project) return base(claim.cwd).toLowerCase() === String(project).toLowerCase();
  if (claim.project && cwd && !isVirtualCwd(cwd)) return claim.project.toLowerCase() === base(cwd).toLowerCase();
  return false;
}

export function readClaims(root, now = Date.now()) {
  if (!root) return [];
  const raw = readJsonCached(path.join(root, CLAIMS_FILE), () => []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c) => c && typeof c === 'object' && typeof c.id === 'string' && Number(c.expiresAt) > now)
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
}

function writeClaims(root, list) {
  writeJsonAtomic(path.join(root, CLAIMS_FILE), list.slice(0, MAX_CLAIMS), true);
}

export function formatClaimPublic(c, now = Date.now()) {
  return {
    id: c.id,
    agent: c.agent,
    project: c.project,
    cwd: c.cwd || null,
    scope: c.scope,
    note: c.note || '',
    createdAt: c.createdAt,
    expiresAt: c.expiresAt,
    expiresInMin: Math.max(0, Math.ceil((c.expiresAt - now) / 60_000)),
  };
}

export function upsertClaim(root, input = {}, now = Date.now()) {
  const agent = normText(input.agent, 80);
  const cwd = normText(input.cwd, 320);
  const project = normText(input.project, 160) || (cwd && !isVirtualCwd(cwd) ? base(cwd) : '');
  if (!agent) return { ok: false, error: 'falta agent (identificador del agente que reserva)' };
  if (!cwd && !project) return { ok: false, error: 'falta project o cwd' };
  const scope = normScope(input.scope);
  const note = normText(input.note, 240);
  const ttlMin = Math.max(MIN_TTL_MIN, Math.min(MAX_TTL_MIN, Number(input.ttlMin) || DEFAULT_TTL_MIN));
  const expiresAt = now + ttlMin * 60_000;
  const tKey = targetKeyOf({ cwd, project });

  const active = readClaims(root, now);
  const existingIdx = active.findIndex((c) =>
    c.agent.toLowerCase() === agent.toLowerCase()
    && targetKeyOf(c) === tKey
    && normScope(c.scope).toLowerCase() === scope.toLowerCase()
  );

  let claim;
  if (existingIdx >= 0) {
    claim = { ...active[existingIdx], cwd: cwd || active[existingIdx].cwd, project: project || active[existingIdx].project, note, updatedAt: now, expiresAt };
    active[existingIdx] = claim;
  } else {
    claim = {
      id: `claim-${now.toString(36)}-${randomBytes(3).toString('hex')}`,
      agent,
      project,
      cwd: cwd || null,
      scope,
      note,
      createdAt: now,
      updatedAt: now,
      expiresAt,
    };
    active.unshift(claim);
  }

  writeClaims(root, active);

  const conflicts = active
    .filter((c) => c.id !== claim.id && c.agent.toLowerCase() !== agent.toLowerCase() && claimMatchesTarget(c, claim) && scopesOverlap(c.scope, claim.scope))
    .map((c) => formatClaimPublic(c, now));

  return {
    ok: true,
    claim: formatClaimPublic(claim, now),
    conflicts,
    activeCount: active.length,
  };
}

export function releaseClaim(root, filter = {}, now = Date.now()) {
  const active = readClaims(root, now);
  const id = normText(filter.id, 80);
  const agent = normText(filter.agent, 80).toLowerCase();
  const cwd = normText(filter.cwd, 320);
  const project = normText(filter.project, 160);
  const scope = filter.scope ? normScope(filter.scope).toLowerCase() : '';

  if (!id && !agent) return { ok: false, error: 'indica id o agent para liberar una reserva' };

  const kept = [];
  const released = [];
  for (const c of active) {
    let match = false;
    if (id) {
      match = c.id === id;
    } else if (c.agent.toLowerCase() === agent) {
      const targetOk = (!cwd && !project) || claimMatchesTarget(c, { cwd, project });
      const scopeOk = !scope || normScope(c.scope).toLowerCase() === scope;
      match = targetOk && scopeOk;
    }
    if (match) released.push(formatClaimPublic(c, now));
    else kept.push(c);
  }

  writeClaims(root, kept);
  return { ok: true, released: released.length, releasedClaims: released, remaining: kept.length };
}

function summarizeSession(s) {
  const evs = s.events || [];
  const lastEvent = evs.length ? evs[evs.length - 1] : null;
  return {
    id: s.id,
    tool: s.tool,
    kind: s.kind || 'agent',
    parentId: s.parentId || null,
    title: s.title || s.id,
    project: s.project || '',
    cwd: s.cwd || null,
    branch: s.branch || s.git?.branch || null,
    model: s.model || null,
    state: s.state || 'idle',
    status: s.status || null,
    steps: s.steps || 0,
    lastActive: s.lastActive || 0,
    ctx: s.ctx ? { used: s.ctx.used, max: s.ctx.max, pct: s.ctx.max ? Math.round((s.ctx.used / s.ctx.max) * 100) : null, compactAt: s.compact?.at ?? null } : null,
    cacheHitPct: s.cache?.ratio != null ? Math.round(s.cache.ratio * 100) : (s.cache?.hitPct ?? null),
    loop: s.loop || null,
    collision: s.collision || null,
    hitlPending: s.hitlPending ? { id: s.hitlPending.id, toolName: s.hitlPending.toolName, summary: s.hitlPending.summary } : null,
    lastEvent: lastEvent ? { t: lastEvent.t || 0, kind: lastEvent.kind, text: lastEvent.text } : null,
  };
}

export function buildOfficeStatus(snap, opts = {}) {
  const now = snap.now || Date.now();
  const toolFilter = opts.tool ? String(opts.tool).toLowerCase() : '';
  const projFilter = opts.project ? String(opts.project).toLowerCase() : '';
  const onlyActive = Boolean(opts.onlyActive);

  const sessions = (snap.sessions || []).filter((s) => {
    if (s.kind === 'api') return false;
    if (toolFilter && s.tool !== toolFilter) return false;
    if (projFilter && !(s.project || '').toLowerCase().includes(projFilter) && !(s.cwd || '').toLowerCase().includes(projFilter)) return false;
    if (onlyActive && s.state !== 'working' && !s.hitlPending && !ALERT_SET.has(s.status) && !s.loop && !s.collision) return false;
    return true;
  });

  const claims = (snap.claims || []).map((c) => formatClaimPublic(c, now));
  const projMap = new Map();
  const alerts = [];

  for (const s of sessions) {
    const key = (s.cwd && !isVirtualCwd(s.cwd)) ? pathKey(s.cwd) : `proj:${(s.project || '').toLowerCase()}`;
    if (!projMap.has(key)) {
      projMap.set(key, {
        project: s.project || base(s.cwd || '') || 'Sin proyecto',
        cwd: s.cwd && !isVirtualCwd(s.cwd) ? s.cwd : null,
        sessions: 0,
        working: 0,
        alerts: 0,
        tools: new Set(),
        git: s.git ? { branch: s.git.branch, dirty: s.git.dirty, ahead: s.git.ahead, behind: s.git.behind } : null,
        lastActive: 0,
      });
    }
    const p = projMap.get(key);
    p.sessions++;
    if (s.state === 'working') p.working++;
    if (s.tool) p.tools.add(s.tool);
    if ((s.lastActive || 0) > p.lastActive) p.lastActive = s.lastActive || 0;
    if (!p.git && s.git) p.git = { branch: s.git.branch, dirty: s.git.dirty, ahead: s.git.ahead, behind: s.git.behind };

    const isAlert = Boolean(s.hitlPending || ALERT_SET.has(s.status) || s.loop || s.collision);
    if (isAlert) {
      p.alerts++;
      alerts.push({
        id: s.id,
        tool: s.tool,
        project: s.project || '',
        title: s.title || s.id,
        state: s.state,
        status: s.status || null,
        loop: s.loop || null,
        collision: s.collision || null,
        hitlPending: s.hitlPending ? { id: s.hitlPending.id, toolName: s.hitlPending.toolName, summary: s.hitlPending.summary } : null,
      });
    }
  }

  const projects = [...projMap.values()]
    .map((p) => ({
      project: p.project,
      cwd: p.cwd,
      sessions: p.sessions,
      working: p.working,
      alerts: p.alerts,
      tools: [...p.tools],
      git: p.git,
      claims: claims.filter((c) => claimMatchesTarget(c, p)).length,
      lastActive: p.lastActive,
    }))
    .sort((a, b) => b.working - a.working || b.alerts - a.alerts || b.lastActive - a.lastActive);

  const harnesses = (snap.harnesses || [])
    .filter((h) => h.active && (!toolFilter || h.id === toolFilter))
    .map((h) => ({
      id: h.id,
      label: h.label,
      sessions: h.sessions,
      working: h.working,
      waiting: h.waiting,
      alerts: h.alerts,
      quota5h: h.quota5h,
      quotaWeek: h.quotaWeek,
      tokens5h: h.tokens5h,
      tokens7d: h.tokens7d,
      cacheHitPct: h.cacheHitPct,
    }));

  return {
    now,
    demo: Boolean(snap.demo),
    totals: {
      sessions: sessions.length,
      working: sessions.filter((s) => s.state === 'working').length,
      alerts: alerts.length,
      projects: projects.length,
      claims: claims.length,
    },
    harnesses,
    projects,
    alerts,
    claims,
  };
}

function resolveProjectSessions(snap, { project, cwd } = {}) {
  const all = (snap.sessions || []).filter((s) => s.kind !== 'api');
  const hint = normText(cwd || project, 320);
  if (!hint) return { matched: [], project: '', cwd: null };

  if (cwd && !isVirtualCwd(cwd)) {
    const k = pathKey(cwd);
    const direct = all.filter((s) => s.cwd && !isVirtualCwd(s.cwd) && pathKey(s.cwd) === k);
    if (direct.length) return { matched: direct, project: direct[0].project || base(cwd), cwd: direct[0].cwd };
  }

  const focus = matchProjectFocus(all, hint);
  const normKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (focus && (pathKey(focus.cwd || '') === pathKey(hint) || normKey(focus.project) === normKey(hint) || normKey(base(focus.cwd || '')) === normKey(hint))) {
    const matched = all.filter((s) =>
      (s.cwd && focus.cwd && !isVirtualCwd(s.cwd) && pathKey(s.cwd) === pathKey(focus.cwd))
      || (s.project && focus.project && s.project.toLowerCase() === focus.project.toLowerCase())
    );
    if (matched.length) {
      return { matched, project: matched[0].project || focus.project || base(focus.cwd || ''), cwd: matched[0].cwd || focus.cwd || null };
    }
  }

  const q = hint.toLowerCase();
  const fuzzy = all.filter((s) => (s.project || '').toLowerCase().includes(q) || (s.cwd || '').toLowerCase().includes(q));
  if (fuzzy.length) return { matched: fuzzy, project: fuzzy[0].project || base(fuzzy[0].cwd || ''), cwd: fuzzy[0].cwd || null };

  return { matched: [], project: project || base(cwd || ''), cwd: cwd || null };
}

export function buildProjectBrief(snap, { project, cwd } = {}) {
  const now = snap.now || Date.now();
  const { matched, project: resolvedName, cwd: resolvedCwd } = resolveProjectSessions(snap, { project, cwd });
  const claims = (snap.claims || [])
    .filter((c) => claimMatchesTarget(c, { cwd: resolvedCwd || cwd, project: resolvedName || project }))
    .map((c) => formatClaimPublic(c, now));

  if (!matched.length) {
    return {
      found: false,
      project: resolvedName || project || '',
      cwd: resolvedCwd || cwd || null,
      sessions: [],
      recentFiles: [],
      alerts: [],
      claims,
    };
  }

  const sorted = [...matched].sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0));
  const git = sorted.find((s) => s.git)?.git || (resolvedCwd && snap.git?.[resolvedCwd]) || null;

  const fileSet = new Set();
  for (const s of sorted.slice(0, 3)) {
    const det = readSessionDetail(s.id, s);
    for (const f of det.files || []) {
      fileSet.add(f);
      if (fileSet.size >= 30) break;
    }
    if (fileSet.size >= 30) break;
  }

  const summaries = sorted.map(summarizeSession);
  const alerts = summaries.filter((s) => s.hitlPending || ALERT_SET.has(s.status) || s.loop || s.collision);

  return {
    found: true,
    now,
    project: resolvedName,
    cwd: resolvedCwd,
    git: git ? { branch: git.branch, dirty: git.dirty, staged: git.staged, unstaged: git.unstaged, untracked: git.untracked, ahead: git.ahead, behind: git.behind } : null,
    counts: {
      total: summaries.length,
      working: summaries.filter((s) => s.state === 'working').length,
      alerts: alerts.length,
      claims: claims.length,
    },
    sessions: summaries,
    recentFiles: [...fileSet],
    alerts,
    claims,
  };
}

export function buildSessionHandoff(snap, { id, project, cwd, limit = 25 } = {}) {
  const now = snap.now || Date.now();
  const all = (snap.sessions || []).filter((s) => s.kind !== 'api');
  let target = id ? all.find((s) => s.id === id) || null : null;
  if (!target && (project || cwd)) {
    const { matched } = resolveProjectSessions(snap, { project, cwd });
    target = matched.sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0))[0] || null;
  }
  if (!target) {
    return { found: false, error: id ? `sesión no encontrada: ${id}` : 'no se encontró ninguna sesión para ese proyecto' };
  }

  const det = readSessionDetail(target.id, target);
  const maxEvents = Math.max(1, Math.min(100, Number(limit) || 25));
  const events = (det.events && det.events.length ? det.events : (target.events || [])).slice(-maxEvents);
  const parent = target.parentId ? all.find((s) => s.id === target.parentId) || null : null;
  const children = all.filter((s) => s.parentId === target.id);
  const claims = (snap.claims || [])
    .filter((c) => claimMatchesTarget(c, target))
    .map((c) => formatClaimPublic(c, now));

  return {
    found: true,
    now,
    session: summarizeSession(target),
    git: target.git ? { branch: target.git.branch, dirty: target.git.dirty, staged: target.git.staged, unstaged: target.git.unstaged, untracked: target.git.untracked, ahead: target.git.ahead, behind: target.git.behind } : null,
    hierarchy: {
      parent: parent ? { id: parent.id, title: parent.title, tool: parent.tool, state: parent.state } : null,
      children: children.map((c) => ({ id: c.id, title: c.title, tool: c.tool, state: c.state, status: c.status || null })),
    },
    claims,
    files: det.files || [],
    timeline: events.map((e) => ({ t: e.t || 0, kind: e.kind, text: e.text })),
  };
}

// Foto del estado (sesiones de todas las herramientas). La comparten el servidor web y la vista embebida (mcp.mjs).
import { collectClaude, collectCodex, collectAntigravity } from './collectors.mjs';
import { createDemo } from './demo.mjs';
import { createProjectResolver } from './projects.mjs';
import { createSignals } from './signals.mjs';
import { createCompaction } from './compaction.mjs';
import { collectLocal } from './local.mjs';
import { detectConfiguredApis, detectScriptApiCalls } from './providers.mjs';
import { createGitMonitor } from './git.mjs';
import { readClaims, formatClaimPublic } from './office.mjs';
import { isValidProjectSession, isVirtualCwd, pathKey } from './util.mjs';

const HARNESS_META = [
  { id: 'claude', label: 'Claude Code', contextAvailable: true },
  { id: 'codex', label: 'Codex', contextAvailable: true },
  { id: 'antigravity', label: 'Antigravity', contextAvailable: false },
  { id: 'local', label: 'Local', contextAvailable: false },
];

const ALERT_STATUS = new Set(['error', 'loop', 'collision', 'quota']);

function buildHarnesses(sessions, sources) {
  const srcMap = new Map(sources.map((s) => [s.id, s]));
  return HARNESS_META.map((meta) => {
    const mine = sessions.filter((s) => s.tool === meta.id && s.kind !== 'api');
    const src = srcMap.get(meta.id);
    const active = meta.id === 'local' ? mine.length > 0 : Boolean(src?.found || mine.length > 0);
    let working = 0, waiting = 0, alerts = 0;
    let tok5h = 0, tok7d = 0, hasTok = false;
    let crSum = 0, ctSum = 0;
    let best5h = null, bestWeek = null, rlTime = 0;
    for (const s of mine) {
      if (s.state === 'working') working++;
      if (s.status === 'waiting' || s.hitlPending) waiting++;
      if (ALERT_STATUS.has(s.status) || s.loop || s.collision) alerts++;
      if (s.usage5h?.tokens) { tok5h += s.usage5h.tokens; hasTok = true; }
      if (s.usage7d?.tokens) { tok7d += s.usage7d.tokens; hasTok = true; }
      if (s.usage24h?.cacheTotal) { crSum += s.usage24h.cacheRead || 0; ctSum += s.usage24h.cacheTotal || 0; }
      if (s.rateLimits && (s.rateLimits.updatedAt || 0) >= rlTime) {
        rlTime = s.rateLimits.updatedAt || 0;
        const p = s.rateLimits.primary, se = s.rateLimits.secondary;
        const pick = (b) => b && { pct: b.pct, resetsAt: b.resetsAt ?? null, windowMin: b.windowMin };
        if (p && p.windowMin >= 10000) bestWeek = pick(p);
        else if (p) best5h = pick(p);
        if (se && se.windowMin >= 10000) bestWeek = pick(se);
        else if (se && !best5h) best5h = pick(se);
      }
    }
    return {
      id: meta.id,
      label: meta.label,
      active,
      sessions: mine.length,
      working,
      waiting,
      alerts,
      contextAvailable: meta.contextAvailable,
      quota5h: best5h,
      quotaWeek: bestWeek,
      tokens5h: meta.contextAvailable && hasTok ? tok5h : null,
      tokens7d: meta.contextAvailable && hasTok ? tok7d : null,
      cacheHitPct: meta.contextAvailable && ctSum > 0 ? Math.round((crSum / ctSum) * 100) : null,
    };
  });
}

function attachHitl(sessions, hitlList) {
  if (!hitlList.length) return sessions;
  const bySid = new Map();
  const byCwd = new Map();
  for (const h of hitlList) {
    if (h.sessionId && !bySid.has(h.sessionId)) bySid.set(h.sessionId, h);
    if (h.cwd && !byCwd.has(pathKey(h.cwd))) byCwd.set(pathKey(h.cwd), h);
  }
  return sessions.map((s) => {
    const direct = bySid.get(s.id);
    if (direct) return { ...s, hitlPending: direct };
    if (s.tool === 'claude' && s.cwd && byCwd.has(pathKey(s.cwd)) && !sessions.some((x) => x.id === byCwd.get(pathKey(s.cwd)).sessionId)) {
      return { ...s, hitlPending: byCwd.get(pathKey(s.cwd)) };
    }
    return s;
  });
}

export function createSnapshot({ root, config, forceDemo = false, hitl = null }) {
  const demo = createDemo();
  const resolveProjects = createProjectResolver(root);
  const addSignals = createSignals(config);
  const addCompaction = createCompaction();
  const pollGit = createGitMonitor();

  return function snapshot() {
    const now = Date.now();
    const sources = [], sessions = [];
    if (!forceDemo) {
      for (const [id, label, fn] of [
        ['claude', 'Claude Code', collectClaude],
        ['codex', 'Codex', collectCodex],
        ['antigravity', 'Antigravity', collectAntigravity],
        ['local', 'Local', collectLocal],
        ['apis', 'APIs', detectConfiguredApis],
      ]) {
        try {
          const r = fn(now);
          sources.push({ id, label, found: r.found, count: r.sessions.length, error: r.error });
          sessions.push(...r.sessions);
        } catch (e) { sources.push({ id, label, found: false, count: 0, error: String(e.message || e) }); }
      }
    } else {
      for (const [id, label] of [['claude', 'Claude Code'], ['codex', 'Codex'], ['antigravity', 'Antigravity'], ['local', 'Local'], ['apis', 'APIs']]) {
        sources.push({ id, label, found: true, count: 0 });
      }
    }
    let isDemo = forceDemo;
    const withProject = forceDemo ? [] : sessions.filter((s) => isValidProjectSession(s));
    if (!forceDemo && !withProject.length) isDemo = true;
    const hitlList = hitl ? hitl.list() : [];
    const baseList = isDemo
      ? demo(now)
      : resolveProjects(withProject.map(({ _pending, _open, ...s }) => s), now);
    const withHitl = attachHitl(baseList, hitlList);
    const resolved = addSignals(addCompaction(withHitl), now);
    const baseOut = isDemo ? resolved : resolved.filter((s) => isValidProjectSession(s));
    const scriptApis = isDemo ? [] : detectScriptApiCalls(baseOut, now);
    let out = scriptApis.length ? [...baseOut, ...scriptApis] : baseOut;

    const gitMap = isDemo
      ? Object.fromEntries(out.filter((s) => s.cwd && !isVirtualCwd(s.cwd) && s.git).map((s) => [s.cwd, s.git]))
      : pollGit(out.map((s) => s.cwd).filter((c) => c && !isVirtualCwd(c)), now);

    if (!isDemo) {
      out = out.map((s) => {
        const g = s.cwd && gitMap[s.cwd];
        if (!g) return s;
        return { ...s, branch: s.branch || g.branch, git: g };
      });
    }

    out.sort((a, b) => b.lastActive - a.lastActive);
    const finalSources = isDemo
      ? (forceDemo ? sources.map((s) => ({ ...s, found: true, count: s.id === 'apis' ? out.filter((o) => o.kind === 'api').length : out.filter((o) => o.tool === s.id).length })) : sources)
      : sources.map((s) => ({
          ...s,
          found: s.id === 'apis' ? (s.found || out.some((o) => o.kind === 'api')) : s.found,
          count: s.id === 'apis' ? out.filter((o) => o.kind === 'api').length : out.filter((o) => o.tool === s.id && o.kind !== 'api').length,
        }));

    const harnesses = buildHarnesses(out, finalSources);
    const claims = readClaims(root, now).map((c) => formatClaimPublic(c, now));
    return { now, demo: isDemo, sources: finalSources, harnesses, git: gitMap, hitl: hitlList, claims, sessions: out };
  };
}

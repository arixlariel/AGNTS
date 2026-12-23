// Estado de color de cada agente. Ninguno caduca por tiempo: cada uno dura hasta que se resuelve su causa.
import { MIN, SEC, isVirtualCwd, pathKey } from './util.mjs';
import { ctxWarnHit } from '../public/status.js';

/** Tres errores en las últimas seis acciones, o tres veces exactamente la misma llamada entre las últimas seis. */
export function detectLoop(events) {
  const errs = events.slice(-6).filter((e) => e.kind === 'err');
  if (errs.length >= 3) return { reason: 'errors', target: errs.at(-1).text, count: errs.length };
  const seen = new Map();
  for (const e of events.filter((e) => e.kind === 'tool').slice(-6)) if (e.key) seen.set(e.key, [...(seen.get(e.key) || []), e]);
  const same = [...seen.values()].find((l) => l.length >= 3);
  return same ? { reason: 'repeat', target: same[0].text, count: same.length } : null;
}

/** Conversaciones distintas trabajando a la vez en la misma carpeta: id -> { count, peers }. */
export function detectCollisions(sessions, now) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  // un agente y sus subagentes son una sola conversación, aunque el padre no esté a la vista
  const rootOf = (s) => { for (let i = 0; i < 8 && byId.has(s.parentId); i++) s = byId.get(s.parentId); return s.parentId || s.id; };
  const folders = new Map(); // carpeta -> conversación -> quien la representa
  for (const s of sessions) {
    const justActed = now - s.lastActive < 90 * SEC && s.events.some((e) => e.kind === 'tool' && now - e.t < 2 * MIN);
    if (!s.cwd || isVirtualCwd(s.cwd) || /^(api|local)$/.test(s.kind) || (s.state !== 'working' && !justActed)) continue;
    const key = pathKey(s.cwd), roots = folders.get(key) || new Map(), root = rootOf(s);
    if (!roots.has(root) || s.id === root) roots.set(root, { id: s.id, title: s.title, tool: s.tool });
    folders.set(key, roots);
    (roots.all ??= []).push([s.id, root]);
  }
  const hits = new Map();
  for (const roots of folders.values()) {
    if (roots.size > 1) for (const [id, root] of roots.all) hits.set(id, { count: roots.size, peers: [...roots].filter(([r]) => r !== root).map(([, p]) => p) });
  }
  return hits;
}

/** El límite es de la cuenta: vale la lectura más reciente de cualquier conversación de la misma herramienta. */
export function latestLimits(sessions) {
  const by = {};
  for (const s of sessions) if (s.limits && !(by[s.tool]?.updatedAt >= s.limits.updatedAt)) by[s.tool] = s.limits;
  return by;
}

const works = (e) => e.kind === 'tool' || e.kind === 'say';
/** Sigue agotado hasta la hora de renovación que da la herramienta o hasta que se vuelve a trabajar. */
function quotaPending(events, limits, lastWork, now) {
  const i = events.findLastIndex((e) => e.kind === 'quota');
  if (i < 0 || events.slice(i + 1).some(works)) return false;
  const { t, until } = events[i];
  if (until ? until <= now : lastWork > t + 10 * MIN) return false;
  const spent = (w) => w?.pct >= 99 && !(w.resetsAt <= now);
  return !(limits?.updatedAt > t) || spent(limits.h5) || spent(limits.week);
}

function statusOf(s, { loop, collision, quota, cfg }) {
  const last = s.events.at(-1), working = s.state === 'working';
  if (s.hitlPending) return 'waiting';
  if (quota) return 'quota';
  if (s.waitingFor) return 'waiting';
  if (loop) return 'loop';
  if (collision) return 'collision';
  if (last?.kind === 'err' && (!working || last.end)) return 'error'; // si sigue trabajando, ya lo está resolviendo
  if (ctxWarnHit(s, cfg)) return 'context';
  return s.turn.filter((e) => e.kind === 'tool').slice(-4).findLast((e) => e.task)?.task;
}

export function createSignals(config) {
  return function signals(sessions, now = Date.now()) {
    const cfg = config.get(), collisions = detectCollisions(sessions, now), limits = latestLimits(sessions), lastWork = {};
    for (const s of sessions) for (const e of s.events) if (works(e) && !(lastWork[s.tool] >= e.t)) lastWork[s.tool] = e.t;
    return sessions.map((s) => {
      const last = s.events.at(-1), working = s.state === 'working';
      // lo hecho desde el último mensaje: en un turno cerrado no queda nada a medias
      const open = working || (!s.closed && /^(tool|err)$/.test(last?.kind));
      const turn = open ? s.events.slice(s.events.findLastIndex((e) => e.kind === 'done' || e.kind === 'user' || e.end) + 1) : [];
      const loop = detectLoop(turn), collision = collisions.get(s.id), quota = quotaPending(s.events, limits[s.tool], lastWork[s.tool], now);
      const waitingFor = s.waitingFor || (last?.ask && !working ? 'answer' : '');
      const status = statusOf({ ...s, waitingFor, turn }, { loop, collision, quota, cfg });
      return { ...s, ...(waitingFor && { waitingFor }), ...(status && { status }), ...(loop && { loop }), ...(collision && { collision }) };
    });
  };
}

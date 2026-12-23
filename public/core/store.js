// Data layer: one normalized state for engine (3D) and UI (DOM). No rendering here.
import { ALERT_KINDS, KINDS, KIND_COLOR, sessionKind } from './status.js';
export { ALERT_KINDS, KINDS, KIND_COLOR, sessionKind };
export const bySalience = (a, b) => (KINDS.indexOf(sessionKind(a)) - KINDS.indexOf(sessionKind(b))) || ((b.lastActive || 0) - (a.lastActive || 0));

const listeners = new Map();
export const state = {
  mode: new URLSearchParams(location.search).get('demo') === '1' ? 'demo' : 'live',
  online: false,
  snapshot: null,
  sessions: [],
  harnesses: [],
  hitl: [],
  projects: [], // ranked, see buildProjects()
  selection: null, // {type:'project'|'session', id}
  knobs: { flux: 1, tension: 1, dispersion: 1 },
};

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}
export function emit(type, payload) {
  for (const fn of listeners.get(type) || []) {
    try { fn(payload); } catch (e) { console.error(e); }
  }
}

// One project per folder. Two folders that share a name are told apart by the folder above.
const segments = (cwd) => String(cwd || '').split(/[\\/]/).filter(Boolean);
function buildProjects(sessions) {
  const map = new Map();
  for (const s of sessions) {
    const name = s.project || segments(s.cwd).at(-1) || 'workspace';
    const key = s.cwd || name;
    if (!map.has(key)) map.set(key, { name, cwd: s.cwd || '', git: null, sessions: [] });
    const p = map.get(key);
    p.git ||= s.git || null;
    p.sessions.push(s);
  }
  const uses = new Map();
  for (const p of map.values()) uses.set(p.name, (uses.get(p.name) || 0) + 1);
  for (const p of map.values()) {
    if (uses.get(p.name) > 1) p.name = `${segments(p.cwd).at(-2) || p.cwd}/${p.name}`;
    // from here on a session's project is the pool it belongs to
    for (const s of p.sessions) s.project = p.name;
  }
  return [...map.values()].map((p) => {
    const counts = Object.fromEntries(KINDS.map((k) => [k, 0]));
    p.sessions.forEach((s) => { counts[sessionKind(s)]++; });
    const working = p.sessions.filter((s) => s.state === 'working').length;
    // an alert first; then what its busy agents are doing; only then the colour of the ones at rest
    const top = (list) => KINDS.find((k) => list.some((s) => sessionKind(s) === k));
    const kind = ALERT_KINDS.find((k) => counts[k]) || top(p.sessions.filter((s) => s.state === 'working')) || top(p.sessions) || 'done';
    const lastActive = Math.max(0, ...p.sessions.map((s) => s.lastActive || 0));
    return { ...p, counts, working, kind, lastActive };
  }).sort((a, b) => a.name.localeCompare(b.name)); // stable order: a card never jumps between frames
}

let prev = new Map();
export function ingest(snap) {
  const first = !state.snapshot;
  const sessions = (Array.isArray(snap.sessions) ? snap.sessions : []).filter((s) => s && s.id);
  state.snapshot = snap;
  state.online = true;
  state.sessions = sessions;
  state.harnesses = snap.harnesses || [];
  state.projects = buildProjects(sessions);
  state.hitl = (snap.hitl || []).map((h) => {
    const own = sessions.find((s) => s.hitlPending?.id === h.id || s.id === h.sessionId);
    return { ...h, sessionId: own?.id || h.sessionId, title: own?.title || '', project: own?.project || segments(h.cwd).at(-1) || 'agent', cwd: h.cwd || own?.cwd || '' };
  });

  // Diff against the previous frame so the engine and UI can react to discrete events.
  const events = [];
  const next = new Map();
  for (const s of sessions) {
    const kind = sessionKind(s);
    // a harness may report zero right after compacting: remember the last real figure
    next.set(s.id, { kind, lastActive: s.lastActive || 0, used: s.ctx?.used || prev.get(s.id)?.used || 0, session: s });
    const old = prev.get(s.id);
    if (first) continue;
    if (!old) events.push({ type: 'spawn', session: s, kind });
    // the context shrank to under 60%: the harness compacted it
    else if (s.ctx?.used != null && old.used && s.ctx.used < old.used * 0.6 && prev.get(s.id).session.ctx?.used >= old.used) events.push({ type: 'compact', session: s, kind });
    else if (old.kind !== kind) events.push({ type: 'status', session: s, kind });
    else if ((s.lastActive || 0) > old.lastActive + 900) events.push({ type: 'activity', session: s, kind });
  }
  if (!first) for (const [id, old] of prev) if (!next.has(id)) events.push({ type: 'exit', id, kind: old.kind, session: old.session });
  prev = next;
  emit('change', state);
  events.forEach((e) => emit('event', e));
}

export function select(selection) {
  state.selection = selection;
  emit('select', selection);
}
export function setKnob(name, value) {
  state.knobs[name] = value;
  emit('knob', { name, value });
}
export function pulse(project = null) { emit('pulse', { project }); }
export function toast(message) { emit('toast', message); }
export const findSession = (id) => state.sessions.find((s) => s.id === id) || null;
export const findProject = (name) => state.projects.find((p) => p.name === name) || null;

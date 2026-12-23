// Data layer: one normalized state for engine (3D) and UI (DOM). No rendering here.
import { sessionKind } from './status.js';
export { sessionKind };
export const KIND_COLOR = { idle: '#aeb6c6', working: '#58e1ff', context: '#ffc04d', waiting: '#ff5a2e', fault: '#ff2448' };
const PRIORITY = { waiting: 100, fault: 90, working: 80, context: 65, idle: 10 };
export const bySalience = (a, b) => (PRIORITY[sessionKind(b)] - PRIORITY[sessionKind(a)]) || ((b.lastActive || 0) - (a.lastActive || 0));

const listeners = new Map();
export const state = {
  mode: new URLSearchParams(location.search).get('demo') === '1' ? 'demo' : 'live',
  online: false,
  snapshot: null,
  sessions: [],
  harnesses: [],
  hitl: [],
  claims: [],
  projects: [], // ranked, see buildProjects()
  selection: null, // {type:'project'|'session', id}
  knobs: { flux: 1, tension: 1, dispersion: 1 },
  load: new Array(120).fill(0), // rolling activity 0..1, one sample per second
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

function buildProjects(sessions) {
  const map = new Map();
  for (const s of sessions) {
    const name = s.project || s.cwd?.split(/[\\/]/).pop() || 'workspace';
    if (!map.has(name)) map.set(name, { name, cwd: s.cwd || '', git: s.git || null, sessions: [] });
    const p = map.get(name);
    p.cwd ||= s.cwd || '';
    p.git ||= s.git || null;
    p.sessions.push(s);
  }
  return [...map.values()].map((p) => {
    const counts = { idle: 0, working: 0, context: 0, waiting: 0, fault: 0 };
    p.sessions.forEach((s) => { counts[sessionKind(s)]++; });
    const working = p.sessions.filter((s) => s.state === 'working').length;
    const kind = counts.fault ? 'fault' : counts.waiting ? 'waiting' : working ? 'working' : counts.context ? 'context' : 'idle';
    const lastActive = Math.max(0, ...p.sessions.map((s) => s.lastActive || 0));
    return { ...p, counts, working, kind, lastActive };
  }).sort((a, b) => a.name.localeCompare(b.name)); // stable order: a basin never jumps between frames
}

let prev = new Map();
export function ingest(snap) {
  const first = !state.snapshot;
  const sessions = (Array.isArray(snap.sessions) ? snap.sessions : []).filter((s) => s && s.id);
  state.snapshot = snap;
  state.online = true;
  state.sessions = sessions;
  state.harnesses = snap.harnesses || [];
  state.hitl = (snap.hitl || []).map((h) => {
    const own = sessions.find((s) => s.hitlPending?.id === h.id || s.id === h.sessionId);
    return { ...h, sessionId: own?.id || h.sessionId, project: own?.project || h.cwd?.split(/[\\/]/).pop() || 'agent' };
  });
  state.claims = snap.claims || [];
  state.projects = buildProjects(sessions);

  // Diff against the previous frame so the engine and UI can react to discrete events.
  const events = [];
  const next = new Map();
  for (const s of sessions) {
    const kind = sessionKind(s);
    next.set(s.id, { kind, lastActive: s.lastActive || 0, used: s.ctx?.used || 0 });
    const old = prev.get(s.id);
    if (first) continue;
    if (!old) events.push({ type: 'spawn', session: s, kind });
    // the context shrank to under 60%: the harness compacted it
    else if (s.ctx?.used && s.ctx.used < old.used * 0.6) events.push({ type: 'compact', session: s, kind });
    else if (old.kind !== kind) events.push({ type: 'status', session: s, kind, from: old.kind });
    else if ((s.lastActive || 0) > old.lastActive + 900) events.push({ type: 'activity', session: s, kind });
  }
  if (!first) for (const [id, old] of prev) if (!next.has(id)) events.push({ type: 'exit', id, kind: old.kind });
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

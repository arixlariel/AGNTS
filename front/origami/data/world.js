import { bySalience, isAlertStatus, pigmentOf } from '../../../shared/palette.js';

export const isAlert = (s) => isAlertStatus(s.status);

const WEEK = 7 * 86_400_000;

export const keyOf = (s) => s.origin || s.cwd || s.project || '?';

function projectsOf(sessions, { isAlert, compare }) {
  const map = new Map();
  for (const s of sessions) {
    if (!s?.id) continue;
    const key = keyOf(s);
    if (!map.has(key)) map.set(key, { key, name: s.project || key.split(/[\\/]/).filter(Boolean).at(-1) || 'workspace', cwd: s.cwd || '', agents: [] });
    map.get(key).agents.push(s);
  }
  for (const p of map.values()) {
    p.agents.sort(compare);
    p.alerts = p.agents.filter(isAlert).length;
    p.working = p.agents.filter((s) => s.state === 'working').length;
    p.lastActive = Math.max(0, ...p.agents.map((s) => s.lastActive || 0));
  }
  return [...map.values()];
}

export function isResting(agents, now) {
  const talks = agents.filter((s) => s.kind === 'agent' || s.kind === 'thread'), own = talks.filter((s) => !s.parentId);
  if (!talks.length || talks.some((s) => s.state === 'working')) return false;
  return (own.length > 0 && own.every((s) => s.archived)) || talks.every((s) => now - s.lastActive > WEEK);
}
export const SPACING = 17;
export const VARIANTS = 3;
export const SEATS = 8;
export const MINIS = 6;
const SLOTS = 4096;

export function cellOf(slot) {
  let x = 0, z = 0, dx = 1, dz = 0, len = 1, done = 0, turns = 0;
  for (let i = 0; i < slot; i++) {
    x += dx; z += dz;
    if (++done === len) { done = 0; [dx, dz] = [-dz, dx]; if (++turns % 2 === 0) len++; }
  }
  return [x, z];
}

export const projects = (sessions) => projectsOf(sessions, { isAlert, compare: bySalience });
export const storeKey = (p) => `origami1:dir:${p.cwd || p.key}`;

export function arrange(list, saved = {}) {
  const sound = (v) => Array.isArray(v) && Number.isInteger(v[0]) && v[0] >= 0 && v[0] < SLOTS && Number.isInteger(v[1]) && v[1] >= 0;
  const places = new Map(), changes = {}, held = new Set();
  for (const p of list) {
    const at = saved[storeKey(p)];
    if (sound(at) && !held.has(at[0])) { held.add(at[0]); places.set(p.key, { slot: at[0], variant: at[1] % VARIANTS }); }
  }
  const taken = new Set([...held, ...Object.values(saved).filter(sound).map((v) => v[0])]);
  const fresh = list.filter((p) => !places.has(p.key)).sort((a, b) => Math.min(...a.agents.map((s) => s.firstActive || s.lastActive || 0)) - Math.min(...b.agents.map((s) => s.firstActive || s.lastActive || 0)) || a.name.localeCompare(b.name));
  let slot = 0, turn = Object.keys(saved).length;
  for (const p of fresh) {
    while (taken.has(slot)) slot++;
    const place = { slot, variant: turn++ % VARIANTS };
    taken.add(slot); places.set(p.key, place);
    changes[storeKey(p)] = [place.slot, place.variant];
  }
  return { places, changes };
}

export function figureOf(s) {
  if (s.status === 'waiting') return 'envelope';
  if (s.status === 'quota') return 'envelope';
  const p = pigmentOf(s);
  if (p === 'sienna') return 'crumple';
  if (p === 'violet') return 'star';
  if (p === 'lead') return 'beetle';
  if (p === 'ochre') return 'plane';
  return s.state === 'working' ? 'crane' : 'box';
}

export function seatsOf(project, now = Date.now()) {
  const recent = project.agents.filter((s) => isAlert(s) || s.state === 'working' || now - (s.lastActive || 0) < WEEK);
  const shown = recent.length ? recent : [...project.agents].sort((a, b) => b.lastActive - a.lastActive).slice(0, 1);
  const ids = new Set(shown.map((s) => s.id));
  const mains = shown.filter((s) => !s.parentId || !ids.has(s.parentId)), seats = mains.slice(0, SEATS), seated = new Map(seats.map((s, i) => [s.id, i]));
  const minis = shown.filter((s) => seated.has(s.parentId)).slice(0, MINIS).map((s) => ({ agent: s, seat: seated.get(s.parentId) }));
  return { seats, minis, more: project.agents.length - seats.length - minis.length };
}

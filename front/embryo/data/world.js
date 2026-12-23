// Pure model: snapshot → projects → reefs (one tile of four islands each) → agents in capsule slots. No DOM, no GL.
import { CAPSULES, H, ISLANDS, W } from '../scene/concept.js';
import { artOf, bySalience, isAlert } from './status.js';

const WEEK = 7 * 86_400_000;
export const PER_TILE = 4;

/** Capsule slots per island, the concept's own first. `home` is the capsule drawn there on the concept. */
export const SLOTS = ISLANDS.map((_, i) => Object.entries(CAPSULES).filter(([, c]) => c.island === i).map(([home, c]) => ({ home, a: c.a, b: c.b, r: c.r, native: c.art === 'jelly' ? home.slice(0, -1).replace(/\d+$/, '') : c.art })));
SLOTS[0].push({ home: null, a: [558, 352], b: [590, 334], r: 17, native: 'teal' });

/** A folder that moved keeps its place: Agent Canvas reports where it was first seen. */
export const keyOf = (s) => s.origin || s.cwd || s.project || '?';

export function projectsOf(sessions) {
  const map = new Map();
  for (const s of sessions) {
    if (!s?.id) continue;
    const key = keyOf(s);
    if (!map.has(key)) map.set(key, { key, name: s.project || key.split(/[\\/]/).filter(Boolean).at(-1) || 'workspace', cwd: s.cwd || '', agents: [] });
    map.get(key).agents.push(s);
  }
  for (const p of map.values()) {
    p.agents.sort(bySalience);
    p.alerts = p.agents.filter(isAlert).length;
    p.working = p.agents.filter((s) => s.state === 'working').length;
    p.lastActive = Math.max(0, ...p.agents.map((s) => s.lastActive || 0));
  }
  return [...map.values()];
}

/** Agent Canvas's rule: every conversation archived, or nobody has worked in it for a week. */
export function isResting(agents, now) {
  const talks = agents.filter((s) => s.kind === 'agent' || s.kind === 'thread'), own = talks.filter((s) => !s.parentId);
  if (!talks.length || talks.some((s) => s.state === 'working')) return false;
  return (own.length > 0 && own.every((s) => s.archived)) || talks.every((s) => now - s.lastActive > WEEK);
}

/** Saved places win: a project never moves because another one arrives. New ones take the lowest free place. */
export function placeProjects(projects, saved = {}) {
  const places = {}, taken = new Set();
  for (const p of projects) {
    const at = saved[p.key];
    if (Number.isInteger(at) && at >= 0 && !taken.has(at)) { places[p.key] = at; taken.add(at); }
  }
  const fresh = projects.filter((p) => !(p.key in places)).sort((a, b) => bySalience(a.agents[0], b.agents[0]) || a.name.localeCompare(b.name));
  let at = 0;
  for (const p of fresh) { while (taken.has(at)) at++; places[p.key] = at; taken.add(at); }
  return places;
}

/** Square spiral: 0 is the concept itself, the next tiles surround it. */
export function tileOffset(n) {
  let x = 0, y = 0, dx = 1, dy = 0, len = 1, done = 0, turns = 0;
  for (let i = 0; i < n; i++) {
    x += dx; y += dy;
    if (++done === len) { done = 0; [dx, dy] = [-dy, dx]; if (++turns % 2 === 0) len++; }
  }
  return [x * (W + 40), y * (H + 40)];
}

/** Which agents an island shows, and where: live or alerting ones first; an idle island keeps its latest. */
export function fillSlots(agents, island, now) {
  const slots = SLOTS[island], recent = agents.filter((s) => isAlert(s) || s.state === 'working' || now - (s.lastActive || 0) < WEEK);
  const shown = (recent.length ? recent : [...agents].sort((a, b) => b.lastActive - a.lastActive).slice(0, 1)).slice(0, slots.length);
  const free = slots.map((_, i) => i), out = [];
  // first those whose art is already where the concept has it, then the rest into what is left
  const pending = [];
  for (const s of shown) {
    const art = artOf(s), k = free.findIndex((i) => slots[i].native === art);
    if (k < 0) pending.push(s); else out.push({ agent: s, slot: free.splice(k, 1)[0], art });
  }
  for (const s of pending) out.push({ agent: s, slot: free.shift(), art: artOf(s) });
  return out.sort((a, b) => a.slot - b.slot);
}

// Reservas: un agente avisa a los demás de en qué archivo, carpeta o módulo está trabajando. Caducan solas.
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';
import { MIN, base, isVirtualCwd, oneLine, pathKey } from './util.mjs';

const MAX = 200;
const line = (v, max) => oneLine(v).slice(0, max);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const fileOf = (dir) => path.join(dir, 'canvas.claims.json');

const scopeOf = (v) => line(v, 200).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '') || '*';
export function scopesOverlap(a, b) {
  const [x, y] = [a, b].map((s) => scopeOf(s).toLowerCase());
  return x === '*' || y === '*' || `${x}/`.startsWith(`${y}/`) || `${y}/`.startsWith(`${x}/`);
}
/** ¿Es una reserva de este proyecto? Por carpeta si las dos partes la dan; si no, por nombre. */
export function claimIsFor(claim, { cwd, project }) {
  if (claim.cwd && cwd && !isVirtualCwd(cwd)) return pathKey(claim.cwd) === pathKey(cwd);
  return same(claim.project || base(claim.cwd), String(project || base(cwd)));
}

const active = (dir, now) => {
  const list = readJsonCached(fileOf(dir), []);
  return list.filter((c) => c?.expiresAt > now && [c.id, c.agent, c.project, c.scope].every((v) => typeof v === 'string'));
};
const save = (dir, list) => writeJsonAtomic(fileOf(dir), list.slice(0, MAX), true);
const shown = (c, now) => ({ ...c, expiresInMin: Math.ceil((c.expiresAt - now) / MIN) });

/** Las vigentes, de la más reciente a la más antigua. */
export const listClaims = (dir, now = Date.now()) => active(dir, now).sort((a, b) => b.updatedAt - a.updatedAt).map((c) => shown(c, now));

export function claim(dir, input, now = Date.now()) {
  const agent = line(input.agent, 80), cwd = line(input.cwd, 320), project = line(input.project, 160) || base(cwd), scope = scopeOf(input.scope);
  if (!agent) return { ok: false, error: 'falta agent (identificador del agente que reserva)' };
  if (!project) return { ok: false, error: 'falta project o cwd' };
  const list = active(dir, now), mine = list.findIndex((c) => same(c.agent, agent) && same(c.scope, scope) && claimIsFor(c, { cwd, project }));
  const ttl = Math.max(1, Math.min(240, Number(input.ttlMin) || 30)) * MIN;
  const own = {
    id: `claim-${now.toString(36)}-${randomBytes(3).toString('hex')}`, createdAt: now, cwd: null, ...list[mine],
    agent, project, scope, note: line(input.note, 240), updatedAt: now, expiresAt: now + ttl, ...(cwd && { cwd }),
  };
  if (mine >= 0) list.splice(mine, 1);
  list.unshift(own);
  save(dir, list);
  const conflicts = list.filter((c) => c !== own && !same(c.agent, agent) && claimIsFor(c, own) && scopesOverlap(c.scope, scope));
  return { ok: true, claim: shown(own, now), conflicts: conflicts.map((c) => shown(c, now)), activeCount: list.length };
}

/** Libera una reserva por su id, o las de un agente (todas, o solo las de un proyecto o ámbito). */
export function release(dir, { id, agent, cwd, project, scope }, now = Date.now()) {
  if (!id && !agent) return { ok: false, error: 'indica id o agent para liberar una reserva' };
  const list = active(dir, now);
  const goes = (c) => (id ? c.id === id : same(c.agent, line(agent, 80)) && (!(cwd || project) || claimIsFor(c, { cwd, project })) && (!scope || same(c.scope, scopeOf(scope))));
  const released = list.filter(goes), kept = list.filter((c) => !goes(c));
  if (released.length) save(dir, kept);
  return { ok: true, released: released.length, releasedClaims: released.map((c) => shown(c, now)), remaining: kept.length };
}

/** Una carpeta cambió de ruta: sus reservas van con ella. */
export function moveClaims(dir, from, to) {
  const list = readJsonCached(fileOf(dir), []), mine = (c) => c?.cwd && pathKey(c.cwd) === pathKey(from) && c.cwd !== to;
  if (list.some(mine)) save(dir, list.map((c) => (mine(c) ? { ...c, cwd: to, project: same(String(c.project), base(from)) ? base(to) : c.project } : c)));
}

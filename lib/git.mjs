// Estado de git de cada carpeta, consultado en segundo plano para no parar nunca el servidor.
import path from 'node:path';
import { execFile } from 'node:child_process';
import { SEC, isVirtualCwd, stat } from './util.mjs';

const EVERY = 10 * SEC, RETRY = 60 * SEC;  // con repositorio y sin él
const AT_ONCE = 4;
// sin tocar el índice (un agente puede estar haciendo commit) y sin lanzar el programa que un repositorio ajeno ponga en core.fsmonitor
const ARGS = ['--no-optional-locks', '-c', 'core.fsmonitor=false', 'status', '--porcelain=v2', '--branch'];

export function parseGitStatus(text) {
  const g = { branch: '', dirty: 0, staged: 0, unstaged: 0, untracked: 0, ahead: 0, behind: 0 };
  for (const l of text.split(/\r?\n/)) {
    if (l.startsWith('# branch.head ')) g.branch = l.slice(14).replace('(detached)', 'sin rama');
    else if (l.startsWith('# branch.ab ')) [, g.ahead, g.behind] = (l.match(/\+(\d+) -(\d+)/) || [0, 0, 0]).map(Number);
    else if (/^[12u] /.test(l)) { g.dirty++; if (l[2] !== '.') g.staged++; if (l[3] !== '.') g.unstaged++; } else if (l.startsWith('? ')) { g.dirty++; g.untracked++; }
  }
  return g;
}

export function createGitMonitor() {
  const cache = new Map(); // carpeta -> { at, sig, value }
  const due = new Map(); // carpeta -> instante en que se pidió: esperan su turno
  let running = 0;
  // cambia al hacer commit, preparar archivos o cambiar de rama
  const sigOf = (cwd) => ['index', 'HEAD'].map((f) => stat(path.join(cwd, '.git', f))?.mtimeMs || 0).join(':');

  function refresh(cwd, now) {
    const sig = sigOf(cwd);
    running++;
    cache.set(cwd, { at: now, sig, value: cache.get(cwd)?.value });
    const done = (err, out) => {
      running--;
      // si tarda demasiado o git falla por otra cosa, vale lo último que se supo
      if (!err) cache.set(cwd, { at: now, sig, value: parseGitStatus(out) }); else if (err.code === 128) cache.set(cwd, { at: now, sig, value: null });
      next();
    };
    try { execFile('git', ARGS, { cwd, timeout: 5 * SEC, windowsHide: true, maxBuffer: 16 << 20 }, done); } catch (e) { done(e); }
  }

  // al acabar una empieza otra, sin esperar a la próxima consulta: si no, al arrancar faltarían ramas durante varios segundos
  function next() {
    for (const [cwd, now] of due) { if (running >= AT_ONCE) return; due.delete(cwd); refresh(cwd, now); }
  }

  /** { carpeta: estado } de las que ya se conocen. */
  return function poll(cwds, now = Date.now()) {
    const out = {};
    for (const cwd of new Set(cwds)) {
      if (!cwd || isVirtualCwd(cwd)) continue;
      const hit = cache.get(cwd);
      if (!hit || hit.sig !== sigOf(cwd) || now - hit.at > (hit.value ? EVERY : RETRY)) due.set(cwd, now);
      if (hit?.value) out[cwd] = hit.value;
    }
    next();
    return out;
  };
}

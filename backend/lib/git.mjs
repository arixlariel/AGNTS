import path from 'node:path';
import { execFile } from 'node:child_process';
import { SEC, isVirtualCwd, stat } from './util.mjs';

const EVERY = 10 * SEC, RETRY = 60 * SEC;
const AT_ONCE = 4;
const ARGS = ['--no-optional-locks', '-c', 'core.fsmonitor=false', 'status', '--porcelain=v2', '--branch'];

export function parseGitStatus(text) {
  const g = { branch: '', dirty: 0, staged: 0, unstaged: 0, untracked: 0, ahead: 0, behind: 0 };
  for (const l of text.split(/\r?\n/)) {
    if (l.startsWith('# branch.head ')) g.branch = l.slice(14).replace('(detached)', 'no branch');
    else if (l.startsWith('# branch.ab ')) [, g.ahead, g.behind] = (l.match(/\+(\d+) -(\d+)/) || [0, 0, 0]).map(Number);
    else if (/^[12u] /.test(l)) { g.dirty++; if (l[2] !== '.') g.staged++; if (l[3] !== '.') g.unstaged++; } else if (l.startsWith('? ')) { g.dirty++; g.untracked++; }
  }
  return g;
}

export function createGitMonitor() {
  const cache = new Map();
  const due = new Map();
  let running = 0;
  const sigOf = (cwd) => ['index', 'HEAD'].map((f) => stat(path.join(cwd, '.git', f))?.mtimeMs || 0).join(':');

  function refresh(cwd, now) {
    const sig = sigOf(cwd);
    running++;
    cache.set(cwd, { at: now, sig, value: cache.get(cwd)?.value });
    const done = (err, out) => {
      running--;
      if (!err) cache.set(cwd, { at: now, sig, value: parseGitStatus(out) }); else if (err.code === 128) cache.set(cwd, { at: now, sig, value: null });
      next();
    };
    try { execFile('git', ARGS, { cwd, timeout: 5 * SEC, windowsHide: true, maxBuffer: 16 << 20 }, done); } catch (e) { done(e); }
  }

  function next() {
    for (const [cwd, now] of due) { if (running >= AT_ONCE) return; due.delete(cwd); refresh(cwd, now); }
  }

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

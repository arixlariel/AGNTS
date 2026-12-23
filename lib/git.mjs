import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { isVirtualCwd, pathKey } from './util.mjs';

const TTL_REPO = 10_000;
const TTL_NON_REPO = 60_000;
const MAX_CONCURRENT = 4;

export function parseGitStatusV2(output) {
  let branch = '', ahead = 0, behind = 0, staged = 0, unstaged = 0, untracked = 0;
  for (const line of String(output || '').split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith('# branch.head ')) {
      const b = line.slice(14).trim();
      branch = b === '(detached)' ? 'detached' : b;
    } else if (line.startsWith('# branch.ab ')) {
      const m = line.match(/\+(\d+)\s+-(\d+)/);
      if (m) { ahead = +m[1]; behind = +m[2]; }
    } else if (line.startsWith('1 ') || line.startsWith('2 ') || line.startsWith('u ')) {
      const xy = line.slice(2, 4);
      if (xy[0] && xy[0] !== '.') staged++;
      if (xy[1] && xy[1] !== '.') unstaged++;
    } else if (line.startsWith('? ')) {
      untracked++;
    }
  }
  const dirty = staged + unstaged + untracked;
  return { isRepo: true, branch, dirty, staged, unstaged, untracked, ahead, behind };
}

function gitSig(cwd) {
  try {
    const gitDir = path.join(cwd, '.git');
    const st = fs.statSync(gitDir);
    if (st.isDirectory()) {
      const idx = (() => { try { return fs.statSync(path.join(gitDir, 'index')).mtimeMs; } catch { return 0; } })();
      const head = (() => { try { return fs.statSync(path.join(gitDir, 'HEAD')).mtimeMs; } catch { return 0; } })();
      return `${idx}:${head}`;
    }
    if (st.isFile()) return `wt:${st.mtimeMs}`;
  } catch {}
  return '';
}

export function createGitMonitor() {
  const cache = new Map();
  const inflight = new Set();

  function refresh(cwd, key, sig) {
    if (inflight.has(key) || inflight.size >= MAX_CONCURRENT) return;
    inflight.add(key);
    execFile('git', ['status', '--porcelain=v2', '--branch'], { cwd, timeout: 1800, windowsHide: true }, (err, stdout) => {
      inflight.delete(key);
      const now = Date.now();
      if (err) {
        cache.set(key, { at: now, sig, value: { isRepo: false } });
        return;
      }
      cache.set(key, { at: now, sig, value: { ...parseGitStatusV2(stdout), updatedAt: now } });
    });
  }

  return function pollGit(cwds, now = Date.now()) {
    const out = {};
    const seen = new Set();
    for (const cwd of cwds) {
      if (!cwd || isVirtualCwd(cwd)) continue;
      const key = pathKey(cwd);
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = cache.get(key);
      const ttl = entry?.value?.isRepo ? TTL_REPO : TTL_NON_REPO;
      const expired = !entry || (now - entry.at > ttl);
      const sig = expired || entry?.value?.isRepo ? gitSig(cwd) : entry.sig;
      const stale = expired || (sig && entry.sig !== sig);
      if (stale) refresh(cwd, key, sig);
      if (entry?.value?.isRepo) out[cwd] = entry.value;
    }
    return out;
  };
}

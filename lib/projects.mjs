// Une y renombra proyectos: normaliza carpetas, sigue renombrados (por inodo), alias manuales y erratas de nombre.
import fs from 'node:fs';
import path from 'node:path';
import { normDir, pathKey, base, isVirtualCwd } from './util.mjs';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';

const nameKey = (s) => base(s).toLowerCase().replace(/[^a-z0-9]/g, '');
function lev(a, b) {
  const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

export function createProjectResolver(root) {
  const stateFile = path.join(root, '.canvas-folders.json');
  const aliasFile = path.join(root, 'aliases.json');
  let state = readJsonCached(stateFile, () => ({}));
  let dirty = false;
  const moved = new Map();
  const dirCache = new Map(); // raw -> { t, p, exists, ino, dev }
  const DIR_TTL = 15_000;

  const stat = (p) => { try { return fs.statSync(p); } catch { return null; } };
  function inspectDir(raw, now) {
    const hit = dirCache.get(raw);
    if (hit && now - hit.t < DIR_TTL) return hit;
    let p = normDir(raw), st = stat(p);
    if (st) {
      try { p = (fs.realpathSync.native || fs.realpathSync)(p); } catch {}
      st = stat(p);
    }
    const rec = { t: now, p, exists: Boolean(st?.isDirectory()), ino: st?.ino || 0, dev: st?.dev || 0 };
    dirCache.set(raw, rec);
    return rec;
  }
  function followRename(p, now) {
    const rec = state[pathKey(p)]; if (!rec || !rec.ino) return null;
    const hit = moved.get(p); if (hit && now - hit.t < 30_000) return hit.v;
    let v = null; const dir = path.dirname(p);
    try {
      for (const n of fs.readdirSync(dir)) {
        const q = path.join(dir, n), st = stat(q);
        if (st && st.isDirectory() && st.ino === rec.ino && st.dev === rec.dev) { v = q; break; }
      }
    } catch {}
    moved.set(p, { t: now, v }); return v;
  }

  return function resolve(sessions, now = Date.now()) {
    const aliases = readJsonCached(aliasFile, () => ({}));
    const aliasByKey = new Map();
    for (const [k, v] of Object.entries(aliases)) aliasByKey.set(pathKey(k), v);

    const map = new Map(), existsMap = new Map();
    const cwds = [...new Set(sessions.map((s) => s.cwd).filter((p) => p && !isVirtualCwd(p)))];
    for (const raw of cwds) {
      const info = inspectDir(raw, now);
      let p = info.p;
      if (info.exists) {
        const k = pathKey(p), r = state[k];
        if (info.ino && (!r || r.ino !== info.ino || r.dev !== info.dev)) {
          state[k] = { ino: info.ino, dev: info.dev }; dirty = true;
        }
        existsMap.set(p, true);
      } else {
        const a = aliases[p] || aliases[raw] || aliasByKey.get(pathKey(p));
        const q = a ? normDir(a) : followRename(p, now);
        if (q) p = q;
        existsMap.set(p, Boolean(q && inspectDir(q, now).exists));
      }
      map.set(raw, p);
    }

    const res = [...new Set(map.values())], count = new Map();
    for (const s of sessions) { const p = map.get(s.cwd); if (p) count.set(p, (count.get(p) || 0) + 1); }
    const canon = new Map();
    for (const a of res) for (const b of res) {
      if (a >= b || pathKey(path.dirname(a)) !== pathKey(path.dirname(b))) continue;
      const ka = nameKey(a), kb = nameKey(b);
      if (ka.length < 5 || kb.length < 5 || lev(ka, kb) > 2) continue;
      const ea = existsMap.get(a) ?? Boolean(stat(a)), eb = existsMap.get(b) ?? Boolean(stat(b));
      if (ea && eb) continue;
      const keep = ea ? a : eb ? b : (count.get(a) || 0) >= (count.get(b) || 0) ? a : b;
      canon.set(keep === a ? b : a, keep);
    }
    if (dirty) { dirty = false; try { writeJsonAtomic(stateFile, state, false); } catch {} }
    return sessions.map((s) => {
      if (!s.cwd || isVirtualCwd(s.cwd)) return s;
      let p = map.get(s.cwd) || s.cwd;
      p = canon.get(p) || p;
      return p === s.cwd ? s : { ...s, cwd: p, project: base(p) || s.project };
    });
  };
}

export function matchProjectFocus(sessions, hint = '') {
  const list = (Array.isArray(sessions) ? sessions : []).filter((s) => s && s.cwd && !isVirtualCwd(s.cwd));
  if (!list.length) return null;
  const raw = String(hint || '').trim();
  if (raw) {
    const norm = normDir(raw), pk = pathKey(norm), nk = nameKey(norm);
    const byPath = list.find((s) => pathKey(normDir(s.cwd)) === pk || pathKey('dir:' + normDir(s.cwd)) === pk);
    const byName = !byPath && list.find((s) => (s.project && nameKey(s.project) === nk) || nameKey(s.cwd) === nk);
    const hit = byPath || byName;
    if (hit) return { key: 'dir:' + hit.cwd, project: hit.project || base(hit.cwd), cwd: hit.cwd };
  }
  const latest = list.reduce((best, s) => ((s.lastActive || 0) > (best.lastActive || 0) ? s : best), list[0]);
  return latest ? { key: 'dir:' + latest.cwd, project: latest.project || base(latest.cwd), cwd: latest.cwd } : null;
}

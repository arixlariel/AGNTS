// Une y renombra proyectos: normaliza carpetas, sigue las que cambian de ruta (folders.mjs), alias manuales y erratas de nombre.
import path from 'node:path';
import { createFolders } from './folders.mjs';
import { base, isVirtualCwd, normDir, pathKey, stat } from './util.mjs';
import { readJsonCached } from './storage.mjs';

const nameKey = (s) => base(s).normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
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

export function createProjectResolver(root, platform) {
  const aliasFile = path.join(root, 'aliases.json'), folders = createFolders(root, platform);

  return function resolve(sessions, now = Date.now()) {
    const aliases = new Map(Object.entries(readJsonCached(aliasFile)).map(([k, v]) => [pathKey(normDir(k)), v]));
    const map = new Map(), existsMap = new Map();
    folders.load();
    for (const raw of new Set(sessions.map((s) => s.cwd).filter((p) => p && !isVirtualCwd(p)))) {
      const dir = folders.visit(raw, aliases.get(pathKey(normDir(raw))), now);
      map.set(raw, dir.path); existsMap.set(dir.path, dir.exists);
    }
    folders.save();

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
    return sessions.map((s) => {
      if (!s.cwd || isVirtualCwd(s.cwd)) return s;
      let p = map.get(s.cwd) || s.cwd;
      p = folders.at(canon.get(p) || p, s.lastActive, now);
      const origin = folders.originOf(p);
      return p === s.cwd && p === origin ? s : { ...s, cwd: p, project: base(p) || s.project, ...(p !== origin && { origin }) };
    });
  };
}

/** Proyecto al que se refiere un nombre o una ruta. Si no se reconoce, el último en el que se trabajó (o null con `orLatest` a false). */
export function matchProjectFocus(sessions, hint = '', orLatest = true) {
  const list = sessions.filter((s) => s.cwd && !isVirtualCwd(s.cwd)), dir = normDir(hint).replace(/^dir:/, ''), name = nameKey(dir);
  const hit = (dir && (list.find((s) => pathKey(s.cwd) === pathKey(dir)) || (name && list.find((s) => nameKey(s.project) === name || nameKey(s.cwd) === name))))
    || (orLatest && list.reduce((a, b) => (b.lastActive > (a?.lastActive ?? -1) ? b : a), null));
  return hit ? { key: `dir:${hit.cwd}`, project: hit.project, cwd: hit.cwd } : null;
}

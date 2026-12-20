// Une y renombra proyectos: normaliza carpetas, sigue renombrados (por inodo), alias manuales y erratas de nombre.
import fs from 'node:fs';
import path from 'node:path';
import { fromFileUri, pathKey, base } from './util.mjs';

const clean = (p) => { const s = fromFileUri(String(p || '')); return s.length > 1 && !/^[A-Za-z]:[\\/]?$/.test(s) ? s.replace(/[\\/]+$/, '') : s; };
const key = (s) => base(s).toLowerCase().replace(/[^a-z0-9]/g, '');
function lev(a, b) {
  const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n); let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}

export function createProjectResolver(root) {
  const stateFile = path.join(root, '.canvas-folders.json'), aliasFile = path.join(root, 'aliases.json');
  let state = {}; try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  let dirty = false, aliasAt = 0, aliases = {}; const moved = new Map();
  const loadAliases = (now) => { if (now - aliasAt < 5000) return; aliasAt = now; try { aliases = JSON.parse(fs.readFileSync(aliasFile, 'utf8')); } catch { aliases = {}; } };
  const stat = (p) => { try { return fs.statSync(p); } catch { return null; } };
  function followRename(p, now) {
    const rec = state[pathKey(p)]; if (!rec || !rec.ino) return null;
    const hit = moved.get(p); if (hit && now - hit.t < 30000) return hit.v;
    let v = null; const dir = path.dirname(p);
    try { for (const n of fs.readdirSync(dir)) { const q = path.join(dir, n), st = stat(q); if (st && st.isDirectory() && st.ino === rec.ino && st.dev === rec.dev) { v = q; break; } } } catch {}
    moved.set(p, { t: now, v }); return v;
  }
  return function resolve(sessions, now = Date.now()) {
    loadAliases(now);
    const map = new Map();
    const cwds = [...new Set(sessions.map((s) => s.cwd).filter(Boolean))];
    for (const raw of cwds) {
      let p = clean(raw), st = stat(p);
      if (st) { try { p = (fs.realpathSync.native || fs.realpathSync)(p); } catch {} st = stat(p); }
      if (st && st.isDirectory()) { const k = pathKey(p), r = state[k]; if (st.ino && (!r || r.ino !== st.ino || r.dev !== st.dev)) { state[k] = { ino: st.ino, dev: st.dev }; dirty = true; } }
      else { const a = aliases[p] || aliases[raw] || aliases[Object.keys(aliases).find((k) => pathKey(k) === pathKey(p)) || '']; const q = a ? clean(a) : followRename(p, now); if (q) p = q; }
      map.set(raw, p);
    }
    const res = [...new Set(map.values())], count = new Map();
    for (const s of sessions) { const p = map.get(s.cwd); if (p) count.set(p, (count.get(p) || 0) + 1); }
    const canon = new Map();
    for (const a of res) for (const b of res) {
      if (a >= b || pathKey(path.dirname(a)) !== pathKey(path.dirname(b))) continue; const ka = key(a), kb = key(b); if (ka.length < 5 || kb.length < 5 || lev(ka, kb) > 2) continue;
      const ea = !!stat(a), eb = !!stat(b); if (ea && eb) continue;
      const keep = ea ? a : eb ? b : (count.get(a) || 0) >= (count.get(b) || 0) ? a : b; canon.set(keep === a ? b : a, keep);
    }
    if (dirty) { dirty = false; try { fs.writeFileSync(stateFile, JSON.stringify(state)); } catch {} }
    return sessions.map((s) => { if (!s.cwd) return s; let p = map.get(s.cwd) || s.cwd; p = canon.get(p) || p; return p === s.cwd ? s : { ...s, cwd: p, project: base(p) || s.project }; });
  };
}

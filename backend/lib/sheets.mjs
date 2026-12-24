// Datos de las dos láminas de Canvas: Caudal (tokens) y Huellas (archivos tocados en las últimas 24 h).
import fs from 'node:fs';
import path from 'node:path';
import { actOf, splitTool } from '../../shared/tools.js';
import { eventsOf } from './sessions.mjs';
import { HOUR, MIN, isVirtualCwd, pathKey, stat } from './util.mjs';

/** Tokens de cada conversación en las últimas 5 h y 7 días. `usage` es id -> { h5, d7 }. */
export function flowOf(sessions, usage) {
  return sessions.flatMap((s) => {
    const u = usage.get(s.id);
    return u?.d7 > 0 ? [{ id: s.id, tool: s.tool, project: s.project, title: s.title, h5: u.h5, d7: u.d7 }] : [];
  });
}

const MENTION = /(?<![\w.@~-])\/?(?:[\w.@~-]{1,120}[\\/]){0,30}[\w.@-]{1,120}\.(?:[cm]?[jt]sx?|json|css|html|md|py|rs|go|swift|java|kt|rb|php|sh|sql|ya?ml|toml|glsl|wgsl|c|h|cpp|txt)\b/g;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor']);
const lists = new Map(); // carpeta -> { at, byName: nombre -> ruta, o null si hay varios }

/** Nombres únicos de una carpeta, para reconocer un archivo que un comando nombra sin su ruta. */
function namesIn(root, now) {
  const hit = lists.get(root);
  if (hit && now - hit.at < MIN) return hit.byName;
  const byName = new Map(), queue = [root];
  for (let seen = 0; queue.length && seen < 4000;) {
    const dir = queue.shift();
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      seen++;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) queue.push(full); } else if (e.isFile()) byName.set(e.name, byName.has(e.name) ? null : full);
    }
  }
  lists.set(root, { at: now, byName });
  return byName;
}

/** Archivos de una acción: los que lee o edita, y los que existen de entre los que nombra un comando. */
function filesOfEvent(e, cwd, now) {
  const [name, arg] = splitTool(e.text), act = actOf(name), given = e.files || (e.file ? [e.file] : null);
  if (given) return given.map((f) => ({ file: path.resolve(cwd, f), edit: act === 'edit' }));
  if (act !== 'run') return [];
  const out = new Map();
  for (const m of `${arg}\n${e.more || ''}`.slice(0, 6000).match(MENTION) || []) {
    let file = path.resolve(cwd, m);
    if (!stat(file)?.isFile()) file = m.includes('/') || m.includes('\\') ? null : namesIn(cwd, now).get(m);
    if (file) out.set(file, { file, edit: false });
  }
  return [...out.values()];
}

/** Proyectos con sus archivos tocados: { name, total, files: [{ path, name, n, edits, by: { id: veces } }] }. */
export function footprintsOf(sessions, now = Date.now()) {
  const since = now - 24 * HOUR, roots = new Map();
  for (const s of sessions) if (s.cwd && !isVirtualCwd(s.cwd)) roots.set(pathKey(s.cwd), { cwd: s.cwd, name: s.project, files: new Map() });
  // un archivo es del proyecto más interior que lo contiene, lo toque quien lo toque
  const sorted = [...roots.values()].sort((a, b) => b.cwd.length - a.cwd.length);
  for (const s of sessions) {
    if (!(s.lastActive >= since) || !s.cwd || isVirtualCwd(s.cwd)) continue;
    for (const e of eventsOf(s)) {
      if (e.t < since || e.kind !== 'tool') continue;
      for (const { file, edit } of filesOfEvent(e, s.cwd, now)) {
        const root = sorted.find((r) => pathKey(file).startsWith(pathKey(r.cwd) + path.sep));
        if (!root) continue;
        const rel = path.relative(root.cwd, file);
        if (rel.split(path.sep).some((part) => SKIP.has(part))) continue;
        let f = root.files.get(pathKey(rel));
        if (!f) root.files.set(pathKey(rel), f = { path: rel, name: path.basename(rel), n: 0, edits: 0, by: {} });
        f.n++; if (edit) f.edits++;
        f.by[s.id] = (f.by[s.id] || 0) + 1;
      }
    }
  }
  return [...roots.values()].filter((r) => r.files.size)
    .map((r) => ({ name: r.name, total: r.files.size, files: [...r.files.values()].sort((a, b) => b.n + 2 * b.edits - a.n - 2 * a.edits).slice(0, 60) }))
    .sort((a, b) => b.total - a.total);
}

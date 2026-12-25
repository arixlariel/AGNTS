import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { moveClaims } from './claims.mjs';
import { moveLayout } from './layout.mjs';
import { HOME, SEC, normDir, pathKey, realpath, stat } from './util.mjs';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';

const RETRY = 15 * SEC;
const LEVELS = 4;
const TRASH = /[\\/](\.Trash(es)?|\$Recycle\.Bin|Trash[\\/]files)([\\/]|$)/i;

const idOf = (st) => ({ ino: st.ino, dev: st.dev, born: Math.round(st.birthtimeMs) || 0 });
const same = (a, b) => Boolean(a.ino) && a.ino === b.ino && (a.born && b.born ? a.born === b.born : a.dev === b.dev);
const dirAt = (p, id) => { const st = p && stat(p); return st?.isDirectory() && (!id || same(idOf(st), id)) ? p : ''; };

function byNumber({ dev, ino }, platform) {
  const cwd = `/.vol/${dev}/${ino}`;
  if (platform !== 'darwin' || !stat(cwd)) return '';
  return String(spawnSync('/bin/pwd', ['-P'], { cwd, env: {}, encoding: 'utf8', timeout: SEC }).stdout || '').replace(/\n$/, '');
}
function inside(dir, id) {
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = e.isDirectory() && dirAt(path.join(dir, e.name), id); if (p) return p; } } catch { }
  return '';
}

export function createFolders(root, platform = process.platform) {
  const file = path.join(root, '.canvas-folders.json');
  const located = new Map();
  let known = {}, dirty = false;

  function load() { known = Object.fromEntries(Object.entries(readJsonCached(file)).filter(([k, r]) => r?.ino && k === pathKey(k))); }
  function save() { if (dirty) { dirty = false; try { writeJsonAtomic(file, known); } catch { } } }
  const relocate = (from, to) => { if (from && from !== to) try { moveLayout(root, from, to); moveClaims(root, from, to); } catch (e) { console.error('No se pudo trasladar lo guardado:', e.message); } };

  function locate(id, was, now) {
    const key = `${id.ino}:${id.born || id.dev}`, hit = located.get(key);
    if (hit && (hit.path ? dirAt(hit.path, id) : now - hit.t < RETRY)) return hit.path;
    located.set(key, { t: now, path: '' });
    const all = Object.values(known).filter((r) => r.path), routes = [was, ...all.filter((r) => same(r, id)).map((r) => r.path)];
    const ok = (p) => (p && !TRASH.test(p) && dirAt(p, id)) || '';
    let found = routes.map(ok).find(Boolean) || ok(byNumber(id, platform));
    if (!found) for (const dir of new Set([...routes.map((r) => follow(path.dirname(r), now)), ...all.map((r) => path.dirname(r.path))])) if (dir && (found = ok(inside(dir, id)))) break;
    located.set(key, { t: now, path: found });
    return found;
  }

  function follow(p, now) {
    if (stat(p)) return p;
    const r = known[pathKey(p)], moved = r && locate(r, p, now), up = path.dirname(p);
    if (moved || up === p) return moved || '';
    const dir = follow(up, now), q = dir && dir !== up ? path.join(dir, path.basename(p)) : '';
    return q && stat(q) ? q : '';
  }

  function remember(p, now) {
    const st = stat(p); if (!st?.isDirectory()) return;
    const id = idOf(st), k = pathKey(p), r = known[k], stays = r && same(r, id);
    const past = Object.entries(known).filter(([q, t]) => q !== k && t.path && same(t, id) && !dirAt(t.path, id)).map(([, t]) => t);
    let { origin = p, before } = r || {};
    if (r && !stays) {
      const q = locate(r, p, now);
      if (q && q !== p) {
        known[pathKey(q)] = { ino: r.ino, dev: r.dev, born: r.born, path: q, origin };
        relocate(p, q);
        before = { ino: r.ino, dev: r.dev, born: r.born, until: id.born || now }; origin = p;
      }
    }
    if (!r && past.length) origin = past[0].origin || past[0].path;
    for (const t of past) relocate(t.path, p);
    if (stays) relocate(r.path, p);
    if (stays && r.path === p && r.born === id.born && r.dev === id.dev) return;
    known[k] = { ...id, path: p, origin, ...(before && { before }) }; dirty = true;
  }

  return {
    load, save,
    visit(raw, alias, now) {
      let p = normDir(raw);
      const was = p, there = dirAt(p) || (alias && follow(normDir(alias), now)) || follow(p, now);
      if (there) { p = there; try { p = realpath(p); } catch { } }
      if (!dirAt(p)) return { path: p, exists: false };
      if (p !== was && !stat(was)) relocate(was, p);
      remember(p, now);
      for (let d = path.dirname(p), i = 0; i < LEVELS && d !== path.dirname(d) && !pathKey(HOME + path.sep).startsWith(pathKey(d + path.sep)); d = path.dirname(d), i++) remember(d, now);
      return { path: p, exists: true };
    },
    at(p, t, now) { const b = known[pathKey(p)]?.before; return (b && t < b.until && locate(b, p, now)) || p; },
    originOf: (p) => known[pathKey(p)]?.origin || p,
    now(p) { if (!path.isAbsolute(String(p || ''))) return p; load(); return follow(normDir(p), Date.now()) || p; },
  };
}

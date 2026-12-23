// Carpetas: se reconocen por su identidad en el disco, no por su ruta. Si una cambia de nombre o de sitio, o cambia la que la contiene,
// se sigue sola, y lo guardado con la ruta vieja (disposición y reservas) pasa a la nueva.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { moveClaims } from './claims.mjs';
import { moveLayout } from './layout.mjs';
import { HOME, SEC, normDir, pathKey, realpath, stat } from './util.mjs';
import { readJsonCached, writeJsonAtomic } from './storage.mjs';

const RETRY = 15 * SEC;  // entre búsquedas de una carpeta que no aparece
const LEVELS = 4;        // carpetas de encima que también se recuerdan
const TRASH = /[\\/](\.Trash(es)?|\$Recycle\.Bin|Trash[\\/]files)([\\/]|$)/i;

const idOf = (st) => ({ ino: st.ino, dev: st.dev, born: Math.round(st.birthtimeMs) || 0 });
// el número de disco puede cambiar al reiniciar, y Linux reutiliza el de una carpeta borrada: si se sabe cuándo nació, manda eso
const same = (a, b) => Boolean(a.ino) && a.ino === b.ino && (a.born && b.born ? a.born === b.born : a.dev === b.dev);
const dirAt = (p, id) => { const st = p && stat(p); return st?.isDirectory() && (!id || same(idOf(st), id)) ? p : ''; };

/** macOS sabe la ruta de una carpeta por su número, esté donde esté. */
function byNumber({ dev, ino }, platform) {
  const cwd = `/.vol/${dev}/${ino}`;
  if (platform !== 'darwin' || !stat(cwd)) return '';
  return String(spawnSync('/bin/pwd', ['-P'], { cwd, env: {}, encoding: 'utf8', timeout: SEC }).stdout || '').replace(/\n$/, '');
}
function inside(dir, id) {
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = e.isDirectory() && dirAt(path.join(dir, e.name), id); if (p) return p; } } catch { /* ya no está o no se puede leer */ }
  return '';
}

export function createFolders(root, platform = process.platform) {
  const file = path.join(root, '.canvas-folders.json');
  const located = new Map(); // identidad -> { t, path }
  let known = {}, dirty = false; // ruta -> { ino, dev, born, path, origin, before }

  /** Lo que se recuerda, por si otro programa (la página, la terminal o la vista embebida) lo ha puesto al día. */
  function load() { known = Object.fromEntries(Object.entries(readJsonCached(file)).filter(([k, r]) => r?.ino && k === pathKey(k))); }
  function save() { if (dirty) { dirty = false; try { writeJsonAtomic(file, known); } catch { /* sin permiso: se volverá a intentar con el próximo cambio */ } } }
  const relocate = (from, to) => { if (from && from !== to) try { moveLayout(root, from, to); moveClaims(root, from, to); } catch (e) { console.error('No se pudo trasladar lo guardado:', e.message); } };

  /** Dónde está ahora la carpeta con esa identidad, que estuvo en `was`. En la papelera es como si no estuviera. */
  function locate(id, was, now) {
    const key = `${id.ino}:${id.born || id.dev}`, hit = located.get(key);
    if (hit && (hit.path ? dirAt(hit.path, id) : now - hit.t < RETRY)) return hit.path;
    located.set(key, { t: now, path: '' });
    const all = Object.values(known).filter((r) => r.path), routes = [was, ...all.filter((r) => same(r, id)).map((r) => r.path)]; // por donde ha pasado
    const ok = (p) => (p && !TRASH.test(p) && dirAt(p, id)) || '';
    let found = routes.map(ok).find(Boolean) || ok(byNumber(id, platform));
    if (!found) for (const dir of new Set([...routes.map((r) => follow(path.dirname(r), now)), ...all.map((r) => path.dirname(r.path))])) if (dir && (found = ok(inside(dir, id)))) break;
    located.set(key, { t: now, path: found });
    return found;
  }

  /** Dónde está ahora lo que estuvo en esa ruta, o '' si no se sabe. */
  function follow(p, now) {
    if (stat(p)) return p;
    const r = known[pathKey(p)], moved = r && locate(r, p, now), up = path.dirname(p);
    if (moved || up === p) return moved || '';
    const dir = follow(up, now), q = dir && dir !== up ? path.join(dir, path.basename(p)) : '';
    return q && stat(q) ? q : '';
  }

  /** Apunta la identidad de una carpeta que existe y, si es otra que cambió de ruta, le pasa lo suyo. */
  function remember(p, now) {
    const st = stat(p); if (!st?.isDirectory()) return;
    const id = idOf(st), k = pathKey(p), r = known[k], stays = r && same(r, id);
    const past = Object.entries(known).filter(([q, t]) => q !== k && t.path && same(t, id) && !dirAt(t.path, id)).map(([, t]) => t);
    let { origin = p, before } = r || {};
    if (r && !stays) {
      const q = locate(r, p, now); // en su sitio hay ahora otra: la de antes se lleva lo suyo, y las conversaciones de entonces
      if (q && q !== p) {
        known[pathKey(q)] = { ino: r.ino, dev: r.dev, born: r.born, path: q, origin };
        relocate(p, q);
        before = { ino: r.ino, dev: r.dev, born: r.born, until: id.born || now }; origin = p;
      }
    }
    if (!r && past.length) origin = past[0].origin || past[0].path;
    for (const t of past) relocate(t.path, p);
    if (stays) relocate(r.path, p); // solo cambiaron las mayúsculas
    if (stays && r.path === p && r.born === id.born && r.dev === id.dev) return;
    known[k] = { ...id, path: p, origin, ...(before && { before }) }; dirty = true;
  }

  return {
    load, save,
    /** { path, exists } de la carpeta donde se abrió una conversación. `alias`: la ruta que dio el usuario por si ya no está. */
    visit(raw, alias, now) {
      let p = normDir(raw);
      const was = p, there = dirAt(p) || (alias && follow(normDir(alias), now)) || follow(p, now);
      if (there) { p = there; try { p = realpath(p); } catch { /* sin permiso para resolverla: vale la que había */ } }
      if (!dirAt(p)) return { path: p, exists: false };
      if (p !== was && !stat(was)) relocate(was, p);
      remember(p, now);
      for (let d = path.dirname(p), i = 0; i < LEVELS && d !== path.dirname(d) && !pathKey(HOME + path.sep).startsWith(pathKey(d + path.sep)); d = path.dirname(d), i++) remember(d, now);
      return { path: p, exists: true };
    },
    /** Si en esa ruta hubo antes otra carpeta, dónde está ahora la de aquel momento. */
    at(p, t, now) { const b = known[pathKey(p)]?.before; return (b && t < b.until && locate(b, p, now)) || p; },
    /** La primera ruta que se le conoció. */
    originOf: (p) => known[pathKey(p)]?.origin || p,
    /** La ruta de ahora de una carpeta o un archivo; la misma si no ha cambiado o no se sabe. */
    now(p) { if (!path.isAbsolute(String(p || ''))) return p; load(); return follow(normDir(p), Date.now()) || p; },
  };
}
